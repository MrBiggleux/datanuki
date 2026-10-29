import { motion } from 'motion/react';
import { Activity, Database, Gauge, Plug, Trophy } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { currentLocale, useT } from '../../i18n';
import { usageSummary, type ConnectionUsage } from '../../lib/connectionList';
import { connectionTarget, formatCompact, formatDuration } from '../../lib/format';
import type { SavedConnection } from '../../lib/types';
import { useTabs } from '../../store/tabs';
import { useAnimations } from '../../hooks/useTheme';
import { ProviderBadge } from '../objectIcons';

/**
 * Statistiques de la vue liste, sur les connexions affichées (filtre compris) : bases
 * utilisées, activité, instructions exécutées, durée moyenne, connexion la plus utilisée.
 * Compteurs gardés sur ce poste (rien n'est envoyé).
 */
export function HomeStats({
  connections,
  usage,
  lastUsed,
}: {
  connections: SavedConnection[];
  usage: Record<string, ConnectionUsage>;
  lastUsed: Record<string, number>;
}) {
  const t = useT();
  const summary = useMemo(
    () => usageSummary(connections, usage, lastUsed),
    [connections, usage, lastUsed],
  );
  const percent = (value: number) =>
    value.toLocaleString(currentLocale(), { style: 'percent', maximumFractionDigits: 1 });

  return (
    <div className="home-stats">
      <StatCard index={0} icon={<Database size={15} />} label={t('home.stats.connections')}>
        <strong>{summary.total}</strong>
        {/* Répartition par base : une barre empilée, une légende sous elle. */}
        <div className="stat-bar" aria-hidden>
          {summary.providers.map(({ provider, count }, i) => (
            <span
              key={provider}
              style={{ flexGrow: count, background: `var(--lane-${i % 10})` }}
              title={`${t(`common.providers.${provider}`)} : ${count}`}
            />
          ))}
        </div>
        <div className="stat-legend">
          {summary.providers.map(({ provider, count }, i) => (
            <span key={provider} title={t(`common.providers.${provider}`)}>
              <span className="stat-swatch" style={{ background: `var(--lane-${i % 10})` }} />
              <ProviderBadge provider={provider} size={14} />
              {count}
            </span>
          ))}
        </div>
      </StatCard>
      <StatCard index={1} icon={<Plug size={15} />} label={t('home.stats.active')}>
        <strong>
          {summary.activeWeek}
          <small> {t('home.stats.of', { total: summary.total })}</small>
        </strong>
        <span className="faint">
          {summary.dormant
            ? t('home.stats.dormant', { count: summary.dormant })
            : t('home.stats.noDormant')}
        </span>
      </StatCard>
      <StatCard index={2} icon={<Activity size={15} />} label={t('home.stats.queries')}>
        <strong>{formatCompact(summary.queries)}</strong>
        <span className={summary.errors ? 'stat-errors' : 'faint'}>
          {summary.errors
            ? t('home.stats.errors', {
                count: summary.errors,
                rate: percent(summary.errors / summary.queries),
              })
            : t('home.stats.noErrors')}
        </span>
      </StatCard>
      <StatCard index={3} icon={<Gauge size={15} />} label={t('home.stats.average')}>
        <strong>{summary.averageMs === null ? '—' : formatDuration(summary.averageMs)}</strong>
        <span className="faint">{t('home.stats.perStatement')}</span>
      </StatCard>
      <StatCard index={4} icon={<Trophy size={15} />} label={t('home.stats.top')}>
        {summary.top ? (
          <>
            <button
              type="button"
              className="stat-top ellipsis"
              title={t('home.open')}
              onClick={() => useTabs.getState().open(summary.top!.id)}
            >
              <ProviderBadge provider={summary.top.provider} size={16} />
              <span className="ellipsis">{summary.top.name}</span>
            </button>
            <span className="faint mono ellipsis">{connectionTarget(summary.top)}</span>
          </>
        ) : (
          <>
            <strong>—</strong>
            <span className="faint">{t('home.stats.noUse')}</span>
          </>
        )}
      </StatCard>
    </div>
  );
}

function StatCard({
  index,
  icon,
  label,
  children,
}: {
  index: number;
  icon: ReactNode;
  label: string;
  children: ReactNode;
}) {
  const animations = useAnimations();
  return (
    <motion.div
      className="stat-card"
      initial={animations ? { opacity: 0, y: 6 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.04, duration: 0.18 }}
    >
      <span className="stat-label">
        {icon} {label}
      </span>
      {children}
    </motion.div>
  );
}
