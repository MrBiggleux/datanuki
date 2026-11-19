import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { pushRecent, type PaletteMode } from '../lib/palette';

interface PaletteState {
  /** Palette ouverte (et dans quel mode), ou fermée. */
  mode: PaletteMode | null;
  /** Entrées choisies récemment (identifiants), la dernière en tête. */
  recent: string[];
  show: (mode: PaletteMode) => void;
  close: () => void;
  remember: (id: string) => void;
}

/** Palette de commandes et « Aller à… » (components/CommandPalette.tsx). */
export const usePalette = create<PaletteState>()(
  persist(
    (set) => ({
      mode: null,
      recent: [],
      show: (mode) => set({ mode }),
      close: () => set({ mode: null }),
      remember: (id) => set((s) => ({ recent: pushRecent(s.recent, id) })),
    }),
    {
      name: 'datanuki.palette',
      version: 1,
      // Seules les entrées récentes sont gardées d'un lancement à l'autre.
      partialize: (s) => ({ recent: s.recent }),
    },
  ),
);
