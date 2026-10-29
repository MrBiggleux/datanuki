// Glisser-déposer du panneau des snippets : un snippet ou un dossier déposé sur un dossier
// (ou sur le fond du panneau : la racine). Aux évènements du pointeur, comme `homeDrag.ts` :
// le glisser-déposer HTML5 est capté sous Windows par celui de Tauri.

import { create } from 'zustand';
import { acceptsDrop, type SnippetDragged } from '../lib/snippets';

interface SnippetDragState {
  dragged: SnippetDragged | null;
  x: number;
  y: number;
  /** Dossier survolé qui accepte l'élément (chemin, `''` : la racine). */
  over: string | null;
}

export const useSnippetDrag = create<SnippetDragState>(() => ({
  dragged: null,
  x: 0,
  y: 0,
  over: null,
}));

/** Dossier sous le pointeur : élément portant `data-snippet-drop="<chemin>"`. */
const folderAt = (x: number, y: number, dragged: SnippetDragged) => {
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-snippet-drop]');
  const folder = el?.dataset.snippetDrop;
  return folder !== undefined && acceptsDrop(dragged, folder) ? folder : null;
};

/**
 * Suit le pointeur sur un snippet ou un dossier ; le glisser ne démarre qu'au-delà de
 * quelques pixels, pour laisser le clic insérer le snippet (ou replier le dossier).
 */
export function startSnippetDrag(
  e: React.PointerEvent,
  dragged: SnippetDragged,
  drop: (dragged: SnippetDragged, folder: string) => void,
) {
  if (e.button !== 0) return;
  const startX = e.clientX;
  const startY = e.clientY;
  let active = false;
  const move = (ev: PointerEvent) => {
    if (!active && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return;
    active = true;
    ev.preventDefault();
    useSnippetDrag.setState({
      dragged,
      x: ev.clientX,
      y: ev.clientY,
      over: folderAt(ev.clientX, ev.clientY, dragged),
    });
  };
  const end = (ev: PointerEvent) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    useSnippetDrag.setState({ dragged: null, over: null });
    if (!active || ev.type === 'pointercancel') return;
    // Le clic qui suit le relâchement n'insère pas le snippet glissé.
    const swallow = (c: MouseEvent) => c.stopPropagation();
    window.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', swallow, { capture: true }));
    const folder = folderAt(ev.clientX, ev.clientY, dragged);
    if (folder !== null) drop(dragged, folder);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}

/** Le dossier est-il la cible survolée (et acceptée) du glisser-déposer en cours ? */
export const useSnippetDropTarget = (folder: string) =>
  useSnippetDrag((s) => s.over === folder && s.dragged !== null);
