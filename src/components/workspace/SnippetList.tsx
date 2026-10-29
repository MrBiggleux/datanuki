import {
  Braces,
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
  Search,
  TextCursorInput,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { editorOf, insertSnippet, statementsToRun } from '../../lib/editors';
import {
  deleteSnippetFolder,
  draftSnippet,
  moveSnippet,
  newSnippetFolder,
  openSnippet,
  renameSnippetFolder,
} from '../../lib/snippetActions';
import { groupSnippets, scopeOf } from '../../lib/snippets';
import { PROVIDER_DIALECTS } from '../../lib/sql/dialect';
import type { SavedConnection, Snippet } from '../../lib/types';
import { hiddenBy } from '../../lib/worksheetGroups';
import { useSnippetFolders, useSnippets } from '../../store/snippets';
import type { SessionTab } from '../../store/tabs';
import { notify } from '../../store/toasts';
import { confirm } from '../../store/ui';
import { openMenu, type MenuItem } from '../Menu';
import { ProviderBadge } from '../objectIcons';
import { Empty, Segmented } from '../ui';

/**
 * Snippets de la base de l'onglet (ou tous), rangés par dossier : un clic les insère dans la
 * feuille, leurs champs `${nom}` se remplissent ensuite (Tab). Clic droit partout (fond,
 * dossier, snippet) : créer un dossier, un sous-dossier, un snippet, renommer, déplacer,
 * supprimer.
 */
export function SnippetList({
  tab,
  connection,
}: {
  tab: SessionTab;
  connection: SavedConnection | undefined;
}) {
  const t = useT();
  const list = useSnippets((s) => s.list);
  const emptyFolders = useSnippetFolders((s) => s.empty);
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
          open({ ...snippet, id: '', name: t('snippets.copyName', { name: snippet.name }) }),
      },
      {
        label: t('snippets.move'),
        icon: <FolderInput size={15} />,
        onClick: () => void moveSnippet(snippet),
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

  const item = (snippet: Snippet, depth: number) => (
    <button
      key={snippet.id}
      type="button"
      className="worksheet-item snippet-item"
      style={depth ? { paddingLeft: 8 + depth * 14 } : undefined}
      title={`${snippet.description ? `${snippet.description}\n\n` : ''}${snippet.sql}`}
      onClick={() => insertSnippet(tab.id, snippet.sql)}
      onDoubleClick={() => open(snippet)}
      onContextMenu={(e) => {
        e.stopPropagation();
        menu(e, snippet);
      }}
    >
      <Braces size={15} className="worksheet-icon" />
      <span className="worksheet-text">
        <span className="worksheet-name ellipsis">{snippet.name}</span>
        <span className="worksheet-preview mono ellipsis">
          {snippet.description || snippet.sql.replace(/\s+/g, ' ').trim()}
        </span>
      </span>
      <ScopeMark snippet={snippet} />
    </button>
  );

  const empty = groups.folders.length === 0 && groups.root.length === 0;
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
      <div className="worksheet-scroll">
        {empty ? (
          <Empty icon={<Braces size={26} />} title={t('snippets.empty')}>
            {t('snippets.emptyHint')}
            <button type="button" className="btn small" onClick={() => fromSelection()}>
              <Plus size={14} /> {t('snippets.new')}
            </button>
          </Empty>
        ) : (
          <>
            {groups.folders.map((folder) => {
              if (!filter && hiddenBy(folder.path, collapsed)) return null;
              const closed = !filter && collapsed.has(folder.path);
              return [
                <button
                  key={`#${folder.path}`}
                  type="button"
                  className="worksheet-folder"
                  style={{ paddingLeft: 8 + folder.depth * 14 }}
                  aria-expanded={!closed}
                  onClick={() => toggle(folder.path)}
                  onContextMenu={(e) => {
                    e.stopPropagation();
                    folderMenu(e, folder.path);
                  }}
                >
                  <ChevronRight size={13} className={`tree-chevron${closed ? '' : ' open'}`} />
                  {closed ? <Folder size={14} /> : <FolderOpen size={14} />}
                  <span className="ellipsis">{folder.path.split('/').pop()}</span>
                  <span className="faint">{folder.total}</span>
                </button>,
                ...(closed ? [] : folder.items.map((s) => item(s, folder.depth + 1))),
              ];
            })}
            {groups.root.map((s) => item(s, 0))}
          </>
        )}
      </div>
      <p className="faint snippet-footnote">{t('snippets.completion')}</p>
    </div>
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
