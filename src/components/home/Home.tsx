import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  Layers,
  ChevronDown,
  ChevronsDownUp,
  ChevronsLeftRight,
  ChevronsRightLeft,
  ChevronsUpDown,
  FileInput,
  FlaskConical,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  GitCompareArrows,
  LayoutGrid,
  List,
  Plus,
  QrCode,
  LockKeyhole,
  UsersRound,
  Search,
  Wrench,
  X,
  ListChecks,
  FileSpreadsheet,
  Database,
  DatabaseZap,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useT, type Translate } from '../../i18n';
import { backend } from '../../lib/backend';
import { openCompare } from '../../lib/compareActions';
import {
  allFolders,
  compareConnections,
  filterTree,
  folderTree,
  matchesConnection,
  tagCounts,
  type ConnectionUsage,
  type FolderNode,
} from '../../lib/connectionList';
import { chooseDataFiles, openWorkbench } from '../../lib/dataFileActions';
import { openNewDatabase } from '../../lib/newDatabaseActions';
import { openSqlFiles } from '../../lib/fileActions';
import { displayOrder } from '../../lib/homeSelection';
import { extractShare } from '../../lib/share';
import { createFolder } from '../../lib/folderActions';
import { connectionTarget } from '../../lib/format';
import { comboKeys, shortcutText } from '../../lib/shortcuts';
import type { SavedConnection } from '../../lib/types';
import { useCollection, useCollectionNews } from '../../store/collection';
import { useConnections } from '../../store/connections';
import { useHistory } from '../../store/history';
import { useHome, type HomeView } from '../../store/home';
import { useHomeDrag } from '../../store/homeDrag';
import { useHomeSelection } from '../../store/homeSelection';
import { useSettings } from '../../store/settings';
import { useUi } from '../../store/ui';
import { openMenuBelow, type MenuItem } from '../Menu';
import { ProviderBadge } from '../objectIcons';
import { Empty, Keys } from '../ui';
import { ConnectionTable } from './ConnectionTable';
import { FolderGrid } from './FolderGrid';
import { HomeStats } from './HomeStats';
import { SelectionBar } from './SelectionBar';
import { TagEditor } from './TagEditor';
import { TagChip } from './Tags';
import { SeasonalLogo } from '../seasons/SeasonalLogo';
import { isMobile, useMobile } from '../../store/platform';

/** Menu « Fichier » de l'accueil : ouvrir un script, importer des connexions ou un partage. */
const fileMenu = (t: Translate): MenuItem[] => [
  {
    label: t('newDatabase.menu'),
    title: t('newDatabase.menuHint'),
    icon: <Database size={15} />,
    onClick: () => openNewDatabase(),
  },
  '-',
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
  '-',
  {
    label: t('import.menu'),
    title: t('home.importHint'),
    icon: <FolderInput size={15} />,
    onClick: () => useUi.getState().open({ kind: 'import-connections' }),
  },
  {
    label: t('share.importMenu'),
    icon: <QrCode size={15} />,
    onClick: () => useUi.getState().open({ kind: 'import-share' }),
  },
  // Un dossier à choisir : pas sur iPad.
  !isMobile() && {
    label: t('collection.menu'),
    title: t('collection.menuHint'),
    icon: <UsersRound size={15} />,
    onClick: () => useUi.getState().open({ kind: 'collection' }),
  },
];

/**
 * Menu « Outils » de l'accueil : comparer des schémas, exécuter un script sur plusieurs bases,
 * vérifier les connexions.
 */
const toolsMenu = (t: Translate): MenuItem[] => [
  {
    label: t('compare.new'),
    icon: <GitCompareArrows size={15} />,
    onClick: () => openCompare(),
  },
  {
    label: t('multiRun.menu'),
    title: t('multiRun.homeHint'),
    icon: <Layers size={15} />,
    onClick: () => useUi.getState().open({ kind: 'multi-run', sql: '' }),
  },
  {
    label: t('check.menu'),
    title: t('check.menuHint'),
    icon: <Activity size={15} />,
    onClick: () => useUi.getState().open({ kind: 'check-connections' }),
  },
  !isMobile() && {
    label: t('prerequisites.menu'),
    icon: <ListChecks size={15} />,
    onClick: () => useUi.getState().open({ kind: 'prerequisites' }),
  },
];

/** Collection d'équipe, une fois choisie : un clic l'ouvre ; ses nouveautés sont comptées. */
function CollectionButton() {
  const t = useT();
  const configured = useSettings((s) => !!s.teamConnections.trim());
  const locked = useCollection((s) => !!s.view?.locked || !!s.error);
  const news = useCollectionNews();
  const mobile = useMobile();
  if (!configured || mobile) return null;
  return (
    <button
      type="button"
      className="btn"
      title={news ? t('collection.news', { count: news }) : t('collection.menuHint')}
      onClick={() => useUi.getState().open({ kind: 'collection' })}
    >
      {locked ? <LockKeyhole size={15} /> : <UsersRound size={15} />} {t('collection.title')}
      {news > 0 && <span className="badge accent">{news}</span>}
    </button>
  );
}

/**
 * Accueil : connexions enregistrées, rangées dans des dossiers imbriqués (glisser-déposer,
 * menu « Déplacer vers… »), filtrées par texte et par étiquettes ; en tuiles ou en liste
 * détaillée avec des statistiques d'utilisation.
 */
export function Home() {
  const t = useT();
  const list = useConnections((s) => s.list);
  const knownFolders = useConnections((s) => s.folders);
  const lastUsed = useConnections((s) => s.lastUsed);
  const opens = useConnections((s) => s.opens);
  const pinned = useConnections((s) => s.pinned);
  const queryStats = useHistory((s) => s.stats);
  const view = useHome((s) => s.view);
  const wide = useHome((s) => s.wide);
  const chosenTags = useHome((s) => s.tags);
  const [query, setQuery] = useState('');
  const open = useUi((s) => s.open);

  // Astuce React : chaque calcul dérivé est mémorisé avec ses seules dépendances ; taper
  // dans la recherche ne reconstruit pas l'arborescence complète, seulement le filtre.
  const usage = useMemo(() => {
    const out: Record<string, ConnectionUsage> = {};
    for (const c of list) {
      const stats = queryStats[c.id];
      out[c.id] = {
        opens: opens[c.id] ?? 0,
        queries: stats?.queries ?? 0,
        errors: stats?.errors ?? 0,
        totalMs: stats?.totalMs ?? 0,
        lastQuery: stats?.lastQuery,
      };
    }
    return out;
  }, [list, opens, queryStats]);
  const tree = useMemo(() => folderTree(list, knownFolders, pinned), [list, knownFolders, pinned]);
  const filtering = query.trim() !== '' || chosenTags.length > 0;
  const shown = useMemo(
    () =>
      filterTree(
        tree,
        (c) => matchesConnection(c, connectionTarget(c), query, chosenTags),
        !filtering,
      ),
    [tree, query, chosenTags, filtering],
  );
  const visible = useMemo(() => (shown ? connectionsOf(shown) : []), [shown]);
  const selecting = useHomeSelection((s) => s.active);
  const collapsed = useHome((s) => s.collapsed);
  const sort = useHome((s) => s.sort);
  // Ordre affiché (plages au Maj+clic) : celui des tuiles, ou de la liste triée.
  const order = useMemo(() => {
    if (!shown) return [];
    const closed = (path: string) => !filtering && collapsed.includes(path);
    return view === 'list'
      ? displayOrder(shown, 'list', closed, compareConnections(sort, usage, lastUsed))
      : displayOrder(shown, 'grid', closed);
  }, [shown, view, filtering, collapsed, sort, usage, lastUsed]);
  useEffect(() => {
    useHomeSelection.getState().setOrder(order);
  }, [order]);
  // Accueil quitté : la sélection est abandonnée.
  useEffect(() => {
    return () => useHomeSelection.getState().stop();
  }, []);
  // Échap termine la sélection ; Ctrl+A (⌘A) coche les connexions affichées.
  useEffect(() => {
    if (!selecting) return;
    const onKey = (e: KeyboardEvent) => {
      if (useUi.getState().dialog || useUi.getState().confirmation) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, [contenteditable="true"], [role="menu"]')) return;
      if (e.key === 'Escape') useHomeSelection.getState().stop();
      else if (e.key.toLowerCase() === 'a' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        useHomeSelection.getState().set(useHomeSelection.getState().order);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selecting]);
  const tags = useMemo(() => tagCounts(list), [list]);

  // Un partage reçu (texte `DNK1.…` ou `DNK2.…`) collé sur l'accueil, hors d'un champ : fenêtre d'import.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, [contenteditable="true"]')) return;
      if (useUi.getState().dialog) return;
      const share = extractShare(e.clipboardData?.getData('text') ?? '');
      if (!share) return;
      e.preventDefault();
      useUi.getState().open({ kind: 'import-share', text: share });
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  return (
    <div className={`home${selecting ? ' selecting' : ''}`}>
      <div className={`home-inner${wide ? ' wide' : ''}`}>
        <header className="home-header">
          <SeasonalLogo className="home-logo" />
          <div className="grow">
            <h1>{t('home.title')}</h1>
            <p className="muted">{t('home.subtitle')}</p>
          </div>
          {/* Filtre et boutons groupés : ils passent à la ligne ensemble (fenêtre moyenne, iPad). */}
          <div className="home-actions">
            <label className="home-search">
              <Search size={14} />
              <input
                value={query}
                placeholder={t('home.search')}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <button
              type="button"
              className="btn"
              aria-haspopup="menu"
              onClick={(e) => openMenuBelow(e.currentTarget, fileMenu(t))}
            >
              <FolderOpen size={15} /> {t('home.fileMenu')} <ChevronDown size={13} />
            </button>
            <CollectionButton />
            <button
              type="button"
              className="btn"
              aria-haspopup="menu"
              onClick={(e) => openMenuBelow(e.currentTarget, toolsMenu(t))}
            >
              <Wrench size={15} /> {t('home.toolsMenu')} <ChevronDown size={13} />
            </button>
            <button
              type="button"
              className="btn primary"
              onClick={() => open({ kind: 'connection', open: true })}
            >
              <Plus size={15} /> {t('home.new')}
            </button>
          </div>
        </header>

        {backend.kind === 'demo' && (
          <div className="demo-banner">
            <FlaskConical size={15} /> {t('app.demo')}
          </div>
        )}

        {list.length === 0 ? (
          <Empty title={t('home.empty')}>
            <p>{t('home.emptyBody')}</p>
            <div className="empty-actions">
              <button
                type="button"
                className="btn primary"
                onClick={() => open({ kind: 'connection', open: true })}
              >
                <Plus size={15} /> {t('home.new')}
              </button>
              <button type="button" className="btn" onClick={() => openNewDatabase()}>
                <Database size={15} /> {t('newDatabase.menu')}
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => open({ kind: 'import-connections' })}
              >
                <FolderInput size={15} /> {t('home.importFrom')}
              </button>
              <button type="button" className="btn" onClick={() => open({ kind: 'import-share' })}>
                <QrCode size={15} /> {t('share.importMenu')}
              </button>
            </div>
          </Empty>
        ) : (
          <>
            <Toolbar tags={tags} chosen={chosenTags} tree={tree} view={view} />
            <AnimatePresence initial={false}>
              {view === 'list' && (
                <motion.div
                  key="stats"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.18 }}
                >
                  <HomeStats connections={visible} usage={usage} lastUsed={lastUsed} />
                </motion.div>
              )}
            </AnimatePresence>
            {!shown || (filtering && shown.total === 0) ? (
              <Empty
                icon={<Search size={28} />}
                title={query.trim() ? t('home.noMatch', { query }) : t('home.tags.noMatch')}
              />
            ) : view === 'list' ? (
              <ConnectionTable
                root={shown}
                usage={usage}
                lastUsed={lastUsed}
                forceOpen={filtering}
              />
            ) : (
              <FolderGrid root={shown} lastUsed={lastUsed} forceOpen={filtering} />
            )}
          </>
        )}

        <AnimatePresence>
          {selecting && list.length > 0 && <SelectionBar key="selection" visible={order} />}
        </AnimatePresence>

        <footer className="home-tips">
          <span className="faint">{t('home.tips.title')}</span>
          <span>
            <Keys name="run" /> {t('home.tips.run')}
          </span>
          <span>
            <Keys name="runScript" /> {t('home.tips.script')}
          </span>
          <span>
            <Keys name="explain" /> {t('home.tips.explain')}
          </span>
          <span>
            <Keys name="complete" /> {t('home.tips.complete')}
          </span>
          <span>
            <Keys name="save" /> {t('worksheets.save')}
          </span>
          <span>
            <Keys name="open" /> {t('home.tips.open')}
          </span>
        </footer>
      </div>
      <HomeDragGhost />
      <TagEditor />
    </div>
  );
}

/** Connexions d'une arborescence (filtrée), tous dossiers confondus. */
function connectionsOf(node: FolderNode): SavedConnection[] {
  return [...node.connections, ...node.folders.flatMap(connectionsOf)];
}

/** Filtre par étiquettes, nouveau dossier, tout replier, tuiles ou liste. */
/** Bouton « Sélectionner » : actions groupées (étiquettes, dossier, suppression…). */
function SelectToggle() {
  const t = useT();
  const active = useHomeSelection((s) => s.active);
  return (
    <button
      type="button"
      className={`btn small${active ? ' active' : ''}`}
      aria-pressed={active}
      title={t('home.selection.startHint', { mod: comboKeys({ mod: true, key: 'a' }, t)[0] })}
      onClick={() =>
        active ? useHomeSelection.getState().stop() : useHomeSelection.getState().start()
      }
    >
      <ListChecks size={14} /> {active ? t('home.selection.done') : t('home.selection.start')}
    </button>
  );
}

function Toolbar({
  tags,
  chosen,
  tree,
  view,
}: {
  tags: { tag: string; count: number }[];
  chosen: string[];
  tree: FolderNode;
  view: HomeView;
}) {
  const t = useT();
  const collapsed = useHome((s) => s.collapsed);
  const folders = useMemo(() => allFolders(tree), [tree]);
  const allClosed = folders.length > 0 && folders.every((f) => collapsed.includes(f));
  const isChosen = (tag: string) => chosen.some((c) => c.toLowerCase() === tag.toLowerCase());
  return (
    <div className="home-toolbar">
      <div className="home-tags">
        {tags.length > 0 && <span className="faint">{t('home.tags.filter')}</span>}
        {tags.map(({ tag, count }) => (
          <TagChip
            key={tag}
            tag={tag}
            count={count}
            active={isChosen(tag)}
            onClick={() => useHome.getState().toggleTag(tag)}
          />
        ))}
        {chosen.length > 0 && (
          <button
            type="button"
            className="btn small ghost"
            onClick={() => useHome.getState().clearTags()}
          >
            <X size={13} /> {t('home.tags.clear')}
          </button>
        )}
      </div>
      <SelectToggle />
      <button type="button" className="btn small" onClick={() => void createFolder()}>
        <FolderPlus size={14} /> {t('home.folders.new')}
      </button>
      {folders.length > 0 && (
        <button
          type="button"
          className="icon-btn"
          title={allClosed ? t('home.folders.expandAll') : t('home.folders.collapseAll')}
          aria-label={allClosed ? t('home.folders.expandAll') : t('home.folders.collapseAll')}
          onClick={() => useHome.getState().setCollapsed(allClosed ? [] : folders)}
        >
          {allClosed ? <ChevronsUpDown size={16} /> : <ChevronsDownUp size={16} />}
        </button>
      )}
      <div className="segmented" role="radiogroup" aria-label={t('home.views.label')}>
        {(
          [
            ['grid', LayoutGrid],
            ['list', List],
          ] as const
        ).map(([value, Icon]) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={view === value}
            className={view === value ? 'active' : ''}
            title={t(`home.views.${value}`)}
            onClick={() => useHome.getState().setView(value)}
          >
            <Icon size={14} /> {t(`home.views.${value}`)}
          </button>
        ))}
      </div>
      <WidthToggle />
    </div>
  );
}

/** Bascule « <> » / « >< » : contenu sur toute la largeur de la fenêtre, ou centré. */
function WidthToggle() {
  const t = useT();
  const wide = useHome((s) => s.wide);
  const label = wide ? t('home.width.narrow') : t('home.width.wide');
  return (
    <button
      type="button"
      className="icon-btn"
      aria-pressed={wide}
      title={label}
      aria-label={label}
      onClick={() => useHome.getState().setWide(!wide)}
    >
      {wide ? <ChevronsRightLeft size={16} /> : <ChevronsLeftRight size={16} />}
    </button>
  );
}

/**
 * Étiquette qui suit le pointeur pendant le glisser-déposer d'une connexion, de la sélection
 * (« 12 connexions sélectionnées ») ou d'un dossier.
 */
function HomeDragGhost() {
  const dragged = useHomeDrag((s) => s.dragged);
  const x = useHomeDrag((s) => s.x);
  const y = useHomeDrag((s) => s.y);
  const over = useHomeDrag((s) => s.over !== null);
  if (!dragged) return null;
  return createPortal(
    <div
      className={`drag-ghost${over ? ' over' : ''}`}
      style={{ transform: `translate(${x + 14}px, ${y + 10}px)` }}
    >
      {dragged.kind === 'folder' ? (
        <Folder size={14} className="home-folder-icon" />
      ) : dragged.kind === 'selection' ? (
        <Layers size={14} className="home-folder-icon" />
      ) : (
        <ProviderBadge provider={dragged.provider} size={16} />
      )}
      <span className="ellipsis">{dragged.label}</span>
    </div>,
    document.body,
  );
}
