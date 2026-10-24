import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Boxes,
  ChevronRight,
  ChevronsDownUp,
  CircleAlert,
  Code,
  Copy,
  Database,
  Eye,
  FileCode2,
  Folder,
  FolderOpen,
  Network,
  PencilRuler,
  Play,
  RefreshCw,
  Search,
  Sigma,
  Table2,
  TextCursorInput,
} from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import { useT, type Translate } from '../../i18n';
import { openSource, showData } from '../../lib/actions';
import { diagramFromEdmx, newDiagram } from '../../lib/diagramActions';
import { insertIntoSheet } from '../../lib/editors';
import { qualifiedName, quoteIdent, selectTop } from '../../lib/sql/ident';
import {
  CATEGORIES,
  TABLE_CHILDREN,
  type ColumnInfo,
  type DbObject,
  type ObjectKind,
  type Provider,
  type SchemaInfo,
} from '../../lib/types';
import { startObjectDrag } from '../../store/objectDrag';
import { ROW_HEIGHTS, useSettings } from '../../store/settings';
import { useSessions } from '../../store/sessions';
import { tabById, useTabs } from '../../store/tabs';
import { notify } from '../../store/toasts';
import {
  EMPTY_TREE,
  objectsKey,
  tableKey,
  useTree,
  type Loaded,
  type TreeTab,
} from '../../store/tree';
import { openMenu, type MenuEntry, type MenuItem } from '../Menu';
import { useUi } from '../../store/ui';
import { ColumnIcon, ObjectIcon } from '../objectIcons';
import { Spinner } from '../ui';

/** Ligne affichée de l'arborescence (aplatie pour la virtualisation). */
type TreeRow =
  | { type: 'schema'; key: string; depth: number; schema: SchemaInfo }
  | { type: 'system'; key: string; depth: number; count: number }
  | {
      type: 'category';
      key: string;
      depth: number;
      schema: string;
      kind: ObjectKind;
      loaded?: Loaded<DbObject>;
    }
  | { type: 'object'; key: string; depth: number; object: DbObject; expandable: boolean }
  | {
      type: 'subfolder';
      key: string;
      depth: number;
      schema: string;
      table: string;
      kind: ObjectKind;
      count?: number;
    }
  | { type: 'column'; key: string; depth: number; column: ColumnInfo; table: DbObject }
  | {
      type: 'status';
      key: string;
      depth: number;
      status: 'loading' | 'empty' | 'error';
      error?: unknown;
    };

/** Objets qui se déposent sur un diagramme. */
const DIAGRAM_KINDS: ObjectKind[] = ['table', 'view'];
const EXPANDABLE: ObjectKind[] = ['table', 'view', 'materialized-view'];

/** Aplatis les nœuds dépliés en lignes, avec le filtre sur les noms d'objets. */
function flatten(tree: TreeTab, provider: Provider): TreeRow[] {
  const rows: TreeRow[] = [];
  const filter = tree.filter.trim().toLowerCase();
  const status = (
    key: string,
    depth: number,
    loaded: Loaded<unknown> | undefined,
    empty: boolean,
  ) => {
    if (!loaded || loaded.status === 'loading') {
      if (!loaded?.items.length)
        rows.push({ type: 'status', key: `${key}#l`, depth, status: 'loading' });
      return !!loaded?.items.length;
    }
    if (loaded.status === 'error') {
      rows.push({ type: 'status', key: `${key}#e`, depth, status: 'error', error: loaded.error });
      return false;
    }
    if (empty) rows.push({ type: 'status', key: `${key}#v`, depth, status: 'empty' });
    return !empty;
  };

  const tableChildren = (object: DbObject, depth: number) => {
    const kinds = object.kind === 'table' ? TABLE_CHILDREN : (['column'] as ObjectKind[]);
    for (const kind of kinds) {
      const key = `f|${object.schema}|${object.name}|${kind}`;
      const data =
        kind === 'column'
          ? tree.columns[tableKey(object.schema, object.name)]
          : tree.objects[tableKey(object.schema, object.name, kind)];
      const count = data?.status === 'done' ? data.items.length : undefined;
      // Sous-dossiers vides (pas d'index, pas de déclencheur) masqués une fois chargés.
      if (count === 0 && kind !== 'column') continue;
      rows.push({
        type: 'subfolder',
        key,
        depth,
        schema: object.schema,
        table: object.name,
        kind,
        count,
      });
      if (!tree.expanded[key]) continue;
      if (kind === 'column') {
        const loaded = tree.columns[tableKey(object.schema, object.name)];
        if (status(key, depth + 1, loaded, loaded?.items.length === 0)) {
          for (const column of loaded!.items)
            rows.push({
              type: 'column',
              key: `${key}|${column.name}`,
              depth: depth + 1,
              column,
              table: object,
            });
        }
      } else {
        const loaded = tree.objects[tableKey(object.schema, object.name, kind)];
        if (status(key, depth + 1, loaded, loaded?.items.length === 0)) {
          for (const child of loaded!.items)
            rows.push({
              type: 'object',
              key: `${key}|${child.name}`,
              depth: depth + 1,
              object: child,
              expandable: false,
            });
        }
      }
    }
  };

  const schemaRows = (schema: SchemaInfo, depth: number) => {
    const key = `s|${schema.name}`;
    rows.push({ type: 'schema', key, depth, schema });
    if (!tree.expanded[key]) return;
    for (const kind of CATEGORIES[provider]) {
      const catKey = `k|${schema.name}|${kind}`;
      const loaded = tree.objects[objectsKey(schema.name, kind)];
      rows.push({
        type: 'category',
        key: catKey,
        depth: depth + 1,
        schema: schema.name,
        kind,
        loaded,
      });
      if (!tree.expanded[catKey] && !(filter && loaded?.items.length)) continue;
      const items = (loaded?.items ?? []).filter(
        (o) => !filter || o.name.toLowerCase().includes(filter),
      );
      if (!status(catKey, depth + 2, loaded, items.length === 0)) continue;
      for (const object of items) {
        const objectKey = `x|${schema.name}|${kind}|${object.name}`;
        const expandable = EXPANDABLE.includes(kind);
        rows.push({ type: 'object', key: objectKey, depth: depth + 2, object, expandable });
        if (expandable && tree.expanded[objectKey]) tableChildren(object, depth + 3);
      }
    }
  };

  const schemas = tree.schemas;
  if (!schemas || schemas.status !== 'done') {
    status('root', 0, schemas, false);
    return rows;
  }
  const user = schemas.items.filter((s) => !s.isSystem);
  const system = schemas.items.filter((s) => s.isSystem);
  // Schéma courant en premier.
  user.sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
  for (const schema of user) schemaRows(schema, 0);
  if (system.length) {
    rows.push({ type: 'system', key: 'sys', depth: 0, count: system.length });
    if (tree.expanded.sys) for (const schema of system) schemaRows(schema, 1);
  }
  return rows;
}

/** Arborescence de la base : schémas, catégories d'objets, tables et leurs colonnes. */
export function ObjectTree({ tabId, provider }: { tabId: string; provider: Provider }) {
  const t = useT();
  const tree = useTree((s) => s.byTab[tabId] ?? EMPTY_TREE);
  const connected = useSessions((s) => s.byTab[tabId]?.status === 'connected');
  const density = useSettings((s) => s.density);
  const rowHeight = ROW_HEIGHTS[density];
  const scrollRef = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => flatten(tree, provider), [tree, provider]);

  // À la connexion : schémas, puis schéma courant et ses tables dépliés.
  useEffect(() => {
    if (!connected) return;
    const store = useTree.getState();
    void store.loadSchemas(tabId).then(() => {
      const schemas = useTree.getState().byTab[tabId]?.schemas?.items ?? [];
      const current = tabById(tabId)?.schema;
      const schema = schemas.find((s) => s.name === current) ?? schemas.find((s) => s.isDefault);
      const expanded = useTree.getState().byTab[tabId]?.expanded ?? {};
      if (schema && Object.keys(expanded).length === 0) {
        store.toggle(tabId, `s|${schema.name}`, true);
        store.toggle(tabId, `k|${schema.name}|table`, true);
        void store.loadObjects(tabId, schema.name, 'table');
      }
    });
  }, [connected, tabId]);

  // Charge les catégories dépliées (au filtre aussi : toutes celles des schémas ouverts).
  useEffect(() => {
    if (!connected) return;
    const store = useTree.getState();
    for (const key of Object.keys(tree.expanded)) {
      const [type, schema, kind] = key.split('|');
      if (type === 's' && tree.filter) {
        for (const k of CATEGORIES[provider]) void store.loadObjects(tabId, schema, k);
      }
      if (type === 'k') void store.loadObjects(tabId, schema, kind as ObjectKind);
    }
  }, [tree.expanded, tree.filter, connected, provider, tabId]);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowHeight,
    overscan: 16,
  });
  // Astuce React : la hauteur des lignes change avec la densité, on remesure.
  useEffect(() => {
    virtualizer.measure();
  }, [rowHeight, virtualizer]);

  const toggle = (row: TreeRow) => {
    const store = useTree.getState();
    store.toggle(tabId, row.key);
    if (row.type === 'subfolder') {
      if (row.kind === 'column') void store.loadColumns(tabId, row.schema, row.table);
      else void store.loadTableObjects(tabId, row.schema, row.table, row.kind);
    }
    if (row.type === 'object' && row.expandable) {
      // Colonnes et sous-dossiers chargés d'avance : leur nombre s'affiche.
      const { schema, name } = row.object;
      void store.loadColumns(tabId, schema, name);
      if (row.object.kind === 'table')
        for (const kind of TABLE_CHILDREN.slice(1))
          void store.loadTableObjects(tabId, schema, name, kind);
    }
  };

  return (
    <div className="object-tree">
      <div className="tree-toolbar">
        <label className="tree-filter">
          <Search size={13} />
          <input
            value={tree.filter}
            placeholder={t('workspace.tree.filter')}
            onChange={(e) => useTree.getState().setFilter(tabId, e.target.value)}
          />
        </label>
        <button
          type="button"
          className="icon-btn small"
          title={t('workspace.tree.collapseAll')}
          onClick={() => useTree.getState().collapseAll(tabId)}
        >
          <ChevronsDownUp size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          title={t('workspace.tree.refresh')}
          onClick={() => {
            useTree.getState().reset(tabId);
            void useTree.getState().loadSchemas(tabId, true);
            useSessions.setState((s) => {
              const session = s.byTab[tabId];
              return session
                ? { byTab: { ...s.byTab, [tabId]: { ...session, completion: {} } } }
                : s;
            });
            const schema = tabById(tabId)?.schema;
            if (schema) void useSessions.getState().loadCompletion(tabId, schema);
          }}
        >
          <RefreshCw size={14} />
        </button>
      </div>
      <div className="tree-scroll" ref={scrollRef} role="tree">
        <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
          {virtualizer.getVirtualItems().map((item) => {
            const row = rows[item.index];
            return (
              <TreeRowView
                key={row.key}
                row={row}
                tabId={tabId}
                provider={provider}
                expanded={!!tree.expanded[row.key]}
                style={{ transform: `translateY(${item.start}px)`, height: rowHeight }}
                onToggle={() => toggle(row)}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}

function TreeRowView({
  row,
  tabId,
  provider,
  expanded,
  style,
  onToggle,
}: {
  row: TreeRow;
  tabId: string;
  provider: Provider;
  expanded: boolean;
  style: React.CSSProperties;
  onToggle: () => void;
}) {
  const t = useT();
  const indent = { paddingLeft: 6 + row.depth * 14 };
  const chevron = (
    <ChevronRight size={13} className={`tree-chevron${expanded ? ' open' : ''}`} aria-hidden />
  );
  const common = {
    className: `tree-row tree-${row.type}`,
    style: { ...style, ...indent },
    role: 'treeitem',
  };

  switch (row.type) {
    case 'status':
      return (
        <div {...common} className={`tree-row tree-status status-${row.status}`}>
          <span className="tree-chevron-space" />
          {row.status === 'loading' && <Spinner size={11} />}
          {row.status === 'error' && <CircleAlert size={13} />}
          <span className="ellipsis">
            {row.status === 'loading'
              ? t('workspace.tree.loading')
              : row.status === 'empty'
                ? t('workspace.tree.empty')
                : t('workspace.tree.error')}
          </span>
        </div>
      );
    case 'schema':
      return (
        <div
          {...common}
          aria-expanded={expanded}
          onClick={onToggle}
          onContextMenu={(e) =>
            openMenu(e, [
              {
                label: t('workspace.toolbar.schema'),
                icon: <Database size={15} />,
                onClick: () => {
                  useTabs.getState().setSchema(tabId, row.schema.name);
                  void useSessions.getState().loadCompletion(tabId, row.schema.name);
                },
              },
              '-',
              ...designItems(t, tabId, provider, row.schema.name),
              {
                label: t('diagram.newOfSchema'),
                icon: <Network size={15} />,
                onClick: () => void newDiagram(tabId, row.schema.name),
              },
              {
                label: t('diagram.fromEdmx'),
                icon: <Network size={15} />,
                onClick: () => void diagramFromEdmx(tabId),
              },
              {
                label: t('edmx.menu'),
                icon: <Boxes size={15} />,
                onClick: () =>
                  useUi.getState().open({ kind: 'edmx', tabId, schema: row.schema.name }),
              },
              '-',
              copyItem(t, row.schema.name),
            ])
          }
        >
          {chevron}
          <ObjectIcon kind="schema" />
          <span className={`ellipsis${row.schema.isDefault ? ' tree-current' : ''}`}>
            {row.schema.name}
          </span>
        </div>
      );
    case 'system':
      return (
        <div {...common} aria-expanded={expanded} onClick={onToggle}>
          {chevron}
          <Database size={15} className="object-icon faint" />
          <span className="ellipsis muted">{t('workspace.tree.systemSchemas')}</span>
          <span className="tree-count">{row.count}</span>
        </div>
      );
    case 'category': {
      const Icon = expanded ? FolderOpen : Folder;
      const count = row.loaded?.status === 'done' ? row.loaded.items.length : undefined;
      return (
        <div
          {...common}
          aria-expanded={expanded}
          onClick={onToggle}
          onContextMenu={(e) => {
            const items = designItems(t, tabId, provider, row.schema).filter(
              (item) => item && item.kind === row.kind,
            );
            if (items.length) openMenu(e, items);
          }}
        >
          {chevron}
          <span className="tree-folder-icon">
            <Icon size={15} />
            <ObjectIcon kind={row.kind} size={10} />
          </span>
          <span className="ellipsis">{t(`common.folders.${row.kind}`)}</span>
          {row.loaded?.status === 'loading' ? (
            <Spinner size={10} />
          ) : (
            count !== undefined && <span className="tree-count">{count}</span>
          )}
        </div>
      );
    }
    case 'subfolder':
      return (
        <div {...common} aria-expanded={expanded} onClick={onToggle}>
          {chevron}
          <ObjectIcon kind={row.kind} size={14} />
          <span className="ellipsis muted">{t(`common.folders.${row.kind}`)}</span>
          {row.count !== undefined && <span className="tree-count">{row.count}</span>}
        </div>
      );
    case 'column': {
      const name = quoteIdent(provider, row.column.name);
      return (
        <div
          {...common}
          draggable
          onDragStart={(e) => e.dataTransfer.setData('text/plain', name)}
          onDoubleClick={() => insertIntoSheet(tabId, name)}
          onContextMenu={(e) =>
            openMenu(e, [insertItem(t, tabId, name), copyItem(t, row.column.name)])
          }
          title={`${row.column.name} ${row.column.dataType}${row.column.nullable ? '' : ' NOT NULL'}${row.column.default ? ` DEFAULT ${row.column.default}` : ''}${row.column.autoIncrement ? ` (${t('common.autoIncrement')})` : ''}`}
        >
          <span className="tree-chevron-space" />
          <ColumnIcon dataType={row.column.dataType} primaryKey={row.column.primaryKey} />
          <span className="ellipsis">{row.column.name}</span>
          <span className="tree-detail mono">
            {row.column.dataType.toLowerCase()}
            {row.column.nullable ? '' : ' ●'}
          </span>
        </div>
      );
    }
    case 'object': {
      const object = row.object;
      const qualified = qualifiedName(provider, object);
      const isData = EXPANDABLE.includes(object.kind);
      const hasSource = !['column', 'foreign-key', 'constraint'].includes(object.kind);
      const menu: MenuItem[] = [
        isData && {
          label: t('workspace.tree.menu.showData'),
          icon: <Table2 size={15} />,
          onClick: () => void showData(tabId, object),
        },
        isData && {
          label: t('workspace.tree.menu.count'),
          icon: <Sigma size={15} />,
          onClick: () => void showData(tabId, object, true),
        },
        isData && {
          label: t('workspace.tree.menu.select'),
          icon: <Code size={15} />,
          onClick: () => insertIntoSheet(tabId, `${selectTop(provider, qualified, 100)};\n`),
        },
        hasSource && {
          label: isData ? t('workspace.tree.menu.ddl') : t('workspace.tree.menu.source'),
          icon: <FileCode2 size={15} />,
          onClick: () => void openSource(tabId, object),
        },
        object.kind === 'table' && {
          label: t('designer.menu.editTable'),
          icon: <PencilRuler size={15} />,
          onClick: () =>
            useUi
              .getState()
              .open({ kind: 'table', tabId, schema: object.schema, table: object.name }),
        },
        object.kind === 'view' && {
          label: t('designer.menu.editView'),
          icon: <PencilRuler size={15} />,
          onClick: () =>
            useUi
              .getState()
              .open({ kind: 'view', tabId, schema: object.schema, view: object.name }),
        },
        (object.kind === 'function' || object.kind === 'procedure') && {
          label: t('designer.menu.run'),
          icon: <Play size={15} />,
          onClick: () => useUi.getState().open({ kind: 'routine', tabId, routine: object }),
        },
        '-',
        insertItem(t, tabId, qualified),
        copyItem(t, object.name),
        row.expandable && {
          label: t('workspace.tree.menu.refresh'),
          icon: <RefreshCw size={15} />,
          onClick: () =>
            void useTree.getState().loadColumns(tabId, object.schema, object.name, true),
        },
      ];
      return (
        <div
          {...common}
          className={`tree-row tree-object${object.invalid ? ' invalid' : ''}`}
          aria-expanded={row.expandable ? expanded : undefined}
          // Tables et vues : glisser-déposer au pointeur (diagrammes, éditeur) ; les autres
          // objets, glisser-déposer du navigateur vers l'éditeur.
          draggable={!DIAGRAM_KINDS.includes(object.kind)}
          onDragStart={(e) => e.dataTransfer.setData('text/plain', qualified)}
          onPointerDown={(e) => {
            if (DIAGRAM_KINDS.includes(object.kind))
              startObjectDrag(e, { tabId, object, text: qualified });
          }}
          onClick={row.expandable ? onToggle : undefined}
          onDoubleClick={() => {
            if (isData) void showData(tabId, object);
            else if (hasSource) void openSource(tabId, object);
          }}
          onContextMenu={(e) => openMenu(e, menu)}
          title={object.detail ? `${object.name} ${object.detail}` : object.name}
        >
          {row.expandable ? chevron : <span className="tree-chevron-space" />}
          <ObjectIcon kind={object.kind} />
          <span className="ellipsis">{object.name}</span>
          {object.invalid && <CircleAlert size={12} className="tree-invalid" />}
          {(object.detail || object.parent) && (
            <span className="tree-detail">
              {object.kind === 'trigger' || (object.kind === 'index' && !object.detail)
                ? object.parent
                : object.detail}
            </span>
          )}
        </div>
      );
    }
  }
}

const copyItem = (t: Translate, text: string): MenuItem => ({
  label: t('workspace.tree.menu.copyName'),
  icon: <Copy size={15} />,
  onClick: () => {
    void navigator.clipboard.writeText(text);
    notify.flash(t('common.copied', { what: text }));
  },
});

const insertItem = (t: Translate, tabId: string, text: string): MenuItem => ({
  label: t('workspace.tree.menu.insertName'),
  icon: <TextCursorInput size={15} />,
  onClick: () => insertIntoSheet(tabId, text),
});

/** Création d'une table ou d'une vue dans un schéma (menus du schéma et des dossiers). */
const designItems = (
  t: Translate,
  tabId: string,
  provider: Provider,
  schema: string,
): (MenuEntry & { kind: ObjectKind })[] =>
  [
    {
      kind: 'table' as const,
      label: t('designer.menu.newTable'),
      icon: <Table2 size={15} />,
      onClick: () => useUi.getState().open({ kind: 'table', tabId, schema }),
    },
    {
      kind: 'view' as const,
      label: t('designer.menu.newView'),
      icon: <Eye size={15} />,
      onClick: () => useUi.getState().open({ kind: 'view', tabId, schema }),
    },
  ].filter((item) => CATEGORIES[provider].includes(item.kind));
