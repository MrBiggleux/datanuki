import { motion } from 'motion/react';
import { FileInput, GitCompareArrows, History, TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAnimations } from '../../hooks/useTheme';
import { useT } from '../../i18n';
import { insertIntoSheet } from '../../lib/editors';
import type { EditTarget } from '../../lib/gridEdit';
import { asOfStatement } from '../../lib/timeTravel';
import { loadRowHistory, pastResults, type RowHistory } from '../../lib/timeTravelActions';
import type { CellValue, ColumnMeta, Provider, Row } from '../../lib/types';
import type { ComparedResult } from '../../store/resultCompare';
import { errorText, notify } from '../../store/toasts';
import { useUi } from '../../store/ui';
import { Modal, Segmented, Spinner } from '../ui';

const cellText = (value: CellValue) => (value === null ? 'NULL' : String(value));

/** Opérations d'Oracle (VERSIONS_OPERATION). */
const OPERATIONS: Record<string, 'insert' | 'update' | 'delete'> = {
  I: 'insert',
  U: 'update',
  D: 'delete',
};

/**
 * Historique d'une ligne (par sa clé primaire) : ses versions successives, de la plus
 * ancienne à la plus récente, les valeurs changées par rapport à la précédente en évidence.
 */
export function RowHistoryDialog({
  tabId,
  target,
  metas,
  row,
  onClose,
}: {
  tabId: string;
  target: EditTarget;
  metas: ColumnMeta[];
  row: Row;
  onClose: () => void;
}) {
  const t = useT();
  const animations = useAnimations();
  const [state, setState] = useState<
    RowHistory | { status: 'loading' } | { status: 'error'; error: unknown }
  >({ status: 'loading' });
  // Astuce React : l'historique est lu une fois à l'ouverture ; `live` ignore une réponse
  // arrivée après la fermeture de la fenêtre.
  useEffect(() => {
    let live = true;
    loadRowHistory(tabId, target, metas, row)
      .then((history) => live && setState(history))
      .catch((error: unknown) => live && setState({ status: 'error', error }));
    return () => {
      live = false;
    };
  }, [tabId, target, metas, row]);

  const key = target.columns
    .filter((c) => c.primaryKey)
    .map((c) => `${c.name} = ${cellText(row[target.mapping.indexOf(c)])}`)
    .join(', ');

  return (
    <Modal
      open
      onClose={onClose}
      title={t('timeTravel.historyTitle', { table: `${target.schema}.${target.table}` })}
      icon={<History size={18} />}
      width={1000}
      className="row-history-dialog"
      footer={
        <>
          <span className="faint grow mono ellipsis">{key}</span>
          {state.status === 'done' && (
            <button
              type="button"
              className="btn"
              title={t('timeTravel.insertHint')}
              onClick={() => {
                insertIntoSheet(tabId, `\n${state.sql};\n`);
                onClose();
              }}
            >
              <FileInput size={14} /> {t('timeTravel.insert')}
            </button>
          )}
          <button type="button" className="btn" onClick={onClose}>
            {t('common.close')}
          </button>
        </>
      }
    >
      {state.status === 'loading' ? (
        <div className="row-history-empty">
          <Spinner size={16} /> {t('timeTravel.loading')}
        </div>
      ) : state.status === 'error' ? (
        <div className="row-history-empty warn">
          <TriangleAlert size={16} />
          <div>
            <strong>{t('timeTravel.failed')}</strong>
            <p className="mono">{errorText(state.error)}</p>
            <p className="faint">{t('timeTravel.failedHint')}</p>
          </div>
        </div>
      ) : state.status === 'not-versioned' ? (
        <div className="row-history-empty warn">
          <TriangleAlert size={16} /> {t('timeTravel.notVersioned')}
        </div>
      ) : state.versions.length === 0 ? (
        <div className="row-history-empty">{t('timeTravel.noVersion')}</div>
      ) : (
        <div className="row-history-scroll modal-grow">
          <table className="row-history">
            <thead>
              <tr>
                <th>{t('timeTravel.from')}</th>
                <th>{t('timeTravel.to')}</th>
                <th />
                {state.columns.map((c) => (
                  <th key={c}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {state.versions.map((v, i) => {
                const operation = v.operation ? OPERATIONS[v.operation] : undefined;
                return (
                  <motion.tr
                    key={i}
                    className={`${v.current ? 'current' : ''} ${operation ?? ''}`}
                    initial={animations ? { opacity: 0, y: 4 } : false}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.18, delay: Math.min(i, 12) * 0.02 }}
                  >
                    <td className="mono">
                      {v.from === null ? t('timeTravel.before') : cellText(v.from)}
                    </td>
                    <td className="mono">{v.current ? t('timeTravel.now') : cellText(v.to)}</td>
                    <td>
                      {operation && (
                        <span className={`row-history-op ${operation}`}>
                          {t(`timeTravel.operations.${operation}`)}
                        </span>
                      )}
                    </td>
                    {v.values.map((value, c) => (
                      <td
                        key={c}
                        className={`mono${v.changed[c] ? ' changed' : ''}${value === null ? ' null' : ''}`}
                      >
                        {cellText(value)}
                      </td>
                    ))}
                  </motion.tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}

/** Instants proposés, en minutes avant maintenant. */
const PRESETS = ['15', '60', '240', '1440'] as const;
type Preset = (typeof PRESETS)[number] | 'custom';

/** Date et heure locales au format de `<input type="datetime-local">`. */
const localInput = (date: Date) =>
  new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

/**
 * « Comparer avec le passé » : la requête du résultat relue à un instant passé (il y a 15 min,
 * 1 h… ou une date choisie), puis comparée au résultat actuel ; ou insérée dans la feuille.
 */
export function PastCompareDialog({
  tabId,
  provider,
  current,
  onClose,
}: {
  tabId: string;
  provider: Provider;
  current: ComparedResult;
  onClose: () => void;
}) {
  const t = useT();
  const [preset, setPreset] = useState<Preset>('60');
  const [custom, setCustom] = useState(() => localInput(new Date(Date.now() - 3_600_000)));
  const [busy, setBusy] = useState(false);
  // Astuce React : « maintenant » est lu une fois à l'ouverture (un rendu doit rester pur) ;
  // les minutes sont recalculées au moment du clic.
  const [openedAt] = useState(() => Date.now());
  const futureOrInvalid = preset === 'custom' && !(new Date(custom).getTime() < openedAt);
  const minutesAgo = () =>
    preset === 'custom'
      ? Math.max(1, Math.round((Date.now() - new Date(custom).getTime()) / 60_000))
      : Number(preset);

  const compare = async () => {
    setBusy(true);
    const minutes = minutesAgo();
    try {
      const { a, b } = await pastResults(tabId, current, minutes);
      useUi.getState().open({ kind: 'compare-results', a, b });
    } catch (error) {
      notify.error(t('timeTravel.failed'), error);
      setBusy(false);
    }
  };

  const insert = () => {
    const sql = asOfStatement(provider, current.sql, minutesAgo());
    if (sql) insertIntoSheet(tabId, `\n${sql.trim().replace(/;?\s*$/, ';')}\n`);
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={t('timeTravel.pastTitle')}
      icon={<History size={18} />}
      width={520}
      className="past-compare-dialog"
      footer={
        <>
          <button type="button" className="btn" disabled={futureOrInvalid} onClick={insert}>
            <FileInput size={14} /> {t('timeTravel.insert')}
          </button>
          <span className="grow" />
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={busy || futureOrInvalid}
            onClick={() => void compare()}
          >
            {busy ? <Spinner size={13} /> : <GitCompareArrows size={14} />}{' '}
            {t('timeTravel.compare')}
          </button>
        </>
      }
    >
      <p className="faint">{t('timeTravel.pastIntro')}</p>
      <div className="past-compare-when">
        <Segmented<Preset>
          value={preset}
          options={[
            ...PRESETS.map((p) => ({ value: p, label: t(`timeTravel.presets.${p}`) })),
            { value: 'custom' as const, label: t('timeTravel.presets.custom') },
          ]}
          onChange={setPreset}
        />
        {preset === 'custom' && (
          <input
            className="input mono"
            type="datetime-local"
            value={custom}
            max={localInput(new Date())}
            aria-label={t('timeTravel.presets.custom')}
            onChange={(e) => setCustom(e.target.value)}
          />
        )}
      </div>
      <p className="faint">
        {t(`timeTravel.limits.${provider === 'oracle' ? 'oracle' : 'versioned'}`)}
      </p>
    </Modal>
  );
}
