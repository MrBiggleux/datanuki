import { ArrowDown, ArrowUp, ChevronRight, Ellipsis, Folder, FolderOpen, Plus } from 'lucide-react';
import { memo, useMemo } from 'react';
import { currentLocale, useT } from '../../i18n';
import {
  averageMs,
  compareConnections,
  normalizeFolder,
  NO_USAGE,
  type ConnectionUsage,
  type FolderNode,
  type Sort,
  type SortKey,
} from '../../lib/connectionList';
import { connectionTarget, formatDuration, relativeTime } from '../../lib/format';
import type { SavedConnection } from '../../lib/types';
import { useHome } from '../../store/home';
import { openTagEditor } from '../../store/tagEditor';
import { dropOnFolder } from '../../lib/folderActions';
import { startHomeDrag, useDropTarget, useHomeDrag } from '../../store/homeDrag';
import { useTabs } from '../../store/tabs';
import { openMenu, openMenuBelow } from '../Menu';
import { connectionColor, ProviderBadge } from '../objectIcons';
import { HealthDot } from './HealthDot';
import { connectionMenu, folderMenu } from './homeMenus';
import { TagChip } from './Tags';

type ColumnId = SortKey | 'target' | 'tags';

/** Colonnes de la vue liste ; `sort` : colonne triable. */
const COLUMNS: { id: ColumnId; sort?: SortKey; numeric?: boolean }[] = [
  { id: 'name', sort: 'name' },
  { id: 'provider', sort: 'provider' },
  { id: 'target' },
  { id: 'tags' },
  { id: 'lastUsed', sort: 'lastUsed', numeric: true },
  { id: 'opens', sort: 'opens', numeric: true },
  { id: 'queries', sort: 'queries', numeric: true },
  { id: 'average', sort: 'average', numeric: true },
];

/**
 * Vue en liste : une ligne par dossier (repliable, glissable, cible de dépôt) et par
 * connexion, avec ses statistiques ; tri par colonne dans chaque dossier.
 */
export function ConnectionTable({
  root,
  usage,
  lastUsed,
  forceOpen,
}: {
  root: FolderNode;
  usage: Record<string, ConnectionUsage>;
  lastUsed: Record<string, number>;
  forceOpen: boolean;
}) {
  const t = useT();
  const sort = useHome((s) => s.sort);
  const collapsed = useHome((s) => s.collapsed);
  const dragging = useHomeDrag((s) => s.dragged !== null);
  const rootOver = useDropTarget('');
  const order = useMemo(() => compareConnections(sort, usage, lastUsed), [sort, usage, lastUsed]);

  // Lignes aplaties : dossiers (dans l'ordre alphabétique) puis connexions triées.
  const rows = useMemo(() => {
    const out: (
      | { kind: 'folder'; node: FolderNode }
      | { kind: 'connection'; c: SavedConnection; depth: number }
    )[] = [];
    const walk = (node: FolderNode) => {
      for (const folder of node.folders) {
        out.push({ kind: 'folder', node: folder });
        if (forceOpen || !collapsed.includes(folder.path)) walk(folder);
      }
      for (const c of [...node.connections].sort(order))
        out.push({ kind: 'connection', c, depth: node.depth });
    };
    walk(root);
    return out;
  }, [root, collapsed, forceOpen, order]);

  return (
    <div className="connection-table" role="table">
      <div className="connection-table-head" role="row">
        {COLUMNS.map((col) => (
          <SortHeader key={col.id} column={col} sort={sort} label={t(`home.columns.${col.id}`)} />
        ))}
        <span />
      </div>
      {rows.map((row) =>
        row.kind === 'folder' ? (
          <FolderRow
            key={`f|${row.node.path}`}
            node={row.node}
            closed={!forceOpen && collapsed.includes(row.node.path)}
          />
        ) : (
          <ConnectionRow
            key={row.c.id}
            connection={row.c}
            depth={row.depth}
            usage={usage[row.c.id] ?? NO_USAGE}
            lastUsed={lastUsed[row.c.id]}
          />
        ),
      )}
      {dragging && root.folders.length > 0 && (
        <div
          className={`connection-table-drop faint${rootOver ? ' drop-over' : ''}`}
          data-folder-drop=""
        >
          {t('home.folders.dropHere')}
        </div>
      )}
    </div>
  );
}

function SortHeader({
  column,
  sort,
  label,
}: {
  column: (typeof COLUMNS)[number];
  sort: Sort;
  label: string;
}) {
  if (!column.sort)
    return (
      <span role="columnheader" className="connection-table-th">
        {label}
      </span>
    );
  const active = sort.key === column.sort;
  const Arrow = sort.desc ? ArrowDown : ArrowUp;
  return (
    <button
      type="button"
      role="columnheader"
      aria-sort={active ? (sort.desc ? 'descending' : 'ascending') : 'none'}
      className={`connection-table-th sortable${column.numeric ? ' numeric' : ''}${active ? ' active' : ''}`}
      onClick={() => useHome.getState().sortBy(column.sort!)}
    >
      {label}
      {active && <Arrow size={12} />}
    </button>
  );
}

function FolderRow({ node, closed }: { node: FolderNode; closed: boolean }) {
  const t = useT();
  const over = useDropTarget(node.path);
  const Icon = closed ? Folder : FolderOpen;
  return (
    <div
      role="row"
      className={`connection-table-row folder${over ? ' drop-over' : ''}`}
      data-folder-drop={node.path}
      style={{ '--depth': node.depth - 1 } as React.CSSProperties}
      onClick={() => useHome.getState().toggleFolder(node.path)}
      onPointerDown={(e) =>
        startHomeDrag(e, { kind: 'folder', path: node.path, label: node.name }, dropOnFolder)
      }
      onContextMenu={(e) => openMenu(e, folderMenu(t, node.path, e.currentTarget))}
    >
      <span className="connection-table-name" role="cell">
        <ChevronRight size={13} className={`tree-chevron${closed ? '' : ' open'}`} />
        <Icon size={15} className="home-folder-icon" />
        <strong className="ellipsis">{node.name}</strong>
        <span className="home-folder-count">{node.total}</span>
      </span>
      <button
        type="button"
        className="icon-btn small connection-table-menu"
        aria-label={t('home.folders.menu')}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          openMenuBelow(e.currentTarget, folderMenu(t, node.path, e.currentTarget));
        }}
      >
        <Ellipsis size={15} />
      </button>
    </div>
  );
}

/** Ligne d'une connexion. Astuce React : `memo` évite de redessiner les lignes inchangées. */
const ConnectionRow = memo(function ConnectionRow({
  connection,
  depth,
  usage,
  lastUsed,
}: {
  connection: SavedConnection;
  depth: number;
  usage: ConnectionUsage;
  lastUsed?: number;
}) {
  const t = useT();
  const color = connectionColor(connection.color);
  const average = averageMs(usage);
  const tags = connection.tags ?? [];
  const openTab = () => useTabs.getState().open(connection.id);
  return (
    <div
      role="row"
      tabIndex={0}
      className="connection-table-row"
      style={
        {
          '--depth': depth,
          ...(color ? { '--conn': color } : {}),
        } as React.CSSProperties
      }
      onClick={openTab}
      // Entrée sur la ligne elle-même, pas sur un de ses boutons (étiquettes, menu).
      onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && openTab()}
      onPointerDown={(e) =>
        startHomeDrag(
          e,
          {
            kind: 'connection',
            id: connection.id,
            label: connection.name,
            folder: normalizeFolder(connection.folder),
            provider: connection.provider,
          },
          dropOnFolder,
        )
      }
      onContextMenu={(e) => openMenu(e, connectionMenu(t, connection, e.currentTarget))}
    >
      <span className="connection-table-name" role="cell">
        <ProviderBadge provider={connection.provider} size={18} />
        <span className="ellipsis">{connection.name}</span>
        <HealthDot id={connection.id} size={13} />
      </span>
      <span role="cell" className="muted ellipsis">
        {t(`common.providers.${connection.provider}`)}
      </span>
      <span role="cell" className="mono faint ellipsis" title={connectionTarget(connection)}>
        {connectionTarget(connection)}
      </span>
      {/* Clic sur les étiquettes : modifiées sur place (sans ouvrir la connexion). */}
      <button
        type="button"
        role="cell"
        className={`connection-table-tags${tags.length ? '' : ' empty'}`}
        title={tags.length ? tags.join(', ') : t('home.tags.edit')}
        aria-label={t('home.tags.editTitle', { name: connection.name })}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          openTagEditor(connection.id, e.currentTarget);
        }}
      >
        {tags.slice(0, 2).map((tag) => (
          <TagChip key={tag} tag={tag} />
        ))}
        {tags.length > 2 && <span className="faint">+{tags.length - 2}</span>}
        <Plus size={13} className="connection-table-tags-add" />
      </button>
      <span
        role="cell"
        className="numeric muted"
        title={lastUsed ? new Date(lastUsed).toLocaleString() : undefined}
      >
        {lastUsed ? relativeTime(lastUsed) : '—'}
      </span>
      <span role="cell" className="numeric">
        {usage.opens ? usage.opens.toLocaleString(currentLocale()) : '—'}
      </span>
      <span role="cell" className="numeric">
        {usage.queries ? usage.queries.toLocaleString(currentLocale()) : '—'}
        {usage.errors > 0 && (
          <span
            className="connection-table-errors"
            title={t('home.stats.errorsTitle', { count: usage.errors })}
          >
            {' '}
            ({usage.errors})
          </span>
        )}
      </span>
      <span role="cell" className="numeric muted">
        {average === null ? '—' : formatDuration(average)}
      </span>
      <button
        type="button"
        className="icon-btn small connection-table-menu"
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
