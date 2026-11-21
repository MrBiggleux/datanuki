import { describe, expect, it } from 'vitest';
import type { Provider } from '../types';
import { blankConfig, type ImportedConnection } from './common';
import {
  missingAccounts,
  passwordFor,
  pgpassEntries,
  pgpassPassword,
  withPgpass,
  type PgpassEntry,
} from './passwords';

const imported = (
  key: string,
  username: string,
  extra: Partial<ImportedConnection> & { provider?: Provider; integrated?: boolean } = {},
): ImportedConnection => {
  const { provider = 'oracle', integrated = false, ...rest } = extra;
  return {
    key,
    config: { ...blankConfig(provider), name: key, host: `${key}.local`, username, integrated },
    notes: [],
    ...rest,
  };
};

describe('mots de passe manquants, par compte', () => {
  const list = [
    imported('recette', 'APP_USER'),
    imported('prod', 'app_user'),
    imported('pg', 'App_User', { provider: 'postgres' }),
    imported('dev', 'jdupont', { secret: 'import-secret:trouvé' }),
    imported('windows', 'DOMAIN\\me', { provider: 'sql-server', integrated: true }),
    imported('local', '', { provider: 'sqlite' }),
    imported('alias', ''),
    imported('ignorée', 'APP_USER'),
  ];
  const chosen = new Set(list.map((c) => c.key).filter((k) => k !== 'ignorée'));

  it('regroupe les connexions choisies sans mot de passe par compte, casse ignorée', () => {
    expect(missingAccounts(list, chosen, true)).toEqual([
      {
        key: 'app_user',
        username: 'APP_USER',
        connections: ['recette', 'prod', 'pg'],
        providers: ['oracle', 'postgres'],
      },
    ]);
  });

  it('demande aussi les mots de passe trouvés quand ils ne sont pas repris', () => {
    expect(missingAccounts(list, chosen, false).map((a) => a.username)).toEqual([
      'APP_USER',
      'jdupont',
    ]);
  });

  it('donne à chaque connexion le mot de passe trouvé, sinon celui de son compte', () => {
    const typed = { app_user: 'S3cret', jdupont: 'autre' };
    expect(passwordFor(list[1], typed, true)).toBe('S3cret');
    expect(passwordFor(list[3], typed, true)).toBe('import-secret:trouvé');
    expect(passwordFor(list[3], typed, false)).toBe('autre');
    expect(passwordFor(list[6], typed, true)).toBeUndefined();
    expect(passwordFor(list[0], { app_user: '' }, true)).toBeUndefined();
  });
});

describe('.pgpass', () => {
  // Lignes lues par le moteur (`pgpass_entries`, testé côté Rust), mots de passe en jetons.
  const entries: PgpassEntry[] = [
    { fields: ['db.prod.local', '5432', 'ventes', 'app'], secret: 'import-secret:prod' },
    { fields: ['*', '5432', '*', 'app'], secret: 'import-secret:partout' },
    { fields: ['localhost', '*', '*', 'postgres'], secret: 'import-secret:local' },
  ];

  it('lit le voisin du moteur, sans planter sur un texte abîmé', () => {
    expect(pgpassEntries(JSON.stringify(entries))).toEqual(entries);
    expect(pgpassEntries(JSON.stringify([...entries, { fields: ['x'], secret: 1 }]))).toEqual(
      entries,
    );
    expect(pgpassEntries('{')).toEqual([]);
    expect(pgpassEntries(undefined)).toEqual([]);
  });

  it('prend la première ligne qui correspond, avec les jokers', () => {
    const at = (host: string, database: string, username: string, port: number | null = null) =>
      pgpassPassword(entries, { host, port, database, username });
    expect(at('db.prod.local', 'ventes', 'app')).toBe('import-secret:prod');
    expect(at('db.prod.local', 'stock', 'app')).toBe('import-secret:partout');
    expect(at('autre', 'x', 'app', 6432)).toBeUndefined();
    expect(at('127.0.0.1', '', 'postgres', 5433)).toBe('import-secret:local');
    expect(at('', '', 'postgres')).toBe('import-secret:local');
  });

  it('complète les connexions PostgreSQL sans mot de passe', () => {
    const list = [
      imported('pg', 'app', { provider: 'postgres' }),
      imported('pg2', 'app', { provider: 'postgres', secret: 'import-secret:déjà' }),
      imported('ora', 'app'),
    ];
    list[0].config.database = 'ventes';
    list[0].config.host = 'db.prod.local';
    expect(withPgpass(list, entries).map((c) => c.secret)).toEqual([
      'import-secret:prod',
      'import-secret:déjà',
      undefined,
    ]);
    expect(withPgpass(list, [])).toBe(list);
  });
});
