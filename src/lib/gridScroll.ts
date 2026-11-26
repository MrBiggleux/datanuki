// Défilement horizontal de la grille de résultats vers une cellule (navigation au clavier,
// recherche) : la cellule doit apparaître entière à droite de la colonne des numéros de ligne,
// figée à gauche (`position: sticky`), sans quoi elle passe dessous. Module sans état, testé
// (`gridScroll.test.ts`) ; le défilement vertical est celui du virtualiseur (`scrollToIndex`).

/** Bord gauche et largeur d'une colonne, depuis le début de la ligne (numéro compris). */
export function columnSpan(widths: number[], col: number, stickyWidth: number) {
  let left = stickyWidth;
  for (let i = 0; i < col; i++) left += widths[i] ?? 0;
  return { left, right: left + (widths[col] ?? 0) };
}

/**
 * Nouvelle position horizontale qui montre la colonne `col`, ou `null` si elle est déjà
 * visible. Une colonne plus large que la place libre est montrée par son début.
 */
export function horizontalScrollFor(
  widths: number[],
  col: number,
  view: { scrollLeft: number; clientWidth: number },
  stickyWidth: number,
): number | null {
  const { left, right } = columnSpan(widths, col, stickyWidth);
  const visibleStart = view.scrollLeft + stickyWidth;
  const visibleEnd = view.scrollLeft + view.clientWidth;
  const free = view.clientWidth - stickyWidth;
  // Trop large ou passée sous les numéros : son début, au ras des numéros.
  if (left < visibleStart || right - left > free) {
    const start = Math.max(0, left - stickyWidth);
    return start === view.scrollLeft ? null : start;
  }
  if (right > visibleEnd) return right - view.clientWidth;
  return null;
}
