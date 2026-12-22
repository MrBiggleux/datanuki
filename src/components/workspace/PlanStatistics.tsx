import { motion } from 'motion/react';
import { useMemo } from 'react';
import { useAnimations } from '../../hooks/useTheme';
import { useT } from '../../i18n';
import { formatCompact } from '../../lib/format';
import { formatStat, isWorrying, readsByObject } from '../../lib/planStats';
import type { Plan } from '../../lib/types';
import { percent } from './planParts';

/** Objets listés au plus : au-delà, leur part ne change rien au diagnostic. */
const MAX_OBJECTS = 6;

/**
 * Mesures d'une exécution sous le résumé du plan (lectures, mémoire, journal, processeur…), et
 * lectures par table quand la base les donne par opération.
 */
export function PlanStatistics({ plan }: { plan: Plan }) {
  const t = useT();
  const animations = useAnimations();
  const reads = useMemo(() => readsByObject(plan).slice(0, MAX_OBJECTS), [plan]);
  return (
    <motion.div
      className="plan-statistics"
      initial={animations ? { opacity: 0, y: -4 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.16 }}
    >
      <dl className="plan-measures" aria-label={t('plan.statistics.title')}>
        {plan.statistics?.map(({ kind, value }) => (
          <div
            key={kind}
            className={`plan-measure${isWorrying(kind, value) ? ' worrying' : ''}`}
            title={t(`plan.statistics.hints.${kind}`)}
          >
            <dt>{t(`plan.statistics.names.${kind}`)}</dt>
            <dd className="mono">{formatStat(kind, value)}</dd>
          </div>
        ))}
      </dl>
      {reads.length > 0 && (
        <div className="plan-reads" title={t('plan.statistics.byObjectHint')}>
          <div className="plan-reads-title">{t('plan.statistics.byObject')}</div>
          {reads.map((r) => (
            <div
              key={r.object}
              className="plan-read"
              title={`${r.object}\n${t('plan.buffersValue', {
                logical: formatCompact(r.logical),
                physical: formatCompact(r.physical),
              })}`}
            >
              <span className="plan-object mono ellipsis">{r.object}</span>
              <span className="plan-read-bar">
                <span style={{ width: percent(r.share).replace(' ', '') }} />
              </span>
              <span className="mono">{formatCompact(r.logical)}</span>
            </div>
          ))}
        </div>
      )}
    </motion.div>
  );
}
