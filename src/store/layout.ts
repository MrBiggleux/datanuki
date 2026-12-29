import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  DEFAULT_DOCKING,
  hideGroup,
  hidePanel,
  movePanel,
  normalizeDocking,
  resizeGroups,
  setCollapsed,
  showPanel,
  togglePanel,
  type DockTarget,
  type Docking,
  type ToolPanel,
  zoneOf,
  type Zone,
} from '../lib/docking';
import { isDrawerZone, showInDrawer, toggleInDrawer, type DrawerZone } from '../lib/drawers';

/** Zones d'ancrage redimensionnables et leurs tailles, en px (bornes : `PANELS`). */
export const PANELS = {
  // Zone de gauche (base de données, feuilles, diagrammes à l'origine).
  left: { initial: 290, min: 190, max: 720 },
  // Zone de droite (vide à l'origine).
  right: { initial: 340, min: 200, max: 720 },
  // Zone du bas, sous l'éditeur (résultats à l'origine ; la place restante va à l'éditeur).
  bottom: { initial: 330, min: 120, max: 10_000 },
  // Zone tout en bas, sur toute la largeur (vide à l'origine ; l'espace de travail garde de
  // la place au-dessus).
  footer: { initial: 240, min: 100, max: 10_000 },
} as const satisfies Record<Zone, unknown>;

export type Panel = Zone;

interface LayoutState {
  sizes: Record<Zone, number>;
  /** Groupes d'onglets des zones, panneaux fermés, zones repliées. */
  docking: Docking;
  /** Tablette en portrait : côtés en tiroirs (`useDrawers`), et celui qui est ouvert. */
  drawers: boolean;
  drawer: DrawerZone | null;
  setDrawers: (on: boolean) => void;
  openDrawer: (zone: DrawerZone | null) => void;
  /** Raccourci d'un panneau : l'affiche, ou replie sa zone s'il est déjà à l'écran. */
  toggle: (panel: ToolPanel) => void;
  /** Affiche un panneau (rouvert, zone dépliée, onglet au premier plan). */
  show: (panel: ToolPanel) => void;
  hide: (panel: ToolPanel) => void;
  /** Ferme les panneaux d'un groupe d'onglets. */
  hideGroup: (group: string) => void;
  /** Ancre un panneau : dans une zone, dans un groupe, ou dans un nouveau groupe à côté. */
  move: (panel: ToolPanel, target: DockTarget) => void;
  /** Parts des groupes d'une zone (poignée entre deux groupes). */
  resizeGroups: (weights: Record<string, number>) => void;
  collapse: (zone: Zone) => void;
  /** Déplie la zone d'un panneau sans changer son onglet affiché. */
  expand: (panel: ToolPanel) => void;
  /** Disposition d'origine : panneaux à leur place, tous affichés, tailles initiales. */
  resetLayout: () => void;
  resize: (zone: Zone, size: number) => void;
  reset: (zone: Zone) => void;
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
      docking: DEFAULT_DOCKING,
      drawers: false,
      drawer: null,
      setDrawers: (drawers) => set({ drawers, drawer: null }),
      openDrawer: (drawer) => set({ drawer }),
      toggle: (panel) =>
        set((s) =>
          s.drawers && isDrawerZone(zoneOf(s.docking, panel))
            ? toggleInDrawer(s, panel)
            : { docking: togglePanel(s.docking, panel) },
        ),
      show: (panel) =>
        set((s) => (s.drawers ? showInDrawer(s, panel) : { docking: showPanel(s.docking, panel) })),
      hide: (panel) => set((s) => ({ docking: hidePanel(s.docking, panel) })),
      hideGroup: (group) => set((s) => ({ docking: hideGroup(s.docking, group) })),
      move: (panel, target) => set((s) => ({ docking: movePanel(s.docking, panel, target) })),
      resizeGroups: (weights) => set((s) => ({ docking: resizeGroups(s.docking, weights) })),
      collapse: (zone) =>
        set((s) =>
          s.drawers && isDrawerZone(zone)
            ? { drawer: null }
            : { docking: setCollapsed(s.docking, zone, true) },
        ),
      expand: (panel) =>
        set((s) => {
          const zone = zoneOf(s.docking, panel);
          return s.drawers && isDrawerZone(zone)
            ? { drawer: zone }
            : { docking: setCollapsed(s.docking, zone, false) };
        }),
      resetLayout: () => set({ sizes: initial, docking: DEFAULT_DOCKING }),
      resize: (panel, size) =>
        set((s) => ({ sizes: { ...s.sizes, [panel]: clampSize(panel, size) } })),
      reset: (panel) => set((s) => ({ sizes: { ...s.sizes, [panel]: PANELS[panel].initial } })),
    }),
    {
      name: 'datanuki.layout',
      version: 2,
      // Version 1 : arborescence (`tree`) et résultats (`results`), sans ancrage.
      migrate: (saved, version) => {
        const old = (saved ?? {}) as { sizes?: Record<string, number> } & Record<string, unknown>;
        if (version >= 2) return old as never;
        return {
          ...old,
          sizes: {
            left: old.sizes?.tree ?? PANELS.left.initial,
            right: PANELS.right.initial,
            bottom: old.sizes?.results ?? PANELS.bottom.initial,
            footer: PANELS.footer.initial,
          },
          docking: DEFAULT_DOCKING,
        } as never;
      },
      // Zones et panneaux ajoutés depuis l'enregistrement : à leur place d'origine.
      merge: (saved, current) => {
        const stored = saved as Partial<LayoutState> | undefined;
        return {
          ...current,
          sizes: { ...current.sizes, ...(stored?.sizes ?? {}) },
          docking: normalizeDocking(stored?.docking),
        };
      },
      partialize: (s) => ({ sizes: s.sizes, docking: s.docking }),
    },
  ),
);
