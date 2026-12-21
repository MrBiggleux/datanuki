// Comparaison de schémas en démonstration : instantané construit avec les méthodes du moteur
// de démo, lignes rapprochées comme le fait le moteur (`compare.rs`, `Matcher`).

import type {
  ColumnMeta,
  DataDiff,
  DbObject,
  ObjectKind,
  Provider,
  ResultDiff,
  Row,
  SchemaSnapshot,
  SnapshotObject,
  SnapshotOptions,
  SnapshotStep,
  SnapshotTable,
} from '../types';
import type { Backend } from './index';
import { matchRows } from '../compare/rows';

const RELATIONS: ObjectKind[] = ['table', 'view', 'materialized-view'];

/** Sortes d'objets de chaque base (`Provider::categories` du moteur). */
const CATEGORIES: Record<Provider, ObjectKind[]> = {
  sqlite: ['table', 'view', 'index', 'trigger'],
  postgres: [
    'table',
    'view',
    'materialized-view',
    'function',
    'procedure',
    'sequence',
    'type',
    'trigger',
  ],
  'sql-server': [
    'table',
    'view',
    'procedure',
    'function',
    'trigger',
    'sequence',
    'synonym',
    'type',
  ],
  oracle: [
    'table',
    'view',
    'materialized-view',
    'package',
    'procedure',
    'function',
    'trigger',
    'sequence',
    'synonym',
    'type',
    'index',
  ],
  mysql: ['table', 'view', 'procedure', 'function', 'trigger', 'event'],
  mariadb: ['table', 'view', 'procedure', 'function', 'trigger', 'event', 'sequence'],
  duckdb: ['table', 'view', 'function', 'sequence', 'type', 'index'],
  salesforce: ['table'],
};

/** Instantané d'un schéma, étape par étape comme le moteur. */
export async function demoSnapshot(
  backend: Backend,
  sessionId: string,
  provider: Provider,
  schema: string,
  options: SnapshotOptions,
  cancelled: () => boolean,
  onStep: (step: SnapshotStep) => void,
): Promise<SchemaSnapshot> {
  const started = performance.now();
  const check = () => {
    if (cancelled()) throw { code: 'cancelled' };
  };
  const categories = CATEGORIES[provider];
  onStep('tables');
  const relations: DbObject[] = [];
  for (const kind of RELATIONS.filter((k) => categories.includes(k)))
    relations.push(...(await backend.objects(sessionId, schema, kind)));
  check();
  onStep('columns');
  const columns = new Map(
    (await backend.schemaColumns(sessionId, schema)).map((t) => [t.table, t]),
  );
  const tables: SnapshotTable[] = relations.map((o) => ({
    name: o.name,
    kind: o.kind,
    ...((o.comment ?? columns.get(o.name)?.comment)
      ? { comment: (o.comment ?? columns.get(o.name)?.comment)! }
      : {}),
    columns: columns.get(o.name)?.columns ?? [],
  }));
  check();
  if (options.design) {
    onStep('design');
    for (const table of tables.filter((t) => t.kind === 'table'))
      table.design = await backend
        .tableDesign(sessionId, schema, table.name)
        .catch(() => undefined);
    check();
  }
  const objects: SnapshotObject[] = [];
  if (options.programmable) {
    onStep('objects');
    const found: DbObject[] = [];
    for (const kind of categories.filter((k) => !RELATIONS.includes(k) && k !== 'index'))
      found.push(...(await backend.objects(sessionId, schema, kind).catch(() => [])));
    check();
    onStep('sources');
    const source = (o: DbObject) => backend.objectSource(sessionId, o).catch(() => undefined);
    for (const table of tables.filter((t) => t.kind !== 'table')) {
      const text = await source({ schema, name: table.name, kind: table.kind });
      if (text) table.source = text;
    }
    for (const o of found) {
      const text = await source(o);
      objects.push({
        name: o.name,
        kind: o.kind,
        ...(o.parent ? { parent: o.parent } : {}),
        ...(o.detail ? { detail: o.detail } : {}),
        ...(text ? { source: text } : {}),
      });
    }
    check();
  }
  return {
    provider,
    schema,
    tables,
    objects,
    elapsed: Math.round(performance.now() - started),
  };
}

/** Deux résultats rapprochés par le nom de leurs colonnes (moteur : `compare_result_rows`). */
export function compareResultRows(
  a: { columns: ColumnMeta[]; rows: Row[] },
  b: { columns: ColumnMeta[]; rows: Row[] },
  key: string[],
  maxDifferences: number,
): ResultDiff {
  const started = performance.now();
  const find = (columns: ColumnMeta[], name: string) =>
    columns.findIndex((c) => c.name.toLowerCase() === name.toLowerCase());
  const common = a.columns
    .map((c, i) => [i, find(b.columns, c.name)] as const)
    .filter(([i, j]) => j >= 0 && find(a.columns, a.columns[i].name) === i);
  const only = (mine: ColumnMeta[], other: ColumnMeta[]) =>
    mine.filter((c) => find(other, c.name) < 0).map((c) => c.name);
  const empty: DataDiff = {
    rowsA: a.rows.length,
    rowsB: b.rows.length,
    same: 0,
    changed: 0,
    onlyA: 0,
    onlyB: 0,
    duplicates: 0,
    differences: [],
    truncated: false,
    elapsed: 0,
  };
  const base = { onlyA: only(a.columns, b.columns), onlyB: only(b.columns, a.columns) };
  if (!common.length) return { ...base, columns: [], keyColumns: 0, diff: empty };
  let keyed = key.flatMap((name) => {
    const pair = common.find(([i]) => a.columns[i].name.toLowerCase() === name.toLowerCase());
    return pair ? [pair] : [];
  });
  keyed = keyed.filter((p, i) => keyed.indexOf(p) === i);
  if (!keyed.length) keyed = [...common];
  const order = [...keyed, ...common.filter((p) => !keyed.includes(p))];
  const diff = matchRows(
    order.map(([i]) => a.columns[i]),
    a.rows.map((row) => order.map(([i]) => row[i] ?? null)),
    order.map(([, j]) => b.columns[j]),
    b.rows.map((row) => order.map(([, j]) => row[j] ?? null)),
    keyed.length,
    maxDifferences,
  );
  return {
    ...base,
    columns: order.map(([i]) => a.columns[i].name),
    keyColumns: keyed.length,
    diff: { ...diff, elapsed: Math.round(performance.now() - started) },
  };
}
