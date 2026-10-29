import { useVirtualizer } from '@tanstack/react-virtual';
import { motion } from 'motion/react';
import { Copy, RefreshCw, Rows3, TriangleAlert } from 'lucide-react';
import { useRef } from 'react';
import { useT } from '../../i18n';
import { runData } from '../../lib/compareActions';
import type { ObjectDiff } from '../../lib/compare/diff';
import { formatDuration } from '../../lib/format';
import type { CellValue, RowDiff } from '../../lib/types';
import { useAnimations } from '../../hooks/useTheme';
import type { CompareState } from '../../store/compare';
import { errorText, notify } from '../../store/toasts';
import { Spinner } from '../ui';

const cell = (value: CellValue | undefined) =>
  value === null || value === undefined ? <span className="faint">NULL</span> : String(value);

/** Données d'une table présente des deux côtés : compteurs et lignes qui diffèrent. */
export function DataDetail({
  tabId,
  object,
  state,
}: {
  tabId: string;
  object: ObjectDiff;
  state: CompareState;
}) {
  const t = useT();
  const animations = useAnimations();
  const data = state.data[object.key];
  const busy = state.phase === 'reading' || state.phase === 'data';
  const run = (
    <button
      type="button"
      className="btn small"
      disabled={busy}
      onClick={() => void runData(tabId, [object.key])}
    >
      {data ? <RefreshCw size={14} /> : <Rows3 size={14} />}{' '}
      {data ? t('compare.data.rerun') : t('compare.data.runOne')}
    </button>
  );
  if (!data || data.status === 'pending')
    return (
      <div className="compare-data-empty">
        <Rows3 size={26} className="faint" />
        <p className="faint">{t('compare.data.hint')}</p>
        {run}
      </div>
    );
  if (data.status === 'running')
    return (
      <div className="compare-data-empty">
        <Spinner size={20} />
        <p>
          {t('compare.data.reading', {
            a: (data.progress?.rowsA ?? 0).toLocaleString(),
            b: (data.progress?.rowsB ?? 0).toLocaleString(),
          })}
        </p>
      </div>
    );
  if (data.status === 'skipped')
    return (
      <div className="compare-data-empty">
        <p className="faint">{t('compare.data.noColumns')}</p>
      </div>
    );
  if (data.status === 'error')
    return (
      <div className="compare-data-empty">
        <TriangleAlert size={22} className="compare-error-icon" />
        <p>{errorText(data.error)}</p>
        {data.plan && (
          // Requêtes envoyées à chaque base : de quoi comprendre l'erreur et la rejouer.
          <div className="compare-data-queries">
            {(
              [
                ['A', data.plan.sqlA],
                ['B', data.plan.sqlB],
              ] as const
            ).map(([side, sql]) => (
              <div key={side} className={`compare-data-query side-${side.toLowerCase()}`}>
                <div className="compare-data-query-head">
                  <strong>{t('compare.data.query', { side })}</strong>
                  <button
                    type="button"
                    className="icon-btn small"
                    title={t('common.copy')}
                    aria-label={t('common.copy')}
                    onClick={() => {
                      void navigator.clipboard.writeText(sql);
                      notify.flash(t('common.copied', { what: 'SQL' }));
                    }}
                  >
                    <Copy size={13} />
                  </button>
                </div>
                <pre className="mono">{sql}</pre>
              </div>
            ))}
          </div>
        )}
        {run}
      </div>
    );
  const diff = data.diff!;
  const plan = data.plan!;
  const stats: [string, number, string][] = [
    [t('compare.data.rowsA'), diff.rowsA, 'side-a'],
    [t('compare.data.rowsB'), diff.rowsB, 'side-b'],
    [t('compare.data.same'), diff.same, 'same'],
    [t('compare.data.changed'), diff.changed, 'changed'],
    [t('compare.data.onlyA'), diff.onlyA, 'only-a'],
    [t('compare.data.onlyB'), diff.onlyB, 'only-b'],
  ];
  return (
    <div className="compare-data">
      <div className="compare-stats">
        {stats.map(([label, value, kind], i) => (
          <motion.div
            key={label}
            className={`compare-stat ${kind}`}
            initial={animations ? { opacity: 0, y: 6 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.03, duration: 0.18 }}
          >
            <strong>{value.toLocaleString()}</strong>
            <span>{label}</span>
          </motion.div>
        ))}
      </div>
      <div className="compare-data-meta faint">
        <span>
          {t(`compare.data.key.${plan.keyKind}`, {
            columns: plan.columns.slice(0, plan.keyColumns).join(', '),
          })}
        </span>
        <span>{t('compare.elapsed', { time: formatDuration(diff.elapsed) })}</span>
        {diff.duplicates > 0 && (
          <span className="compare-warn">
            {t('compare.data.duplicates', { count: diff.duplicates })}
          </span>
        )}
        <div className="grow" />
        {run}
      </div>
      {diff.differences.length > 0 ? (
        <RowsTable columns={plan.columns} keyColumns={plan.keyColumns} rows={diff.differences} />
      ) : (
        <div className="compare-data-empty">
          <p>{t('compare.data.identical')}</p>
        </div>
      )}
      {diff.truncated && (
        <div className="compare-data-meta faint">
          {t('compare.data.truncated', { count: diff.differences.length })}
        </div>
      )}
    </div>
  );
}

/**
 * Lignes qui diffèrent : une ligne modifiée montre A puis B, cellules changées en évidence ;
 * liste virtualisée (jusqu'à mille différences).
 */
export function RowsTable({
  columns,
  keyColumns,
  rows,
}: {
  columns: string[];
  keyColumns: number;
  rows: RowDiff[];
}) {
  const t = useT();
  const scroller = useRef<HTMLDivElement>(null);
  // La virtualisation se recalcule à chaque rendu (positions de défilement) : rien à
  // mémoïser pour le compilateur React.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtual = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: (i) => (rows[i].kind === 'changed' ? 52 : 27),
    overscan: 10,
  });
  const template = `92px repeat(${columns.length}, minmax(110px, 1fr))`;
  return (
    <div className="compare-rows" ref={scroller}>
      <div className="compare-rows-head" style={{ gridTemplateColumns: template }}>
        <span />
        {columns.map((c, i) => (
          <span key={c} className={`mono ellipsis${i < keyColumns ? ' key' : ''}`} title={c}>
            {c}
          </span>
        ))}
      </div>
      <div style={{ height: virtual.getTotalSize(), position: 'relative' }}>
        {virtual.getVirtualItems().map((item) => {
          const row = rows[item.index];
          const changed = new Set(row.changed ?? []);
          const line = (values: CellValue[] | undefined, side: 'a' | 'b') => (
            <div
              className={`compare-rows-line row-${side}`}
              style={{ gridTemplateColumns: template }}
            >
              <span className="compare-rows-side">{side.toUpperCase()}</span>
              {columns.map((c, i) => (
                <span
                  key={c}
                  className={`mono ellipsis${changed.has(i) ? ' changed' : ''}${i < keyColumns ? ' key' : ''}`}
                >
                  {cell(values?.[i])}
                </span>
              ))}
            </div>
          );
          return (
            <div
              key={item.key}
              className={`compare-rows-item ${row.kind}`}
              style={{ transform: `translateY(${item.start}px)` }}
              title={t(`compare.data.kinds.${row.kind}`)}
            >
              {row.kind !== 'only-b' && line(row.a, 'a')}
              {row.kind !== 'only-a' && line(row.b, 'b')}
            </div>
          );
        })}
      </div>
    </div>
  );
}
