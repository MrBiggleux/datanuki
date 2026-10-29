// Import de données dans une table (fenêtre `ImportDataDialog`) : nature de chaque colonne de
// la table d'après son type, et colonnes du fichier rapprochées de celles de la table.
// Module sans état, testé (dataImport.test.ts). La lecture et l'insertion sont dans le
// moteur (`import.rs`).

import type { ColumnInfo, ImportKind } from './types';

/** Nature d'une colonne d'après son type (décide de l'écriture des valeurs). */
export function importKind(dataType: string): ImportKind {
  const type = dataType.toLowerCase();
  if (/\b(bool|boolean|bit)\b/.test(type)) return 'bool';
  if (/date|time/.test(type) && !/interval/.test(type)) return 'date';
  if (
    /\b(int|integer|smallint|bigint|tinyint|mediumint|serial|bigserial|numeric|decimal|number|float|double|real|money|smallmoney|binary_float|binary_double)\b/.test(
      type,
    ) ||
    /^(int|float)\d+$/.test(type)
  )
    return 'number';
  return 'text';
}

/** Mots de liaison ignorés pour rapprocher deux noms. */
const LINKS = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'of', 'the', 'od']);

/** Nom rapproché : sans casse, accents, espaces ni ponctuation (« Date de création » = DATE_CREATION). */
const normalize = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/**
 * Colonne du fichier pour chaque colonne de la table (-1 : aucune) : même nom (rapproché),
 * sinon, sans en-têtes, le même rang.
 */
export function autoMapping(table: ColumnInfo[], file: string[], header: boolean): number[] {
  const used = new Set<number>();
  const names = file.map(normalize);
  return table.map((column, i) => {
    if (!header) return i < file.length ? i : -1;
    const wanted = normalize(column.name);
    let at = names.findIndex((n, j) => !used.has(j) && n === wanted);
    // « Date de création » pour DATE_CREATION : mots de liaison ignorés.
    if (at < 0) {
      const short = (name: string) =>
        name
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .split(/[^a-z0-9]+/)
          .filter((w) => w && !LINKS.has(w))
          .join('');
      const target = short(column.name);
      at = file.findIndex((n, j) => !used.has(j) && short(n) === target);
    }
    if (at >= 0) used.add(at);
    return at;
  });
}
