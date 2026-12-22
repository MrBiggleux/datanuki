// Filtres par colonne d'une grille de résultats (issue #8) : appliqués aux lignes déjà lues,
// sans relancer la requête (la feuille « Données » filtre par la base : `lib/dataView.ts`).
// Module sans état, testé (gridFilters.test.ts) ; vue : `workspace/ColumnFilter.tsx`.

import { cellText } from './format';
import { pastedValue } from './gridPaste';
import { fold } from './gridSearch';
import type { CellValue, ColumnMeta, Row } from './types';

export type GridFilterOp =
  | 'contains'
  | 'not-contains'
  | 'starts'
  | '='
  | '<>'
  | '<'
  | '<='
  | '>'
  | '>='
  | 'between'
  | 'in'
  | 'not-in'
  | 'empty'
  | 'not-empty';

export interface GridFilter {
  op: GridFilterOp;
  value?: string;
  /** Borne haute de `between`. */
  value2?: string;
  /** Valeurs exactes de `in` et `not-in` (`null` : NULL). */
  values?: (string | null)[];
}

/** Un filtre par colonne (indice dans le résultat). */
export type GridFilters = Record<number, GridFilter>;

const TEXT_OPS: GridFilterOp[] = ['contains', 'not-contains', 'starts', '=', '<>'];
const ORDER_OPS: GridFilterOp[] = ['=', '<>', '<', '<=', '>', '>=', 'between'];

/** Opérateurs proposés, le plus utile d'abord. */
export function filterOps(kind: ColumnMeta['kind']): GridFilterOp[] {
  const always: GridFilterOp[] = ['in', 'not-in', 'empty', 'not-empty'];
  switch (kind) {
    case 'number':
      return [...ORDER_OPS, 'contains', ...always];
    case 'date':
      return [...ORDER_OPS, 'contains', ...always];
    case 'bool':
      return always;
    case 'binary':
      return ['empty', 'not-empty'];
    default:
      return [...TEXT_OPS, '<', '<=', '>', '>=', 'between', ...always];
  }
}

/** Texte d'une cellule pour les listes de valeurs ; `null` reste NULL. */
export const valueKey = (value: CellValue): string | null =>
  value === null ? null : cellText(value);

/** Valeur saisie selon la colonne : « 1 234,5 » et « 12/03/2026 » compris. */
function typed(raw: string | undefined, column: ColumnMeta): string {
  const text = (raw ?? '').trim();
  if (column.kind !== 'number' && column.kind !== 'date') return text;
  const value = pastedValue(text, column);
  return value === null ? '' : String(value);
}

/** Filtre assez rempli pour s'appliquer. */
export function isComplete(filter: GridFilter): boolean {
  switch (filter.op) {
    case 'empty':
    case 'not-empty':
      return true;
    case 'in':
    case 'not-in':
      return !!filter.values?.length;
    case 'between':
      return !!filter.value?.trim() || !!filter.value2?.trim();
    default:
      return !!filter.value?.trim();
  }
}

/**
 * Comparaison d'une cellule à une valeur saisie. Date saisie sans heure (`2026-03`,
 * `2026-03-12`) : tout le mois ou tout le jour est « égal ».
 */
function compareTo(value: CellValue, wanted: string, kind: ColumnMeta['kind']): number {
  const text = cellText(value);
  if (kind === 'number') {
    const a = Number(text);
    const b = Number(wanted);
    if (!Number.isNaN(a) && !Number.isNaN(b)) return a - b;
  }
  if (kind === 'date') {
    const cell = text.replace('T', ' ');
    const date = wanted.replace('T', ' ');
    return cell.startsWith(date) ? 0 : cell < date ? -1 : 1;
  }
  return fold(text).localeCompare(fold(wanted), undefined, { numeric: true });
}

/** Test d'une cellule ; `null` si le filtre est incomplet (il ne retire alors rien). */
export function filterTest(
  filter: GridFilter,
  column: ColumnMeta,
): ((value: CellValue) => boolean) | null {
  if (!isComplete(filter)) return null;
  const { op } = filter;
  const isEmpty = (v: CellValue) => v === null || v === '';
  switch (op) {
    case 'empty':
      return isEmpty;
    case 'not-empty':
      return (v) => !isEmpty(v);
    case 'in':
    case 'not-in': {
      const values = new Set(filter.values);
      return (v) => values.has(valueKey(v)) === (op === 'in');
    }
    // Casse et accents ignorés, comme la recherche.
    case 'contains':
    case 'not-contains': {
      const needle = fold(filter.value!.trim());
      return (v) => (v !== null && fold(cellText(v)).includes(needle)) === (op === 'contains');
    }
    case 'starts': {
      const needle = fold(filter.value!.trim());
      return (v) => v !== null && fold(cellText(v)).startsWith(needle);
    }
    case 'between': {
      const low = typed(filter.value, column);
      const high = typed(filter.value2, column);
      return (v) =>
        v !== null &&
        (!low || compareTo(v, low, column.kind) >= 0) &&
        (!high || compareTo(v, high, column.kind) <= 0);
    }
    default: {
      const wanted = typed(filter.value, column);
      const tests: Record<string, (c: number) => boolean> = {
        '=': (c) => c === 0,
        '<>': (c) => c !== 0,
        '<': (c) => c < 0,
        '<=': (c) => c <= 0,
        '>': (c) => c > 0,
        '>=': (c) => c >= 0,
      };
      // NULL : différent de tout, ni plus petit ni plus grand.
      return (v) => (v === null ? op === '<>' : tests[op](compareTo(v, wanted, column.kind)));
    }
  }
}

/** Lignes (indices de `order`) gardées par tous les filtres, `except` laissé de côté. */
export function filterRows(
  rows: readonly Row[],
  order: readonly number[],
  columns: ColumnMeta[],
  filters: GridFilters,
  except?: number,
): number[] {
  const tests = Object.entries(filters).flatMap(([key, filter]) => {
    const col = Number(key);
    const test = col !== except && columns[col] ? filterTest(filter, columns[col]) : null;
    return test ? [{ col, test }] : [];
  });
  if (!tests.length) return order as number[];
  return order.filter((i) => tests.every(({ col, test }) => test(rows[i][col])));
}

export interface DistinctValue {
  /** Texte exact de la valeur ; `null` : NULL. */
  value: string | null;
  count: number;
}

/** Valeurs distinctes d'une colonne, dans l'ordre naturel, NULL en tête. */
export function distinctValues(
  rows: readonly Row[],
  order: readonly number[],
  col: number,
): { values: DistinctValue[]; total: number } {
  const counts = new Map<string | null, number>();
  for (const i of order) {
    const key = valueKey(rows[i][col]);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const collator = new Intl.Collator(undefined, { numeric: true });
  const values = [...counts]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) =>
      a.value === null ? -1 : b.value === null ? 1 : collator.compare(a.value, b.value),
    );
  return { values, total: values.length };
}

/** « Filtrer sur cette valeur » : elle seule ; « Exclure » : ajoutée à celles déjà exclues. */
export function withValue(
  filters: GridFilters,
  col: number,
  value: CellValue,
  exclude: boolean,
): GridFilters {
  const key = valueKey(value);
  const current = filters[col];
  if (!exclude) return { ...filters, [col]: { op: 'in', values: [key] } };
  const values = current?.op === 'not-in' ? (current.values ?? []) : [];
  return {
    ...filters,
    [col]: { op: 'not-in', values: values.includes(key) ? values : [...values, key] },
  };
}

/** Filtre posé, ou retiré (`null`). */
export function withFilter(
  filters: GridFilters,
  col: number,
  filter: GridFilter | null,
): GridFilters {
  const { [col]: _gone, ...rest } = filters;
  return filter ? { ...rest, [col]: filter } : rest;
}
