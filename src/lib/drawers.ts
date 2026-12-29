// Tablette tenue en portrait (ou fenêtre partagée) : les zones latérales ne se partagent plus la
// largeur avec l'éditeur, elles passent par-dessus en tiroirs, un à la fois. L'ancrage enregistré
// (`lib/docking.ts`) n'en sait rien : revenu en paysage, tout est à sa place. Sans état ; testé.

import {
  frontPanel,
  openPanels,
  showPanel,
  zoneOf,
  type Available,
  type Docking,
  type ToolPanel,
  type Zone,
} from './docking';

/** Zones qui deviennent des tiroirs. */
export const DRAWER_ZONES = ['left', 'right'] as const;
export type DrawerZone = (typeof DRAWER_ZONES)[number];

export const isDrawerZone = (zone: Zone): zone is DrawerZone => zone === 'left' || zone === 'right';

/**
 * Largeur sous laquelle l'arborescence (290 px) ne laisse plus assez de place à l'éditeur : un
 * iPad en portrait (820 à 834 px) ou en Split View ; un iPad de 13 pouces garde ses côtés.
 */
export const DRAWER_BELOW = 900;

/** Seulement au doigt : une fenêtre étroite du bureau garde ses zones, qu'on y redimensionne. */
export const drawersActive = (touch: boolean, width: number) => touch && width < DRAWER_BELOW;

/** Largeur d'un tiroir : celle de la zone, sans jamais couvrir tout l'éditeur. */
export const drawerWidth = (size: number, available: number) =>
  Math.round(Math.min(Math.max(size, 320), available * 0.88));

/** Ancrage et tiroir ouvert (`null` : aucun). */
export interface Drawers {
  docking: Docking;
  drawer: DrawerZone | null;
}

/** Affiche un panneau : dans son tiroir s'il est sur un côté, à sa place sinon. */
export function showInDrawer({ docking, drawer }: Drawers, panel: ToolPanel): Drawers {
  const zone = zoneOf(docking, panel);
  const shown = showPanel(docking, panel);
  if (!isDrawerZone(zone)) return { docking: shown, drawer };
  // Une zone repliée en paysage le reste : c'est le tiroir qui la montre ici.
  return { docking: { ...shown, collapsed: docking.collapsed }, drawer: zone };
}

/** Raccourci d'un panneau latéral : ouvre son tiroir, ou le referme s'il y est déjà affiché. */
export function toggleInDrawer(state: Drawers, panel: ToolPanel): Drawers {
  const { docking, drawer } = state;
  const front =
    !docking.hidden.includes(panel) &&
    drawer === zoneOf(docking, panel) &&
    frontPanel(docking, panel) === panel;
  return front ? { docking, drawer: null } : showInDrawer(state, panel);
}

/** Tiroir réellement à l'écran : ouvert, avec au moins un panneau pour cette feuille. */
export const openDrawer = (
  docking: Docking,
  drawer: DrawerZone | null,
  available?: Available,
): DrawerZone | null =>
  drawer && openPanels(docking, drawer, available).length > 0 ? drawer : null;
