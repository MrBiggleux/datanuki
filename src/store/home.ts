import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Sort } from '../lib/connectionList';

/** Présentation des connexions de l'accueil : tuiles ou liste détaillée. */
export type HomeView = 'grid' | 'list';

interface HomeState {
  view: HomeView;
  /** Tri de la vue liste (dans chaque dossier). */
  sort: Sort;
  /** Dossiers repliés (chemins). */
  collapsed: string[];
  /** Étiquettes choisies pour filtrer (toutes exigées) ; non gardées d'un lancement à l'autre. */
  tags: string[];
  setView: (view: HomeView) => void;
  sortBy: (key: Sort['key']) => void;
  toggleFolder: (path: string, open?: boolean) => void;
  setCollapsed: (collapsed: string[]) => void;
  toggleTag: (tag: string) => void;
  clearTags: () => void;
}

export const useHome = create<HomeState>()(
  persist(
    (set) => ({
      view: 'grid',
      sort: { key: 'name', desc: false },
      collapsed: [],
      tags: [],
      setView: (view) => set({ view }),
      // Même colonne : ordre inversé ; autre colonne : les nombres d'abord du plus grand.
      sortBy: (key) =>
        set((s) => ({
          sort:
            s.sort.key === key
              ? { key, desc: !s.sort.desc }
              : { key, desc: key !== 'name' && key !== 'provider' },
        })),
      toggleFolder: (path, open) =>
        set((s) => {
          const closed = s.collapsed.includes(path);
          const close = open === undefined ? !closed : !open;
          return {
            collapsed: close
              ? [...new Set([...s.collapsed, path])]
              : s.collapsed.filter((p) => p !== path),
          };
        }),
      setCollapsed: (collapsed) => set({ collapsed }),
      toggleTag: (tag) =>
        set((s) => {
          const has = s.tags.some((t) => t.toLowerCase() === tag.toLowerCase());
          return {
            tags: has
              ? s.tags.filter((t) => t.toLowerCase() !== tag.toLowerCase())
              : [...s.tags, tag],
          };
        }),
      clearTags: () => set({ tags: [] }),
    }),
    {
      name: 'datanuki.home',
      version: 1,
      partialize: ({ view, sort, collapsed }) => ({ view, sort, collapsed }),
    },
  ),
);
