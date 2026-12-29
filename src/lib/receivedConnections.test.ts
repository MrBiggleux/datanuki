import { describe, expect, it } from 'vitest';
import {
  collectionNews,
  collectionRows,
  matchAll,
  matchReceived,
  publishable,
  receivedChanges,
  sharedId,
  updated,
} from './receivedConnections';
import type { CollectionEntry, ConnectionConfig, SavedConnection } from './types';

const config = (more: Partial<ConnectionConfig> = {}): ConnectionConfig => ({
  id: '',
  name: 'Ventes',
  provider: 'postgres',
  host: 'db.exemple.fr',
  port: 5432,
  database: 'ventes',
  username: 'lecture',
  file: '',
  ssl: 'prefer',
  integrated: false,
  color: null,
  folder: null,
  ...more,
});
const local = (id: string, more: Partial<SavedConnection> = {}): SavedConnection => ({
  ...config(),
  hasPassword: false,
  ...more,
  id,
});
const entry = (
  id: string,
  more: Partial<ConnectionConfig> = {},
  at = 10,
  hasPassword = false,
): CollectionEntry => ({ id, config: config(more), hasPassword, updatedAt: at });

describe('connexion reçue que le poste a déjà', () => {
  it('reconnue par sa provenance, même renommée et déplacée sur un autre serveur', () => {
    const mine = local('a', { name: 'Autre', host: 'ancien', origin: { id: 'x', at: 1 } });
    const same = local('b');
    expect(sharedId(mine)).toBe('x');
    const received = { config: config(), hasPassword: false, origin: 'x' };
    expect(matchReceived(received, [same, mine])).toBe(mine);
  });

  it('son propre partage revient à la connexion d’origine', () => {
    const mine = local('a', { host: 'ancien' });
    expect(matchReceived({ config: config(), hasPassword: false, origin: 'a' }, [mine])).toBe(mine);
  });

  it('sinon par son adresse et son compte, chaîne de connexion comprise', () => {
    const received = { config: config({ host: 'DB.exemple.fr' }), hasPassword: false };
    expect(matchReceived(received, [local('a')])?.id).toBe('a');
    expect(matchReceived(received, [local('a', { username: 'autre' })])).toBeUndefined();
    const alias = (connectionString: string) => config({ host: '', connectionString });
    expect(
      matchReceived({ config: alias('PROD'), hasPassword: false }, [
        local('a', { host: '', connectionString: 'RECETTE' }),
      ]),
    ).toBeUndefined();
  });

  it('une connexion du poste ne sert qu’une fois, la provenance d’abord', () => {
    const a = local('a');
    const list = [a, local('b', { host: 'autre' })];
    const found = matchAll(
      [
        { config: config(), hasPassword: false },
        { config: config(), hasPassword: false, origin: 'a' },
      ],
      list,
    );
    expect(found).toEqual([undefined, a]);
  });
});

describe('mise à jour', () => {
  it('garde le nom, le rangement et les protections ; prend la façon de se connecter', () => {
    const mine = local('a', {
      name: 'Mes ventes',
      folder: 'Perso',
      tags: ['x'],
      readOnly: true,
      environment: 'production',
    });
    const next = updated(mine, {
      config: config({ host: 'nouveau', port: 5433, folder: 'Équipe', readOnly: false }),
      hasPassword: false,
    });
    expect(next).toMatchObject({
      id: 'a',
      name: 'Mes ventes',
      folder: 'Perso',
      tags: ['x'],
      readOnly: true,
      environment: 'production',
      host: 'nouveau',
      port: 5433,
    });
  });

  it('sans mot de passe partagé, chacun garde son compte', () => {
    const mine = local('a', { username: 'moi' });
    const received = config({ username: 'elle' });
    expect(updated(mine, { config: received, hasPassword: false }).username).toBe('moi');
    expect(updated(mine, { config: received, hasPassword: true }).username).toBe('elle');
    expect(receivedChanges(mine, { config: received, hasPassword: false })).toEqual([]);
    expect(receivedChanges(mine, { config: received, hasPassword: true })).toEqual(['account']);
  });

  it('dit ce qui change ; vide, faux et absent se valent', () => {
    const mine = local('a', { readOnly: false, schema: '' });
    expect(receivedChanges(mine, { config: config(), hasPassword: false })).toEqual([]);
    expect(
      receivedChanges(mine, {
        config: config({ host: 'x', database: 'y', ssl: 'require', readOnly: true }),
        hasPassword: false,
      }),
    ).toEqual(['server', 'database', 'encryption', 'protection']);
  });
});

describe('collection d’équipe', () => {
  const taken = (at: number, more: Partial<SavedConnection> = {}) =>
    local('a', { ...more, origin: { id: 'x', at } });
  const state = (e: CollectionEntry, ...list: SavedConnection[]) =>
    collectionRows([e], list)[0].state;

  it('absente, plus récente, modifiée ici ou identique', () => {
    expect(state(entry('x'))).toBe('new');
    expect(state(entry('x', { host: 'nouveau' }, 20), taken(10))).toBe('update');
    expect(state(entry('x'), taken(10, { host: 'ici' }))).toBe('edited');
    expect(state(entry('x'), taken(10))).toBe('same');
    // Renommée ou rangée ailleurs ici : rien à publier.
    expect(state(entry('x'), taken(10, { name: 'Chez moi', folder: 'Perso' }))).toBe('same');
  });

  it('déjà sur le poste sans venir de la collection', () => {
    expect(state(entry('x'), local('b'))).toBe('same');
    // Le mot de passe de l'équipe manque ici.
    expect(state(entry('x', {}, 10, true), local('b'))).toBe('update');
    expect(state(entry('x', {}, 10, true), local('b', { hasPassword: true }))).toBe('same');
  });

  it('triée par état puis par nom, nouveautés comptées', () => {
    const rows = collectionRows(
      [
        entry('same', { host: 's' }),
        entry('n2', { name: 'Zoo', host: 'z' }),
        entry('n1', { name: 'Achats', host: 'a' }),
        entry('u', { host: 'nouveau' }, 20),
      ],
      [local('1', { host: 's' }), local('2', { host: 'u', origin: { id: 'u', at: 10 } })],
    );
    expect(rows.map((r) => r.entry.id)).toEqual(['u', 'n1', 'n2', 'same']);
    expect(collectionNews(rows, [])).toBe(3);
    // Une nouveauté vue n'est plus signalée ; une mise à jour, tant qu'elle attend.
    expect(collectionNews(rows, ['n1', 'n2', 'u'])).toBe(1);
  });

  it('publication : toutes les connexions, avec leur ligne dans la collection', () => {
    const list = [taken(10), local('b', { host: 'autre' })];
    const items = publishable(collectionRows([entry('x')], list), list);
    expect(items.map((i) => [i.connection.id, i.row?.state])).toEqual([
      ['a', 'same'],
      ['b', undefined],
    ]);
  });
});
