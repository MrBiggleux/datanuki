import { describe, expect, it } from 'vitest';
import { diagramEntries, mergeEdmxNodes } from './edmxSync';

const table = (name: string, position?: { x: number; y: number }) => ({
  schema: 'dbo',
  name,
  kind: 'table' as const,
  columns: [1, 2],
  ...(position ? { position } : {}),
});

describe('diagramme d’un EDMX mis à jour', () => {
  it('tables gardées à leur place, nouvelles à leur position du concepteur, retirées', () => {
    const existing = [
      { schema: 'dbo', name: 'Customers', kind: 'table' as const, x: 10, y: 20 },
      { schema: 'dbo', name: 'Old', kind: 'table' as const, x: 400, y: 20 },
    ];
    const merged = mergeEdmxNodes(
      existing,
      [table('Customers', { x: 999, y: 999 }), table('Orders', { x: 300, y: 50 })],
      [],
    );
    expect(merged.nodes).toEqual([
      { schema: 'dbo', name: 'Customers', kind: 'table', x: 10, y: 20 },
      { schema: 'dbo', name: 'Orders', kind: 'table', x: 300, y: 50 },
    ]);
    expect(merged.added).toEqual(['dbo.Orders']);
    expect(merged.removed).toEqual(['dbo.Old']);
  });

  it('sans position : disposées à droite des tables placées ; sans changement : rien', () => {
    const existing = [{ schema: 'dbo', name: 'A', kind: 'table' as const, x: 100, y: 0 }];
    const merged = mergeEdmxNodes(existing, [table('A'), table('B')], []);
    expect(merged.nodes[1].x).toBeGreaterThanOrEqual(420);
    const same = mergeEdmxNodes(existing, [table('A')], []);
    expect(same).toEqual({ nodes: existing, added: [], removed: [] });
  });
});

describe('liste des diagrammes', () => {
  it('regroupe les diagrammes d’un même EDMX à la place du premier', () => {
    const list = [
      { id: 'a', edmx: '/m/Shop.edmx' },
      { id: 'b', edmx: null },
      { id: 'c', edmx: '/m/Shop.edmx' },
      { id: 'd', edmx: '/m/Hr.edmx' },
    ];
    expect(diagramEntries(list)).toEqual([
      { kind: 'group', path: '/m/Shop.edmx', diagrams: [list[0], list[2]] },
      { kind: 'diagram', diagram: list[1] },
      { kind: 'diagram', diagram: list[3] },
    ]);
  });
});
