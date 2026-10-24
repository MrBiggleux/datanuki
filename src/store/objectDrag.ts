// Glisser-déposer d'une table ou d'une vue de l'arborescence (vers un diagramme, l'éditeur
// SQL…), aux évènements du pointeur : le glisser-déposer HTML5 est capté sous Windows par
// celui de Tauri (fichiers déposés sur la fenêtre).

import { create } from 'zustand';
import type { DbObject } from '../lib/types';

export interface DraggedObject {
  tabId: string;
  object: Pick<DbObject, 'schema' | 'name' | 'kind'>;
  /** Texte inséré si l'objet est déposé dans un éditeur SQL. */
  text: string;
}

/** Cible de dépôt : élément portant `data-drop-target="<id>"`, et son action. */
type DropHandler = (dragged: DraggedObject, clientX: number, clientY: number) => boolean;

interface DragState {
  dragged: DraggedObject | null;
  x: number;
  y: number;
  /** Cible survolée (son identifiant), si elle accepte l'objet. */
  over: string | null;
}

export const useObjectDrag = create<DragState>(() => ({ dragged: null, x: 0, y: 0, over: null }));

const handlers = new Map<string, { accepts: (d: DraggedObject) => boolean; drop: DropHandler }>();

/** Déclare une cible de dépôt ; renvoie la fonction qui la retire. */
export function registerDropTarget(
  id: string,
  accepts: (d: DraggedObject) => boolean,
  drop: DropHandler,
): () => void {
  handlers.set(id, { accepts, drop });
  return () => handlers.delete(id);
}

const targetAt = (x: number, y: number, dragged: DraggedObject) => {
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-drop-target]');
  const id = el?.dataset.dropTarget;
  const handler = id ? handlers.get(id) : undefined;
  return id && handler?.accepts(dragged) ? { id, handler } : null;
};

/**
 * Commence à suivre le pointeur sur un objet ; le glisser ne démarre qu'au-delà de quelques
 * pixels, pour laisser les clics et doubles-clics à la ligne.
 */
export function startObjectDrag(e: React.PointerEvent, dragged: DraggedObject) {
  if (e.button !== 0) return;
  const startX = e.clientX;
  const startY = e.clientY;
  let active = false;
  const move = (ev: PointerEvent) => {
    if (!active && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return;
    active = true;
    ev.preventDefault();
    const target = targetAt(ev.clientX, ev.clientY, dragged);
    useObjectDrag.setState({ dragged, x: ev.clientX, y: ev.clientY, over: target?.id ?? null });
  };
  const end = (ev: PointerEvent) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    useObjectDrag.setState({ dragged: null, over: null });
    if (!active || ev.type === 'pointercancel') return;
    // Le clic qui suit aussitôt le relâchement ne doit pas agir sur la ligne de départ.
    const swallow = (c: MouseEvent) => c.stopPropagation();
    window.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', swallow, { capture: true }));
    targetAt(ev.clientX, ev.clientY, dragged)?.handler.drop(dragged, ev.clientX, ev.clientY);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}
