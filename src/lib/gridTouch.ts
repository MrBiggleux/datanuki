// Sélection au doigt dans la grille : poignées aux deux coins de la plage, comme dans un tableur
// de tablette. De la position du doigt à la cellule, et défilement près des bords. Sans état ; testé.

import type { GridItem } from './gridGroups';
import type { GridCell } from './gridSelection';

export interface GridGeometry {
  /** Largeurs des colonnes, dans l'ordre affiché. */
  widths: readonly number[];
  /** Colonne des numéros de ligne. */
  numberWidth: number;
  rowHeight: number;
  /** Lignes affichées. */
  rows: number;
  /** Liste affichée avec ses en-têtes de groupe, si la grille est groupée. */
  items?: readonly GridItem[];
}

const between = (value: number, max: number) => Math.max(0, Math.min(max, value));

/** Cellule sous un point du corps de la grille ; hors du corps, la plus proche. */
export function cellAt(x: number, y: number, grid: GridGeometry): GridCell | null {
  const { widths, numberWidth, rowHeight, rows, items } = grid;
  if (!rows || !widths.length) return null;
  let col = 0;
  for (let right = numberWidth + widths[0]; x >= right && col < widths.length - 1;)
    right += widths[++col];
  const index = between(Math.floor(y / rowHeight), (items?.length ?? rows) - 1);
  if (!items) return { row: index, col };
  // Sur un en-tête de groupe : la ligne qui le suit, sinon la dernière avant lui (groupe replié).
  const row =
    items.slice(index).find((item) => item.kind === 'row') ??
    items.slice(0, index).findLast((item) => item.kind === 'row');
  return row?.kind === 'row' ? { row: row.visual, col } : null;
}

/** Bord gauche d'une colonne (`position` au-delà de la dernière : bord droit de la grille). */
export const columnLeft = (position: number, { widths, numberWidth }: GridGeometry) =>
  widths.slice(0, position).reduce((sum, w) => sum + w, numberWidth);

/** Zone près d'un bord où la grille défile, et son pas par image. */
const EDGE = 44;
const MAX_STEP = 18;

/** Défilement (px par image) quand le doigt est près d'un bord de `[start, end]`, plus vite au bord. */
export function edgeScroll(at: number, start: number, end: number): number {
  const before = start + EDGE - at;
  const after = at - (end - EDGE);
  if (before > 0) return -Math.ceil(MAX_STEP * Math.min(1, before / EDGE));
  if (after > 0) return Math.ceil(MAX_STEP * Math.min(1, after / EDGE));
  return 0;
}
