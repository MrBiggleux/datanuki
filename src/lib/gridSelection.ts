// Sélection de cellules de la grille de résultats, comme dans un tableur : une plage
// rectangulaire entre une cellule d'ancrage (premier clic) et la cellule active (Maj + clic,
// glisser, Maj + flèches), des lignes entières (numéros de ligne) ou une colonne. Positions
// dans l'ordre affiché (tri, filtre et groupes appliqués), comme la cellule choisie de
// `ResultGrid`. Module sans état, testé (gridSelection.test.ts).

import { toNumber } from './chart';
import type { CellValue } from './types';

/** Cellule : ligne dans l'ordre affiché, colonne. */
export interface GridCell {
  row: number;
  col: number;
}

/** Plage : cellule d'ancrage et cellule active (celle que les flèches déplacent). */
export interface GridRange {
  anchor: GridCell;
  focus: GridCell;
}

/** Bornes d'une plage, incluses. */
export interface Bounds {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** Plage d'une seule cellule. */
export const single = (cell: GridCell): GridRange => ({ anchor: cell, focus: cell });

/**
 * Bornes d'une plage, ramenées à la grille (`rows` lignes affichées, `cols` colonnes) : un tri
 * ou un filtre peut avoir réduit la liste depuis la sélection. `null` si la grille est vide.
 */
export function boundsOf(range: GridRange, rows: number, cols: number): Bounds | null {
  if (rows <= 0 || cols <= 0) return null;
  const clampRow = (r: number) => Math.max(0, Math.min(rows - 1, r));
  const clampCol = (c: number) => Math.max(0, Math.min(cols - 1, c));
  const a = { row: clampRow(range.anchor.row), col: clampCol(range.anchor.col) };
  const f = { row: clampRow(range.focus.row), col: clampCol(range.focus.col) };
  return {
    top: Math.min(a.row, f.row),
    bottom: Math.max(a.row, f.row),
    left: Math.min(a.col, f.col),
    right: Math.max(a.col, f.col),
  };
}

export const inBounds = (b: Bounds | null, row: number, col: number) =>
  !!b && row >= b.top && row <= b.bottom && col >= b.left && col <= b.right;

/** Nombre de cellules d'une plage. */
export const cellCount = (b: Bounds | null) =>
  b ? (b.bottom - b.top + 1) * (b.right - b.left + 1) : 0;

/**
 * Clic sur une cellule (ou cellule active déplacée au clavier) : elle seule, ou (`extend` :
 * Maj + clic, glisser, Maj + flèches) la plage depuis l'ancrage de la sélection en cours.
 */
export function selectCell(current: GridRange | null, cell: GridCell, extend: boolean): GridRange {
  return extend && current ? { anchor: current.anchor, focus: cell } : single(cell);
}

/**
 * Lignes entières (clic sur un numéro de ligne) : la ligne `row`, ou (`extend`) les lignes
 * depuis celle de l'ancrage. La cellule active garde sa colonne si elle en a une.
 */
export function selectRows(
  current: GridRange | null,
  row: number,
  cols: number,
  extend: boolean,
): GridRange {
  const from = extend && current ? current.anchor.row : row;
  return { anchor: { row: from, col: 0 }, focus: { row, col: Math.max(0, cols - 1) } };
}

/** Colonne entière (menu de l'en-tête), ou les colonnes depuis celle de l'ancrage. */
export function selectColumns(
  current: GridRange | null,
  col: number,
  rows: number,
  extend: boolean,
): GridRange {
  const from = extend && current ? current.anchor.col : col;
  return { anchor: { row: 0, col: from }, focus: { row: Math.max(0, rows - 1), col } };
}

/** Toute la grille ; la cellule active reste la première (en haut à gauche), comme dans Excel. */
export const selectAll = (rows: number, cols: number): GridRange => ({
  anchor: { row: Math.max(0, rows - 1), col: Math.max(0, cols - 1) },
  focus: { row: 0, col: 0 },
});

/** Valeurs de la plage, ligne par ligne (`valueAt` : valeur d'une cellule affichée). */
export function rangeValues<T>(b: Bounds, valueAt: (row: number, col: number) => T): T[][] {
  const out: T[][] = [];
  for (let r = b.top; r <= b.bottom; r++) {
    const line: T[] = [];
    for (let c = b.left; c <= b.right; c++) line.push(valueAt(r, c));
    out.push(line);
  }
  return out;
}

/** Colonnes de la plage (indices), pour les en-têtes d'une copie. */
export const rangeColumns = (b: Bounds) =>
  Array.from({ length: b.right - b.left + 1 }, (_, i) => b.left + i);

/**
 * Résumé d'une sélection, comme la barre d'état d'Excel : cellules, valeurs non nulles et,
 * s'il y a des nombres, leur somme, moyenne, minimum et maximum.
 */
export interface SelectionSummary {
  cells: number;
  values: number;
  numbers: number;
  sum: number | null;
  avg: number | null;
  min: number | null;
  max: number | null;
}

/**
 * Valeurs lues une à une (`valueAt`), sans copier la plage : une grille entière sélectionnée
 * reste rapide. `numeric(col)` : la colonne est numérique (les textes qui ressemblent à des
 * nombres d'une colonne de texte, un code postal par exemple, ne sont pas additionnés).
 */
export function summarize(
  b: Bounds,
  valueAt: (row: number, col: number) => CellValue | undefined,
  numeric: (col: number) => boolean,
): SelectionSummary {
  let count = 0;
  let numbers = 0;
  let sum = 0;
  let min = Infinity;
  let max = -Infinity;
  for (let c = b.left; c <= b.right; c++) {
    const counted = numeric(c);
    for (let r = b.top; r <= b.bottom; r++) {
      const value = valueAt(r, c);
      if (value === null || value === undefined) continue;
      count++;
      const n = counted ? toNumber(value) : null;
      if (n === null) continue;
      numbers++;
      sum += n;
      if (n < min) min = n;
      if (n > max) max = n;
    }
  }
  const cells = cellCount(b);
  return {
    cells,
    values: count,
    numbers,
    sum: numbers ? sum : null,
    avg: numbers ? sum / numbers : null,
    min: numbers ? min : null,
    max: numbers ? max : null,
  };
}
