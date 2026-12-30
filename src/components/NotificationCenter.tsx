import { AnimatePresence, motion } from 'motion/react';
import {
  Bell,
  BellOff,
  CheckCheck,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Copy,
  Database,
  FolderOpen,
  Info,
  Trash2,
  TriangleAlert,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { currentLocale, useT } from '../i18n';
import { openLogsFolder } from '../lib/appLog';
import { useMobile } from '../store/platform';
import { backend } from '../lib/backend';
import { relativeTime } from '../lib/format';
import {
  notificationText,
  type AppNotification,
  type NotificationKind,
  type NotificationSource,
} from '../lib/notifications';
import { useConnections } from '../store/connections';
import { useNotifications } from '../store/notifications';
import { useLayout } from '../store/layout';
import { useTabs } from '../store/tabs';
import { notify } from '../store/toasts';
import { Segmented } from './ui';

const ICONS: Record<NotificationKind, LucideIcon> = {
  error: CircleAlert,
  warning: TriangleAlert,
  info: Info,
  success: CircleCheck,
};

/**
 * Va où l'évènement a eu lieu : la feuille de l'instruction en erreur (console affichée) si
 * elle est encore ouverte, sinon l'onglet de la connexion.
 */
function goTo(source: NotificationSource) {
  const tabs = useTabs.getState();
  const tab = source.tabId && tabs.tabs.find((x) => x.id === source.tabId);
  if (tab && source.sheetId && tab.sheets.some((sheet) => sheet.id === source.sheetId)) {
    tabs.activate(tab.id);
    tabs.activateSheet(tab.id, source.sheetId);
    useLayout.getState().show('console');
  } else {
    tabs.open(source.connectionId);
  }
}

/**
 * Cloche de la barre d'onglets, comme dans Gitsune : pastille du nombre de notifications non
 * lues (rouge s'il y a des erreurs), et l'historique à relire à son rythme. Les
 * notifications sont marquées comme lues à la fermeture du panneau : les nouvelles restent
 * repérables pendant la lecture.
 */
export function NotificationCenter() {
  const t = useT();
  const items = useNotifications((s) => s.items);
  const [open, setOpen] = useState(false);
  // Astuce React : une ref « fonction » vers un état rend l'élément utilisable au rendu
  // (une `useRef` ne doit pas être lue pendant le rendu).
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  const unread = items.filter((n) => !n.read);
  const unreadErrors = unread.some((n) => n.kind === 'error');
  // Nouvelle notification : la cloche s'anime un instant. Astuce React : comparer à la
  // valeur précédente gardée dans une ref évite un état et un rendu de plus.
  const [ring, setRing] = useState(0);
  const latest = items[0] ? `${items[0].id}:${items[0].count}` : '';
  const seen = useRef(latest);
  useEffect(() => {
    if (latest && latest !== seen.current) setRing((r) => r + 1);
    seen.current = latest;
  }, [latest]);

  const close = () => {
    setOpen(false);
    useNotifications.getState().markAllRead();
  };

  return (
    <>
      <button
        ref={setButton}
        type="button"
        className={`icon-btn notification-bell${open ? ' active' : ''}`}
        title={
          unread.length
            ? t('notifications.openUnread', { count: unread.length })
            : t('notifications.title')
        }
        aria-label={t('notifications.title')}
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <Bell size={16} key={ring} className={ring ? 'ring' : undefined} />
        {unread.length > 0 && (
          <span className={`notification-badge${unreadErrors ? ' error' : ''}`}>
            {unread.length > 99 ? '99+' : unread.length}
          </span>
        )}
      </button>
      <AnimatePresence>
        {open && <NotificationPanel anchor={button} onClose={close} />}
      </AnimatePresence>
    </>
  );
}

function NotificationPanel({
  anchor,
  onClose,
}: {
  anchor: HTMLElement | null;
  onClose: () => void;
}) {
  const t = useT();
  const items = useNotifications((s) => s.items);
  const { clear, markAllRead } = useNotifications.getState();
  const [filter, setFilter] = useState<'all' | 'errors'>('all');
  const ref = useRef<HTMLDivElement>(null);
  // Heure relative recalculée toutes les 30 s tant que le panneau est ouvert.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  // Fermeture : clic en dehors (sauf sur la cloche, qui s'en charge) ou Échap.
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!ref.current?.contains(target) && !anchor?.contains(target)) onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [anchor, onClose]);

  const rect = anchor?.getBoundingClientRect();
  const right = rect ? Math.max(8, window.innerWidth - rect.right - 4) : 8;
  const top = rect ? rect.bottom + 6 : 48;
  const shown =
    filter === 'errors' ? items.filter((n) => n.kind === 'error' || n.kind === 'warning') : items;
  const demo = backend.kind === 'demo';
  const mobile = useMobile();

  return (
    <motion.div
      ref={ref}
      className="notifications"
      style={{ right, top }}
      role="dialog"
      aria-label={t('notifications.title')}
      initial={{ opacity: 0, y: -6, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -4, transition: { duration: 0.1 } }}
      transition={{ duration: 0.15, ease: [0.2, 0.8, 0.2, 1] }}
    >
      <header>
        <h4>{t('notifications.title')}</h4>
        <Segmented
          value={filter}
          options={[
            { value: 'all', label: t('notifications.all') },
            { value: 'errors', label: t('notifications.errors') },
          ]}
          onChange={setFilter}
        />
        <span className="grow" />
        {!mobile && (
          <button
            type="button"
            className="icon-btn small"
            title={demo ? t('notifications.logsDemo') : t('notifications.openLogs')}
            disabled={demo}
            onClick={() => void openLogsFolder()}
          >
            <FolderOpen size={14} />
          </button>
        )}
        <button
          type="button"
          className="icon-btn small"
          title={t('notifications.markRead')}
          disabled={!items.some((n) => !n.read)}
          onClick={markAllRead}
        >
          <CheckCheck size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          title={t('notifications.clear')}
          disabled={items.length === 0}
          onClick={clear}
        >
          <Trash2 size={14} />
        </button>
      </header>
      {shown.length === 0 ? (
        <p className="notifications-empty">
          <BellOff size={18} />
          {filter === 'errors' ? t('notifications.emptyErrors') : t('notifications.empty')}
        </p>
      ) : (
        <ul>
          {shown.map((n, i) => (
            <NotificationRow key={n.id} n={n} index={i} now={now} onNavigate={onClose} />
          ))}
        </ul>
      )}
    </motion.div>
  );
}

function NotificationRow({
  n,
  index,
  now,
  onNavigate,
}: {
  n: AppNotification;
  index: number;
  now: number;
  onNavigate: () => void;
}) {
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  const connection = useConnections((s) =>
    n.source ? s.list.find((c) => c.id === n.source!.connectionId) : undefined,
  );
  const Icon = ICONS[n.kind];
  const copy = () => {
    void navigator.clipboard.writeText(notificationText(n));
    notify.flash(t('notifications.copied'));
  };
  return (
    <li
      className={`notification ${n.kind}${n.read ? '' : ' unread'}`}
      style={{ animationDelay: `${Math.min(index, 8) * 25}ms` }}
    >
      <Icon size={15} className="kind" />
      <div className="body">
        <p className="text">{n.title}</p>
        {n.detail && (
          <button
            type="button"
            className="notification-toggle"
            aria-expanded={expanded}
            onClick={() => setExpanded((e) => !e)}
          >
            <ChevronRight size={12} className={expanded ? 'open' : undefined} />
            {expanded ? t('notifications.hideDetail') : t('notifications.showDetail')}
          </button>
        )}
        {n.detail && expanded && <pre className="notification-detail">{n.detail}</pre>}
        <p className="meta">
          {n.source && connection && (
            <button
              type="button"
              className="notification-source"
              title={t('notifications.openSource', { name: connection.name })}
              onClick={() => {
                goTo(n.source!);
                onNavigate();
              }}
            >
              <Database size={11} />
              {connection.name}
            </button>
          )}
          {n.source && connection && <span>·</span>}
          <time
            dateTime={new Date(n.at).toISOString()}
            title={new Date(n.at).toLocaleString(currentLocale())}
          >
            {relativeTime(n.at, now)}
          </time>
          {n.code && <span className="notification-code">{n.code}</span>}
          {n.count > 1 && (
            <span className="count">{t('notifications.repeated', { count: n.count })}</span>
          )}
        </p>
      </div>
      <div className="actions">
        <button
          type="button"
          className="icon-btn small"
          title={t('notifications.copy')}
          onClick={copy}
        >
          <Copy size={12} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          title={t('notifications.remove')}
          onClick={() => useNotifications.getState().remove(n.id)}
        >
          <X size={12} />
        </button>
      </div>
    </li>
  );
}
