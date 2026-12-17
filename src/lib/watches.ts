// Requêtes surveillées : une requête de lecture relancée toutes les N minutes sur sa propre
// connexion, avec une alerte quand un seuil est franchi (nombre de lignes, première valeur)
// ou quand le résultat change. Ici, sans état et testé (`watches.test.ts`) : conditions,
// empreinte d'un résultat, échéances, notification ou non. Exécution : `lib/watchActions.ts` ;
// liste gardée entre deux lancements : `store/watches.ts`.
//
// Une surveillance peut aussi relancer le bilan de santé d'un schéma (#110) : elle l'enregistre
// comme un bilan ouvert à la main (historique de la feuille) et alerte quand des constats
// nouveaux ou aggravés apparaissent depuis le bilan précédent (`checkupAlert`).

import type { Translate } from '../i18n';
import type { CheckupDiff } from './checkup/history';
import { severityRank, type Finding, type Severity } from './checkup/model';
import type { CellValue } from './types';

export type CompareOp = '>' | '>=' | '<' | '<=' | '=' | '<>';
export const COMPARE_OPS: readonly CompareOp[] = ['>', '>=', '<', '<=', '=', '<>'];

/** Condition d'alerte. */
export type WatchCondition =
  /** Nombre de lignes du résultat comparé à un seuil (`> 0` : « dès qu'il y a des lignes »). */
  | { kind: 'rows'; op: CompareOp; value: number }
  /** Première valeur (première ligne, première colonne), nombre comparé à un seuil. */
  | { kind: 'value'; op: CompareOp; value: number }
  /** Résultat différent de la fois précédente. */
  | { kind: 'change' }
  /**
   * Bilan de santé d'un schéma (pas de requête) : constats nouveaux ou aggravés depuis le bilan
   * précédent, à partir de cette gravité.
   */
  | { kind: 'checkup'; schema: string; severity: Severity };

/** Dernière exécution d'une surveillance. */
export interface WatchRun {
  at: number;
  ok: boolean;
  ms: number;
  rows?: number;
  /** Première valeur, en texte. */
  value?: string | null;
  /** Empreinte du résultat (condition « change »). */
  digest?: string;
  /** Condition remplie. */
  alert: boolean;
  /** Message d'erreur (déjà en texte). */
  error?: string;
  /** Bilan de santé : constats nouveaux ou aggravés qui ont déclenché l'alerte. */
  findings?: number;
}

export interface Watch {
  id: string;
  name: string;
  connectionId: string;
  sql: string;
  /** Minutes entre deux exécutions (au moins `MIN_INTERVAL`). */
  interval: number;
  condition: WatchCondition;
  /** Durée maximale d'une exécution (secondes) : au-delà, elle est annulée. */
  timeout: number;
  enabled: boolean;
  createdAt: number;
  last?: WatchRun;
}

export const MIN_INTERVAL = 1;
/** Une semaine (bilan de santé hebdomadaire). */
export const MAX_INTERVAL = 7 * 24 * 60;
export const INTERVALS = [1, 5, 15, 30, 60, 240, 1440] as const;
/** Intervalles d'un bilan de santé : il lit tout le schéma, rarement. */
export const CHECKUP_INTERVALS = [60, 240, 720, 1440, 10080] as const;
export const DEFAULT_TIMEOUT = 30;
/** Durée maximale d'un bilan de santé (s) : structure et contrôles de tout un schéma. */
export const CHECKUP_TIMEOUT = 300;
/** Durée maximale réglable (s). */
export const MAX_TIMEOUT = 600;
/** Lignes lues au plus par exécution (le nombre total reste connu par le moteur). */
export const WATCH_ROWS = 500;

export const clampInterval = (minutes: number) =>
  Math.min(MAX_INTERVAL, Math.max(MIN_INTERVAL, Math.round(minutes) || MIN_INTERVAL));

export function compare(op: CompareOp, a: number, b: number): boolean {
  switch (op) {
    case '>':
      return a > b;
    case '>=':
      return a >= b;
    case '<':
      return a < b;
    case '<=':
      return a <= b;
    case '=':
      return a === b;
    case '<>':
      return a !== b;
  }
}

/** Nombre d'une valeur de cellule (`'12,5'` compris) ; `null` sinon. */
export function numberOf(value: CellValue | undefined): number | null {
  if (value === null || value === undefined || typeof value === 'boolean') return null;
  if (typeof value === 'number') return value;
  const n = Number(String(value).trim().replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) && String(value).trim() !== '' ? n : null;
}

/** Empreinte courte et stable d'un résultat (FNV-1a sur colonnes et valeurs). */
export function resultDigest(columns: string[], rows: CellValue[][]): string {
  let hash = 0x811c9dc5;
  const feed = (text: string) => {
    for (let i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
  };
  feed(columns.join('\u0001'));
  for (const row of rows)
    feed(`\u0002${row.map((v) => (v === null ? '\u0000' : String(v))).join('\u0001')}`);
  return `${rows.length}:${hash.toString(16)}`;
}

/** Résultat d'une exécution, tel que la condition le lit. */
export interface WatchResult {
  rows: number;
  first?: CellValue;
  digest: string;
}

/**
 * Condition remplie ? « change » : le résultat diffère de la fois précédente (jamais à la
 * première exécution, qui sert de référence).
 */
export function conditionMet(
  condition: WatchCondition,
  result: WatchResult,
  previousDigest?: string,
): boolean {
  switch (condition.kind) {
    case 'rows':
      return compare(condition.op, result.rows, condition.value);
    case 'value': {
      const n = numberOf(result.first);
      return n !== null && compare(condition.op, n, condition.value);
    }
    case 'change':
      return previousDigest !== undefined && previousDigest !== result.digest;
    case 'checkup':
      // Évalué par `checkupAlert` sur la comparaison des bilans, pas sur un résultat.
      return false;
  }
}

/**
 * Constats qui déclenchent l'alerte d'un bilan surveillé : nouveaux ou aggravés depuis le bilan
 * précédent, d'une gravité au moins égale au seuil (les plus graves d'abord). Sans bilan
 * précédent (première exécution, qui sert de référence) : aucun.
 */
export function checkupAlert(diff: CheckupDiff | null, severity: Severity): Finding[] {
  if (!diff) return [];
  const limit = severityRank(severity);
  return [...diff.added, ...diff.worse.map((c) => c.finding)]
    .filter((f) => severityRank(f.severity) <= limit)
    .sort((a, b) => severityRank(a.severity) - severityRank(b.severity));
}

/**
 * Notifier ? Un seuil : seulement quand il vient d'être franchi (pas à chaque exécution tant
 * qu'il le reste) ; un changement : à chaque fois.
 */
export const shouldNotify = (condition: WatchCondition, alert: boolean, wasAlert?: boolean) =>
  alert && (condition.kind === 'change' || condition.kind === 'checkup' || !wasAlert);

/** Prochaine exécution (ms) : tout de suite si elle n'a jamais tourné. */
export const dueAt = (watch: Pick<Watch, 'interval' | 'last'>) =>
  watch.last ? watch.last.at + clampInterval(watch.interval) * 60_000 : 0;

/** Surveillances à lancer maintenant : actives, échues, pas déjà en cours. */
export function dueWatches(watches: Watch[], now: number, running: ReadonlySet<string>): Watch[] {
  return watches.filter((w) => w.enabled && !running.has(w.id) && dueAt(w) <= now);
}

/** Requête de lecture seulement (SELECT, WITH, VALUES, SHOW…) : une surveillance ne modifie rien. */
export function isReadQuery(sql: string): boolean {
  const text = sql
    .replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, ' ')
    .trim()
    .replace(/;\s*$/, '');
  if (!/^(select|with|values|show|table)\b/i.test(text)) return false;
  // Une seule instruction, sans modification cachée dans un WITH.
  return (
    !/;\s*\S/.test(text) &&
    !/\b(insert|update|delete|merge|drop|alter|truncate|create)\b/i.test(
      text.replace(/'(?:[^']|'')*'/g, "''"),
    )
  );
}

/** Texte d'une condition (« Lignes > 0 », « Valeur >= 100 », « Résultat changé »…). */
export function conditionText(
  condition: WatchCondition,
  labels: { rows: string; value: string; change: string; checkup: string },
): string {
  if (condition.kind === 'change') return labels.change;
  if (condition.kind === 'checkup') return labels.checkup;
  return `${condition.kind === 'rows' ? labels.rows : labels.value} ${condition.op} ${condition.value}`;
}

/** « 5 minutes », « 2 heures », « 7 jours ». */
export function intervalText(t: Translate, minutes: number) {
  if (minutes >= 1440 && minutes % 1440 === 0)
    return t('watches.dialog.days', { count: minutes / 1440 });
  return minutes % 60 === 0
    ? t('watches.dialog.hours', { count: minutes / 60 })
    : t('watches.dialog.minutes', { count: minutes });
}

/** « toutes les 5 minutes », « toutes les heures », « tous les 7 jours ». */
export function everyText(t: Translate, minutes: number) {
  if (minutes >= 1440 && minutes % 1440 === 0)
    return t('watches.every.days', { count: minutes / 1440 });
  return minutes % 60 === 0
    ? t('watches.every.hours', { count: minutes / 60 })
    : t('watches.every.minutes', { count: minutes });
}

/** Surveillance du bilan de santé d'un schéma ? */
export const isCheckupWatch = (
  watch: Pick<Watch, 'condition'>,
): watch is Watch & { condition: Extract<WatchCondition, { kind: 'checkup' }> } =>
  watch.condition.kind === 'checkup';

/** Surveillance du bilan d'un schéma de cette connexion, s'il y en a une. */
export const checkupWatchOf = (watches: readonly Watch[], connectionId: string, schema: string) =>
  watches.find(
    (w) =>
      w.connectionId === connectionId &&
      w.condition.kind === 'checkup' &&
      w.condition.schema === schema,
  );
