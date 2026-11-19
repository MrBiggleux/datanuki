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
  setFolders: (folders: string[]) => void;
  load: () => Promise<void>;
  /** `sshSecret` : secret du tunnel SSH (absent inchangé, vide supprimé). */
  save: (
    config: ConnectionConfig,
    password?: string,
    sshSecret?: string,
  ) => Promise<SavedConnection>;
  remove: (id: string) => Promise<void>;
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
      async remove(id) {
        await backend.deleteConnection(id);
        const lastUsed = { ...get().lastUsed };
        const opens = { ...get().opens };
        delete lastUsed[id];
        delete opens[id];
        set((s) => ({ list: s.list.filter((c) => c.id !== id), lastUsed, opens }));
      },
      touch: (id) =>
        set((s) => ({
          lastUsed: { ...s.lastUsed, [id]: Date.now() },
          opens: { ...s.opens, [id]: (s.opens[id] ?? 0) + 1 },
        })),
    }),
    // Utilisation et dossiers vides gardés ici : la liste vient du moteur.
    {
      name: 'datanuki.connections',
      version: 1,
      partialize: ({ lastUsed, opens, folders }) => ({ lastUsed, opens, folders }),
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
