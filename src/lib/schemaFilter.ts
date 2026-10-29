// Schémas affichés d'une connexion : tous, ou ceux retenus (schéma du compte, noms choisis).

import type { Provider, SchemaFilter, SchemaInfo } from './types';

/** Tous les schémas, choisi explicitement (« Tout afficher ») : remplace le filtre par défaut. */
export const ALL_SCHEMAS: SchemaFilter = { current: false, names: [] };

/**
 * Filtre appliqué à une connexion : celui choisi, sinon, par défaut, le seul schéma courant
 * (celui du compte ou choisi dans la connexion) pour Oracle, où chaque compte est un schéma
 * et la liste est longue, et pour une connexion dont le schéma est fixé ; tous ailleurs.
 */
export function connectionFilter(connection: {
  provider: Provider;
  schema?: string | null;
  schemaFilter?: SchemaFilter | null;
}): SchemaFilter | null {
  if (connection.schemaFilter) return connection.schemaFilter;
  return connection.provider === 'oracle' || connection.schema?.trim()
    ? { current: true, names: [] }
    : null;
}

/** Le filtre retient-il quelque chose ? Un filtre vide n'en est pas un (tout s'affiche). */
export function isActive(filter: SchemaFilter | null | undefined): filter is SchemaFilter {
  return !!filter && (filter.current || filter.names.length > 0);
}

/** Le schéma est-il retenu ? */
export function isShown(schema: SchemaInfo, filter: SchemaFilter | null | undefined): boolean {
  if (!isActive(filter)) return true;
  if (filter.current && schema.isDefault) return true;
  const name = schema.name.toLowerCase();
  return filter.names.some((n) => n.toLowerCase() === name);
}

/**
 * Schémas affichés, dans leur ordre ; `keep` (schéma de la feuille, d'un côté de la
 * comparaison) reste dans la liste même s'il n'est pas retenu, pour ne pas disparaître du
 * sélecteur qui l'affiche.
 */
export function shownSchemas(
  schemas: SchemaInfo[],
  filter: SchemaFilter | null | undefined,
  keep?: string | null,
): SchemaInfo[] {
  if (!isActive(filter)) return schemas;
  return schemas.filter((s) => s.name === keep || isShown(s, filter));
}

/** Filtre qui ne garde que ce schéma (celui du compte s'il l'est : il suit le compte). */
export function onlySchema(schema: SchemaInfo): SchemaFilter {
  return schema.isDefault ? { current: true, names: [] } : { current: false, names: [schema.name] };
}

/** Filtre sans ce schéma : tous les autres retenus (le schéma du compte reste à part). */
export function withoutSchema(
  schemas: SchemaInfo[],
  filter: SchemaFilter | null | undefined,
  schema: SchemaInfo,
): SchemaFilter {
  const shown = schemas.filter((s) => isShown(s, filter));
  const current = shown.some((s) => s.isDefault) && !schema.isDefault;
  return {
    current,
    names: shown
      .filter((s) => s.name !== schema.name && !(current && s.isDefault))
      .map((s) => s.name),
  };
}
