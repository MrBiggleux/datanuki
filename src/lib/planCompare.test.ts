import { describe, expect, it } from 'vitest';
import { compareOperations, planSummary, planVerdict, relativeChange } from './planCompare';
import type { Plan, PlanNode } from './types';

let id = 0;
const node = (operation: string, patch: Partial<PlanNode> = {}, children: PlanNode[] = []) =>
  ({ id: id++, operation, ...patch, children }) as PlanNode;
const plan = (root: PlanNode, patch: Partial<Plan> = {}): Plan => ({
  root,
  raw: '',
  format: 'json',
  analyzed: false,
  ...patch,
});

const before = plan(
  node('Hash Join', { cost: 1000 }, [
    node('Seq Scan', {
      object: 'orders',
      cost: 900,
      rows: 50,
      warnings: [{ kind: 'full-scan' }],
    }),
    node('Seq Scan', { object: 'customers', cost: 80 }),
  ]),
);
const after = plan(
  node('Hash Join', { cost: 120 }, [
    node('Index Scan', { object: 'orders', cost: 30, rows: 50 }),
    node('Seq Scan', { object: 'customers', cost: 82 }),
  ]),
);

describe('comparaison de plans', () => {
  it('résume un plan', () => {
    expect(planSummary(before)).toMatchObject({ cost: 1000, nodes: 3, fullScans: 1, warnings: 1 });
    expect(
      planSummary(
        plan(node('x', { actualMs: 12, buffers: { logical: 40, physical: 2 } }), {
          executionMs: 15,
        }),
      ),
    ).toMatchObject({ ms: 15, logical: 40, physical: 2 });
  });

  it('donne un verdict sur le temps réel, sinon le coût', () => {
    expect(planVerdict(planSummary(before), planSummary(after))).toBe('better');
    expect(planVerdict(planSummary(after), planSummary(before))).toBe('worse');
    expect(
      planVerdict(
        { cost: 100, nodes: 1, fullScans: 0, warnings: 0 },
        { cost: 103, nodes: 1, fullScans: 0, warnings: 0 },
      ),
    ).toBe('same');
    // Temps réel prioritaire sur le coût.
    expect(
      planVerdict(
        { cost: 100, ms: 10, nodes: 1, fullScans: 0, warnings: 0 },
        { cost: 50, ms: 30, nodes: 1, fullScans: 0, warnings: 0 },
      ),
    ).toBe('worse');
    // Ni temps ni coût (SQLite) : moins de parcours complets, c'est mieux.
    expect(
      planVerdict({ nodes: 2, fullScans: 1, warnings: 1 }, { nodes: 2, fullScans: 0, warnings: 0 }),
    ).toBe('better');
    expect(relativeChange(0, 0)).toBe(0);
    expect(relativeChange(0, 5)).toBeUndefined();
  });

  it('rapproche les opérations par nature et objet', () => {
    const changes = compareOperations(before, after);
    const status = Object.fromEntries(
      changes.map((c) => [`${c.operation} ${c.object ?? ''}`.trim(), c.status]),
    );
    expect(status).toEqual({
      'Hash Join': 'changed',
      'Index Scan orders': 'added',
      'Seq Scan customers': 'same',
      'Seq Scan orders': 'removed',
    });
    expect(changes.at(-1)?.status).toBe('removed');
  });
});
