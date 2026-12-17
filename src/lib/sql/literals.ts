// Littéraux d'une instruction remplacés par `?` : ce qui part vers un modèle d'IA ne porte
// ainsi aucune donnée (texte des requêtes coûteuses du bilan de santé, lu dans le cache du
// serveur avec les valeurs de l'application). Module sans état, testé (literals.test.ts).
//
// Remplacés : chaînes ('…', N'…', E'…', X'…', q'[…]' d'Oracle, $tag$…$tag$ de PostgreSQL, "…"
// de MySQL), nombres (décimaux, exposants, hexadécimaux 0x…). Gardés : identifiants (entre
// délimiteurs ou non, chiffres compris : `t1`, `col_2`), marques de paramètres (`$1`, `:1`,
// `:nom`, `@p0`, `?`), mots-clés. Commentaires retirés : ils peuvent porter des valeurs.

import type { Dialect } from './dialect';

const WORD = /[\p{L}\p{N}_$#@]/u;
/** Ouvrants du q-quote d'Oracle et leurs fermants. */
const Q_CLOSE: Record<string, string> = { '[': ']', '{': '}', '(': ')', '<': '>' };

/** Fin (exclue) d'une chaîne entre `quote` ouverte en `from` ; `backslash` : `\'` échappe. */
function closeQuote(sql: string, from: number, quote: string, backslash: boolean): number {
  let j = from + 1;
  while (j < sql.length) {
    const c = sql[j];
    if (backslash && c === '\\') j += 2;
    else if (c === quote) {
      if (sql[j + 1] === quote) j += 2;
      else return j + 1;
    } else j++;
  }
  return sql.length;
}

/** Instruction sans ses littéraux (`?` à leur place) ni ses commentaires. */
export function stripLiterals(sql: string, dialect: Dialect): string {
  let out = '';
  let i = 0;
  const prevChar = () => out[out.length - 1] ?? '';
  while (i < sql.length) {
    const c = sql[i];
    const next = sql[i + 1] ?? '';
    // Commentaires : remplacés par une espace (deux mots ne se collent pas).
    if (c === '-' && next === '-') {
      const end = sql.indexOf('\n', i);
      i = end < 0 ? sql.length : end;
      out += ' ';
      continue;
    }
    if (c === '/' && next === '*') {
      const end = sql.indexOf('*/', i + 2);
      i = end < 0 ? sql.length : end + 2;
      out += ' ';
      continue;
    }
    // Identifiants entre délimiteurs : gardés tels quels.
    const identQuote =
      (c === '"' && dialect !== 'mysql') ||
      (c === '`' && dialect === 'mysql') ||
      (c === '[' && dialect === 'tsql');
    if (identQuote) {
      const end = closeQuote(sql, i, c === '[' ? ']' : c, false);
      out += sql.slice(i, end);
      i = end;
      continue;
    }
    // Préfixe d'une chaîne (N'…', E'…', X'…', B'…', U&'…', q'[…]') : un mot d'une lettre.
    const prefix = /^(?:[nNeExXbB]|[uU]&|[nN]?[qQ])'/.exec(sql.slice(i));
    if (prefix && !WORD.test(sql[i - 1] ?? '')) {
      const quoteAt = i + prefix[0].length - 1;
      if (/[qQ]'$/.test(prefix[0]) && dialect === 'plsql') {
        const open = sql[quoteAt + 1] ?? '';
        const close = Q_CLOSE[open] ?? open;
        const end = sql.indexOf(`${close}'`, quoteAt + 2);
        i = end < 0 ? sql.length : end + 2;
        out += '?';
        continue;
      }
      if (!/[qQ]'$/.test(prefix[0])) {
        const backslash = /^[eE]'/.test(prefix[0]) || dialect === 'mysql';
        i = closeQuote(sql, quoteAt, "'", backslash);
        out += '?';
        continue;
      }
    }
    if (c === "'" || (c === '"' && dialect === 'mysql')) {
      i = closeQuote(sql, i, c, dialect === 'mysql');
      out += '?';
      continue;
    }
    // PostgreSQL : chaîne $tag$…$tag$ (pas un paramètre $1).
    if (c === '$' && dialect === 'postgres') {
      const tag = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i))?.[0];
      if (tag) {
        const end = sql.indexOf(tag, i + tag.length);
        i = end < 0 ? sql.length : end + tag.length;
        out += '?';
        continue;
      }
    }
    // Nombres hors identifiants et marques de paramètres ($1, :1, @p0, t1, col_2).
    if (/[\d.]/.test(c) && !WORD.test(prevChar()) && !/[:$]/.test(prevChar())) {
      const number = /^(?:0[xX][0-9a-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/.exec(
        sql.slice(i),
      );
      if (number && !WORD.test(sql[i + number[0].length] ?? '')) {
        out += '?';
        i += number[0].length;
        continue;
      }
    }
    // Mot (identifiant, mot-clé, marque de paramètre) : recopié d'un bloc.
    if (WORD.test(c) || c === ':') {
      const word = /^:?[\p{L}\p{N}_$#@]+/u.exec(sql.slice(i))?.[0] ?? c;
      out += word;
      i += word.length;
      continue;
    }
    out += c;
    i++;
  }
  return out.replace(/[ \t]+\n/g, '\n').trim();
}
