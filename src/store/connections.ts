import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { backend } from '../lib/backend';
import { normalizeTags } from '../lib/connectionList';
import type { ConnectionConfig, SavedConnection, SchemaFilter } from '../lib/types';
import { notify } from './toasts';

interface ConnectionsState {
  list: SavedConnection[];
  loaded: boolean;
  /** Dernière ouverture de chaque connexion (horodatage), pour l'accueil. */
  lastUsed: Record<string, number>;
  /** Nombre d'ouvertures de chaque connexion (statistiques de l'accueil). */
  opens: Record<string, number>;
  /**
   * Dossiers créés depuis l'accueil, gardés même vides (chemins « a/b ») ; ceux qui ont des
   * connexions viennent de leur champ `folder`.
   */
  folders: string[];
  /**
   * Connexions épinglées (identifiants, dans l'ordre d'épinglage) : en tête de leur dossier à
   * l'accueil, et proposées par la Jump List de Windows et le menu du Dock de macOS.
   */
  pinned: string[];
  togglePinned: (id: string) => void;
  setFolders: (folders: string[]) => void;
  load: () => Promise<void>;
  /** `sshSecret` : secret du tunnel SSH (absent inchangé, vide supprimé). */
  save: (
    config: ConnectionConfig,
    password?: string,
    sshSecret?: string,
  ) => Promise<SavedConnection>;
  remove: (id: string) => Promise<void>;
  /**
   * Enregistre plusieurs connexions (actions groupées, mots de passe inchangés), une à une ;
   * la liste n'est redessinée qu'une fois. Renvoie celles qui ont échoué, avec leur erreur.
   */
  saveMany: (configs: ConnectionConfig[]) => Promise<{ id: string; error: unknown }[]>;
  /** Supprime plusieurs connexions ; renvoie celles qui ont échoué, avec leur erreur. */
  removeMany: (ids: string[]) => Promise<{ id: string; error: unknown }[]>;
  /** Épingle ou désépingle plusieurs connexions. */
  setPinned: (ids: string[], pinned: boolean) => void;
  touch: (id: string) => void;
}

export const useConnections = create<ConnectionsState>()(
  persist(
    (set, get) => ({
      list: [],
      loaded: false,
      lastUsed: {},
      opens: {},
      folders: [],
      pinned: [],
      togglePinned: (id) =>
        set((s) => ({
          pinned: s.pinned.includes(id) ? s.pinned.filter((p) => p !== id) : [...s.pinned, id],
        })),
      setFolders: (folders) => set({ folders: [...new Set(folders)] }),
      async load() {
        const list = await backend.listConnections();
        set({ list, loaded: true });
      },
      async save(config, password, sshSecret) {
        const saved = await backend.saveConnection(config, password, sshSecret);
        set((s) => {
          const exists = s.list.some((c) => c.id === saved.id);
          return {
            list: exists ? s.list.map((c) => (c.id === saved.id ? saved : c)) : [...s.list, saved],
          };
        });
        return saved;
      },
      async saveMany(configs) {
        const saved: SavedConnection[] = [];
        const failed: { id: string; error: unknown }[] = [];
        for (const config of configs) {
          try {
            saved.push(await backend.saveConnection(config));
          } catch (error) {
            failed.push({ id: config.id, error });
          }
        }
        const byId = new Map(saved.map((c) => [c.id, c]));
        set((s) => ({ list: s.list.map((c) => byId.get(c.id) ?? c) }));
        return failed;
      },
      async removeMany(ids) {
        const removed = new Set<string>();
        const failed: { id: string; error: unknown }[] = [];
        for (const id of ids) {
          try {
            await backend.deleteConnection(id);
            removed.add(id);
          } catch (error) {
            failed.push({ id, error });
          }
        }
        const keep = <T>(record: Record<string, T>) =>
          Object.fromEntries(Object.entries(record).filter(([id]) => !removed.has(id)));
        set((s) => ({
          list: s.list.filter((c) => !removed.has(c.id)),
          lastUsed: keep(s.lastUsed),
          opens: keep(s.opens),
          pinned: s.pinned.filter((p) => !removed.has(p)),
        }));
        return failed;
      },
      setPinned: (ids, pinned) =>
        set((s) => ({
          pinned: pinned
            ? [...s.pinned, ...ids.filter((id) => !s.pinned.includes(id))]
            : s.pinned.filter((p) => !ids.includes(p)),
        })),
      async remove(id) {
        await backend.deleteConnection(id);
        const lastUsed = { ...get().lastUsed };
        const opens = { ...get().opens };
        delete lastUsed[id];
        delete opens[id];
        set((s) => ({
          list: s.list.filter((c) => c.id !== id),
          lastUsed,
          opens,
          pinned: s.pinned.filter((p) => p !== id),
        }));
      },
      touch: (id) =>
        set((s) => ({
          lastUsed: { ...s.lastUsed, [id]: Date.now() },
          opens: { ...s.opens, [id]: (s.opens[id] ?? 0) + 1 },
        })),
    }),
    // Utilisation, dossiers vides et épingles gardés ici : la liste vient du moteur.
    {
      name: 'datanuki.connections',
      version: 1,
      partialize: ({ lastUsed, opens, folders, pinned }) => ({ lastUsed, opens, folders, pinned }),
    },
  ),
);

export const connectionById = (id: string) =>
  useConnections.getState().list.find((c) => c.id === id);

/** Enregistre les schémas affichés d'une connexion (mot de passe inchangé) ; vide : tous. */
export async function setSchemaFilter(id: string, filter: SchemaFilter | null) {
  const connection = connectionById(id);
  if (!connection) return;
  const { hasPassword: _hasPassword, ...config } = connection;
  try {
    await useConnections.getState().save({ ...config, schemaFilter: filter });
  } catch (error) {
    notify.error(connection.name, error);
  }
}

/** Enregistre les étiquettes d'une connexion (mot de passe inchangé). */
export async function setConnectionTags(id: string, tags: string[]) {
  const connection = connectionById(id);
  if (!connection) return;
  const { hasPassword: _hasPassword, ...config } = connection;
  try {
    await useConnections.getState().save({ ...config, tags: normalizeTags(tags) });
  } catch (error) {
    notify.error(connection.name, error);
  }
}
