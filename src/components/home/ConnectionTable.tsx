import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronRight,
  Columns3,
  Ellipsis,
  Folder,
  FolderOpen,
  Pin,
  Plus,
  RotateCcw,
} from 'lucide-react';
import { memo, useMemo, type CSSProperties, type PointerEvent } from 'react';
import { currentLocale, useT, type Translate } from '../../i18n';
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
import { useConnections } from '../../store/connections';
import { selectionClick, useHomeSelection, useIsSelected } from '../../store/homeSelection';
import { useHome, type HomeColumn } from '../../store/home';
import { openTagEditor } from '../../store/tagEditor';
import { dragSelection, dropOnFolder } from '../../lib/folderActions';
import { startHomeDrag, useDropTarget, useHomeDrag } from '../../store/homeDrag';
import { useTabs } from '../../store/tabs';
import { openMenu, openMenuBelow, type MenuItem } from '../Menu';
import { connectionColor, ProviderBadge } from '../objectIcons';
import { HealthDot } from './HealthDot';
import { connectionMenu, folderMenu } from './homeMenus';
import { FolderSelect, SelectBox } from './SelectionBar';
import { TagChip } from './Tags';

/**
 * Colonnes de la vue liste ; `sort` : colonne triable, `width` : largeur par défaut (px). Le
 * nom prend la place qui reste (au moins `NAME_MIN`) : réduire ou masquer les autres colonnes
 * lui en donne davantage.
 */
const COLUMNS: { id: HomeColumn; sort?: SortKey; numeric?: boolean; width: number }[] = [
  { id: 'name', sort: 'name', width: 0 },
  { id: 'provider', sort: 'provider', width: 104 },
  { id: 'target', width: 220 },
  { id: 'tags', width: 170 },
  { id: 'lastUsed', sort: 'lastUsed', numeric: true, width: 100 },
  { id: 'opens', sort: 'opens', numeric: true, width: 86 },
  { id: 'queries', sort: 'queries', numeric: true, width: 96 },
  { id: 'average', sort: 'average', numeric: true, width: 86 },
];
type Column = (typeof COLUMNS)[number];

const NAME_MIN = 160;
const MIN_WIDTH = 48;
const MAX_WIDTH = 640;
/** Écart entre colonnes, marges de la ligne et colonne du menu (comme le CSS). */
const GAP = 10;
const PADDING = 22;
const MENU = 32;

/** Menu des colonnes : affichées ou masquées (le nom reste), largeurs d'origine. */
function columnsMenu(t: Translate, hidden: HomeColumn[]): MenuItem[] {
  const home = useHome.getState();
  return [
    `#${t('home.columnsMenu.title')}`,
    ...COLUMNS.filter((c) => c.id !== 'name').map((c): MenuItem => ({
      label: t(`home.columns.${c.id}`),
      icon: hidden.includes(c.id) ? <span className="menu-check-space" /> : <Check size={15} />,
      onClick: () => home.toggleColumn(c.id),
    })),
    '-',
    {
      label: t('home.columnsMenu.reset'),
      icon: <RotateCcw size={15} />,
      onClick: () => home.resetColumns(),
    },
  ];
}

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
  const hidden = useHome((s) => s.hidden);
  const widths = useHome((s) => s.widths);
  // Colonnes affichées et gabarit de la grille, partagé par l'en-tête et les lignes.
  const { columns, style } = useMemo(() => {
    const shown = COLUMNS.filter((c) => c.id === 'name' || !hidden.includes(c.id));
    const px = (c: Column) => widths[c.id] ?? c.width;
    const template = shown
      .map((c) => (c.id === 'name' ? `minmax(${NAME_MIN}px, 1fr)` : `${px(c)}px`))
      .join(' ');
    const min =
      NAME_MIN +
      shown.reduce((sum, c) => sum + (c.id === 'name' ? 0 : px(c)), 0) +
      MENU +
      GAP * shown.length +
      PADDING;
    return {
      columns: shown.map((c) => c.id),
      style: {
        '--columns': `${template} ${MENU}px`,
        '--table-min': `${min}px`,
      } as CSSProperties,
    };
  }, [hidden, widths]);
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
    <div className="connection-table" role="table" style={style}>
      <div
        className="connection-table-head"
        role="row"
        onContextMenu={(e) => openMenu(e, columnsMenu(t, hidden))}
      >
        {COLUMNS.filter((c) => columns.includes(c.id)).map((col) => (
          <div key={col.id} className="connection-table-th-cell">
            <SortHeader column={col} sort={sort} label={t(`home.columns.${col.id}`)} />
            {col.id !== 'name' && (
              <ResizeHandle column={col.id} width={widths[col.id] ?? col.width} />
            )}
          </div>
        ))}
        <button
          type="button"
          className="icon-btn small connection-table-columns"
          title={t('home.columnsMenu.title')}
          aria-label={t('home.columnsMenu.title')}
          onClick={(e) => openMenuBelow(e.currentTarget, columnsMenu(t, hidden))}
        >
          <Columns3 size={14} />
        </button>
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
            columns={columns}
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

/**
 * Poignée de largeur d'une colonne (bord droit de l'en-tête) : glisser pour la régler,
 * double-clic pour revenir à la largeur d'origine.
 */
function ResizeHandle({ column, width }: { column: HomeColumn; width: number }) {
  const t = useT();
  const start = (e: PointerEvent<HTMLSpanElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const handle = e.currentTarget;
    const x = e.clientX;
    handle.setPointerCapture(e.pointerId);
    const move = (ev: globalThis.PointerEvent) => {
      const next = Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width + ev.clientX - x)));
      useHome.getState().setWidth(column, next);
    };
    const end = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  };
  return (
    <span
      className="connection-table-resize"
      role="separator"
      aria-orientation="vertical"
      title={t('home.columnsMenu.resize')}
      onPointerDown={start}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={() => useHome.getState().setWidth(column, null)}
    />
  );
}

function SortHeader({ column, sort, label }: { column: Column; sort: Sort; label: string }) {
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
        <FolderSelect node={node} />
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
  columns,
  connection,
  depth,
  usage,
  lastUsed,
}: {
  /** Colonnes affichées, dans l'ordre (tableau stable : `memo` reste efficace). */
  columns: HomeColumn[];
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
  const pinned = useConnections((s) => s.pinned.includes(connection.id));
  const selecting = useHomeSelection((s) => s.active);
  const selected = useIsSelected(connection.id);
  // Cellules par colonne, affichées dans l'ordre des colonnes visibles.
  const cells: Record<HomeColumn, React.ReactNode> = {
    name: (
      <span key="name" className="connection-table-name" role="cell">
        {selecting && <SelectBox state={selected ? 'all' : 'none'} />}
        <ProviderBadge provider={connection.provider} size={18} />
        <span className="ellipsis">{connection.name}</span>
        {pinned && (
          <Pin size={12} className="connection-table-pin" aria-label={t('home.pinnedHint')} />
        )}
        <HealthDot id={connection.id} size={13} />
      </span>
    ),
    provider: (
      <span key="provider" role="cell" className="muted ellipsis">
        {t(`common.providers.${connection.provider}`)}
      </span>
    ),
    target: (
      <span
        key="target"
        role="cell"
        className="mono faint ellipsis"
        title={connectionTarget(connection)}
      >
        {connectionTarget(connection)}
      </span>
    ),
    // Clic sur les étiquettes : modifiées sur place (sans ouvrir la connexion).
    tags: (
      <button
        key="tags"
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
    ),
    lastUsed: (
      <span
        key="lastUsed"
        role="cell"
        className="numeric muted"
        title={lastUsed ? new Date(lastUsed).toLocaleString() : undefined}
      >
        {lastUsed ? relativeTime(lastUsed) : '—'}
      </span>
    ),
    opens: (
      <span key="opens" role="cell" className="numeric">
        {usage.opens ? usage.opens.toLocaleString(currentLocale()) : '—'}
      </span>
    ),
    queries: (
      <span key="queries" role="cell" className="numeric">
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
    ),
    average: (
      <span key="average" role="cell" className="numeric muted">
        {average === null ? '—' : formatDuration(average)}
      </span>
    ),
  };
  return (
    <div
      role="row"
      tabIndex={0}
      className={`connection-table-row${selected ? ' selected' : ''}`}
      aria-selected={selecting ? selected : undefined}
      style={
        {
          '--depth': depth,
          ...(color ? { '--conn': color } : {}),
        } as React.CSSProperties
      }
      // Pendant la sélection (ou Ctrl / ⌘ / Maj + clic) : cochée au lieu d'être ouverte.
      onClick={(e) => selectionClick(e, connection.id) || openTab()}
      // Entrée sur la ligne elle-même, pas sur un de ses boutons (étiquettes, menu).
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
      {columns.map((id) => cells[id])}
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
