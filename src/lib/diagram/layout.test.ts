import { describe, expect, it } from 'vitest';
import { autoLayout, bounds, NODE_WIDTH, nodeHeight, relationPath } from './layout';

describe('disposition automatique', () => {
  it('tables référencées à gauche, dépendantes à droite', () => {
    const nodes = ['order_items', 'orders', 'customers', 'products', 'audit_log'].map((id) => ({
      id,
      height: nodeHeight(4),
    }));
    const positions = autoLayout(nodes, [
      ['orders', 'customers'],
      ['order_items', 'orders'],
      ['order_items', 'products'],
    ]);
    expect(positions.customers.x).toBe(0);
    expect(positions.products.x).toBe(0);
    expect(positions.audit_log.x).toBe(0);
    expect(positions.orders.x).toBeGreaterThan(0);
    expect(positions.order_items.x).toBeGreaterThan(positions.orders.x);
  });

  it('cycles et colonnes trop hautes', () => {
    const nodes = ['a', 'b'].map((id) => ({ id, height: 100 }));
    const cyclic = autoLayout(nodes, [
      ['a', 'b'],
      ['b', 'a'],
    ]);
    expect(Object.keys(cyclic).sort()).toEqual(['a', 'b']);
    const tall = autoLayout(
      ['x', 'y', 'z'].map((id) => ({ id, height: 600 })),
      [],
      { maxHeight: 1000 },
    );
    expect(tall.y.x).toBeGreaterThan(tall.x.x);
  });
});

describe('tracé', () => {
  it('par le côté le plus proche', () => {
    const path = relationPath({ x: 400, y: 0 }, 1, { x: 0, y: 100 }, 0);
    expect(path.startsWith('M 400 ')).toBe(true);
    expect(path.endsWith(`${NODE_WIDTH} 145`)).toBe(true);
  });

  it('rectangle englobant', () => {
    expect(
      bounds([
        { x: 10, y: 20, height: 50 },
        { x: 300, y: 0, height: 10 },
      ]),
    ).toEqual({
      x: 10,
      y: 0,
      width: 300 + NODE_WIDTH - 10,
      height: 70,
    });
  });
});
