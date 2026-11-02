import { describe, expect, it } from 'vitest';
import { isTeamSnippet, teamPath, toPersonal, toTeam } from './library';
import type { SavedConnection, Snippet } from './types';

const snippet = (patch: Partial<Snippet>): Snippet => ({
  id: 'sn-1',
  name: 'Taille des tables',
  sql: 'SELECT 1',
  connectionId: '',
  createdAt: 0,
  updatedAt: 0,
  ...patch,
});

describe('bibliothèque d’équipe', () => {
  it('reconnaît un snippet d’équipe', () => {
    expect(isTeamSnippet(snippet({ id: 'team:Oracle/a.sql' }))).toBe(true);
    expect(isTeamSnippet(snippet({ id: '', library: true }))).toBe(true);
    expect(isTeamSnippet(snippet({}))).toBe(false);
    expect(teamPath(snippet({ id: 'team:Oracle/a.sql' }))).toBe('Oracle/a.sql');
  });

  it('publie un snippet personnel, la connexion devenant son type de base', () => {
    const connections = [{ id: 'c1', provider: 'oracle' } as SavedConnection];
    expect(toTeam(snippet({ connectionId: 'c1' }), connections)).toMatchObject({
      id: '',
      library: true,
      connectionId: '',
      provider: 'oracle',
    });
    expect(toTeam(snippet({ provider: 'postgres' }), connections).provider).toBe('postgres');
    expect(toPersonal(snippet({ id: 'team:a.sql', library: true }))).toMatchObject({
      id: '',
      library: undefined,
    });
  });
});
