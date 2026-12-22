import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/** Affichage d'un plan d'exécution : tableau (une opération par ligne) ou graphe. */
export type PlanDisplay = 'table' | 'graph';

interface PlanDisplayState {
  view: PlanDisplay;
  /** Mesures de l'exécution dépliées sous le résumé. */
  statistics: boolean;
  setView: (view: PlanDisplay) => void;
  toggleStatistics: () => void;
}

/** Affichage choisi pour tous les plans, gardé sur le poste. */
export const usePlanDisplay = create<PlanDisplayState>()(
  persist(
    (set) => ({
      view: 'table',
      statistics: true,
      setView: (view) => set({ view }),
      toggleStatistics: () => set((s) => ({ statistics: !s.statistics })),
    }),
    { name: 'datanuki.planDisplay', version: 1 },
  ),
);
