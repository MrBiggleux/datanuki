import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  CircleStop,
  Copy,
  FileCode2,
  Lock,
  MoreHorizontal,
  Plug,
  RefreshCw,
  Server,
  Unplug,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useT } from '../i18n';
import { backend } from '../lib/backend';
import { formatDuration } from '../lib/format';
import { activitySample } from '../lib/activityChart';
import { adminSupported } from '../lib/admin/model';
import { openAdministration } from '../lib/adminActions';
import type { ActivitySession } from '../lib/types';
import { isFileProvider } from '../lib/types';
import { useActivityHistory } from '../store/activityHistory';
import { useConnections } from '../store/connections';
import { useSessions } from '../store/sessions';
import { useTabs } from '../store/tabs';
import { errorText, notify } from '../store/toasts';
import { confirm } from '../store/ui';
import { ActivityChart } from './ActivityChart';
import { openMenuBelow } from './Menu';
import { Select } from './Select';
import { Segmented, Spinner } from './ui';

/** Rafraîchissement de la liste tant que le panneau est ouvert. */
const REFRESH_MS = 5000;

/**
 * Activité des bases, à côté de la cloche : sessions du serveur d'une connexion ouverte
 * (qui est connecté, ce qui tourne, depuis quand, ce qu'il attend), sessions bloquées et
 * bloquantes en évidence ; requête annulée ou session fermée d'un clic.
 */
export function ActivityCenter() {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  return (
    <>
      <button
        ref={setButton}
        type="button"
        className={`icon-btn${open ? ' active' : ''}`}
        title={t('activity.title')}
        aria-label={t('activity.title')}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Activity size={16} />
      </button>
      <AnimatePresence>
        {open && <ActivityPanel anchor={button} onClose={() => setOpen(false)} />}
      </AnimatePresence>
    </>
  );
}

/** Onglets connectés à une base réseau : une entrée par connexion. */
function useConnectedTabs() {
  const byTab = useSessions((s) => s.byTab);
  // Astuce React : identifiants et connexions des onglets seulement (comparés un à un) ; la
  // frappe dans une feuille ne redessine pas le bouton.
  const pairs = useTabs(useShallow((s) => s.tabs.flatMap((tab) => [tab.id, tab.connectionId])));
  const connections = useConnections((s) => s.list);
  return useMemo(() => {
    const seen = new Set<string>();
    const tabs: { id: string; connectionId: string | null }[] = [];
    for (let i = 0; i < pairs.length; i += 2)
      tabs.push({ id: pairs[i] as string, connectionId: pairs[i + 1] });
    return tabs.flatMap((tab) => {
      const session = byTab[tab.id];
      const connection = connections.find((c) => c.id === tab.connectionId);
      if (session?.status !== 'connected' || !session.info || !connection) return [];
      if (isFileProvider(connection.provider) || seen.has(connection.id)) return [];
      seen.add(connection.id);
      return [{ tabId: tab.id, sessionId: session.info.sessionId, connection }];
    });
  }, [byTab, pairs, connections]);
}

function ActivityPanel({ anchor, onClose }: { anchor: HTMLElement | null; onClose: () => void }) {
  const t = useT();
  const connected = useConnectedTabs();
  const activeTab = useTabs((s) => s.activeId);
  const [chosen, setChosen] = useState<string | null>(null);
  const target =
    connected.find((c) => c.connection.id === chosen) ??
    connected.find((c) => c.tabId === activeTab) ??
    connected[0];
  const [filter, setFilter] = useState<'active' | 'all'>('active');
  const [list, setList] = useState<ActivitySession[] | null>(null);
  // Compte sans droit de lecture sur la vue des sessions (V$SESSION d'Oracle…).
  const [limited, setLimited] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const sessionId = target?.sessionId;
  const connectionId = target?.connection.id;
  const provider = target?.connection.provider;
  const refresh = useCallback(async () => {
    if (!sessionId) return;
    setLoading(true);
    try {
      const activity = await backend.activity(sessionId);
      setList(activity.sessions);
      setLimited(activity.limited);
      setError(null);
      // Un point du graphique par lecture (rien de plus n'est lu sur le serveur).
      if (connectionId && provider && !activity.limited)
        useActivityHistory
          .getState()
          .record(connectionId, activitySample(provider, activity.sessions, Date.now()));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  }, [sessionId, connectionId, provider]);

  // Liste relue toutes les 5 s tant que le panneau est ouvert (connexion de catalogue :
  // jamais derrière une requête de la feuille). Astuce React : l'intervalle est défait au
  // nettoyage de l'effet (panneau fermé, autre connexion).
  useEffect(() => {
    if (!sessionId) return;
    let live = true;
    const tick = () => {
      if (live) void refresh();
    };
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, REFRESH_MS);
    return () => {
      live = false;
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [sessionId, refresh]);

  // Fermeture : clic en dehors (sauf sur le bouton, qui s'en charge, et les menus) ou Échap.
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const target = e.target as Element;
      if (ref.current?.contains(target) || anchor?.contains(target)) return;
      if (target.closest?.('.menu, .select-popover, .modal-backdrop')) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.menu, .modal-backdrop')) onClose();
    };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [anchor, onClose]);

  // Sessions bloquantes : combien elles en bloquent.
  const blocking = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of list ?? [])
      for (const b of s.blockedBy) counts.set(b, (counts.get(b) ?? 0) + 1);
    return counts;
  }, [list]);
  const shown = (list ?? []).filter(
    (s) => filter === 'all' || s.active || blocking.has(s.id) || s.blockedBy.length > 0,
  );
  const blockedCount = (list ?? []).filter((s) => s.blockedBy.length > 0).length;

  const end = (session: ActivitySession, queryOnly: boolean) => {
    if (!sessionId) return;
    const run = async () => {
      try {
        await backend.endSession(sessionId, session.killId, queryOnly);
        notify.flash(t(queryOnly ? 'activity.cancelled' : 'activity.ended', { id: session.id }));
        void refresh();
      } catch (e) {
        notify.error(t(queryOnly ? 'activity.cancel' : 'activity.end'), e);
      }
    };
    if (queryOnly) return void run();
    confirm({
      title: t('activity.endTitle', { id: session.id }),
      message: t('activity.endBody', {
        user: session.user ?? '?',
        program: session.program ?? '?',
      }),
      confirm: t('activity.end'),
      danger: true,
      onConfirm: run,
    });
  };

  const rowMenu = (e: React.MouseEvent<HTMLElement>, session: ActivitySession) =>
    openMenuBelow(e.currentTarget, [
      !!session.query &&
        target && {
          label: t('activity.openQuery'),
          icon: <FileCode2 size={15} />,
          onClick: () => {
            const tabs = useTabs.getState();
            tabs.addSheet(target.tabId, { sql: session.query!, title: `#${session.id}` });
            tabs.activate(target.tabId);
            onClose();
          },
        },
      !!session.query && {
        label: t('activity.copyQuery'),
        icon: <Copy size={15} />,
        onClick: () => {
          void navigator.clipboard.writeText(session.query!);
          notify.flash(t('common.copied', { what: t('activity.query') }));
        },
      },
      '-',
      session.active && {
        label: t('activity.cancel'),
        icon: <CircleStop size={15} />,
        disabled: session.current,
        onClick: () => end(session, true),
      },
      {
        label: t('activity.end'),
        icon: <Unplug size={15} />,
        danger: true,
        disabled: session.current,
        onClick: () => end(session, false),
      },
    ]);

  const rect = anchor?.getBoundingClientRect();
  const right = rect ? Math.max(8, window.innerWidth - rect.right - 4) : 8;
  const top = rect ? rect.bottom + 6 : 48;
  return (
    <motion.div
      ref={ref}
      className="activity"
      style={{ right, top }}
      role="dialog"
      aria-label={t('activity.title')}
      initial={{ opacity: 0, y: -6, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -4, transition: { duration: 0.1 } }}
      transition={{ duration: 0.15, ease: [0.2, 0.8, 0.2, 1] }}
    >
      <header>
        <h4>{t('activity.title')}</h4>
        {connected.length > 0 && target && (
          <Select
            className="activity-connection"
            value={target.connection.id}
            aria-label={t('activity.connection')}
            options={connected.map((c) => ({
              value: c.connection.id,
              label: c.connection.name,
              icon: <Plug size={13} />,
            }))}
            onChange={setChosen}
          />
        )}
        <Segmented
          value={filter}
          options={[
            { value: 'active', label: t('activity.active') },
            { value: 'all', label: t('activity.all') },
          ]}
          onChange={setFilter}
        />
        <span className="grow" />
        {target && adminSupported(target.connection.provider) && (
          <button
            type="button"
            className="icon-btn small"
            title={`${t('admin.menu')} — ${t('admin.menuHint')}`}
            aria-label={t('admin.menu')}
            onClick={() => {
              openAdministration(target.tabId);
              onClose();
            }}
          >
            <Server size={14} />
          </button>
        )}
        <button
          type="button"
          className="icon-btn small"
          title={t('activity.refresh')}
          disabled={!target}
          onClick={() => void refresh()}
        >
          {loading ? <Spinner size={12} /> : <RefreshCw size={14} />}
        </button>
      </header>
      {!target ? (
        <p className="activity-empty faint">{t('activity.noConnection')}</p>
      ) : error ? (
        <div className="activity-error">
          <p>{t('activity.failed')}</p>
          <pre>{error}</pre>
          <p className="faint">{t('activity.rights')}</p>
        </div>
      ) : limited ? (
        <div className="activity-error">
          <p>{t('activity.limited')}</p>
          <p className="faint">{t('activity.rights')}</p>
        </div>
      ) : list === null ? (
        <p className="activity-empty">
          <Spinner size={14} />
        </p>
      ) : (
        <>
          <ActivityChart connectionId={target.connection.id} refreshMs={REFRESH_MS} />
          {blockedCount > 0 && (
            <div className="activity-alert">
              <Lock size={14} /> {t('activity.blocked', { count: blockedCount })}
            </div>
          )}
          {shown.length === 0 ? (
            <p className="activity-empty faint">{t('activity.idle')}</p>
          ) : (
            <ul className="activity-list">
              {shown.map((s) => {
                const blocks = blocking.get(s.id) ?? 0;
                const blocked = s.blockedBy.length > 0;
                return (
                  <li
                    key={s.id}
                    className={`activity-row${blocked ? ' blocked' : ''}${blocks ? ' blocker' : ''}${s.active ? ' running' : ''}`}
                  >
                    <div className="activity-head">
                      <span className="activity-dot" aria-hidden />
                      <span className="mono activity-id">#{s.id}</span>
                      <span className="ellipsis">
                        <strong>{s.user ?? '?'}</strong>
                        {s.host && <span className="faint"> @ {s.host}</span>}
                        {s.program && <span className="faint"> · {s.program}</span>}
                      </span>
                      {s.current && <span className="badge">{t('activity.current')}</span>}
                      {blocks > 0 && (
                        <span className="badge warn">
                          {t('activity.blocks', { count: blocks })}
                        </span>
                      )}
                      {blocked && (
                        <span className="badge error">
                          {t('activity.blockedBy', {
                            ids: s.blockedBy.map((b) => `#${b}`).join(', '),
                          })}
                        </span>
                      )}
                      <span className="grow" />
                      <span className="mono faint activity-time">
                        {s.elapsedMs !== null ? formatDuration(s.elapsedMs) : ''}
                      </span>
                      <button
                        type="button"
                        className="icon-btn small"
                        aria-label={t('activity.actions')}
                        onClick={(e) => rowMenu(e, s)}
                      >
                        <MoreHorizontal size={14} />
                      </button>
                    </div>
                    <div className="activity-detail faint">
                      {[s.state, s.wait && `${t('activity.wait')} ${s.wait}`, s.database]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                    {s.query && (
                      <code className="activity-query" title={s.query}>
                        {s.query.replace(/\s+/g, ' ')}
                      </code>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </motion.div>
  );
}
