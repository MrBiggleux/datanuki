// Textes longs des résultats (CLOB, NCLOB, TEXT, XML, JSON, nvarchar(max)…) : quelles cellules
// ouvrent la visionneuse, langage reconnu pour la coloration (JSON, XML, HTML, SQL), mise en
// forme. Module sans état, testé (`longText.test.ts`).

import type { CellValue, ColumnMeta } from './types';

/** Langage d'un texte, pour la coloration et la mise en forme. */
export type TextLanguage = 'text' | 'json' | 'xml' | 'html' | 'sql' | 'markdown';

export const TEXT_LANGUAGES: TextLanguage[] = ['text', 'json', 'xml', 'html', 'sql', 'markdown'];

/** Extension proposée à l'enregistrement. */
export const TEXT_EXTENSIONS: Record<TextLanguage, string> = {
  text: 'txt',
  json: 'json',
  xml: 'xml',
  html: 'html',
  sql: 'sql',
  markdown: 'md',
};

/**
 * Types des textes longs, par base : CLOB, LONG, MEDIUMTEXT, XML, JSON, (n)varchar(max)… Le
 * `text` de PostgreSQL, souvent court (noms, codes), n'en est pas : ses valeurs longues ou
 * sur plusieurs lignes ouvrent quand même la visionneuse.
 */
const LONG_TYPES =
  /^(n?clob|long|(medium|long)text|ntext|xml|xmltype|sys\.xmltype|jsonb?|n?varchar\s*\(\s*max\s*\))$/i;

/** Le type d'une colonne est-il celui d'un texte long ? */
export const isLongTextType = (typeName: string) => LONG_TYPES.test(typeName.trim());

/** Longueur au-delà de laquelle une valeur se lit mieux dans la visionneuse. */
const LONG_VALUE = 120;

/**
 * La cellule s'ouvre-t-elle dans la visionneuse de texte ? Toute valeur d'une colonne de
 * texte long, et les autres textes longs ou sur plusieurs lignes.
 */
export function viewableText(value: CellValue, column: ColumnMeta | undefined): boolean {
  if (typeof value !== 'string' || !column || column.kind === 'binary') return false;
  if (column.kind === 'number' || column.kind === 'bool' || column.kind === 'date') return false;
  return isLongTextType(column.typeName) || value.length > LONG_VALUE || value.includes('\n');
}

const SQL_START =
  /^(select|with|insert|update|delete|merge|create|alter|drop|truncate|grant|revoke|begin|declare|call|exec(ute)?)\b/i;

/** Langage d'un texte : d'après le type de la colonne, sinon d'après son début. */
export function textLanguage(text: string, typeName = ''): TextLanguage {
  const type = typeName.trim().toLowerCase();
  if (/^jsonb?$/.test(type)) return 'json';
  if (/xml/.test(type)) return 'xml';
  // Commentaires SQL du début ignorés (« -- Vue des commandes » puis CREATE VIEW…).
  const head = text
    .trimStart()
    .replace(/^(--[^\n]*\n\s*|\/\*[\s\S]*?\*\/\s*)*/, '')
    .slice(0, 512);
  if (/^[[{]/.test(head)) {
    try {
      JSON.parse(text);
      return 'json';
    } catch {
      // Pas du JSON : la suite décide.
    }
  }
  if (/^<!doctype html|^<html[\s>]/i.test(head)) return 'html';
  if (/^<(\?xml|[a-z_][\w.:-]*[\s>/])/i.test(head)) return 'xml';
  if (SQL_START.test(head)) return 'sql';
  if (looksLikeMarkdown(text)) return 'markdown';
  return 'text';
}

/** Marques du Markdown : titres, blocs de code, listes, liens, gras, citations, tableaux. */
const MARKDOWN_SIGNS = [
  /^#{1,6}\s+\S/m,
  /^```/m,
  /^\s*(?:[-*+]|\d+\.)\s+\S/m,
  /\[[^\]\n]+\]\([^)\s]+\)/,
  /\*\*[^*\n]+\*\*/,
  /^>\s/m,
  /^\|?\s*:?-{3,}:?\s*\|/m,
];

/** Le texte a-t-il l'air d'être du Markdown ? (au moins deux sortes de marques) */
export function looksLikeMarkdown(text: string): boolean {
  const sample = text.slice(0, 20_000);
  return MARKDOWN_SIGNS.filter((sign) => sign.test(sample)).length >= 2;
}

/**
 * Morceaux d'un document XML : balises, commentaires, CDATA, texte. Un seul passage (pas
 * d'expression régulière : `<<<<…` ou un commentaire jamais fermé la rendaient quadratique,
 * plusieurs secondes de blocage sur une valeur de quelques dizaines de kilo-octets).
 */
export function xmlTokens(text: string): string[] {
  const out: string[] = [];
  let textStart = 0;
  // Prochain `>` connu (`Infinity` : il n'y en a plus), fins de commentaire et de CDATA
  // introuvables : jamais recherchés deux fois.
  let gt = -1;
  let noCommentEnd = false;
  let noCdataEnd = false;
  let lt = text.indexOf('<');
  while (lt !== -1) {
    let end = -1;
    if (!noCommentEnd && text.startsWith('<!--', lt)) {
      const close = text.indexOf('-->', lt + 4);
      if (close === -1) noCommentEnd = true;
      else end = close + 3;
    } else if (!noCdataEnd && text.startsWith('<![CDATA[', lt)) {
      const close = text.indexOf(']]>', lt + 9);
      if (close === -1) noCdataEnd = true;
      else end = close + 3;
    }
    const next = text.indexOf('<', lt + 1);
    if (end === -1) {
      // Balise : jusqu'au `>` suivant, sans autre `<` entre les deux.
      if (gt !== Infinity && gt <= lt) {
        const found = text.indexOf('>', lt + 1);
        gt = found === -1 ? Infinity : found;
      }
      if (gt !== Infinity && (next === -1 || next > gt)) end = gt + 1;
    }
    if (end === -1) {
      lt = next;
      continue;
    }
    if (lt > textStart) out.push(text.slice(textStart, lt));
    out.push(text.slice(lt, end));
    textStart = end;
    lt = text.indexOf('<', end);
  }
  if (textStart < text.length) out.push(text.slice(textStart));
  return out;
}

/**
 * XML (ou HTML bien formé) indenté de deux espaces : une balise par ligne, le texte court
 * gardé entre sa balise ouvrante et fermante (`<nom>Steven</nom>`). Texte mal formé (balise
 * fermée sans ouverture) : `null`.
 */
export function formatXml(text: string): string | null {
  const tokens = xmlTokens(text)
    .map((token) => token.trim())
    .filter(Boolean);
  const lines: string[] = [];
  let depth = 0;
  const pad = () => '  '.repeat(depth);
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    const name = /^<([\w.:-]+)/.exec(token)?.[1];
    if (token.startsWith('</')) {
      if (depth === 0) return null;
      depth--;
      lines.push(pad() + token);
    } else if (
      name &&
      !token.endsWith('/>') &&
      !VOID_ELEMENTS.has(name.toLowerCase()) &&
      tokens[i + 2] === `</${name}>` &&
      !tokens[i + 1].startsWith('<')
    ) {
      // Élément qui ne contient que du texte : sur une ligne.
      lines.push(pad() + token + tokens[i + 1] + tokens[i + 2]);
      i += 2;
    } else if (name && !token.endsWith('/>') && !VOID_ELEMENTS.has(name.toLowerCase())) {
      lines.push(pad() + token);
      depth++;
    } else {
      // Déclaration, commentaire, CDATA, élément vide ou texte.
      lines.push(pad() + token);
    }
  }
  return depth === 0 ? lines.join('\n') : null;
}

/** Éléments HTML sans balise fermante. */
const VOID_ELEMENTS = new Set(['br', 'hr', 'img', 'input', 'meta', 'link', 'col', 'area', 'base']);

/** JSON indenté de deux espaces ; `null` s'il ne se lit pas. */
export function formatJson(text: string): string | null {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return null;
  }
}

/** Nombre de caractères et de lignes d'un texte. */
export function textStats(text: string) {
  let lines = 1;
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) lines++;
  return { chars: text.length, lines };
}
