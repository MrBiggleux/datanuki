import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { backend } from '../lib/backend';
import type { ConnectionConfig, SavedConnection } from '../lib/types';

interface ConnectionsState {
  list: SavedConnection[];
  loaded: boolean;
  /** Dernière ouverture de chaque connexion (horodatage), pour l'accueil. */
  lastUsed: Record<string, number>;
  load: () => Promise<void>;
  save: (config: ConnectionConfig, password?: string) => Promise<SavedConnection>;
  remove: (id: string) => Promise<void>;
  touch: (id: string) => void;
}

export const useConnections = create<ConnectionsState>()(
  persist(
    (set, get) => ({
      list: [],
      loaded: false,
      lastUsed: {},
      async load() {
        const list = await backend.listConnections();
        set({ list, loaded: true });
      },
      async save(config, password) {
        const saved = await backend.saveConnection(config, password);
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
        delete lastUsed[id];
        set((s) => ({ list: s.list.filter((c) => c.id !== id), lastUsed }));
      },
      touch: (id) => set((s) => ({ lastUsed: { ...s.lastUsed, [id]: Date.now() } })),
    }),
    // Seul l'historique d'utilisation est gardé ici : la liste vient du moteur.
    { name: 'datanuki.connections', version: 1, partialize: ({ lastUsed }) => ({ lastUsed }) },
  ),
);

export const connectionById = (id: string) =>
  useConnections.getState().list.find((c) => c.id === id);
