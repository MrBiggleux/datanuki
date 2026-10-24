import { describe, expect, it } from 'vitest';
import { align, canAlign } from './align';

const boxes = [
  { id: 'a', x: 10, y: 0, width: 100, height: 50 },
  { id: 'b', x: 200, y: 80, width: 100, height: 120 },
  { id: 'c', x: 50, y: 300, width: 100, height: 40 },
];

describe('alignement des tables', () => {
  it('bords et centres', () => {
    expect(align(boxes, 'left')).toEqual({
      a: { x: 10, y: 0 },
      b: { x: 10, y: 80 },
      c: { x: 10, y: 300 },
    });
    expect(align(boxes, 'right').a).toEqual({ x: 200, y: 0 });
    expect(align(boxes, 'center').c).toEqual({ x: 105, y: 300 });
    expect(align(boxes, 'top').c).toEqual({ x: 50, y: 0 });
    // Bas : bord inférieur de la plus basse (300 + 40).
    expect(align(boxes, 'bottom').b).toEqual({ x: 200, y: 220 });
    expect(align(boxes, 'middle').a).toEqual({ x: 10, y: 145 });
  });

  it('répartition : espaces égaux, première en place, même étendue', () => {
    // De haut en bas : a (0-50), b (80-200), c (300-340) ; 340 - 210 de tables = 130, 65 d'écart.
    expect(align(boxes, 'distribute-y')).toEqual({
      a: { x: 10, y: 0 },
      b: { x: 200, y: 115 },
      c: { x: 50, y: 300 },
    });
    // De gauche à droite : a (10), c (50), b (200-300) ; 290 - 300 de tables : chevauchement.
    expect(align(boxes, 'distribute-x')).toEqual({
      a: { x: 10, y: 0 },
      c: { x: 105, y: 300 },
      b: { x: 200, y: 80 },
    });
  });

  it('nombre de tables minimal', () => {
    expect(canAlign('left', 1)).toBe(false);
    expect(canAlign('left', 2)).toBe(true);
    expect(canAlign('distribute-x', 2)).toBe(false);
    expect(align(boxes.slice(0, 2), 'distribute-y')).toEqual({});
  });
});
