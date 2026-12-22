// Vue graphique d'un plan d'exécution : arbre horizontal, la racine à gauche, les accès aux
// tables à droite ; les lignes coulent de droite à gauche dans des liens d'autant plus épais
// qu'elles sont nombreuses. Sans état, testé (`planGraph.test.ts`) ; vue : `PlanGraph.tsx`.

import type { PlanNode } from './types';

export const CARD_WIDTH = 232;
export const CARD_HEIGHT = 84;
const GAP_X = 96;
const GAP_Y = 20;

const MIN_LINK = 1.5;
const MAX_LINK = 14;

export interface GraphNode {
  node: PlanNode;
  x: number;
  y: number;
  parent?: number;
  /** Opérations masquées sous ce nœud replié. */
  hidden: number;
}

export interface GraphLink {
  /** Nœud qui produit les lignes (l'enfant). */
  id: number;
  /** Lignes transmises, toutes exécutions confondues ; inconnues : `undefined`. */
  rows?: number;
  width: number;
  /** Tracé SVG, du bord gauche de l'enfant au bord droit du parent. */
  path: string;
  /**
   * Ligne de base du nombre de lignes, au bord de l'enfant : du côté que la courbe laisse libre
   * (sous le lien quand il remonte vers le parent).
   */
  label: { x: number; y: number };
}

export interface PlanGraphLayout {
  nodes: GraphNode[];
  links: GraphLink[];
  width: number;
  height: number;
}

/** Lignes transmises par un nœud : mesurées (par exécution × exécutions), sinon estimées. */
export function rowsOut(node: PlanNode): number | undefined {
  if (node.actualRows !== undefined) return node.actualRows * Math.max(1, node.loops ?? 1);
  return node.rows;
}

/** Épaisseur d'un lien, sur une échelle logarithmique : un million de lignes n'écrase pas mille. */
export function linkWidth(rows: number | undefined, most: number): number {
  if (!rows || rows <= 0 || most <= 0) return MIN_LINK;
  return MIN_LINK + (MAX_LINK - MIN_LINK) * Math.min(1, Math.log1p(rows) / Math.log1p(most));
}

const countBelow = (node: PlanNode): number =>
  (node.children ?? []).reduce((sum, child) => sum + 1 + countBelow(child), 0);

function mostRows(node: PlanNode): number {
  return Math.max(rowsOut(node) ?? 0, ...(node.children ?? []).map(mostRows));
}

/**
 * Place les nœuds visibles : une colonne par profondeur, les feuilles les unes sous les autres,
 * un parent au milieu de ses enfants (donc jamais deux cartes l'une sur l'autre). L'échelle des
 * liens suit tout le plan, replié ou non : replier une branche ne change pas les autres liens.
 */
export function layoutPlan(root: PlanNode, collapsed: ReadonlySet<number>): PlanGraphLayout {
  const nodes: GraphNode[] = [];
  const links: GraphLink[] = [];
  const most = mostRows(root);
  let nextY = 0;
  let depthMax = 0;

  const place = (node: PlanNode, depth: number, parent?: number): number => {
    depthMax = Math.max(depthMax, depth);
    const folded = collapsed.has(node.id);
    const children = folded ? [] : (node.children ?? []);
    const placed: GraphNode = {
      node,
      x: depth * (CARD_WIDTH + GAP_X),
      y: 0,
      parent,
      hidden: folded ? countBelow(node) : 0,
    };
    // Le parent avant ses enfants : ordre de lecture et de tabulation.
    nodes.push(placed);
    if (children.length === 0) {
      placed.y = nextY;
      nextY += CARD_HEIGHT + GAP_Y;
      return placed.y;
    }
    const ys = children.map((child) => place(child, depth + 1, node.id));
    placed.y = (ys[0] + ys[ys.length - 1]) / 2;
    children.forEach((child, i) => {
      const rows = rowsOut(child);
      const from = { x: placed.x + CARD_WIDTH + GAP_X, y: ys[i] + CARD_HEIGHT / 2 };
      const to = { x: placed.x + CARD_WIDTH, y: placed.y + CARD_HEIGHT / 2 };
      const width = linkWidth(rows, most);
      const middle = (from.x + to.x) / 2;
      links.push({
        id: child.id,
        rows,
        width,
        path: `M ${from.x} ${from.y} C ${middle} ${from.y} ${middle} ${to.y} ${to.x} ${to.y}`,
        label: {
          x: from.x - 8,
          y: from.y > to.y ? from.y + width / 2 + 13 : from.y - width / 2 - 5,
        },
      });
    });
    return placed.y;
  };
  place(root, 0);
  return {
    nodes,
    links,
    width: depthMax * (CARD_WIDTH + GAP_X) + CARD_WIDTH,
    height: nextY - GAP_Y,
  };
}

export type Direction = 'left' | 'right' | 'up' | 'down';

/**
 * Nœud voisin au clavier : à gauche le parent, à droite l'enfant le plus proche ; en haut et en
 * bas, le suivant de la même colonne.
 */
export function neighbour(
  layout: PlanGraphLayout,
  id: number,
  direction: Direction,
): number | undefined {
  const from = layout.nodes.find((n) => n.node.id === id);
  if (!from) return undefined;
  if (direction === 'left') return from.parent;
  const candidates = layout.nodes.filter((n) =>
    direction === 'right'
      ? n.parent === id
      : n.x === from.x && (direction === 'up' ? n.y < from.y : n.y > from.y),
  );
  const distance = (n: GraphNode) => Math.abs(n.y - from.y);
  return candidates.sort((a, b) => distance(a) - distance(b))[0]?.node.id;
}

export interface GraphView {
  x: number;
  y: number;
  zoom: number;
}

const MIN_ZOOM = 0.2;
const MAX_ZOOM = 2;
/** En dessous, les cartes ne se lisent plus : on montre le début du plan plutôt que tout. */
const READABLE = 0.7;
const MARGIN = 18;

/** Zoom autour d'un point du cadre, qui reste sous le pointeur. */
export function zoomAt(view: GraphView, factor: number, at: { x: number; y: number }): GraphView {
  const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.zoom * factor));
  return {
    zoom,
    x: at.x - ((at.x - view.x) * zoom) / view.zoom,
    y: at.y - ((at.y - view.y) * zoom) / view.zoom,
  };
}

/**
 * Vue qui montre le plan : entier et centré s'il reste lisible (ou si `whole` l'exige), sinon
 * calé sur sa racine, à gauche.
 */
export function fitView(
  layout: PlanGraphLayout,
  frame: { width: number; height: number },
  whole = false,
): GraphView {
  const fit = Math.min(
    1,
    (frame.width - 2 * MARGIN) / layout.width,
    (frame.height - 2 * MARGIN) / layout.height,
  );
  const zoom = Math.max(whole ? MIN_ZOOM : READABLE, fit);
  const root = layout.nodes[0];
  const wide = layout.width * zoom > frame.width - 2 * MARGIN + 0.5;
  const tall = layout.height * zoom > frame.height - 2 * MARGIN + 0.5;
  return {
    zoom,
    x: wide ? MARGIN : (frame.width - layout.width * zoom) / 2,
    y: tall
      ? frame.height / 2 - (root.y + CARD_HEIGHT / 2) * zoom
      : (frame.height - layout.height * zoom) / 2,
  };
}

/** Vue déplacée du strict nécessaire pour qu'une carte soit entière dans le cadre. */
export function reveal(
  view: GraphView,
  node: GraphNode,
  frame: { width: number; height: number },
): GraphView {
  const shift = (start: number, size: number, room: number) => {
    if (start < MARGIN) return MARGIN - start;
    const over = start + size - (room - MARGIN);
    return over > 0 ? -Math.min(over, start - MARGIN) : 0;
  };
  const dx = shift(view.x + node.x * view.zoom, CARD_WIDTH * view.zoom, frame.width);
  const dy = shift(view.y + node.y * view.zoom, CARD_HEIGHT * view.zoom, frame.height);
  return dx || dy ? { ...view, x: view.x + dx, y: view.y + dy } : view;
}
