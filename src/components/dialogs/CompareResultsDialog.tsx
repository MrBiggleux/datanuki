import { motion } from 'motion/react';
import { ArrowLeftRight, GitCompareArrows, KeyRound, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { formatDuration, relativeTime } from '../../lib/format';
import type { ResultDiff } from '../../lib/types';
import { useAnimations } from '../../hooks/useTheme';
import type { ComparedResult } from '../../store/resultCompare';
import { errorText } from '../../store/toasts';
import { RowsTable } from '../compare/DataDetail';
import { Modal, Spinner } from '../ui';

/** Différences gardées au plus (les compteurs comptent tout). */
const MAX_DIFFERENCES = 2000;

/** Colonne qui ressemble à un identifiant : clé proposée d'abord. */
const ID_LIKE = /^(id|.*[_ ]id|id[_ ].*|.*Id|code|key|cle|clé)$/;

/**
 * Deux résultats comparés (avant / après une modification, ou d'une base à l'autre) : lignes
 * rapprochées par les colonnes de la clé (choisies ici), colonnes rapprochées par leur nom ;
 * lignes ajoutées, supprimées et modifiées (cellules changées en évidence).
 */
export function CompareResultsDialog({
  a: initialA,
  b: initialB,
  onClose,
}: {
  a: ComparedResult;
  b: ComparedResult;
  onClose: () => void;
}) {
  const t = useT();
  const animations = useAnimations();
  const [[a, b], setSides] = useState([initialA, initialB]);
  const common = useMemo(
    () =>
      a.columns.filter(
        (c, i) =>
          a.columns.findIndex((x) => x.toLowerCase() === c.toLowerCase()) === i &&
          b.columns.some((x) => x.toLowerCase() === c.toLowerCase()),
      ),
    [a.columns, b.columns],
  );
  const [key, setKey] = useState<string[]>(() => {
    const id = common.find((c) => ID_LIKE.test(c));
    return id ? [id] : common.slice(0, 1);
  });
  // Réponse et la demande dont elle vient (côtés, clé) : une réponse dépassée reste
  // affichée, estompée, jusqu'à la suivante.
  const signature = `${a.resultId}|${b.resultId}|${key.join('\u0001')}`;
  const [answer, setAnswer] = useState<{ for: string; value: ResultDiff | string } | null>(null);

  // Comparaison relancée quand la clé ou les côtés changent. Astuce React : l'état n'est
  // écrit qu'à l'arrivée de la réponse ; une réponse dépassée (clé changée entre-temps) est
  // ignorée grâce à `live`.
  useEffect(() => {
    let live = true;
    backend
      .compareResults(a.resultId, b.resultId, key, MAX_DIFFERENCES)
      .then((value: ResultDiff | string) => value)
      .catch((e: unknown) => errorText(e))
      .then((value) => {
        if (live) setAnswer({ for: signature, value });
      });
    return () => {
      live = false;
    };
    // `signature` résume a, b et la clé.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);
  const loading = answer?.for !== signature;
  const result = answer?.value ?? null;

  const toggle = (column: string) =>
    setKey((k) => (k.includes(column) ? k.filter((c) => c !== column) : [...k, column]));

  const diff = typeof result === 'object' && result ? result : null;
  const stats: [string, number, string][] = diff
    ? [
        [t('resultCompare.rowsA'), diff.diff.rowsA, 'side-a'],
        [t('resultCompare.rowsB'), diff.diff.rowsB, 'side-b'],
        [t('compare.data.same'), diff.diff.same, 'same'],
        [t('compare.data.changed'), diff.diff.changed, 'changed'],
        [t('resultCompare.onlyA'), diff.diff.onlyA, 'only-a'],
        [t('resultCompare.onlyB'), diff.diff.onlyB, 'only-b'],
      ]
    : [];

  return (
    <Modal
      open
      onClose={onClose}
      title={t('resultCompare.title')}
      icon={<GitCompareArrows size={18} />}
      width={1080}
      className="result-compare-dialog"
      footer={
        <button type="button" className="btn" onClick={onClose}>
          {t('common.close')}
        </button>
      }
    >
      <div className="result-compare-sides">
        <Side side="a" result={a} />
        <button
          type="button"
          className="icon-btn"
          title={t('resultCompare.swap')}
          aria-label={t('resultCompare.swap')}
          onClick={() => setSides([b, a])}
        >
          <ArrowLeftRight size={16} />
        </button>
        <Side side="b" result={b} />
      </div>

      <div className="result-compare-key">
        <span className="faint">
          <KeyRound size={13} /> {t('resultCompare.key')}
        </span>
        {common.map((column) => (
          <button
            key={column}
            type="button"
            className={`chip${key.includes(column) ? ' active' : ''}`}
            aria-pressed={key.includes(column)}
            onClick={() => toggle(column)}
          >
            {column}
          </button>
        ))}
        {key.length === 0 && <span className="faint">{t('resultCompare.wholeRow')}</span>}
      </div>

      {typeof result === 'string' ? (
        <div className="designer-warning">
          <TriangleAlert size={14} /> {result}
        </div>
      ) : loading && !diff ? (
        <div className="compare-data-empty">
          <Spinner size={20} />
        </div>
      ) : (
        diff && (
          <div className={`compare-data modal-grow${loading ? ' stale' : ''}`}>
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
              {diff.columns.length === 0 ? (
                <span className="compare-warn">{t('resultCompare.noCommon')}</span>
              ) : (
                <span>
                  {key.length
                    ? t('resultCompare.byKey', {
                        columns: diff.columns.slice(0, diff.keyColumns).join(', '),
                      })
                    : t('resultCompare.byRow')}
                </span>
              )}
              {diff.onlyA.length > 0 && (
                <span>{t('resultCompare.columnsOnlyA', { columns: diff.onlyA.join(', ') })}</span>
              )}
              {diff.onlyB.length > 0 && (
                <span>{t('resultCompare.columnsOnlyB', { columns: diff.onlyB.join(', ') })}</span>
              )}
              {diff.diff.duplicates > 0 && (
                <span className="compare-warn">
                  {t('compare.data.duplicates', { count: diff.diff.duplicates })}
                </span>
              )}
              <div className="grow" />
              <span>{t('compare.elapsed', { time: formatDuration(diff.diff.elapsed) })}</span>
            </div>
            {diff.diff.differences.length > 0 ? (
              <RowsTable
                columns={diff.columns}
                keyColumns={key.length ? diff.keyColumns : 0}
                rows={diff.diff.differences}
              />
            ) : (
              diff.columns.length > 0 && (
                <div className="compare-data-empty">
                  <p>{t('resultCompare.identical')}</p>
                </div>
              )
            )}
            {diff.diff.truncated && (
              <div className="compare-data-meta faint">
                {t('compare.data.truncated', { count: diff.diff.differences.length })}
              </div>
            )}
          </div>
        )
      )}
    </Modal>
  );
}

function Side({ side, result }: { side: 'a' | 'b'; result: ComparedResult }) {
  const t = useT();
  return (
    <div className={`result-compare-side side-${side}`}>
      <div className="result-compare-side-head">
        <span className="result-compare-letter">{side.toUpperCase()}</span>
        <span className="ellipsis">{result.connection}</span>
        <span className="faint">{relativeTime(result.at)}</span>
      </div>
      <code className="ellipsis" title={result.sql}>
        {result.sql.replace(/\s+/g, ' ').trim()}
      </code>
      <span className="faint">
        {t('common.rows', { count: result.rows })}
        {result.truncated && ` · ${t('resultCompare.partial')}`}
      </span>
    </div>
  );
}
