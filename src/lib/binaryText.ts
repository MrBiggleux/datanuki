// Valeurs binaires courtes en texte : affichées et copiées en hexadécimal comme le font les
// outils de chaque base, et écrites en littéral binaire dans les instructions copiées
// (« Copier en INSERT », liste IN). Module sans dépendance, testé (`binaryText.test.ts`).

import type { Provider } from './types';

/**
 * Valeur binaire courte affichée telle quelle dans la grille : son hexadécimal entier (le moteur
 * l'envoie complet jusqu'à 64 octets, « 0x5F4D… »), comme SQL Developer ou SSMS le font pour un
 * RAW, un varbinary ou un bytea (empreinte, GUID en RAW(16), jeton…) ; `null` pour une valeur
 * plus longue (aperçu tronqué : sa nature et sa taille s'affichent alors) ou qui n'est pas un
 * aperçu. `bare` : sans le préfixe `0x` (Oracle, dont les outils n'en mettent pas).
 */
export function shortBinaryText(preview: string, bare: boolean): string | null {
  if (!/^0x(?:[0-9A-F]{2})*$/i.test(preview)) return null;
  return bare ? preview.slice(2) : preview;
}

/** Hexadécimal affiché sans `0x` sous Oracle (SQL Developer, SQL*Plus), avec ailleurs. */
export const bareHexFor = (provider: Provider | undefined) => provider === 'oracle';

/**
 * Littéral binaire d'une valeur courte (aperçu complet « 0x5F4D… »), selon la base ; `null` si
 * la valeur est tronquée (plus de 64 octets) : son contenu n'est pas dans la grille.
 */
export function binaryLiteral(provider: Provider, preview: string): string | null {
  const hex = shortBinaryText(preview, true)?.toUpperCase();
  if (hex === undefined) return null;
  switch (provider) {
    case 'oracle':
      return `HEXTORAW('${hex}')`;
    case 'sql-server':
      return `0x${hex}`;
    case 'postgres':
      return `decode('${hex}', 'hex')`;
    case 'duckdb':
      return `from_hex('${hex}')`;
    case 'mysql':
    case 'mariadb':
    case 'sqlite':
      return `X'${hex}'`;
    default:
      return null;
  }
}
