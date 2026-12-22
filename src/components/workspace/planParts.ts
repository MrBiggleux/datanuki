import {
  ArrowDownAZ,
  ArrowUpDown,
  Circle,
  Filter,
  Flame,
  Gauge,
  HardDrive,
  Merge,
  Network,
  Sigma,
  Table2,
  type LucideIcon,
} from 'lucide-react';
import type { Translate } from '../../i18n';
import type { PlanNode, WarningKind } from '../../lib/types';

/** Icône d'une opération selon sa famille (parcours, index, jointure, tri, agrégat…). */
export function operationIcon(operation: string): LucideIcon {
  const op = operation.toLowerCase();
  if (/join|nested|merge|hash match \(inner/.test(op)) return Merge;
  if (/index|seek|search|unique scan|range scan/.test(op)) return ArrowDownAZ;
  if (/scan|table access|full/.test(op)) return Table2;
  if (/sort|order by/.test(op)) return ArrowUpDown;
  if (/aggregate|group|count|hash match/.test(op)) return Sigma;
  if (/statement|select|insert|update|delete|query plan/.test(op)) return Network;
  return Circle;
}

export const WARNING_ICONS: Record<WarningKind, LucideIcon> = {
  'full-scan': Table2,
  hotspot: Flame,
  misestimate: Gauge,
  spill: HardDrive,
  'non-selective': Filter,
};

export const percent = (value: number) => `${Math.round(value * 100)} %`;

/** Phrase de conseil pour un point d'attention. */
export function advice(t: Translate, node: PlanNode, kind: WarningKind, value?: number) {
  return t(`plan.advice.${kind}`, {
    object: node.object ?? node.operation,
    operation: node.operation,
    share: percent(value ?? node.share ?? 0),
    value: value ?? 0,
  });
}

/** Chaleur d'une opération selon sa part du total. */
export const heatOf = (share = 0) => (share >= 0.3 ? 'hot' : share >= 0.1 ? 'warm' : '');
