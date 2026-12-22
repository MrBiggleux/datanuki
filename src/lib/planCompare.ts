// Comparaison de deux plans d'exécution de la même requête (avant / après un index, une
// réécriture, des statistiques recalculées) : chiffres d'ensemble, puis opérations rapprochées
// par leur nature et leur objet (`TABLE ACCESS FULL` de ORDERS…), apparues, disparues ou
// changées. Sans état, testé (`planCompare.test.ts`) ; vue : `PlanCompare.tsx`.

import type { Plan, PlanNode } from './types';

/** Chiffres d'ensemble d'un plan. */
export interface PlanSummary {
  cost?: number;
  /** Temps réel (plan réel) : exécution, sinon le nœud racine. */
  ms?: number;
  rows?: number;
  nodes: number;
  /** Parcours complets signalés. */
  fullScans: number;
  /** Points d'attention, tous genres confondus. */
  warnings: number;
  /** Lectures logiques et physiques (plan réel, quand la base les donne). */
  logical?: number;
  physical?: number;
}

export function allPlanNodes(node: PlanNode, out: PlanNode[] = []): PlanNode[] {
  out.push(node);
  for (const child of node.children ?? []) allPlanNodes(child, out);
  return out;
}

export function planSummary(plan: Plan): PlanSummary {
  const nodes = allPlanNodes(plan.root);
  const warnings = nodes.flatMap((n) => n.warnings ?? []);
  return {
    cost: plan.root.cost,
    ms: plan.executionMs ?? plan.root.actualMs,
    rows: plan.root.actualRows ?? plan.root.rows,
    nodes: nodes.length,
    fullScans: warnings.filter((w) => w.kind === 'full-scan').length,
    warnings: warnings.length,
    logical: plan.root.buffers?.logical,
    physical: plan.root.buffers?.physical,
  };
}

/** Écart relatif d'une valeur (`after` par rapport à `before`), `undefined` sans les deux. */
export function relativeChange(before?: number, after?: number): number | undefined {
  if (before === undefined || after === undefined) return undefined;
  if (before === 0) return after === 0 ? 0 : undefined;
  return (after - before) / before;
}

/**
 * Verdict d'ensemble : d'après le temps réel quand les deux plans l'ont, sinon d'après le coût
 * estimé (écart de moins de 5 % : équivalents) ; sans l'un ni l'autre (SQLite), d'après le
 * nombre de parcours complets.
 */
export function planVerdict(before: PlanSummary, after: PlanSummary): 'better' | 'worse' | 'same' {
  const change =
    before.ms !== undefined && after.ms !== undefined
      ? relativeChange(before.ms, after.ms)
      : relativeChange(before.cost, after.cost);
  if (change === undefined) {
    if (before.cost !== undefined && after.cost !== undefined) return 'same';
    if (after.fullScans === before.fullScans) return 'same';
    return after.fullScans < before.fullScans ? 'better' : 'worse';
  }
  if (Math.abs(change) < 0.05) return 'same';
  return change < 0 ? 'better' : 'worse';
}

/** Opération rapprochée entre les deux plans. */
export interface OperationChange {
  key: string;
  operation: string;
  object?: string;
  before?: PlanNode;
  after?: PlanNode;
  status: 'added' | 'removed' | 'changed' | 'same';
}

/** Nature de l'opération, sans les détails propres au plan (coûts entre parenthèses…). */
const opKey = (node: PlanNode) =>
  `${node.operation.trim().toLowerCase()}|${(node.object ?? '').trim().toLowerCase()}`;

/** Changement notable d'un nœud : coût ou temps à ±20 %, ou lignes à ±50 %. */
function changed(a: PlanNode, b: PlanNode): boolean {
  const notable = (x?: number, y?: number, limit = 0.2) => {
    const c = relativeChange(x, y);
    return c !== undefined && Math.abs(c) >= limit;
  };
  return (
    notable(a.cost, b.cost) ||
    notable(a.actualMs, b.actualMs) ||
    notable(a.actualRows ?? a.rows, b.actualRows ?? b.rows, 0.5)
  );
}

/**
 * Opérations des deux plans rapprochées par nature et objet (dans l'ordre où elles
 * apparaissent : la n-ième d'une même clé avec la n-ième) ; celles de `after` d'abord dans
 * leur ordre, puis celles disparues.
 */
export function compareOperations(before: Plan, after: Plan): OperationChange[] {
  const pending = new Map<string, PlanNode[]>();
  for (const node of allPlanNodes(before.root)) {
    const key = opKey(node);
    pending.set(key, [...(pending.get(key) ?? []), node]);
  }
  const out: OperationChange[] = [];
  for (const node of allPlanNodes(after.root)) {
    const key = opKey(node);
    const match = pending.get(key)?.shift();
    out.push({
      key,
      operation: node.operation,
      object: node.object,
      before: match,
      after: node,
      status: !match ? 'added' : changed(match, node) ? 'changed' : 'same',
    });
  }
  for (const [key, nodes] of pending)
    for (const node of nodes)
      out.push({
        key,
        operation: node.operation,
        object: node.object,
        before: node,
        status: 'removed',
      });
  return out;
}
