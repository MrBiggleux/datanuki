import { describe, expect, it } from 'vitest';
import { NODE_WIDTH } from './layout';
import { centeredView, validationIssues, type ComparedTable } from './validation';

describe('écarts avec la base', () => {
  const tables = new Map<string, ComparedTable>([
    ['s.orders', { status: 'ok', rows: [{ name: 'id' }, { name: 'note', state: 'missing' }] }],
    ['s.old', { status: 'missing', rows: [] }],
    ['s.customers', { status: 'ok', rows: [{ name: 'id' }, { name: 'vip', state: 'added' }] }],
    ['s.pending', { status: 'pending', rows: [] }],
    ['s.mine', { status: 'missing', rows: [] }],
  ]);
  const positions = new Map([
    ['s.orders', { x: 300, y: 0 }],
    ['s.old', { x: 0, y: 0 }],
    ['s.customers', { x: 0, y: 200 }],
    ['s.mine', { x: 0, y: 400 }],
  ]);

  it('dans l’ordre de lecture du diagramme ; colonnes de plus en dernier', () => {
    const issues = validationIssues(tables, (key) => key !== 's.mine', positions);
    expect(issues).toEqual([
      { key: 's.old', kind: 'table-missing', columns: [] },
      { key: 's.orders', kind: 'columns-missing', columns: ['note'] },
      { key: 's.customers', kind: 'columns-added', columns: ['vip'] },
    ]);
  });

  it('vue centrée sur une table ; zoom porté à 1 s’il est trop faible', () => {
    const canvas = { width: 1000, height: 600 };
    const view = centeredView({ x: 0, y: 0, zoom: 0.3 }, { x: 100, y: 50, height: 200 }, canvas);
    expect(view).toEqual({ zoom: 1, x: 500 - (100 + NODE_WIDTH / 2), y: 300 - 150 });
    // Zoom lisible gardé ; table très haute : son en-tête reste dans le canevas.
    const tall = centeredView({ x: 0, y: 0, zoom: 1 }, { x: 0, y: 0, height: 2000 }, canvas);
    expect(tall.zoom).toBe(1);
    expect(tall.y).toBe(300 - 280);
  });
});
