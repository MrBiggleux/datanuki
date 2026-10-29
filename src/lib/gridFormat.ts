// Mise en forme conditionnelle des résultats, comme Excel : règles par nom de colonne (une
// connexion ou toutes) qui colorent la cellule ou la ligne selon sa valeur, barres de
// données et échelles de couleurs pour les nombres. Couleurs du thème (`--error`, `--ok`…).
// Module sans état, testé (gridFormat.test.ts).

import { toNumber, toTime } from './chart';
import type { CellValue, ColumnMeta, Row } from './types';

export const TONES = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'gray'] as const;
export type Tone = (typeof TONES)[number];

export const OPERATORS = [
  'eq',
  'ne',
  'gt',
  'ge',
  'lt',
  'le',
  'between',
  'contains',
  'starts',
  'ends',
  'null',
  'notNull',
] as const;
export type FormatOperator = (typeof OPERATORS)[number];

/** Opérateurs sans valeur à saisir. */
export const WITHOUT_VALUE: readonly FormatOperator[] = ['null', 'notNull'];

export type FormatKind = 'condition' | 'bars' | 'scale';

export interface FormatRule {
  id: string;
  /** Nom de la colonne (casse indifférente) : la règle suit la colonne d'un résultat à l'autre. */
  column: string;
  kind: FormatKind;
  operator?: FormatOperator;
  value?: string;
  /** Borne haute de « entre ». */
  value2?: string;
  tone: Tone;
  /** Condition : la cellule seule, ou toute la ligne. */
  target: 'cell' | 'row';
  bold?: boolean;
  /** Connexion de la règle ; `null` : toutes les connexions. */
  connectionId: string | null;
}

/** Ordre de deux valeurs : nombres, dates, sinon texte (casse indifférente). */
function compare(a: CellValue, b: string): number {
  const na = toNumber(a);
  const nb = toNumber(b);
  if (na !== null && nb !== null) return na - nb;
  const ta = toTime(a);
  const tb = toTime(b);
  if (ta !== null && tb !== null) return ta - tb;
  return String(a).localeCompare(b, undefined, { sensitivity: 'accent' });
}

/** La valeur remplit-elle la condition de la règle ? */
export function ruleMatches(rule: FormatRule, value: CellValue): boolean {
  const operator = rule.operator ?? 'eq';
  if (operator === 'null') return value === null;
  if (operator === 'notNull') return value !== null;
  if (value === null) return false;
  const expected = rule.value ?? '';
  const text = String(value).toLowerCase();
  switch (operator) {
    case 'eq':
      return compare(value, expected) === 0;
    case 'ne':
      return compare(value, expected) !== 0;
    case 'gt':
      return compare(value, expected) > 0;
    case 'ge':
      return compare(value, expected) >= 0;
    case 'lt':
      return compare(value, expected) < 0;
    case 'le':
      return compare(value, expected) <= 0;
    case 'between':
      return compare(value, expected) >= 0 && compare(value, rule.value2 ?? '') <= 0;
    case 'contains':
      return text.includes(expected.toLowerCase());
    case 'starts':
      return text.startsWith(expected.toLowerCase());
    case 'ends':
      return text.endsWith(expected.toLowerCase());
  }
}

/**
 * Mise en forme d'une cellule : couleur et gras d'une condition, barre de données ou échelle
 * de couleurs (part de 0 à 1, avec sa propre couleur).
 */
export interface CellFormat {
  tone?: Tone;
  bold?: boolean;
  bar?: { part: number; tone: Tone };
  scale?: { part: number; tone: Tone };
}

export interface GridFormats {
  /** Mise en forme de la cellule (ligne réelle, colonne), `null` sans règle. */
  cell: (row: number, col: number) => CellFormat | null;
  /** Couleur de la ligne entière, `null` sans règle. */
  row: (row: number) => { tone: Tone; bold?: boolean } | null;
  /** Colonnes qui ont au moins une règle. */
  columns: Set<number>;
}

const NONE: GridFormats = { cell: () => null, row: () => null, columns: new Set() };

/**
 * Règles appliquées à un résultat : rapprochées des colonnes par leur nom ; étendue des
 * nombres de chaque colonne calculée une fois pour les barres et les échelles.
 */
export function compileFormats(
  rules: FormatRule[],
  columns: ColumnMeta[],
  rows: Row[],
): GridFormats {
  if (!rules.length) return NONE;
  const byColumn = columns.map((c) =>
    rules.filter((r) => r.column.toLowerCase() === c.name.toLowerCase()),
  );
  if (byColumn.every((list) => !list.length)) return NONE;
  const ranges = byColumn.map((list, col) => {
    if (!list.some((r) => r.kind !== 'condition')) return null;
    let min = Infinity;
    let max = -Infinity;
    for (const row of rows) {
      const n = toNumber(row[col] ?? null);
      if (n === null) continue;
      if (n < min) min = n;
      if (n > max) max = n;
    }
    return min <= max ? { min, max } : null;
  });
  const rowRules = byColumn.flatMap((list, col) =>
    list.filter((r) => r.kind === 'condition' && r.target === 'row').map((r) => ({ r, col })),
  );
  return {
    columns: new Set(byColumn.flatMap((list, col) => (list.length ? [col] : []))),
    cell(row, col) {
      const list = byColumn[col];
      if (!list?.length) return null;
      const value = rows[row]?.[col] ?? null;
      const out: CellFormat = {};
      for (const rule of list) {
        if (rule.kind === 'condition') {
          if (rule.target === 'cell' && !out.tone && ruleMatches(rule, value)) {
            out.tone = rule.tone;
            out.bold = rule.bold;
          }
          continue;
        }
        const range = ranges[col];
        const n = toNumber(value);
        if (!range || n === null) continue;
        const part = range.max === range.min ? 1 : (n - range.min) / (range.max - range.min);
        if (rule.kind === 'bars') out.bar ??= { part, tone: rule.tone };
        else out.scale ??= { part, tone: rule.tone };
      }
      return Object.keys(out).length ? out : null;
    },
    row(row) {
      for (const { r, col } of rowRules)
        if (ruleMatches(r, rows[row]?.[col] ?? null)) return { tone: r.tone, bold: r.bold };
      return null;
    },
  };
}

/** Règles qui valent pour une connexion : les siennes et celles de toutes les connexions. */
export const rulesFor = (rules: FormatRule[], connectionId: string | null | undefined) =>
  rules.filter((r) => !r.connectionId || r.connectionId === connectionId);
