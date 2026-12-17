import { AnimatePresence, motion } from 'motion/react';
import {
  BellRing,
  FileCode2,
  HeartPulse,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCw,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { useT } from '../../i18n';
import { relativeTime } from '../../lib/format';
import { statementAt, splitStatements } from '../../lib/sql/split';
import { PROVIDER_DIALECTS } from '../../lib/sql/dialect';
import type { SavedConnection } from '../../lib/types';
import { openCheckup } from '../../lib/checkupActions';
import { runWatch } from '../../lib/watchActions';
import {
  clampInterval,
  conditionText,
  DEFAULT_TIMEOUT,
  everyText,
  isCheckupWatch,
  isReadQuery,
  type Watch,
} from '../../lib/watches';
import { useConnections } from '../../store/connections';
import { tabById, useTabs } from '../../store/tabs';
import { notify } from '../../store/toasts';
import { confirm } from '../../store/ui';
import { useWatches } from '../../store/watches';
import { Empty, Spinner } from '../ui';
import { WatchDialog } from './WatchDialog';

/** État d'une surveillance, pour sa pastille. */
function statusOf(watch: Watch, running: boolean) {
  if (running) return 'running';
  if (!watch.enabled) return 'paused';
  if (!watch.last) return 'ok';
  if (!watch.last.ok) return 'error';
  return watch.last.alert ? 'alert' : 'ok';
}

/** Instruction de lecture sous le curseur (ou sélectionnée) dans la feuille affichée. */
function sheetQuery(tabId: string, connection: SavedConnection): string | null {
  const tab = tabById(tabId);
  const sheet = tab?.sheets.find((s) => s.id === tab.activeSheet);
  if (!sheet) return null;
  const [from, to] = sheet.selection ?? [0, 0];
  const text =
    from !== to
      ? sheet.sql.slice(Math.min(from, to), Math.max(from, to))
      : (statementAt(
          splitStatements(sheet.sql, PROVIDER_DIALECTS[connection.provider]),
          sheet.sql,
          to,
        )?.text ?? '');
  return text.trim() && isReadQuery(text) ? text.trim() : null;
}

/**
 * Panneau « Surveillance » : les requêtes surveillées, celles de la connexion de l'onglet
 * d'abord ; état (normal, alerte, erreur, en pause), dernier passage, actions. « Surveiller la
 * requête… » part de l'instruction sous le curseur de la feuille.
 */
export function WatchesPanel({
  tabId,
  connection,
}: {
  tabId: string;
  connection: SavedConnection;
}) {
  const t = useT();
  const watches = useWatches((s) => s.watches);
  const running = useWatches((s) => s.running);
  const connections = useConnections((s) => s.list);
  const [editing, setEditing] = useState<Watch | null>(null);
  const mine = watches.filter((w) => w.connectionId === connection.id);
  const others = watches.filter((w) => w.connectionId !== connection.id);

  const add = () => {
    const sql = sheetQuery(tabId, connection);
    if (!sql) {
      notify.flash(t('watches.noStatement'));
      return;
    }
    setEditing({
      id: crypto.randomUUID(),
      name: '',
      connectionId: connection.id,
      sql,
      interval: 5,
      condition: { kind: 'rows', op: '>', value: 0 },
      timeout: DEFAULT_TIMEOUT,
      enabled: true,
      createdAt: Date.now(),
    });
  };

  const row = (watch: Watch) => {
    const busy = running.includes(watch.id);
    const status = statusOf(watch, busy);
    const other = watch.connectionId !== connection.id;
    const connectionName = connections.find((c) => c.id === watch.connectionId)?.name;
    const last = watch.last;
    const checkup = isCheckupWatch(watch) ? watch.condition : null;
    return (
      <motion.li
        key={watch.id}
        layout="position"
        className={`watch-row ${status}`}
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0 }}
      >
        <span className={`watch-dot ${status}`} title={t(`watches.status.${status}`)}>
          {busy && <Spinner size={10} />}
        </span>
        <div className="watch-main">
          <div className="watch-title">
            {checkup && <HeartPulse size={12} className="watch-kind" />}
            <strong className="ellipsis">{watch.name}</strong>
            {other && connectionName && (
              <span className="faint ellipsis watch-connection">{connectionName}</span>
            )}
          </div>
          <div className="watch-meta faint">
            {conditionText(watch.condition, {
              rows: t('watches.labels.rows'),
              value: t('watches.labels.value'),
              change: t('watches.labels.change'),
              checkup: checkup ? t('watches.checkup.label', { schema: checkup.schema }) : '',
            })}
            {' · '}
            {everyText(t, clampInterval(watch.interval))}
          </div>
          <div className={`watch-last${last && !last.ok ? ' error' : ''}`}>
            {!last ? (
              <span className="faint">{t('watches.never')}</span>
            ) : last.ok ? (
              <>
                <span className="faint">
                  {t('watches.lastRun', { when: relativeTime(last.at) })}
                  {' · '}
                </span>
                {checkup ? (
                  <>
                    {last.value}
                    {!!last.findings && (
                      <strong> · {t('watches.checkup.findings', { count: last.findings })}</strong>
                    )}
                  </>
                ) : (
                  t('watches.rows', { count: last.rows ?? 0 })
                )}
                {watch.condition.kind === 'value' && last.value !== undefined && (
                  <span className="mono"> · {last.value ?? 'NULL'}</span>
                )}
              </>
            ) : (
              <span title={last.error}>{last.error}</span>
            )}
          </div>
        </div>
        <div className="watch-actions">
          <button
            type="button"
            className="icon-btn small"
            title={t('watches.run')}
            aria-label={t('watches.run')}
            disabled={busy}
            onClick={() => void runWatch(watch.id)}
          >
            <RotateCw size={13} />
          </button>
          <button
            type="button"
            className="icon-btn small"
            title={t(watch.enabled ? 'watches.pause' : 'watches.resume')}
            aria-label={t(watch.enabled ? 'watches.pause' : 'watches.resume')}
            onClick={() => useWatches.getState().patch(watch.id, { enabled: !watch.enabled })}
          >
            {watch.enabled ? <Pause size={13} /> : <Play size={13} />}
          </button>
          {!other &&
            (checkup ? (
              <button
                type="button"
                className="icon-btn small"
                title={t('watches.checkup.open')}
                aria-label={t('watches.checkup.open')}
                onClick={() => openCheckup(tabId, checkup.schema)}
              >
                <HeartPulse size={13} />
              </button>
            ) : (
              <button
                type="button"
                className="icon-btn small"
                title={t('watches.open')}
                aria-label={t('watches.open')}
                onClick={() =>
                  useTabs.getState().addSheet(tabId, { title: watch.name, sql: `${watch.sql}\n` })
                }
              >
                <FileCode2 size={13} />
              </button>
            ))}
          <button
            type="button"
            className="icon-btn small"
            title={t('watches.edit')}
            aria-label={t('watches.edit')}
            onClick={() => setEditing(watch)}
          >
            <Pencil size={13} />
          </button>
          <button
            type="button"
            className="icon-btn small"
            title={t('watches.remove')}
            aria-label={t('watches.remove')}
            onClick={() =>
              confirm({
                title: t('watches.remove'),
                message: t('watches.removeConfirm', { name: watch.name }),
                confirm: t('common.delete'),
                danger: true,
                onConfirm: () => useWatches.getState().remove(watch.id),
              })
            }
          >
            <Trash2 size={13} />
          </button>
        </div>
      </motion.li>
    );
  };

  return (
    <div className="watches-panel">
      <div className="watches-head">
        <button type="button" className="btn small" title={t('watches.addHint')} onClick={add}>
          <Plus size={13} /> {t('watches.add')}
        </button>
      </div>
      {watches.length === 0 ? (
        <Empty icon={<BellRing size={26} />} title={t('watches.title')}>
          <span className="faint">{t('watches.empty')}</span>
        </Empty>
      ) : (
        <ul className="watch-list">
          <AnimatePresence initial={false}>{mine.map(row)}</AnimatePresence>
          {others.length > 0 && (
            <li className="watch-section faint">{t('watches.otherConnections')}</li>
          )}
          <AnimatePresence initial={false}>{others.map(row)}</AnimatePresence>
        </ul>
      )}
      {editing && (
        <WatchDialog
          watch={editing}
          isNew={!watches.some((w) => w.id === editing.id)}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

/** Pastille de l'onglet du panneau : surveillances en alerte ou en erreur. */
export function WatchesBadge() {
  const count = useWatches(
    (s) => s.watches.filter((w) => w.enabled && w.last && (!w.last.ok || w.last.alert)).length,
  );
  return count > 0 ? <span className="tree-count alert">{count}</span> : null;
}
