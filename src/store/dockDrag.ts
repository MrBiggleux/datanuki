// Glisser-déposer de l'onglet d'un panneau ancrable (repris de Makeneko), aux évènements du
// pointeur comme celui des objets de l'arborescence (`objectDrag.ts`) : le glisser-déposer
// HTML5 est capté par Tauri (fichiers déposés sur la fenêtre).
//
// Les zones de dépôt (« surfaces » : barres d'onglets, guides) portent
// `data-dock-surface="id"` et s'enregistrent avec `useDockSurface` ; pendant le glisser, la
// surface sous le pointeur calcule la cible (`over`), affichée en surbrillance, puis reçoit
// le dépôt (`drop`).

import { useEffect, useRef } from 'react';
import { create } from 'zustand';
import type { ToolPanel } from '../lib/docking';

export interface DockSurface<T = unknown> {
  /** Cible sous le pointeur (coordonnées de la fenêtre) ; `null` : rien à déposer ici. */
  over: (x: number, y: number, panel: ToolPanel) => T | null;
  drop: (panel: ToolPanel, target: T) => void;
}

interface DockDragState {
  /** Panneau glissé. */
  panel: ToolPanel | null;
  x: number;
  y: number;
  /** Surface survolée et cible calculée par elle. */
  surface: string | null;
  target: unknown;
}

export const useDockDrag = create<DockDragState>(() => ({
  panel: null,
  x: 0,
  y: 0,
  surface: null,
  target: null,
}));

const surfaces = new Map<string, { current: DockSurface<never> }>();

/**
 * Enregistre une zone de dépôt. Astuce React : la référence reçoit les fonctions à chaque
 * rendu, l'enregistrement ne se fait qu'une fois (pas de réinscription à chaque rendu).
 */
export function useDockSurface<T>(id: string, surface: DockSurface<T>) {
  const ref = useRef(surface);
  useEffect(() => {
    ref.current = surface;
  });
  useEffect(() => {
    const entry = ref as unknown as { current: DockSurface<never> };
    surfaces.set(id, entry);
    return () => {
      if (surfaces.get(id) === entry) surfaces.delete(id);
    };
  }, [id]);
}

/** Cible de la surface d'id `id` pendant un glisser (surbrillance), sinon `null`. */
export function useDockTarget<T>(id: string): T | null {
  return useDockDrag((s) => (s.surface === id ? (s.target as T | null) : null));
}

const THRESHOLD = 5;

/**
 * À appeler dans `onPointerDown` de l'onglet d'un panneau : le glisser ne commence qu'après
 * quelques pixels, un simple clic reste un clic. Échap l'annule.
 */
export function beginPanelDrag(e: React.PointerEvent, panel: ToolPanel) {
  if (e.button !== 0) return;
  const startX = e.clientX;
  const startY = e.clientY;
  let started = false;

  const hitTest = (x: number, y: number) => {
    const element = document.elementFromPoint(x, y);
    const id = element?.closest<HTMLElement>('[data-dock-surface]')?.dataset.dockSurface ?? null;
    const surface = id ? surfaces.get(id)?.current : undefined;
    const target = surface ? surface.over(x, y, panel) : null;
    useDockDrag.setState({ x, y, surface: surface ? id : null, target });
  };

  const finish = (dropIt: boolean) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', cancel);
    window.removeEventListener('keydown', key, true);
    if (!started) return;
    document.body.classList.remove('dock-dragging');
    const { surface, target } = useDockDrag.getState();
    useDockDrag.setState({ panel: null, surface: null, target: null });
    // Le relâchement produit un clic sur l'onglet d'origine : on l'ignore.
    const swallow = (event: MouseEvent) => {
      event.stopPropagation();
      event.preventDefault();
    };
    window.addEventListener('click', swallow, { capture: true, once: true });
    window.setTimeout(() => window.removeEventListener('click', swallow, true), 0);
    if (dropIt && surface && target !== null)
      surfaces.get(surface)?.current.drop(panel, target as never);
  };

  const move = (event: PointerEvent) => {
    if (!started) {
      if (Math.hypot(event.clientX - startX, event.clientY - startY) < THRESHOLD) return;
      started = true;
      window.getSelection()?.removeAllRanges();
      document.body.classList.add('dock-dragging');
      useDockDrag.setState({ panel });
    }
    hitTest(event.clientX, event.clientY);
  };
  const up = () => finish(true);
  const cancel = () => finish(false);
  const key = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && started) {
      event.preventDefault();
      event.stopPropagation();
      finish(false);
    }
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', cancel);
  window.addEventListener('keydown', key, true);
}
