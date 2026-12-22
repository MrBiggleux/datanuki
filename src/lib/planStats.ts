// Mesures d'une exécution (plan réel) : unités, mise en forme, et lectures par objet — ce que
// donnent l'autotrace d'Oracle et STATISTICS IO de SQL Server. Relevées par le moteur
// (`plan.rs`, `StatKind`). Sans état, testé (`planStats.test.ts`) ; vue : `PlanStatistics.tsx`.

import { currentLocale } from '../i18n';
import { formatBytes } from './checkup/model';
import { formatCompact, formatDuration } from './format';
import { allPlanNodes } from './planCompare';
import type { Plan, PlanBuffers, StatKind } from './types';

type StatUnit = 'count' | 'bytes' | 'ms';

const UNITS: Partial<Record<StatKind, StatUnit>> = {
  'bytes-read': 'bytes',
  'redo-size': 'bytes',
  'wal-size': 'bytes',
  'work-memory': 'bytes',
  'granted-memory': 'bytes',
  'peak-memory': 'bytes',
  'temp-space': 'bytes',
  'cpu-time': 'ms',
  'io-time': 'ms',
};

/** Mesures qui trahissent une requête à l'étroit en mémoire dès qu'elles ne sont pas nulles. */
const WORRYING = new Set<StatKind>([
  'temp-read',
  'temp-written',
  'temp-space',
  'sorts-disk',
  'sort-passes',
  'temp-disk-tables',
]);

export const isWorrying = (kind: StatKind, value: number) => value > 0 && WORRYING.has(kind);

export function formatStat(kind: StatKind, value: number, locale = currentLocale()): string {
  const unit = UNITS[kind] ?? 'count';
  if (unit === 'bytes') return formatBytes(locale, value);
  return unit === 'ms' ? formatDuration(value) : formatCompact(value);
}

/** Lectures d'une table ou d'un index, toutes ses opérations confondues. */
export interface ObjectReads {
  object: string;
  logical: number;
  physical: number;
  /** Part des lectures du plan (0 à 1). */
  share: number;
}

/**
 * Lectures par objet, les plus lourdes d'abord. Les compteurs d'un nœud comprennent ses
 * descendants : on retranche ceux de ses enfants. Un objet s'écrit `table · index` dans le plan :
 * ses accès sont réunis sous le nom de la table.
 */
export function readsByObject(plan: Plan): ObjectReads[] {
  const byObject = new Map<string, PlanBuffers>();
  let total = 0;
  for (const node of allPlanNodes(plan.root)) {
    if (!node.buffers) continue;
    let { logical, physical } = node.buffers;
    for (const child of node.children ?? []) {
      logical -= child.buffers?.logical ?? 0;
      physical -= child.buffers?.physical ?? 0;
    }
    logical = Math.max(0, logical);
    physical = Math.max(0, physical);
    total += logical;
    if (!node.object || logical === 0) continue;
    const object = node.object.split(' · ')[0];
    const sum = byObject.get(object) ?? { logical: 0, physical: 0 };
    byObject.set(object, {
      logical: sum.logical + logical,
      physical: sum.physical + physical,
    });
  }
  return [...byObject]
    .map(([object, reads]) => ({ object, ...reads, share: reads.logical / total }))
    .sort((a, b) => b.share - a.share);
}

/** Mesures des deux plans rapprochées par nature, dans l'ordre du plan le plus récent. */
export function compareStats(
  before: Plan,
  after: Plan,
): { kind: StatKind; before?: number; after?: number }[] {
  const a = new Map(before.statistics?.map((s) => [s.kind, s.value]));
  const b = new Map(after.statistics?.map((s) => [s.kind, s.value]));
  // Le moteur tait les mesures nulles : absente d'un plan mesuré, une mesure vaut zéro.
  const value = (stats: Map<StatKind, number>, kind: StatKind) =>
    stats.get(kind) ?? (stats.size ? 0 : undefined);
  return [...new Set([...b.keys(), ...a.keys()])].map((kind) => ({
    kind,
    before: value(a, kind),
    after: value(b, kind),
  }));
}
