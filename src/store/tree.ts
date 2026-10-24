import { create } from 'zustand';
import { backend } from '../lib/backend';
import type { ColumnInfo, DbObject, ObjectKind, SchemaInfo } from '../lib/types';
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
}

const EMPTY: TreeTab = { expanded: {}, objects: {}, columns: {}, filter: '' };

interface TreeState {
  byTab: Record<string, TreeTab>;
  toggle: (tabId: string, key: string, open?: boolean) => void;
  setFilter: (tabId: string, filter: string) => void;
  loadSchemas: (tabId: string, force?: boolean) => Promise<void>;
  loadObjects: (tabId: string, schema: string, kind: ObjectKind, force?: boolean) => Promise<void>;
  loadColumns: (tabId: string, schema: string, table: string, force?: boolean) => Promise<void>;
  loadTableObjects: (
    tabId: string,
    schema: string,
    table: string,
    kind: ObjectKind,
  ) => Promise<void>;
  /** Oublie tout ce qui a été chargé (rafraîchir) en gardant les nœuds dépliés. */
  reset: (tabId: string) => void;
  collapseAll: (tabId: string) => void;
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

  /** Charge une liste dans `objects` ou `columns` sous la clé donnée. */
  async function load<T>(
    tabId: string,
    field: 'objects' | 'columns',
    key: string,
    fetch: (sessionId: string) => Promise<T[]>,
    force = false,
  ) {
    const sessionId = sessionOf(tabId)?.info?.sessionId;
    const existing = (tab(tabId)[field] as Record<string, Loaded<T>>)[key];
    if (!sessionId || (existing && existing.status !== 'error' && !force)) return;
    const put = (value: Loaded<T>) =>
      update(tabId, (t) => ({ [field]: { ...t[field], [key]: value } }) as Partial<TreeTab>);
    put({ status: 'loading', items: existing?.items ?? [] });
    try {
      put({ status: 'done', items: await fetch(sessionId) });
    } catch (error) {
      put({ status: 'error', items: [], error });
    }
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
    loadObjects: (tabId, schema, kind, force) =>
      load(
        tabId,
        'objects',
        objectsKey(schema, kind),
        (id) => backend.objects(id, schema, kind),
        force,
      ),
    loadColumns: (tabId, schema, table, force) =>
      load(
        tabId,
        'columns',
        tableKey(schema, table),
        (id) => backend.columns(id, schema, table),
        force,
      ),
    loadTableObjects: (tabId, schema, table, kind) =>
      load(tabId, 'objects', tableKey(schema, table, kind), (id) =>
        backend.tableObjects(id, schema, table, kind),
      ),
    reset: (tabId) => update(tabId, () => ({ schemas: undefined, objects: {}, columns: {} })),
    collapseAll: (tabId) => update(tabId, () => ({ expanded: {} })),
  };
});

export const treeOf = (tabId: string) => useTree.getState().byTab[tabId] ?? EMPTY;
export const EMPTY_TREE = EMPTY;
