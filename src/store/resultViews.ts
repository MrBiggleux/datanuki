import { create } from 'zustand';

/** Affichage d'un résultat : grille, fiche (une ligne à la fois), graphique ou carte. */
export type ResultView = 'grid' | 'record' | 'chart' | 'map';

interface ResultViewsState {
  /** Par résultat (`feuille:exécution`) ; absent : la grille. */
  byRun: Record<string, ResultView>;
  set: (key: string, view: ResultView) => void;
}

export const useResultViews = create<ResultViewsState>()((set) => ({
  byRun: {},
  set: (key, view) => set((s) => ({ byRun: { ...s.byRun, [key]: view } })),
}));
