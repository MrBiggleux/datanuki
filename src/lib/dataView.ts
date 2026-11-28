// Feuille « Données » d'une table (« Modifier les données » de l'arborescence) : requête de
// lecture construite à partir d'un filtre SQL libre, de filtres par colonne et d'un tri
// fait par la base ; frise temporelle d'une colonne de date (nombre de lignes par heure,
// jour, semaine, mois ou année). Sans état et testé (`dataView.test.ts`) ; actions :
// `lib/dataViewActions.ts`, vue : `DataSheet.tsx`.

import { qualifiedName, quoteIdent } from './sql/ident';
import type { ColumnInfo, DbObject, Provider } from './types';

export type FilterOp =
  | '='
  | '<>'
  | '<'
  | '<='
  | '>'
  | '>='
  | 'contains'
  | 'starts'
  | 'not-contains'
  | 'in'
  | 'between'
  | 'null'
  | 'not-null';

export const FILTER_OPS: readonly FilterOp[] = [
  '=',
  '<>',
  '<',
  '<=',
  '>',
  '>=',
  'contains',
  'starts',
  'not-contains',
  'in',
  'between',
  'null',
  'not-null',
];

/** Filtre sur une colonne (puce de la barre de filtres). */
export interface DataFilter {
  id: string;
  column: string;
  op: FilterOp;
  value?: string;
  /** Borne haute de `between`. */
  value2?: string;
  /** Désactivé : gardé mais pas appliqué. */
  off?: boolean;
}

export interface DataOrder {
  column: string;
  dir: 'asc' | 'desc';
}

/** Réglages de la feuille « Données ». */
export interface DataView {
  object: DbObject;
  /** Condition SQL libre (sans le mot WHERE). */
  where: string;
  filters: DataFilter[];
  order: DataOrder[];
  /** Colonne de date de la frise ; `null` : frise masquée. */
  timeColumn?: string | null;
}

/** Nature d'une colonne pour écrire ses littéraux. */
export type ValueKind = 'number' | 'date' | 'text' | 'bool';

export function kindOf(dataType: string): ValueKind {
  const t = dataType.toLowerCase();
  if (/^(bool|boolean|bit)\b/.test(t)) return 'bool';
  if (/interval/.test(t)) return 'text';
  if (/date|time/.test(t)) return 'date';
  if (/int|num|dec|float|real|double|money|serial|number/.test(t)) return 'number';
  return 'text';
}

/** Colonnes de date d'une table (candidates de la frise), dans leur ordre. */
export const dateColumns = (columns: Pick<ColumnInfo, 'name' | 'dataType'>[]) =>
  columns.filter((c) => kindOf(c.dataType) === 'date').map((c) => c.name);

const NUMBER = /^[-+]?(\d+(\.\d*)?|\.\d+)([eE][-+]?\d+)?$/;
const quote = (text: string) => `'${text.replace(/'/g, "''")}'`;

/** Littéral SQL d'une valeur saisie, selon la nature de la colonne et la base. */
export function valueLiteral(provider: Provider, kind: ValueKind, raw: string): string {
  const value = raw.trim();
  if (kind === 'number' && NUMBER.test(value)) return value;
  if (kind === 'bool' && /^(true|false|0|1)$/i.test(value))
    return provider === 'sql-server' || provider === 'oracle' || provider === 'sqlite'
      ? /^(true|1)$/i.test(value)
        ? '1'
        : '0'
      : value.toUpperCase();
  if (kind === 'date' && provider === 'oracle') {
    const m = value.match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}(?::\d{2})?))?/);
    if (m)
      return m[2]
        ? `TIMESTAMP '${m[1]} ${m[2].length === 5 ? `${m[2]}:00` : m[2]}'`
        : `DATE '${m[1]}'`;
  }
  return quote(value);
}

/** Motif LIKE échappé (`%`, `_`). */
const likePattern = (value: string, start: string, end: string) =>
  quote(`${start}${value.replace(/[\\%_]/g, (c) => `\\${c}`)}${end}`);

/** Condition SQL d'un filtre ; `null` s'il est incomplet. */
export function filterCondition(
  provider: Provider,
  filter: DataFilter,
  kind: ValueKind,
): string | null {
  const col = quoteIdent(provider, filter.column);
  const v = filter.value ?? '';
  const lit = (raw: string) => valueLiteral(provider, kind, raw);
  const escape = provider === 'mysql' || provider === 'mariadb' ? " ESCAPE '\\\\'" : " ESCAPE '\\'";
  switch (filter.op) {
    case 'null':
      return `${col} IS NULL`;
    case 'not-null':
      return `${col} IS NOT NULL`;
    case 'contains':
    case 'starts':
    case 'not-contains': {
      if (!v) return null;
      const pattern = likePattern(v, filter.op === 'starts' ? '' : '%', '%');
      const text =
        kind === 'text'
          ? col
          : `CAST(${col} AS ${provider === 'oracle' ? 'VARCHAR2(4000)' : provider === 'sql-server' ? 'NVARCHAR(4000)' : provider === 'mysql' || provider === 'mariadb' ? 'CHAR' : 'TEXT'})`;
      return `${text} ${filter.op === 'not-contains' ? 'NOT LIKE' : 'LIKE'} ${pattern}${escape}`;
    }
    case 'in': {
      const items = v
        .split(/[\n,;]/)
        .map((s) => s.trim())
        .filter(Boolean);
      return items.length ? `${col} IN (${items.map(lit).join(', ')})` : null;
    }
    case 'between':
      if (!v && !filter.value2) return null;
      if (!filter.value2) return `${col} >= ${lit(v)}`;
      if (!v) return `${col} <= ${lit(filter.value2)}`;
      return `${col} BETWEEN ${lit(v)} AND ${lit(filter.value2)}`;
    default:
      return v === '' && kind !== 'text' ? null : `${col} ${filter.op} ${lit(v)}`;
  }
}

/** Conditions appliquées (filtre libre et filtres actifs), sauf ceux exclus. */
export function conditions(
  provider: Provider,
  view: Pick<DataView, 'where' | 'filters'>,
  kinds: Map<string, ValueKind>,
  except?: (filter: DataFilter) => boolean,
): string[] {
  const out: string[] = [];
  if (view.where.trim()) out.push(`(${view.where.trim()})`);
  for (const f of view.filters) {
    if (f.off || except?.(f)) continue;
    const condition = filterCondition(provider, f, kinds.get(f.column.toLowerCase()) ?? 'text');
    if (condition) out.push(condition);
  }
  return out;
}

const whereClause = (parts: string[]) => (parts.length ? ` WHERE ${parts.join(' AND ')}` : '');

/**
 * Requête de la feuille : la table, ses conditions et son tri ; `limit` : lignes lues au plus
 * (absent : toute la table, pour « Toutes les lignes »).
 */
export function dataQuery(
  provider: Provider,
  view: DataView,
  kinds: Map<string, ValueKind>,
  limit?: number,
): string {
  const table = qualifiedName(provider, view.object);
  const where = whereClause(conditions(provider, view, kinds));
  const order = view.order.length
    ? ` ORDER BY ${view.order.map((o) => `${quoteIdent(provider, o.column)} ${o.dir.toUpperCase()}`).join(', ')}`
    : '';
  if (limit === undefined) return `SELECT * FROM ${table}${where}${order}`;
  switch (provider) {
    case 'sql-server':
      return `SELECT TOP ${limit} * FROM ${table}${where}${order}`;
    case 'oracle':
      return `SELECT * FROM ${table}${where}${order} FETCH FIRST ${limit} ROWS ONLY`;
    default:
      return `SELECT * FROM ${table}${where}${order} LIMIT ${limit}`;
  }
}

/** Ordre de tri après un clic sur l'en-tête (ou un choix du menu) : une seule colonne. */
export function nextOrder(
  order: DataOrder[],
  column: string,
  dir?: DataOrder['dir'] | null,
): DataOrder[] {
  if (dir !== undefined) return dir ? [{ column, dir }] : [];
  const current = order.find((o) => o.column === column);
  if (!current) return [{ column, dir: 'asc' }];
  return current.dir === 'asc' ? [{ column, dir: 'desc' }] : [];
}

/* ── Frise temporelle ────────────────────────────────────────────────────── */

export type Bucket = 'hour' | 'day' | 'week' | 'month' | 'year';

/** Pas de la frise d'après l'étendue des dates : environ 20 à 150 barres. */
export function bucketFor(min: Date, max: Date): Bucket {
  const days = (max.getTime() - min.getTime()) / 86_400_000;
  // Une seule date (ou presque) : par jour, pas par heure.
  if (days < 1 / 24) return 'day';
  if (days <= 3) return 'hour';
  if (days <= 120) return 'day';
  if (days <= 2 * 365) return 'week';
  if (days <= 12 * 365) return 'month';
  return 'year';
}

/** Expression SQL du début de la période d'une date, selon la base. */
export function bucketExpression(provider: Provider, column: string, bucket: Bucket): string {
  const c = quoteIdent(provider, column);
  switch (provider) {
    case 'postgres':
    case 'duckdb':
      return `date_trunc('${bucket}', ${c})`;
    case 'oracle':
      return `TRUNC(${c}, '${{ hour: 'HH', day: 'DD', week: 'IW', month: 'MM', year: 'YYYY' }[bucket]}')`;
    case 'sql-server':
      return `DATEADD(${bucket}, DATEDIFF(${bucket}, 0, ${c}), 0)`;
    case 'mysql':
    case 'mariadb':
      return {
        hour: `DATE_FORMAT(${c}, '%Y-%m-%d %H:00:00')`,
        day: `DATE(${c})`,
        week: `DATE(DATE_SUB(${c}, INTERVAL WEEKDAY(${c}) DAY))`,
        month: `DATE_FORMAT(${c}, '%Y-%m-01')`,
        year: `DATE_FORMAT(${c}, '%Y-01-01')`,
      }[bucket];
    default:
      return {
        hour: `strftime('%Y-%m-%d %H:00:00', ${c})`,
        day: `date(${c})`,
        week: `date(${c}, 'weekday 1', '-7 days')`,
        month: `strftime('%Y-%m-01', ${c})`,
        year: `strftime('%Y-01-01', ${c})`,
      }[bucket];
  }
}

/** Plus petite et plus grande date de la colonne, avec les autres filtres. */
export function rangeQuery(
  provider: Provider,
  view: DataView,
  kinds: Map<string, ValueKind>,
  column: string,
): string {
  const c = quoteIdent(provider, column);
  const where = whereClause(
    conditions(provider, view, kinds, (f) => f.column === column && f.op === 'between'),
  );
  return `SELECT MIN(${c}), MAX(${c}) FROM ${qualifiedName(provider, view.object)}${where}`;
}

/** Nombre de lignes par période (la frise ne tient pas compte de son propre filtre). */
export function timelineQuery(
  provider: Provider,
  view: DataView,
  kinds: Map<string, ValueKind>,
  column: string,
  bucket: Bucket,
): string {
  const expr = bucketExpression(provider, column, bucket);
  const parts = [
    ...conditions(provider, view, kinds, (f) => f.column === column && f.op === 'between'),
    `${quoteIdent(provider, column)} IS NOT NULL`,
  ];
  return `SELECT ${expr} AS period, COUNT(*) AS n FROM ${qualifiedName(provider, view.object)}${whereClause(parts)} GROUP BY ${expr} ORDER BY 1`;
}

/** Début de la période suivante (borne haute d'une sélection sur la frise). */
export function nextPeriod(start: Date, bucket: Bucket): Date {
  const d = new Date(start);
  if (bucket === 'hour') d.setHours(d.getHours() + 1);
  else if (bucket === 'day') d.setDate(d.getDate() + 1);
  else if (bucket === 'week') d.setDate(d.getDate() + 7);
  else if (bucket === 'month') d.setMonth(d.getMonth() + 1);
  else d.setFullYear(d.getFullYear() + 1);
  return d;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Date en texte de filtre (`AAAA-MM-JJ` ou `AAAA-MM-JJ HH:MM:SS`), heure locale. */
export function dateText(d: Date, withTime: boolean): string {
  const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return withTime
    ? `${day} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
    : day;
}

/** Date lue dans une valeur de la base (`2026-03-12`, `2026-03-12 09:15:00`, ISO). */
export function parseDate(value: unknown): Date | null {
  if (value === null || value === undefined) return null;
  const m = String(value).match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0));
}

/**
 * Filtre de la période choisie sur la frise (de `from` au début de la période suivant `to`) :
 * remplace celui de la colonne s'il y en a un.
 */
export function withPeriod(
  filters: DataFilter[],
  column: string,
  from: Date,
  to: Date,
  bucket: Bucket,
  id: string,
): DataFilter[] {
  const withTime = bucket === 'hour';
  const end = new Date(nextPeriod(to, bucket).getTime() - 1000);
  const filter: DataFilter = {
    id,
    column,
    op: 'between',
    value: dateText(from, withTime),
    value2: dateText(end, true),
  };
  return [...filters.filter((f) => !(f.column === column && f.op === 'between')), filter];
}
