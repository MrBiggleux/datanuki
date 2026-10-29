import { describe, expect, it } from 'vitest';
import { groupRows, itemIndexOf } from './gridGroups';
import type { Row } from './types';

const rows: Row[] = [
  ['Paris', '10.5', 'a', 7],
  ['Lyon', 3, 'b', 8],
  ['Paris', 2, 'c', 9],
  [null, 1, 'd', 7],
  ['Lyon', 4, 'e', 8],
];
const label = (i: { kind: string; group?: { value: unknown; level: number }; visual?: number }) =>
  i.kind === 'group' ? `${'#'.repeat(i.group!.level + 1)}${i.group!.value}` : i.visual;

describe('groupRows', () => {
  it('sections dans l’ordre de leur première ligne, contiguës', () => {
    const { order, groups, items } = groupRows(rows, [0, 1, 2, 3, 4], [0], new Set());
    expect(groups.map((g) => [g.value, g.count, g.rows])).toEqual([
      ['Paris', 2, [0, 2]],
      ['Lyon', 2, [1, 4]],
      [null, 1, [3]],
    ]);
    expect(order).toEqual([0, 2, 1, 4, 3]);
    expect(items.map(label)).toEqual(['#Paris', 0, 1, '#Lyon', 2, 3, '#null', 4]);
    expect(itemIndexOf(items, 2)).toBe(4);
  });

  it('suit l’ordre donné (tri) et retire les groupes repliés', () => {
    const { order, items } = groupRows(rows, [4, 3, 2, 1, 0], [0], new Set(['Paris']));
    expect(order).toEqual([4, 1, 3]);
    expect(items.map(label)).toEqual(['#Lyon', 0, 1, '#null', 2, '#Paris']);
  });

  it('plusieurs niveaux imbriqués ; un groupe replié cache ses sous-groupes', () => {
    const { order, groups, items } = groupRows(rows, [0, 1, 2, 3, 4], [3, 0], new Set());
    expect(items.map(label)).toEqual([
      '#7',
      '##Paris',
      0,
      '##null',
      1,
      '#8',
      '##Lyon',
      2,
      3,
      '#9',
      '##Paris',
      4,
    ]);
    expect(order).toEqual([0, 3, 1, 4, 2]);
    expect(groups.find((g) => g.level === 1 && g.value === 'Lyon')?.key).toBe('8\u0001Lyon');
    const folded = groupRows(rows, [0, 1, 2, 3, 4], [3, 0], new Set(['7', '8\u0001Lyon']));
    expect(folded.items.map(label)).toEqual(['#7', '#8', '##Lyon', '#9', '##Paris', 0]);
    // Les sous-groupes d'un groupe replié restent connus (« Tout replier »).
    expect(folded.groups).toHaveLength(groups.length);
  });
});
