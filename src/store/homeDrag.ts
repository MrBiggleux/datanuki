// Glisser-déposer de l'accueil : une connexion, la sélection ou un dossier déposé sur un
// dossier (ou hors dossier). Aux
// évènements du pointeur, comme `objectDrag.ts` : le glisser-déposer HTML5 est capté sous
// Windows par celui de Tauri (fichiers déposés sur la fenêtre).

import { create } from 'zustand';
import { closeMenu } from '../components/Menu';
import { trackDrag } from '../lib/pointerDrag';
import { isInside } from '../lib/connectionList';
import type { Provider } from '../lib/types';

/** Élément glissé : connexion (identifiant), connexions sélectionnées ou dossier (chemin). */
export type HomeDragged =
  | { kind: 'connection'; id: string; label: string; folder: string; provider: Provider }
  | { kind: 'selection'; ids: string[]; label: string; folders: string[] }
  | { kind: 'folder'; path: string; label: string };

interface HomeDragState {
  dragged: HomeDragged | null;
  x: number;
  y: number;
  /** Dossier survolé qui accepte l'élément (chemin, `''` : hors dossier). */
  over: string | null;
}

export const useHomeDrag = create<HomeDragState>(() => ({
  dragged: null,
  x: 0,
  y: 0,
  over: null,
}));

/** Un dossier accepte-t-il l'élément ? Pas un dossier dans lui-même, ni sa place actuelle. */
export function accepts(dragged: HomeDragged, folder: string) {
  if (dragged.kind === 'connection') return dragged.folder !== folder;
  // Sélection : acceptée si au moins une connexion change de dossier.
  if (dragged.kind === 'selection') return dragged.folders.some((f) => f !== folder);
  const parent = dragged.path.split('/').slice(0, -1).join('/');
  return folder !== parent && !isInside(folder, dragged.path);
}

/** Dossier sous le pointeur : élément portant `data-folder-drop="<chemin>"`. */
const folderAt = (x: number, y: number, dragged: HomeDragged) => {
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-folder-drop]');
  const folder = el?.dataset.folderDrop;
  return folder !== undefined && accepts(dragged, folder) ? folder : null;
};

/**
 * Suit le pointeur sur une connexion ou un dossier ; le glisser ne démarre qu'au-delà de
 * quelques pixels, pour laisser le clic ouvrir la connexion. `drop` reçoit le dossier visé.
 */
export function startHomeDrag(
  e: React.PointerEvent,
  dragged: HomeDragged,
  drop: (dragged: HomeDragged, folder: string) => void,
) {
  trackDrag(
    e,
    {
      move: (x, y) => useHomeDrag.setState({ dragged, x, y, over: folderAt(x, y, dragged) }),
      end: (dropped, x, y) => {
        useHomeDrag.setState({ dragged: null, over: null });
        const folder = dropped ? folderAt(x, y, dragged) : null;
        if (folder !== null) drop(dragged, folder);
      },
    },
    closeMenu,
  );
}

/** Le dossier est-il la cible survolée (et acceptée) du glisser-déposer en cours ? */
export function useDropTarget(folder: string) {
  return useHomeDrag((s) => s.over === folder && s.dragged !== null && accepts(s.dragged, folder));
}
