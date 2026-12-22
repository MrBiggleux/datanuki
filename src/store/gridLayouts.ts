import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { isEmptyLayout, type GridLayout } from '../lib/gridLayout';

/** Dispositions retenues au plus : la plus anciennement changée est oubliée. */
const MAX_LAYOUTS = 300;

interface GridLayoutsState {
  /** Par clé de requête ou de table (`lib/gridLayout.ts`), la dernière changée à la fin. */
  byKey: Record<string, GridLayout>;
  /** Change la disposition d'une clé ; vide, elle est oubliée. */
  put: (key: string, layout: GridLayout) => void;
}

/** Largeurs et ordre des colonnes des résultats, gardés sur le poste. */
export const useGridLayouts = create<GridLayoutsState>()(
  persist(
    (set) => ({
      byKey: {},
      put: (key, layout) =>
        set((s) => {
          const { [key]: _old, ...rest } = s.byKey;
          const entries = Object.entries(rest);
          if (!isEmptyLayout(layout)) entries.push([key, layout]);
          return { byKey: Object.fromEntries(entries.slice(-MAX_LAYOUTS)) };
        }),
    }),
    { name: 'datanuki.gridLayouts', version: 1 },
  ),
);
