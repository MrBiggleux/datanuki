import { describe, expect, it } from 'vitest';
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  fitView,
  layoutPlan,
  linkWidth,
  neighbour,
  reveal,
  rowsOut,
  zoomAt,
} from './planGraph';
import type { PlanNode } from './types';

const node = (id: number, rows?: number, children: PlanNode[] = []): PlanNode => ({
  id,
  operation: `op ${id}`,
  rows,
  children,
});

//        0
//   1         4
// 2   3       5
const root = node(0, 10, [
  node(1, 1000, [node(2, 1_000_000), node(3, 5)]),
  node(4, 10, [node(5, 0)]),
]);
const none = new Set<number>();
const at = (layout: ReturnType<typeof layoutPlan>, id: number) =>
  layout.nodes.find((n) => n.node.id === id)!;

describe('graphe d’un plan', () => {
  it('place la racine à gauche, un parent au milieu de ses enfants', () => {
    const layout = layoutPlan(root, none);
    expect(layout.nodes.map((n) => n.node.id)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(at(layout, 0).x).toBe(0);
    expect(at(layout, 2).x).toBe(at(layout, 5).x);
    expect(at(layout, 1).y).toBe((at(layout, 2).y + at(layout, 3).y) / 2);
    expect(at(layout, 4).y).toBe(at(layout, 5).y);
    // Aucune carte n'en recouvre une autre, et le cadre les contient toutes.
    for (const a of layout.nodes)
      for (const b of layout.nodes)
        if (a !== b && a.x === b.x) expect(Math.abs(a.y - b.y)).toBeGreaterThan(CARD_HEIGHT);
    expect(Math.max(...layout.nodes.map((n) => n.x + CARD_WIDTH))).toBe(layout.width);
    expect(Math.max(...layout.nodes.map((n) => n.y + CARD_HEIGHT))).toBe(layout.height);
  });

  it('épaissit les liens avec les lignes, sans dépendre des branches repliées', () => {
    const layout = layoutPlan(root, none);
    const width = (id: number, from = layout) => from.links.find((l) => l.id === id)!.width;
    expect(width(2)).toBeGreaterThan(width(1));
    expect(width(1)).toBeGreaterThan(width(3));
    expect(width(5)).toBe(linkWidth(undefined, 10));
    const folded = layoutPlan(root, new Set([1]));
    expect(width(1, folded)).toBe(width(1));
    expect(at(folded, 1).hidden).toBe(2);
    expect(folded.nodes.map((n) => n.node.id)).toEqual([0, 1, 4, 5]);
  });

  it('compte les lignes de toutes les exécutions', () => {
    expect(rowsOut({ id: 0, operation: 'x', rows: 1, actualRows: 3, loops: 40 })).toBe(120);
    expect(rowsOut({ id: 0, operation: 'x', rows: 7 })).toBe(7);
    expect(rowsOut({ id: 0, operation: 'x' })).toBeUndefined();
  });

  it('passe d’un nœud à l’autre au clavier', () => {
    const layout = layoutPlan(root, none);
    expect(neighbour(layout, 0, 'left')).toBeUndefined();
    // Deux enfants à égale distance : le premier.
    expect(neighbour(layout, 0, 'right')).toBe(1);
    expect(neighbour(layout, 3, 'left')).toBe(1);
    expect(neighbour(layout, 3, 'up')).toBe(2);
    // Même colonne, d'une branche à l'autre.
    expect(neighbour(layout, 3, 'down')).toBe(5);
    expect(neighbour(layout, 5, 'down')).toBeUndefined();
  });

  it('cadre le plan entier s’il reste lisible, sinon sa racine', () => {
    const layout = layoutPlan(root, none);
    const large = fitView(layout, { width: 2000, height: 1000 });
    expect(large.zoom).toBe(1);
    expect(large.x).toBe((2000 - layout.width) / 2);
    const small = { width: 300, height: 200 };
    const start = fitView(layout, small);
    expect(start.x).toBeGreaterThan(0);
    expect(start.y + (at(layout, 0).y + CARD_HEIGHT / 2) * start.zoom).toBeCloseTo(100);
    expect(fitView(layout, small, true).zoom).toBeLessThan(start.zoom);
  });

  it('zoome autour du pointeur et ramène une carte dans le cadre', () => {
    const view = zoomAt({ x: 10, y: 20, zoom: 1 }, 2, { x: 110, y: 120 });
    expect(view).toEqual({ x: -90, y: -80, zoom: 2 });
    const layout = layoutPlan(root, none);
    const frame = { width: 400, height: 300 };
    const start = { x: 28, y: 28, zoom: 1 };
    expect(reveal(start, at(layout, 2), { width: 2000, height: 2000 })).toBe(start);
    const moved = reveal(start, at(layout, 5), frame);
    expect(moved.x + at(layout, 5).x + CARD_WIDTH).toBeLessThanOrEqual(frame.width);
    expect(moved.y + at(layout, 5).y + CARD_HEIGHT).toBeLessThanOrEqual(frame.height);
  });
});
