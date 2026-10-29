import { describe, expect, it } from 'vitest';
import {
  acceptsDrop,
  applies,
  droppedFolder,
  groupSnippets,
  inFolder,
  movedFolder,
  movedKeys,
  scopeOf,
  snippetFields,
  snippetRows,
} from './snippets';
import type { Snippet } from './types';

const snippet = (name: string, extra: Partial<Snippet> = {}): Snippet => ({
  id: name,
  name,
  sql: `SELECT '${name}'`,
  connectionId: '',
  createdAt: 0,
  updatedAt: 0,
  ...extra,
});

const list = [
  snippet('Doublons', { folder: 'Exemples' }),
  snippet('Tailles Oracle', { folder: 'Exemples', provider: 'oracle' }),
  snippet('Tailles PG', { folder: 'Exemples', provider: 'postgres' }),
  snippet('Ventes', { folder: 'Projet/Rapports', connectionId: 'c1', provider: 'oracle' }),
  snippet('Brouillon'),
];
const oracle = { connectionId: 'c1', provider: 'oracle' as const };

describe('portée', () => {
  it('toutes les bases, un type de base, une connexion', () => {
    expect(list.map(scopeOf)).toEqual(['all', 'provider', 'provider', 'connection', 'all']);
    expect(applies(list[1], oracle)).toBe(true);
    expect(applies(list[2], oracle)).toBe(false);
    expect(applies(list[3], oracle)).toBe(true);
    expect(applies(list[3], { connectionId: 'c2', provider: 'oracle' })).toBe(false);
  });
});

describe('groupSnippets', () => {
  it('ceux de la connexion, rangés par dossier', () => {
    const groups = groupSnippets(list, oracle);
    expect(groups.folders.map((f) => [f.path, f.items.map((s) => s.name)])).toEqual([
      ['Exemples', ['Doublons', 'Tailles Oracle']],
      ['Projet', []],
      ['Projet/Rapports', ['Ventes']],
    ]);
    expect(groups.root.map((s) => s.name)).toEqual(['Brouillon']);
    expect(groups.hidden).toBe(1);
  });

  it('tous, et filtre', () => {
    expect(groupSnippets(list, oracle, '', true).folders[0].items).toHaveLength(3);
    expect(groupSnippets(list, oracle, 'rapports').folders.map((f) => f.path)).toEqual([
      'Projet',
      'Projet/Rapports',
    ]);
  });
});

describe('dossiers', () => {
  it('dossiers vides affichés, sauf pendant un filtre', () => {
    const groups = groupSnippets(list, oracle, '', false, ['Projet/Brouillons/Vieux', 'Zéro']);
    expect(groups.folders.map((f) => [f.path, f.total])).toEqual([
      ['Exemples', 2],
      ['Projet', 1],
      ['Projet/Brouillons', 0],
      ['Projet/Brouillons/Vieux', 0],
      ['Projet/Rapports', 1],
      ['Zéro', 0],
    ]);
    expect(groupSnippets(list, oracle, 'vent', false, ['Zéro']).folders).toHaveLength(2);
  });

  it('renommer ou déplacer un dossier et ses sous-dossiers', () => {
    expect(inFolder('Projet/Rapports', 'Projet')).toBe(true);
    expect(inFolder('Projets', 'Projet')).toBe(false);
    expect(movedFolder('Projet/Rapports', 'Projet', 'Clients/X')).toBe('Clients/X/Rapports');
    expect(movedFolder('Projet', 'Projet', 'Archive')).toBe('Archive');
    expect(movedFolder('Projet/Rapports', 'Projet/Rapports', null)).toBeNull();
    expect(movedFolder('Exemples', 'Projet', 'X')).toBe('Exemples');
  });
});

describe('glisser-déposer et couleurs des dossiers', () => {
  const snippetIn = (folder: string | null) =>
    ({ kind: 'snippet', id: 's', label: 'S', folder }) as const;
  const folder = (path: string) => ({ kind: 'folder', path, label: path }) as const;

  it('un snippet va dans un autre dossier ou à la racine, pas à sa place', () => {
    expect(acceptsDrop(snippetIn('Oracle'), 'Oracle')).toBe(false);
    expect(acceptsDrop(snippetIn('Oracle'), 'Oracle/Sessions')).toBe(true);
    expect(acceptsDrop(snippetIn('Oracle'), '')).toBe(true);
    expect(acceptsDrop(snippetIn(null), '')).toBe(false);
  });

  it('un dossier ne va ni dans lui-même, ni dans un sous-dossier, ni à sa place', () => {
    expect(acceptsDrop(folder('a/b'), 'a')).toBe(false);
    expect(acceptsDrop(folder('a/b'), 'a/b')).toBe(false);
    expect(acceptsDrop(folder('a/b'), 'a/b/c')).toBe(false);
    expect(acceptsDrop(folder('a/b'), 'x')).toBe(true);
    expect(acceptsDrop(folder('a/b'), '')).toBe(true);
    expect(acceptsDrop(folder('a'), '')).toBe(false);
    expect(droppedFolder('a/b', 'x/y')).toBe('x/y/b');
    expect(droppedFolder('a/b', '')).toBe('b');
  });

  it('les couleurs suivent un dossier déplacé, disparaissent avec lui', () => {
    const colors = { a: 'red', 'a/b': 'blue', ab: 'green', x: 'grey' };
    expect(movedKeys(colors, 'a', 'x/a')).toEqual({
      'x/a': 'red',
      'x/a/b': 'blue',
      ab: 'green',
      x: 'grey',
    });
    expect(movedKeys(colors, 'a', null)).toEqual({ ab: 'green', x: 'grey' });
    // Une couleur déjà fixée à l'arrivée l'emporte.
    expect(movedKeys({ a: 'red', x: 'grey' }, 'a', 'x')).toEqual({ x: 'grey' });
  });
});

describe('snippetFields', () => {
  it('champs nommés, sans doublon', () => {
    expect(snippetFields('SELECT ${colonne} FROM ${table} GROUP BY ${colonne} ${1:n}')).toEqual([
      'colonne',
      'table',
      'n',
    ]);
  });
});

describe('ordre du panneau', () => {
  const items = [
    snippet('Zeta', { folder: 'A', createdAt: 1, updatedAt: 9 }),
    snippet('Alpha', { folder: 'A', createdAt: 3, updatedAt: 2 }),
    snippet('Sous', { folder: 'A/B' }),
    snippet('Racine 2', { createdAt: 5 }),
    snippet('Racine 1', { createdAt: 1 }),
    snippet('Autre', { folder: 'C' }),
  ];
  const groups = groupSnippets(items, { connectionId: null, provider: null }, '', true);
  const text = (rows: ReturnType<typeof snippetRows>) =>
    rows.map((r) => (r.kind === 'folder' ? `[${r.folder.path}]` : `${r.snippet.name}@${r.depth}`));

  it('sous-dossiers puis snippets, à chaque niveau ; racine en dernier', () => {
    expect(text(snippetRows(groups, 'name'))).toEqual([
      '[A]',
      '[A/B]',
      'Sous@2',
      'Alpha@1',
      'Zeta@1',
      '[C]',
      'Autre@1',
      'Racine 1@0',
      'Racine 2@0',
    ]);
  });

  it('tri par date, dossiers repliés', () => {
    expect(text(snippetRows(groups, 'updated', new Set(['C'])))).toEqual([
      '[A]',
      '[A/B]',
      'Sous@2',
      'Zeta@1',
      'Alpha@1',
      '[C]',
      'Racine 1@0',
      'Racine 2@0',
    ]);
    expect(text(snippetRows(groups, 'created', new Set(['A']))).slice(0, 2)).toEqual([
      '[A]',
      '[C]',
    ]);
    expect(text(snippetRows(groups, 'created')).slice(-2)).toEqual(['Racine 2@0', 'Racine 1@0']);
  });
});
