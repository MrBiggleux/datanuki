import { AnimatePresence, motion } from 'motion/react';
import { ChevronRight, Ellipsis, Folder, FolderOpen, Pin } from 'lucide-react';
import { memo, useMemo } from 'react';
import { useT } from '../../i18n';
import { normalizeFolder, type FolderNode } from '../../lib/connectionList';
import { dragSelection, dropOnFolder } from '../../lib/folderActions';
import { connectionTarget, relativeTime } from '../../lib/format';
import type { SavedConnection } from '../../lib/types';
import { openWorksheet } from '../../lib/worksheetActions';
import { useConnections } from '../../store/connections';
import { selectionClick, useHomeSelection, useIsSelected } from '../../store/homeSelection';
import { useHome } from '../../store/home';
import { startHomeDrag, useDropTarget, useHomeDrag } from '../../store/homeDrag';
import { useTabs } from '../../store/tabs';
import { useWorksheets } from '../../store/worksheets';
import { useAnimations } from '../../hooks/useTheme';
import { openMenu, openMenuBelow } from '../Menu';
import { connectionColor, ProviderBadge } from '../objectIcons';
import { HealthDot } from './HealthDot';
import { connectionMenu, folderMenu } from './homeMenus';
import { FolderSelect, SelectBox } from './SelectionBar';
import { TagChip } from './Tags';

/**
 * Vue en tuiles : dossiers repliables (glissables, cibles de dépôt), puis les connexions
 * hors dossier.
 */
export function FolderGrid({
  root,
  lastUsed,
  forceOpen,
}: {
  root: FolderNode;
  lastUsed: Record<string, number>;
  forceOpen: boolean;
}) {
  const t = useT();
  const dragging = useHomeDrag((s) => s.dragged !== null);
  const over = useDropTarget('');
  const showRoot = root.connections.length > 0 || (dragging && root.folders.length > 0);
  return (
    <div className="home-folders">
      {root.folders.map((folder) => (
        <FolderSection key={folder.path} node={folder} lastUsed={lastUsed} forceOpen={forceOpen} />
      ))}
      {showRoot && (
        <section className={`home-group${over ? ' drop-over' : ''}`} data-folder-drop="">
          {root.folders.length > 0 && <h2>{t('home.noFolder')}</h2>}
          {root.connections.length > 0 ? (
            <CardGrid connections={root.connections} lastUsed={lastUsed} />
          ) : (
            <div className="home-drop-hint faint">{t('home.folders.dropHere')}</div>
          )}
        </section>
      )}
    </div>
  );
}

/** Dossier : en-tête (replier, menu, glisser) et contenu animé. */
function FolderSection({
  node,
  lastUsed,
  forceOpen,
}: {
  node: FolderNode;
  lastUsed: Record<string, number>;
  forceOpen: boolean;
}) {
  const t = useT();
  const animations = useAnimations();
  const closed = useHome((s) => s.collapsed.includes(node.path)) && !forceOpen;
  const over = useDropTarget(node.path);
  const Icon = closed ? Folder : FolderOpen;
  return (
    <section className={`home-folder${over ? ' drop-over' : ''}`} data-folder-drop={node.path}>
      <div
        className="home-folder-head"
        onPointerDown={(e) =>
          startHomeDrag(e, { kind: 'folder', path: node.path, label: node.name }, dropOnFolder)
        }
        onContextMenu={(e) => openMenu(e, folderMenu(t, node.path, e.currentTarget))}
      >
        <FolderSelect node={node} />
        <button
          type="button"
          className="home-folder-toggle"
          aria-expanded={!closed}
          onClick={() => useHome.getState().toggleFolder(node.path)}
        >
          <ChevronRight size={14} className={`tree-chevron${closed ? '' : ' open'}`} />
          <Icon size={16} className="home-folder-icon" />
          <span className="ellipsis">{node.name}</span>
          <span className="home-folder-count">{node.total}</span>
        </button>
        <button
          type="button"
          className="icon-btn small home-folder-menu"
          aria-label={t('home.folders.menu')}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => openMenuBelow(e.currentTarget, folderMenu(t, node.path, e.currentTarget))}
        >
          <Ellipsis size={15} />
        </button>
      </div>
      <AnimatePresence initial={false}>
        {!closed && (
          <motion.div
            className="home-folder-body"
            initial={animations ? { height: 0, opacity: 0 } : false}
            animate={{ height: 'auto', opacity: 1 }}
            exit={animations ? { height: 0, opacity: 0 } : undefined}
            transition={{ duration: 0.18 }}
          >
            {node.connections.length > 0 && (
              <CardGrid connections={node.connections} lastUsed={lastUsed} />
            )}
            {node.folders.map((folder) => (
              <FolderSection
                key={folder.path}
                node={folder}
                lastUsed={lastUsed}
                forceOpen={forceOpen}
              />
            ))}
            {node.total === 0 && (
              <div className="home-drop-hint faint">{t('home.folders.empty')}</div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

function CardGrid({
  connections,
  lastUsed,
}: {
  connections: SavedConnection[];
  lastUsed: Record<string, number>;
}) {
  const animations = useAnimations();
  return (
    <div className="connection-grid">
      {connections.map((c, i) => (
        <motion.div
          key={c.id}
          initial={animations ? { opacity: 0, y: 8 } : false}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: Math.min(i, 12) * 0.025, duration: 0.2 }}
        >
          <ConnectionCard connection={c} lastUsed={lastUsed[c.id]} />
        </motion.div>
      ))}
    </div>
  );
}

/** Tuile d'une connexion : clic pour ouvrir, glisser pour ranger, menu. */
const ConnectionCard = memo(function ConnectionCard({
  connection,
  lastUsed,
}: {
  connection: SavedConnection;
  lastUsed?: number;
}) {
  const t = useT();
  const color = connectionColor(connection.color);
  const sheets = useWorksheets(
    (s) => s.list.filter((w) => w.connectionId === connection.id).length,
  );
  // Astuce React : le sélecteur renvoie la liste (stable) ; le filtre est mémorisé à part,
  // un tableau recréé par le sélecteur redessinerait la carte en boucle.
  const all = useWorksheets((s) => s.list);
  const pinned = useMemo(
    () => all.filter((w) => w.connectionId === connection.id && w.pinned),
    [all, connection.id],
  );
  const openTab = () => useTabs.getState().open(connection.id);
  const tags = connection.tags ?? [];
  const pinnedConnection = useConnections((s) => s.pinned.includes(connection.id));
  const selecting = useHomeSelection((s) => s.active);
  const selected = useIsSelected(connection.id);

  return (
    <div
      className={`connection-card${selected ? ' selected' : ''}`}
      role="button"
      tabIndex={0}
      aria-pressed={selecting ? selected : undefined}
      style={color ? ({ '--conn': color } as React.CSSProperties) : undefined}
      // Pendant la sélection (ou Ctrl / ⌘ / Maj + clic) : cochée au lieu d'être ouverte.
      onClick={(e) => selectionClick(e, connection.id) || openTab()}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter') void (selectionClick(e, connection.id) || openTab());
        if (e.key === ' ' && selecting) {
          e.preventDefault();
          useHomeSelection.getState().click(connection.id, e.shiftKey);
        }
      }}
      // Glisser : la connexion seule, ou toute la sélection depuis une connexion cochée.
      onPointerDown={(e) =>
        !e.ctrlKey &&
        !e.metaKey &&
        !e.shiftKey &&
        (selecting
          ? selected && dragSelection(e)
          : startHomeDrag(
              e,
              {
                kind: 'connection',
                id: connection.id,
                label: connection.name,
                folder: normalizeFolder(connection.folder),
                provider: connection.provider,
              },
              dropOnFolder,
            ))
      }
      onContextMenu={(e) => openMenu(e, connectionMenu(t, connection, e.currentTarget))}
    >
      <span className="card-select">
        <SelectBox state={selected ? 'all' : 'none'} />
      </span>
      <span className="connection-card-badge">
        <ProviderBadge provider={connection.provider} size={38} />
        <HealthDot id={connection.id} />
      </span>
      <div className="connection-card-text">
        <div className="connection-card-name ellipsis">{connection.name}</div>
        <div className="connection-card-target mono ellipsis">{connectionTarget(connection)}</div>
        <div className="connection-card-meta faint ellipsis">
          {t(`common.providers.${connection.provider}`)} ·{' '}
          {lastUsed ? t('home.lastUsed', { when: relativeTime(lastUsed) }) : t('home.never')}
          {sheets > 0 && ` · ${t('worksheets.count', { count: sheets })}`}
        </div>
        {tags.length > 0 && (
          <div className="connection-card-tags">
            {tags.slice(0, 3).map((tag) => (
              <TagChip key={tag} tag={tag} />
            ))}
            {tags.length > 3 && <span className="faint">+{tags.length - 3}</span>}
          </div>
        )}
        {pinned.length > 0 && (
          <div className="connection-card-pins" aria-label={t('worksheets.pinnedOn')}>
            {pinned.slice(0, 3).map((w) => (
              <button
                key={w.id}
                type="button"
                className="connection-card-pin"
                title={w.sql.slice(0, 400)}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  openWorksheet(w);
                }}
              >
                <Pin size={11} />
                <span className="ellipsis">{w.name}</span>
              </button>
            ))}
            {pinned.length > 3 && <span className="faint">+{pinned.length - 3}</span>}
          </div>
        )}
      </div>
      {/* Épingle en un clic, comme l'étoile des favoris de l'arborescence. */}
      <button
        type="button"
        className={`connection-card-pinned${pinnedConnection ? ' on' : ''}`}
        title={pinnedConnection ? t('home.pinnedHint') : t('home.pinHint')}
        aria-label={pinnedConnection ? t('home.unpin') : t('home.pin')}
        aria-pressed={pinnedConnection}
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          useConnections.getState().togglePinned(connection.id);
        }}
      >
        <Pin size={14} />
      </button>
      <button
        type="button"
        className="icon-btn small connection-card-menu"
        aria-label={t('common.edit')}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          openMenuBelow(e.currentTarget, connectionMenu(t, connection, e.currentTarget));
        }}
      >
        <Ellipsis size={15} />
      </button>
    </div>
  );
});
