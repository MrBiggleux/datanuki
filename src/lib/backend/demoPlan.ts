// Plans d'exécution de démonstration : EXPLAIN QUERY PLAN de SQLite (sql.js) traduit dans le
// vocabulaire de chaque base (Seq Scan, TABLE ACCESS FULL, Index Seek…), avec des coûts et
// des temps vraisemblables. L'analyse (parts, alertes) reprend celle du moteur
// (crates/datanuki-core/src/plan.rs).

import type { Plan, PlanBuffers, PlanNode, PlanStat, PlanWarning, Provider } from '../types';

export type QueryPlanRow = [number, number, string];

const OPS: Record<
  Exclude<Provider, 'sqlite' | 'salesforce'>,
  Record<'scan' | 'pk' | 'index' | 'sort' | 'group' | 'nested' | 'hash' | 'root', string>
> = {
  postgres: {
    scan: 'Seq Scan',
    pk: 'Index Scan',
    index: 'Index Scan',
    sort: 'Sort',
    group: 'HashAggregate',
    nested: 'Nested Loop',
    hash: 'Hash Join',
    root: '',
  },
  oracle: {
    scan: 'TABLE ACCESS FULL',
    pk: 'INDEX UNIQUE SCAN',
    index: 'INDEX RANGE SCAN',
    sort: 'SORT ORDER BY',
    group: 'HASH GROUP BY',
    nested: 'NESTED LOOPS',
    hash: 'HASH JOIN',
    root: 'SELECT STATEMENT',
  },
  'sql-server': {
    scan: 'Clustered Index Scan',
    pk: 'Clustered Index Seek',
    index: 'Index Seek',
    sort: 'Sort',
    group: 'Hash Match (Aggregate)',
    nested: 'Nested Loops (Inner Join)',
    hash: 'Hash Match (Inner Join)',
    root: 'SELECT',
  },
  mysql: {
    scan: 'Table scan',
    pk: 'Single-row index lookup',
    index: 'Index lookup',
    sort: 'Sort',
    group: 'Aggregate using temporary table',
    nested: 'Nested loop inner join',
    hash: 'Inner hash join',
    root: '',
  },
  mariadb: {
    scan: 'Table scan',
    pk: 'Unique index lookup',
    index: 'Index lookup',
    sort: 'Sort',
    group: 'Temporary table',
    nested: 'Nested loop',
    hash: 'Block nested loop',
    root: 'Query block #1',
  },
  duckdb: {
    scan: 'SEQ_SCAN',
    pk: 'INDEX_SCAN',
    index: 'INDEX_SCAN',
    sort: 'ORDER_BY',
    group: 'HASH_GROUP_BY',
    nested: 'NESTED_LOOP_JOIN',
    hash: 'HASH_JOIN',
    root: 'PROJECTION',
  },
};

interface Access {
  node: PlanNode;
  /** Lignes produites par exécution. */
  rows: number;
  scan: boolean;
}

/**
 * Plan d'une requête. `tableRows` donne le nombre de lignes d'une table (alias résolus par
 * `aliases`), pour des estimations proportionnées.
 */
export function demoPlan(
  provider: Provider,
  rows: QueryPlanRow[],
  tableRows: (table: string) => number,
  aliases: Record<string, string>,
  analyze: boolean,
): Plan {
  const raw = rows.map(([id, parent, detail]) => `${id}|${parent}|${detail}`).join('\n');
  if (provider === 'sqlite') {
    const build = (id: number, detail: string): PlanNode => {
      const [operation, object] = splitSqlite(detail);
      return {
        id: 0,
        operation,
        object,
        children: rows.filter(([, p]) => p === id).map(([c, , d]) => build(c, d)),
      };
    };
    const root: PlanNode = {
      id: 0,
      operation: 'QUERY PLAN',
      children: rows.filter(([, p]) => p === 0).map(([c, , d]) => build(c, d)),
    };
    return finish({ root, raw, format: 'text', analyzed: false });
  }

  const ops = OPS[provider === 'salesforce' ? 'postgres' : provider];
  const rand = seeded(raw.length + rows.length * 31);
  const tableOf = (name: string) => aliases[name.toLowerCase()] ?? name;

  const access = (detail: string, outer: number): Access | null => {
    const m =
      /^(SCAN|SEARCH) (\S+)(?: AS (\S+))?(?: USING (?:COVERING )?(INDEX (\S+)|INTEGER PRIMARY KEY|PRIMARY KEY)(?: \((.*)\))?)?/.exec(
        detail,
      );
    if (!m) return null;
    const table = tableOf(m[3] ?? m[2]);
    const total = Math.max(1, tableRows(table));
    const label = provider === 'oracle' ? table.toUpperCase() : table;
    const owner = provider === 'sql-server' ? 'dbo.' : '';
    if (m[1] === 'SCAN') {
      const node: PlanNode = {
        id: 0,
        operation: ops.scan,
        object: provider === 'sql-server' ? `dbo.${label} · PK_${label}` : label,
        cost: total * 0.012 + 1,
        rows: total,
      };
      return { node, rows: total, scan: true };
    }
    const pk = !m[5];
    const index = m[5] ?? (provider === 'postgres' ? `${table}_pkey` : `PK_${label}`);
    const perLoop = pk ? 1 : Math.max(1, Math.round(total / 60));
    const node: PlanNode = {
      id: 0,
      operation: pk ? ops.pk : ops.index,
      object: `${owner}${label} · ${provider === 'oracle' ? index.toUpperCase() : index}`,
      details: m[6] ? [`Index Cond: (${m[6].replace(/=\?/g, ' = $1')})`] : undefined,
      cost: (Math.log2(total) * 0.4 + perLoop * 0.01) * Math.max(1, outer),
      rows: perLoop,
      loops: outer > 1 ? outer : undefined,
    };
    return { node, rows: perLoop, scan: false };
  };

  // Accès aux tables de premier niveau, joints de gauche à droite.
  let current: Access | null = null;
  const extras: PlanNode[] = [];
  for (const [, parent, detail] of rows) {
    if (parent !== 0) continue;
    const next = access(detail, current?.rows ?? 1);
    if (!next) {
      if (/ORDER BY/.test(detail)) extras.push({ id: 0, operation: ops.sort });
      else if (/GROUP BY|DISTINCT/.test(detail)) extras.push({ id: 0, operation: ops.group });
      continue;
    }
    if (!current) {
      current = next;
      continue;
    }
    const hash = next.scan;
    const outRows: number = hash
      ? Math.max(current.rows, next.rows) * 0.8
      : current.rows * next.rows;
    current = {
      node: {
        id: 0,
        operation: hash ? ops.hash : ops.nested,
        cost: (current.node.cost ?? 0) + (next.node.cost ?? 0) + outRows * 0.01,
        rows: Math.round(outRows),
        details: hash ? ['Hash Cond: (clé de jointure)'] : undefined,
        children: [current.node, next.node],
      },
      rows: Math.round(outRows),
      scan: false,
    };
  }
  let top: PlanNode = current?.node ?? { id: 0, operation: 'Result', cost: 0.01, rows: 1 };
  for (const extra of extras) {
    const rowsIn = top.rows ?? 1;
    const outRows: number =
      extra.operation === ops.group ? Math.max(1, Math.round(rowsIn / 40)) : rowsIn;
    top = {
      ...extra,
      cost: (top.cost ?? 0) + rowsIn * 0.02 * Math.log2(rowsIn + 2),
      rows: outRows,
      children: [top],
    };
  }
  if (ops.root)
    top = { id: 0, operation: ops.root, cost: top.cost, rows: top.rows, children: [top] };

  // ANALYZE : lignes et temps réels simulés, avec une estimation ratée pour l'exemple.
  let planningMs: number | undefined;
  let executionMs: number | undefined;
  if (analyze) {
    let first = true;
    const measure = (node: PlanNode): number => {
      const childMs = (node.children ?? []).reduce((sum, c) => sum + measure(c), 0);
      const factor = first && node.loops ? 40 : 0.7 + rand() * 0.6;
      if (first && node.loops) first = false;
      node.actualRows = Math.round((node.rows ?? 1) * factor);
      const own =
        ((node.cost ?? 1) - (node.children ?? []).reduce((s, c) => s + (c.cost ?? 0), 0)) * 0.004;
      node.actualMs =
        Math.round((childMs + Math.max(0.01, own) * (0.8 + rand() * 0.5)) * 1000) / 1000;
      return node.actualMs;
    };
    executionMs = measure(top);
    if (provider in STATISTICS) readBlocks(top);
    planningMs = Math.round((0.1 + rand() * 0.6) * 1000) / 1000;
  }
  const format =
    provider === 'sql-server'
      ? 'xml'
      : provider === 'oracle' || provider === 'mysql'
        ? 'text'
        : 'json';
  return finish({
    root: top,
    raw,
    format,
    analyzed: analyze,
    planningMs,
    executionMs,
    statistics: analyze ? STATISTICS[provider]?.(top) : undefined,
  });
}

/** Lectures simulées : une dizaine de lignes par bloc, cumulées jusqu'à la racine. */
function readBlocks(node: PlanNode): PlanBuffers {
  const own = node.object ? Math.ceil(((node.actualRows ?? 1) * (node.loops ?? 1)) / 12) + 2 : 0;
  const sum = { logical: own, physical: node.loops ? 0 : Math.floor(own / 9) };
  for (const child of node.children ?? []) {
    const below = readBlocks(child);
    sum.logical += below.logical;
    sum.physical += below.physical;
  }
  node.buffers = sum;
  return sum;
}

/** Mesures simulées, celles que le moteur relève sur chaque base (`plan.rs`). */
const STATISTICS: Partial<Record<Provider, (root: PlanNode) => PlanStat[]>> = {
  postgres: (root) => [
    { kind: 'logical-reads', value: root.buffers!.logical },
    { kind: 'physical-reads', value: root.buffers!.physical },
    ...sortMemory(root),
  ],
  'sql-server': (root) => [
    { kind: 'logical-reads', value: root.buffers!.logical },
    { kind: 'physical-reads', value: root.buffers!.physical },
    ...sortMemory(root),
    ...sortMemory(root).map((s) => ({ kind: 'granted-memory' as const, value: s.value * 8 })),
    { kind: 'cpu-time', value: (root.actualMs ?? 0) * 0.9 },
  ],
  oracle: (root) => [
    { kind: 'consistent-gets', value: root.buffers!.logical },
    { kind: 'physical-reads', value: root.buffers!.physical },
    { kind: 'recursive-calls', value: 6 },
    ...sortMemory(root),
  ],
};

/** Mémoire des tris et regroupements : une centaine d'octets par ligne reçue. */
function sortMemory(root: PlanNode): PlanStat[] {
  const rows = (node: PlanNode): number =>
    (node.children ?? []).reduce(
      (sum, child) =>
        sum + rows(child) + (/sort|group|aggregat/i.test(node.operation) ? (child.rows ?? 0) : 0),
      0,
    );
  const value = rows(root) * 96;
  return value ? [{ kind: 'work-memory', value }] : [];
}

function splitSqlite(detail: string): [string, string | undefined] {
  const m = /^(SCAN|SEARCH) (\S+)(?: AS \S+)?(.*)$/.exec(detail);
  if (!m || ['TABLE', 'SUBQUERY', 'CONSTANT'].includes(m[2])) return [detail, undefined];
  const index = /USING (?:COVERING )?INDEX (\S+)/.exec(m[3]);
  if (index) {
    return [
      `${m[1]}${m[3].replace(` ${index[1]}`, '')}`.replace(/\s+/g, ' '),
      `${m[2]} · ${index[1]}`,
    ];
  }
  return [`${m[1]}${m[3]}`.trim(), m[2]];
}

function seeded(seed: number) {
  let a = seed || 1;
  return () => {
    a = (a * 1103515245 + 12345) % 2147483648;
    return a / 2147483648;
  };
}

/* Analyse : même logique que plan::analyze (Rust). */

const HOTSPOT_SHARE = 0.3;
const MISESTIMATE_FACTOR = 10;
const FULL_SCAN_MIN_ROWS = 1000;

function finish(plan: Plan): Plan {
  let next = 0;
  const number = (node: PlanNode) => {
    node.id = next++;
    node.children?.forEach(number);
  };
  number(plan.root);
  const byTime = plan.root.actualMs !== undefined;
  const total = byTime ? plan.root.actualMs : plan.root.cost;
  const several = next > 1;
  const measure = (n: PlanNode) => (byTime ? n.actualMs : n.cost);
  const annotate = (node: PlanNode) => {
    const warnings: PlanWarning[] = [];
    const own = measure(node);
    if (total && own !== undefined) {
      const children = (node.children ?? []).reduce((s, c) => s + (measure(c) ?? 0), 0);
      node.share = Math.min(1, Math.max(0, own - children) / total);
      if (several && node.share >= HOTSPOT_SHARE)
        warnings.push({ kind: 'hotspot', value: node.share });
    }
    const op = node.operation.toLowerCase();
    const fullScan =
      op === 'seq scan' ||
      op.startsWith('table access full') ||
      op === 'clustered index scan' ||
      op === 'table scan' ||
      op === 'scan' ||
      (op.startsWith('scan ') && !op.includes('using'));
    const rows = node.actualRows ?? node.rows;
    if (fullScan && (rows === undefined || rows >= FULL_SCAN_MIN_ROWS))
      warnings.push({ kind: 'full-scan' });
    if (node.rows !== undefined && node.actualRows !== undefined) {
      const [low, high] =
        node.rows < node.actualRows
          ? [Math.max(1, node.rows), node.actualRows]
          : [Math.max(1, node.actualRows), node.rows];
      if (high / low >= MISESTIMATE_FACTOR && high >= 100)
        warnings.push({ kind: 'misestimate', value: Math.round(high / low) });
    }
    if (warnings.length) node.warnings = warnings;
    node.children?.forEach(annotate);
  };
  annotate(plan.root);
  return plan;
}
