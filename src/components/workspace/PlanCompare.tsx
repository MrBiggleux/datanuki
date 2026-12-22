import { ArrowDown, ArrowRight, ArrowUp, Equal, X } from 'lucide-react';
import { useMemo } from 'react';
import { useT } from '../../i18n';
import { formatCompact, formatDuration, relativeTime } from '../../lib/format';
import {
  compareOperations,
  planSummary,
  planVerdict,
  relativeChange,
  type PlanSummary,
} from '../../lib/planCompare';
import { compareStats, formatStat } from '../../lib/planStats';
import type { PlanRecord } from '../../store/results';

/** Écart affiché : flèche et pourcentage, vert quand la valeur baisse (moins, c'est mieux). */
function Delta({ before, after }: { before?: number; after?: number }) {
  const change = relativeChange(before, after);
  if (change === undefined) return null;
  if (Math.abs(change) < 0.01)
    return (
      <span className="plan-delta same">
        <Equal size={11} />
      </span>
    );
  const Icon = change < 0 ? ArrowDown : ArrowUp;
  return (
    <span className={`plan-delta ${change < 0 ? 'better' : 'worse'}`}>
      <Icon size={11} />
      {Math.abs(Math.round(change * 100))} %
    </span>
  );
}

type Metric = {
  key: 'execution' | 'cost' | 'rows' | 'logical' | 'physical' | 'fullScans' | 'warnings' | 'nodes';
  value: (s: PlanSummary) => number | undefined;
  format: (n: number) => string;
};

const METRICS: Metric[] = [
  { key: 'execution', value: (s) => s.ms, format: formatDuration },
  { key: 'cost', value: (s) => s.cost, format: (n) => formatCompact(n) },
  { key: 'rows', value: (s) => s.rows, format: (n) => formatCompact(n) },
  { key: 'logical', value: (s) => s.logical, format: (n) => formatCompact(n) },
  { key: 'physical', value: (s) => s.physical, format: (n) => formatCompact(n) },
  { key: 'fullScans', value: (s) => s.fullScans, format: String },
  { key: 'warnings', value: (s) => s.warnings, format: String },
  { key: 'nodes', value: (s) => s.nodes, format: String },
];

/**
 * Deux plans de la feuille côte à côte : chiffres d'ensemble (avant → après, écart), verdict,
 * puis les opérations apparues, disparues ou changées (`lib/planCompare.ts`).
 */
export function PlanCompare({
  before,
  after,
  onClose,
}: {
  before: PlanRecord;
  after: PlanRecord;
  onClose: () => void;
}) {
  const t = useT();
  const a = useMemo(() => planSummary(before.plan), [before]);
  const b = useMemo(() => planSummary(after.plan), [after]);
  const verdict = planVerdict(a, b);
  const stats = useMemo(() => compareStats(before.plan, after.plan), [before, after]);
  // Mesures connues : les lectures y figurent sous leur nom, inutile de les répéter.
  const metrics = METRICS.filter(
    (m) => !stats.length || (m.key !== 'logical' && m.key !== 'physical'),
  );
  const changes = useMemo(
    () => compareOperations(before.plan, after.plan).filter((c) => c.status !== 'same'),
    [before, after],
  );
  const sameSql = before.sql.trim() === after.sql.trim();
  const now = after.at;
  return (
    <div className="plan-compare">
      <div className="plan-compare-head">
        <strong>{t('plan.compare.title')}</strong>
        <span className={`plan-verdict ${verdict}`}>{t(`plan.compare.verdict.${verdict}`)}</span>
        <span className="grow" />
        <button
          type="button"
          className="icon-btn small"
          title={t('plan.compare.close')}
          aria-label={t('plan.compare.close')}
          onClick={onClose}
        >
          <X size={14} />
        </button>
      </div>
      <div className="plan-compare-plans">
        <div title={before.sql}>
          <span className="faint">{t('plan.compare.before')}</span>{' '}
          {t(before.plan.analyzed ? 'plan.actual' : 'plan.estimated')} ·{' '}
          {relativeTime(before.at, now)}
        </div>
        <ArrowRight size={13} className="faint" />
        <div title={after.sql}>
          <span className="faint">{t('plan.compare.after')}</span>{' '}
          {t(after.plan.analyzed ? 'plan.actual' : 'plan.estimated')}
        </div>
        {!sameSql && <span className="badge">{t('plan.compare.otherSql')}</span>}
      </div>
      <table className="plan-compare-table">
        <tbody>
          {metrics.map((m) => {
            const x = m.value(a);
            const y = m.value(b);
            if (x === undefined && y === undefined) return null;
            return (
              <tr key={m.key}>
                <th>{t(`plan.compare.metrics.${m.key}`)}</th>
                <td className="mono">{x !== undefined ? m.format(x) : '—'}</td>
                <td className="mono">{y !== undefined ? m.format(y) : '—'}</td>
                <td>
                  <Delta before={x} after={y} />
                </td>
              </tr>
            );
          })}
          {stats.map((s) => (
            <tr key={s.kind} title={t(`plan.statistics.hints.${s.kind}`)}>
              <th>{t(`plan.statistics.names.${s.kind}`)}</th>
              <td className="mono">
                {s.before !== undefined ? formatStat(s.kind, s.before) : '—'}
              </td>
              <td className="mono">{s.after !== undefined ? formatStat(s.kind, s.after) : '—'}</td>
              <td>
                <Delta before={s.before} after={s.after} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {a.ms === undefined || b.ms === undefined ? (
        <p className="faint plan-compare-note">
          {t(
            a.cost === undefined || b.cost === undefined
              ? 'plan.compare.scansOnly'
              : 'plan.compare.costOnly',
          )}
        </p>
      ) : null}
      <div className="plan-compare-ops">
        <div className="designer-section-title">{t('plan.compare.operations')}</div>
        {changes.length === 0 ? (
          <p className="faint">{t('plan.compare.noChange')}</p>
        ) : (
          <ul>
            {changes.map((c, i) => (
              <li key={`${c.key}-${i}`} className={`plan-op-change ${c.status}`}>
                <span className="plan-op-status">{t(`plan.compare.status.${c.status}`)}</span>
                <span className="plan-operation">{c.operation}</span>
                {c.object && <span className="plan-object mono">{c.object}</span>}
                {c.status === 'changed' && (
                  <span className="faint mono plan-op-numbers">
                    {t('plan.columns.cost')} {formatCompact(c.before?.cost)} →{' '}
                    {formatCompact(c.after?.cost)}
                    {c.before?.actualMs !== undefined && c.after?.actualMs !== undefined && (
                      <>
                        {' · '}
                        {formatDuration(c.before.actualMs)} → {formatDuration(c.after.actualMs)}
                      </>
                    )}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
