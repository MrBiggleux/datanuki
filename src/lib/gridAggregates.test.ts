import { describe, expect, it } from 'vitest';
import { aggregate, aggregatesFor, defaultAggregate } from './gridAggregates';
import type { CellValue } from './types';

const rows: CellValue[][] = [
  ['Paris', '10.5', '2024-03-01', null],
  ['Lyon', 3, '2023-12-31', 'x'],
  ['Paris', 2, null, 'y'],
  [null, null, '2024-01-15', 'x'],
];
const all = [0, 1, 2, 3];

describe('formules du pied de grille', () => {
  it('nombre et nombre distinct, NULL ignorés', () => {
    expect(aggregate('count', rows, all, 0)).toBe(3);
    expect(aggregate('distinct', rows, all, 0)).toBe(2);
    expect(aggregate('distinct', rows, all, 3)).toBe(2);
  });

  it('somme, moyenne (décimaux en texte compris)', () => {
    expect(aggregate('sum', rows, all, 1)).toBe(15.5);
    expect(aggregate('avg', rows, all, 1)).toBeCloseTo(15.5 / 3);
    expect(aggregate('sum', rows, [3], 1)).toBeNull();
  });

  it('minimum et maximum : nombres, dates, texte', () => {
    expect(aggregate('min', rows, all, 1)).toBe(2);
    expect(aggregate('max', rows, all, 1)).toBe('10.5');
    expect(aggregate('min', rows, all, 2)).toBe('2023-12-31');
    expect(aggregate('max', rows, all, 2)).toBe('2024-03-01');
    expect(aggregate('max', rows, all, 0)).toBe('Paris');
    expect(aggregate('min', rows, [], 0)).toBeNull();
  });

  it('formules proposées selon la nature de la colonne', () => {
    expect(aggregatesFor('number')).toContain('sum');
    expect(aggregatesFor('text')).not.toContain('sum');
    expect(aggregatesFor('json')).toEqual(['count', 'distinct']);
    expect(defaultAggregate('number')).toBe('sum');
    expect(defaultAggregate('date')).toBe('count');
  });
});
