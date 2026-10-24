import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/** Panneaux redimensionnables et leurs tailles, en px (bornes : `PANELS`). */
export const PANELS = {
  // Arborescence de la base, à gauche de l'espace de travail.
  tree: { initial: 290, min: 190, max: 640 },
  // Panneau des résultats, sous l'éditeur (la place restante va à l'éditeur).
  results: { initial: 330, min: 120, max: 10_000 },
} as const;

export type Panel = keyof typeof PANELS;

interface LayoutState {
  sizes: Record<Panel, number>;
  resize: (panel: Panel, size: number) => void;
  reset: (panel: Panel) => void;
}

export const clampSize = (panel: Panel, size: number) =>
  Math.round(Math.min(PANELS[panel].max, Math.max(PANELS[panel].min, size)));

const initial = Object.fromEntries(
  Object.entries(PANELS).map(([k, v]) => [k, v.initial]),
) as Record<Panel, number>;

export const useLayout = create<LayoutState>()(
  persist(
    (set) => ({
      sizes: initial,
      resize: (panel, size) =>
        set((s) => ({ sizes: { ...s.sizes, [panel]: clampSize(panel, size) } })),
      reset: (panel) => set((s) => ({ sizes: { ...s.sizes, [panel]: PANELS[panel].initial } })),
    }),
    {
      name: 'datanuki.layout',
      version: 1,
      // Panneaux ajoutés depuis l'enregistrement : taille initiale.
      merge: (saved, current) => ({
        ...current,
        sizes: { ...current.sizes, ...((saved as Partial<LayoutState>)?.sizes ?? {}) },
      }),
    },
  ),
);
