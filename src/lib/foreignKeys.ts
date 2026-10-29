// Enregistrements liés d'un résultat : colonnes du résultat qui forment une clé étrangère
// d'une table de la requête, et requête qui lit l'enregistrement référencé (lancée seulement
// à la demande, depuis la cellule). Module sans état, testé (`foreignKeys.test.ts`).

import { literal } from './gridEdit';
import { qualifiedName, quoteIdent } from './sql/ident';
import type { CellValue, ColumnMeta, Provider, Relation, Row } from './types';

/** Clé étrangère portée par des colonnes du résultat (indices, dans l'ordre de la clé). */
export interface ResultLink {
  relation: Relation;
  columns: number[];
}

/** Table lue par la requête, schéma résolu (`null` : celui de la session). */
export interface QueryTable {
  schema: string | null;
  table: string;
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * Colonnes du résultat qui portent une clé étrangère d'une table de la requête : toutes les
 * colonnes de la clé doivent y être, sous leur nom (un nom en double dans le résultat est
 * ambigu, donc ignoré). Une colonne ne reçoit que le premier lien trouvé (tables dans l'ordre
 * de la requête). `schema` : schéma courant, pour les tables nommées sans schéma.
 */
export function resultLinks(
  columns: ColumnMeta[],
  tables: QueryTable[],
  relations: Relation[],
  schema: string,
): Record<number, ResultLink> {
  const counts = new Map<string, number>();
  for (const c of columns)
    counts.set(c.name.toLowerCase(), (counts.get(c.name.toLowerCase()) ?? 0) + 1);
  const indexOf = (name: string) =>
    counts.get(name.toLowerCase()) === 1 ? columns.findIndex((c) => same(c.name, name)) : -1;
  const links: Record<number, ResultLink> = {};
  for (const table of tables) {
    const tableSchema = table.schema ?? schema;
    for (const relation of relations) {
      if (!same(relation.table, table.table) || !same(relation.schema, tableSchema)) continue;
      const indexes = relation.columns.map(indexOf);
      if (!indexes.length || indexes.some((i) => i < 0)) continue;
      const link = { relation, columns: indexes };
      for (const i of indexes) if (!(i in links)) links[i] = link;
    }
  }
  return links;
}

/** Valeurs de la clé dans une ligne ; `null` si l'une est vide (pas d'enregistrement lié). */
export function linkValues(link: ResultLink, row: Row): CellValue[] | null {
  const values = link.columns.map((i) => row[i] ?? null);
  return values.some((v) => v === null) ? null : values;
}

/**
 * Requête qui lit l'enregistrement référencé : la table cible filtrée sur ses colonnes
 * référencées (sa clé), valeurs écrites selon la base et le type des colonnes du résultat.
 */
export function lookupStatement(
  provider: Provider,
  relation: Relation,
  values: CellValue[],
  metas: ColumnMeta[],
): string {
  const where = relation.refColumns.map((column, i) => {
    const value = values[i];
    const written =
      provider === 'salesforce'
        ? `'${String(value).replace(/[\\']/g, '\\$&')}'`
        : literal(provider, value, metas[i]);
    return `${quoteIdent(provider, column)} = ${written}`;
  });
  if (provider === 'salesforce')
    return `SELECT FIELDS(ALL) FROM ${relation.refTable} WHERE ${where.join(' AND ')} LIMIT 1`;
  const table = qualifiedName(provider, { schema: relation.refSchema, name: relation.refTable });
  return `SELECT * FROM ${table} WHERE ${where.join(' AND ')}`;
}
