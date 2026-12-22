// Commentaires des tables, des vues et des colonnes : COMMENT ON (Oracle, PostgreSQL,
// DuckDB), propriété étendue MS_Description (SQL Server), COMMENT de MySQL et MariaDB.
// SQLite n'en a pas. Ils décrivent la base sans en montrer les données : l'IA s'en sert.

import { qualifiedName, quoteIdent } from '../sql/ident';
import type { Provider } from '../types';

/** Objets commentables de chaque base. MySQL : pas de commentaire sur une vue. */
export const COMMENTS: Record<Provider, { table: boolean; view: boolean; column: boolean }> = {
  oracle: { table: true, view: true, column: true },
  postgres: { table: true, view: true, column: true },
  'sql-server': { table: true, view: true, column: true },
  duckdb: { table: true, view: true, column: true },
  mysql: { table: true, view: false, column: true },
  mariadb: { table: true, view: false, column: true },
  sqlite: { table: false, view: false, column: false },
  // Salesforce : lecture seule (libellés lus par describe, jamais écrits).
  salesforce: { table: false, view: false, column: false },
};

/** Texte en littéral SQL ; MySQL lit aussi la barre oblique inverse comme échappement. */
export function sqlString(provider: Provider, text: string): string {
  let value = text.replace(/'/g, "''");
  if (provider === 'mysql' || provider === 'mariadb') value = value.replace(/\\/g, '\\\\');
  return `${provider === 'sql-server' ? 'N' : ''}'${value}'`;
}

export interface CommentTarget {
  schema: string;
  name: string;
  kind: 'table' | 'view' | 'materialized-view';
}

/**
 * Instruction qui pose, change ou retire (`comment` vide) le commentaire d'une table, d'une
 * vue ou d'une de leurs colonnes. `existed` : un commentaire existait (SQL Server l'ajoute ou
 * le modifie par deux procédures différentes). `null` si la base ne le permet pas ainsi
 * (SQLite ; colonne MySQL : redéfinie par MODIFY COLUMN, voir table.ts).
 */
export function commentStatement(
  provider: Provider,
  target: CommentTarget,
  column: string | undefined,
  comment: string,
  existed: boolean,
): string | null {
  const text = comment.trim();
  const object = qualifiedName(provider, target);
  switch (provider) {
    case 'oracle':
    case 'postgres':
    case 'duckdb': {
      // Oracle n'a qu'un COMMENT ON TABLE pour les tables et les vues ; un commentaire vide
      // retire le commentaire (NULL pour PostgreSQL et DuckDB).
      const kind =
        target.kind === 'materialized-view'
          ? 'MATERIALIZED VIEW'
          : target.kind === 'view' && provider !== 'oracle'
            ? 'VIEW'
            : 'TABLE';
      const on = column ? `COLUMN ${object}.${quoteIdent(provider, column)}` : `${kind} ${object}`;
      const value = text ? sqlString(provider, text) : provider === 'oracle' ? "''" : 'NULL';
      return `COMMENT ON ${on} IS ${value}`;
    }
    case 'sql-server': {
      if (!text && !existed) return null;
      const procedure = !text
        ? 'sp_dropextendedproperty'
        : existed
          ? 'sp_updateextendedproperty'
          : 'sp_addextendedproperty';
      const args = [
        `@name = N'MS_Description'`,
        ...(text ? [`@value = ${sqlString(provider, text)}`] : []),
        `@level0type = N'SCHEMA'`,
        `@level0name = ${sqlString(provider, target.schema || 'dbo')}`,
        `@level1type = N'${target.kind === 'table' ? 'TABLE' : 'VIEW'}'`,
        `@level1name = ${sqlString(provider, target.name)}`,
        ...(column
          ? [`@level2type = N'COLUMN'`, `@level2name = ${sqlString(provider, column)}`]
          : []),
      ];
      return `EXEC sys.${procedure} ${args.join(', ')}`;
    }
    case 'mysql':
    case 'mariadb':
      if (column || target.kind !== 'table') return null;
      return `ALTER TABLE ${object} COMMENT = ${sqlString(provider, text)}`;
    default:
      return null;
  }
}
