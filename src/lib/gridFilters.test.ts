import { describe, expect, it } from 'vitest';
import {
  distinctValues,
  filterOps,
  filterRows,
  withFilter,
  withValue,
  type GridFilter,
} from './gridFilters';
import type { ColumnMeta, Row } from './types';

const columns: ColumnMeta[] = [
  { name: 'ville', typeName: 'text', kind: 'text' },
  { name: 'prix', typeName: 'numeric', kind: 'number' },
  { name: 'le', typeName: 'timestamp', kind: 'date' },
];
const rows: Row[] = [
  ['Évry', 12, '2026-03-12 09:15:00'],
  ['Lyon', '1234.50', '2026-03-13 00:00:00'],
  ['LYON 3', -4, '2026-04-01 08:00:00'],
  ['', null, null],
  [null, 0, '2025-12-31'],
];
const all = rows.map((_, i) => i);
const kept = (col: number, filter: GridFilter) => filterRows(rows, all, columns, { [col]: filter });

describe('filtres par colonne', () => {
  it('textes : casse et accents ignorés', () => {
    expect(kept(0, { op: 'contains', value: 'evr' })).toEqual([0]);
    expect(kept(0, { op: 'contains', value: 'lyon' })).toEqual([1, 2]);
    expect(kept(0, { op: '=', value: 'lyon' })).toEqual([1]);
    expect(kept(0, { op: 'not-contains', value: 'lyon' })).toEqual([0, 3, 4]);
    expect(kept(0, { op: 'starts', value: 'é' })).toEqual([0]);
    expect(kept(0, { op: '<>', value: 'Lyon' })).toEqual([0, 2, 3, 4]);
  });

  it('nombres : comparés comme des nombres, écriture française comprise', () => {
    expect(kept(1, { op: '>', value: '9' })).toEqual([0, 1]);
    expect(kept(1, { op: '=', value: '1 234,5' })).toEqual([1]);
    expect(kept(1, { op: 'between', value: '-5', value2: '0' })).toEqual([2, 4]);
    expect(kept(1, { op: 'between', value2: '0' })).toEqual([2, 4]);
  });

  it('dates : un jour ou un mois entier', () => {
    expect(kept(2, { op: '=', value: '12/03/2026' })).toEqual([0]);
    expect(kept(2, { op: '=', value: '2026-03' })).toEqual([0, 1]);
    expect(kept(2, { op: 'between', value: '2026-03-13', value2: '2026-04-01' })).toEqual([1, 2]);
    expect(kept(2, { op: '>', value: '2026-03-12' })).toEqual([1, 2]);
  });

  it('valeurs choisies, vides, filtre incomplet', () => {
    expect(kept(0, { op: 'in', values: ['Lyon', null] })).toEqual([1, 4]);
    expect(kept(0, { op: 'not-in', values: ['Lyon', null] })).toEqual([0, 2, 3]);
    expect(kept(0, { op: 'empty' })).toEqual([3, 4]);
    expect(kept(0, { op: 'not-empty' })).toEqual([0, 1, 2]);
    expect(kept(0, { op: 'contains', value: ' ' })).toEqual(all);
    expect(kept(0, { op: 'in', values: [] })).toEqual(all);
  });

  it('cumule les colonnes, sauf celle qu’on règle', () => {
    const filters = { 0: { op: 'contains', value: 'lyon' }, 1: { op: '>', value: '0' } } as const;
    expect(filterRows(rows, [2, 1, 0], columns, filters)).toEqual([1]);
    expect(filterRows(rows, all, columns, filters, 0)).toEqual([0, 1]);
  });

  it('compte les valeurs distinctes', () => {
    const list: Row[] = [['b10'], ['b2'], [null], ['b2']];
    expect(distinctValues(list, [0, 1, 2, 3], 0)).toEqual({
      values: [
        { value: null, count: 1 },
        { value: 'b2', count: 2 },
        { value: 'b10', count: 1 },
      ],
      total: 3,
    });
  });

  it('filtre depuis une cellule', () => {
    const once = withValue({}, 0, 'Lyon', true);
    expect(withValue(once, 0, null, true)).toEqual({ 0: { op: 'not-in', values: ['Lyon', null] } });
    expect(withValue(once, 0, 'Lyon', false)).toEqual({ 0: { op: 'in', values: ['Lyon'] } });
    expect(withFilter(once, 0, null)).toEqual({});
  });

  it('propose des opérateurs selon le type', () => {
    expect(filterOps('text')[0]).toBe('contains');
    expect(filterOps('number')[0]).toBe('=');
    expect(filterOps('binary')).toEqual(['empty', 'not-empty']);
  });
});
