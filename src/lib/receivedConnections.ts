// Connexions reçues d'un partage ou de la collection d'équipe : reconnaître celles que le poste a
// déjà, dire ce qu'une mise à jour changerait, et où en est chaque connexion de la collection.
// La mise à jour elle-même est faite par le moteur (`ConnectionStore::receive`), dont `updated`
// est le reflet (démonstration). Module sans état, testé (`receivedConnections.test.ts`).

import { connectionIdentity } from './connectionImport';
import type { CollectionEntry, ConnectionConfig, SavedConnection } from './types';

/** Connexion reçue, avant de savoir ce qu'on en fait. */
export interface Received {
  config: ConnectionConfig;
  hasPassword: boolean;
  /** Identifiant de la connexion chez qui l'a partagée, ou dans la collection. */
  origin?: string;
}

/** Identifiant sous lequel une connexion du poste voyage (celui d'origine, sinon le sien). */
export const sharedId = (c: SavedConnection) => c.origin?.id ?? c.id;

/** Identité d'une connexion : son adresse et son compte, chaîne de connexion comprise. */
const identity = (c: ConnectionConfig) =>
  `${connectionIdentity(c)}|${c.connectionString?.trim() ?? ''}`;

/**
 * Connexion du poste qui correspond à une connexion reçue : la même d'origine, même renommée ou
 * déplacée ; sinon celle de même adresse et de même compte.
 */
export function matchReceived(
  received: Received,
  list: SavedConnection[],
): SavedConnection | undefined {
  const { origin, config } = received;
  return (
    (origin ? list.find((c) => sharedId(c) === origin) : undefined) ??
    list.find((c) => identity(c) === identity(config))
  );
}

/** Rapproche plusieurs connexions reçues : une connexion du poste ne sert qu'une fois. */
export function matchAll(
  received: Received[],
  list: SavedConnection[],
): (SavedConnection | undefined)[] {
  const free = new Set(list);
  const take = (find: (c: SavedConnection) => boolean) => {
    const found = [...free].find(find);
    if (found) free.delete(found);
    return found;
  };
  // Les provenances connues d'abord : elles priment sur une simple ressemblance.
  const byOrigin = received.map((r) =>
    r.origin ? take((c) => sharedId(c) === r.origin) : undefined,
  );
  return received.map((r, i) => byOrigin[i] ?? take((c) => identity(c) === identity(r.config)));
}

/**
 * Connexion du poste mise à jour par celle reçue, comme le moteur : comment se connecter vient de
 * la reçue ; nom, rangement et protections restent ceux du poste ; sans mot de passe partagé,
 * chacun garde son compte.
 */
export function updated(local: ConnectionConfig, received: Received): ConnectionConfig {
  const { config } = received;
  return {
    ...config,
    id: local.id,
    name: local.name,
    folder: local.folder,
    tags: local.tags,
    color: local.color,
    schemaFilter: local.schemaFilter ?? config.schemaFilter,
    username: !received.hasPassword && local.username.trim() ? local.username : config.username,
    readOnly: !!local.readOnly || !!config.readOnly,
    masking: local.masking ?? config.masking,
    environment: config.environment ?? local.environment,
    ssh: config.ssh
      ? { ...config.ssh, keyFile: local.ssh?.keyFile ?? config.ssh.keyFile }
      : config.ssh,
  };
}

/** Ce qui change, regroupé comme on en parle. */
export const CHANGE_GROUPS = {
  server: ['provider', 'host', 'port', 'connectionString', 'file'],
  database: ['database', 'sid', 'schema'],
  account: ['username', 'integrated', 'privilege', 'entra', 'clientId'],
  encryption: ['ssl', 'encrypted'],
  ssh: ['ssh'],
  protection: ['readOnly', 'masking', 'environment'],
  options: ['schemaFilter', 'diagnosticsPack'],
} as const satisfies Record<string, readonly (keyof ConnectionConfig)[]>;
export type ChangeGroup = keyof typeof CHANGE_GROUPS;

/** Valeur comparable : vide, faux, absent et `null` disent la même chose ; ordre des clés ignoré. */
function plain(value: unknown): unknown {
  if (value === undefined || value === null || value === '' || value === false) return null;
  if (Array.isArray(value)) return value.map(plain);
  if (typeof value !== 'object') return value;
  return Object.entries(value)
    .map(([key, v]) => [key, plain(v)] as const)
    .filter(([, v]) => v !== null)
    .sort(([a], [b]) => (a < b ? -1 : 1));
}

const differs = (a: unknown, b: unknown) => JSON.stringify(plain(a)) !== JSON.stringify(plain(b));

const groupsOf = (a: ConnectionConfig, b: ConnectionConfig): ChangeGroup[] =>
  (Object.keys(CHANGE_GROUPS) as ChangeGroup[]).filter((group) =>
    CHANGE_GROUPS[group].some((field) => differs(a[field], b[field])),
  );

/** Ce que la connexion reçue changerait à celle du poste (mot de passe à part). */
export const receivedChanges = (local: SavedConnection, received: Received): ChangeGroup[] =>
  groupsOf(local, updated(local, received));

/**
 * Où en est une connexion de la collection sur ce poste : absente (`new`), version plus récente à
 * prendre (`update`), modifiée ici depuis (`edited`, à publier), ou identique (`same`).
 */
export type EntryState = 'update' | 'new' | 'edited' | 'same';
export const ENTRY_STATES: EntryState[] = ['update', 'new', 'edited', 'same'];

export interface CollectionRow {
  entry: CollectionEntry;
  local?: SavedConnection;
  state: EntryState;
  changes: ChangeGroup[];
}

const received = (entry: CollectionEntry): Received => ({
  config: entry.config,
  hasPassword: entry.hasPassword,
  origin: entry.id,
});

export function collectionRows(
  entries: CollectionEntry[],
  list: SavedConnection[],
): CollectionRow[] {
  const matches = matchAll(entries.map(received), list);
  return entries
    .map((entry, i): CollectionRow => {
      const local = matches[i];
      if (!local) return { entry, state: 'new', changes: [] };
      const changes = receivedChanges(local, received(entry));
      const at = local.origin?.id === entry.id ? local.origin.at : undefined;
      let state: EntryState;
      if (at === entry.updatedAt) state = changes.length ? 'edited' : 'same';
      // Jamais prise dans la collection, mais identique : rien à faire, sauf un mot de passe manquant.
      else if (at === undefined && !changes.length && (local.hasPassword || !entry.hasPassword))
        state = 'same';
      else state = 'update';
      return { entry, local, state, changes };
    })
    .sort(
      (a, b) =>
        ENTRY_STATES.indexOf(a.state) - ENTRY_STATES.indexOf(b.state) ||
        a.entry.config.name.localeCompare(b.entry.config.name),
    );
}

/** Ce que signale le bouton de l'accueil : mises à jour, et nouveautés pas encore vues. */
export const collectionNews = (rows: CollectionRow[], seen: string[]) =>
  rows.filter((r) => r.state === 'update' || (r.state === 'new' && !seen.includes(r.entry.id)))
    .length;

/**
 * Connexions du poste que la collection n'a pas, ou dont la version d'ici diffère : celles à
 * proposer à la publication, avec la version que l'on voit (vérifiée par le moteur).
 */
export function publishable(
  rows: CollectionRow[],
  list: SavedConnection[],
): { connection: SavedConnection; row?: CollectionRow }[] {
  const byLocal = new Map(rows.flatMap((r) => (r.local ? [[r.local.id, r] as const] : [])));
  return list.map((connection) => ({ connection, row: byLocal.get(connection.id) }));
}
