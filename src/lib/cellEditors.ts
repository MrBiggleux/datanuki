// Éditeur d'une cellule de la grille selon le type de sa colonne : case à cocher pour un
// booléen, calendrier pour une date (avec ou sans heure), heure, nombre vérifié, texte
// sinon. Conversions entre la valeur de la grille (« 2024-03-05 10:20:30 ») et celle des
// champs du navigateur (« 2024-03-05T10:20:30 »). Module sans état, testé.

import type { CellValue, ColumnMeta } from './types';

export type CellEditor = 'checkbox' | 'date' | 'datetime' | 'time' | 'number' | 'text';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)$/;
const TIME = /^\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/;
/** Décalage horaire ou fuseau : pas d'équivalent dans les champs du navigateur. */
const ZONED = /(?:[+-]\d{2}:?\d{2}|Z|\b[A-Z][a-z]+\/[A-Za-z_]+)$/;
export const NUMBER_INPUT = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;

/** Éditeur d'une valeur de la colonne (la valeur actuelle précise une date avec heure). */
export function editorFor(column: Pick<ColumnMeta, 'kind' | 'typeName'>, value: CellValue) {
  const type = column.typeName.toLowerCase();
  if (column.kind === 'bool') return 'checkbox';
  if (column.kind === 'number') return 'number';
  if (column.kind !== 'date') return 'text';
  if (typeof value === 'string') {
    const text = value.trim();
    if (ZONED.test(text) || /time zone|tz|offset/.test(type)) return 'text';
    if (DATE.test(text)) return 'date';
    if (DATETIME.test(text)) return 'datetime';
    if (TIME.test(text)) return 'time';
    return 'text';
  }
  // Valeur vide : d'après le type (DATE d'Oracle porte l'heure, `date` de PostgreSQL non).
  if (/time zone|tz|offset/.test(type)) return 'text';
  if (/timestamp|datetime|smalldatetime/.test(type) || column.typeName === 'DATE')
    return 'datetime';
  if (/^time/.test(type)) return 'time';
  if (/^date$/.test(type)) return 'date';
  return 'text';
}

/** Valeur montrée dans le champ (`datetime-local` veut un « T » et pas de fraction). */
export function toInput(editor: CellEditor, text: string): string {
  const value = text.trim();
  if (editor === 'datetime') {
    const m = DATETIME.exec(value);
    return m ? `${m[1]}T${m[2].replace(/\.\d+$/, '')}` : '';
  }
  if (editor === 'date') return DATE.test(value) ? value : (DATETIME.exec(value)?.[1] ?? '');
  if (editor === 'time') return TIME.test(value) ? value.replace(/\.\d+$/, '') : '';
  return text;
}

/**
 * Valeur écrite dans la grille à partir du champ : date et heure séparées par un espace,
 * secondes toujours écrites ; nombre exact en texte au-delà de la précision de JavaScript.
 */
export function fromInput(editor: CellEditor, input: string): CellValue {
  const value = input.trim();
  if (editor === 'datetime') {
    const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(:\d{2})?/.exec(value);
    return m ? `${m[1]} ${m[2]}${m[3] ?? ':00'}` : value || null;
  }
  if (editor === 'time') return /^\d{2}:\d{2}$/.test(value) ? `${value}:00` : value || null;
  if (editor === 'date') return value || null;
  if (editor === 'number') {
    if (!NUMBER_INPUT.test(value)) return input;
    const n = Number(value);
    return String(n) === value ? n : value;
  }
  return input;
}

/** Saisie acceptable pour l'éditeur (nombre lisible, date complète). */
export function validInput(editor: CellEditor, input: string): boolean {
  const value = input.trim();
  if (editor === 'number') return value === '' || NUMBER_INPUT.test(value);
  if (editor === 'date') return value === '' || DATE.test(value);
  if (editor === 'datetime') return value === '' || /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value);
  if (editor === 'time') return value === '' || TIME.test(value);
  return true;
}

/** Booléen suivant d'une case à cocher (vide → vrai). */
export const toggled = (value: CellValue): boolean => value !== true;
