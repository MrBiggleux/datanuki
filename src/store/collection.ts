import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { backend } from '../lib/backend';
import { collectionNews, collectionRows } from '../lib/receivedConnections';
import type { CollectionView } from '../lib/types';
import { useConnections } from './connections';
import { useSettings } from './settings';

interface CollectionState {
  /** Contenu lu du dossier des réglages (`teamConnections`) ; `null` : pas encore, ou aucun. */
  view: CollectionView | null;
  /** Dossier introuvable, collection d'une version plus récente… ; `null` : lue. */
  error: unknown;
  loading: boolean;
  /** Connexions déjà montrées dans la fenêtre : elles ne sont plus des nouveautés. */
  seen: string[];
  load: () => Promise<void>;
  markSeen: () => void;
}

/** Numéro de la dernière lecture : le résultat d'une plus ancienne (autre dossier) est ignoré. */
let ticket = 0;

/**
 * Collection d'équipe : connexions chiffrées dans un dossier partagé, lues par le moteur
 * (`collection.rs`) au démarrage, au retour sur la fenêtre et à la demande.
 */
export const useCollection = create<CollectionState>()(
  persist(
    (set, get) => ({
      view: null,
      error: null,
      loading: false,
      seen: [],
      async load() {
        const mine = ++ticket;
        const dir = useSettings.getState().teamConnections.trim();
        if (!dir) {
          set({ view: null, error: null, loading: false });
          return;
        }
        set({ loading: true });
        try {
          const view = await backend.readCollection(dir);
          if (mine === ticket) set({ view, error: null, loading: false });
        } catch (error) {
          if (mine === ticket) set({ view: null, error, loading: false });
        }
      },
      markSeen: () => {
        const ids = get().view?.entries.map((e) => e.id) ?? [];
        if (ids.some((id) => !get().seen.includes(id))) set({ seen: ids });
      },
    }),
    { name: 'datanuki.collection', version: 1, partialize: ({ seen }) => ({ seen }) },
  ),
);

/** Nouveautés de la collection à signaler à l'accueil. */
export function useCollectionNews(): number {
  const entries = useCollection((s) => s.view?.entries);
  const seen = useCollection((s) => s.seen);
  const list = useConnections((s) => s.list);
  return entries?.length ? collectionNews(collectionRows(entries, list), seen) : 0;
}
