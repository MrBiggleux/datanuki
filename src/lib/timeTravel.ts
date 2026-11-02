// Voyage dans le temps : les données telles qu'elles étaient, avec ce que chaque base offre
// nativement (Oracle Flashback Query, tables temporelles de SQL Server, tables versionnées
// de MariaDB) ; rien ailleurs. Historique d'une ligne (ses versions successives, ce qui a
// changé) et requête d'une table relue à un instant passé. Module sans état, testé
// (`timeTravel.test.ts`).

import { literal } from './gridEdit';
import { quoteIdent } from './sql/ident';
import type { CellValue, ColumnInfo, ColumnMeta, Provider, Row } from './types';

/** Bases qui gardent l'historique des données sans rien installer. */
export const TIME_TRAVEL_PROVIDERS: Provider[] = ['oracle', 'sql-server', 'mariadb'];

export const timeTravelSupported = (provider: Provider | undefined) =>
  !!provider && TIME_TRAVEL_PROVIDERS.includes(provider);

/** Colonnes de la période d'une table versionnée (SQL Server, MariaDB). */
export interface Period {
  start: string;
  end: string;
  /** MariaDB : colonnes implicites, lues par les pseudo-colonnes ROW_START / ROW_END. */
  implicit?: boolean;
}

/** Alias des colonnes de l'historique placées avant celles de la table. */
export const HISTORY_FROM = 'DNK_FROM';
export const HISTORY_TO = 'DNK_TO';
export const HISTORY_OPERATION = 'DNK_OP';

const literalText = (text: string) => `'${text.replace(/'/g, "''")}'`;

/**
 * Requête qui dit si la table est versionnée et quelles sont les colonnes de sa période :
 * SQL Server et MariaDB ; `null` pour Oracle (Flashback n'en a pas besoin).
 */
export function periodStatement(provider: Provider, schema: string, table: string): string | null {
  if (provider === 'sql-server') {
    const name = `${quoteIdent(provider, schema)}.${quoteIdent(provider, table)}`;
    return [
      'SELECT cs.name, ce.name',
      'FROM sys.periods p',
      'JOIN sys.tables t ON t.object_id = p.object_id',
      'JOIN sys.columns cs ON cs.object_id = p.object_id AND cs.column_id = p.start_column_id',
      'JOIN sys.columns ce ON ce.object_id = p.object_id AND ce.column_id = p.end_column_id',
      `WHERE t.temporal_type = 2 AND p.object_id = OBJECT_ID(N${literalText(name)})`,
    ].join('\n');
  }
  if (provider === 'mariadb') {
    const where = `c.TABLE_SCHEMA = t.TABLE_SCHEMA AND c.TABLE_NAME = t.TABLE_NAME`;
    return [
      'SELECT t.TABLE_TYPE,',
      `  (SELECT c.COLUMN_NAME FROM information_schema.COLUMNS c WHERE ${where} AND c.EXTRA LIKE '%ROW START%' LIMIT 1),`,
      `  (SELECT c.COLUMN_NAME FROM information_schema.COLUMNS c WHERE ${where} AND c.EXTRA LIKE '%ROW END%' LIMIT 1)`,
      'FROM information_schema.TABLES t',
      `WHERE t.TABLE_SCHEMA = ${literalText(schema)} AND t.TABLE_NAME = ${literalText(table)}`,
    ].join('\n');
  }
  return null;
}

/** Période lue par `periodStatement` ; `null` : table non versionnée. */
export function readPeriod(provider: Provider, row: Row | undefined): Period | null {
  if (!row) return null;
  if (provider === 'sql-server') {
    return row[0] && row[1] ? { start: String(row[0]), end: String(row[1]) } : null;
  }
  if (provider === 'mariadb') {
    if (String(row[0] ?? '').toUpperCase() !== 'SYSTEM VERSIONED') return null;
    return row[1] && row[2]
      ? { start: String(row[1]), end: String(row[2]) }
      : { start: 'ROW_START', end: 'ROW_END', implicit: true };
  }
  return null;
}

/** Clé primaire d'une ligne : colonne de la table, valeur et type de la colonne du résultat. */
export interface RowKey {
  column: ColumnInfo;
  value: CellValue;
  meta: ColumnMeta;
}

/**
 * Versions successives d'une ligne (par sa clé primaire), des plus anciennes aux plus
 * récentes : début, fin, opération (Oracle : I, U, D), puis les colonnes de la table.
 */
export function rowHistoryStatement(
  provider: Provider,
  schema: string,
  table: string,
  columns: ColumnInfo[],
  key: RowKey[],
  period: Period | null,
): string | null {
  const q = (name: string) => quoteIdent(provider, name);
  const where = key
    .map((k) =>
      k.value === null
        ? `t.${q(k.column.name)} IS NULL`
        : `t.${q(k.column.name)} = ${literal(provider, k.value, k.meta)}`,
    )
    .join(' AND ');
  const list = columns.map((c) => `t.${q(c.name)}`).join(', ');
  const from = `${q(schema)}.${q(table)}`;
  if (provider === 'oracle') {
    return [
      `SELECT VERSIONS_STARTTIME AS ${HISTORY_FROM}, VERSIONS_ENDTIME AS ${HISTORY_TO},`,
      `  VERSIONS_OPERATION AS ${HISTORY_OPERATION}, ${list}`,
      `FROM ${from} VERSIONS BETWEEN TIMESTAMP MINVALUE AND MAXVALUE t`,
      `WHERE ${where}`,
      'ORDER BY VERSIONS_STARTSCN NULLS FIRST, VERSIONS_ENDSCN NULLS LAST',
    ].join('\n');
  }
  if (!period) return null;
  const bound = (name: string) => (period.implicit ? name : `t.${q(name)}`);
  return [
    `SELECT ${bound(period.start)} AS ${HISTORY_FROM}, ${bound(period.end)} AS ${HISTORY_TO},`,
    `  NULL AS ${HISTORY_OPERATION}, ${list}`,
    `FROM ${from} FOR SYSTEM_TIME ALL ${provider === 'sql-server' ? 'AS t' : 't'}`,
    `WHERE ${where}`,
    `ORDER BY ${bound(period.start)}`,
  ].join('\n');
}

/** Une version d'une ligne et les colonnes qui ont changé depuis la précédente. */
export interface RowVersion {
  from: CellValue;
  to: CellValue;
  /** Oracle : I (insertion), U (modification), D (suppression) ; ailleurs `null`. */
  operation: string | null;
  values: CellValue[];
  /** Colonne changée par rapport à la version précédente. */
  changed: boolean[];
  /** Version en cours (pas de fin, ou fin à l'infini des tables temporelles). */
  current: boolean;
}

/** Fin « à l'infini » d'une version en cours (SQL Server : 9999-12-31, MariaDB : 2038 ou 2106). */
const OPEN_END = /^(9999-12-31|2038-01-19|2106-02-07)/;

/** Versions d'une ligne lues par `rowHistoryStatement`. */
export function rowVersions(rows: Row[]): RowVersion[] {
  const out: RowVersion[] = [];
  for (const row of rows) {
    const values = row.slice(3);
    const previous = out[out.length - 1];
    const to = row[1];
    out.push({
      from: row[0],
      to,
      operation: row[2] === null ? null : String(row[2]).trim() || null,
      values,
      changed: values.map((v, i) => !!previous && !sameValue(previous.values[i], v)),
      current: to === null || OPEN_END.test(String(to)),
    });
  }
  return out;
}

const sameValue = (a: CellValue | undefined, b: CellValue) =>
  (a ?? null) === b || String(a ?? '') === String(b ?? '');

/** Masque chaînes et commentaires (même longueur) : les positions restent celles du texte. */
function masked(sql: string): string {
  return sql
    .replace(/'(?:[^']|'')*'/g, (s) => ' '.repeat(s.length))
    .replace(/--[^\n]*/g, (s) => ' '.repeat(s.length))
    .replace(/\/\*[\s\S]*?\*\//g, (s) => ' '.repeat(s.length));
}

const NAME = String.raw`(?:"[^"]+"|\[[^\]]+\]|` + '`[^`]+`' + String.raw`|[\w$#]+)`;
const TABLE_REF = new RegExp(String.raw`\bfrom\s+(${NAME}(?:\s*\.\s*${NAME})?)`, 'i');

/** Instant passé, exprimé pour la base (relatif à son horloge quand elle le permet). */
function pastClause(provider: Provider, minutes: number, now: Date): string {
  const n = Math.max(1, Math.round(minutes));
  if (provider === 'oracle') return `AS OF TIMESTAMP (SYSTIMESTAMP - INTERVAL '${n}' MINUTE)`;
  if (provider === 'mariadb')
    return `FOR SYSTEM_TIME AS OF TIMESTAMP (CURRENT_TIMESTAMP(6) - INTERVAL ${n} MINUTE)`;
  // SQL Server : instant en UTC (périodes des tables temporelles), sans expression permise.
  const at = new Date(now.getTime() - n * 60_000).toISOString().replace('Z', '');
  return `FOR SYSTEM_TIME AS OF '${at}'`;
}

/**
 * Requête simple sur une table (`gridEdit.singleTable`) relue à un instant passé, `minutes`
 * avant maintenant : la clause est placée juste après le nom de la table (avant son alias).
 */
export function asOfStatement(
  provider: Provider,
  sql: string,
  minutes: number,
  now = new Date(),
): string | null {
  if (!timeTravelSupported(provider)) return null;
  const m = TABLE_REF.exec(masked(sql));
  if (!m) return null;
  const end = m.index + m[0].length;
  return `${sql.slice(0, end)} ${pastClause(provider, minutes, now)}${sql.slice(end)}`;
}
