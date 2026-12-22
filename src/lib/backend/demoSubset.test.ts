import { expect, it } from 'vitest';
import type { SubsetRequest, SubsetWriteTable } from '../types';
import { anonymizedRows, collectDemo, subsetScript } from './demoSubset';

const column = (name: string) => ({ name, label: name, kind: 'text' as const, sample: true });
const request: SubsetRequest = {
  sessionId: 's',
  tables: [
    { name: 'orders', columns: [column('id'), column('customer')], key: [0] },
    { name: 'customers', columns: [column('id'), column('email'), column('sponsor')], key: [0] },
    { name: 'lines', columns: [column('id'), column('order_id')], key: [0] },
  ],
  relations: [
    { table: 0, columns: [1], refTable: 1, refColumns: [0], down: false },
    { table: 1, columns: [2], refTable: 1, refColumns: [0], down: false },
    { table: 2, columns: [1], refTable: 0, refColumns: [0], down: true },
  ],
  start: 0,
  query: 'start',
  maxRows: 1,
};
const data: Record<string, (string | null)[][]> = {
  start: [['o1']],
  orders: [
    ['o1', 'c2'],
    ['o2', 'c2'],
  ],
  customers: [
    ['c1', 'a@real.fr', null],
    ['c2', 'b@real.fr', 'c1'],
    ['c3', 'c@real.fr', null],
  ],
  lines: [
    ['l1', 'o1'],
    ['l2', 'o1'],
    ['l3', 'o2'],
  ],
};
const read = (sql: string) => data[sql.split(' ').at(-1)!];

it('suit les clés étrangères comme le moteur', () => {
  const { subset, found } = collectDemo(request, read);
  expect(found.rows).toEqual([1, 2, 1]);
  expect(found.truncated).toEqual([2]);
  // Parrain avant filleul.
  expect(subset.rows[1].map((r) => r[0])).toEqual(['c1', 'c2']);

  const table: SubsetWriteTable = {
    index: 1,
    table: 'customers',
    columns: ['id', 'email', 'sponsor'].map((name, source) => ({ name, kind: 'text', source })),
    fakes: [null, 'email' as const, null].map((method) => ({
      method,
      kind: 'text',
      unique: false,
    })),
    identity: false,
    deferred: [[2]],
    own: [],
    prepare: [],
    finish: [],
    undo: [],
  };
  const write = { subset: 'x', tables: [table], skipExisting: false };
  const script = subsetScript('postgres', subset, write, anonymizedRows(subset, [table]));
  expect(script).not.toContain('real.fr');
  expect(script).toMatch(
    /INSERT INTO customers \(id, email, sponsor\) VALUES \('c2', '[^']+@example.org', NULL\);/,
  );
  expect(script).toContain("UPDATE customers SET sponsor = 'c1' WHERE id = 'c2';");
});
