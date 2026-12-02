import { describe, expect, it } from 'vitest';
import { folderTree } from './connectionList';
import {
  common,
  displayOrder,
  groupState,
  idsInside,
  rangeSelect,
  selectionTags,
  toggleId,
  withTag,
} from './homeSelection';
import type { SavedConnection } from './types';

const conn = (id: string, folder: string | null, extra: Partial<SavedConnection> = {}) =>
  ({
    id,
    name: id,
    provider: 'oracle',
    host: '',
    port: null,
    database: '',
    username: '',
    file: '',
    ssl: 'prefer',
    integrated: false,
    color: null,
    folder,
    hasPassword: false,
    ...extra,
  }) as SavedConnection;

const list = [
  conn('a', 'Toad'),
  conn('b', 'Toad'),
  conn('c', 'Toad/Prod'),
  conn('d', null),
  conn('e', 'Autres'),
];
const tree = folderTree(list);

describe('sélection de l’accueil', () => {
  it('bascule une connexion', () => {
    expect(toggleId(['a'], 'b')).toEqual(['a', 'b']);
    expect(toggleId(['a', 'b'], 'a')).toEqual(['b']);
  });

  it('ordre affiché en tuiles et en liste, dossiers repliés sautés', () => {
    const open = () => false;
    expect(displayOrder(tree, 'grid', open)).toEqual(['e', 'a', 'b', 'c', 'd']);
    expect(displayOrder(tree, 'list', open)).toEqual(['e', 'c', 'a', 'b', 'd']);
    const reversed = (x: SavedConnection, y: SavedConnection) => y.name.localeCompare(x.name);
    expect(displayOrder(tree, 'list', (p) => p === 'Toad/Prod', reversed)).toEqual([
      'e',
      'b',
      'a',
      'd',
    ]);
  });

  it('Maj+clic : la plage entre l’ancre et la cible, dans les deux sens', () => {
    const order = displayOrder(tree, 'grid', () => false);
    expect(rangeSelect([], order, 'a', 'c')).toEqual(['a', 'b', 'c']);
    expect(rangeSelect(['e'], order, 'd', 'b')).toEqual(['e', 'b', 'c', 'd']);
    expect(rangeSelect(['e'], order, null, 'b')).toEqual(['e', 'b']);
    expect(rangeSelect([], order, 'disparue', 'b')).toEqual(['b']);
  });

  it('case d’un dossier : sous-dossiers compris', () => {
    const toad = tree.folders.find((f) => f.path === 'Toad')!;
    expect(idsInside(toad)).toEqual(['a', 'b', 'c']);
    expect(groupState(idsInside(toad), new Set())).toBe('none');
    expect(groupState(idsInside(toad), new Set(['c', 'd']))).toBe('some');
    expect(groupState(idsInside(toad), new Set(['a', 'b', 'c']))).toBe('all');
  });

  it('étiquettes de la sélection et valeur commune', () => {
    const tagged = [
      conn('a', null, { tags: ['prod', 'Toad'] }),
      conn('b', null, { tags: ['toad'], environment: 'production' }),
      conn('c', null, { tags: ['rh'], environment: 'production' }),
    ];
    expect(selectionTags(tagged, new Set(['a', 'b']))).toEqual([
      { tag: 'prod', count: 1 },
      { tag: 'rh', count: 0 },
      { tag: 'Toad', count: 2 },
    ]);
    expect(withTag(['prod', 'Toad'], 'toad', false)).toEqual(['prod']);
    expect(withTag(['prod'], ' import ', true)).toEqual(['prod', 'import']);
    expect(withTag(['prod'], 'PROD', true)).toEqual(['PROD']);
    expect(common(tagged.slice(1), (c) => c.environment)).toBe('production');
    expect(common(tagged, (c) => c.environment ?? null)).toBeUndefined();
  });
});
