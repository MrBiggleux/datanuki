import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Sort } from '../lib/connectionList';

/** Présentation des connexions de l'accueil : tuiles ou liste détaillée. */
export type HomeView = 'grid' | 'list';

/** Colonnes de la vue liste (le nom est toujours affiché). */
export type HomeColumn =
  'name' | 'provider' | 'target' | 'tags' | 'lastUsed' | 'opens' | 'queries' | 'average';

interface HomeState {
  view: HomeView;
  /** Tri de la vue liste (dans chaque dossier). */
  sort: Sort;
  /** Dossiers repliés (chemins). */
  collapsed: string[];
  /** Étiquettes choisies pour filtrer (toutes exigées) ; non gardées d'un lancement à l'autre. */
  tags: string[];
  /** Colonnes masquées de la vue liste. */
  hidden: HomeColumn[];
  /** Largeurs choisies des colonnes (px) ; absentes : celles par défaut. */
  widths: Partial<Record<HomeColumn, number>>;
  /** Contenu sur toute la largeur de la fenêtre plutôt que dans une colonne centrée. */
  wide: boolean;
  setView: (view: HomeView) => void;
  toggleColumn: (column: HomeColumn) => void;
  setWidth: (column: HomeColumn, width: number | null) => void;
  resetColumns: () => void;
  setWide: (wide: boolean) => void;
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
      hidden: [],
      widths: {},
      wide: false,
      setView: (view) => set({ view }),
      toggleColumn: (column) =>
        set((s) => ({
          hidden: s.hidden.includes(column)
            ? s.hidden.filter((c) => c !== column)
            : [...s.hidden, column],
        })),
      setWidth: (column, width) =>
        set((s) => {
          const widths = { ...s.widths };
          if (width === null) delete widths[column];
          else widths[column] = width;
          return { widths };
        }),
      resetColumns: () => set({ hidden: [], widths: {} }),
      setWide: (wide) => set({ wide }),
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
      partialize: ({ view, sort, collapsed, hidden, widths, wide }) => ({
        view,
        sort,
        collapsed,
        hidden,
        widths,
        wide,
      }),
    },
  ),
);
