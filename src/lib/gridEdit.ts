// Modification des données dans la grille des résultats : table d'où viennent les lignes,
// colonnes modifiables, changements en attente (cellules modifiées, lignes ajoutées ou
// supprimées) et instructions qui les appliquent (UPDATE, INSERT, DELETE), avec des valeurs
// écrites selon la base. Module sans état, testé (gridEdit.test.ts).

import { binaryLiteral } from './binaryText';
import { statementTables } from './sql/complete';
import { quoteIdent } from './sql/ident';
import type { CellValue, ColumnInfo, ColumnMeta, Provider, Row } from './types';

/** Table modifiable d'un résultat : son nom, ses colonnes et sa clé primaire. */
export interface EditTarget {
  schema: string;
  table: string;
  /** Colonnes de la table (types, clé primaire). */
  columns: ColumnInfo[];
  /** Pour chaque colonne du résultat : colonne de la table, ou `null` (calculée, en double). */
  mapping: (ColumnInfo | null)[];
}

/** Pourquoi un résultat n'est pas modifiable (message traduit par l'interface). */
export type ReadOnlyReason = 'query' | 'no-key' | 'key-missing' | 'key-masked';

/** Changements en attente d'un résultat. */
export interface GridChanges {
  /** Valeurs modifiées, par ligne du résultat puis par colonne. */
  edits: Record<number, Record<number, CellValue>>;
  /** Lignes du résultat à supprimer. */
  deleted: number[];
  /** Lignes ajoutées (toutes les colonnes du résultat ; `undefined` : valeur par défaut). */
  inserted: (CellValue | undefined)[][];
}

export const NO_CHANGES: GridChanges = { edits: {}, deleted: [], inserted: [] };

export const changeCount = (c: GridChanges) =>
  Object.values(c.edits).reduce((n, row) => n + Object.keys(row).length, 0) +
  c.deleted.length +
  c.inserted.length;

const unquote = (ident: string) =>
  /^["[`]/.test(ident) ? ident.slice(1, -1).replace(/""/g, '"').replace(/]]/g, ']') : ident;

/** Mots qui font d'une requête autre chose que la lecture d'une seule table. */
const NOT_SIMPLE =
  /\b(join|group\s+by|having|union|intersect|except|minus|distinct|connect\s+by|pivot|unpivot|over\s*\()/i;

/**
 * Table lue par une requête simple (`SELECT … FROM table [alias] [WHERE …] [ORDER BY …]`) :
 * chemin `[schéma, table]` ou `[table]`, sinon `null` (jointure, regroupement, sous-requête
 * dans le FROM, plusieurs tables…). Chaînes et commentaires ne trompent pas l'analyse.
 */
export function singleTable(sql: string): string[] | null {
  const text = sql
    .replace(/'(?:[^']|'')*'/g, "''")
    .replace(/--[^\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ');
  if (!/^\s*select\b/i.test(text) || NOT_SIMPLE.test(text)) return null;
  // Une seule clause FROM (pas de sous-requête qui lit une autre table).
  if ((text.match(/\bfrom\b/gi) ?? []).length !== 1) return null;
  const tables = statementTables(sql);
  if (tables.length !== 1) return null;
  const path = tables[0].path.map(unquote);
  return path.length <= 2 ? path : null;
}

/** Même nom de colonne : exact, sinon sans la casse (le résultat peut la changer). */
function columnOf(columns: ColumnInfo[], name: string): ColumnInfo | undefined {
  return (
    columns.find((c) => c.name === name) ??
    columns.find((c) => c.name.toLowerCase() === name.toLowerCase())
  );
}

/**
 * Colonnes du résultat rapprochées de celles de la table ; modifiable si toute la clé
 * primaire est dans le résultat (elle désigne la ligne).
 */
export function editTarget(
  schema: string,
  table: string,
  columns: ColumnInfo[],
  result: ColumnMeta[],
): EditTarget | ReadOnlyReason {
  const key = columns.filter((c) => c.primaryKey);
  if (key.length === 0) return 'no-key';
  const seen = new Map<string, number>();
  for (const c of result) seen.set(c.name.toLowerCase(), (seen.get(c.name.toLowerCase()) ?? 0) + 1);
  const mapping = result.map((c) =>
    (seen.get(c.name.toLowerCase()) ?? 0) > 1 ? null : (columnOf(columns, c.name) ?? null),
  );
  if (!key.every((k) => mapping.includes(k))) return 'key-missing';
  // Clé masquée (données masquées) : elle ne désignerait plus la bonne ligne.
  if (result.some((c, i) => c.masked && mapping[i]?.primaryKey)) return 'key-masked';
  return { schema, table, columns, mapping };
}

/** La colonne du résultat se modifie-t-elle ? (pas les valeurs binaires, montrées abrégées) */
export const editableColumn = (target: EditTarget, meta: ColumnMeta, index: number) =>
  !!target.mapping[index] && meta.kind !== 'binary' && !meta.masked;

const NUMBER = /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIMESTAMP =
  /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?( ?([+-]\d{2}:?\d{2}|Z|[A-Za-z_/]+))?$/;

/**
 * Valeur écrite dans une instruction, selon la base et le type de la colonne : nombres tels
 * quels, booléens, dates d'Oracle en littéraux ANSI (pas de dépendance au format de la
 * session), texte entre apostrophes (N'…' pour SQL Server, barres obliques doublées pour
 * MySQL et MariaDB), valeur binaire courte en littéral binaire de la base (`HEXTORAW('…')`,
 * `0x…`, `X'…'` : `binaryLiteral`).
 */
export function literal(provider: Provider, value: CellValue, meta: ColumnMeta): string {
  if (value === null) return 'NULL';
  if (meta.kind === 'binary' && typeof value === 'string') {
    const binary = binaryLiteral(provider, value);
    if (binary !== null) return binary;
  }
  if (typeof value === 'boolean') {
    if (provider === 'postgres' || provider === 'duckdb') return value ? 'TRUE' : 'FALSE';
    return value ? '1' : '0';
  }
  const text = String(value);
  if (meta.kind === 'number' && NUMBER.test(text.trim())) return text.trim();
  if (meta.kind === 'bool' && /^(true|false|1|0)$/i.test(text.trim())) {
    const on = /^(true|1)$/i.test(text.trim());
    return literal(provider, on, meta);
  }
  let quoted = text.replace(/'/g, "''");
  if (provider === 'mysql' || provider === 'mariadb') quoted = quoted.replace(/\\/g, '\\\\');
  if (provider === 'oracle' && meta.kind === 'date') {
    if (DATE.test(text)) return `DATE '${quoted}'`;
    if (TIMESTAMP.test(text)) return `TIMESTAMP '${quoted.replace('T', ' ')}'`;
  }
  return provider === 'sql-server' ? `N'${quoted}'` : `'${quoted}'`;
}

/** Nom de la table modifiée dans les instructions (sans `main.` pour SQLite et DuckDB). */
export function targetTable(provider: Provider, target: EditTarget): string {
  const q = (name: string) => quoteIdent(provider, name);
  return (provider === 'sqlite' || provider === 'duckdb') && target.schema === 'main'
    ? q(target.table)
    : `${q(target.schema)}.${q(target.table)}`;
}

/** Condition sur la clé primaire d'une ligne (valeurs du résultat). */
export function keyCondition(
  provider: Provider,
  target: EditTarget,
  result: ColumnMeta[],
  row: (CellValue | undefined)[],
): string {
  return result
    .map((_, i) => i)
    .filter((i) => target.mapping[i]?.primaryKey)
    .map((i) => {
      const name = quoteIdent(provider, target.mapping[i]!.name);
      const value = row[i] ?? null;
      return value === null
        ? `${name} IS NULL`
        : `${name} = ${literal(provider, value, result[i])}`;
    })
    .join(' AND ');
}

/** Condition qui désigne plusieurs lignes : `IN (…)` quand la clé n'a qu'une colonne. */
export function rowsCondition(
  provider: Provider,
  target: EditTarget,
  result: ColumnMeta[],
  rows: (CellValue | undefined)[][],
): string {
  const key = result.map((_, i) => i).filter((i) => target.mapping[i]?.primaryKey);
  if (key.length !== 1 || rows.length < 2)
    return rows
      .map((row) => keyCondition(provider, target, result, row))
      .map((c) => (rows.length > 1 ? `(${c})` : c))
      .join(' OR ');
  const values = rows.map((row) => literal(provider, row[key[0]] ?? null, result[key[0]]));
  return `${quoteIdent(provider, target.mapping[key[0]]!.name)} IN (${values.join(', ')})`;
}

/** Instructions qui appliquent les changements, dans l'ordre : suppressions, modifications, ajouts. */
export function changeStatements(
  provider: Provider,
  target: EditTarget,
  result: ColumnMeta[],
  rows: Row[],
  changes: GridChanges,
): string[] {
  const q = (name: string) => quoteIdent(provider, name);
  const table = targetTable(provider, target);
  const where = (row: Row) => keyCondition(provider, target, result, row);
  const out: string[] = [];
  const deleted = new Set(changes.deleted);
  for (const index of [...deleted].sort((a, b) => a - b))
    out.push(`DELETE FROM ${table} WHERE ${where(rows[index])}`);
  for (const [rowText, cells] of Object.entries(changes.edits)) {
    const index = Number(rowText);
    if (deleted.has(index) || !rows[index]) continue;
    const sets = Object.entries(cells)
      .filter(([col]) => target.mapping[Number(col)])
      .map(([col, value]) => {
        const i = Number(col);
        return `${q(target.mapping[i]!.name)} = ${literal(provider, value, result[i])}`;
      });
    if (sets.length) out.push(`UPDATE ${table} SET ${sets.join(', ')} WHERE ${where(rows[index])}`);
  }
  for (const row of changes.inserted) {
    const cols = row
      .map((value, i) => ({ value, i }))
      .filter(({ value, i }) => value !== undefined && target.mapping[i]);
    // Rien de saisi : valeurs par défaut de toutes les colonnes.
    if (cols.length === 0) {
      if (provider === 'mysql' || provider === 'mariadb')
        out.push(`INSERT INTO ${table} () VALUES ()`);
      else if (provider === 'oracle')
        out.push(`INSERT INTO ${table} (${q(target.columns[0].name)}) VALUES (DEFAULT)`);
      else out.push(`INSERT INTO ${table} DEFAULT VALUES`);
      continue;
    }
    const names = cols.map(({ i }) => q(target.mapping[i]!.name)).join(', ');
    const values = cols.map(({ value, i }) => literal(provider, value!, result[i])).join(', ');
    out.push(`INSERT INTO ${table} (${names}) VALUES (${values})`);
  }
  return out;
}

/** Valeur affichée d'une cellule : modifiée si elle l'a été, sinon celle lue. */
export function shownValue(
  changes: GridChanges,
  rows: Row[],
  row: number,
  col: number,
): CellValue | undefined {
  if (row >= rows.length) return changes.inserted[row - rows.length]?.[col];
  const edited = changes.edits[row];
  return edited && col in edited ? edited[col] : rows[row][col];
}

/** Changement d'une cellule : retiré s'il ramène la valeur lue. */
export function withEdit(
  changes: GridChanges,
  rows: Row[],
  row: number,
  col: number,
  value: CellValue,
): GridChanges {
  if (row >= rows.length) {
    const inserted = changes.inserted.map((r, i) =>
      i === row - rows.length ? r.map((v, c) => (c === col ? value : v)) : r,
    );
    return { ...changes, inserted };
  }
  const cells = { ...changes.edits[row] };
  if (rows[row][col] === value) delete cells[col];
  else cells[col] = value;
  const edits = { ...changes.edits };
  if (Object.keys(cells).length) edits[row] = cells;
  else delete edits[row];
  return { ...changes, edits };
}

/**
 * Lignes supprimées (`remove`), ou rétablies ; une ligne ajoutée puis supprimée disparaît tout
 * simplement. En une fois : retirer une ligne ajoutée décale les numéros des suivantes.
 */
export function withDeleted(
  changes: GridChanges,
  rows: Row[],
  indexes: readonly number[],
  remove: boolean,
): GridChanges {
  const targets = new Set(indexes);
  const others = changes.deleted.filter((r) => !targets.has(r));
  if (!remove) return { ...changes, deleted: others };
  return {
    ...changes,
    deleted: [...others, ...[...targets].filter((r) => r < rows.length)],
    inserted: changes.inserted.filter((_, i) => !targets.has(rows.length + i)),
  };
}

/** Lignes ajoutées : copies de `copies` sans leur clé primaire, ou une ligne vide (`undefined`). */
export function withInserted(
  changes: GridChanges,
  target: EditTarget,
  copies: readonly (Row | undefined)[] = [undefined],
): GridChanges {
  const added = copies.map((copy) =>
    target.mapping.map((column, i) =>
      copy && column && !column.primaryKey && !column.autoIncrement ? copy[i] : undefined,
    ),
  );
  return { ...changes, inserted: [...changes.inserted, ...added] };
}
