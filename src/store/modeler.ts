import { create } from 'zustand';
import type { SnapshotTable } from '../lib/types';

/** Modélisation d'une feuille, ce qui ne se garde pas : structure lue, demande en cours. */
export interface ModelerRun {
  /** Tables et vues du schéma, telles que lues dans la base. */
  tables?: SnapshotTable[];
  reading?: boolean;
  readError?: string;
  /** Demande envoyée à l'IA, en attente de sa réponse. */
  asking?: string;
  /** Changements déjà reçus (compteur pendant la réponse). */
  received?: number;
  /** Demande au modèle en cours (pour l'arrêter). */
  aiOp?: string;
  askError?: string;
  applying?: boolean;
}

interface ModelerState {
  runs: Record<string, ModelerRun>;
  patch: (key: string, patch: Partial<ModelerRun>) => void;
  clear: (key: string) => void;
}

/** Modélisations en cours, par `onglet:feuille` ; les changements sont gardés par la feuille. */
export const useModeler = create<ModelerState>()((set) => ({
  runs: {},
  patch: (key, patch) => set((s) => ({ runs: { ...s.runs, [key]: { ...s.runs[key], ...patch } } })),
  clear: (key) =>
    set((s) => {
      const { [key]: _, ...runs } = s.runs;
      return { runs };
    }),
}));
