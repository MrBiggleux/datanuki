// Profil d'une colonne de résultat (menu de l'en-tête de la grille) : lignes, NULL, valeurs
// distinctes, minimum, maximum, moyenne, longueurs, valeurs les plus fréquentes et
// répartition des nombres ou des dates. Calculé sur les lignes déjà lues, ou sur tout le
// résultat par deux requêtes d'agrégat autour de la requête de la feuille (résultat tronqué).
// Une colonne masquée par le moteur n'y montre que des comptages : ses valeurs les plus
// fréquentes reviennent sous le nom de la colonne, donc masquées par les mêmes règles.
// Module sans état, testé (`columnProfile.test.ts`) ; vue : `ColumnProfile.tsx`.

import { toNumber, toTime } from './chart';
import { quoteIdent } from './sql/ident';
import type { CellValue, ColumnMeta, Provider, Row } from './types';

/** Valeurs les plus fréquentes montrées. */
export const TOP_VALUES = 8;
/** Barres de la répartition des nombres ou des dates. */
export const HISTOGRAM_BINS = 12;

export interface ProfileValue {
  value: CellValue;
  count: number;
}

export interface HistogramBin {
  from: number;
  to: number;
  count: number;
}

export interface ColumnProfile {
  /** Lignes déjà lues, ou tout le résultat (requête). */
  scope: 'loaded' | 'all';
  total: number;
  nulls: number;
  distinct: number | null;
  /** Textes vides ou faits d'espaces (colonnes de texte). */
  blanks: number | null;
  min: CellValue;
  max: CellValue;
  avg: number | null;
  /** Longueurs des textes, en caractères. */
  lengths: { min: number; max: number } | null;
  top: ProfileValue[];
  /** Répartition des nombres ou des dates (`kind`), absente quand les valeurs sont peu nombreuses. */
  histogram: { kind: 'number' | 'date'; bins: HistogramBin[] } | null;
}

const keyOf = (value: CellValue) => `${typeof value}:${String(value)}`;

/** Ordre de deux valeurs non nulles : nombres, dates, sinon texte (ordre naturel). */
function compareValues(a: CellValue, b: CellValue): number {
  const na = toNumber(a);
  const nb = toNumber(b);
  if (na !== null && nb !== null) return na - nb;
  const ta = toTime(a);
  const tb = toTime(b);
  if (ta !== null && tb !== null) return ta - tb;
  return String(a).localeCompare(String(b), undefined, { numeric: true });
}

/** Colonne dont les valeurs se comparent (minimum, maximum, tri des valeurs). */
const ordered = (column: ColumnMeta) =>
  column.kind === 'number' || column.kind === 'text' || column.kind === 'date';

function histogram(points: number[]): HistogramBin[] | null {
  if (points.length < 2) return null;
  let min = Infinity;
  let max = -Infinity;
  for (const p of points) {
    if (p < min) min = p;
    if (p > max) max = p;
  }
  if (min === max) return null;
  const step = (max - min) / HISTOGRAM_BINS;
  const bins = Array.from({ length: HISTOGRAM_BINS }, (_, i) => ({
    from: min + i * step,
    to: i === HISTOGRAM_BINS - 1 ? max : min + (i + 1) * step,
    count: 0,
  }));
  for (const p of points) bins[Math.min(HISTOGRAM_BINS - 1, Math.floor((p - min) / step))].count++;
  return bins;
}

/** Profil de la colonne `index` sur les lignes déjà lues. */
export function localProfile(column: ColumnMeta, rows: Row[], index: number): ColumnProfile {
  const counts = new Map<string, ProfileValue>();
  let nulls = 0;
  let blanks = 0;
  let minLength = Infinity;
  let maxLength = -Infinity;
  const numbers: number[] = [];
  const times: number[] = [];
  let min: CellValue = null;
  let max: CellValue = null;
  const text = column.kind === 'text';
  const comparable = ordered(column) && !column.masked;
  for (const row of rows) {
    const value = row[index] ?? null;
    if (value === null) {
      nulls++;
      continue;
    }
    const key = keyOf(value);
    const known = counts.get(key);
    if (known) known.count++;
    else counts.set(key, { value, count: 1 });
    if (text && typeof value === 'string') {
      if (value.trim() === '') blanks++;
      minLength = Math.min(minLength, value.length);
      maxLength = Math.max(maxLength, value.length);
    }
    if (column.kind === 'number') {
      const n = toNumber(value);
      if (n !== null) numbers.push(n);
    } else if (column.kind === 'date') {
      const t = toTime(value);
      if (t !== null) times.push(t);
    }
    if (comparable) {
      if (min === null || compareValues(value, min) < 0) min = value;
      if (max === null || compareValues(value, max) > 0) max = value;
    }
  }
  const values = [...counts.values()];
  const top = values
    .sort((a, b) => b.count - a.count || compareValues(a.value, b.value))
    .slice(0, TOP_VALUES);
  const many = counts.size > TOP_VALUES;
  const bins =
    !many || column.masked
      ? null
      : column.kind === 'number'
        ? histogram(numbers)
        : column.kind === 'date'
          ? histogram(times)
          : null;
  return {
    scope: 'loaded',
    total: rows.length,
    nulls,
    // Valeurs masquées : leur nombre distinct dépend de la méthode, pas des données.
    distinct: column.masked ? null : counts.size,
    blanks: text ? blanks : null,
    min,
    max,
    avg:
      numbers.length && !column.masked ? numbers.reduce((s, n) => s + n, 0) / numbers.length : null,
    lengths: text && minLength !== Infinity ? { min: minLength, max: maxLength } : null,
    top,
    histogram: bins && { kind: column.kind === 'date' ? 'date' : 'number', bins },
  };
}

/** Texte de la requête sans ses commentaires ni ses chaînes, de même longueur (repérage). */
function blanked(sql: string): string {
  return sql.replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"|\[[^\]]*\]|--[^\n]*|\/\*[\s\S]*?\*\//g, (m) =>
    ' '.repeat(m.length),
  );
}

/**
 * Requête sans son ORDER BY final (refusé dans une table dérivée par SQL Server, inutile pour
 * compter), sauf quand une limite en dépend (TOP, LIMIT, FETCH, OFFSET) : elle est gardée.
 */
export function withoutOrderBy(sql: string): string {
  const text = sql.trim().replace(/;\s*$/, '');
  const plain = blanked(text);
  if (/\b(top|limit|fetch|offset)\b/i.test(plain)) return text;
  let depth = 0;
  let last = -1;
  const re = /[()]|\border\s+by\b/gi;
  for (let m = re.exec(plain); m; m = re.exec(plain)) {
    if (m[0] === '(') depth++;
    else if (m[0] === ')') depth--;
    else if (depth === 0) last = m.index;
  }
  return last < 0 ? text : text.slice(0, last).trimEnd();
}

/** Grands objets et types que la base ne sait ni comparer ni regrouper. */
function groupable(provider: Provider, column: ColumnMeta): boolean {
  if (!ordered(column) && column.kind !== 'bool') return false;
  const type = column.typeName.toUpperCase();
  if (provider === 'oracle' && /LOB|LONG|XMLTYPE/.test(type)) return false;
  if (provider === 'sql-server' && /^(N?TEXT|IMAGE|XML|SQL_VARIANT)$/.test(type)) return false;
  return true;
}

export interface ProfileQueries {
  /** COUNT(*), COUNT(c), puis selon la colonne : COUNT(DISTINCT), MIN, MAX, AVG, longueurs, blancs. */
  summary: string;
  /** Valeurs les plus fréquentes (valeur sous le nom de la colonne, nombre). */
  top: string | null;
  /** Colonnes de `summary`, dans l'ordre. */
  fields: SummaryField[];
}

export type SummaryField =
  'total' | 'filled' | 'distinct' | 'min' | 'max' | 'avg' | 'lenMin' | 'lenMax' | 'blanks';

const LENGTH: Partial<Record<Provider, string>> = { 'sql-server': 'LEN' };

/**
 * Requêtes du profil sur tout le résultat de `query` ; `null` quand la base ne s'y prête pas
 * (Salesforce, CTE sous SQL Server, qui la refuse dans une table dérivée).
 */
export function profileQueries(
  provider: Provider,
  query: string,
  column: ColumnMeta,
): ProfileQueries | null {
  if (provider === 'salesforce') return null;
  const base = withoutOrderBy(query);
  if (!/^\s*(select|with)\b/i.test(blanked(base))) return null;
  if (provider === 'sql-server' && /^\s*with\b/i.test(blanked(base))) return null;
  const c = quoteIdent(provider, column.name);
  const from = `FROM (\n${base}\n) q`;
  const grouped = groupable(provider, column);
  const values = grouped && !column.masked && column.kind !== 'bool';
  const parts: [SummaryField, string][] = [
    ['total', 'COUNT(*)'],
    ['filled', `COUNT(${c})`],
  ];
  if (grouped) parts.push(['distinct', `COUNT(DISTINCT ${c})`]);
  if (values) parts.push(['min', `MIN(${c})`], ['max', `MAX(${c})`]);
  if (values && column.kind === 'number') parts.push(['avg', `AVG(${c} * 1.0)`]);
  if (values && column.kind === 'text') {
    const len = LENGTH[provider] ?? 'LENGTH';
    const trim = provider === 'sql-server' ? `LTRIM(RTRIM(${c}))` : `TRIM(${c})`;
    parts.push(
      ['lenMin', `MIN(${len}(${c}))`],
      ['lenMax', `MAX(${len}(${c}))`],
      ['blanks', `SUM(CASE WHEN ${trim} = '' THEN 1 ELSE 0 END)`],
    );
  }
  const summary = `SELECT ${parts.map(([f, e]) => `${e} AS p_${f.toLowerCase()}`).join(', ')}\n${from}`;
  let top: string | null = null;
  if (grouped) {
    const select = `${c} AS ${c}, COUNT(*) AS p_count`;
    const rest = `${from}\nGROUP BY ${c}\nORDER BY COUNT(*) DESC`;
    top =
      provider === 'sql-server'
        ? `SELECT TOP ${TOP_VALUES} ${select}\n${rest}`
        : provider === 'oracle'
          ? `SELECT ${select}\n${rest}\nFETCH FIRST ${TOP_VALUES} ROWS ONLY`
          : `SELECT ${select}\n${rest}\nLIMIT ${TOP_VALUES}`;
  }
  return { summary, top, fields: parts.map(([f]) => f) };
}

const count = (value: CellValue | undefined): number | null => {
  const n = value === undefined ? null : toNumber(value);
  return n === null ? null : Math.round(n);
};

/**
 * Valeurs égales une fois masquées par le moteur (« ••• ») réunies, leurs nombres additionnés ;
 * les plus fréquentes d'abord.
 */
function merged(values: ProfileValue[]): ProfileValue[] {
  const byKey = new Map<string, ProfileValue>();
  for (const v of values) {
    if (v.count <= 0) continue;
    const known = byKey.get(keyOf(v.value));
    if (known) known.count += v.count;
    else byKey.set(keyOf(v.value), { ...v });
  }
  return [...byKey.values()].sort((a, b) => b.count - a.count);
}

/** Profil lu par `profileQueries` : ligne d'agrégats et valeurs les plus fréquentes. */
export function serverProfile(queries: ProfileQueries, summary: Row, top: Row[]): ColumnProfile {
  const at = (field: SummaryField): CellValue | undefined => {
    const i = queries.fields.indexOf(field);
    return i < 0 ? undefined : summary[i];
  };
  const total = count(at('total')) ?? 0;
  const filled = count(at('filled'));
  const lenMin = count(at('lenMin'));
  const lenMax = count(at('lenMax'));
  const avg = at('avg');
  return {
    scope: 'all',
    total,
    nulls: filled === null ? 0 : total - filled,
    distinct: count(at('distinct')),
    blanks: queries.fields.includes('blanks') ? (count(at('blanks')) ?? 0) : null,
    min: at('min') ?? null,
    max: at('max') ?? null,
    avg: avg === undefined ? null : toNumber(avg),
    lengths: lenMin !== null && lenMax !== null ? { min: lenMin, max: lenMax } : null,
    top: merged(top.map((r) => ({ value: r[0] ?? null, count: count(r[1]) ?? 0 }))),
    histogram: null,
  };
}

/** Part des lignes, en pourcentage arrondi pour l'affichage (« < 1 » sous 1 %). */
export function share(part: number, total: number): string {
  if (!total || !part) return '0';
  const p = (part / total) * 100;
  if (p < 1) return '< 1';
  return p >= 99.5 && part < total ? '> 99' : String(Math.round(p));
}
