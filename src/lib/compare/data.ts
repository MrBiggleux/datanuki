// Comparaison des données d'une table : requêtes des deux côtés (mêmes colonnes, dans le même
// ordre, clé d'abord et triées par elle) pour le moteur, puis script qui met les lignes de B
// à l'image de A (INSERT, UPDATE, DELETE) d'après les différences gardées.

import { qualifiedName, quoteIdent } from '../sql/ident';
import type { CellValue, DataDiff, Provider, SnapshotTable } from '../types';

/** Clé utilisée pour rapprocher les lignes : clé primaire, index unique, ou toute la ligne. */
export type KeyKind = 'primary' | 'unique' | 'row';

export interface DataPlan {
  sqlA: string;
  sqlB: string;
  /** Colonnes comparées (noms de A), la clé d'abord. */
  columns: string[];
  /** Noms des mêmes colonnes dans B. */
  columnsB: string[];
  keyColumns: number;
  keyKind: KeyKind;
}

/**
 * Requêtes qui lisent les colonnes communes aux deux tables, la clé d'abord, triées par
 * elle : clé primaire de A (si B a ses colonnes), sinon index unique, sinon la ligne entière
 * (les lignes sont alors présentes ou non, jamais « modifiées »). `null` sans colonne commune.
 */
export function dataPlan(
  sides: [
    { provider: Provider; schema: string; table: SnapshotTable },
    { provider: Provider; schema: string; table: SnapshotTable },
  ],
  ignoreCase: boolean,
): DataPlan | null {
  const [a, b] = sides;
  const fold = ignoreCase ? (s: string) => s.toLowerCase() : (s: string) => s;
  const inB = new Map(b.table.columns.map((c) => [fold(c.name), c.name]));
  const common = a.table.columns.filter((c) => inB.has(fold(c.name))).map((c) => c.name);
  if (!common.length) return null;
  const usable = (names: string[]) => names.length > 0 && names.every((n) => common.includes(n));
  const primary = a.table.columns.filter((c) => c.primaryKey).map((c) => c.name);
  const unique = (a.table.design?.indexes ?? [])
    .filter((i) => i.unique)
    .map((i) => i.columns.map((c) => c.replace(/\s+(ASC|DESC)$/i, '')))
    .find(usable);
  const [key, keyKind]: [string[], KeyKind] = usable(primary)
    ? [primary, 'primary']
    : unique
      ? [unique, 'unique']
      : [common, 'row'];
  const columns = [...key, ...common.filter((c) => !key.includes(c))];
  const columnsB = columns.map((c) => inB.get(fold(c))!);
  return {
    sqlA: selectSql(a.provider, a.schema, a.table.name, columns, key.length),
    sqlB: selectSql(b.provider, b.schema, b.table.name, columnsB, key.length),
    columns,
    columnsB,
    keyColumns: key.length,
    keyKind,
  };
}

/** SELECT des colonnes d'une table, triées par les `keyColumns` premières. */
export function selectSql(
  provider: Provider,
  schema: string,
  table: string,
  names: string[],
  keyColumns: number,
) {
  const list = names.map((n) => quoteIdent(provider, n));
  return (
    `SELECT ${list.join(', ')}\nFROM ${qualifiedName(provider, { schema, name: table })}\n` +
    `ORDER BY ${list.slice(0, Math.max(keyColumns, 1)).join(', ')}`
  );
}

/** Littéral SQL d'une valeur lue. */
export function sqlLiteral(provider: Provider, value: CellValue): string {
  if (value === null) return 'NULL';
  if (typeof value === 'boolean') {
    if (provider === 'postgres' || provider === 'duckdb') return value ? 'TRUE' : 'FALSE';
    return value ? '1' : '0';
  }
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'NULL';
  // MySQL et MariaDB : la barre oblique inverse échappe dans une chaîne.
  const text =
    provider === 'mysql' || provider === 'mariadb' ? value.replace(/\\/g, '\\\\') : value;
  return `'${text.replace(/'/g, "''")}'`;
}

export interface DataScriptOptions {
  provider: Provider;
  schema: string;
  table: string;
  /** Colonnes de B, dans l'ordre des lignes de la comparaison (clé d'abord). */
  columns: string[];
  keyColumns: number;
  /** Colonnes auto-incrémentées de B (SQL Server : IDENTITY_INSERT pour les insérer). */
  identity: string[];
  /** Supprimer les lignes qui n'existent que dans B. */
  drop: boolean;
}

/**
 * Instructions qui mettent les lignes de B à l'image de A, pour les différences gardées
 * (`truncated` : la comparaison en a trouvé plus, le script est partiel).
 */
export function dataStatements(diff: DataDiff, options: DataScriptOptions): string[] {
  const { provider, columns, keyColumns } = options;
  const table = qualifiedName(provider, { schema: options.schema, name: options.table });
  const name = (i: number) => quoteIdent(provider, columns[i]);
  const where = (row: CellValue[]) =>
    columns
      .slice(0, keyColumns)
      .map((_, i) =>
        row[i] === null ? `${name(i)} IS NULL` : `${name(i)} = ${sqlLiteral(provider, row[i])}`,
      )
      .join(' AND ');
  const out: string[] = [];
  const inserts: string[] = [];
  for (const d of diff.differences) {
    if (d.kind === 'only-a' && d.a)
      inserts.push(
        `INSERT INTO ${table} (${columns.map((_, i) => name(i)).join(', ')})\nVALUES (${d.a
          .map((v) => sqlLiteral(provider, v))
          .join(', ')})`,
      );
    else if (d.kind === 'changed' && d.a && d.b) {
      const changed = d.changed ?? [];
      if (!changed.length) continue;
      out.push(
        `UPDATE ${table}\nSET ${changed.map((i) => `${name(i)} = ${sqlLiteral(provider, d.a![i])}`).join(', ')}\nWHERE ${where(d.b)}`,
      );
    } else if (d.kind === 'only-b' && d.b && options.drop)
      out.push(`DELETE FROM ${table}\nWHERE ${where(d.b)}`);
  }
  // Valeurs d'une colonne IDENTITY reprises telles quelles : SQL Server le refuse sans
  // IDENTITY_INSERT.
  const identity =
    provider === 'sql-server' &&
    inserts.length > 0 &&
    columns.some((c) => options.identity.includes(c));
  if (identity) out.push(`SET IDENTITY_INSERT ${table} ON`);
  out.push(...inserts);
  if (identity) out.push(`SET IDENTITY_INSERT ${table} OFF`);
  return out;
}
