import { describe, expect, it } from 'vitest';
import { translate, type Translate } from '../i18n';
import { launcherEntries, PINNED_MAX, RECENT_MAX } from './launcher';
import type { SavedConnection } from './types';

const fr: Translate = (key, params) => translate('fr', key, params);

const conn = (id: string, extra: Partial<SavedConnection> = {}) =>
  ({
    id,
    name: `Base ${id}`,
    provider: 'postgres',
    host: 'db.local',
    port: 5432,
    database: 'app',
    username: 'lecteur',
    file: '',
    ssl: 'prefer',
    integrated: false,
    color: null,
    hasPassword: false,
    ...extra,
  }) as SavedConnection;

describe('Jump List et menu du Dock', () => {
  it('tâches toujours là, sans connexion', () => {
    const launcher = launcherEntries(fr, [], [], {});
    expect(launcher.tasks.map((t) => [t.action.kind, t.title])).toEqual([
      ['new-sheet', 'Nouvelle feuille'],
      ['open-file', 'Ouvrir un fichier SQL…'],
      ['new-connection', 'Nouvelle connexion…'],
    ]);
    expect(launcher.groups).toEqual([]);
  });

  it('épinglées dans l’ordre d’épinglage, puis récentes non épinglées', () => {
    const list = [conn('a'), conn('b'), conn('c'), conn('d'), conn('e')];
    const launcher = launcherEntries(fr, list, ['c', 'disparue', 'a'], {
      a: 50,
      b: 10,
      d: 30,
    });
    expect(launcher.groups.map((g) => g.title)).toEqual([
      'Connexions épinglées',
      'Connexions récentes',
    ]);
    expect(launcher.groups[0].items.map((i) => i.action)).toEqual([
      { kind: 'connect', id: 'c' },
      { kind: 'connect', id: 'a' },
    ]);
    // « a » est épinglée : pas répétée ; « e » jamais ouverte : absente.
    expect(launcher.groups[1].items.map((i) => i.title)).toEqual(['Base d', 'Base b']);
    expect(launcher.groups[0].items[0].hint).toBe('PostgreSQL · lecteur@db.local:5432/app');
  });

  it('bornée, groupe sans entrée retiré', () => {
    const list = Array.from({ length: 30 }, (_, i) => conn(`c${i}`));
    const pinned = list.slice(0, 20).map((c) => c.id);
    const lastUsed = Object.fromEntries(list.map((c, i) => [c.id, i + 1]));
    const launcher = launcherEntries(fr, list, pinned, lastUsed);
    expect(launcher.groups[0].items).toHaveLength(PINNED_MAX);
    expect(launcher.groups[1].items).toHaveLength(RECENT_MAX);
    expect(launcher.groups[1].items[0].title).toBe('Base c29');
    expect(launcherEntries(fr, list, pinned, {}).groups).toHaveLength(1);
  });
});
