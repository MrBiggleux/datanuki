// Graphique instantané d'un résultat : nature des colonnes, graphique proposé (dates en X →
// courbe, catégories → barres, nombres → nuage de points), séries tirées des lignes déjà
// lues, graduations. Module sans état, testé (chart.test.ts).

import type { CellValue, ColumnMeta, Row } from './types';

export type ChartType = 'line' | 'bar' | 'pie' | 'scatter';
export type Nature = 'number' | 'time' | 'category' | 'none';

export interface ChartSpec {
  type: ChartType;
  /** Colonne de l'axe X (ou des parts d'un secteur). */
  x: number;
  /** Colonnes des valeurs (une seule pour les secteurs). */
  ys: number[];
}

/** Séries au plus : une couleur par série, dans un ordre fixe, jamais recyclée. */
export const MAX_SERIES = 8;
/** Catégories au plus ; les suivantes sont regroupées dans « Autres ». */
export const MAX_CATEGORIES = 30;
/** Parts d'un secteur au plus, avant « Autres ». */
export const MAX_SLICES = 7;

const DATE = /^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;

/** Nombre d'une cellule (les décimaux exacts arrivent en texte), sinon null. */
export function toNumber(value: CellValue): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean' || value === null) return null;
  const text = value.trim();
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(text)) return null;
  return Number(text);
}

/** Date d'une cellule en millisecondes, sinon null. */
export function toTime(value: CellValue): number | null {
  if (typeof value !== 'string' || !DATE.test(value.trim())) return null;
  const ms = Date.parse(value.trim().replace(' ', 'T'));
  return Number.isNaN(ms) ? null : ms;
}

/** Nature d'une colonne, d'après son type puis un échantillon de valeurs. */
export function columnNature(column: ColumnMeta, rows: Row[], index: number): Nature {
  const sample = rows
    .slice(0, 200)
    .map((r) => r[index])
    .filter((v) => v !== null && v !== undefined && v !== '');
  if (column.kind === 'binary' || column.kind === 'json') return 'none';
  if (!sample.length) return column.kind === 'number' ? 'number' : 'none';
  const share = (test: (v: CellValue) => boolean) =>
    sample.filter(test).length / sample.length >= 0.9;
  if (column.kind === 'date' || share((v) => toTime(v) !== null)) return 'time';
  if (column.kind === 'number' || share((v) => toNumber(v) !== null)) return 'number';
  if (column.kind === 'other') return 'none';
  return 'category';
}

/** Colonne qui identifie une ligne (id, code) : jamais une valeur à tracer ni à additionner. */
const ID_LIKE = /^(id|.*_id|id_.*|.*Id)$/;
export const isIdColumn = (name: string) => ID_LIKE.test(name);

/**
 * Graphique proposé : X = la première date, sinon la première catégorie, sinon le premier
 * nombre ; Y = les autres nombres (hors identifiants). null s'il n'y a rien à tracer.
 */
export function guessChart(columns: ColumnMeta[], rows: Row[]): ChartSpec | null {
  const natures = columns.map((c, i) => columnNature(c, rows, i));
  const first = (n: Nature) => natures.indexOf(n);
  const numbers = natures.flatMap((n, i) => (n === 'number' ? [i] : []));
  const values = numbers.filter((i) => !ID_LIKE.test(columns[i].name));
  let x = first('time');
  let type: ChartType = 'line';
  if (x < 0) {
    x = first('category');
    type = 'bar';
  }
  if (x < 0) {
    x = values[0] ?? numbers[0] ?? -1;
    type = 'scatter';
  }
  if (x < 0) return null;
  const candidates = (values.length ? values : numbers).filter((i) => i !== x);
  // Une seule échelle Y : d'emblée, les séries du même ordre de grandeur que la plus grande
  // (un chiffre d'affaires écraserait un nombre de commandes) ; les autres restent à cocher.
  const peak = (i: number) =>
    Math.max(0, ...rows.slice(0, 500).map((r) => Math.abs(toNumber(r[i]) ?? 0)));
  const top = Math.max(0, ...candidates.map(peak));
  const ys = candidates.filter((i) => !top || peak(i) * 20 >= top).slice(0, MAX_SERIES);
  return ys.length ? { type, x, ys } : null;
}

export type AxisKind = 'time' | 'category' | 'number';

export interface Point {
  /** Position : date (ms) ou nombre ; rang pour une catégorie. */
  x: number;
  y: number;
  /** Ligne d'origine (infobulle). */
  row: number;
}

export interface Series {
  column: number;
  name: string;
  points: Point[];
}

export interface ChartData {
  axis: AxisKind;
  /** Catégories (axe X des barres, parts des secteurs), dans l'ordre d'apparition. */
  categories: string[];
  series: Series[];
  /** Catégories regroupées dans « Autres ». */
  folded: number;
  /** Lignes ignorées (X ou Y illisible). */
  skipped: number;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
}

const label = (value: CellValue) => (value === null ? 'NULL' : String(value));

/**
 * Séries du graphique. Catégories : valeurs additionnées par catégorie (un GROUP BY en
 * donne une par ligne), au-delà de `MAX_CATEGORIES` (ou `MAX_SLICES` pour les secteurs)
 * regroupées dans « Autres » (`other`). Dates et nombres : points triés par X.
 */
export function chartData(
  columns: ColumnMeta[],
  rows: Row[],
  spec: ChartSpec,
  other = 'Autres',
): ChartData {
  const nature = columnNature(columns[spec.x], rows, spec.x);
  const axis: AxisKind =
    spec.type === 'bar' || spec.type === 'pie' || (nature !== 'time' && nature !== 'number')
      ? 'category'
      : nature;
  const ys = spec.type === 'pie' ? spec.ys.slice(0, 1) : spec.ys.slice(0, MAX_SERIES);
  let skipped = 0;
  let folded = 0;
  let categories: string[] = [];
  let series: Series[];
  if (axis === 'category') {
    const limit = spec.type === 'pie' ? MAX_SLICES : MAX_CATEGORIES;
    const order = new Map<string, number>();
    const sums = ys.map(() => new Map<string, number>());
    const firstRow = new Map<string, number>();
    rows.forEach((row, r) => {
      const key = label(row[spec.x]);
      const nums = ys.map((y) => toNumber(row[y]));
      if (nums.every((n) => n === null)) {
        skipped++;
        return;
      }
      if (!order.has(key)) {
        order.set(key, order.size);
        firstRow.set(key, r);
      }
      nums.forEach((n, s) => sums[s].set(key, (sums[s].get(key) ?? 0) + (n ?? 0)));
    });
    let keys = [...order.keys()];
    // Secteurs : les plus grandes parts d'abord.
    if (spec.type === 'pie') keys.sort((a, b) => (sums[0].get(b) ?? 0) - (sums[0].get(a) ?? 0));
    if (keys.length > limit) {
      const rest = keys.slice(limit - 1);
      folded = rest.length;
      keys = keys.slice(0, limit - 1);
      for (const sum of sums)
        sum.set(
          other,
          rest.reduce((t, k) => t + (sum.get(k) ?? 0), 0),
        );
      keys.push(other);
    }
    categories = keys;
    series = ys.map((column, s) => ({
      column,
      name: columns[column].name,
      points: keys.map((key, i) => ({
        x: i,
        y: sums[s].get(key) ?? 0,
        row: firstRow.get(key) ?? -1,
      })),
    }));
  } else {
    const read = axis === 'time' ? toTime : toNumber;
    series = ys.map((column) => ({ column, name: columns[column].name, points: [] }));
    rows.forEach((row, r) => {
      const x = read(row[spec.x]);
      if (x === null) {
        skipped++;
        return;
      }
      ys.forEach((y, s) => {
        const v = toNumber(row[y]);
        if (v !== null) series[s].points.push({ x, y: v, row: r });
      });
    });
    for (const s of series) s.points.sort((a, b) => a.x - b.x);
  }
  const all = series.flatMap((s) => s.points);
  const xs = all.map((p) => p.x);
  const values = all.map((p) => p.y);
  // Barres et secteurs partent de zéro.
  const zero = spec.type === 'bar' || spec.type === 'pie';
  return {
    axis,
    categories,
    series,
    folded,
    skipped,
    xMin: xs.length ? Math.min(...xs) : 0,
    xMax: xs.length ? Math.max(...xs) : 1,
    yMin: values.length ? Math.min(zero ? 0 : Infinity, ...values) : 0,
    yMax: values.length ? Math.max(zero ? 0 : -Infinity, ...values) : 1,
  };
}

/** Graduations « rondes » (1, 2, 5 × 10ⁿ) couvrant [min, max]. */
export function niceTicks(min: number, max: number, count = 5): number[] {
  if (min === max) {
    const pad = Math.abs(min) || 1;
    return niceTicks(min - pad, max + pad, count);
  }
  const raw = (max - min) / Math.max(1, count);
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= raw) ?? raw;
  const start = Math.floor(min / step) * step;
  const end = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= end + step / 2; v += step) ticks.push(Number(v.toPrecision(12)));
  return ticks;
}

/** Graduations d'un axe de dates : jours, mois ou années selon l'étendue. */
export function timeTicks(min: number, max: number, count = 6): number[] {
  const DAY = 86_400_000;
  const span = Math.max(max - min, 1);
  if (span <= DAY * 2) return niceTicks(min, max, count);
  const start = new Date(min);
  const unit = span > DAY * 365 * 3 ? 'year' : span > DAY * 60 ? 'month' : 'day';
  const step = Math.max(
    1,
    Math.ceil(
      unit === 'year'
        ? span / (DAY * 365) / count
        : unit === 'month'
          ? span / (DAY * 30) / count
          : span / DAY / count,
    ),
  );
  const ticks: number[] = [];
  const d =
    unit === 'year'
      ? new Date(Date.UTC(start.getUTCFullYear(), 0, 1))
      : unit === 'month'
        ? new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1))
        : new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()));
  while (d.getTime() <= max) {
    if (d.getTime() >= min) ticks.push(d.getTime());
    if (unit === 'year') d.setUTCFullYear(d.getUTCFullYear() + step);
    else if (unit === 'month') d.setUTCMonth(d.getUTCMonth() + step);
    else d.setUTCDate(d.getUTCDate() + step);
  }
  return ticks;
}

/** Nombre court pour un axe (1,2 k ; 3,4 M). */
export function shortNumber(value: number, locale: string): string {
  const abs = Math.abs(value);
  const fmt = (v: number, suffix: string) =>
    `${v.toLocaleString(locale, { maximumFractionDigits: 1 })}${suffix}`;
  if (abs >= 1e9) return fmt(value / 1e9, ' G');
  if (abs >= 1e6) return fmt(value / 1e6, ' M');
  if (abs >= 1e4) return fmt(value / 1e3, ' k');
  return value.toLocaleString(locale, { maximumFractionDigits: abs < 1 ? 3 : 2 });
}

/** Couleur d'une série (variables du thème, ordre fixe). */
export const seriesColor = (index: number) => `var(--chart-${(index % MAX_SERIES) + 1})`;
