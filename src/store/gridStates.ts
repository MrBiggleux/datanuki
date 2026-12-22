// État d'affichage de chaque résultat (tri, filtres, sections, sélection, défilement…). La
// grille n'est montée que pour le résultat affiché : son état est gardé ici, et repris quand on
// revient d'une autre feuille, d'un autre résultat, de la console ou du graphique. En mémoire
// seulement, sans abonnement : la grille l'écrit, et ne le relit qu'à son montage.

import type { CellEditor } from '../lib/cellEditors';
import type { Aggregate } from '../lib/gridAggregates';
import type { GridFilters } from '../lib/gridFilters';
import type { GridRange } from '../lib/gridSelection';

export type GridSort = { column: number; dir: 'asc' | 'desc' } | null;

/** Cellule en cours de saisie (ligne réelle, pas l'ordre affiché). */
export interface GridEditing {
  row: number;
  col: number;
  text: string;
  /** Éditeur selon le type de la colonne (`lib/cellEditors.ts`). */
  editor: CellEditor;
}

/** Ce qui vaut encore quand la requête est exécutée de nouveau. */
export interface GridDisplay {
  sort: GridSort;
  columnFilters: GridFilters;
  fieldQuery: string;
  hideEmpty: boolean;
  searching: boolean;
  query: string;
  exact: boolean;
  column: number | null;
  filter: boolean;
  groupBy: number[];
  formulas: Record<number, Aggregate>;
  collapsedGroups: ReadonlySet<string>;
}

/** Ce qui désigne des lignes par leur place : vaut pour ces lignes-là seulement. */
export interface GridPlace {
  selection: GridRange | null;
  editing: GridEditing | null;
  scroll: { top: number; left: number };
}

interface Saved extends GridDisplay, Partial<GridPlace> {
  /** Colonnes du résultat : d'autres colonnes, et l'état ne vaut plus. */
  signature: string;
}

/** États gardés au plus : le plus anciennement changé est oublié. */
export const MAX_GRID_STATES = 200;

const states = new Map<string, Saved>();

/** État gardé d'un résultat (`feuille:exécution`), s'il a encore les mêmes colonnes. */
export function gridState(key: string | undefined, signature: string): Saved | undefined {
  const saved = key ? states.get(key) : undefined;
  return saved?.signature === signature ? saved : undefined;
}

export function saveGridState(
  key: string,
  state: GridDisplay & Omit<GridPlace, 'scroll'> & { signature: string },
) {
  const scroll = states.get(key)?.scroll;
  states.delete(key);
  states.set(key, { ...state, scroll });
  for (const oldest of states.keys()) {
    if (states.size <= MAX_GRID_STATES) break;
    states.delete(oldest);
  }
}

/** Défilement, noté au fil des mouvements. */
export function saveGridScroll(key: string, scroll: GridPlace['scroll']) {
  const saved = states.get(key);
  if (saved) states.set(key, { ...saved, scroll });
}

/**
 * Même requête exécutée de nouveau : son nouvel onglet reprend le tri, les filtres et les
 * sections ; la sélection, la saisie et le défilement portaient sur les anciennes lignes.
 */
export function carryGridState(from: string, to: string) {
  const saved = states.get(from);
  if (!saved) return;
  const { selection: _s, editing: _e, scroll: _c, ...display } = saved;
  states.set(to, display);
}
