// Formules du pied de la grille, comme la barre d'état d'Excel : nombre, nombre distinct,
// somme, moyenne, minimum, maximum d'une colonne, sur les lignes affichées (ou celles d'un
// groupe, en sous-total). Module sans état, testé (gridAggregates.test.ts).

import { toNumber, toTime } from './chart';
import type { CellValue, ValueKind } from './types';

export const AGGREGATES = ['count', 'distinct', 'sum', 'avg', 'min', 'max'] as const;
export type Aggregate = (typeof AGGREGATES)[number];

/** Formules proposées pour une colonne : somme et moyenne pour les nombres seulement. */
export function aggregatesFor(kind: ValueKind): Aggregate[] {
  if (kind === 'number') return [...AGGREGATES];
  if (kind === 'binary' || kind === 'json') return ['count', 'distinct'];
  return ['count', 'distinct', 'min', 'max'];
}

/** Formule par défaut d'une colonne : somme des nombres, nombre sinon. */
export const defaultAggregate = (kind: ValueKind): Aggregate =>
  kind === 'number' ? 'sum' : 'count';

/** Résultat d'une formule : nombre, ou valeur de la colonne (min / max d'un texte, d'une date). */
export type AggregateValue = number | CellValue;

/** Ordre de deux valeurs non nulles : nombres, dates, sinon texte. */
function compareValues(a: CellValue, b: CellValue): number {
  const na = toNumber(a);
  const nb = toNumber(b);
  if (na !== null && nb !== null) return na - nb;
  const ta = toTime(a);
  const tb = toTime(b);
  if (ta !== null && tb !== null) return ta - tb;
  return String(a).localeCompare(String(b));
}

/**
 * Formule sur la colonne `column` des lignes `indexes` de `rows`. Les NULL sont ignorés
 * (comme en SQL) ; `null` quand il n'y a rien à calculer (somme sans nombre…).
 */
export function aggregate(
  kind: Aggregate,
  rows: CellValue[][],
  indexes: readonly number[],
  column: number,
): AggregateValue {
  const values: CellValue[] = [];
  for (const i of indexes) {
    const v = rows[i]?.[column];
    if (v !== null && v !== undefined) values.push(v);
  }
  switch (kind) {
    case 'count':
      return values.length;
    case 'distinct':
      return new Set(values.map((v) => String(v))).size;
    case 'sum':
    case 'avg': {
      const numbers = values.map(toNumber).filter((n): n is number => n !== null);
      if (!numbers.length) return null;
      const sum = numbers.reduce((a, b) => a + b, 0);
      return kind === 'sum' ? sum : sum / numbers.length;
    }
    case 'min':
    case 'max': {
      if (!values.length) return null;
      const sign = kind === 'min' ? 1 : -1;
      return values.reduce((best, v) => (sign * compareValues(v, best) < 0 ? v : best));
    }
  }
}
