// Glisser-déposer du panneau des snippets : un snippet ou un dossier déposé sur un dossier
// (ou sur le fond du panneau : la racine). Aux évènements du pointeur, comme `homeDrag.ts` :
// le glisser-déposer HTML5 est capté sous Windows par celui de Tauri.

import { create } from 'zustand';
import { closeMenu } from '../components/Menu';
import { trackDrag } from '../lib/pointerDrag';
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
  trackDrag(
    e,
    {
      move: (x, y) => useSnippetDrag.setState({ dragged, x, y, over: folderAt(x, y, dragged) }),
      end: (dropped, x, y) => {
        useSnippetDrag.setState({ dragged: null, over: null });
        const folder = dropped ? folderAt(x, y, dragged) : null;
        if (folder !== null) drop(dragged, folder);
      },
    },
    closeMenu,
  );
}

/** Le dossier est-il la cible survolée (et acceptée) du glisser-déposer en cours ? */
export const useSnippetDropTarget = (folder: string) =>
  useSnippetDrag((s) => s.over === folder && s.dragged !== null);
