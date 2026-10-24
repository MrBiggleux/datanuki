// Diagrammes : dimensions des tables dessinées, disposition automatique et tracé des
// relations (fonctions pures, testées).

/** Dimensions d'une table sur le plan (px) : partagées par le dessin et la disposition. */
export const NODE_WIDTH = 230;
export const HEADER_HEIGHT = 34;
export const ROW_HEIGHT = 22;
const PADDING = 6;

export const nodeHeight = (columns: number) =>
  HEADER_HEIGHT + Math.max(1, columns) * ROW_HEIGHT + PADDING;

/** Colonnes affichées au plus par table (au-delà : une ligne « + n colonnes »). */
export const MAX_ROWS = 40;

/** Hauteur d'une table de `columns` colonnes, telle qu'affichée (au plus `MAX_ROWS`). */
export const shownHeight = (columns: number) =>
  nodeHeight(columns > MAX_ROWS ? MAX_ROWS + 1 : columns);

/** Ordonnée du milieu de la ligne d'une colonne (ou de l'en-tête si `index` < 0). */
export const rowCenter = (y: number, index: number) =>
  index < 0 ? y + HEADER_HEIGHT / 2 : y + HEADER_HEIGHT + index * ROW_HEIGHT + ROW_HEIGHT / 2;

export interface LayoutNode {
  id: string;
  height: number;
}

/**
 * Disposition en colonnes : les tables référencées à gauche, celles qui les référencent à
 * droite (rang = plus long chemin de clés étrangères), ordonnées dans chaque colonne près
 * de leurs tables parentes ; une colonne trop haute est coupée en deux.
 * `edges` : [table qui référence, table référencée].
 */
export function autoLayout(
  nodes: LayoutNode[],
  edges: [string, string][],
  { gapX = 90, gapY = 36, maxHeight = 1400 } = {},
): Record<string, { x: number; y: number }> {
  const ids = new Set(nodes.map((n) => n.id));
  const parents = new Map<string, string[]>();
  for (const [child, parent] of edges) {
    if (child === parent || !ids.has(child) || !ids.has(parent)) continue;
    parents.set(child, [...(parents.get(child) ?? []), parent]);
  }
  // Rangs : relaxation bornée (les cycles de clés étrangères ne bouclent pas).
  const rank = new Map(nodes.map((n) => [n.id, 0]));
  for (let pass = 0; pass < nodes.length; pass++) {
    let changed = false;
    for (const n of nodes) {
      const best = Math.max(0, ...(parents.get(n.id) ?? []).map((p) => (rank.get(p) ?? 0) + 1));
      if (best > rank.get(n.id)! && best < nodes.length) {
        rank.set(n.id, best);
        changed = true;
      }
    }
    if (!changed) break;
  }
  const columns: LayoutNode[][] = [];
  for (const n of nodes) (columns[rank.get(n.id)!] ??= []).push(n);

  const positions: Record<string, { x: number; y: number }> = {};
  const order = new Map<string, number>();
  let x = 0;
  for (const column of columns.filter(Boolean)) {
    // Près des parents : moyenne de leur rang vertical (barycentre), sinon ordre d'origine.
    const weight = (n: LayoutNode) => {
      const list = (parents.get(n.id) ?? [])
        .map((p) => order.get(p))
        .filter((o) => o !== undefined);
      return list.length ? list.reduce((a, b) => a + b, 0) / list.length : Number.MAX_SAFE_INTEGER;
    };
    const sorted = column
      .map((n, i) => ({ n, w: weight(n), i }))
      .sort((a, b) => a.w - b.w || a.i - b.i)
      .map((e) => e.n);
    let y = 0;
    sorted.forEach((n, i) => {
      if (y > 0 && y + n.height > maxHeight) {
        x += NODE_WIDTH + gapX;
        y = 0;
      }
      positions[n.id] = { x, y };
      order.set(n.id, i);
      y += n.height + gapY;
    });
    x += NODE_WIDTH + gapX;
  }
  return positions;
}

export interface Box {
  x: number;
  y: number;
}

/**
 * Tracé d'une relation : de la colonne de la table qui référence (`from`) à celle de la table
 * référencée (`to`), par le côté le plus proche, en courbe aux tangentes horizontales.
 */
export function relationPath(from: Box, fromRow: number, to: Box, toRow: number): string {
  const y1 = rowCenter(from.y, fromRow);
  const y2 = rowCenter(to.y, toRow);
  const fromCenter = from.x + NODE_WIDTH / 2;
  const toCenter = to.x + NODE_WIDTH / 2;
  // Même colonne (ou presque) : boucle par la droite.
  if (Math.abs(fromCenter - toCenter) < NODE_WIDTH * 0.6) {
    const x1 = from.x + NODE_WIDTH;
    const x2 = to.x + NODE_WIDTH;
    const bulge = Math.max(x1, x2) + 50;
    return `M ${x1} ${y1} C ${bulge} ${y1}, ${bulge} ${y2}, ${x2} ${y2}`;
  }
  const rightward = fromCenter < toCenter;
  const x1 = rightward ? from.x + NODE_WIDTH : from.x;
  const x2 = rightward ? to.x : to.x + NODE_WIDTH;
  const dx = Math.max(40, Math.abs(x2 - x1) / 2) * (rightward ? 1 : -1);
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

/** Rectangle englobant des tables (ajuster la vue). */
export function bounds(boxes: (Box & { height: number })[]) {
  if (!boxes.length) return { x: 0, y: 0, width: 0, height: 0 };
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const right = Math.max(...boxes.map((b) => b.x + NODE_WIDTH));
  const bottom = Math.max(...boxes.map((b) => b.y + b.height));
  return { x, y, width: right - x, height: bottom - y };
}
