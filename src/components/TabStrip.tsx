import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronDown,
  CircleHelp,
  CopyPlus,
  FileCode2,
  FileInput,
  FilePlus,
  FolderInput,
  GitCompareArrows,
  Group,
  FileText,
  House,
  Lock,
  LockOpen,
  Pencil,
  Plug,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Settings,
  Ungroup,
  Unplug,
  X,
  FileSpreadsheet,
  Database,
  DatabaseZap,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { t as translate, useT } from '../i18n';
import { backend } from '../lib/backend';
import { chooseDataFiles, openWorkbench } from '../lib/dataFileActions';
import { openNewDatabase } from '../lib/newDatabaseActions';
import { newScript, openRecentFile, openSqlFiles } from '../lib/fileActions';
import { shortcutText, withShortcut } from '../lib/shortcuts';
import { openWorksheet } from '../lib/worksheetActions';
import { openCompare, runCompare } from '../lib/compareActions';
import { useCompare } from '../store/compare';
import { useRecentFiles } from '../store/recentFiles';
import { useConnections } from '../store/connections';
import { useSessions } from '../store/sessions';
import { useShallow } from 'zustand/react/shallow';
import { useTabs, type SessionTab } from '../store/tabs';
import { useUi } from '../store/ui';
import { useHelp } from '../store/help';
import { useWorksheets } from '../store/worksheets';
import { errorText } from '../store/toasts';
import { closeOtherTabs, closeTab, disconnectTab } from '../lib/transactions';
import { openMenu, openMenuBelow, type MenuItem } from './Menu';
import { NotificationCenter } from './NotificationCenter';
import { usePalette } from '../store/palette';
import { ActivityCenter } from './ActivityCenter';
import { UpdateBadge } from './UpdateBadge';
import { CONNECTION_COLORS, connectionColor, ProviderBadge } from './objectIcons';
import { untilText } from '../lib/safeguards';
import { neighbour, nextColor, stripItems, type TabGroup } from '../lib/tabGroups';
import { askText } from '../store/ui';
import { Spinner } from './ui';
import { SeasonalLogo } from './seasons/SeasonalLogo';

/**
 * Barre d'onglets : l'accueil (connexions), puis une session par onglet, réordonnables par
 * glisser-déposer. La couleur de la connexion souligne l'onglet (production en rouge…).
 */
export function TabStrip() {
  const t = useT();
  // Astuce React : des listes de chaînes seulement (identifiants, groupe de chaque onglet),
  // comparées élément par élément par `useShallow` ; une frappe dans une feuille ne redessine
  // pas la barre (motion y mesure chaque onglet).
  const tabIds = useTabs(useShallow((s) => s.tabs.map((tab) => tab.id)));
  const tabGroups = useTabs(useShallow((s) => s.tabs.map((tab) => tab.group ?? '')));
  const groups = useTabs((s) => s.groups);
  const activeId = useTabs((s) => s.activeId);
  const { activate, move } = useTabs.getState();
  const tabs = useMemo(
    () => tabIds.map((id, i) => ({ id, group: tabGroups[i] || undefined })),
    [tabIds, tabGroups],
  );
  const [dragged, setDragged] = useState<string | null>(null);
  const [dropBefore, setDropBefore] = useState<string | 'end' | null>(null);
  const open = useUi((s) => s.open);
  // Astuce React : `useMemo` ne recalcule la liste que quand les onglets, les groupes ou
  // l'onglet affiché changent (pas à chaque rendu de la barre).
  const items = useMemo(() => stripItems(tabs, groups, activeId), [tabs, groups, activeId]);
  const scroll = useRef<HTMLDivElement>(null);
  // Barre trop pleine : bouton de la liste des onglets ouverts.
  const [overflow, setOverflow] = useState(false);
  useLayoutEffect(() => {
    const element = scroll.current;
    if (!element) return;
    const measure = () => setOverflow(element.scrollWidth > element.clientWidth + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [items.length]);
  // Onglet affiché toujours visible dans la barre.
  useEffect(() => {
    const reveal = () =>
      scroll.current
        ?.querySelector('.session-tab.active')
        ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    reveal();
    // Onglet qui vient de s'ouvrir : sa largeur s'anime, révélé encore une fois après.
    const timer = setTimeout(reveal, 220);
    return () => clearTimeout(timer);
  }, [activeId, items.length]);
  // Molette sur la barre : onglet précédent ou suivant (un cran à la fois).
  const wheelAt = useRef(0);
  const onWheel = (e: React.WheelEvent) => {
    const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    if (!delta || e.timeStamp - wheelAt.current < 120) return;
    wheelAt.current = e.timeStamp;
    const visible = items.flatMap((i) => (i.kind === 'tab' ? [i.tab.id] : []));
    const next = neighbour(visible, activeId, delta > 0 ? 1 : -1);
    if (next && next !== activeId) activate(next);
  };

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
        <SeasonalLogo className="tab-logo" />
        <House size={15} className="tab-home-icon" />
      </button>

      <div className="tabs-scroll" ref={scroll} onWheel={onWheel}>
        <AnimatePresence initial={false}>
          {items.map((item) =>
            item.kind === 'group' ? (
              <GroupChip key={`group-${item.group.id}`} group={item.group} count={item.count} />
            ) : (
              <SessionTabButton
                key={item.tab.id}
                tabId={item.tab.id}
                group={item.group}
                active={item.tab.id === activeId}
                dropTarget={dropBefore === item.tab.id}
                onClick={() => activate(item.tab.id)}
                onClose={() => void closeTab(item.tab.id)}
                onDragStart={() => setDragged(item.tab.id)}
                onDragOver={(e) => {
                  if (!dragged) return;
                  e.preventDefault();
                  setDropBefore(item.tab.id);
                }}
                onDrop={() => {
                  if (dragged) move(dragged, item.tab.id);
                  endDrag();
                }}
              />
            ),
          )}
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

      {overflow && (
        <button
          type="button"
          className="icon-btn small tab-list"
          title={t('app.tabs.list')}
          aria-label={t('app.tabs.list')}
          onClick={(e) => openMenuBelow(e.currentTarget, tabListMenu())}
        >
          <ChevronDown size={15} />
        </button>
      )}
      <div className="tabstrip-actions">
        <button
          type="button"
          className="icon-btn"
          title={withShortcut(t('palette.title'), 'palette', t)}
          aria-label={t('palette.title')}
          onClick={() => usePalette.getState().show('commands')}
        >
          <Search size={16} />
        </button>
        <UpdateBadge />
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
      label: t('newDatabase.menu'),
      title: t('newDatabase.menuHint'),
      icon: <Database size={15} />,
      onClick: () => openNewDatabase(),
    },
    {
      label: t('files.open'),
      icon: <FileInput size={15} />,
      shortcut: shortcutText('open', t),
      onClick: () => void openSqlFiles(),
    },
    {
      label: t('dataFiles.open'),
      title: t('dataFiles.openHint'),
      icon: <FileSpreadsheet size={15} />,
      onClick: () => void chooseDataFiles(),
    },
    {
      label: t('dataFiles.workbenchOpen'),
      title: t('dataFiles.workbenchHint'),
      icon: <DatabaseZap size={15} />,
      onClick: () => void openWorkbench(),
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

/** Nom d'un onglet : connexion, « Fichiers » ou les deux côtés d'une comparaison. */
function tabLabel(tab: SessionTab): string {
  const t = translate;
  const name = (id: string | null | undefined) =>
    useConnections.getState().list.find((c) => c.id === id)?.name;
  if (tab.compare)
    return tab.compare.a.connectionId && tab.compare.b.connectionId
      ? `${name(tab.compare.a.connectionId) ?? '?'} ↔ ${name(tab.compare.b.connectionId) ?? '?'}`
      : t('compare.tab');
  if (tab.connectionId === null) return t('files.tab');
  return name(tab.connectionId) ?? '…';
}

/** Liste des onglets ouverts (barre trop pleine), rangés par groupe. */
function tabListMenu(): MenuItem[] {
  const { tabs, groups, activeId } = useTabs.getState();
  const items: MenuItem[] = [];
  for (const item of stripItems(
    tabs,
    groups.map((g) => ({ ...g, collapsed: false })),
    activeId,
  )) {
    if (item.kind === 'group') {
      items.push(`#${item.group.name}`);
      continue;
    }
    const connection = useConnections.getState().list.find((c) => c.id === item.tab.connectionId);
    items.push({
      label: tabLabel(item.tab),
      icon: connection ? (
        <ProviderBadge provider={connection.provider} size={16} />
      ) : (
        <FileText size={15} />
      ),
      shortcut: item.tab.id === activeId ? '●' : undefined,
      onClick: () => useTabs.getState().activate(item.tab.id),
    });
  }
  return items;
}

/** Nouveau groupe pour l'onglet : nom demandé, couleur libre. */
async function newGroupFor(tab: { id: string }) {
  const t = translate;
  const { groups, newGroup } = useTabs.getState();
  const name = await askText({
    title: t('app.tabs.groups.newTitle'),
    label: t('app.tabs.groups.name'),
    value: t('app.tabs.groups.defaultName', { n: groups.length + 1 }),
    confirm: t('app.tabs.groups.create'),
  });
  if (name?.trim()) newGroup([tab.id], name.trim(), nextColor(groups, CONNECTION_COLORS));
}

/** Entrées de groupe du menu d'un onglet. */
function groupMenu(tab: { id: string; group?: string }): MenuItem[] {
  const t = translate;
  const { groups, setGroup } = useTabs.getState();
  return [
    '-',
    {
      label: t('app.tabs.groups.new'),
      icon: <Group size={15} />,
      onClick: () => void newGroupFor(tab),
    },
    ...groups
      .filter((g) => g.id !== tab.group)
      .map((g): MenuItem => ({
        label: t('app.tabs.groups.addTo', { name: g.name }),
        icon: <span className="menu-dot" style={{ background: connectionColor(g.color) ?? '' }} />,
        onClick: () => setGroup(tab.id, g.id),
      })),
    tab.group
      ? {
          label: t('app.tabs.groups.remove'),
          icon: <Ungroup size={15} />,
          onClick: () => setGroup(tab.id, null),
        }
      : false,
  ];
}

/** En-tête d'un groupe : un clic le replie ou le déplie ; menu : nom, couleur, fermeture. */
function GroupChip({ group, count }: { group: TabGroup; count: number }) {
  const t = useT();
  const color = connectionColor(group.color) ?? 'var(--accent)';
  const { updateGroup, ungroup } = useTabs.getState();
  const menu = (e: React.MouseEvent) =>
    openMenu(e, [
      {
        label: group.collapsed ? t('app.tabs.groups.expand') : t('app.tabs.groups.collapse'),
        onClick: () => updateGroup(group.id, { collapsed: !group.collapsed }),
      },
      {
        label: t('app.tabs.groups.rename'),
        icon: <Pencil size={15} />,
        onClick: () =>
          void askText({
            title: t('app.tabs.groups.rename'),
            label: t('app.tabs.groups.name'),
            value: group.name,
            confirm: t('app.tabs.groups.renameConfirm'),
          }).then((name) => name?.trim() && updateGroup(group.id, { name: name.trim() })),
      },
      {
        colors: CONNECTION_COLORS,
        value: group.color,
        css: (c) => connectionColor(c) ?? '',
        label: (c) => (c ? t(`common.colors.${c as (typeof CONNECTION_COLORS)[number]}`) : ''),
        onPick: (c) => c && updateGroup(group.id, { color: c }),
      },
      '-',
      {
        label: t('app.tabs.groups.ungroup'),
        icon: <Ungroup size={15} />,
        onClick: () => ungroup(group.id),
      },
      {
        label: t('app.tabs.groups.close'),
        icon: <X size={15} />,
        danger: true,
        onClick: () => void closeGroup(group.id),
      },
    ]);
  return (
    <motion.button
      layout="position"
      type="button"
      className={`tab-group${group.collapsed ? ' collapsed' : ''}`}
      style={{ '--group': color } as React.CSSProperties}
      title={group.collapsed ? t('app.tabs.groups.expand') : t('app.tabs.groups.collapse')}
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.9 }}
      transition={{ duration: 0.16 }}
      onClick={() => updateGroup(group.id, { collapsed: !group.collapsed })}
      onContextMenu={menu}
    >
      <span className="tab-group-name">{group.name}</span>
      {group.collapsed && <span className="tab-group-count">{count}</span>}
    </motion.button>
  );
}

/** Ferme les onglets du groupe, un à un (transactions ouvertes demandées comme d'habitude). */
async function closeGroup(groupId: string) {
  for (const tab of useTabs.getState().tabs.filter((t) => t.group === groupId)) {
    await closeTab(tab.id);
  }
}

function SessionTabButton({
  tabId,
  group,
  active,
  dropTarget,
  onClick,
  onClose,
  onDragStart,
  onDragOver,
  onDrop,
}: {
  tabId: string;
  /** Groupe de l'onglet : sa couleur en haut de l'onglet. */
  group: TabGroup | null;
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
        group: found?.group,
        sheetCount: found?.sheets.length ?? 0,
      };
    }),
  );
  const connection = useConnections((s) => s.list.find((c) => c.id === tab.connectionId));
  const status = useSessions((s) => s.byTab[tab.id]?.status ?? 'idle');
  // Connexion trouvée coupée (rouverte à la prochaine instruction ou vérification).
  const lost = useSessions((s) => s.byTab[tab.id]?.lost);
  // Lecture seule levée pour la session (garde-fous) : jusqu'à quand.
  const writableUntil = useSessions((s) => s.byTab[tab.id]?.writableUntil);
  const color = connectionColor(connection?.color);
  const production = connection?.environment === 'production';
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
            ...groupMenu(tab),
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
              ...groupMenu(tab),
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
              ...groupMenu(tab),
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
        className={`tab session-tab${active ? ' active' : ''}${dropTarget ? ' drop' : ''}${color ? ' colored' : ''}${group ? ' in-group' : ''}`}
        style={
          {
            ...(color ? { '--conn': color } : {}),
            ...(group ? { '--group': connectionColor(group.color) ?? 'var(--accent)' } : {}),
          } as React.CSSProperties
        }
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
        {!compare && !files && production && (
          <span className="env-badge" title={t('safeguards.environments.production')}>
            {t('safeguards.badge')}
          </span>
        )}
        {!compare &&
          !files &&
          connection?.readOnly &&
          (writableUntil ? (
            <LockOpen
              size={13}
              className="tab-lock open"
              aria-label={t('safeguards.unlocked', { time: untilText(writableUntil) })}
            >
              <title>{t('safeguards.unlocked', { time: untilText(writableUntil) })}</title>
            </LockOpen>
          ) : (
            <Lock size={13} className="tab-lock" aria-label={t('safeguards.readOnlyBadge')}>
              <title>{t('safeguards.readOnlyBadge')}</title>
            </Lock>
          ))}
        {compare ? (
          comparing && <Spinner size={11} />
        ) : files ? (
          <span className="tree-count">{tab.sheetCount}</span>
        ) : status === 'connecting' ? (
          <Spinner size={11} />
        ) : (
          <span
            className={`status-dot ${status}${lost !== undefined && status === 'connected' ? ' lost' : ''}`}
            title={
              lost !== undefined && status === 'connected'
                ? `${t('app.status.lost')}\n${errorText(lost)}`
                : t(`app.status.${status}`)
            }
          />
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
