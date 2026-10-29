import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  ChevronsDownUp,
  ChevronsUpDown,
  FileInput,
  FlaskConical,
  Folder,
  FolderInput,
  FolderPlus,
  GitCompareArrows,
  LayoutGrid,
  List,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { openCompare } from '../../lib/compareActions';
import {
  allFolders,
  filterTree,
  folderTree,
  matchesConnection,
  tagCounts,
  type ConnectionUsage,
  type FolderNode,
} from '../../lib/connectionList';
import { openSqlFiles } from '../../lib/fileActions';
import { createFolder } from '../../lib/folderActions';
import { connectionTarget } from '../../lib/format';
import { withShortcut } from '../../lib/shortcuts';
import type { SavedConnection } from '../../lib/types';
import { useConnections } from '../../store/connections';
import { useHistory } from '../../store/history';
import { useHome, type HomeView } from '../../store/home';
import { useHomeDrag } from '../../store/homeDrag';
import { useUi } from '../../store/ui';
import { ProviderBadge } from '../objectIcons';
import { Empty, Keys } from '../ui';
import { ConnectionTable } from './ConnectionTable';
import { FolderGrid } from './FolderGrid';
import { HomeStats } from './HomeStats';
import { TagEditor } from './TagEditor';
import { TagChip } from './Tags';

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
  const queryStats = useHistory((s) => s.stats);
  const view = useHome((s) => s.view);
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
  const tree = useMemo(() => folderTree(list, knownFolders), [list, knownFolders]);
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
  const tags = useMemo(() => tagCounts(list), [list]);

  return (
    <div className="home">
      <div className="home-inner">
        <header className="home-header">
          <img src="/datanuki.svg" alt="" className="home-logo" draggable={false} />
          <div className="grow">
            <h1>{t('home.title')}</h1>
            <p className="muted">{t('home.subtitle')}</p>
          </div>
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
            onClick={() => void openSqlFiles()}
            title={withShortcut(t('files.open'), 'open', t)}
          >
            <FileInput size={15} /> {t('home.openFile')}
          </button>
          <button type="button" className="btn" onClick={() => openCompare()}>
            <GitCompareArrows size={15} /> {t('home.compare')}
          </button>
          <button
            type="button"
            className="btn"
            title={t('home.importHint')}
            onClick={() => open({ kind: 'import-connections' })}
          >
            <FolderInput size={15} /> {t('home.import')}
          </button>
          <button
            type="button"
            className="btn primary"
            onClick={() => open({ kind: 'connection', open: true })}
          >
            <Plus size={15} /> {t('home.new')}
          </button>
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
              <button
                type="button"
                className="btn"
                onClick={() => open({ kind: 'import-connections' })}
              >
                <FolderInput size={15} /> {t('home.importFrom')}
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
      <button
        type="button"
        className="btn small"
        title={t('check.menuHint')}
        onClick={() => useUi.getState().open({ kind: 'check-connections' })}
      >
        <Activity size={14} /> {t('check.menu')}
      </button>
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
    </div>
  );
}

/** Étiquette qui suit le pointeur pendant le glisser-déposer d'une connexion ou d'un dossier. */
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
      ) : (
        <ProviderBadge provider={dragged.provider} size={16} />
      )}
      <span className="ellipsis">{dragged.label}</span>
    </div>,
    document.body,
  );
}
