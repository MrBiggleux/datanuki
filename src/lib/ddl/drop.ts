// Suppressions demandées depuis un diagramme : une clé étrangère (relation), une table et les
// clés des autres tables qui la référencent.

import { qualifiedName, quoteIdent } from '../sql/ident';
import type { Provider, Relation } from '../types';

/** SQLite et DuckDB ne suppriment pas une contrainte d'une table existante. */
export const canDropForeignKey = (provider: Provider) =>
  provider !== 'sqlite' && provider !== 'duckdb';

/** ALTER TABLE … DROP CONSTRAINT (DROP FOREIGN KEY pour MySQL et MariaDB), ou null. */
export function dropForeignKey(provider: Provider, relation: Relation): string | null {
  if (!canDropForeignKey(provider)) return null;
  const table = qualifiedName(provider, { schema: relation.schema, name: relation.table });
  const name = quoteIdent(provider, relation.name);
  const mysqlLike = provider === 'mysql' || provider === 'mariadb';
  return `ALTER TABLE ${table} DROP ${mysqlLike ? 'FOREIGN KEY' : 'CONSTRAINT'} ${name}`;
}

/**
 * DROP TABLE des tables, précédés de la suppression des clés étrangères qui les référencent
 * (SQL Server, MySQL et Oracle sans CASCADE CONSTRAINTS refusent sinon), y compris entre
 * tables supprimées ensemble : l'ordre des DROP TABLE n'importe plus. Les clés d'une table
 * vers elle-même partent avec elle.
 */
export function dropTables(
  provider: Provider,
  objects: { schema: string; name: string }[],
  relations: Relation[],
): string[] {
  const dropped = (schema: string, name: string) =>
    objects.some((o) => o.schema === schema && o.name === name);
  const referencing = relations.filter(
    (r) =>
      dropped(r.refSchema, r.refTable) && !(r.schema === r.refSchema && r.table === r.refTable),
  );
  return [
    ...referencing.flatMap((r) => dropForeignKey(provider, r) ?? []),
    ...objects.map((o) => `DROP TABLE ${qualifiedName(provider, o)}`),
  ];
}
