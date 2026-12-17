// Bilan de santé d'une base (#110) : contrôles, constats et résumé. Sans état, testé
// (`checkup.test.ts`).
//
// Un contrôle lit une source (pour l'instant l'instantané de structure du schéma, celui de la
// comparaison) et rend des constats ; il ne modifie jamais rien : un constat propose au plus
// un script, ouvert dans une feuille à relire. Les textes ne sont pas ici mais dans les
// traductions (`checkup.checks.<id>`), avec les `params` du constat.

import type { Provider, SchemaSnapshot } from '../types';

/** Catégories du bilan, dans l'ordre d'affichage (les autres viendront avec leurs contrôles). */
export const CHECKUP_CATEGORIES = ['structure'] as const;
export type CheckupCategory = (typeof CHECKUP_CATEGORIES)[number];

/** Gravité d'un constat, de la plus forte à la plus faible. */
export const SEVERITIES = ['critical', 'warning', 'info'] as const;
export type Severity = (typeof SEVERITIES)[number];

/** Identifiants des contrôles : clés de leurs textes (`checkup.checks.<id>`). */
export type CheckId = 'fkWithoutIndex' | 'redundantIndex' | 'noPrimaryKey';

/** Constat d'un contrôle : l'objet en cause et ce qu'il faut savoir pour le corriger. */
export interface Finding {
  check: CheckId;
  /** Variante du texte (`checkup.checks.<id>.<variant>`). */
  variant: string;
  severity: Severity;
  schema: string;
  table: string;
  /** Index, clé… en cause (sinon la table elle-même). */
  object?: string;
  /** Valeurs du texte (noms de colonnes, d'index…). */
  params: Record<string, string>;
  /** Correction proposée, à relire dans une feuille ; jamais exécutée d'office. */
  script?: string;
}

/** Contrôle qui lit l'instantané de structure du schéma (aucun droit particulier). */
export interface StructureCheck {
  id: CheckId;
  category: CheckupCategory;
  run(snapshot: SchemaSnapshot): Finding[];
}

export type CheckStatus = 'passed' | 'findings' | 'failed';

/** Résultat d'un contrôle. */
export interface CheckResult {
  id: CheckId;
  category: CheckupCategory;
  status: CheckStatus;
  findings: Finding[];
  /** Erreur d'un contrôle qui n'a pas pu aller au bout. */
  error?: string;
}

/** Clé stable d'un constat : de quoi le retrouver d'un bilan à l'autre (constats ignorés). */
export const findingKey = (f: Pick<Finding, 'check' | 'schema' | 'table' | 'object'>) =>
  [f.check, f.schema, f.table, f.object ?? ''].join('\u0001');

/** Rang d'une gravité (0 : la plus forte), pour trier. */
export const severityRank = (s: Severity) => SEVERITIES.indexOf(s);

/** Constats triés : gravité, puis table et objet. */
export function sortFindings(findings: Finding[]): Finding[] {
  return [...findings].sort(
    (a, b) =>
      severityRank(a.severity) - severityRank(b.severity) ||
      a.table.localeCompare(b.table) ||
      (a.object ?? '').localeCompare(b.object ?? ''),
  );
}

/** Lance des contrôles sur un instantané ; un contrôle en erreur n'arrête pas les autres. */
export function runStructureChecks(
  checks: readonly StructureCheck[],
  snapshot: SchemaSnapshot,
): CheckResult[] {
  return checks.map((check) => {
    try {
      const findings = sortFindings(check.run(snapshot));
      return {
        id: check.id,
        category: check.category,
        status: findings.length ? 'findings' : 'passed',
        findings,
      };
    } catch (error) {
      return {
        id: check.id,
        category: check.category,
        status: 'failed',
        findings: [],
        error: error instanceof Error ? error.message : String(error),
      };
    }
  });
}

/** Ce que les constats ignorés retirent d'un résultat. */
export function withoutIgnored(
  result: CheckResult,
  ignored: (f: Finding) => boolean,
): { kept: Finding[]; ignored: Finding[] } {
  const kept: Finding[] = [];
  const out: Finding[] = [];
  for (const f of result.findings) (ignored(f) ? out : kept).push(f);
  return { kept, ignored: out };
}

/** Nombre de constats par gravité (ignorés exclus) et de contrôles sans constat. */
export interface CheckupSummary {
  counts: Record<Severity, number>;
  passed: number;
  failed: number;
  total: number;
}

export function summarize(
  results: CheckResult[],
  ignored: (f: Finding) => boolean = () => false,
): CheckupSummary {
  const counts: Record<Severity, number> = { critical: 0, warning: 0, info: 0 };
  let passed = 0;
  let failed = 0;
  for (const r of results) {
    if (r.status === 'failed') {
      failed++;
      continue;
    }
    const kept = withoutIgnored(r, ignored).kept;
    if (!kept.length) passed++;
    for (const f of kept) counts[f.severity]++;
  }
  return { counts, passed, failed, total: results.length };
}

/** Le contrôle s'applique-t-il à cette base ? (Salesforce : lecture seule, sans index.) */
export const checkupSupported = (provider: Provider) => provider !== 'salesforce';
