import { AnimatePresence, motion } from 'motion/react';
import {
  CircleHelp,
  CopyPlus,
  FileCode2,
  FileInput,
  FilePlus,
  FolderInput,
  GitCompareArrows,
  FileText,
  House,
  Pencil,
  Plug,
  Plus,
  QrCode,
  RefreshCw,
  Settings,
  Unplug,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { t as translate, useT } from '../i18n';
import { backend } from '../lib/backend';
import { openRecentFile, openSqlFiles } from '../lib/fileActions';
import { shortcutText, withShortcut } from '../lib/shortcuts';
import { openWorksheet } from '../lib/worksheetActions';
import { openCompare, runCompare } from '../lib/compareActions';
import { useCompare } from '../store/compare';
import { useRecentFiles } from '../store/recentFiles';
import { useConnections } from '../store/connections';
import { useSessions } from '../store/sessions';
import { useShallow } from 'zustand/react/shallow';
import { useTabs } from '../store/tabs';
import { useUi } from '../store/ui';
import { useHelp } from '../store/help';
import { useWorksheets } from '../store/worksheets';
import { closeOtherTabs, closeTab, disconnectTab } from '../lib/transactions';
import { openMenu, openMenuBelow, type MenuItem } from './Menu';
import { NotificationCenter } from './NotificationCenter';
import { ActivityCenter } from './ActivityCenter';
import { connectionColor, ProviderBadge } from './objectIcons';
import { Spinner } from './ui';

/**
 * Barre d'onglets : l'accueil (connexions), puis une session par onglet, réordonnables par
 * glisser-déposer. La couleur de la connexion souligne l'onglet (production en rouge…).
 */
export function TabStrip() {
  const t = useT();
  // Astuce React : la liste des identifiants seulement (comparée élément par élément) ; une
  // frappe dans une feuille ne redessine pas la barre (motion y mesure chaque onglet).
  const tabIds = useTabs(useShallow((s) => s.tabs.map((tab) => tab.id)));
  const activeId = useTabs((s) => s.activeId);
  const { activate, move } = useTabs.getState();
  const [dragged, setDragged] = useState<string | null>(null);
  const [dropBefore, setDropBefore] = useState<string | 'end' | null>(null);
  const open = useUi((s) => s.open);

  const endDrag = () => {
    setDragged(null);
    setDropBefore(null);
  };

  return (
    <div className="tabstrip" onDragEnd={endDrag}>
      <button
        type="button"
        className={`tab tab-home${activeId === null ? ' active' : ''}`}
        onClick={() => activate(null)}
        title={t('app.tabs.home')}
      >
        <img src="/datanuki.svg" alt="" className="tab-logo" draggable={false} />
        <House size={15} className="tab-home-icon" />
      </button>

      <div className="tabs-scroll">
        <AnimatePresence initial={false}>
          {tabIds.map((id) => (
            <SessionTabButton
              key={id}
              tabId={id}
              active={id === activeId}
              dropTarget={dropBefore === id}
              onClick={() => activate(id)}
              onClose={() => void closeTab(id)}
              onDragStart={() => setDragged(id)}
              onDragOver={(e) => {
                if (!dragged) return;
                e.preventDefault();
                setDropBefore(id);
              }}
              onDrop={() => {
                if (dragged) move(dragged, id);
                endDrag();
              }}
            />
          ))}
        </AnimatePresence>
        <div
          className={`tab-drop-end${dropBefore === 'end' ? ' drop' : ''}`}
          onDragOver={(e) => {
            if (!dragged) return;
            e.preventDefault();
            setDropBefore('end');
          }}
          onDrop={() => {
            if (dragged) move(dragged, null);
            endDrag();
          }}
        />
        <button
          type="button"
          className="icon-btn small tab-new"
          title={t('app.tabs.openMenu')}
          onClick={(e) => openMenuBelow(e.currentTarget, newTabMenu())}
        >
          <Plus size={15} />
        </button>
      </div>

      <div className="tabstrip-actions">
        <ActivityCenter />
        <NotificationCenter />
        <button
          type="button"
          className="icon-btn"
          title={withShortcut(t('app.tabs.help'), 'help', t)}
          aria-label={t('app.tabs.help')}
          onClick={() => useHelp.getState().show()}
        >
          <CircleHelp size={16} />
        </button>
        <button
          type="button"
          className="icon-btn"
          title={t('app.tabs.settings')}
          onClick={() => open({ kind: 'settings' })}
        >
          <Settings size={16} />
        </button>
      </div>
    </div>
  );
}

/** Connexions récentes affichées dans le menu « + ». */
const RECENT_CONNECTIONS = 6;
/** Feuilles enregistrées récentes affichées dans le menu « + ». */
const RECENT_WORKSHEETS = 5;
/** Fichiers .sql récents affichés dans le menu « + ». */
const RECENT_FILES = 5;

/** Nouveau script vide, sans connexion, dans l'onglet « Fichiers ». */
function newScript() {
  const tabs = useTabs.getState();
  const tabId = tabs.openFilesTab();
  const tab = useTabs.getState().tabs.find((x) => x.id === tabId);
  // L'onglet tout juste créé a déjà une feuille vide : elle sert.
  const blank = tab?.sheets.length === 1 && !tab.sheets[0].sql && !tab.sheets[0].file;
  if (!blank) tabs.addSheet(tabId);
}

/**
 * Menu du bouton « + » : accueil, nouvelle connexion, ouvrir un fichier .sql, connexions,
 * feuilles et fichiers récents.
 */
function newTabMenu(): MenuItem[] {
  const t = translate;
  const { list, lastUsed } = useConnections.getState();
  const recent = list
    .filter((c) => lastUsed[c.id])
    .sort((a, b) => lastUsed[b.id] - lastUsed[a.id])
    .slice(0, RECENT_CONNECTIONS);
  const names = new Map(list.map((c) => [c.id, c.name]));
  const sheets = useWorksheets
    .getState()
    .list.filter((w) => names.has(w.connectionId))
    .slice(0, RECENT_WORKSHEETS);
  // Dans le navigateur (démonstration), un fichier ne peut pas être relu par son chemin.
  const files = backend.filesByPath ? useRecentFiles.getState().list.slice(0, RECENT_FILES) : [];
  return [
    {
      label: t('app.menu.home'),
      icon: <House size={15} />,
      onClick: () => useTabs.getState().activate(null),
    },
    '-',
    {
      label: t('app.tabs.newConnection'),
      icon: <Plug size={15} />,
      onClick: () => useUi.getState().open({ kind: 'connection', open: true }),
    },
    {
      label: t('files.open'),
      icon: <FileInput size={15} />,
      shortcut: shortcutText('open', t),
      onClick: () => void openSqlFiles(),
    },
    {
      label: t('files.newFile'),
      icon: <FilePlus size={15} />,
      onClick: newScript,
    },
    {
      label: t('import.menu'),
      icon: <FolderInput size={15} />,
      onClick: () => useUi.getState().open({ kind: 'import-connections' }),
    },
    {
      label: t('share.importMenu'),
      icon: <QrCode size={15} />,
      onClick: () => useUi.getState().open({ kind: 'import-share' }),
    },
    {
      label: t('compare.new'),
      icon: <GitCompareArrows size={15} />,
      onClick: () => openCompare(),
    },
    '-',
    `#${t('app.menu.recent')}` as const,
    ...(recent.length
      ? recent.map((c): MenuItem => ({
          label: c.name,
          icon: <ProviderBadge provider={c.provider} size={16} />,
          onClick: () => useTabs.getState().open(c.id),
        }))
      : [{ label: t('app.menu.noRecent'), disabled: true, onClick: () => undefined }]),
    sheets.length > 0 && (`#${t('app.menu.recentWorksheets')}` as const),
    ...sheets.map((w): MenuItem => ({
      label: w.name,
      icon: <FileCode2 size={15} />,
      shortcut: names.get(w.connectionId),
      onClick: () => openWorksheet(w),
    })),
    files.length > 0 && (`#${t('files.recent')}` as const),
    ...files.map((f): MenuItem => ({
      label: f.name,
      icon: <FileText size={15} />,
      shortcut: f.connectionId ? names.get(f.connectionId) : undefined,
      title: f.path,
      onClick: () => void openRecentFile(f),
    })),
  ];
}

function SessionTabButton({
  tabId,
  active,
  dropTarget,
  onClick,
  onClose,
  onDragStart,
  onDragOver,
  onDrop,
}: {
  tabId: string;
  active: boolean;
  dropTarget: boolean;
  onClick: () => void;
  onClose: () => void;
  onDragStart: () => void;
  onDragOver: (e: React.DragEvent) => void;
  onDrop: () => void;
}) {
  const t = useT();
  // Seulement ce que l'onglet affiche : sa connexion, sa comparaison, son nombre de feuilles.
  const tab = useTabs(
    useShallow((s) => {
      const found = s.tabs.find((x) => x.id === tabId);
      return {
        id: tabId,
        connectionId: found?.connectionId ?? null,
        compare: found?.compare,
        sheetCount: found?.sheets.length ?? 0,
      };
    }),
  );
  const connection = useConnections((s) => s.list.find((c) => c.id === tab.connectionId));
  const status = useSessions((s) => s.byTab[tab.id]?.status ?? 'idle');
  const color = connectionColor(connection?.color);
  const files = tab.connectionId === null && !tab.compare;
  const compare = tab.compare;
  const compareName = (side: 'a' | 'b') =>
    useConnections.getState().list.find((c) => c.id === compare?.[side].connectionId)?.name ?? '?';
  const comparing = useCompare(
    (s) => s.byTab[tab.id]?.phase === 'reading' || s.byTab[tab.id]?.phase === 'data',
  );

  const menu = (e: React.MouseEvent) =>
    openMenu(
      e,
      compare
        ? [
            {
              label: t('compare.rerun'),
              icon: <GitCompareArrows size={15} />,
              disabled: comparing || !compare.a.connectionId || !compare.b.connectionId,
              onClick: () => void runCompare(tab.id),
            },
            '-',
            { label: t('app.tabs.close'), icon: <X size={15} />, onClick: onClose },
          ]
        : files
          ? [
              { label: t('files.newFile'), icon: <FilePlus size={15} />, onClick: newScript },
              {
                label: t('files.open'),
                icon: <FileInput size={15} />,
                shortcut: shortcutText('open', t),
                onClick: () => void openSqlFiles(),
              },
              '-',
              { label: t('app.tabs.close'), icon: <X size={15} />, onClick: onClose },
            ]
          : [
              {
                label: t('app.tabs.newSession'),
                icon: <CopyPlus size={15} />,
                onClick: () => tab.connectionId && useTabs.getState().open(tab.connectionId, true),
              },
              status === 'connected'
                ? {
                    label: t('app.tabs.disconnect'),
                    icon: <Unplug size={15} />,
                    onClick: () => void disconnectTab(tab.id),
                  }
                : {
                    label: t('app.tabs.reconnect'),
                    icon: <RefreshCw size={15} />,
                    onClick: () => void useSessions.getState().ensure(tab.id),
                  },
              connection && {
                label: t('app.tabs.editConnection'),
                icon: <Pencil size={15} />,
                onClick: () => useUi.getState().open({ kind: 'connection', connection }),
              },
              '-',
              { label: t('app.tabs.close'), icon: <X size={15} />, onClick: onClose },
              {
                label: t('app.tabs.closeOthers'),
                onClick: () => void closeOtherTabs(tab.id),
              },
            ],
    );

  return (
    // Astuce React : motion anime l'enveloppe ; le glisser-déposer natif est sur l'onglet
    // lui-même (motion redéfinit `onDragStart` pour ses propres gestes).
    <motion.div
      layout="position"
      className="tab-wrap"
      initial={{ opacity: 0, scale: 0.9, width: 0 }}
      animate={{ opacity: 1, scale: 1, width: 'auto' }}
      exit={{ opacity: 0, scale: 0.9, width: 0 }}
      transition={{ duration: 0.16, ease: [0.2, 0.8, 0.2, 1] }}
    >
      <div
        className={`tab session-tab${active ? ' active' : ''}${dropTarget ? ' drop' : ''}${color ? ' colored' : ''}`}
        style={color ? ({ '--conn': color } as React.CSSProperties) : undefined}
        role="tab"
        aria-selected={active}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = 'move';
          onDragStart();
        }}
        onDragOver={onDragOver}
        onDrop={onDrop}
        onClick={onClick}
        onAuxClick={(e) => e.button === 1 && onClose()}
        onContextMenu={menu}
        title={
          compare
            ? `${compareName('a')} ↔ ${compareName('b')}`
            : files
              ? t('files.tabHint')
              : connection
                ? `${connection.name} — ${t(`common.providers.${connection.provider}`)}`
                : ''
        }
      >
        {compare ? (
          <GitCompareArrows size={15} className="tab-compare-icon" />
        ) : files ? (
          <FileText size={15} className="tab-files-icon" />
        ) : (
          connection && <ProviderBadge provider={connection.provider} size={18} />
        )}
        <span className="tab-title">
          {compare
            ? compare.a.connectionId && compare.b.connectionId
              ? `${compareName('a')} ↔ ${compareName('b')}`
              : t('compare.tab')
            : files
              ? t('files.tab')
              : (connection?.name ?? '…')}
        </span>
        {compare ? (
          comparing && <Spinner size={11} />
        ) : files ? (
          <span className="tree-count">{tab.sheetCount}</span>
        ) : status === 'connecting' ? (
          <Spinner size={11} />
        ) : (
          <span className={`status-dot ${status}`} title={t(`app.status.${status}`)} />
        )}
        <button
          type="button"
          className="tab-close"
          aria-label={t('app.tabs.close')}
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
        >
          <X size={13} />
        </button>
      </div>
    </motion.div>
  );
}
