import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Boxes,
  HeartPulse,
  Stethoscope,
  Wand2,
  Server,
  Bug,
  TableProperties,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  CircleAlert,
  Code,
  Download,
  Copy,
  CopyPlus,
  Database,
  Eye,
  FileCode2,
  Folder,
  FolderOpen,
  Funnel,
  X,
  EyeOff,
  FolderGit2,
  GitCompareArrows,
  ListFilter,
  MessageSquareText,
  Network,
  PencilRuler,
  Play,
  RefreshCw,
  Search,
  Sigma,
  Table2,
  TextCursorInput,
  FileUp,
  FlaskConical,
  Trash2,
  Star,
  StarOff,
  Check,
  Pi,
  Hammer,
  Link2,
  Braces,
  ScrollText,
  Waypoints,
  Zap,
} from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import { useT, type Translate } from '../../i18n';
import { openSource, showData } from '../../lib/actions';
import { openDataEditor } from '../../lib/dataViewActions';
import { openDebugger, openDependencies, openTableDesign } from '../../lib/worksheetActions';
import { openCheckup } from '../../lib/checkupActions';
import { adminSupported } from '../../lib/admin/model';
import { openAdministration } from '../../lib/adminActions';
import { openDiagnosis } from '../../lib/diagnosisActions';
import { modelerSupported, openModeler } from '../../lib/modelerActions';
import { diagnosisSupported } from '../../lib/diagnosis/tools';
import { checkupSupported } from '../../lib/checkup/model';
import { DEBUGGABLE } from '../../lib/plsqlDebug';
import { diagramFromEdmx, newDiagram } from '../../lib/diagramActions';
import { insertIntoSheet } from '../../lib/editors';
import { COMMENTS } from '../../lib/ddl/comment';
import { DROPPABLE } from '../../lib/dependencies';
import { COMPILE_TYPES } from '../../lib/invalidObjects';
import {
  filterObjects,
  matchesStatus,
  STATUS_CHOICES,
  statusesOf,
  type StatusChoice,
} from '../../lib/objectState';
import { shownObjects } from '../../lib/bulkCommands';
import { recompileObject } from '../../lib/invalidActions';
import { runPackageTests } from '../../lib/utplsqlActions';
import {
  ALL_SCHEMAS,
  connectionFilter,
  isActive,
  isShown,
  onlySchema,
  withoutSchema,
} from '../../lib/schemaFilter';
import { qualifiedName, quoteIdent, selectTop } from '../../lib/sql/ident';
import { openSubset } from '../../lib/subsetActions';
import { openCopy } from '../../lib/tableCopyActions';
import {
  CATEGORIES,
  TABLE_CHILDREN,
  type ColumnInfo,
  type DbObject,
  type ObjectKind,
  type ObjectPart,
  type Provider,
  type SchemaFilter,
  type SchemaInfo,
  type SourcePart,
} from '../../lib/types';
import { useAiEnabled } from '../../store/assist';
import { setSchemaFilter, useConnections } from '../../store/connections';
import { startObjectDrag } from '../../store/objectDrag';
import { useRowHeight } from '../../hooks/useTouch';
import { backend, realEngine } from '../../lib/backend';
import { isDataConnection } from '../../lib/dataFiles';
import { useSessions } from '../../store/sessions';
import { tabById, useTabs } from '../../store/tabs';
import { openCompare } from '../../lib/compareActions';
import { openSchemaExport } from '../../lib/schemaFileActions';
import { notify } from '../../store/toasts';
import {
  EMPTY_TREE,
  objectsKey,
  tableKey,
  useTree,
  type Loaded,
  type TreeTab,
} from '../../store/tree';
import { openMenu, openMenuBelow, type MenuEntry, type MenuItem } from '../Menu';
import { useUi } from '../../store/ui';
import { useIsConstantPackage } from '../../hooks/useConstantPackages';
import { refreshConstants, toggleConstantPackage } from '../../lib/constantActions';
import { bookmarksOf, isBookmarked, useBookmarks, type Bookmark } from '../../store/bookmarks';
import { ColumnIcon, ObjectIcon } from '../objectIcons';
import { Spinner } from '../ui';
import { StatusIcon, StatusMarks } from './StatusMarks';
import {
  bulkItems,
  categoryCommands,
  objectCommands,
  schemaCommands,
  subfolderCommands,
} from './treeCommandMenus';
import { isMobile } from '../../store/platform';

/** Ligne affichée de l'arborescence (aplatie pour la virtualisation). */
type TreeRow =
  | { type: 'schema'; key: string; depth: number; schema: SchemaInfo }
  | { type: 'system'; key: string; depth: number; count: number }
  /** Schémas masqués par le filtre de la connexion. */
  | { type: 'hidden'; key: string; depth: number; count: number }
  | {
      type: 'category';
      key: string;
      depth: number;
      schema: string;
      kind: ObjectKind;
      loaded?: Loaded<DbObject>;
      /** Dépliée, par l'utilisateur ou par un filtre qui y a trouvé quelque chose. */
      open: boolean;
      /** Nombre affiché : tous ses objets, ou ceux que retient le filtre par état. */
      count?: number;
    }
  | {
      type: 'object';
      key: string;
      depth: number;
      object: DbObject;
      expandable: boolean;
      /** Ligne du dossier « Signets » (schéma affiché, préfixe `b` des clés). */
      bookmark?: boolean;
      /** Contrainte, clé ou index listé sous sa table par le filtre : son nom d'abord. */
      flagged?: boolean;
    }
  /**
   * Dossier des signets, ouvert par défaut : sa clé (`bm-closed`) marque l'état replié.
   */
  | { type: 'bookmarks'; key: string; depth: number; count: number }
  | {
      type: 'subfolder';
      key: string;
      depth: number;
      schema: string;
      table: string;
      kind: ObjectKind;
      count?: number;
    }
  /** Spécification ou corps d'un package ou d'un type (Oracle), sous lui. */
  | { type: 'part'; key: string; depth: number; object: DbObject; part: ObjectPart }
  | { type: 'column'; key: string; depth: number; column: ColumnInfo; table: DbObject }
  | {
      type: 'status';
      key: string;
      depth: number;
      /** `no-status` : aucun objet du schéma n'a les états choisis. */
      status: 'loading' | 'empty' | 'error' | 'no-status';
      error?: unknown;
    };

/** Objets qui se déposent sur un diagramme. */
const DIAGRAM_KINDS: ObjectKind[] = ['table', 'view'];
const EXPANDABLE: ObjectKind[] = ['table', 'view', 'materialized-view'];

/** Objets sans données, dont un clic montre la définition (les autres ont un sous-dossier). */
const hasDefinition = (kind: ObjectKind) =>
  !EXPANDABLE.includes(kind) && !['column', 'foreign-key', 'constraint'].includes(kind);

/** Aplatis les nœuds dépliés en lignes, avec les filtres sur le nom et l'état des objets. */
function flatten(
  tree: TreeTab,
  provider: Provider,
  schemaFilter: SchemaFilter | null | undefined,
  bookmarks: Bookmark[],
): TreeRow[] {
  const rows: TreeRow[] = [];
  const filter = tree.filter.trim().toLowerCase();
  const { statuses } = tree;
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

  // `prefix` : « b » sous les signets, pour des clés (et des dossiers dépliés) distinctes.
  const tableChildren = (object: DbObject, depth: number, prefix = '') => {
    const kinds = object.kind === 'table' ? TABLE_CHILDREN : (['column'] as ObjectKind[]);
    for (const kind of kinds) {
      const key = `${prefix}f|${object.schema}|${object.name}|${kind}`;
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

  /** Sous-niveaux d'un objet déplié : « Spec » et « Body », ou ceux d'une table. */
  const children = (key: string, object: DbObject, depth: number, prefix = '') => {
    if (!object.parts) return tableChildren(object, depth, prefix);
    for (const part of object.parts)
      rows.push({ type: 'part', key: `p|${key}|${part.part}`, depth, object, part });
  };

  const schemaRows = (schema: SchemaInfo, depth: number) => {
    const key = `s|${schema.name}`;
    rows.push({ type: 'schema', key, depth, schema });
    if (!tree.expanded[key]) return;
    const before = rows.length;
    for (const kind of CATEGORIES[provider]) {
      const catKey = `k|${schema.name}|${kind}`;
      const loaded = tree.objects[objectsKey(schema.name, kind)];
      // Filtre par état : une table y répond par ses contraintes, clés et index, lus à part.
      const byState = statuses.length > 0;
      const states = byState && kind === 'table' ? tree.tableStates[schema.name] : undefined;
      const reading = byState && kind === 'table' && states?.status !== 'done';
      const found = filterObjects(loaded?.items ?? [], filter, statuses, states?.items);
      // Catégorie lue où aucun objet n'a les états choisis : masquée.
      if (byState && !reading && loaded?.status === 'done' && !found.length) continue;
      const open =
        !!tree.expanded[catKey] ||
        (filter !== '' && !!loaded?.items.length) ||
        (byState && (found.length > 0 || states?.status === 'error'));
      rows.push({
        type: 'category',
        key: catKey,
        depth: depth + 1,
        schema: schema.name,
        kind,
        loaded,
        open,
        count: loaded?.status !== 'done' ? undefined : byState ? found.length : loaded.items.length,
      });
      if (!open) continue;
      if (!status(catKey, depth + 2, loaded, found.length === 0 && !reading)) continue;
      for (const { object, flagged } of found) {
        const objectKey = `x|${schema.name}|${kind}|${object.name}`;
        const expandable = EXPANDABLE.includes(kind) || !!object.parts;
        rows.push({ type: 'object', key: objectKey, depth: depth + 2, object, expandable });
        if (expandable && tree.expanded[objectKey]) children(objectKey, object, depth + 3);
        // Table retenue pour ses contraintes : montrées sans avoir à la déplier.
        else
          for (const child of flagged)
            rows.push({
              type: 'object',
              key: `y|${objectKey}|${child.kind}|${child.name}`,
              depth: depth + 3,
              object: child,
              expandable: false,
              flagged: true,
            });
      }
      if (reading) status(`${catKey}#y`, depth + 2, states, false);
    }
    if (rows.length === before)
      rows.push({ type: 'status', key: `${key}#n`, depth: depth + 1, status: 'no-status' });
  };

  const schemas = tree.schemas;
  if (!schemas || schemas.status !== 'done') {
    status('root', 0, schemas, false);
    return rows;
  }
  if (bookmarks.length) {
    rows.push({ type: 'bookmarks', key: 'bm-closed', depth: 0, count: bookmarks.length });
    if (!tree.expanded['bm-closed'])
      for (const marked of bookmarks) {
        if (filter && !marked.name.toLowerCase().includes(filter)) continue;
        // Signet gardé d'une session à l'autre : état et parties de l'objet lu, s'il l'est.
        const known = tree.objects[objectsKey(marked.schema, marked.kind)]?.items.find(
          (o) => o.name === marked.name,
        );
        const object: DbObject = {
          ...marked,
          invalid: known?.invalid,
          states: known?.states,
          parts: known?.parts,
        };
        // Objet pas encore lu : son état est inconnu, il ne répond à aucun.
        if (statuses.length && !(known && matchesStatus(object, statuses))) continue;
        const key = `bx|${object.schema}|${object.kind}|${object.name}|${object.parent ?? ''}`;
        const expandable = EXPANDABLE.includes(object.kind) || !!object.parts;
        rows.push({ type: 'object', key, depth: 1, object, expandable, bookmark: true });
        if (expandable && tree.expanded[key]) children(key, object, 2, 'b');
      }
  }
  const shown = schemas.items.filter((s) => isShown(s, schemaFilter));
  const user = shown.filter((s) => !s.isSystem);
  const system = shown.filter((s) => s.isSystem);
  // Schéma courant en premier.
  user.sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
  for (const schema of user) schemaRows(schema, 0);
  if (system.length) {
    rows.push({ type: 'system', key: 'sys', depth: 0, count: system.length });
    if (tree.expanded.sys) for (const schema of system) schemaRows(schema, 1);
  }
  const hidden = schemas.items.length - shown.length;
  if (hidden) rows.push({ type: 'hidden', key: 'hidden', depth: 0, count: hidden });
  return rows;
}

/** Ouvre le choix des schémas affichés, parmi tous ceux de la base. */
function chooseSchemas(tabId: string, connectionId: string) {
  const schemas = useTree.getState().byTab[tabId]?.schemas?.items ?? [];
  if (schemas.length) useUi.getState().open({ kind: 'schema-filter', connectionId, schemas });
}

/**
 * Arborescence de la base : schémas, catégories d'objets, tables et leurs colonnes. Seuls
 * les schémas retenus par le filtre de la connexion sont affichés.
 */
export function ObjectTree({
  tabId,
  provider,
  connectionId,
}: {
  tabId: string;
  provider: Provider;
  connectionId: string;
}) {
  const t = useT();
  const tree = useTree((s) => s.byTab[tabId] ?? EMPTY_TREE);
  // Astuce React : un sélecteur étroit (le seul filtre) évite de redessiner l'arbre à chaque
  // modification d'une autre connexion.
  // Astuce React : le sélecteur renvoie l'objet gardé par le store (stable) ; le filtre par
  // défaut, recréé à chaque appel, est calculé à part dans un useMemo.
  const connection = useConnections((s) => s.list.find((c) => c.id === connectionId));
  const schemaFilter = useMemo(
    () => (connection ? connectionFilter(connection) : null),
    [connection],
  );
  const connected = useSessions((s) => s.byTab[tabId]?.status === 'connected');
  const rowHeight = useRowHeight();
  const scrollRef = useRef<HTMLDivElement>(null);
  const bookmarks = useBookmarks((s) => bookmarksOf(s, connectionId));
  const rows = useMemo(
    () => flatten(tree, provider, schemaFilter, bookmarks),
    [tree, provider, schemaFilter, bookmarks],
  );

  // À la connexion : schémas, puis schéma courant et ses tables dépliés ; ses autres
  // catégories (vues, packages…) sont lues en même temps, sur les connexions de catalogue du
  // moteur, pour leurs compteurs (et les catégories vides masquées).
  useEffect(() => {
    if (!connected) return;
    const store = useTree.getState();
    void store.loadSchemas(tabId).then(() => {
      const schemas = useTree.getState().byTab[tabId]?.schemas?.items ?? [];
      const current = tabById(tabId)?.schema;
      const schema = schemas.find((s) => s.name === current) ?? schemas.find((s) => s.isDefault);
      if (!schema) return;
      // Schéma de l'onglet absent de la base (vide, supprimé, gardé d'une ancienne version) :
      // celui du compte, pour la barre d'outils, l'auto-complétion et l'IA.
      if (schema.name !== current) {
        useTabs.getState().setSchema(tabId, schema.name);
        void useSessions.getState().loadCompletion(tabId, schema.name);
      }
      const expanded = useTree.getState().byTab[tabId]?.expanded ?? {};
      if (Object.keys(expanded).length === 0) {
        store.toggle(tabId, `s|${schema.name}`, true);
        store.toggle(tabId, `k|${schema.name}|table`, true);
      }
      void store.loadObjects(tabId, schema.name, 'table');
      for (const kind of CATEGORIES[provider])
        if (kind !== 'table') void store.loadObjects(tabId, schema.name, kind);
    });
  }, [connected, tabId, provider]);

  // Charge ce qui est déplié sans être chargé : catégories (au filtre aussi, toutes celles
  // des schémas ouverts), tables et leurs sous-dossiers. Après « Rafraîchir », qui oublie les
  // données en gardant les nœuds dépliés, tout se recharge ainsi. Seulement ce qui manque :
  // une erreur n'est pas relancée en boucle (elle se relance en repliant puis dépliant).
  useEffect(() => {
    if (!connected) return;
    const store = useTree.getState();
    const objects = (schema: string, kind: ObjectKind) => {
      if (!tree.objects[objectsKey(schema, kind)]) void store.loadObjects(tabId, schema, kind);
    };
    const columns = (schema: string, table: string) => {
      if (!tree.columns[tableKey(schema, table)]) void store.loadColumns(tabId, schema, table);
    };
    const children = (schema: string, table: string, kind: ObjectKind) => {
      if (!tree.objects[tableKey(schema, table, kind)])
        void store.loadTableObjects(tabId, schema, table, kind);
    };
    for (const key of Object.keys(tree.expanded)) {
      const [type, schema, a, ...rest] = key.split('|');
      const b = rest.join('|');
      if (type === 's' && (tree.filter || tree.statuses.length))
        for (const k of CATEGORIES[provider]) objects(schema, k);
      if (type === 's' && tree.statuses.length && !tree.tableStates[schema])
        void store.loadTableStates(tabId, schema);
      // k|schéma|sorte : dossier d'une catégorie.
      if (type === 'k') objects(schema, a as ObjectKind);
      // x|schéma|sorte|nom : table ou vue dépliée (colonnes, et sous-dossiers d'une table) ;
      // bx|schéma|sorte|nom|parent : la même, sous les signets.
      // Un package déplié (Spec, Body) n'a rien d'autre à lire.
      if ((type === 'x' || type === 'bx') && EXPANDABLE.includes(a as ObjectKind)) {
        const name = type === 'bx' ? rest[0] : b;
        columns(schema, name);
        if (a === 'table') for (const kind of TABLE_CHILDREN.slice(1)) children(schema, name, kind);
      }
      // f|schéma|table|sorte : sous-dossier d'une table (colonnes, index…) ; bf : sous les signets.
      if (type === 'f' || type === 'bf') {
        const [table, kind] = [a, b as ObjectKind];
        if (kind === 'column') columns(schema, table);
        else children(schema, table, kind);
      }
    }
  }, [
    tree.expanded,
    tree.filter,
    tree.statuses,
    tree.objects,
    tree.columns,
    tree.tableStates,
    connected,
    provider,
    tabId,
  ]);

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
    if (row.type === 'object' && EXPANDABLE.includes(row.object.kind)) {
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
        {STATUS_CHOICES[provider].length > 0 && (
          <button
            type="button"
            className={`icon-btn small${tree.statuses.length ? ' active' : ''}`}
            title={t(tree.statuses.length ? 'objectState.active' : 'objectState.filter')}
            aria-label={t('objectState.filter')}
            aria-haspopup="menu"
            onClick={(e) => openMenuBelow(e.currentTarget, statusMenu(t, tabId, provider))}
          >
            <Funnel size={14} />
          </button>
        )}
        {realEngine && connection && isDataConnection(connection) && (
          <button
            type="button"
            className="icon-btn small"
            title={t('attach.button')}
            onClick={() => useUi.getState().open({ kind: 'attach-database', tabId })}
          >
            <Link2 size={14} />
          </button>
        )}
        <button
          type="button"
          className={`icon-btn small${isActive(schemaFilter) ? ' active' : ''}`}
          title={isActive(schemaFilter) ? t('schemaFilter.active') : t('schemaFilter.title')}
          disabled={!tree.schemas?.items.length}
          onClick={() => chooseSchemas(tabId, connectionId)}
        >
          <ListFilter size={14} />
        </button>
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
            if (schema) void useSessions.getState().loadCompletion(tabId, schema, true);
          }}
        >
          <RefreshCw size={14} />
        </button>
      </div>
      {tree.statuses.length > 0 && (
        <div className="tree-statuses">
          {tree.statuses.map((status) => {
            const name = t(`objectState.names.${status}`);
            return (
              <button
                key={status}
                type="button"
                className="tree-status-chip"
                title={t('objectState.remove', { name })}
                aria-label={t('objectState.remove', { name })}
                onClick={() => toggleStatus(tabId, provider, status)}
              >
                <StatusIcon status={status} />
                {name}
                <X size={11} aria-hidden />
              </button>
            );
          })}
          <button
            type="button"
            className="tree-status-chip tree-bulk"
            aria-haspopup="menu"
            onClick={(e) => {
              const items = bulkItems(
                t,
                tabId,
                provider,
                shownObjects(tree, provider, openSchemas(tree, schemaFilter)),
              );
              openMenuBelow(
                e.currentTarget,
                items.length ? items : [`#${t('treeCommands.bulk.nothing')}`],
              );
            }}
          >
            <Zap size={12} aria-hidden />
            {t('treeCommands.bulk.menu')}
            <ChevronDown size={11} aria-hidden />
          </button>
        </div>
      )}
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
                connectionId={connectionId}
                schemaFilter={schemaFilter}
                expanded={row.type === 'category' ? row.open : !!tree.expanded[row.key]}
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

/** Schémas dépliés et affichés : ceux où le filtre par état montre des objets. */
const openSchemas = (tree: TreeTab, filter: SchemaFilter | null | undefined) =>
  (tree.schemas?.items ?? [])
    .filter((s) => isShown(s, filter) && tree.expanded[`s|${s.name}`])
    .filter((s) => !s.isSystem || tree.expanded.sys)
    .map((s) => s.name);

/** Ajoute ou retire un état du filtre, gardés dans l'ordre du menu. */
function toggleStatus(tabId: string, provider: Provider, choice: StatusChoice) {
  const store = useTree.getState();
  const current = store.byTab[tabId]?.statuses ?? [];
  store.setStatuses(
    tabId,
    STATUS_CHOICES[provider].filter((s) => current.includes(s) !== (s === choice)),
  );
}

/**
 * Menu du filtre par état : cases à cocher, le menu reste ouvert pour en choisir plusieurs.
 *
 * Astuce React : le menu reçoit des données, pas un composant abonné au store ; `stay` les
 * recalcule après chaque clic, à partir du store qui vient de changer.
 */
function statusMenu(t: Translate, tabId: string, provider: Provider): MenuItem[] {
  const current = useTree.getState().byTab[tabId]?.statuses ?? [];
  return [
    `#${t('objectState.title')}`,
    ...STATUS_CHOICES[provider].map((status) => ({
      label: t(`objectState.names.${status}`),
      title: t(`objectState.hints.${status}`),
      icon: <StatusIcon status={status} size={14} />,
      checked: current.includes(status),
      onClick: () => toggleStatus(tabId, provider, status),
      stay: () => statusMenu(t, tabId, provider),
    })),
    '-',
    {
      label: t('objectState.clear'),
      icon: <X size={14} />,
      disabled: !current.length,
      onClick: () => useTree.getState().setStatuses(tabId, []),
    },
  ];
}

function TreeRowView({
  row,
  tabId,
  provider,
  connectionId,
  schemaFilter,
  expanded,
  style,
  onToggle,
}: {
  row: TreeRow;
  tabId: string;
  provider: Provider;
  connectionId: string;
  schemaFilter: SchemaFilter | null | undefined;
  expanded: boolean;
  style: React.CSSProperties;
  onToggle: () => void;
}) {
  const t = useT();
  const bookmarks = useBookmarks((s) => bookmarksOf(s, connectionId));
  const isConstants = useIsConstantPackage(connectionId);
  // « Documenter avec l'IA » : aides IA affichées, et base qui a des commentaires.
  const ai = useAiEnabled();
  const documentable = ai && COMMENTS[provider].table;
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
                : row.status === 'no-status'
                  ? t('objectState.none')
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
              // Rafraîchissement partiel : toutes les catégories de ce schéma seulement, et ce
              // que l'éditeur et l'IA en savent (auto-complétion, clés, structure).
              {
                label: t('workspace.tree.menu.refresh'),
                icon: <RefreshCw size={15} />,
                onClick: () => {
                  refreshCategories(tabId, row.schema.name, CATEGORIES[provider]);
                  void useSessions.getState().loadCompletion(tabId, row.schema.name, true);
                },
              },
              provider === 'oracle' && {
                label: t('invalid.menu'),
                icon: <Hammer size={15} />,
                onClick: () =>
                  useUi
                    .getState()
                    .open({ kind: 'invalid-objects', tabId, schema: row.schema.name }),
              },
              ...schemaCommands(t, tabId, provider, row.schema.name),
              checkupSupported(provider) && {
                label: t('checkup.menu'),
                icon: <HeartPulse size={15} />,
                onClick: () => openCheckup(tabId, row.schema.name),
              },
              ai &&
                diagnosisSupported(provider) && {
                  label: t('diagnosis.menu'),
                  icon: <Stethoscope size={15} />,
                  onClick: () => openDiagnosis(tabId, row.schema.name),
                },
              ai &&
                modelerSupported(provider) && {
                  label: t('modeler.menu'),
                  icon: <Wand2 size={15} />,
                  onClick: () => openModeler(tabId, row.schema.name),
                },
              adminSupported(provider) && {
                label: t('admin.menu'),
                icon: <Server size={15} />,
                onClick: () => openAdministration(tabId),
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
              {
                label: t('compare.withSchema'),
                icon: <GitCompareArrows size={15} />,
                onClick: () => openCompare(tabById(tabId)?.connectionId, row.schema.name),
              },
              provider !== 'salesforce' &&
                !isMobile() && {
                  label: t('compare.export.menu'),
                  icon: <FolderGit2 size={15} />,
                  onClick: () => openSchemaExport(tabId, row.schema.name),
                },
              ...(documentable
                ? [
                    {
                      label: t('assist.comments.menu'),
                      icon: <MessageSquareText size={15} />,
                      onClick: () =>
                        useUi.getState().open({ kind: 'comments', tabId, schema: row.schema.name }),
                    },
                  ]
                : []),
              '-',
              {
                label: t('schemaFilter.only'),
                icon: <ListFilter size={15} />,
                onClick: () => void setSchemaFilter(connectionId, onlySchema(row.schema)),
              },
              {
                label: t('schemaFilter.hide'),
                icon: <EyeOff size={15} />,
                onClick: () => {
                  const all = useTree.getState().byTab[tabId]?.schemas?.items ?? [];
                  void setSchemaFilter(connectionId, withoutSchema(all, schemaFilter, row.schema));
                },
              },
              {
                label: t('schemaFilter.menu'),
                icon: <ListFilter size={15} />,
                onClick: () => chooseSchemas(tabId, connectionId),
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
    case 'bookmarks': {
      // Clé « bm-closed » : dépliée quand elle est absente.
      const open = !expanded;
      return (
        <div {...common} aria-expanded={open} onClick={onToggle}>
          <ChevronRight size={13} className={`tree-chevron${open ? ' open' : ''}`} aria-hidden />
          <Star size={14} className="object-icon tree-bookmark-icon" />
          <span className="ellipsis">{t('workspace.tree.bookmarks')}</span>
          <span className="tree-count">{row.count}</span>
        </div>
      );
    }
    case 'system':
      return (
        <div {...common} aria-expanded={expanded} onClick={onToggle}>
          {chevron}
          <Database size={15} className="object-icon faint" />
          <span className="ellipsis muted">{t('workspace.tree.systemSchemas')}</span>
          <span className="tree-count">{row.count}</span>
        </div>
      );
    case 'hidden':
      return (
        <div
          {...common}
          title={t('schemaFilter.menu')}
          onClick={() => chooseSchemas(tabId, connectionId)}
          onContextMenu={(e) =>
            openMenu(e, [
              {
                label: t('schemaFilter.menu'),
                icon: <ListFilter size={15} />,
                onClick: () => chooseSchemas(tabId, connectionId),
              },
              {
                label: t('schemaFilter.showAll'),
                icon: <Eye size={15} />,
                onClick: () => void setSchemaFilter(connectionId, ALL_SCHEMAS),
              },
            ])
          }
        >
          <span className="tree-chevron-space" />
          <EyeOff size={14} className="object-icon faint" />
          <span className="ellipsis faint">{t('schemaFilter.hidden', { count: row.count })}</span>
        </div>
      );
    case 'category': {
      const Icon = expanded ? FolderOpen : Folder;
      return (
        <div
          {...common}
          aria-expanded={expanded}
          onClick={onToggle}
          onContextMenu={(e) => {
            const items = designItems(t, tabId, provider, row.schema).filter(
              (item) => item && item.kind === row.kind,
            );
            const commands = categoryCommands(
              t,
              tabId,
              provider,
              row.schema,
              row.kind,
              row.loaded?.status === 'done' ? row.loaded.items : undefined,
            );
            // Filtre par état : d'abord ce qui se fait des seuls objets affichés.
            const tree = useTree.getState().byTab[tabId];
            const bulk = tree
              ? bulkItems(t, tabId, provider, shownObjects(tree, provider, [row.schema], row.kind))
              : [];
            // Rafraîchissement partiel : cette catégorie seulement (et ses objets dépliés).
            openMenu(e, [
              {
                label: t('workspace.tree.menu.refresh'),
                icon: <RefreshCw size={15} />,
                onClick: () => refreshCategories(tabId, row.schema, [row.kind]),
              },
              row.kind === 'table' && {
                label: t('copy.menuTables'),
                title: t('copy.menuHint'),
                icon: <CopyPlus size={15} />,
                onClick: () =>
                  openCopy(tabId, { kind: 'tables', schema: row.schema, selected: [] }),
              },
              ...(bulk.length
                ? ['-' as const, `#${t('treeCommands.bulk.menu')}` as const, ...bulk]
                : []),
              ...(commands.length ? ['-' as const, ...commands] : []),
              ...(items.length ? ['-' as const, ...items] : []),
            ]);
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
            row.count !== undefined && <span className="tree-count">{row.count}</span>
          )}
        </div>
      );
    }
    case 'subfolder':
      return (
        <div
          {...common}
          aria-expanded={expanded}
          onClick={onToggle}
          onContextMenu={(e) => {
            const commands = subfolderCommands(t, tabId, provider, row.schema, row.table, row.kind);
            openMenu(e, [
              {
                label: t('workspace.tree.menu.refresh'),
                icon: <RefreshCw size={15} />,
                onClick: () =>
                  void useTree
                    .getState()
                    .loadTableObjects(tabId, row.schema, row.table, row.kind, true),
              },
              ...(commands.length ? ['-' as const, ...commands] : []),
            ]);
          }}
        >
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
          title={`${row.column.name} ${row.column.dataType}${row.column.nullable ? '' : ' NOT NULL'}${row.column.default ? ` DEFAULT ${row.column.default}` : ''}${row.column.autoIncrement ? ` (${t('common.autoIncrement')})` : ''}${row.column.comment ? `\n${row.column.comment}` : ''}`}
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
    case 'part': {
      const { object, part } = row;
      const open = (preview: boolean | 'keep') =>
        void openSource(tabId, object, { part: part.part, preview });
      return (
        <div
          {...common}
          className={`tree-row tree-part${part.invalid ? ' invalid' : ''}`}
          title={
            part.invalid
              ? t('workspace.tree.invalidPart')
              : t(`workspace.tree.partHint.${part.part}`)
          }
          onClick={(e) => e.detail === 1 && open(true)}
          onDoubleClick={() => open('keep')}
          onContextMenu={(e) =>
            openMenu(e, [
              {
                label: t(`workspace.tree.partHint.${part.part}`),
                icon: <FileCode2 size={15} />,
                onClick: () => open(false),
              },
              {
                label: t('invalid.recompile'),
                icon: <Hammer size={15} />,
                onClick: () => void recompileObject(tabId, object, part.part),
              },
              '-',
              copyItem(t, object.name),
            ])
          }
        >
          <span className="tree-chevron-space" />
          <PartIcon part={part.part} size={14} />
          <span className="ellipsis">{t(`workspace.tree.parts.${part.part}`)}</span>
          {part.invalid && (
            <StatusIcon status={object.states?.includes('error') ? 'error' : 'invalid'} />
          )}
        </div>
      );
    }
    case 'object': {
      const object = row.object;
      const statuses = statusesOf(object);
      const qualified = qualifiedName(provider, object);
      const isData = EXPANDABLE.includes(object.kind);
      const hasSource = !['column', 'foreign-key', 'constraint'].includes(object.kind);
      const marked = isBookmarked(bookmarks, object);
      const constants = object.kind === 'package' && isConstants(object.schema, object.name);
      const commands = objectCommands(t, tabId, provider, object);
      const menu: MenuItem[] = [
        isData && {
          label: t('workspace.tree.menu.showData'),
          icon: <Table2 size={15} />,
          onClick: () => void showData(tabId, object),
        },
        isData &&
          provider !== 'salesforce' && {
            label: t('dataView.menu'),
            title: t('dataView.menuHint'),
            icon: <TableProperties size={15} />,
            onClick: () => void openDataEditor(tabId, object),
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
        // Toute la table, relue en flux par le moteur (jamais gardée en mémoire).
        isData && {
          label: t('exports.menu'),
          icon: <Download size={15} />,
          onClick: () =>
            useUi.getState().open({
              kind: 'export',
              source: {
                tabId,
                name: object.name,
                query: `SELECT * FROM ${qualified}`,
                table: qualified,
              },
            }),
        },
        isData && {
          label: t('copy.menu'),
          title: t('copy.menuHint'),
          icon: <CopyPlus size={15} />,
          onClick: () =>
            openCopy(tabId, { kind: 'tables', schema: object.schema, selected: [object] }),
        },
        object.kind === 'table' &&
          provider !== 'salesforce' && {
            label: t('subset.menu'),
            title: t('subset.menuHint'),
            icon: <Waypoints size={15} />,
            onClick: () => openSubset(tabId, { object }),
          },
        hasSource && {
          label: isData ? t('workspace.tree.menu.ddl') : t('workspace.tree.menu.source'),
          icon: <FileCode2 size={15} />,
          onClick: () => void openSource(tabId, object),
        },
        ...(object.parts ?? []).map(({ part }) => ({
          label: t(`workspace.tree.partHint.${part}`),
          icon: <PartIcon part={part} size={15} />,
          onClick: () => void openSource(tabId, object, { part }),
        })),
        // Recompiler : aussi un objet valide (après un changement de ce dont il dépend).
        provider === 'oracle' &&
          COMPILE_TYPES[object.kind] && {
            label: t('invalid.recompile'),
            icon: <Hammer size={15} />,
            onClick: () => void recompileObject(tabId, object),
          },
        object.kind === 'table' && {
          label: t('dataImport.menu'),
          icon: <FileUp size={15} />,
          // Fichier choisi d'abord : la fenêtre s'ouvre sur son aperçu.
          onClick: () =>
            void backend.pickDataFile(t('dataImport.choose')).then((path) => {
              if (path)
                useUi.getState().open({
                  kind: 'import-data',
                  tabId,
                  schema: object.schema,
                  table: object.name,
                  path,
                });
            }),
        },
        object.kind === 'table' && {
          label: t('designer.menu.editTable'),
          icon: <PencilRuler size={15} />,
          onClick: () => openTableDesign(tabId, object.schema, object.name),
        },
        object.kind === 'view' && {
          label: t('designer.menu.editView'),
          icon: <PencilRuler size={15} />,
          onClick: () =>
            useUi
              .getState()
              .open({ kind: 'view', tabId, schema: object.schema, view: object.name }),
        },
        documentable &&
          (object.kind === 'table' || (object.kind === 'view' && COMMENTS[provider].view)) && {
            label: t('assist.comments.menu'),
            icon: <MessageSquareText size={15} />,
            onClick: () =>
              useUi.getState().open({
                kind: 'comments',
                tabId,
                schema: object.schema,
                object: object.name,
              }),
          },
        object.kind === 'package' && {
          label: t('constants.flag'),
          title: t('constants.flagHint'),
          icon: constants ? <Check size={15} /> : <Pi size={15} />,
          onClick: () => void toggleConstantPackage(tabId, object),
        },
        provider === 'oracle' &&
          object.kind === 'package' && {
            label: t('unitTests.runPackage'),
            title: t('unitTests.runPackageHint'),
            icon: <FlaskConical size={15} />,
            onClick: () => void runPackageTests(tabId, object.schema, object.name),
          },
        constants && {
          label: t('constants.refresh'),
          icon: <RefreshCw size={15} />,
          onClick: () => refreshConstants(tabId),
        },
        (object.kind === 'function' || object.kind === 'procedure') && {
          label: t('designer.menu.run'),
          icon: <Play size={15} />,
          onClick: () => useUi.getState().open({ kind: 'routine', tabId, routine: object }),
        },
        provider === 'oracle' &&
          DEBUGGABLE.includes(object.kind) && {
            label: t('debugger.menu'),
            title: t('debugger.menuHint'),
            icon: <Bug size={15} />,
            onClick: () => void openDebugger(tabId, object),
          },
        {
          label: t(marked ? 'workspace.tree.menu.unbookmark' : 'workspace.tree.menu.bookmark'),
          icon: marked ? <StarOff size={15} /> : <Star size={15} />,
          onClick: () => useBookmarks.getState().toggle(connectionId, object),
        },
        DROPPABLE.includes(object.kind) && {
          label: t('dependencies.menu'),
          icon: <Network size={15} />,
          onClick: () => openDependencies(tabId, object),
        },
        // Administration (déclencheurs, contraintes, index, statistiques) : groupe à part.
        ...(commands.length ? ['-' as const, ...commands] : []),
        '-',
        insertItem(t, tabId, qualified),
        copyItem(t, object.name),
        isData && {
          label: t('workspace.tree.menu.refresh'),
          icon: <RefreshCw size={15} />,
          onClick: () => {
            // Colonnes, index, clés et commentaire de l'objet ; auto-complétion du schéma.
            useTree.getState().refreshObject(tabId, object);
            void useSessions.getState().loadCompletion(tabId, object.schema, true);
          },
        },
        DROPPABLE.includes(object.kind) && '-',
        DROPPABLE.includes(object.kind) && {
          label: t('dependencies.drop'),
          icon: <Trash2 size={15} />,
          danger: true,
          onClick: () => useUi.getState().open({ kind: 'dependencies', tabId, object, drop: true }),
        },
      ];
      return (
        <div
          {...common}
          className={['tree-row tree-object', ...statuses.map((s) => `is-${s}`)].join(' ')}
          aria-expanded={row.expandable ? expanded : undefined}
          // Tables et vues : glisser-déposer au pointeur (diagrammes, éditeur) ; les autres
          // objets, glisser-déposer du navigateur vers l'éditeur.
          draggable={!DIAGRAM_KINDS.includes(object.kind)}
          onDragStart={(e) => e.dataTransfer.setData('text/plain', qualified)}
          onPointerDown={(e) => {
            if (DIAGRAM_KINDS.includes(object.kind))
              startObjectDrag(e, { tabId, object, text: qualified });
          }}
          // Table, vue : dépliée. Autre objet : sa définition en aperçu (la spécification d'un
          // package ou d'un type, déplié au passage) ; un double-clic la garde ouverte. Second
          // clic d'un double-clic ignoré (`detail`) : la définition n'est pas relue pour rien.
          onClick={(e) => {
            if (!hasDefinition(object.kind)) return row.expandable ? onToggle() : undefined;
            if (e.detail > 1) return;
            if (row.expandable && !expanded) onToggle();
            void openSource(tabId, object, { part: object.parts && 'spec', preview: true });
          }}
          onDoubleClick={() => {
            if (isData) void showData(tabId, object);
            else if (hasSource)
              void openSource(tabId, object, { part: object.parts && 'spec', preview: 'keep' });
          }}
          onContextMenu={(e) => openMenu(e, menu)}
          title={`${object.name}${object.detail ? ` ${object.detail}` : ''}${object.comment ? `\n${object.comment}` : ''}`}
        >
          {!row.expandable ? (
            <span className="tree-chevron-space" />
          ) : object.parts ? (
            // Le chevron replie ou déplie seulement, sans ouvrir la définition.
            <span
              className="tree-chevron-hit"
              onClick={(e) => {
                e.stopPropagation();
                onToggle();
              }}
              onDoubleClick={(e) => e.stopPropagation()}
            >
              {chevron}
            </span>
          ) : (
            chevron
          )}
          <ObjectIcon kind={object.kind} />
          <span className="ellipsis">{object.name}</span>
          {constants && (
            <Pi size={11} className="tree-constants-icon" aria-label={t('constants.badge')} />
          )}
          <StatusMarks statuses={statuses} />
          {row.bookmark && <span className="tree-detail">{object.schema}</span>}
          {!row.bookmark && !row.flagged && (object.detail || object.parent) && (
            <span className="tree-detail">
              {object.kind === 'trigger' || (object.kind === 'index' && !object.detail)
                ? object.parent
                : object.detail}
            </span>
          )}
          {/* Signet en un clic : étoile au survol, pleine quand l'objet est déjà en signet. */}
          <button
            type="button"
            className={`tree-bookmark-btn${marked ? ' on' : ''}`}
            title={t(marked ? 'workspace.tree.menu.unbookmark' : 'workspace.tree.menu.bookmark')}
            aria-label={t(
              marked ? 'workspace.tree.menu.unbookmark' : 'workspace.tree.menu.bookmark',
            )}
            aria-pressed={marked}
            draggable={false}
            onPointerDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              useBookmarks.getState().toggle(connectionId, object);
            }}
          >
            <Star size={12} />
          </button>
        </div>
      );
    }
  }
}

/** Icône d'une partie : la spécification (ce que l'objet déclare) ou le corps (son code). */
function PartIcon({ part, size }: { part: SourcePart; size: number }) {
  const Icon = part === 'spec' ? ScrollText : Braces;
  return <Icon size={size} className="object-icon tree-part-icon" />;
}

/**
 * Rafraîchit des catégories d'un schéma (listes et objets dépliés), et l'auto-complétion du
 * schéma quand elles contiennent des tables ou des vues.
 */
function refreshCategories(tabId: string, schema: string, kinds: ObjectKind[]) {
  useTree.getState().refreshCategories(tabId, schema, kinds);
  if (kinds.some((k) => k === 'table' || k === 'view' || k === 'materialized-view'))
    void useSessions.getState().loadCompletion(tabId, schema, true);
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
      onClick: () => openTableDesign(tabId, schema),
    },
    {
      kind: 'view' as const,
      label: t('designer.menu.newView'),
      icon: <Eye size={15} />,
      onClick: () => useUi.getState().open({ kind: 'view', tabId, schema }),
    },
  ].filter((item) => CATEGORIES[provider].includes(item.kind));
