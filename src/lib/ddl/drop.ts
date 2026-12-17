// Suppressions demandées depuis un diagramme, l'arborescence ou une comparaison : une clé
// étrangère (relation), une table et les clés des autres tables qui la référencent, un autre
// objet (vue, routine, déclencheur…).

import { qualifiedName, quoteIdent } from '../sql/ident';
import type { ObjectKind, Provider, Relation } from '../types';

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

/** DROP INDEX, dans la syntaxe de la base (SQL Server, MySQL et MariaDB : `ON table`). */
export function dropIndex(provider: Provider, schema: string, table: string, name: string): string {
  if (provider === 'sql-server' || provider === 'mysql' || provider === 'mariadb')
    return `DROP INDEX ${quoteIdent(provider, name)} ON ${qualifiedName(provider, { schema, name: table })}`;
  return `DROP INDEX ${qualifiedName(provider, { schema, name })}`;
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

const DROP_WORD: Partial<Record<ObjectKind, string>> = {
  view: 'VIEW',
  'materialized-view': 'MATERIALIZED VIEW',
  function: 'FUNCTION',
  procedure: 'PROCEDURE',
  package: 'PACKAGE',
  trigger: 'TRIGGER',
  sequence: 'SEQUENCE',
  type: 'TYPE',
  synonym: 'SYNONYM',
  event: 'EVENT',
};

/**
 * DROP d'un objet hors tables, ou null pour une nature sans DROP. `parent` : table d'un
 * déclencheur ; `detail` : arguments d'une routine (PostgreSQL, surcharges).
 */
export function dropObject(
  provider: Provider,
  schema: string,
  object: { name: string; kind: ObjectKind; parent?: string; detail?: string },
): string | null {
  const word = DROP_WORD[object.kind];
  if (!word) return null;
  const name = qualifiedName(provider, { schema, name: object.name });
  if (object.kind === 'trigger') {
    if (provider === 'postgres' && object.parent)
      return `DROP TRIGGER ${quoteIdent(provider, object.name)} ON ${qualifiedName(provider, { schema, name: object.parent })}`;
    if (provider === 'oracle' || provider === 'sqlite')
      return `DROP TRIGGER ${quoteIdent(provider, object.name)}`;
  }
  if (provider === 'postgres' && (object.kind === 'function' || object.kind === 'procedure'))
    return `DROP ${word} ${name}${object.detail ?? '()'}`;
  return `DROP ${word} ${name}`;
}
