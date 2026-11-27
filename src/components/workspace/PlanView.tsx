import { motion } from 'motion/react';
import {
  ArrowDownAZ,
  ArrowUpDown,
  CheckCircle2,
  ChevronRight,
  Circle,
  Copy,
  FileCode2,
  Filter,
  Flame,
  GitCompareArrows,
  Lightbulb,
  Gauge,
  HardDrive,
  Merge,
  Network,
  Sigma,
  Table2,
  Timer,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import { useMemo, useState, type CSSProperties } from 'react';
import { useT, type Translate } from '../../i18n';
import { shortcutText } from '../../lib/shortcuts';
import { formatCompact, formatDuration, relativeTime } from '../../lib/format';
import { planIndexSuggestions } from '../../lib/indexAdvice';
import type { Plan, PlanNode, Provider, WarningKind } from '../../lib/types';
import type { PlanRecord, PlanState } from '../../store/results';
import { useTabs } from '../../store/tabs';
import { openMenuBelow } from '../Menu';
import { PlanCompare } from './PlanCompare';
import { errorText, notify } from '../../store/toasts';
import { useAnimations } from '../../hooks/useTheme';
import { Empty, Spinner } from '../ui';

/** Icône d'une opération selon sa famille (parcours, index, jointure, tri, agrégat…). */
function operationIcon(operation: string): LucideIcon {
  const op = operation.toLowerCase();
  if (/join|nested|merge|hash match \(inner/.test(op)) return Merge;
  if (/index|seek|search|unique scan|range scan/.test(op)) return ArrowDownAZ;
  if (/scan|table access|full/.test(op)) return Table2;
  if (/sort|order by/.test(op)) return ArrowUpDown;
  if (/aggregate|group|count|hash match/.test(op)) return Sigma;
  if (/statement|select|insert|update|delete|query plan/.test(op)) return Network;
  return Circle;
}

const WARNING_ICONS: Record<WarningKind, LucideIcon> = {
  'full-scan': Table2,
  hotspot: Flame,
  misestimate: Gauge,
  spill: HardDrive,
  'non-selective': Filter,
};

interface FlatNode {
  node: PlanNode;
  depth: number;
  hasChildren: boolean;
}

function flatten(node: PlanNode, collapsed: Set<number>, depth = 0, out: FlatNode[] = []) {
  const children = node.children ?? [];
  out.push({ node, depth, hasChildren: children.length > 0 });
  if (!collapsed.has(node.id))
    for (const child of children) flatten(child, collapsed, depth + 1, out);
  return out;
}

function allNodes(node: PlanNode, out: PlanNode[] = []) {
  out.push(node);
  for (const child of node.children ?? []) allNodes(child, out);
  return out;
}

const percent = (value: number) => `${Math.round(value * 100)} %`;

/** Phrase de conseil pour un point d'attention. */
function advice(t: Translate, node: PlanNode, kind: WarningKind, value?: number) {
  return t(`plan.advice.${kind}`, {
    object: node.object ?? node.operation,
    operation: node.operation,
    share: percent(value ?? node.share ?? 0),
    value: value ?? 0,
  });
}

/** Contexte de la feuille : historique des plans, base (index suggérés), onglet (scripts). */
export interface PlanContext {
  plans?: PlanRecord[];
  tabId?: string;
  provider?: Provider;
  defaultSchema?: string;
}

export function PlanView({ state, context = {} }: { state?: PlanState; context?: PlanContext }) {
  const t = useT();
  if (!state)
    return (
      <Empty
        icon={<Network size={28} />}
        title={t('plan.empty', { keys: shortcutText('explain', t) })}
      />
    );
  if (state.status === 'loading')
    return (
      <Empty icon={<Spinner size={22} />} title={t('plan.loading')}>
        <code className="plan-sql">{state.sql.slice(0, 200)}</code>
      </Empty>
    );
  if (state.status === 'error' || !state.plan)
    return (
      <div className="run-error">
        <TriangleAlert size={16} />
        <pre>{errorText(state.error)}</pre>
      </div>
    );
  const current = context.plans?.find((p) => p.id === state.id);
  return (
    <PlanDetails
      key={state.id}
      plan={state.plan}
      wantedActual={state.analyze}
      current={current}
      context={context}
    />
  );
}

function PlanDetails({
  plan,
  wantedActual,
  current,
  context,
}: {
  plan: Plan;
  wantedActual: boolean;
  current?: PlanRecord;
  context: PlanContext;
}) {
  const t = useT();
  const animations = useAnimations();
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());
  const [showRaw, setShowRaw] = useState(false);
  // Plan de l'historique comparé à celui affiché (« Comparer avec… »).
  const [compareId, setCompareId] = useState<number | null>(null);
  const others = (context.plans ?? []).filter((p) => p.id !== current?.id);
  const baseline = others.find((p) => p.id === compareId);
  const suggestions = useMemo(
    () =>
      context.provider
        ? planIndexSuggestions(plan, context.provider, context.defaultSchema ?? '', current?.sql)
        : [],
    [plan, context.provider, context.defaultSchema, current?.sql],
  );
  const withBuffers = useMemo(() => allNodes(plan.root).some((n) => n.buffers), [plan]);
  const openScripts = () => {
    if (!context.tabId) return;
    useTabs.getState().addSheet(context.tabId, {
      title: t('plan.indexes.sheetTitle'),
      sql: `-- ${t('plan.indexes.scriptNote')}\n${suggestions.map((s) => s.script).join('\n')}\n`,
    });
  };
  const nodes = useMemo(() => allNodes(plan.root), [plan]);
  const rows = useMemo(() => flatten(plan.root, collapsed), [plan, collapsed]);
  const issues = nodes.flatMap((node) => (node.warnings ?? []).map((w) => ({ node, warning: w })));
  const rootCost = plan.root.cost;
  const rootTime = plan.root.actualMs;

  const toggle = (id: number) =>
    setCollapsed((c) => {
      const next = new Set(c);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="plan-view">
      <div className="plan-summary">
        <div className={`plan-chip ${plan.analyzed ? 'actual' : ''}`}>
          {plan.analyzed ? <Timer size={14} /> : <Gauge size={14} />}
          {plan.analyzed ? t('plan.actual') : t('plan.estimated')}
        </div>
        {rootCost !== undefined && (
          <div className="plan-stat">
            <span>{t('plan.summary.cost')}</span>
            <strong className="mono">{formatCompact(rootCost)}</strong>
          </div>
        )}
        {plan.planningMs !== undefined && (
          <div className="plan-stat">
            <span>{t('plan.summary.planning')}</span>
            <strong className="mono">{formatDuration(plan.planningMs)}</strong>
          </div>
        )}
        {(plan.executionMs ?? rootTime) !== undefined && (
          <div className="plan-stat">
            <span>{t('plan.summary.execution')}</span>
            <strong className="mono">{formatDuration((plan.executionMs ?? rootTime)!)}</strong>
          </div>
        )}
        <div className="plan-stat">
          <span>{t('plan.summary.nodes', { count: nodes.length })}</span>
        </div>
        {plan.root.buffers && (
          <div className="plan-stat" title={t('plan.buffersHint')}>
            <span>{t('plan.summary.buffers')}</span>
            <strong className="mono">
              {formatCompact(plan.root.buffers.hit)}
              {plan.root.buffers.read > 0 && ` / ${formatCompact(plan.root.buffers.read)}`}
            </strong>
          </div>
        )}
        <span className="grow" />
        {current && others.length > 0 && (
          <button
            type="button"
            className={`btn small ghost${baseline ? ' active' : ''}`}
            title={t('plan.compare.hint')}
            onClick={(e) =>
              openMenuBelow(
                e.currentTarget,
                others.map((p) => ({
                  label: `${relativeTime(p.at, current.at)} · ${t(p.plan.analyzed ? 'plan.actual' : 'plan.estimated')} · ${p.sql.replace(/\s+/g, ' ').slice(0, 60)}`,
                  title: p.sql,
                  onClick: () => setCompareId(p.id),
                })),
              )
            }
          >
            <GitCompareArrows size={14} /> {t('plan.compare.button')}
          </button>
        )}
        <button
          type="button"
          className={`btn small ghost${showRaw ? ' active' : ''}`}
          onClick={() => setShowRaw(!showRaw)}
        >
          {t('plan.raw')}
        </button>
        <button
          type="button"
          className="icon-btn small"
          title={t('plan.copyRaw')}
          onClick={() => {
            void navigator.clipboard.writeText(plan.raw);
            notify.flash(t('common.copied', { what: t('plan.raw') }));
          }}
        >
          <Copy size={14} />
        </button>
      </div>

      {baseline && current && (
        <PlanCompare before={baseline} after={current} onClose={() => setCompareId(null)} />
      )}
      {wantedActual && !plan.analyzed && (
        <div className="plan-note">
          <Gauge size={13} />
          {t('plan.estimatedOnly')}
        </div>
      )}
      {issues.length > 0 ? (
        <ul className="plan-issues">
          {issues.map(({ node, warning }, i) => {
            const Icon = WARNING_ICONS[warning.kind];
            return (
              <motion.li
                key={`${node.id}-${warning.kind}`}
                className={`plan-issue ${warning.kind}`}
                initial={animations ? { opacity: 0, x: -6 } : false}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: i * 0.04 }}
              >
                <Icon size={14} />
                <span>{advice(t, node, warning.kind, warning.value)}</span>
              </motion.li>
            );
          })}
        </ul>
      ) : (
        <div className="plan-ok">{t('plan.summary.noIssue')}</div>
      )}
      {suggestions.length > 0 && (
        <div className="plan-indexes">
          <Lightbulb size={14} />
          <span className="plan-indexes-title">{t('plan.indexes.title')}</span>
          {suggestions.map((s) => (
            <span
              key={s.script}
              className="plan-index mono"
              title={`${t(s.source === 'database' ? 'plan.indexes.database' : 'plan.indexes.filter')}\n${s.script}`}
            >
              {s.table}({s.columns.join(', ')})
              {s.impact !== undefined && <span className="faint"> · {Math.round(s.impact)} %</span>}
            </span>
          ))}
          {context.tabId && (
            <button
              type="button"
              className="btn small ghost"
              title={t('plan.indexes.openHint')}
              onClick={openScripts}
            >
              <FileCode2 size={13} /> {t('plan.indexes.open')}
            </button>
          )}
        </div>
      )}

      {showRaw ? (
        <pre className="plan-raw">{plan.raw}</pre>
      ) : (
        <div
          className="plan-table"
          role="treegrid"
          style={
            {
              '--plan-cols': `minmax(320px, 1fr) 110px 100px${plan.analyzed ? ' 110px 110px' : ''}${withBuffers ? ' 100px' : ''} 64px`,
            } as CSSProperties
          }
        >
          <div className="plan-row plan-head">
            <span className="plan-op">{t('plan.columns.operation')}</span>
            <span className="plan-num">{t('plan.columns.cost')}</span>
            <span className="plan-num">{t('plan.columns.rows')}</span>
            {plan.analyzed && <span className="plan-num">{t('plan.columns.actualRows')}</span>}
            {plan.analyzed && <span className="plan-num">{t('plan.columns.time')}</span>}
            {withBuffers && (
              <span className="plan-num" title={t('plan.buffersHint')}>
                {t('plan.columns.buffers')}
              </span>
            )}
            <span className="plan-share">{t('plan.columns.share')}</span>
          </div>
          {rows.map(({ node, depth, hasChildren }, i) => {
            const Icon = operationIcon(node.operation);
            const share = node.share ?? 0;
            const heat = share >= 0.3 ? 'hot' : share >= 0.1 ? 'warm' : '';
            return (
              <motion.div
                key={node.id}
                className={`plan-row${node.warnings?.length ? ' flagged' : ''}`}
                initial={animations ? { opacity: 0, y: 4 } : false}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(i, 20) * 0.015, duration: 0.15 }}
              >
                <span className="plan-op" style={{ paddingLeft: 6 + depth * 18 }}>
                  {hasChildren ? (
                    <button type="button" className="plan-toggle" onClick={() => toggle(node.id)}>
                      <ChevronRight
                        size={13}
                        className={`tree-chevron${collapsed.has(node.id) ? '' : ' open'}`}
                      />
                    </button>
                  ) : (
                    <span className="tree-chevron-space" />
                  )}
                  <Icon size={14} className="plan-icon" />
                  <span className="plan-operation">{node.operation}</span>
                  {node.object && <span className="plan-object mono">{node.object}</span>}
                  {node.chosen && (
                    <span className="plan-chosen" title={t('plan.chosenHelp')}>
                      <CheckCircle2 size={11} />
                      {t('plan.chosen')}
                    </span>
                  )}
                  {node.warnings?.map((w) => {
                    const WarningIcon = WARNING_ICONS[w.kind];
                    return (
                      <span
                        key={w.kind}
                        className={`plan-warning ${w.kind}`}
                        title={advice(t, node, w.kind, w.value)}
                      >
                        <WarningIcon size={11} />
                        {t(`plan.warnings.${w.kind}`, { value: w.value ?? 0 })}
                      </span>
                    );
                  })}
                  {node.loops !== undefined && node.loops > 1 && (
                    <span className="plan-loops">{t('plan.loops', { count: node.loops })}</span>
                  )}
                  {node.details && node.details.length > 0 && (
                    <span className="plan-details mono" title={node.details.join('\n')}>
                      {node.details.join(' · ')}
                    </span>
                  )}
                </span>
                <span className="plan-num mono">
                  {formatCompact(node.cost)}
                  {rootCost !== undefined && node.cost !== undefined && (
                    <span className="plan-bar">
                      <span
                        style={{
                          width: `${Math.min(100, (node.cost / Math.max(rootCost, 1e-9)) * 100)}%`,
                        }}
                      />
                    </span>
                  )}
                </span>
                <span className="plan-num mono">{formatCompact(node.rows)}</span>
                {plan.analyzed && (
                  <span className="plan-num mono">{formatCompact(node.actualRows)}</span>
                )}
                {plan.analyzed && (
                  <span className="plan-num mono">
                    {node.actualMs !== undefined ? formatDuration(node.actualMs) : ''}
                    {rootTime !== undefined && node.actualMs !== undefined && (
                      <span className="plan-bar time">
                        <span
                          style={{
                            width: `${Math.min(100, (node.actualMs / Math.max(rootTime, 1e-9)) * 100)}%`,
                          }}
                        />
                      </span>
                    )}
                  </span>
                )}
                {withBuffers && (
                  <span
                    className="plan-num mono"
                    title={
                      node.buffers
                        ? t('plan.buffersValue', {
                            hit: formatCompact(node.buffers.hit),
                            read: formatCompact(node.buffers.read),
                          })
                        : undefined
                    }
                  >
                    {node.buffers ? formatCompact(node.buffers.hit) : ''}
                  </span>
                )}
                <span className={`plan-share ${heat}`}>
                  {node.share !== undefined ? percent(share) : ''}
                </span>
              </motion.div>
            );
          })}
        </div>
      )}
    </div>
  );
}
