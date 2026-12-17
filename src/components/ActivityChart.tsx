import { AnimatePresence, motion } from 'motion/react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useT } from '../i18n';
import {
  ACTIVITY_FAMILIES,
  FAMILY_COLORS,
  activeCount,
  sampleNear,
  stackedAreas,
  type ActivitySample,
} from '../lib/activityChart';
import { useActivityHistory } from '../store/activityHistory';
import { Segmented } from './ui';

/** Hauteur du tracé (px). */
const HEIGHT = 96;
/** Fenêtres proposées (minutes). */
const WINDOWS = ['5', '15'] as const;
type Span = (typeof WINDOWS)[number];

const EMPTY: ActivitySample[] = [];

/**
 * Sessions actives d'une connexion, en direct : bandes empilées par famille (processeur, disque,
 * validations, réseau, autres attentes, verrous), une lecture toutes les `refreshMs` pendant que
 * le panneau est ouvert ; survol : le détail d'un instant.
 */
export function ActivityChart({
  connectionId,
  refreshMs,
}: {
  connectionId: string;
  refreshMs: number;
}) {
  const t = useT();
  const locale = useLocale();
  const samples = useActivityHistory((s) => s.samples[connectionId] ?? EMPTY);
  const [span, setSpan] = useState<Span>('5');
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hoverAt, setHoverAt] = useState<number | null>(null);
  // Astuce React : largeur mesurée avant l'affichage (useLayoutEffect), puis suivie par un
  // ResizeObserver défait au démontage ; le tracé est en pixels réels, sans déformation.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const last = samples[samples.length - 1];
  const to = last?.at ?? 0;
  const from = to - Number(span) * 60_000;
  const gapMs = refreshMs * 2.5;
  // Astuce React : le tracé n'est recalculé qu'avec de nouveaux points ou une autre taille,
  // pas au survol.
  const { areas, max } = useMemo(
    () => stackedAreas(samples, { from, to, width, height: HEIGHT, gapMs }),
    [samples, from, to, width, gapMs],
  );
  const hovered = hoverAt === null ? null : sampleNear(samples, hoverAt, gapMs);
  const shown = hovered ?? last;
  const x = (at: number) => (width * (at - from)) / Math.max(1, to - from);
  const time = (at: number) =>
    new Date(at).toLocaleTimeString(locale, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setHoverAt(from + ((e.clientX - rect.left) / Math.max(1, rect.width)) * (to - from));
  };

  return (
    <section className="activity-chart" aria-label={t('activity.chart.title')}>
      <div className="activity-chart-head">
        <strong>{t('activity.chart.title')}</strong>
        {shown && (
          <span className="faint">
            {[
              t('activity.chart.active', { count: activeCount(shown) }),
              shown.blocked > 0 && t('activity.chart.blocked', { count: shown.blocked }),
              t('activity.chart.sessions', { count: shown.sessions }),
            ]
              .filter(Boolean)
              .join(' · ')}
            {hovered && ` — ${time(hovered.at)}`}
          </span>
        )}
        <span className="grow" />
        <Segmented
          value={span}
          options={WINDOWS.map((w) => ({
            value: w,
            label: t('activity.chart.minutes', { count: Number(w) }),
          }))}
          onChange={setSpan}
        />
      </div>
      <div className="activity-chart-body">
        <div className="activity-chart-axis faint" aria-hidden>
          <span>{max}</span>
          <span>{Number.isInteger(max / 2) ? max / 2 : ''}</span>
          <span>0</span>
        </div>
        <div
          ref={box}
          className="activity-chart-plot"
          onPointerMove={onMove}
          onPointerLeave={() => setHoverAt(null)}
        >
          {width > 0 && (
            <svg width={width} height={HEIGHT} role="img" aria-label={t('activity.chart.title')}>
              {[0, 0.5, 1].map((r) => (
                <line
                  key={r}
                  className="activity-chart-grid"
                  x1={0}
                  x2={width}
                  y1={Math.round(HEIGHT * r) + 0.5}
                  y2={Math.round(HEIGHT * r) + 0.5}
                />
              ))}
              {areas.map((a) => (
                <path
                  key={a.family}
                  d={a.path}
                  fill={FAMILY_COLORS[a.family]}
                  className="activity-chart-area"
                />
              ))}
              {hovered && (
                <line
                  className="activity-chart-cursor"
                  x1={Math.round(x(hovered.at)) + 0.5}
                  x2={Math.round(x(hovered.at)) + 0.5}
                  y1={0}
                  y2={HEIGHT}
                />
              )}
            </svg>
          )}
          <AnimatePresence>
            {samples.length < 2 && (
              <motion.p
                className="activity-chart-wait faint"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
              >
                {t('activity.chart.waiting', { seconds: refreshMs / 1000 })}
              </motion.p>
            )}
          </AnimatePresence>
        </div>
      </div>
      <ul className="activity-chart-legend">
        {ACTIVITY_FAMILIES.map((f) => (
          <li key={f} className={shown?.counts[f] ? '' : 'faint'}>
            <span className="activity-chart-swatch" style={{ background: FAMILY_COLORS[f] }} />
            {t(`activity.chart.families.${f}`)}
            <span className="mono">{shown?.counts[f] ?? 0}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
