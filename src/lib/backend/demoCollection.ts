// Démonstration : collection d'équipe en mémoire, avec les règles du moteur (`collection.rs`) :
// phrase de passe à donner une fois, versions vérifiées à la publication, mises à jour qui gardent
// le nom, le rangement et les protections du poste. Rien n'y est chiffré : tout reste ici. Une
// collègue fictive a déjà rempli le dossier. Testé (`demoCollection.test.ts`).

import type { EngineError } from '../../i18n/errors';
import { sharedId, updated } from '../receivedConnections';
import type {
  CollectionEntry,
  CollectionPick,
  CollectionView,
  ConnectionConfig,
  ImportedShare,
  Publication,
  SavedConnection,
} from '../types';

const engineError = (code: string, subject?: string): EngineError => ({ code, subject });

/** Phrase de passe de la collection d'exemple (affichée par la fenêtre de la démonstration). */
export const DEMO_COLLECTION_PASSPHRASE = 'tanuki-equipe-2026';
/** Dossier que choisit la démonstration (`pickDirectory`), rempli par une collègue. */
export const DEMO_COLLECTION_DIR = 'datanuki';

const HOUR = 3_600_000;

interface DemoCollection {
  passphrase: string;
  unlocked: boolean;
  entries: CollectionEntry[];
}

const config = (
  name: string,
  provider: ConnectionConfig['provider'],
  more: Partial<ConnectionConfig>,
): ConnectionConfig => ({
  id: '',
  name,
  provider,
  host: '',
  port: null,
  database: '',
  username: '',
  file: '',
  ssl: 'prefer',
  integrated: false,
  color: null,
  folder: 'Équipe',
  ...more,
});

function sample(now: number): DemoCollection {
  const entry = (id: string, hours: number, hasPassword: boolean, c: ConnectionConfig) => ({
    id,
    config: c,
    hasPassword,
    updatedAt: now - hours * HOUR,
  });
  return {
    passphrase: DEMO_COLLECTION_PASSPHRASE,
    unlocked: false,
    entries: [
      entry(
        'equipe-recette',
        30,
        true,
        config('Recette facturation', 'postgres', {
          host: 'recette-db.exemple.fr',
          port: 5432,
          database: 'facturation',
          username: 'recette',
          environment: 'test',
        }),
      ),
      entry(
        'equipe-entrepot',
        5,
        false,
        config('Entrepôt de données', 'sql-server', {
          host: 'entrepot.exemple.fr',
          port: 1433,
          database: 'DWH',
          integrated: true,
          environment: 'production',
          readOnly: true,
        }),
      ),
    ],
  };
}

const folders = new Map<string, DemoCollection>();

/** Remet la démonstration à son début (tests). */
export function resetDemoCollections(now = Date.now()) {
  folders.clear();
  folders.set(DEMO_COLLECTION_DIR, sample(now));
}
resetDemoCollections();

export function readDemoCollection(dir: string): CollectionView {
  const found = folders.get(dir);
  if (!found) return { exists: false, locked: false, entries: [], unreadable: 0 };
  return {
    exists: true,
    locked: !found.unlocked,
    entries: found.unlocked ? structuredClone(found.entries) : [],
    unreadable: 0,
  };
}

export function openDemoCollection(dir: string, passphrase: string, create: boolean) {
  const found = folders.get(dir);
  if (create) {
    if (found) throw engineError('conflict');
    if ([...passphrase].length < 8) throw engineError('missingParameter', 'passphrase');
    folders.set(dir, { passphrase, unlocked: true, entries: [] });
    return;
  }
  if (!found) throw engineError('fileNotFound', dir);
  if (found.passphrase !== passphrase) throw engineError('wrongPassword');
  found.unlocked = true;
}

function opened(dir: string): DemoCollection {
  const found = folders.get(dir);
  if (!found) throw engineError('fileNotFound', dir);
  if (!found.unlocked) throw engineError('wrongPassword');
  return found;
}

export function changeDemoPassphrase(dir: string, passphrase: string) {
  if ([...passphrase].length < 8) throw engineError('missingParameter', 'passphrase');
  opened(dir).passphrase = passphrase;
}

export function forgetDemoCollection(dir: string) {
  const found = folders.get(dir);
  if (found) found.unlocked = false;
}

export function removeFromDemoCollection(dir: string, ids: string[]) {
  const found = opened(dir);
  found.entries = found.entries.filter((e) => !ids.includes(e.id));
}

/** Enregistre une connexion de la démonstration, avec sa provenance. */
export type SaveDemo = (
  config: ConnectionConfig,
  password: string | undefined,
  origin: SavedConnection['origin'],
) => Promise<SavedConnection>;

/** Enregistre une connexion reçue, comme `ConnectionStore::receive` du moteur. */
export async function receiveDemo(
  received: { config: ConnectionConfig; password?: string; origin?: SavedConnection['origin'] },
  replace: string | undefined,
  list: SavedConnection[],
  save: SaveDemo,
): Promise<SavedConnection> {
  const { config: incoming, password, origin } = received;
  if (!replace) return save({ ...incoming, id: '' }, password, origin);
  const local = list.find((c) => c.id === replace);
  if (!local) throw engineError('sessionNotFound', replace);
  const next = updated(local, { config: incoming, hasPassword: !!password });
  // Autre serveur ou autre compte : le mot de passe d'ici n'y suit pas.
  const moved = (['provider', 'host', 'port', 'connectionString', 'username', 'ssl'] as const).some(
    (field) => (local[field] ?? null) !== (next[field] ?? null),
  );
  return save(next, password || (moved ? '' : undefined), origin ?? local.origin);
}

export async function publishDemo(
  dir: string,
  items: Publication[],
  includePasswords: boolean,
  list: SavedConnection[],
  save: SaveDemo,
): Promise<ImportedShare> {
  const found = opened(dir);
  const done: ImportedShare = { saved: [], failed: [] };
  for (const { connectionId, expected } of items) {
    const local = list.find((c) => c.id === connectionId);
    if (!local) throw engineError('sessionNotFound', connectionId);
    const id = sharedId(local);
    const previous = found.entries.find((e) => e.id === id);
    if (previous?.updatedAt !== expected) {
      done.failed.push({ name: local.name, error: engineError('conflict', local.name) });
      continue;
    }
    const { hasPassword, hasSshSecret: _ssh, origin: _origin, ...own } = local;
    const updatedAt = Math.max(Date.now(), (previous?.updatedAt ?? 0) + 1);
    const entry: CollectionEntry = {
      id,
      config: { ...own, id: '' },
      hasPassword:
        (includePasswords && hasPassword && local.provider !== 'salesforce') ||
        (!!previous?.hasPassword && previous.config.host === own.host),
      updatedAt,
    };
    found.entries = [...found.entries.filter((e) => e.id !== id), entry];
    done.saved.push(await save(own, undefined, { id, at: updatedAt }));
  }
  return done;
}

export async function takeDemo(
  dir: string,
  picks: CollectionPick[],
  list: SavedConnection[],
  save: SaveDemo,
): Promise<ImportedShare> {
  const found = opened(dir);
  const done: ImportedShare = { saved: [], failed: [] };
  for (const { id, name, replace } of picks) {
    const entry = found.entries.find((e) => e.id === id);
    if (!entry) {
      done.failed.push({ name: name ?? id, error: engineError('fileNotFound', id) });
      continue;
    }
    done.saved.push(
      await receiveDemo(
        {
          config: { ...entry.config, ...(name ? { name } : {}) },
          // Démonstration : les mots de passe ne sont pas gardés.
          ...(entry.hasPassword ? { password: 'demo' } : {}),
          origin: { id, at: entry.updatedAt },
        },
        replace,
        list,
        save,
      ),
    );
  }
  return done;
}
