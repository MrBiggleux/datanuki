import {
  ArrowDownUp,
  Braces,
  Check,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  CopyPlus,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Globe,
  Pencil,
  Plug,
  Plus,
  RefreshCw,
  Search,
  TextCursorInput,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { duplicateSnippet, toPersonal, toTeam } from '../../lib/library';
import { editorOf, insertSnippet, statementsToRun } from '../../lib/editors';
import {
  deleteSnippetFolder,
  draftSnippet,
  dropInSnippetFolder,
  moveSnippet,
  newSnippetFolder,
  openSnippet,
  renameSnippetFolder,
} from '../../lib/snippetActions';
import { groupSnippets, scopeOf, snippetRows, SNIPPET_SORTS } from '../../lib/snippets';
import { PROVIDER_DIALECTS } from '../../lib/sql/dialect';
import type { SavedConnection, Snippet } from '../../lib/types';
import { useSnippetDrag, useSnippetDropTarget, startSnippetDrag } from '../../store/snippetDrag';
import { useConnections } from '../../store/connections';
import { useSettings } from '../../store/settings';
import { useSnippetFolders, useSnippets } from '../../store/snippets';
import type { TabShape } from '../../store/tabs';
import { errorText, notify } from '../../store/toasts';
import { confirm, useUi } from '../../store/ui';
import { openMenu, openMenuBelow, type MenuItem } from '../Menu';
import { CONNECTION_COLORS, ProviderBadge, connectionColor } from '../objectIcons';
import { SnippetIcon } from '../snippetIcons';
import { Empty, Segmented } from '../ui';
import { isMobile } from '../../store/platform';

/**
 * Snippets de la base de l'onglet (ou tous), rangés par dossier : un clic les insère dans la
 * feuille, leurs champs `${nom}` se remplissent ensuite (Tab). Clic droit partout (fond,
 * dossier, snippet) : créer un dossier, un sous-dossier, un snippet, renommer, déplacer,
 * colorer un dossier, supprimer. Un snippet ou un dossier se glisse sur un autre dossier
 * (ou sous la liste : hors dossier).
 */
export function SnippetList({
  tab,
  connection,
}: {
  tab: TabShape;
  connection: SavedConnection | undefined;
}) {
  const t = useT();
  const list = useSnippets((s) => s.list);
  const emptyFolders = useSnippetFolders((s) => s.empty);
  const colors = useSnippetFolders((s) => s.colors);
  // Astuce React : un sélecteur zustand étroit (un booléen) ne redessine le panneau qu'au
  // début et à la fin du glisser, pas à chaque mouvement du pointeur.
  const dragging = useSnippetDrag((s) => s.dragged !== null);
  const dropRoot = useSnippetDropTarget('');
  const [filter, setFilter] = useState('');
  const [all, setAll] = useState(false);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const target = useMemo(
    () => ({ connectionId: tab.connectionId, provider: connection?.provider ?? null }),
    [tab.connectionId, connection?.provider],
  );
  const groups = useMemo(
    () => groupSnippets(list, target, filter, all, emptyFolders),
    [list, target, filter, all, emptyFolders],
  );
  const sort = useSnippetFolders((s) => s.sort);
  // Lignes du panneau : à chaque niveau, sous-dossiers puis snippets triés ; pendant un
  // filtre, tout est déplié (rien de trouvé ne reste caché).
  const rows = useMemo(
    () => snippetRows(groups, sort, filter ? undefined : collapsed),
    [groups, sort, filter, collapsed],
  );
  // Bibliothèque d'équipe (dossier des réglages) : même filtre et même portée, dossiers repliés
  // à part.
  // Source de la bibliothèque : un dossier, ou la table d'une base (connexion enregistrée).
  const teamDir = useSettings((s) =>
    s.teamLibrarySource === 'database'
      ? s.teamLibraryConnection &&
        `${s.teamLibraryTable.trim() || 'DATANUKI_SNIPPETS'} · ${s.teamLibraryConnection}`
      : s.teamLibrary.trim(),
  );
  const teamDatabase = useSettings((s) => s.teamLibrarySource === 'database');
  const teamMissing = useSnippets((s) => s.teamMissing);
  const [creating, setCreating] = useState(false);
  const createTable = () => {
    setCreating(true);
    void useSnippets
      .getState()
      .createTeamTable()
      .then(() => notify.flash(t('snippets.team.created')))
      .catch((error: unknown) => notify.error(t('snippets.team.createTable'), error))
      .finally(() => setCreating(false));
  };
  const team = useSnippets((s) => s.team);
  const teamError = useSnippets((s) => s.teamError);
  const connections = useConnections((s) => s.list);
  const teamConnection = useSettings((s) => s.teamLibraryConnection);
  const teamTitle =
    teamDatabase && teamDir
      ? teamDir.replace(
          teamConnection,
          connections.find((c) => c.id === teamConnection)?.name ?? teamConnection,
        )
      : teamDir;
  const [teamCollapsed, setTeamCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const teamGroups = useMemo(
    () => groupSnippets(team, target, filter, all, []),
    [team, target, filter, all],
  );
  const teamRows = useMemo(
    () => snippetRows(teamGroups, sort, filter ? undefined : teamCollapsed),
    [teamGroups, sort, filter, teamCollapsed],
  );
  const toggleTeam = (path: string) =>
    setTeamCollapsed((set) => {
      const next = new Set(set);
      if (!next.delete(path)) next.add(path);
      return next;
    });
  // Choix de la source : un dossier tout de suite, une base dans les réglages (connexion, table).
  const pickTeamDir = async () => {
    if (teamDatabase || isMobile()) {
      useUi.getState().open({ kind: 'settings', section: 'editor' });
      return;
    }
    const dir = await backend.pickDirectory(t('snippets.team.pick'));
    if (dir) useSettings.getState().set({ teamLibrary: dir });
  };
  const refreshTeam = () =>
    void useSnippets
      .getState()
      .loadTeam()
      .then(() => notify.flash(t('snippets.team.refreshed')));
  const toggle = (path: string) =>
    setCollapsed((set) => {
      const next = new Set(set);
      if (!next.delete(path)) next.add(path);
      return next;
    });
  const open = (snippet: Snippet) => openSnippet(snippet, tab.id, tab.connectionId);
  const expand = (path: string) =>
    setCollapsed((set) => {
      const next = new Set(set);
      next.delete(path);
      return next;
    });

  // Nouveau snippet depuis l'éditeur : la sélection, sinon l'instruction sous le curseur.
  const fromSelection = (folder: string | null = null) => {
    const view = editorOf(tab.activeSheet);
    if (!view) return open(draftSnippet(connection, folder));
    const dialect = connection ? PROVIDER_DIALECTS[connection.provider] : 'sql';
    const text = statementsToRun(view, dialect, false)[0]?.text ?? '';
    open(draftSnippet(connection, folder, text.trim()));
  };

  // Entrées communes : créer un snippet ou un dossier (dans `folder`, sinon à la racine).
  const creation = (folder: string | null): MenuItem[] => [
    {
      label: t(folder ? 'snippets.newHere' : 'snippets.new'),
      icon: <Plus size={15} />,
      onClick: () => open(draftSnippet(connection, folder)),
    },
    {
      label: t('snippets.newFromSelection'),
      icon: <TextCursorInput size={15} />,
      onClick: () => fromSelection(folder),
    },
    {
      label: t(folder ? 'snippets.folders.newSub' : 'snippets.folders.new'),
      icon: <FolderPlus size={15} />,
      onClick: () =>
        void newSnippetFolder(folder).then(() => {
          if (folder) expand(folder);
        }),
    },
  ];

  // Fond du panneau (hors dossier et snippet).
  const backgroundMenu = (e: React.MouseEvent) =>
    openMenu(e, [
      ...creation(null),
      '-',
      {
        label: t('snippets.folders.collapseAll'),
        icon: <ChevronsDownUp size={15} />,
        disabled: groups.folders.length === 0,
        onClick: () => setCollapsed(new Set(groups.folders.map((f) => f.path))),
      },
      {
        label: t('snippets.folders.expandAll'),
        icon: <ChevronsUpDown size={15} />,
        disabled: collapsed.size === 0,
        onClick: () => setCollapsed(new Set()),
      },
      '-',
      {
        label: teamDir ? t('snippets.team.change') : t('snippets.team.choose'),
        icon: <Users size={15} />,
        onClick: () => void pickTeamDir(),
      },
    ]);

  const folderMenu = (e: React.MouseEvent, path: string) =>
    openMenu(e, [
      `#${path.split('/').pop()}`,
      ...creation(path),
      '-',
      {
        label: t('snippets.folders.rename'),
        icon: <Pencil size={15} />,
        onClick: () => void renameSnippetFolder(path),
      },
      `#${t('snippets.folders.color')}`,
      {
        colors: CONNECTION_COLORS,
        value: colors[path] ?? null,
        css: (color) => connectionColor(color) ?? '',
        label: (color) =>
          color
            ? t(`common.colors.${color as (typeof CONNECTION_COLORS)[number]}`)
            : t('snippets.folders.noColor'),
        onPick: (color) => useSnippetFolders.getState().setColor(path, color),
      },
      '-',
      {
        label: t('snippets.folders.delete'),
        icon: <Trash2 size={15} />,
        danger: true,
        onClick: () => deleteSnippetFolder(path),
      },
    ]);

  const menu = (e: React.MouseEvent, snippet: Snippet) =>
    openMenu(e, [
      {
        label: t('snippets.insert'),
        icon: <TextCursorInput size={15} />,
        onClick: () => insertSnippet(tab.id, snippet.sql),
      },
      { label: t('snippets.edit'), icon: <Pencil size={15} />, onClick: () => open(snippet) },
      {
        label: t('snippets.duplicate'),
        icon: <CopyPlus size={15} />,
        onClick: () =>
          open(duplicateSnippet(snippet, t('snippets.copyName', { name: snippet.name }))),
      },
      {
        label: t('snippets.move'),
        icon: <FolderInput size={15} />,
        onClick: () => void moveSnippet(snippet),
      },
      teamDir && {
        label: t('snippets.team.publish'),
        icon: <Upload size={15} />,
        onClick: () => open(toTeam(snippet, connections)),
      },
      `#${t('snippets.look.color')}`,
      {
        colors: CONNECTION_COLORS,
        value: snippet.color ?? null,
        css: (color) => connectionColor(color) ?? '',
        label: (color) =>
          color
            ? t(`common.colors.${color as (typeof CONNECTION_COLORS)[number]}`)
            : t('snippets.look.noColor'),
        onPick: (color) =>
          void useSnippets
            .getState()
            .save({ ...snippet, color })
            .catch((error: unknown) => notify.error(t('snippets.title'), error)),
      },
      '-',
      ...creation(snippet.folder ?? null),
      '-',
      {
        label: t('snippets.delete'),
        icon: <Trash2 size={15} />,
        danger: true,
        onClick: () =>
          confirm({
            title: t('snippets.confirmDelete'),
            message: t('snippets.confirmDeleteBody', { name: snippet.name }),
            confirm: t('common.delete'),
            danger: true,
            async onConfirm() {
              await useSnippets.getState().remove(snippet.id);
              notify.flash(t('snippets.deleted'));
            },
          }),
      },
    ]);

  // Snippet d'équipe : un fichier du dossier partagé ; le modifier réécrit le fichier (à
  // pousser ensuite avec Git), le copier en fait un snippet personnel.
  const teamMenu = (e: React.MouseEvent, snippet: Snippet) =>
    openMenu(e, [
      {
        label: t('snippets.insert'),
        icon: <TextCursorInput size={15} />,
        onClick: () => insertSnippet(tab.id, snippet.sql),
      },
      { label: t('snippets.edit'), icon: <Pencil size={15} />, onClick: () => open(snippet) },
      {
        label: t('snippets.duplicate'),
        icon: <CopyPlus size={15} />,
        onClick: () =>
          open(duplicateSnippet(snippet, t('snippets.copyName', { name: snippet.name }))),
      },
      {
        label: t('snippets.team.copy'),
        icon: <CopyPlus size={15} />,
        onClick: () => open(toPersonal(snippet)),
      },
      '-',
      ...teamCreation(snippet.folder ?? null),
      '-',
      {
        label: t('snippets.delete'),
        icon: <Trash2 size={15} />,
        danger: true,
        onClick: () =>
          confirm({
            title: t('snippets.confirmDelete'),
            message: t('snippets.team.confirmDelete', { name: snippet.name }),
            confirm: t('common.delete'),
            danger: true,
            async onConfirm() {
              await useSnippets.getState().remove(snippet.id);
              notify.flash(t('snippets.deleted'));
            },
          }),
      },
    ]);
  const teamCreation = (folder: string | null): MenuItem[] => [
    {
      label: t(folder ? 'snippets.newHere' : 'snippets.new'),
      icon: <Plus size={15} />,
      onClick: () => open({ ...draftSnippet(connection, folder), library: true }),
    },
  ];
  const teamFolderMenu = (e: React.MouseEvent, path: string) =>
    openMenu(e, [`#${path.split('/').pop()}`, ...teamCreation(path)]);

  const item = (snippet: Snippet, depth: number, inTeam = false) => (
    <button
      key={snippet.id}
      type="button"
      className="worksheet-item snippet-item"
      style={depth ? { paddingLeft: 8 + depth * 14 } : undefined}
      title={`${snippet.description ? `${snippet.description}\n\n` : ''}${snippet.sql}`}
      // Déposé sur un snippet : rangé dans le même dossier que lui (snippets personnels).
      data-snippet-drop={inTeam ? undefined : (snippet.folder ?? '')}
      data-snippet-drag={inTeam ? undefined : ''}
      onPointerDown={
        inTeam
          ? undefined
          : (e) =>
              startSnippetDrag(
                e,
                {
                  kind: 'snippet',
                  id: snippet.id,
                  label: snippet.name,
                  folder: snippet.folder ?? null,
                },
                (dragged, folder) => void dropInSnippetFolder(dragged, folder),
              )
      }
      onClick={() => insertSnippet(tab.id, snippet.sql)}
      onDoubleClick={() => open(snippet)}
      onContextMenu={(e) => {
        e.stopPropagation();
        if (inTeam) teamMenu(e, snippet);
        else menu(e, snippet);
      }}
    >
      <SnippetIcon snippet={snippet} />
      <span className="worksheet-text">
        <span className="worksheet-name ellipsis">{snippet.name}</span>
        <span className="worksheet-preview mono ellipsis">
          {snippet.description || snippet.sql.replace(/\s+/g, ' ').trim()}
        </span>
      </span>
      <ScopeMark snippet={snippet} />
    </button>
  );

  const empty = groups.folders.length === 0 && groups.root.length === 0 && !teamDir;
  return (
    // Clic droit n'importe où dans le panneau : son menu, jamais celui du navigateur (sauf
    // dans le champ de filtre, pour copier-coller).
    <div
      className="worksheet-list snippet-list"
      onContextMenu={(e) => {
        if (!(e.target as HTMLElement).closest('input')) backgroundMenu(e);
      }}
    >
      <div className="tree-toolbar">
        <label className="tree-filter">
          <Search size={13} />
          <input
            value={filter}
            placeholder={t('snippets.filter')}
            onChange={(e) => setFilter(e.target.value)}
          />
        </label>
        <button
          type="button"
          className="icon-btn small"
          title={t('snippets.newFromSelection')}
          aria-label={t('snippets.newFromSelection')}
          onClick={() => fromSelection()}
        >
          <Plus size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          title={t('snippets.folders.new')}
          aria-label={t('snippets.folders.new')}
          onClick={() => void newSnippetFolder(null)}
        >
          <FolderPlus size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          title={t('snippets.sort.title')}
          aria-label={t('snippets.sort.title')}
          onClick={(e) =>
            openMenuBelow(e.currentTarget, [
              `#${t('snippets.sort.title')}`,
              ...SNIPPET_SORTS.map((value): MenuItem => ({
                label: t(`snippets.sort.${value}`),
                icon: value === sort ? <Check size={15} /> : <span className="menu-check-space" />,
                onClick: () => useSnippetFolders.getState().setSort(value),
              })),
            ])
          }
        >
          <ArrowDownUp size={14} />
        </button>
      </div>
      <div className="snippet-scope">
        <Segmented
          value={all ? 'all' : 'mine'}
          options={[
            { value: 'mine', label: t('snippets.mine') },
            { value: 'all', label: t('snippets.everything') },
          ]}
          onChange={(v) => setAll(v === 'all')}
        />
        {!all && groups.hidden > 0 && (
          <span className="faint">{t('snippets.hidden', { count: groups.hidden })}</span>
        )}
      </div>
      <div className="worksheet-scroll" data-snippet-drop="">
        {empty ? (
          <Empty icon={<Braces size={26} />} title={t('snippets.empty')}>
            {t('snippets.emptyHint')}
            <button type="button" className="btn small" onClick={() => fromSelection()}>
              <Plus size={14} /> {t('snippets.new')}
            </button>
          </Empty>
        ) : (
          <>
            {rows.map((row) =>
              row.kind === 'folder' ? (
                <FolderRow
                  key={`#${row.folder.path}`}
                  path={row.folder.path}
                  depth={row.folder.depth}
                  total={row.folder.total}
                  closed={!filter && collapsed.has(row.folder.path)}
                  color={colors[row.folder.path]}
                  onToggle={toggle}
                  onMenu={folderMenu}
                />
              ) : (
                item(row.snippet, row.depth)
              ),
            )}
            {dragging && (
              <div className={`snippet-root-drop${dropRoot ? ' drop-over' : ''}`}>
                {t('snippets.folders.dropRoot')}
              </div>
            )}
            {teamDir && (
              <div className="snippet-team">
                <div
                  className="snippet-team-head"
                  title={teamTitle || undefined}
                  onContextMenu={(e) => {
                    e.stopPropagation();
                    teamFolderMenu(e, '');
                  }}
                >
                  <Users size={14} />
                  <span className="ellipsis">{t('snippets.team.title')}</span>
                  <span className="faint">{team.length}</span>
                  <span className="grow" />
                  <button
                    type="button"
                    className="icon-btn small"
                    title={t('snippets.team.refresh')}
                    aria-label={t('snippets.team.refresh')}
                    onClick={refreshTeam}
                  >
                    <RefreshCw size={13} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn small"
                    title={t('snippets.team.newSnippet')}
                    aria-label={t('snippets.team.newSnippet')}
                    onClick={() => open({ ...draftSnippet(connection, null), library: true })}
                  >
                    <Plus size={13} />
                  </button>
                </div>
                {teamError ? (
                  <p className="snippet-team-note warn">
                    {t('snippets.team.unreadable', { error: errorText(teamError) })}
                  </p>
                ) : teamMissing ? (
                  <div className="snippet-team-note">
                    <p className="faint">{t('snippets.team.missing')}</p>
                    <button
                      type="button"
                      className="btn small"
                      disabled={creating}
                      onClick={createTable}
                    >
                      <Plus size={13} /> {t('snippets.team.createTable')}
                    </button>
                  </div>
                ) : team.length === 0 ? (
                  <p className="snippet-team-note faint">{t('snippets.team.empty')}</p>
                ) : (
                  teamRows.map((row) =>
                    row.kind === 'folder' ? (
                      <FolderRow
                        key={`team#${row.folder.path}`}
                        path={row.folder.path}
                        depth={row.folder.depth}
                        total={row.folder.total}
                        closed={!filter && teamCollapsed.has(row.folder.path)}
                        color={undefined}
                        onToggle={toggleTeam}
                        onMenu={teamFolderMenu}
                        fixed
                      />
                    ) : (
                      item(row.snippet, row.depth, true)
                    ),
                  )
                )}
              </div>
            )}
          </>
        )}
      </div>
      <p className="faint snippet-footnote">{t('snippets.completion')}</p>
      <SnippetDragGhost />
    </div>
  );
}

/**
 * En-tête d'un dossier : replier (clic), menu (clic droit), glisser vers un autre dossier ;
 * cible de dépôt, mise en avant quand l'élément glissé le survole.
 */
function FolderRow({
  path,
  depth,
  total,
  closed,
  color,
  onToggle,
  onMenu,
  fixed = false,
}: {
  path: string;
  depth: number;
  total: number;
  closed: boolean;
  color: string | undefined;
  onToggle: (path: string) => void;
  onMenu: (e: React.MouseEvent, path: string) => void;
  /** Dossier de la bibliothèque d'équipe (un répertoire) : ni glissé, ni cible de dépôt. */
  fixed?: boolean;
}) {
  const over = useSnippetDropTarget(path);
  const name = path.split('/').pop() ?? path;
  return (
    <button
      type="button"
      className={`worksheet-folder${color ? ' colored' : ''}${over ? ' drop-over' : ''}`}
      style={
        {
          paddingLeft: 8 + depth * 14,
          '--folder-color': connectionColor(color),
        } as React.CSSProperties
      }
      aria-expanded={!closed}
      data-snippet-drop={fixed ? undefined : path}
      data-snippet-drag={fixed ? undefined : ''}
      onPointerDown={
        fixed
          ? undefined
          : (e) =>
              startSnippetDrag(
                e,
                { kind: 'folder', path, label: name },
                (dragged, folder) => void dropInSnippetFolder(dragged, folder),
              )
      }
      onClick={() => onToggle(path)}
      onContextMenu={(e) => {
        e.stopPropagation();
        onMenu(e, path);
      }}
    >
      <ChevronRight size={13} className={`tree-chevron${closed ? '' : ' open'}`} />
      {closed ? <Folder size={14} /> : <FolderOpen size={14} />}
      <span className="ellipsis">{name}</span>
      <span className="faint">{total}</span>
    </button>
  );
}

/** Étiquette qui suit le pointeur pendant le glisser d'un snippet ou d'un dossier. */
function SnippetDragGhost() {
  const dragged = useSnippetDrag((s) => s.dragged);
  const x = useSnippetDrag((s) => s.x);
  const y = useSnippetDrag((s) => s.y);
  const over = useSnippetDrag((s) => s.over !== null);
  if (!dragged) return null;
  return createPortal(
    <div
      className={`drag-ghost${over ? ' over' : ''}`}
      style={{ transform: `translate(${x + 14}px, ${y + 10}px)` }}
    >
      {dragged.kind === 'folder' ? <Folder size={14} /> : <Braces size={14} />}
      <span className="ellipsis">{dragged.label}</span>
    </div>,
    document.body,
  );
}

/** Bases auxquelles le snippet est proposé : toutes, un type (logo), une connexion. */
function ScopeMark({ snippet }: { snippet: Snippet }) {
  const t = useT();
  const scope = scopeOf(snippet);
  if (scope === 'provider' && snippet.provider)
    return (
      <span className="snippet-scope-mark" title={t(`common.providers.${snippet.provider}`)}>
        <ProviderBadge provider={snippet.provider} size={16} />
      </span>
    );
  return (
    <span
      className="snippet-scope-mark faint"
      title={t(scope === 'all' ? 'snippets.scopes.all' : 'snippets.scopes.connection', {
        name: '',
      })}
    >
      {scope === 'all' ? <Globe size={13} /> : <Plug size={13} />}
    </span>
  );
}
