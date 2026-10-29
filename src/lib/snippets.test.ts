import { describe, expect, it } from 'vitest';
import { applies, groupSnippets, inFolder, movedFolder, scopeOf, snippetFields } from './snippets';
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

describe('snippetFields', () => {
  it('champs nommés, sans doublon', () => {
    expect(snippetFields('SELECT ${colonne} FROM ${table} GROUP BY ${colonne} ${1:n}')).toEqual([
      'colonne',
      'table',
      'n',
    ]);
  });
});
