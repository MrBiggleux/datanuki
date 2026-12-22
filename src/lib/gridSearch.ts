// Recherche dans une grille de résultats : cellules qui contiennent le texte cherché (casse et
// accents ignorés, sauf demande), dans l'ordre affiché, pour les parcourir et les surligner.
// Fonctions pures, testées (gridSearch.test.ts).

import type { CellValue, Row } from './types';

export interface GridSearchOptions {
  /** Respecter la casse et les accents. */
  exact: boolean;
  /** Colonne où chercher (`null` : toutes). */
  column: number | null;
}

/** Texte d'une cellule tel qu'on le cherche (NULL ne correspond à rien). */
export const searchText = (value: CellValue) =>
  value === null ? '' : typeof value === 'boolean' ? String(value) : String(value);

/**
 * Lettre sans casse ni accent, en gardant une lettre pour une lettre : les positions des
 * correspondances restent celles du texte affiché (surlignage).
 */
function foldChar(ch: string) {
  const folded = ch.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  return folded.length === 1 ? folded : ch.toLowerCase().length === 1 ? ch.toLowerCase() : ch;
}

export const fold = (text: string) => Array.from(text, foldChar).join('');

/** Prépare le texte cherché ; `null` s'il est vide. */
export function needleOf(query: string, exact: boolean): string | null {
  if (!query) return null;
  return exact ? query : fold(query);
}

/** Positions [début, fin[ des occurrences de `needle` (préparé par `needleOf`) dans `text`. */
export function findRanges(text: string, needle: string, exact: boolean): [number, number][] {
  if (!needle || !text) return [];
  // Hors de la plage de base, une lettre peut compter pour deux unités : texte plié par
  // lettre, positions comptées en unités de la chaîne d'origine.
  const haystack = exact ? text : fold(text);
  if (haystack.length !== text.length) {
    const plain = exact ? text : text.toLowerCase();
    const n = exact ? needle : needle.toLowerCase();
    return collect(plain, n);
  }
  return collect(haystack, needle);
}

function collect(haystack: string, needle: string): [number, number][] {
  const out: [number, number][] = [];
  let from = 0;
  for (;;) {
    const at = haystack.indexOf(needle, from);
    if (at < 0) return out;
    out.push([at, at + needle.length]);
    from = at + needle.length;
  }
}

/** Correspondance : ligne affichée (index dans `order`) et colonne. */
export interface GridMatch {
  visual: number;
  col: number;
}

/**
 * Cellules qui contiennent le texte cherché, ligne par ligne dans l'ordre affiché
 * (`order` : index des lignes de données, tri compris), colonne par colonne.
 */
export function gridMatches(
  rows: Row[],
  order: number[],
  query: string,
  options: GridSearchOptions,
): GridMatch[] {
  const needle = needleOf(query, options.exact);
  if (!needle) return [];
  const out: GridMatch[] = [];
  order.forEach((index, visual) => {
    const row = rows[index];
    for (let col = 0; col < row.length; col++) {
      if (options.column !== null && col !== options.column) continue;
      const text = searchText(row[col]);
      if (text && (options.exact ? text : fold(text)).includes(needle)) out.push({ visual, col });
    }
  });
  return out;
}

/** Lignes (index de données) qui ont au moins une cellule trouvée, dans l'ordre affiché. */
export function matchingRows(
  rows: Row[],
  order: number[],
  query: string,
  options: GridSearchOptions,
): number[] {
  const needle = needleOf(query, options.exact);
  if (!needle) return order;
  return order.filter((index) =>
    rows[index].some(
      (value, col) =>
        (options.column === null || col === options.column) &&
        (options.exact ? searchText(value) : fold(searchText(value))).includes(needle),
    ),
  );
}

/** Correspondance à rejoindre après la cellule sélectionnée (`step` : 1 suivante, -1 précédente). */
export function nearestMatch(matches: GridMatch[], from: GridMatch | null, step: 1 | -1): number {
  if (matches.length === 0) return -1;
  if (!from) return step === 1 ? 0 : matches.length - 1;
  const after = (m: GridMatch) =>
    m.visual > from.visual || (m.visual === from.visual && m.col > from.col);
  const before = (m: GridMatch) =>
    m.visual < from.visual || (m.visual === from.visual && m.col < from.col);
  if (step === 1) {
    const i = matches.findIndex(after);
    return i < 0 ? 0 : i;
  }
  for (let i = matches.length - 1; i >= 0; i--) if (before(matches[i])) return i;
  return matches.length - 1;
}
