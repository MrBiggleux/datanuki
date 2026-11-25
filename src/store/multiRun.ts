// Bases visées par « Exécuter sur plusieurs bases » (`lib/multiRun.ts`) : la dernière choisie
// (gardée d'un lancement à l'autre), et celle d'« Écrire avec l'IA » pour chaque feuille (le
// temps de la session : l'IA écrit pour ces bases, puis la fenêtre s'ouvre sur elles).

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { MultiTarget } from '../lib/multiRun';

interface MultiRunState {
  last: MultiTarget | null;
  /** Bases choisies dans « Écrire avec l'IA », par feuille ; `null` : la base de l'onglet. */
  bySheet: Record<string, MultiTarget | null>;
  setLast: (target: MultiTarget) => void;
  setForSheet: (sheetId: string, target: MultiTarget | null) => void;
}

export const useMultiRun = create<MultiRunState>()(
  persist(
    (set) => ({
      last: null,
      bySheet: {},
      setLast: (last) => set({ last }),
      setForSheet: (sheetId, target) =>
        set((s) => ({
          bySheet: { ...s.bySheet, [sheetId]: target },
          ...(target ? { last: target } : {}),
        })),
    }),
    // Seule la dernière cible est gardée ; le choix par feuille ne vit que le temps de la session.
    { name: 'datanuki.multiRun', version: 1, partialize: (s) => ({ last: s.last }) },
  ),
);
