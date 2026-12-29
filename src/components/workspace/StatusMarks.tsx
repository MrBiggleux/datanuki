import {
  Ban,
  CircleAlert,
  CircleCheck,
  CirclePlay,
  CircleX,
  ClockAlert,
  PowerOff,
  ShieldQuestionMark,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import { useT } from '../../i18n';
import type { ObjectStatus, StatusChoice } from '../../lib/objectState';

/** Icône de chaque état : la forme suffit à les distinguer, la couleur dit la gravité. */
const ICONS: Record<StatusChoice, LucideIcon> = {
  error: CircleAlert,
  invalid: TriangleAlert,
  unusable: Ban,
  disabled: PowerOff,
  'not-validated': ShieldQuestionMark,
  stale: ClockAlert,
  running: CirclePlay,
  failed: CircleX,
  normal: CircleCheck,
};

export function StatusIcon({ status, size = 12 }: { status: StatusChoice; size?: number }) {
  const Icon = ICONS[status];
  return <Icon size={size} className={`status-icon is-${status}`} aria-hidden />;
}

/** États d'un objet de l'arborescence, chacun expliqué dans son infobulle. */
export function StatusMarks({ statuses }: { statuses: ObjectStatus[] }) {
  const t = useT();
  return statuses.map((status) => (
    <span
      key={status}
      className="tree-state"
      role="img"
      aria-label={t(`objectState.names.${status}`)}
      title={`${t(`objectState.names.${status}`)} — ${t(`objectState.hints.${status}`)}`}
    >
      <StatusIcon status={status} />
    </span>
  ));
}
