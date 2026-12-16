import { describe, expect, it } from 'vitest';
import {
  boundsOf,
  cellCount,
  inBounds,
  rangeColumns,
  rangeValues,
  selectAll,
  selectCell,
  selectColumns,
  selectRows,
  single,
  summarize,
} from './gridSelection';

describe('sélection de cellules', () => {
  it('plage dans les deux sens, bornes ramenées à la grille', () => {
    const range = { anchor: { row: 5, col: 3 }, focus: { row: 2, col: 1 } };
    const b = boundsOf(range, 10, 4)!;
    expect(b).toEqual({ top: 2, bottom: 5, left: 1, right: 3 });
    expect(cellCount(b)).toBe(12);
    expect(inBounds(b, 3, 2)).toBe(true);
    expect(inBounds(b, 6, 2)).toBe(false);
    // Filtre : moins de lignes qu'au moment de la sélection.
    expect(boundsOf(range, 4, 4)).toEqual({ top: 2, bottom: 3, left: 1, right: 3 });
    expect(boundsOf(range, 0, 4)).toBeNull();
    expect(cellCount(null)).toBe(0);
  });

  it('clic, Maj + clic et glisser depuis l’ancrage', () => {
    let range = selectCell(null, { row: 2, col: 1 }, true);
    expect(range).toEqual(single({ row: 2, col: 1 }));
    range = selectCell(range, { row: 4, col: 3 }, true);
    expect(range).toEqual({ anchor: { row: 2, col: 1 }, focus: { row: 4, col: 3 } });
    // Clic sans Maj : la plage se réduit.
    expect(selectCell(range, { row: 0, col: 0 }, false)).toEqual(single({ row: 0, col: 0 }));
  });

  it('lignes, colonnes et tout', () => {
    const rows = selectRows(null, 3, 5, false);
    expect(boundsOf(rows, 10, 5)).toEqual({ top: 3, bottom: 3, left: 0, right: 4 });
    // Maj + clic sur un autre numéro : les lignes entre les deux.
    expect(boundsOf(selectRows(rows, 1, 5, true), 10, 5)).toEqual({
      top: 1,
      bottom: 3,
      left: 0,
      right: 4,
    });
    expect(boundsOf(selectColumns(null, 2, 10, false), 10, 5)).toEqual({
      top: 0,
      bottom: 9,
      left: 2,
      right: 2,
    });
    const all = selectAll(10, 5);
    expect(boundsOf(all, 10, 5)).toEqual({ top: 0, bottom: 9, left: 0, right: 4 });
    expect(all.focus).toEqual({ row: 0, col: 0 });
  });

  it('valeurs et colonnes de la plage', () => {
    const grid = [
      ['a', 1, 'x'],
      ['b', 2, 'y'],
      ['c', 3, 'z'],
    ];
    const b = { top: 1, bottom: 2, left: 1, right: 2 };
    expect(rangeValues(b, (r, c) => grid[r][c])).toEqual([
      [2, 'y'],
      [3, 'z'],
    ]);
    expect(rangeColumns(b)).toEqual([1, 2]);
  });

  it('résumé : nombres des colonnes numériques seulement, NULL ignorés', () => {
    const values = [
      [10, '75001', null],
      ['2.5', 'Paris', 4],
    ];
    const b = { top: 0, bottom: 1, left: 0, right: 2 };
    // Colonne 1 : du texte (code postal) ; colonnes 0 et 2 numériques.
    const summary = summarize(
      b,
      (r, c) => values[r][c],
      (col) => col !== 1,
    );
    expect(summary).toEqual({
      cells: 6,
      values: 5,
      numbers: 3,
      sum: 16.5,
      avg: 5.5,
      min: 2.5,
      max: 10,
    });
    const text = summarize(
      { top: 0, bottom: 0, left: 0, right: 0 },
      () => 'a',
      () => true,
    );
    expect(text).toMatchObject({ cells: 1, values: 1, numbers: 0, sum: null, avg: null });
  });
});
