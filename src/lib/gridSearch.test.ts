import { describe, expect, it } from 'vitest';
import { findRanges, gridMatches, matchingRows, nearestMatch, needleOf } from './gridSearch';
import type { Row } from './types';

const rows: Row[] = [
  ['Élodie', 'Paris', 12],
  ['Marc', 'Évry', null],
  ['Léa', 'Lyon', 120],
];

describe('recherche dans les résultats', () => {
  it('ignore casse et accents, positions gardées pour le surlignage', () => {
    expect(findRanges('Élodie à Évry', needleOf('e', false)!, false)).toEqual([
      [0, 1],
      [5, 6],
      [9, 10],
    ]);
    expect(findRanges('Élodie', needleOf('E', true)!, true)).toEqual([]);
    expect(findRanges('aaaa', 'aa', false)).toEqual([
      [0, 2],
      [2, 4],
    ]);
  });

  it('trouve les cellules dans l’ordre affiché, colonne choisie ou toutes', () => {
    const order = [2, 0, 1]; // tri : Léa, Élodie, Marc
    expect(gridMatches(rows, order, 'e', { exact: false, column: null })).toEqual([
      { visual: 0, col: 0 },
      { visual: 1, col: 0 },
      { visual: 2, col: 1 },
    ]);
    expect(gridMatches(rows, order, '12', { exact: false, column: 2 })).toEqual([
      { visual: 0, col: 2 },
      { visual: 1, col: 2 },
    ]);
    // NULL ne correspond à rien, même à « null ».
    expect(gridMatches(rows, order, 'null', { exact: false, column: null })).toEqual([]);
    expect(matchingRows(rows, order, 'évry', { exact: false, column: null })).toEqual([1]);
    expect(matchingRows(rows, order, '', { exact: false, column: null })).toBe(order);
  });

  it('va à la correspondance suivante ou précédente, en bouclant', () => {
    const matches = [
      { visual: 0, col: 1 },
      { visual: 2, col: 0 },
      { visual: 5, col: 3 },
    ];
    expect(nearestMatch(matches, null, 1)).toBe(0);
    expect(nearestMatch(matches, { visual: 2, col: 0 }, 1)).toBe(2);
    expect(nearestMatch(matches, { visual: 5, col: 3 }, 1)).toBe(0);
    expect(nearestMatch(matches, { visual: 2, col: 0 }, -1)).toBe(0);
    expect(nearestMatch(matches, { visual: 0, col: 0 }, -1)).toBe(2);
    expect(nearestMatch([], null, 1)).toBe(-1);
  });
});
