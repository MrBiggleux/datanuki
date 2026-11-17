import type { Provider } from '../types';

// Noms délimités seulement si nécessaire (mots réservés, casse, caractères spéciaux) : écrits
// une fois dans le kit du Bestiaire, avec le code EF Core qui les utilise.
export { isReserved, qualifiedName, quoteIdent } from '@bestiaire/ef';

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
