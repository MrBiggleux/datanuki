import { create } from 'zustand';

/**
 * Demandes d'ouverture de la recherche d'une grille de résultats (bouton de l'en-tête des
 * résultats, hors de la grille) : un compteur par grille, que la grille suit.
 */
export const useGridSearch = create<{ requests: Record<string, number> }>(() => ({
  requests: {},
}));

export function requestGridSearch(key: string) {
  useGridSearch.setState((s) => ({
    requests: { ...s.requests, [key]: (s.requests[key] ?? 0) + 1 },
  }));
}
