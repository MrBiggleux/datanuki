import { beforeEach, describe, expect, it } from 'vitest';
import type { SavedConnection } from '../types';
import {
  changeDemoPassphrase,
  DEMO_COLLECTION_DIR as DIR,
  DEMO_COLLECTION_PASSPHRASE as PHRASE,
  forgetDemoCollection,
  openDemoCollection,
  publishDemo,
  readDemoCollection,
  removeFromDemoCollection,
  resetDemoCollections,
  takeDemo,
  type SaveDemo,
} from './demoCollection';

let list: SavedConnection[];
/** Mot de passe reçu par le dernier enregistrement : '' l'efface, `undefined` le garde. */
let password: string | undefined;
const save: SaveDemo = async (config, secret, origin) => {
  password = secret;
  const id = config.id || `n${list.length}`;
  const before = list.find((c) => c.id === id);
  const saved: SavedConnection = {
    ...config,
    id,
    origin,
    hasPassword: secret === undefined ? !!before?.hasPassword : !!secret,
  };
  list = [...list.filter((c) => c.id !== id), saved];
  return saved;
};

beforeEach(() => {
  resetDemoCollections(1_000_000_000);
  list = [];
});

describe('collection de la démonstration', () => {
  it('s’ouvre avec la phrase de l’équipe, se quitte, change de phrase', () => {
    expect(readDemoCollection(DIR)).toMatchObject({ exists: true, locked: true, entries: [] });
    expect(() => openDemoCollection(DIR, 'autre chose', false)).toThrow(
      expect.objectContaining({ code: 'wrongPassword' }),
    );
    openDemoCollection(DIR, PHRASE, false);
    expect(readDemoCollection(DIR).entries).toHaveLength(2);
    changeDemoPassphrase(DIR, 'nouvelle-phrase');
    forgetDemoCollection(DIR);
    expect(readDemoCollection(DIR).locked).toBe(true);
    openDemoCollection(DIR, 'nouvelle-phrase', false);
  });

  it('un dossier vide reçoit une collection, une seule fois', () => {
    expect(readDemoCollection('vide').exists).toBe(false);
    openDemoCollection('vide', 'phrase-longue', true);
    expect(readDemoCollection('vide')).toMatchObject({ exists: true, locked: false });
    expect(() => openDemoCollection('vide', 'phrase-longue', true)).toThrow();
  });

  it('prendre, modifier, publier : la provenance suit, une version dépassée est refusée', async () => {
    openDemoCollection(DIR, PHRASE, false);
    const [first] = readDemoCollection(DIR).entries;
    const taken = await takeDemo(DIR, [{ id: first.id, name: 'Chez moi' }], list, save);
    expect(taken.saved[0]).toMatchObject({
      name: 'Chez moi',
      hasPassword: true,
      origin: { id: first.id, at: first.updatedAt },
    });

    const [mine] = list;
    list = [{ ...mine, port: 6000 }];
    const item = { connectionId: mine.id, expected: first.updatedAt };
    const published = await publishDemo(DIR, [item], false, list, save);
    expect(published.failed).toEqual([]);
    const now = readDemoCollection(DIR).entries.find((e) => e.id === first.id)!;
    expect(now.config.port).toBe(6000);
    expect(list[0].origin?.at).toBe(now.updatedAt);

    const late = await publishDemo(DIR, [item], false, list, save);
    expect(late.failed[0].error).toMatchObject({ code: 'conflict' });
  });

  it('un mot de passe d’ici ne suit pas vers un autre serveur', async () => {
    openDemoCollection(DIR, PHRASE, false);
    const entry = readDemoCollection(DIR).entries.find((e) => !e.hasPassword)!;
    list = [{ ...entry.config, id: 'a', host: 'ancien', hasPassword: true }];
    await takeDemo(DIR, [{ id: entry.id, replace: 'a' }], list, save);
    expect(password).toBe('');
    expect(list[0]).toMatchObject({ host: entry.config.host, hasPassword: false });
    await takeDemo(DIR, [{ id: entry.id, replace: 'a' }], list, save);
    expect(password).toBeUndefined();
  });

  it('retirée de la collection, elle reste sur le poste', async () => {
    openDemoCollection(DIR, PHRASE, false);
    const [first] = readDemoCollection(DIR).entries;
    await takeDemo(DIR, [{ id: first.id }], list, save);
    removeFromDemoCollection(DIR, [first.id]);
    expect(readDemoCollection(DIR).entries).toHaveLength(1);
    expect(list).toHaveLength(1);
  });
});
