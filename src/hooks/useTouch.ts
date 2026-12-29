import { useLayoutEffect, useSyncExternalStore } from 'react';
import { drawersActive } from '../lib/drawers';
import { rowHeightFor, touchActive } from '../lib/touch';
import { useLayout } from '../store/layout';
import { ROW_HEIGHTS, useSettings } from '../store/settings';

const query = () => window.matchMedia('(pointer: coarse)');

function subscribe(changed: () => void) {
  const media = query();
  media.addEventListener('change', changed);
  return () => media.removeEventListener('change', changed);
}

/**
 * Présentation pour le doigt. Astuce React : `useSyncExternalStore` lit une source extérieure (ici
 * une media query) sans état ni effet à synchroniser à la main.
 */
export function useTouch(): boolean {
  const mode = useSettings((s) => s.touchMode);
  const coarse = useSyncExternalStore(subscribe, () => query().matches);
  return touchActive(mode, coarse);
}

/** Hauteur des lignes de l'arborescence et des résultats : densité choisie, agrandie au doigt. */
export function useRowHeight(): number {
  const density = useSettings((s) => s.density);
  return rowHeightFor(ROW_HEIGHTS[density], useTouch());
}

function onResize(changed: () => void) {
  window.addEventListener('resize', changed);
  return () => window.removeEventListener('resize', changed);
}

/**
 * Tablette en portrait : côtés en tiroirs (`lib/drawers.ts`). Appelé une fois, par `App`.
 * Astuce React : la valeur lue est un booléen ; redimensionner la fenêtre ne redessine rien tant
 * que le seuil n'est pas franchi.
 */
export function useDrawers() {
  const touch = useTouch();
  const on = useSyncExternalStore(onResize, () => drawersActive(touch, window.innerWidth));
  useLayoutEffect(() => {
    useLayout.getState().setDrawers(on);
  }, [on]);
}
