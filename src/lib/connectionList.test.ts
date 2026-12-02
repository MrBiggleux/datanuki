import { describe, expect, it } from 'vitest';
import {
  allFolders,
  compareConnections,
  connectionGroups,
  filterTree,
  folderTree,
  matchesConnection,
  normalizeFolder,
  normalizeTags,
  renamedFolder,
  tagColor,
  tagCounts,
  usageSummary,
  withAncestors,
} from './connectionList';
import type { SavedConnection } from './types';

const conn = (id: string, folder: string | null, extra: Partial<SavedConnection> = {}) =>
  ({
    id,
    name: id,
    provider: 'postgres',
    host: 'h',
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

describe('dossiers des connexions', () => {
  it('normalise les chemins', () => {
    expect(normalizeFolder(' Clients /  Acme  Corp/ ')).toBe('Clients/Acme Corp');
    expect(normalizeFolder(null)).toBe('');
    expect(withAncestors('a/b/c')).toEqual(['a', 'a/b', 'a/b/c']);
  });

  it('construit l’arborescence avec les dossiers vides', () => {
    const tree = folderTree(
      [conn('x', 'Clients/Acme'), conn('y', 'Clients'), conn('z', null), conn('w', 'b')],
      ['Archives', 'Clients/Beta'],
    );
    expect(tree.connections.map((c) => c.id)).toEqual(['z']);
    expect(allFolders(tree)).toEqual(['Archives', 'b', 'Clients', 'Clients/Acme', 'Clients/Beta']);
    const clients = tree.folders[2];
    expect([clients.depth, clients.total, clients.folders[0].depth]).toEqual([1, 2, 2]);
    expect(tree.total).toBe(4);
  });

  it('range les connexions par ordre alphabétique, les nombres dans l’ordre', () => {
    const named = (id: string, name: string) => conn(id, null, { name });
    const tree = folderTree([
      named('1', 'base 10'),
      named('2', 'Édition'),
      named('3', 'Base 2'),
      named('4', 'archives'),
      named('5', 'Zèbre'),
    ]);
    expect(tree.connections.map((c) => c.name)).toEqual([
      'archives',
      'Base 2',
      'base 10',
      'Édition',
      'Zèbre',
    ]);
  });

  it('met les connexions épinglées en tête de leur dossier', () => {
    const tree = folderTree(
      [conn('a', null), conn('b', null), conn('c', null), conn('d', 'X'), conn('e', 'X')],
      [],
      ['e', 'c'],
    );
    expect(tree.connections.map((c) => c.id)).toEqual(['c', 'a', 'b']);
    expect(tree.folders[0].connections.map((c) => c.id)).toEqual(['e', 'd']);
  });

  it('filtre en gardant les parents des connexions retenues', () => {
    const tree = folderTree([conn('x', 'Clients/Acme'), conn('y', 'Clients')], ['Vide']);
    const kept = filterTree(tree, (c) => c.id === 'x', false)!;
    expect(allFolders(kept)).toEqual(['Clients', 'Clients/Acme']);
    expect(kept.folders[0].connections).toEqual([]);
    expect(allFolders(filterTree(tree, () => true, true)!)).toContain('Vide');
  });

  it('range les connexions comme l’accueil (alphabétique, sans dossier à la fin)', () => {
    const list = [
      conn('z', null),
      conn('b2', 'B'),
      conn('acme', 'Clients/Acme'),
      conn('b1', 'B'),
      conn('sf', 'Clients', { provider: 'salesforce' }),
      conn('y', 'Clients'),
    ];
    const groups = connectionGroups(list, (c) => c.provider !== 'salesforce');
    expect(groups.map((g) => [g.folder, g.connections.map((c) => c.id)])).toEqual([
      ['B', ['b1', 'b2']],
      ['Clients', ['y']],
      ['Clients/Acme', ['acme']],
      ['', ['z']],
    ]);
    expect(connectionGroups([conn('a', 'X')], (c) => c.id !== 'a')).toEqual([]);
  });

  it('renomme ou déplace un dossier et ses sous-dossiers', () => {
    expect(renamedFolder('Clients/Acme/Prod', 'Clients/Acme', 'Clients/ACME')).toBe(
      'Clients/ACME/Prod',
    );
    expect(renamedFolder('Clients/Acme', 'Clients', 'Archives/Clients')).toBe(
      'Archives/Clients/Acme',
    );
    expect(renamedFolder('ClientsX', 'Clients', 'Y')).toBe('ClientsX');
  });
});

describe('étiquettes et filtre', () => {
  it('nettoie, dédoublonne et compte', () => {
    expect(normalizeTags([' #prod ', 'Prod', 'client  A', ''])).toEqual(['prod', 'client A']);
    expect(
      tagCounts([conn('a', null, { tags: ['prod', 'rh'] }), conn('b', null, { tags: ['Prod'] })]),
    ).toEqual([
      { tag: 'prod', count: 2 },
      { tag: 'rh', count: 1 },
    ]);
    expect(tagColor('prod')).toBe(tagColor('PROD'));
  });

  it('cherche dans le nom, l’adresse, le dossier et les étiquettes ; étiquettes exigées', () => {
    const c = conn('Paie', 'RH', { tags: ['prod', 'oracle-19'] });
    expect(matchesConnection(c, 'ora-prod:1521/PAIE', '', [])).toBe(true);
    expect(matchesConnection(c, 'ora-prod:1521/PAIE', 'oracle-1', [])).toBe(true);
    expect(matchesConnection(c, 'ora-prod:1521/PAIE', 'rh', ['PROD'])).toBe(true);
    expect(matchesConnection(c, 'ora-prod:1521/PAIE', '', ['prod', 'recette'])).toBe(false);
  });
});

describe('statistiques et tri', () => {
  const now = Date.UTC(2026, 9, 27);
  const list = [
    conn('a', null, { provider: 'oracle' }),
    conn('b', null),
    conn('c', null, { provider: 'oracle' }),
  ];
  const usage = {
    a: { opens: 2, queries: 10, errors: 1, totalMs: 500 },
    b: { opens: 9, queries: 1, errors: 0, totalMs: 100 },
  };
  const lastUsed = { a: now - 86_400_000, b: now - 100 * 86_400_000 };

  it('résume l’utilisation', () => {
    expect(usageSummary(list, usage, lastUsed, now)).toMatchObject({
      total: 3,
      providers: [
        { provider: 'oracle', count: 2 },
        { provider: 'postgres', count: 1 },
      ],
      activeWeek: 1,
      dormant: 2,
      queries: 11,
      errors: 1,
      averageMs: 600 / 11,
      top: { id: 'b' },
    });
  });

  it('trie par colonne, le nom en départage', () => {
    const ids = (key: 'queries' | 'lastUsed' | 'average', desc: boolean) =>
      [...list].sort(compareConnections({ key, desc }, usage, lastUsed)).map((c) => c.id);
    expect(ids('queries', true)).toEqual(['a', 'b', 'c']);
    expect(ids('lastUsed', false)).toEqual(['c', 'b', 'a']);
    expect(ids('average', true)).toEqual(['b', 'a', 'c']);
  });
});
