import { describe, expect, it } from 'vitest';
import { compareStats, formatStat, isWorrying, readsByObject } from './planStats';
import type { Plan, PlanNode, PlanStat } from './types';

const plan = (root: Partial<PlanNode>, statistics?: PlanStat[]): Plan => ({
  root: { id: 0, operation: 'Root', ...root },
  raw: '',
  format: 'json',
  analyzed: true,
  statistics,
});

describe('mesures d’une exécution', () => {
  it('met en forme selon l’unité', () => {
    expect(formatStat('redo-size', 14600, 'en')).toBe('14 KB');
    expect(formatStat('work-memory', 2048, 'fr')).toBe('2 Ko');
    expect(formatStat('cpu-time', 12, 'fr')).toMatch(/12\s?ms/);
    expect(formatStat('consistent-gets', 42, 'fr')).toBe('42');
  });

  it('signale le manque de mémoire, pas le reste', () => {
    expect(isWorrying('sorts-disk', 1)).toBe(true);
    expect(isWorrying('sorts-disk', 0)).toBe(false);
    expect(isWorrying('consistent-gets', 1e9)).toBe(false);
  });

  it('réunit les lectures propres de chaque table', () => {
    const reads = readsByObject(
      plan({
        buffers: { logical: 100, physical: 20 },
        children: [
          {
            id: 1,
            operation: 'Scan',
            object: 'dbo.Orders · PK',
            buffers: { logical: 60, physical: 20 },
          },
          {
            id: 2,
            operation: 'Lookup',
            object: 'dbo.Orders · IX',
            buffers: { logical: 30, physical: 0 },
            children: [
              {
                id: 3,
                operation: 'Seek',
                object: 'dbo.Customers',
                buffers: { logical: 10, physical: 0 },
              },
            ],
          },
          { id: 4, operation: 'Seek', object: 'dbo.Empty', buffers: { logical: 0, physical: 0 } },
        ],
      }),
    );
    expect(reads).toEqual([
      { object: 'dbo.Orders', logical: 80, physical: 20, share: 0.8 },
      { object: 'dbo.Customers', logical: 10, physical: 0, share: 0.1 },
    ]);
    expect(readsByObject(plan({}))).toEqual([]);
  });

  it('rapproche les mesures de deux plans', () => {
    const before = plan({}, [
      { kind: 'logical-reads', value: 900 },
      { kind: 'temp-space', value: 4096 },
    ]);
    const after = plan({}, [
      { kind: 'logical-reads', value: 12 },
      { kind: 'cpu-time', value: 3 },
    ]);
    expect(compareStats(before, after)).toEqual([
      { kind: 'logical-reads', before: 900, after: 12 },
      { kind: 'cpu-time', before: 0, after: 3 },
      { kind: 'temp-space', before: 4096, after: 0 },
    ]);
    // Plan estimé d'un côté : rien n'y a été mesuré, ce n'est pas zéro.
    expect(compareStats(plan({}), after)[0]).toEqual({
      kind: 'logical-reads',
      before: undefined,
      after: 12,
    });
  });
});
