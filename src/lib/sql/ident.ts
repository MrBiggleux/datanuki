import type { DbObject, Provider } from '../types';

/**
 * Nom d'objet tel qu'on l'écrit dans une requête : entre guillemets (ou crochets pour
 * SQL Server) seulement si nécessaire — caractères spéciaux, ou casse que la base ne garderait
 * pas sans guillemets (minuscules pour PostgreSQL, majuscules pour Oracle).
 */
export function quoteIdent(provider: Provider, name: string): string {
  const simple = /^[A-Za-z_][A-Za-z0-9_$#]*$/.test(name);
  const keepsCase =
    provider === 'postgres'
      ? name === name.toLowerCase()
      : provider === 'oracle'
        ? name === name.toUpperCase()
        : true;
  if (simple && keepsCase) return name;
  if (provider === 'sql-server') return `[${name.replace(/]/g, ']]')}]`;
  if (provider === 'mysql' || provider === 'mariadb') return `\`${name.replace(/`/g, '``')}\``;
  return `"${name.replace(/"/g, '""')}"`;
}

/** Nom qualifié par le schéma (sauf schéma `main` de SQLite et DuckDB). */
export function qualifiedName(provider: Provider, object: Pick<DbObject, 'schema' | 'name'>) {
  const name = quoteIdent(provider, object.name);
  if ((provider === 'sqlite' || provider === 'duckdb') && object.schema === 'main') return name;
  return `${quoteIdent(provider, object.schema)}.${name}`;
}

/** SELECT des premières lignes d'une table, dans la syntaxe de la base. */
export function selectTop(provider: Provider, table: string, rows: number, columns = '*') {
  switch (provider) {
    case 'sql-server':
      return `SELECT TOP ${rows} ${columns}\nFROM ${table}`;
    case 'oracle':
      return `SELECT ${columns}\nFROM ${table}\nFETCH FIRST ${rows} ROWS ONLY`;
    default:
      return `SELECT ${columns}\nFROM ${table}\nLIMIT ${rows}`;
  }
}
