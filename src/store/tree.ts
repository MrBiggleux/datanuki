import { create } from 'zustand';
import { backend } from '../lib/backend';
import type { StatusChoice } from '../lib/objectState';
import {
  TABLE_CHILDREN,
  type ColumnInfo,
  type DbObject,
  type ObjectKind,
  type SchemaInfo,
} from '../lib/types';
import { sessionOf } from './sessions';

/** Données d'un nœud, chargées à la première ouverture. */
export interface Loaded<T> {
  status: 'loading' | 'done' | 'error';
  items: T[];
  error?: unknown;
}

/**
 * Clés des nœuds dépliables :
 * - `s|schéma` : schéma ; `sys` : dossier des schémas système ;
 * - `k|schéma|sorte` : dossier d'une catégorie (Tables, Vues, Packages…) ;
 * - `x|schéma|sorte|nom` : table ou vue (sous-dossiers colonnes, index…) ;
 * - `f|schéma|table|sorte` : sous-dossier d'une table.
 */
export interface TreeTab {
  expanded: Record<string, true>;
  schemas?: Loaded<SchemaInfo>;
  objects: Record<string, Loaded<DbObject>>;
  columns: Record<string, Loaded<ColumnInfo>>;
  filter: string;
  /** États retenus par le filtre ; vide : tous les objets. */
  statuses: StatusChoice[];
  /** Par schéma, contraintes, clés et index qui ont un état : lus quand on filtre par état. */
  tableStates: Record<string, Loaded<DbObject>>;
}

const EMPTY: TreeTab = {
  expanded: {},
  objects: {},
  columns: {},
  filter: '',
  statuses: [],
  tableStates: {},
};

interface TreeState {
  byTab: Record<string, TreeTab>;
  toggle: (tabId: string, key: string, open?: boolean) => void;
  setFilter: (tabId: string, filter: string) => void;
  setStatuses: (tabId: string, statuses: StatusChoice[]) => void;
  loadSchemas: (tabId: string, force?: boolean) => Promise<void>;
  loadObjects: (tabId: string, schema: string, kind: ObjectKind, force?: boolean) => Promise<void>;
  loadColumns: (tabId: string, schema: string, table: string, force?: boolean) => Promise<void>;
  loadTableObjects: (
    tabId: string,
    schema: string,
    table: string,
    kind: ObjectKind,
    force?: boolean,
  ) => Promise<void>;
  loadTableStates: (tabId: string, schema: string, force?: boolean) => Promise<void>;
  /** Oublie tout ce qui a été chargé (rafraîchir) en gardant les nœuds dépliés. */
  reset: (tabId: string) => void;
  /**
   * Rafraîchit des catégories d'un schéma (Tables, Vues…) : leurs listes sont relues, et ce
   * qui était chargé de leurs objets (colonnes, index…) oublié, relu s'il est déplié.
   */
  refreshCategories: (tabId: string, schema: string, kinds: ObjectKind[]) => void;
  /**
   * Rafraîchit une table ou une vue : colonnes, index, clés, déclencheurs… relus, et son
   * commentaire (infobulle) mis à jour dans la liste de sa catégorie, sans la recharger.
   */
  refreshObject: (tabId: string, object: DbObject) => void;
  /** Relit ce qui est chargé et touché par un changement de structure (DDL d'une feuille). */
  refreshChanged: (tabId: string, change: SchemaChange) => void;
  collapseAll: (tabId: string) => void;
}

/** Changement de la structure d'un schéma (`lib/ddlRefresh.ts`). */
export interface SchemaChange {
  schema: string;
  kinds: ObjectKind[];
  /** Tables et vues dont les colonnes, index, clés ou déclencheurs ont pu changer. */
  tables: string[];
  /** Tables et vues supprimées ou renommées : leur contenu est oublié. */
  gone: string[];
  /** Objets rangés sous une table qui n'est pas connue (index ou déclencheur modifié seul). */
  names: string[];
}

export const objectsKey = (schema: string, kind: ObjectKind) => `${schema}|${kind}`;
export const tableKey = (schema: string, table: string, kind: ObjectKind = 'column') =>
  `${schema}|${table}|${kind}`;

export const useTree = create<TreeState>()((set, get) => {
  const tab = (tabId: string) => get().byTab[tabId] ?? EMPTY;
  const update = (tabId: string, f: (t: TreeTab) => Partial<TreeTab>) =>
    set((s) => {
      const current = s.byTab[tabId] ?? EMPTY;
      return { byTab: { ...s.byTab, [tabId]: { ...current, ...f(current) } } };
    });

  const tickets = new Map<string, number>();

  /** Charge une liste dans `objects`, `columns` ou `tableStates` sous la clé donnée. */
  async function load<T>(
    tabId: string,
    field: 'objects' | 'columns' | 'tableStates',
    key: string,
    fetch: (sessionId: string) => Promise<T[]>,
    force = false,
  ) {
    const sessionId = sessionOf(tabId)?.info?.sessionId;
    const existing = (tab(tabId)[field] as Record<string, Loaded<T>>)[key];
    if (!sessionId || (existing && existing.status !== 'error' && !force)) return;
    const put = (value: Loaded<T>) =>
      update(tabId, (t) => ({ [field]: { ...t[field], [key]: value } }) as Partial<TreeTab>);
    // Relue avant la fin d'une première lecture : la plus récente l'emporte, quel que soit
    // l'ordre des réponses.
    const slot = `${tabId}|${field}|${key}`;
    const ticket = (tickets.get(slot) ?? 0) + 1;
    tickets.set(slot, ticket);
    const last = () => tickets.get(slot) === ticket;
    put({ status: 'loading', items: existing?.items ?? [] });
    try {
      const items = await fetch(sessionId);
      if (last()) put({ status: 'done', items });
    } catch (error) {
      if (last()) put({ status: 'error', items: [], error });
    }
  }

  /**
   * États des tables d'un schéma périmés : relus si le filtre s'en sert, sinon oubliés. Une
   * commande relit d'un coup chaque sous-dossier d'une table : une seule lecture ici pour tous.
   */
  const outdated = new Set<string>();
  function refreshTableStates(tabId: string, schema: string) {
    const key = `${tabId}|${schema}`;
    if (!tab(tabId).tableStates[schema] || outdated.has(key)) return;
    outdated.add(key);
    queueMicrotask(() => {
      outdated.delete(key);
      if (tab(tabId).statuses.length) void get().loadTableStates(tabId, schema, true);
      else
        update(tabId, (t) => {
          const { [schema]: _old, ...tableStates } = t.tableStates;
          return { tableStates };
        });
    });
  }

  return {
    byTab: {},
    toggle: (tabId, key, open) =>
      update(tabId, (t) => {
        const expanded = { ...t.expanded };
        const next = open ?? !expanded[key];
        if (next) expanded[key] = true;
        else delete expanded[key];
        return { expanded };
      }),
    setFilter: (tabId, filter) => update(tabId, () => ({ filter })),
    setStatuses: (tabId, statuses) => update(tabId, () => ({ statuses })),
    async loadSchemas(tabId, force) {
      const sessionId = sessionOf(tabId)?.info?.sessionId;
      const existing = tab(tabId).schemas;
      if (!sessionId || (existing && existing.status !== 'error' && !force)) return;
      update(tabId, () => ({ schemas: { status: 'loading', items: existing?.items ?? [] } }));
      try {
        const items = await backend.schemas(sessionId);
        update(tabId, () => ({ schemas: { status: 'done', items } }));
      } catch (error) {
        update(tabId, () => ({ schemas: { status: 'error', items: [], error } }));
      }
    },
    loadObjects(tabId, schema, kind, force) {
      if (force && kind === 'table') refreshTableStates(tabId, schema);
      return load(
        tabId,
        'objects',
        objectsKey(schema, kind),
        (id) => backend.objects(id, schema, kind),
        force,
      );
    },
    loadColumns: (tabId, schema, table, force) =>
      load(
        tabId,
        'columns',
        tableKey(schema, table),
        (id) => backend.columns(id, schema, table),
        force,
      ),
    loadTableObjects(tabId, schema, table, kind, force) {
      if (force) refreshTableStates(tabId, schema);
      return load(
        tabId,
        'objects',
        tableKey(schema, table, kind),
        (id) => backend.tableObjects(id, schema, table, kind),
        force,
      );
    },
    loadTableStates: (tabId, schema, force) =>
      load(tabId, 'tableStates', schema, (id) => backend.tableStates(id, schema), force),
    reset: (tabId) =>
      update(tabId, () => ({ schemas: undefined, objects: {}, columns: {}, tableStates: {} })),
    refreshCategories(tabId, schema, kinds) {
      const current = tab(tabId);
      const names = kinds.flatMap(
        (kind) => current.objects[objectsKey(schema, kind)]?.items.map((o) => o.name) ?? [],
      );
      // Clés « schéma|table|sorte » des objets de ces catégories (pas « schéma|sorte »).
      const prefixes = names.map((name) => `${schema}|${name}|`);
      const kept = <T>(map: Record<string, T>) =>
        Object.fromEntries(
          Object.entries(map).filter(([key]) => !prefixes.some((p) => key.startsWith(p))),
        );
      update(tabId, (t) => ({ objects: kept(t.objects), columns: kept(t.columns) }));
      // Listes relues en gardant les anciennes affichées le temps du chargement.
      for (const kind of kinds) void get().loadObjects(tabId, schema, kind, true);
    },
    refreshObject(tabId, object) {
      const { schema, name, kind } = object;
      void get().loadColumns(tabId, schema, name, true);
      if (kind === 'table')
        for (const child of TABLE_CHILDREN.slice(1))
          void get().loadTableObjects(tabId, schema, name, child, true);
      const sessionId = sessionOf(tabId)?.info?.sessionId;
      if (!sessionId) return;
      void backend
        .objectComment(sessionId, object)
        .then((comment) =>
          update(tabId, (t) => {
            const key = objectsKey(schema, kind);
            const list = t.objects[key];
            if (!list) return {};
            const items = list.items.map((o) => (o.name === name ? { ...o, comment } : o));
            return { objects: { ...t.objects, [key]: { ...list, items } } };
          }),
        )
        // Commentaire illisible (droits) : l'infobulle garde l'ancien.
        .catch(() => undefined);
    },
    refreshChanged(tabId, { schema, kinds, tables, gone, names }) {
      const lost = gone.map((name) => `${schema}|${name}|`);
      if (lost.length) {
        const kept = <T>(map: Record<string, T>, of = (key: string) => key) =>
          Object.fromEntries(
            Object.entries(map).filter(([key]) => !lost.some((p) => of(key).startsWith(p))),
          );
        // Clés dépliées : `x|schéma|sorte|nom` et `f|schéma|nom|sorte`, signets compris.
        const table = (key: string) => {
          const [type, owner, a, ...rest] = key.split('|');
          if (type === 'f' || type === 'bf') return `${owner}|${a}|`;
          return type === 'x' ? `${owner}|${rest.join('|')}|` : `${owner}|${rest[0]}|`;
        };
        update(tabId, (t) => ({
          objects: kept(t.objects),
          columns: kept(t.columns),
          expanded: kept(t.expanded, (key) => (/^b?[xf]\|/.test(key) ? table(key) : '')),
        }));
      }
      const current = tab(tabId);
      for (const kind of kinds)
        if (current.objects[objectsKey(schema, kind)])
          void get().loadObjects(tabId, schema, kind, true);
      const wanted = new Set(names);
      for (const [key, loaded] of Object.entries(current.objects)) {
        const child = TABLE_CHILDREN.find((kind) => key.endsWith(`|${kind}`));
        if (!child || !key.startsWith(`${schema}|`) || key === objectsKey(schema, child)) continue;
        const table = key.slice(schema.length + 1, -child.length - 1);
        if (tables.includes(table) || loaded.items.some((o) => wanted.has(o.name)))
          void get().loadTableObjects(tabId, schema, table, child, true);
      }
      for (const table of tables)
        if (current.columns[tableKey(schema, table)])
          void get().loadColumns(tabId, schema, table, true);
      if (tables.length || names.length) refreshTableStates(tabId, schema);
    },
    collapseAll: (tabId) => update(tabId, () => ({ expanded: {} })),
  };
});

export const treeOf = (tabId: string) => useTree.getState().byTab[tabId] ?? EMPTY;
export const EMPTY_TREE = EMPTY;
