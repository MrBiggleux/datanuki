import { describe, expect, it } from 'vitest';
import {
  carryGridState,
  gridState,
  MAX_GRID_STATES,
  saveGridScroll,
  saveGridState,
} from './gridStates';

const state = (column: number, signature = 'id,nom') => ({
  signature,
  sort: { column, dir: 'desc' as const },
  columnFilters: {},
  fieldQuery: '',
  hideEmpty: false,
  searching: false,
  query: '',
  exact: false,
  column: null,
  filter: false,
  groupBy: [1],
  formulas: {},
  collapsedGroups: new Set(['a']),
  selection: { anchor: { row: 4, col: 0 }, focus: { row: 6, col: 1 } },
  editing: null,
});

describe('état d’affichage d’un résultat', () => {
  it('chaque résultat garde le sien, tant que ses colonnes sont les mêmes', () => {
    saveGridState('f1:1', state(0));
    saveGridState('f2:1', state(1));
    saveGridScroll('f1:1', { top: 320, left: 12 });
    // Une modification suivante garde le défilement noté.
    saveGridState('f1:1', state(0));
    expect(gridState('f1:1', 'id,nom')).toMatchObject({
      sort: { column: 0, dir: 'desc' },
      selection: { focus: { row: 6, col: 1 } },
      scroll: { top: 320, left: 12 },
    });
    expect(gridState('f2:1', 'id,nom')?.sort?.column).toBe(1);
    expect(gridState('f1:1', 'id,nom,ville')).toBeUndefined();
    expect(gridState('f3:1', 'id,nom')).toBeUndefined();
    expect(gridState(undefined, 'id,nom')).toBeUndefined();
  });

  it('requête exécutée de nouveau : tri et sections repris, pas la place dans les lignes', () => {
    saveGridState('f:1', state(1));
    saveGridScroll('f:1', { top: 90, left: 0 });
    carryGridState('f:1', 'f:2');
    const next = gridState('f:2', 'id,nom');
    expect(next).toMatchObject({ sort: { column: 1, dir: 'desc' }, groupBy: [1] });
    expect(next?.selection).toBeUndefined();
    expect(next?.scroll).toBeUndefined();
    carryGridState('inconnu', 'f:3');
    expect(gridState('f:3', 'id,nom')).toBeUndefined();
  });

  it('les plus anciens sont oubliés', () => {
    for (let i = 0; i <= MAX_GRID_STATES; i++) saveGridState(`n:${i}`, state(0));
    expect(gridState('n:0', 'id,nom')).toBeUndefined();
    expect(gridState('n:1', 'id,nom')).toBeDefined();
  });
});
