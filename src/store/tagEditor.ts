import { create } from 'zustand';

/** Étiquettes d'une connexion en cours de modification depuis l'accueil, sous `anchor`. */
export const useTagEditor = create<{
  connectionId: string | null;
  anchor: { left: number; top: number; bottom: number } | null;
}>(() => ({ connectionId: null, anchor: null }));

/** Ouvre l'éditeur d'étiquettes d'une connexion sous un élément (cellule, tuile). */
export function openTagEditor(connectionId: string, element: HTMLElement) {
  const r = element.getBoundingClientRect();
  useTagEditor.setState({ connectionId, anchor: { left: r.left, top: r.top, bottom: r.bottom } });
}

export const closeTagEditor = () => useTagEditor.setState({ connectionId: null, anchor: null });
