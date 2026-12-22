import type { Provider } from '../types';

import { qualifiedName as kitQualifiedName, quoteIdent } from '@bestiaire/ef';

// Noms délimités seulement si nécessaire (mots réservés, casse, caractères spéciaux) : écrits
// une fois dans le kit du Bestiaire, avec le code EF Core qui les utilise.
export { isReserved, quoteIdent } from '@bestiaire/ef';

/**
 * Schéma écrit dans une requête. DuckDB : le moteur nomme `base.schéma` un schéma d'une base
 * attachée (issue #15) ; il s'écrit en deux noms, chacun délimité au besoin.
 */
export function schemaIdent(provider: Provider, schema: string): string {
  const dot = provider === 'duckdb' ? schema.indexOf('.') : -1;
  if (dot > 0)
    return `${quoteIdent(provider, schema.slice(0, dot))}.${quoteIdent(provider, schema.slice(dot + 1))}`;
  return quoteIdent(provider, schema);
}

/** Nom complet d'un objet (`schéma.nom`, schéma omis quand il va de soi). */
export function qualifiedName(provider: Provider, object: { schema: string; name: string }) {
  if (provider === 'duckdb' && object.schema.indexOf('.') > 0)
    return `${schemaIdent(provider, object.schema)}.${quoteIdent(provider, object.name)}`;
  // Sans schéma : le nom seul, celui du schéma courant (script d'une extraction).
  if (!object.schema) return quoteIdent(provider, object.name);
  return kitQualifiedName(provider, object);
}

/** SELECT des premières lignes d'une table, dans la syntaxe de la base. */
export function selectTop(provider: Provider, table: string, rows: number, columns = '*') {
  switch (provider) {
    case 'sql-server':
      return `SELECT TOP ${rows} ${columns}\nFROM ${table}`;
    case 'oracle':
      return `SELECT ${columns}\nFROM ${table}\nFETCH FIRST ${rows} ROWS ONLY`;
    case 'salesforce':
      // SOQL : pas de `*` ; FIELDS(ALL) limité à 200 enregistrements.
      return columns === '*'
        ? `SELECT FIELDS(ALL)\nFROM ${table}\nLIMIT ${Math.min(rows, 200)}`
        : `SELECT ${columns}\nFROM ${table}\nLIMIT ${rows}`;
    default:
      return `SELECT ${columns}\nFROM ${table}\nLIMIT ${rows}`;
  }
}

/**
 * Nom d'un objet tel que le catalogue le range, à partir de son écriture dans une requête :
 * délimité (`"Clients"`, `[Clients]`, `` `Clients` ``), tel quel ; sinon le nom connu de la même
 * casse ignorée (`known` : tables lues pour l'auto-complétion), à défaut la casse de la base
 * (Oracle : majuscules, PostgreSQL : minuscules ; les autres ignorent la casse).
 */
export function catalogName(
  written: string,
  provider: Provider | undefined,
  known: readonly string[] = [],
): string {
  const text = written.trim();
  const quoted = /^(".*"|\[.*\]|`.*`)$/s.exec(text);
  if (quoted) return text.slice(1, -1).replace(/""/g, '"').replace(/\]\]/g, ']');
  const same = known.find((name) => name.toLowerCase() === text.toLowerCase());
  if (same !== undefined) return same;
  if (provider === 'oracle') return text.toUpperCase();
  if (provider === 'postgres') return text.toLowerCase();
  return text;
}
