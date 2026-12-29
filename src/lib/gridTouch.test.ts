import { describe, expect, it } from 'vitest';
import type { GridItem } from './gridGroups';
import { cellAt, columnLeft, edgeScroll, type GridGeometry } from './gridTouch';

const grid: GridGeometry = { widths: [100, 50, 200], numberWidth: 40, rowHeight: 40, rows: 10 };

describe('sélection au doigt dans la grille', () => {
  it('trouve la cellule sous le doigt', () => {
    expect(cellAt(40, 0, grid)).toEqual({ row: 0, col: 0 });
    expect(cellAt(139, 79, grid)).toEqual({ row: 1, col: 0 });
    expect(cellAt(140, 80, grid)).toEqual({ row: 2, col: 1 });
    expect(cellAt(200, 0, grid)).toEqual({ row: 0, col: 2 });
  });

  it('hors de la grille : la plus proche', () => {
    expect(cellAt(-20, -20, grid)).toEqual({ row: 0, col: 0 });
    expect(cellAt(9999, 9999, grid)).toEqual({ row: 9, col: 2 });
    expect(cellAt(0, 0, { ...grid, rows: 0 })).toBeNull();
  });

  it('groupée : un en-tête renvoie à la ligne voisine', () => {
    const group = { kind: 'group', group: {} } as unknown as GridItem;
    const row = (visual: number): GridItem => ({ kind: 'row', visual });
    const items = [group, row(0), row(1), group, row(2), group];
    const grouped = { ...grid, rows: 3, items };
    expect(cellAt(50, 10, grouped)?.row).toBe(0);
    expect(cellAt(50, 90, grouped)?.row).toBe(1);
    expect(cellAt(50, 130, grouped)?.row).toBe(2);
    expect(cellAt(50, 999, grouped)?.row).toBe(2);
    expect(cellAt(50, 10, { ...grouped, items: [group] })).toBeNull();
  });

  it('bords des colonnes', () => {
    expect(columnLeft(0, grid)).toBe(40);
    expect(columnLeft(2, grid)).toBe(190);
    expect(columnLeft(3, grid)).toBe(390);
  });

  it('défile près des bords, plus vite au bord', () => {
    expect(edgeScroll(300, 0, 600)).toBe(0);
    expect(edgeScroll(0, 0, 600)).toBe(-18);
    expect(edgeScroll(40, 0, 600)).toBeGreaterThan(-3);
    expect(edgeScroll(700, 0, 600)).toBe(18);
  });
});
