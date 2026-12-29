import { useSyncExternalStore } from 'react';
import { rowHeightFor, touchActive } from '../lib/touch';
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
