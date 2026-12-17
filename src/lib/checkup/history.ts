// Historique du bilan de santé (#110, phase 3) : instantanés gardés par le moteur
// (`checkups.rs`, 30 au plus par connexion et par schéma) et comparaison avec un bilan
// précédent, « depuis la dernière fois ». Sans état, testé (`history.test.ts`).
//
// Un instantané garde les résultats des contrôles sans le texte des erreurs, et les constats
// sans les littéraux du texte des requêtes (`withoutData`) : rien de lu dans les tables.

import type { SavedCheckupSnapshot } from '../types';
import type { Dialect } from '../sql/dialect';
import { withoutData } from './ai';
import {
  CHECKUP_CATEGORIES,
  SEVERITIES,
  findingKey,
  severityRank,
  type CheckResult,
  type CheckStatus,
  type CheckupCategory,
  type Finding,
} from './model';

/** Résultat d'un contrôle dans un instantané (sans le texte d'une erreur de lecture). */
export type SnapshotResult = Omit<CheckResult, 'error'>;

/** Résultats d'un bilan, tels qu'un instantané les garde. */
export function snapshotResults(
  results: readonly CheckResult[],
  dialect: Dialect,
): SnapshotResult[] {
  return results.map(({ error: _error, ...r }) => ({
    ...r,
    findings: r.findings.map((f) => withoutData(f, dialect)),
  }));
}

const STATUSES: readonly CheckStatus[] = ['passed', 'findings', 'unavailable', 'failed'];
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Constat relu d'un instantané ; `null` s'il est illisible. */
function readFinding(value: unknown): Finding | null {
  if (!isRecord(value)) return null;
  const { check, variant, severity, schema, table, object, params, script } = value;
  if (typeof check !== 'string' || typeof variant !== 'string' || typeof schema !== 'string')
    return null;
  if (!SEVERITIES.includes(severity as never)) return null;
  return {
    check: check as Finding['check'],
    variant,
    severity: severity as Finding['severity'],
    schema,
    ...(typeof table === 'string' ? { table } : {}),
    ...(typeof object === 'string' ? { object } : {}),
    params: isRecord(params)
      ? Object.fromEntries(
          Object.entries(params).filter((e): e is [string, string] => typeof e[1] === 'string'),
        )
      : {},
    ...(typeof script === 'string' ? { script } : {}),
  };
}

/**
 * Résultats d'un instantané enregistré, relus prudemment (fichier d'une version antérieure,
 * environnement importé) : ce qui est illisible est laissé de côté.
 */
export function readSnapshot(saved: Pick<SavedCheckupSnapshot, 'results'>): SnapshotResult[] {
  if (!Array.isArray(saved.results)) return [];
  return saved.results.flatMap((value): SnapshotResult[] => {
    if (!isRecord(value)) return [];
    const { id, category, status, findings, reason, version } = value;
    if (typeof id !== 'string' || !STATUSES.includes(status as CheckStatus)) return [];
    if (!CHECKUP_CATEGORIES.includes(category as CheckupCategory)) return [];
    return [
      {
        id: id as SnapshotResult['id'],
        category: category as CheckupCategory,
        status: status as CheckStatus,
        findings: Array.isArray(findings)
          ? findings.map(readFinding).filter((f): f is Finding => f !== null)
          : [],
        ...(typeof reason === 'string' ? { reason } : {}),
        ...(typeof version === 'number' ? { version } : {}),
      },
    ];
  });
}

/** Bilans précédents d'un schéma (les plus récents d'abord), sans celui en cours. */
export const previousSnapshots = (
  list: readonly SavedCheckupSnapshot[],
  schema: string,
  current?: string,
) => list.filter((s) => s.name === schema && s.id !== current).sort((a, b) => b.at - a.at);

/** Constat retrouvé d'un bilan à l'autre, avec son état d'avant. */
export interface FindingChange {
  finding: Finding;
  before: Finding;
}

/** Ce qui a changé depuis un bilan précédent (constats ignorés exclus des deux côtés). */
export interface CheckupDiff {
  /** Constats nouveaux : absents du bilan précédent, dont le contrôle avait pourtant été lu. */
  added: Finding[];
  /** Constats disparus d'un contrôle lu les deux fois, avec leur catégorie. */
  resolved: { finding: Finding; category: CheckupCategory }[];
  /** Gravité plus forte, ou plus faible. */
  worse: FindingChange[];
  better: FindingChange[];
  /** Même gravité, valeurs différentes (âge, taille, jours depuis la sauvegarde…). */
  changed: FindingChange[];
  /** Contrôles lus les deux fois (les autres ne sont pas comparés). */
  compared: number;
}

/** Contrôle lu jusqu'au bout (ses constats disent quelque chose de la base). */
const read = (r: SnapshotResult | undefined) =>
  !!r && (r.status === 'passed' || r.status === 'findings');

const sameParams = (a: Finding, b: Finding) => {
  const keys = new Set([...Object.keys(a.params), ...Object.keys(b.params)]);
  return [...keys].every((k) => a.params[k] === b.params[k]);
};

/**
 * Compare un bilan à un bilan précédent du même schéma. Seuls les contrôles lus les deux fois
 * comptent : un constat absent parce que le contrôle n'a pas pu être lu n'est pas « résolu »,
 * ni nouveau parce que le contrôle ne l'était pas avant (droits accordés depuis, nouveau
 * contrôle d'une version plus récente de Datanuki). Les deux côtés doivent avoir été mis en forme
 * de la même façon (`snapshotResults`), pour comparer les valeurs.
 */
export function compareCheckups(
  before: readonly SnapshotResult[],
  after: readonly SnapshotResult[],
  isIgnored: (f: Finding) => boolean = () => false,
): CheckupDiff {
  const diff: CheckupDiff = {
    added: [],
    resolved: [],
    worse: [],
    better: [],
    changed: [],
    compared: 0,
  };
  const previous = new Map(before.map((r) => [r.id, r]));
  for (const now of after) {
    const then = previous.get(now.id);
    if (!read(now) || !read(then) || !then) continue;
    diff.compared++;
    const old = new Map(
      then.findings.filter((f) => !isIgnored(f)).map((f) => [findingKey(f), f] as const),
    );
    for (const f of now.findings) {
      if (isIgnored(f)) continue;
      const key = findingKey(f);
      const was = old.get(key);
      old.delete(key);
      if (!was) diff.added.push(f);
      else if (severityRank(f.severity) < severityRank(was.severity))
        diff.worse.push({ finding: f, before: was });
      else if (severityRank(f.severity) > severityRank(was.severity))
        diff.better.push({ finding: f, before: was });
      else if (f.variant !== was.variant || !sameParams(f, was))
        diff.changed.push({ finding: f, before: was });
    }
    for (const f of old.values()) diff.resolved.push({ finding: f, category: now.category });
  }
  const bySeverity = (a: Finding, b: Finding) =>
    severityRank(a.severity) - severityRank(b.severity);
  diff.added.sort(bySeverity);
  diff.resolved.sort((a, b) => bySeverity(a.finding, b.finding));
  return diff;
}

/** Rien n'a changé (constats nouveaux, résolus, plus ou moins graves) ? */
export const unchanged = (d: CheckupDiff) =>
  !d.added.length && !d.resolved.length && !d.worse.length && !d.better.length;

/** Ce que l'interface marque sur un constat du bilan : nouveau, aggravé, amélioré, évolué. */
export type FindingMark =
  { kind: 'added' } | { kind: 'worse' | 'better' | 'changed'; before: Finding };

/** Marques des constats par clé (`findingKey`). */
export function findingMarks(diff: CheckupDiff): Map<string, FindingMark> {
  const marks = new Map<string, FindingMark>();
  for (const f of diff.added) marks.set(findingKey(f), { kind: 'added' });
  for (const kind of ['worse', 'better', 'changed'] as const)
    for (const c of diff[kind]) marks.set(findingKey(c.finding), { kind, before: c.before });
  return marks;
}

/** Bilan précédent choisi pour la comparaison, sinon le plus récent. */
export const baselineOf = (history: readonly SavedCheckupSnapshot[] | undefined, id?: string) =>
  history?.find((s) => s.id === id) ?? history?.[0];

/** Compare les résultats d'un bilan à un instantané enregistré (mis en forme de la même façon). */
export const compareWithSnapshot = (
  base: Pick<SavedCheckupSnapshot, 'results'>,
  results: readonly CheckResult[],
  dialect: Dialect,
  isIgnored?: (f: Finding) => boolean,
) => compareCheckups(readSnapshot(base), snapshotResults(results, dialect), isIgnored);
