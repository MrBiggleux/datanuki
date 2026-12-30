import { describe, expect, it } from 'vitest';
import {
  createDatabase,
  databaseFileName,
  databaseNameProblem,
  serverRefusal,
} from './newDatabase';
import type { SavedConnection } from './types';

describe('nouvelle base', () => {
  it('écrit CREATE DATABASE dans la syntaxe du serveur', () => {
    expect(createDatabase('postgres', ' ventes ')).toBe('CREATE DATABASE ventes');
    expect(createDatabase('postgres', 'Mes ventes')).toBe('CREATE DATABASE "Mes ventes"');
    expect(createDatabase('sql-server', 'a]b')).toBe('CREATE DATABASE [a]]b]');
    expect(createDatabase('mysql', 'ventes')).toBe('CREATE DATABASE ventes CHARACTER SET utf8mb4');
    expect(createDatabase('sqlite', 'ventes')).toBeNull();
    expect(createDatabase('oracle', 'ventes')).toBeNull();
  });

  it('refuse un nom impossible', () => {
    expect(databaseNameProblem('postgres', '  ')).toBe('empty');
    expect(databaseNameProblem('postgres', 'é'.repeat(32))).toBe('long');
    expect(databaseNameProblem('sql-server', 'é'.repeat(32))).toBeNull();
    expect(databaseNameProblem('mysql', 'a/b')).toBe('characters');
    expect(databaseNameProblem('sql-server', 'Master')).toBe('system');
    expect(databaseNameProblem('sqlite', 'postgres')).toBeNull();
  });

  it('propose un nom de fichier que tout système accepte', () => {
    expect(databaseFileName('sqlite', 'Ma boutique')).toBe('Ma boutique.sqlite');
    expect(databaseFileName('duckdb', 'a:b/c?. ')).toBe('a_b_c_.duckdb');
    expect(databaseFileName('sqlite', ' ')).toBe('base.sqlite');
  });

  it('dit quelles connexions peuvent créer une base', () => {
    const connection = (patch: Partial<SavedConnection>) =>
      ({ provider: 'postgres', hasPassword: true, integrated: false, ...patch }) as SavedConnection;
    expect(serverRefusal(connection({}))).toBeNull();
    expect(serverRefusal(connection({ provider: 'oracle' }))).toBe('provider');
    expect(serverRefusal(connection({ provider: 'sqlite' }))).toBe('provider');
    expect(serverRefusal(connection({ readOnly: true }))).toBe('read-only');
    expect(serverRefusal(connection({ hasPassword: false }))).toBe('password');
    expect(serverRefusal(connection({ hasPassword: false, integrated: true }))).toBeNull();
  });
});
