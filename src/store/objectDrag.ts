// Glisser-déposer d'une table ou d'une vue de l'arborescence (vers un diagramme, l'éditeur
// SQL…), aux évènements du pointeur : le glisser-déposer HTML5 est capté sous Windows par
// celui de Tauri (fichiers déposés sur la fenêtre).

import { create } from 'zustand';
import { closeMenu } from '../components/Menu';
import { trackDrag } from '../lib/pointerDrag';
import type { DbObject } from '../lib/types';
import { useLayout } from './layout';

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
 * Commence à suivre le pointeur sur un objet (`lib/pointerDrag.ts` : clics, doubles-clics et
 * défilement au doigt restent à la ligne).
 */
export function startObjectDrag(e: React.PointerEvent, dragged: DraggedObject) {
  trackDrag(
    e,
    {
      // Arborescence en tiroir (tablette en portrait) : il s'écarte, l'éditeur est dessous.
      start: () => document.body.classList.add('object-dragging'),
      move: (x, y) => {
        const target = targetAt(x, y, dragged);
        useObjectDrag.setState({ dragged, x, y, over: target?.id ?? null });
      },
      end: (dropped, x, y) => {
        const target = dropped ? targetAt(x, y, dragged) : null;
        document.body.classList.remove('object-dragging');
        useObjectDrag.setState({ dragged: null, over: null });
        if (!target) return;
        useLayout.getState().openDrawer(null);
        target.handler.drop(dragged, x, y);
      },
    },
    closeMenu,
  );
}
