import { useCallback, useEffect, useMemo } from 'react';
import type { NamePart } from '../lib/sql/definition';
import type { ObjectNames } from '../lib/sql/objectNames';
import {
  CATEGORIES,
  type DbObject,
  type ObjectKind,
  type Provider,
  type SchemaInfo,
  type TableColumns,
} from '../lib/types';
import { useSettings } from '../store/settings';
import { objectsKey, treeOf, useTree, type Loaded } from '../store/tree';

/**
 * Deux objets du même nom : le premier type trouvé. Une vue matérialisée d'Oracle a aussi une
 * table, un index porte souvent le nom de sa contrainte.
 */
const ORDER: ObjectKind[] = [
  'materialized-view',
  'table',
  'view',
  'package',
  'procedure',
  'function',
  'type',
  'sequence',
  'synonym',
  'trigger',
  'event',
  'index',
];

/** Bases où un nom entre délimiteurs garde sa casse ; ailleurs, elle est ignorée. */
const EXACT_CASE: Provider[] = ['oracle', 'postgres'];

/** Noms d'une liste, en minuscules. Une entrée par liste : relue, elle est une nouvelle liste. */
const byList = new WeakMap<readonly unknown[], Map<string, string[]>>();
function namesOf<T>(list: readonly T[], names: (item: T) => string[]): Map<string, string[]> {
  let map = byList.get(list);
  if (!map) {
    map = new Map();
    for (const item of list)
      for (const name of names(item)) {
        const key = name.toLowerCase();
        const same = map.get(key);
        if (same) same.push(name);
        else map.set(key, [name]);
      }
    byList.set(list, map);
  }
  return map;
}

const NO_OBJECTS: Record<string, Loaded<DbObject>> = {};

/** Recherche dans ce que l'arborescence a chargé (exportée pour les tests). */
export function lookupNames(
  provider: Provider,
  current: string,
  objects: Record<string, Loaded<DbObject>>,
  schemas: SchemaInfo[],
  tables: TableColumns[],
): ObjectNames {
  const kinds = ORDER.filter((k) => CATEGORIES[provider].includes(k));
  const has = (names: string[] | undefined, { text, quoted }: NamePart) =>
    !!names && (!quoted || !EXACT_CASE.includes(provider) || names.includes(text));
  return {
    object(schema, name) {
      const key = name.text.toLowerCase();
      let read = false;
      for (const kind of kinds) {
        const list = objects[objectsKey(schema ?? current, kind)];
        if (!list) continue;
        read = true;
        if (has(namesOf(list.items, (o) => [o.name]).get(key), name)) return kind;
      }
      return read ? null : undefined;
    },
    schema(parts) {
      const text = parts.map((p) => p.text).join('.');
      const found = namesOf(schemas, (s) => [s.name]).get(text.toLowerCase());
      if (!has(found, { ...parts[0], text })) return null;
      return found!.includes(text) ? text : found![0];
    },
    column: (name) =>
      namesOf(tables, (t) => (t.system ? [] : t.columns)).has(name.text.toLowerCase()),
  };
}

/** Types d'objets cités par leur schéma, lus à la première citation (`hr.employees`). */
const CITED: ObjectKind[] = ORDER.filter((k) => !['trigger', 'event', 'index'].includes(k));

/**
 * Objets connus de la feuille, pour leurs couleurs dans l'éditeur ; `null` : réglage éteint, ou
 * feuille sans connexion. Rien n'est lu en double : ce sont les listes de l'arborescence, donc
 * toujours d'accord avec elle, et relues avec elle. Astuce React : le sélecteur rend `NO_OBJECTS`
 * (toujours le même objet) quand le réglage est éteint : l'éditeur ne se redessine pas quand
 * l'arborescence charge.
 */
export function useObjectNames(
  tabId: string,
  provider: Provider | null,
  schema: string | undefined,
  tables: TableColumns[],
  connected: boolean,
) {
  const mode = useSettings((s) => s.objectNames);
  const on = mode !== 'none' && connected && !!provider && !!schema;
  const objects = useTree((s) => (on ? s.byTab[tabId]?.objects : undefined) ?? NO_OBJECTS);
  const schemas = useTree((s) => (on ? s.byTab[tabId]?.schemas?.items : undefined));
  const load = useCallback(
    (name: string, only: ObjectKind[]) => {
      if (!provider) return;
      const store = useTree.getState();
      for (const kind of CATEGORIES[provider])
        // Absente seulement : une liste refusée (droits) n'est pas redemandée à chaque frappe.
        if (only.includes(kind) && !treeOf(tabId).objects[objectsKey(name, kind)])
          void store.loadObjects(tabId, name, kind);
    },
    [tabId, provider],
  );
  // Schéma de la feuille : lu par l'arborescence à la connexion ; ici, celui choisi ensuite.
  const missing = on && CATEGORIES[provider].some((kind) => !objects[objectsKey(schema, kind)]);
  useEffect(() => {
    if (missing && schema) load(schema, ORDER);
  }, [missing, schema, load]);
  const unknownSchemas = on && !schemas;
  useEffect(() => {
    if (unknownSchemas && !treeOf(tabId).schemas) void useTree.getState().loadSchemas(tabId);
  }, [unknownSchemas, tabId]);

  const names = useMemo(
    () => (on ? lookupNames(provider, schema, objects, schemas ?? [], tables) : null),
    [on, provider, schema, objects, schemas, tables],
  );
  const onUnread = useCallback(
    (cited: string[]) => {
      for (const name of cited) load(name, CITED);
    },
    [load],
  );
  return { names, icons: mode === 'icons', onUnread };
}
