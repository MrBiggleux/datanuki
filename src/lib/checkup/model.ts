// Bilan de santé d'une base (#110) : contrôles, constats et résumé. Sans état, testé
// (`checkup.test.ts`, `queries.test.ts`).
//
// Un contrôle lit une source et rend des constats ; il ne modifie jamais rien : un constat
// propose au plus un script, ouvert dans une feuille à relire, ou appliqué après confirmation
// pour les corrections sûres (`fixes.ts`). Deux sortes de contrôles :
// - de structure : l'instantané du schéma (celui de la comparaison), sans droit particulier ;
// - par requête : une lecture du catalogue ou des vues d'administration, qui déclare les droits
//   qu'elle demande ; sans eux (ou sur une version trop ancienne), le contrôle est « non
//   vérifié », jamais une erreur.
// Les textes ne sont pas ici mais dans les traductions (`checkup.checks.<id>`), avec les
// `params` du constat.

import type { CellValue, Provider, SchemaSnapshot } from '../types';

/** Catégories du bilan, dans l'ordre d'affichage. */
export const CHECKUP_CATEGORIES = [
  'configuration',
  'storage',
  'backup',
  'security',
  'performance',
  'structure',
] as const;
export type CheckupCategory = (typeof CHECKUP_CATEGORIES)[number];

/** Gravité d'un constat, de la plus forte à la plus faible. */
export const SEVERITIES = ['critical', 'warning', 'info'] as const;
export type Severity = (typeof SEVERITIES)[number];

/** Identifiants des contrôles : clés de leurs textes (`checkup.checks.<id>`). */
export type CheckId =
  // Structure (toutes bases).
  | 'fkWithoutIndex'
  | 'redundantIndex'
  | 'noPrimaryKey'
  // PostgreSQL.
  | 'pgSettings'
  | 'pgWraparound'
  | 'pgReplicationSlots'
  | 'pgHbaTrust'
  | 'pgDeadTuples'
  | 'pgUnusedIndexes'
  | 'pgStatStatements'
  | 'pgTopSql'
  // SQL Server.
  | 'mssqlSettings'
  | 'mssqlDatabaseOptions'
  | 'mssqlBackups'
  | 'mssqlFileGrowth'
  | 'mssqlSaLogin'
  | 'mssqlUnusedIndexes'
  | 'mssqlTopSql'
  | 'mssqlTopWaits'
  // Oracle.
  | 'oraArchiveLog'
  | 'oraTablespaces'
  | 'oraResourceLimits'
  | 'oraDefaultPasswords'
  | 'oraUnusableIndexes'
  | 'oraFailedJobs'
  | 'oraBackups'
  | 'oraTopSql'
  | 'oraTopWaits'
  // MySQL et MariaDB.
  | 'mysqlSettings'
  | 'mysqlBinlog'
  | 'mysqlAccounts'
  | 'mysqlReplication'
  | 'mysqlTopSql';

/** Constat d'un contrôle : l'objet en cause et ce qu'il faut savoir pour le corriger. */
export interface Finding {
  check: CheckId;
  /** Variante du texte (`checkup.checks.<id>.<variant>`). */
  variant: string;
  severity: Severity;
  /** Schéma du bilan (constats du serveur compris : ils sont ignorés pour ce bilan). */
  schema: string;
  /** Table en cause ; absente pour un constat du serveur ou d'une base. */
  table?: string;
  /** Index, clé, paramètre, base, compte… en cause. */
  object?: string;
  /** Valeurs du texte (noms, valeurs lues, seuils…). */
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

/** Ce qu'un contrôle par requête sait de la base. */
export interface CheckContext {
  provider: Provider;
  schema: string;
  /** Version majeure du serveur (16 pour PostgreSQL 16.4, 16 pour SQL Server 2022…), si lue. */
  version: number | null;
  /** Locale des nombres et des tailles des textes (`fr-FR`…). */
  locale: string;
  /**
   * Oracle : Diagnostics Pack sous licence (réglage de la connexion). Sans lui, aucune vue du
   * pack (ASH, AWR) n'est jamais lue : leur seule lecture peut être relevée par un audit.
   */
  diagnosticsPack: boolean;
}

/** Ligne lue : valeurs par nom de colonne, en minuscules. */
export type CheckRow = Record<string, CellValue>;

/** Contrôle par requête : une lecture, puis l'évaluation des lignes (pure, testée). */
export interface QueryCheck {
  id: CheckId;
  category: CheckupCategory;
  providers: readonly Provider[];
  /** Version majeure minimale (sinon « non vérifié »). */
  minVersion?: number;
  /** Droits demandés au-delà d'une connexion ordinaire : texte `checkup.checks.<id>.requires`. */
  requires?: boolean;
  sql(context: CheckContext): string;
  evaluate(rows: CheckRow[], context: CheckContext): Finding[];
}

export type CheckStatus = 'passed' | 'findings' | 'unavailable' | 'failed';

/** Résultat d'un contrôle. */
export interface CheckResult {
  id: CheckId;
  category: CheckupCategory;
  status: CheckStatus;
  findings: Finding[];
  /** Pourquoi le contrôle n'a pas pu aller au bout (lecture refusée, version, erreur). */
  error?: string;
  /** Non vérifié faute de version suffisante (`minVersion`). */
  version?: number;
  /** Non vérifié pour une raison connue : texte `checkup.checks.<id>.<reason>`. */
  reason?: string;
}

/**
 * Levée par une évaluation qui ne peut pas conclure (vue vide dans une base enfichable…) :
 * le contrôle est « non vérifié », avec le texte `checkup.checks.<id>.<reason>`.
 */
export class CheckUnavailable extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

/** Clé stable d'un constat : de quoi le retrouver d'un bilan à l'autre (constats ignorés). */
export const findingKey = (f: Pick<Finding, 'check' | 'schema' | 'table' | 'object'>) =>
  [f.check, f.schema, f.table ?? '', f.object ?? ''].join('\u0001');

/** Rang d'une gravité (0 : la plus forte), pour trier. */
export const severityRank = (s: Severity) => SEVERITIES.indexOf(s);

/** Constats triés : gravité, puis table et objet. */
export function sortFindings(findings: Finding[]): Finding[] {
  return [...findings].sort(
    (a, b) =>
      severityRank(a.severity) - severityRank(b.severity) ||
      (a.table ?? '').localeCompare(b.table ?? '') ||
      (a.object ?? '').localeCompare(b.object ?? ''),
  );
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Résultat d'un contrôle d'après ses constats (ou l'erreur de son évaluation). */
function evaluated(
  check: { id: CheckId; category: CheckupCategory },
  run: () => Finding[],
): CheckResult {
  try {
    const findings = sortFindings(run());
    return {
      id: check.id,
      category: check.category,
      status: findings.length ? 'findings' : 'passed',
      findings,
    };
  } catch (error) {
    if (error instanceof CheckUnavailable)
      return {
        id: check.id,
        category: check.category,
        status: 'unavailable',
        findings: [],
        reason: error.reason,
      };
    return {
      id: check.id,
      category: check.category,
      status: 'failed',
      findings: [],
      error: message(error),
    };
  }
}

/** Lance des contrôles sur un instantané ; un contrôle en erreur n'arrête pas les autres. */
export function runStructureChecks(
  checks: readonly StructureCheck[],
  snapshot: SchemaSnapshot,
): CheckResult[] {
  return checks.map((check) => evaluated(check, () => check.run(snapshot)));
}

/** Contrôles par requête qui concernent cette base. */
export const checksFor = (checks: readonly QueryCheck[], provider: Provider) =>
  checks.filter((c) => c.providers.includes(provider));

/**
 * Lance un contrôle par requête : `read` exécute la requête et rend ses lignes, `describe`
 * met une erreur de lecture en texte. Lecture refusée ou version trop ancienne : « non
 * vérifié » ; erreur de l'évaluation : « en échec ».
 */
export async function runQueryCheck(
  check: QueryCheck,
  context: CheckContext,
  read: (sql: string) => Promise<CheckRow[]>,
  describe: (error: unknown) => string = message,
): Promise<CheckResult> {
  if (
    check.minVersion !== undefined &&
    context.version !== null &&
    context.version < check.minVersion
  )
    return {
      id: check.id,
      category: check.category,
      status: 'unavailable',
      findings: [],
      version: check.minVersion,
    };
  let rows: CheckRow[];
  try {
    rows = await read(checkSql(check, context));
  } catch (error) {
    return {
      id: check.id,
      category: check.category,
      status: 'unavailable',
      findings: [],
      error: describe(error),
    };
  }
  return evaluated(check, () => check.evaluate(rows, context));
}

/**
 * Requête d'un contrôle, marquée d'un commentaire : un DBA la reconnaît dans ses vues
 * (V$SQL, pg_stat_activity…), et la démonstration y répond.
 */
export const checkSql = (check: QueryCheck, context: CheckContext) =>
  `/* datanuki:checkup ${check.id} */ ${check.sql(context).trim()}`;

/**
 * Requête d'un contrôle marquée après son premier mot (`SELECT /* datanuki:checkup … *\/`) :
 * l'éditeur et les runbooks retirent les commentaires de tête avant d'exécuter une instruction,
 * la marque reste ainsi dans la requête envoyée (runbook de remédiation).
 */
export const inlineCheckSql = (check: QueryCheck, context: CheckContext) =>
  check
    .sql(context)
    .trim()
    .replace(/^(\w+)/, `$1 /* datanuki:checkup ${check.id} */`);

/** Identifiant d'un contrôle d'après sa requête marquée, en tête ou après le premier mot. */
export const checkIdOf = (sql: string): CheckId | null =>
  (/^\s*(?:\w+\s+)?\/\* datanuki:checkup (\w+) \*\//.exec(sql)?.[1] as CheckId | undefined) ?? null;

/** Lignes d'un résultat en objets, par nom de colonne en minuscules. */
export function rowObjects(columns: { name: string }[], rows: CellValue[][]): CheckRow[] {
  const names = columns.map((c) => c.name.toLowerCase());
  return rows.map((row) => Object.fromEntries(names.map((n, i) => [n, row[i] ?? null])));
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

/** Constats par gravité (ignorés exclus), contrôles sans constat, non vérifiés, en échec. */
export interface CheckupSummary {
  counts: Record<Severity, number>;
  passed: number;
  unavailable: number;
  failed: number;
  total: number;
}

export function summarize(
  results: CheckResult[],
  ignored: (f: Finding) => boolean = () => false,
): CheckupSummary {
  const counts: Record<Severity, number> = { critical: 0, warning: 0, info: 0 };
  let passed = 0;
  let unavailable = 0;
  let failed = 0;
  for (const r of results) {
    if (r.status === 'failed') {
      failed++;
      continue;
    }
    if (r.status === 'unavailable') {
      unavailable++;
      continue;
    }
    const kept = withoutIgnored(r, ignored).kept;
    if (!kept.length) passed++;
    for (const f of kept) counts[f.severity]++;
  }
  return { counts, passed, unavailable, failed, total: results.length };
}

/** Version majeure d'après le texte rendu par le serveur (« PostgreSQL 16.4 », « 23.0.0.0 »). */
export function majorVersion(provider: Provider, text: string): number | null {
  if (provider === 'sql-server') {
    // « Microsoft SQL Server 2022 (RTM) - 16.0.1000.6 » : le numéro de produit, sinon l'année.
    const build = /\b(\d{2})\.\d+\.\d{3,}/.exec(text);
    if (build) return Number(build[1]);
    const year = /SQL Server (\d{4})/i.exec(text)?.[1];
    const years: Record<string, number> = {
      '2012': 11,
      '2014': 12,
      '2016': 13,
      '2017': 14,
      '2019': 15,
      '2022': 16,
      '2025': 17,
    };
    return year ? (years[year] ?? null) : null;
  }
  const match = /(\d+)(?:\.\d+)*/.exec(text);
  return match ? Number(match[1]) : null;
}

/** Le contrôle s'applique-t-il à cette base ? (Salesforce : lecture seule, sans index.) */
export const checkupSupported = (provider: Provider) => provider !== 'salesforce';

/* Lecture des valeurs (les grands nombres arrivent en texte, les booléens selon la base). */

/** Nombre d'une cellule, `null` si elle est vide ou illisible. */
export function num(value: CellValue | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Booléen d'une cellule (`true`, 1, 'Y', 'YES', 'on', 't'…). */
export const bool = (value: CellValue | undefined) =>
  value === true ||
  value === 1 ||
  (typeof value === 'string' && /^(1|t|true|y|yes|on)$/i.test(value.trim()));

/** Texte d'une cellule (vide si NULL). */
export const text = (value: CellValue | undefined) =>
  value === null || value === undefined ? '' : String(value);

/** Nombre mis en forme pour un texte (`maximumFractionDigits` décimales au plus). */
export const formatNumber = (locale: string, value: number, maximumFractionDigits = 0) =>
  value.toLocaleString(locale, { maximumFractionDigits });

/** Durée lisible (« 830 ms », « 45 s », « 12 min », « 2 h 05 min »), unités communes aux langues. */
export function formatDuration(locale: string, seconds: number): string {
  if (seconds < 1) return `${formatNumber(locale, seconds * 1000)} ms`;
  if (seconds < 60) return `${formatNumber(locale, seconds, seconds < 10 ? 1 : 0)} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
}

/** Début d'un texte SQL sur une ligne (espaces et commentaires de fin repliés). */
export function sqlExcerpt(sql: string, max = 80): string {
  const line = sql.replace(/\s+/g, ' ').trim();
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

/** Taille en octets, en unités binaires (« 1,5 Go » en français, « 1.5 GB » sinon). */
export function formatBytes(locale: string, bytes: number): string {
  const units = locale.startsWith('fr')
    ? ['o', 'Ko', 'Mo', 'Go', 'To']
    : ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${formatNumber(locale, value, value < 10 && unit > 0 ? 1 : 0)} ${units[unit]}`;
}
