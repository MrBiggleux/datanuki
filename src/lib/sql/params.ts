// Requêtes paramétrées : marques de paramètres d'une instruction (`:nom`, `:1`, `@nom`, `?`,
// `$1`), souvent celles d'une requête reprise d'un journal, remplacées par des valeurs avant
// l'exécution ; valeurs relevées dans le journal lui-même (EF Core, EF6, Hibernate, Spring,
// PostgreSQL). Module sans état, testé (params.test.ts).

import type { Provider } from '../types';
import type { Dialect } from './dialect';

/** Nature d'une valeur : écrite entre apostrophes, telle quelle, en date, NULL ou SQL brut. */
export type ParamType = 'text' | 'number' | 'date' | 'null' | 'raw';

export interface ParamValue {
  type: ParamType;
  value: string;
}

/** Marque d'un paramètre dans le texte : `name` tel qu'écrit (`:id`, `@p0`, `$1`), `?n`. */
export interface Placeholder {
  name: string;
  from: number;
  to: number;
}

const WORD = /[\p{L}\p{N}_$#]/u;

/**
 * Marques de paramètres hors chaînes, identifiants entre délimiteurs et commentaires.
 * `exclude` : noms (en majuscules, sans `:`) des variables de liaison déjà déclarées
 * (VARIABLE de SQL*Plus). Rien dans un CREATE (corps de procédure, déclencheur).
 */
export function findParams(
  sql: string,
  dialect: Dialect,
  exclude: ReadonlySet<string> = new Set(),
): Placeholder[] {
  if (/^\s*(create|alter)\b/i.test(stripComments(sql))) return [];
  const out: Placeholder[] = [];
  // Variables déclarées dans le lot (SQL Server) : pas des paramètres.
  const declared = new Set(
    dialect === 'tsql'
      ? [...sql.matchAll(/\bdeclare\s+(@[\p{L}\p{N}_$#@]+)/giu)].map((m) => m[1].toLowerCase())
      : [],
  );
  let positional = 0;
  let i = 0;
  while (i < sql.length) {
    const c = sql[i];
    const next = sql[i + 1] ?? '';
    // Chaînes, identifiants, commentaires : sautés en entier.
    const skip = skipQuoted(sql, i, dialect);
    if (skip > i) {
      i = skip;
      continue;
    }
    const prev = sql[i - 1] ?? '';
    // Pas après une chaîne ni un crochet : clé d'un struct DuckDB (`{'a':1}`), tranche d'un
    // tableau PostgreSQL (`arr[:3]`).
    if (c === ':' && next !== ':' && prev !== ':' && !WORD.test(prev) && !/['"[]/.test(prev)) {
      const m = /^:([\p{L}_][\p{L}\p{N}_$#]*|\d+)/u.exec(sql.slice(i));
      if (m) {
        const name = m[1];
        const end = i + m[0].length;
        // :NEW.colonne, :OLD.colonne (déclencheurs Oracle), variables VARIABLE déclarées.
        const pseudo = /^(new|old)$/i.test(name) && sql[end] === '.';
        if (!pseudo && !exclude.has(name.toUpperCase()))
          out.push({ name: `:${name}`, from: i, to: end });
        i = end;
        continue;
      }
    }
    if (c === '@' && dialect !== 'mysql' && next !== '@' && prev !== '@') {
      const m = /^@[\p{L}_][\p{L}\p{N}_$#@]*/u.exec(sql.slice(i));
      if (m && !WORD.test(prev)) {
        const end = i + m[0].length;
        if (!declared.has(m[0].toLowerCase()) && !namedArgument(sql, i, end, dialect))
          out.push({ name: m[0], from: i, to: end });
        i = end;
        continue;
      }
    }
    if (c === '$' && /\d/.test(next) && !WORD.test(prev)) {
      const m = /^\$\d+/.exec(sql.slice(i))!;
      out.push({ name: m[0], from: i, to: i + m[0].length });
      i += m[0].length;
      continue;
    }
    if (c === '?') {
      // PostgreSQL : ?, ?| et ?& sont aussi des opérateurs JSON (suivis d'une chaîne).
      const operator = dialect === 'postgres' && /^\?[|&]?\s*'/.test(sql.slice(i));
      if (!operator && !/[|&]/.test(next)) {
        positional++;
        out.push({ name: `?${positional}`, from: i, to: i + 1 });
      }
    }
    i++;
  }
  return out;
}

/**
 * Argument nommé d'un appel de procédure SQL Server (`EXEC proc @GUID = '…'`, ou les journaux
 * d'Entity Framework : `exec sp_executesql N'…', N'@p0 int', @p0=5`) : le nom d'un paramètre de
 * la procédure, jamais une marque à remplacer (la remplacer donnerait `EXEC proc 'x' = 'x'`).
 * Reconnu au `=` qui le suit, dans une instruction commencée par EXEC ou EXECUTE.
 */
function namedArgument(sql: string, from: number, to: number, dialect: Dialect): boolean {
  if (dialect !== 'tsql' || !/^\s*=(?!=)/.test(sql.slice(to))) return false;
  // Début de l'instruction : après le dernier `;` (ou le début du texte).
  const start = sql.lastIndexOf(';', from) + 1;
  const before = sql.slice(start, from).replace(/'(?:[^']|'')*'/g, "''");
  return /^exec(?:ute)?\b/i.test(withoutLeadingComments(before));
}

/**
 * Texte sans ses commentaires de tête (`-- …` jusqu'à la fin de ligne, `/* … *\/`), lus pas à
 * pas : une expression régulière avec `(…)*` pouvait boucler longuement (ReDoS). Commentaire
 * non terminé : rien ne suit.
 */
function withoutLeadingComments(text: string): string {
  let rest = text.trimStart();
  for (;;) {
    if (rest.startsWith('--')) {
      const end = rest.indexOf('\n');
      if (end < 0) return '';
      rest = rest.slice(end + 1).trimStart();
    } else if (rest.startsWith('/*')) {
      const end = rest.indexOf('*/', 2);
      if (end < 0) return '';
      rest = rest.slice(end + 2).trimStart();
    } else return rest;
  }
}

/** Fin d'une chaîne, d'un identifiant entre délimiteurs ou d'un commentaire qui commence en `i`. */
function skipQuoted(sql: string, i: number, dialect: Dialect): number {
  const c = sql[i];
  const rest = sql.slice(i);
  if (c === '-' && sql[i + 1] === '-') {
    const end = sql.indexOf('\n', i);
    return end < 0 ? sql.length : end;
  }
  if (c === '/' && sql[i + 1] === '*') {
    const end = sql.indexOf('*/', i + 2);
    return end < 0 ? sql.length : end + 2;
  }
  const close = (quote: string) => {
    let j = i + 1;
    while (j < sql.length) {
      if (sql[j] === quote) {
        if (sql[j + 1] === quote) j += 2;
        else return j + 1;
      } else j++;
    }
    return sql.length;
  };
  if (c === "'") return close("'");
  if (c === '"') return close('"');
  if (c === '`' && dialect === 'mysql') return close('`');
  if (c === '[' && dialect === 'tsql') return close(']');
  // PostgreSQL : chaîne $tag$…$tag$ (pas un paramètre $1).
  if (c === '$' && dialect === 'postgres') {
    const tag = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(rest)?.[0];
    if (tag) {
      const end = sql.indexOf(tag, i + tag.length);
      return end < 0 ? sql.length : end + tag.length;
    }
  }
  return i;
}

const stripComments = (sql: string) => sql.replace(/^(\s*(--[^\n]*\n|\/\*[\s\S]*?\*\/))*/, '');

/** Noms des paramètres, sans doublon, dans l'ordre. */
export const paramNames = (placeholders: Placeholder[]) => [
  ...new Set(placeholders.map((p) => p.name)),
];

/** Nom sans sa marque (`:id`, `@id` → `id`), pour rapprocher les valeurs d'un journal. */
const bare = (name: string) => name.replace(/^[:@$?]/, '').toLowerCase();

const NUMBER = /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i;

/** Valeur écrite dans l'instruction, selon sa nature et la base. */
export function paramLiteral(provider: Provider, param: ParamValue): string {
  const quoted = () => {
    // SOQL : apostrophe et barre oblique inverse échappées par une barre oblique inverse.
    if (provider === 'salesforce') return `'${param.value.replace(/[\\']/g, '\\$&')}'`;
    let text = param.value.replace(/'/g, "''");
    if (provider === 'mysql' || provider === 'mariadb') text = text.replace(/\\/g, '\\\\');
    return provider === 'sql-server' ? `N'${text}'` : `'${text}'`;
  };
  switch (param.type) {
    case 'null':
      return 'NULL';
    case 'raw':
      return param.value;
    case 'number':
      return NUMBER.test(param.value.trim()) ? param.value.trim() : quoted();
    case 'date': {
      // SOQL : dates sans apostrophes, `2024-03-01` ou `2024-03-01T08:00:00Z` (UTC à défaut).
      if (provider === 'salesforce') {
        const date = param.value.trim().replace(' ', 'T');
        return /T/.test(date) && !/(Z|[+-]\d{2}:?\d{2})$/.test(date) ? `${date}Z` : date;
      }
      const value = param.value.trim().replace('T', ' ');
      if (provider === 'oracle')
        return /^\d{4}-\d{2}-\d{2}$/.test(value)
          ? `DATE '${value}'`
          : `TIMESTAMP '${value.replace(/'/g, "''")}'`;
      return `'${value.replace(/'/g, "''")}'`;
    }
    default:
      return quoted();
  }
}

/** Instruction avec ses paramètres remplacés par leurs valeurs. */
export function applyParams(
  sql: string,
  placeholders: Placeholder[],
  values: Record<string, ParamValue>,
  provider: Provider,
): string {
  let out = '';
  let at = 0;
  for (const p of placeholders) {
    const value = values[p.name];
    if (!value) continue;
    out += sql.slice(at, p.from) + paramLiteral(provider, value);
    at = p.to;
  }
  return out + sql.slice(at);
}

/** Nature devinée d'une valeur relevée : nombre, NULL, date, sinon texte. */
export function guessType(value: string, hint = ''): ParamType {
  if (/^null$/i.test(value)) return 'null';
  if (/int|decimal|numeric|number|double|float|long|short|byte|money/i.test(hint)) return 'number';
  if (
    /date|time/i.test(hint) ||
    /^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?)?$/.test(value)
  )
    return 'date';
  if (!hint && NUMBER.test(value) && !/^0\d/.test(value)) return 'number';
  return 'text';
}

const unquote = (value: string) =>
  /^'.*'$/s.test(value) ? value.slice(1, -1).replace(/''/g, "'") : value;

/**
 * Valeurs de paramètres relevées dans un extrait de journal, par nom (`@p0`, `$1`, `?1`,
 * `:id`) :
 * - EF Core : `[Parameters=[@p0='5', @p1='abc' (Size = 4000)]`, `@p2=NULL` ;
 * - EF6 : `-- @p0: '5' (Type = Int32)` ;
 * - Hibernate : `binding parameter [1] as [VARCHAR] - [abc]`, `(1:VARCHAR) <- [abc]` ;
 * - Spring : `column index 1, parameter value [5], value class [java.lang.Integer]` ;
 * - PostgreSQL : `parameters: $1 = '5', $2 = 'abc'` ;
 * - lignes `nom = valeur`.
 */
export function parseLogValues(text: string): Record<string, ParamValue> {
  const out: Record<string, ParamValue> = {};
  const put = (name: string, raw: string, hint = '') => {
    const value = unquote(raw.trim());
    out[name] = { type: guessType(raw.trim() === 'NULL' ? 'NULL' : value, hint), value };
  };
  for (const m of text.matchAll(
    /(@[\p{L}\p{N}_]+)='((?:[^']|'')*)'(?:\s*\(([^)]*)\))?|(@[\p{L}\p{N}_]+)=NULL/gu,
  )) {
    if (m[4]) put(m[4], 'NULL');
    else put(m[1], `'${m[2]}'`, /DbType = (\w+)/.exec(m[3] ?? '')?.[1] ?? '');
  }
  for (const m of text.matchAll(
    /--\s*(@[\p{L}\p{N}_]+):\s*('(?:[^']|'')*'|NULL)(?:\s*\(Type = (\w+))?/gu,
  ))
    put(m[1], m[2], m[3]);
  for (const m of text.matchAll(/binding parameter \[(\d+)\] as \[(\w+)\] - \[(.*?)\]\s*$/gm))
    put(`?${m[1]}`, m[3] === '<null>' || m[3] === 'null' ? 'NULL' : m[3], m[2]);
  for (const m of text.matchAll(/binding parameter \((\d+):(\w+)\) <- \[(.*?)\]\s*$/gm))
    put(`?${m[1]}`, m[3] === 'null' ? 'NULL' : m[3], m[2]);
  for (const m of text.matchAll(
    /column index (\d+), parameter value \[(.*?)\], value class \[([\w.]+)\]/g,
  ))
    put(`?${m[1]}`, m[2] === 'null' ? 'NULL' : m[2], m[3]);
  for (const m of text.matchAll(/(\$\d+) = (NULL|'(?:[^']|'')*')/g)) put(m[1], m[2]);
  if (Object.keys(out).length === 0)
    for (const m of text.matchAll(/^\s*([:@$?]?[\p{L}\p{N}_]+)\s*[=:]\s*(.+?)\s*$/gmu))
      put(m[1], m[2]);
  return out;
}

/**
 * Valeurs relevées rapprochées des paramètres de l'instruction : même nom, sinon même nom
 * sans sa marque (`p0` du journal pour `:p0`), sinon même rang (`?2` pour le 2ᵉ paramètre).
 */
export function matchLogValues(
  names: string[],
  parsed: Record<string, ParamValue>,
): Record<string, ParamValue> {
  const out: Record<string, ParamValue> = {};
  const byBare = new Map(Object.entries(parsed).map(([k, v]) => [bare(k), v]));
  names.forEach((name, i) => {
    const value = parsed[name] ?? byBare.get(bare(name)) ?? parsed[`?${i + 1}`];
    if (value) out[name] = value;
  });
  return out;
}
