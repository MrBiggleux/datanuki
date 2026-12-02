import { create } from 'zustand';
import { rangeSelect, toggleId } from '../lib/homeSelection';

/**
 * Sélection de connexions de l'accueil (actions groupées), non gardée entre deux lancements.
 * `order` : ordre affiché, tenu par l'accueil pour les plages au Maj+clic.
 */
interface HomeSelectionState {
  active: boolean;
  ids: string[];
  /** Dernière connexion cliquée : début d'une plage. */
  anchor: string | null;
  order: string[];
  start: () => void;
  stop: () => void;
  /** Clic sur une connexion : bascule, ou plage depuis l'ancre (`range`). */
  click: (id: string, range?: boolean) => void;
  set: (ids: string[]) => void;
  setOrder: (order: string[]) => void;
}

export const useHomeSelection = create<HomeSelectionState>()((set) => ({
  active: false,
  ids: [],
  anchor: null,
  order: [],
  start: () => set({ active: true }),
  stop: () => set({ active: false, ids: [], anchor: null }),
  click: (id, range = false) =>
    set((s) => ({
      active: true,
      ids: range ? rangeSelect(s.ids, s.order, s.anchor, id) : toggleId(s.ids, id),
      anchor: id,
    })),
  set: (ids) => set({ ids: [...new Set(ids)] }),
  setOrder: (order) => set({ order }),
}));

/** Sélectionnée ? (abonnement à une seule connexion : les autres tuiles ne bougent pas). */
export const useIsSelected = (id: string) => useHomeSelection((s) => s.ids.includes(id));

/**
 * Clic sur une tuile ou une ligne : pendant la sélection, ou avec Ctrl / ⌘ (qui la
 * commence) ou Maj (plage), la connexion est cochée au lieu d'être ouverte. Renvoie `true`
 * quand le clic a été pris par la sélection.
 */
export function selectionClick(
  e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean },
  id: string,
): boolean {
  const selection = useHomeSelection.getState();
  if (!selection.active && !e.ctrlKey && !e.metaKey && !e.shiftKey) return false;
  selection.click(id, e.shiftKey);
  return true;
}
