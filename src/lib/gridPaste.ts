// Coller dans la grille modifiable des données venues d'ailleurs (Excel, LibreOffice, Google
// Sheets, un fichier CSV ouvert dans un éditeur) : le texte est découpé en lignes et cellules
// (tabulations, sinon `;` ou `,`, guillemets à la façon d'Excel), une ligne d'en-têtes qui
// reprend les noms des colonnes les associe par nom, les valeurs sont converties selon la
// colonne (nombres « 1 234,56 », booléens « vrai / oui / 1 », dates « 31/12/2024 »). À partir
// de la cellule choisie, les lignes existantes sont modifiées et les suivantes ajoutées ; sans
// cellule choisie, tout est ajouté. Sans état, testé (`gridPaste.test.ts`).

import { editableColumn, withEdit, type EditTarget, type GridChanges } from './gridEdit';
import type { CellValue, ColumnMeta, Row } from './types';

/** Cellules d'un texte copié : tabulations d'un tableur, sinon `;` ou `,` d'un CSV. */
export function parseClipboard(text: string): string[][] {
  const clean = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  if (!clean) return [];
  const firstLine = clean.split('\n')[0];
  const sep = firstLine.includes('\t')
    ? '\t'
    : (firstLine.match(/;/g)?.length ?? 0) >= (firstLine.match(/,/g)?.length ?? 0) &&
        firstLine.includes(';')
      ? ';'
      : firstLine.includes(',')
        ? ','
        : '\t';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (quoted) {
      if (c === '"' && clean[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  row.push(cell);
  rows.push(row);
  return rows;
}

/** Ligne d'en-têtes : toutes ses cellules (non vides) sont des noms de colonnes du résultat. */
export function headerMapping(first: string[], columns: ColumnMeta[]): (number | null)[] | null {
  const names = columns.map((c) => c.name.toLowerCase());
  const mapped = first.map((cell) => {
    const i = names.indexOf(cell.trim().toLowerCase());
    return i >= 0 ? i : null;
  });
  const found = mapped.filter((i) => i !== null).length;
  return found >= 1 && found === first.filter((c) => c.trim()).length ? mapped : null;
}

const TRUE = /^(true|vrai|oui|yes|y|o|1|x)$/i;
const FALSE = /^(false|faux|non|no|n|0)$/i;

/** Valeur d'une cellule collée selon la colonne ; vide : NULL. */
export function pastedValue(raw: string, column: ColumnMeta): CellValue {
  const text = raw.trim();
  if (text === '' || /^null$/i.test(text)) return null;
  switch (column.kind) {
    case 'number': {
      // « 1 234,56 », « 1.234,56 », « 1,234.56 », « 12,5 % » non : seulement des nombres.
      let n = text.replace(/[\s\u00a0\u202f]/g, '');
      if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(n)) n = n.replace(/\./g, '').replace(',', '.');
      else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(n)) n = n.replace(/,/g, '');
      else n = n.replace(',', '.');
      return /^-?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(n) ? n : text;
    }
    case 'bool':
      return TRUE.test(text) ? true : FALSE.test(text) ? false : text;
    case 'date': {
      // Jour/mois/année (tableurs en français) → AAAA-MM-JJ, l'heure gardée.
      const m = text.match(
        /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/,
      );
      if (!m) return text;
      const pad = (v: string | undefined) => (v ?? '0').padStart(2, '0');
      const date = `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
      return m[4] ? `${date} ${pad(m[4])}:${m[5]}:${pad(m[6])}` : date;
    }
    default:
      return raw;
  }
}

/** Lignes et colonnes montrées (indices dans le résultat), tri, filtres et ordre compris. */
export interface DisplayedGrid {
  rows: readonly number[];
  cols: readonly number[];
}

export interface PasteResult {
  changes: GridChanges;
  /** Lignes modifiées et ajoutées. */
  updated: number;
  added: number;
}

/**
 * Applique un collage : à partir de `start` (ligne et colonne du résultat ; `null` : ajout à la
 * fin), les lignes existantes sont modifiées puis les suivantes ajoutées. Colonnes non
 * modifiables (calculées, binaires, masquées) laissées de côté ; une ligne ajoutée garde la
 * valeur par défaut de la base dans les colonnes non collées.
 * `view` : lignes et colonnes affichées, dans leur ordre ; `start` y compte ses positions, pour ne
 * jamais écrire dans une ligne masquée par un filtre.
 */
export function applyPaste(
  target: EditTarget,
  columns: ColumnMeta[],
  rows: Row[],
  changes: GridChanges,
  cells: string[][],
  start: { row: number; col: number } | null,
  view: DisplayedGrid = {
    rows: [...rows, ...changes.inserted].map((_, i) => i),
    cols: columns.map((_, i) => i),
  },
): PasteResult {
  let data = cells;
  let mapping: (number | null)[];
  const header = data.length > 1 ? headerMapping(data[0], columns) : null;
  if (header) {
    mapping = header;
    data = data.slice(1);
  } else {
    const first = start?.col ?? view.cols.findIndex((c) => editableColumn(target, columns[c], c));
    mapping = (data[0] ?? []).map((_, k) => view.cols[first + k] ?? null);
  }
  let next = changes;
  let updated = 0;
  let added = 0;
  const total = rows.length + changes.inserted.length;
  const { rows: order } = view;
  data.forEach((line, k) => {
    const row = (start ? order[start.row + k] : undefined) ?? total + added;
    if (row >= rows.length + next.inserted.length) {
      // Nouvelle ligne : valeurs par défaut, puis les cellules collées.
      next = { ...next, inserted: [...next.inserted, columns.map(() => undefined)] };
      added++;
    } else updated++;
    line.forEach((raw, j) => {
      const col = mapping[j];
      if (col === null || col === undefined || !editableColumn(target, columns[col], col)) return;
      next = withEdit(next, rows, row, col, pastedValue(raw, columns[col]));
    });
  });
  return { changes: next, updated, added };
}
