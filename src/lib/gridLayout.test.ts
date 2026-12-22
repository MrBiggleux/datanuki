import { expect, it } from 'vitest';
import {
  columnKeys,
  displayOrder,
  isEmptyLayout,
  moveTo,
  queryKey,
  tableKey,
  withOrder,
  withWidth,
} from './gridLayout';

const keys = columnKeys([{ name: 'id' }, { name: 'nom' }, { name: 'id' }, { name: 'ville' }]);

it('distingue les colonnes de même nom', () => {
  expect(keys).toEqual(['id', 'nom', 'id#2', 'ville']);
});

it('retrouve l’ordre retenu, même si les colonnes ont changé', () => {
  expect(displayOrder(keys, undefined)).toEqual([0, 1, 2, 3]);
  expect(displayOrder(keys, ['ville', 'id', 'nom', 'id#2'])).toEqual([3, 0, 1, 2]);
  // « nom » et « ville » ajoutées depuis, « age » disparue.
  expect(displayOrder(keys, ['id#2', 'age', 'id'])).toEqual([2, 3, 0, 1]);
  expect(displayOrder(keys, ['nom', 'nom'])).toHaveLength(4);
});

it('déplace une colonne', () => {
  expect(moveTo([0, 1, 2, 3], 0, 2)).toEqual([1, 0, 2, 3]);
  expect(moveTo([0, 1, 2, 3], 3, 0)).toEqual([3, 0, 1, 2]);
  expect(moveTo([0, 1, 2, 3], 1, 4)).toEqual([0, 2, 3, 1]);
  expect(moveTo([0, 1], 1, 1)).toEqual([0, 1]);
});

it('ne retient que ce qui a été changé', () => {
  const moved = withOrder(withWidth({}, 'nom', 120.4), keys, [1, 0, 2, 3]);
  expect(moved).toEqual({ widths: { nom: 120 }, order: ['nom', 'id', 'id#2', 'ville'] });
  expect(withOrder(moved, keys, [0, 1, 2, 3])).toEqual({ widths: { nom: 120 } });
  expect(isEmptyLayout({ widths: {} })).toBe(true);
  expect(isEmptyLayout(moved)).toBe(false);
});

it('reconnaît la même requête aux blancs près', () => {
  expect(queryKey('SELECT *\n  FROM t ;')).toBe(queryKey('SELECT * FROM t'));
  expect(queryKey('SELECT * FROM t')).not.toBe(queryKey('SELECT * FROM u'));
  expect(tableKey('hr', 'jobs')).not.toBe(tableKey('hr', 'job'));
});
