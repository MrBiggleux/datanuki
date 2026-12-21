// Auto-complétion des valeurs d'une colonne : dans `WHERE Brand = '|`, les valeurs de Brand
// lues dans la table (distinctes, triées, limitées, filtrées par le début déjà tapé, casse et
// accents ignorés : `elo` trouve « Élodie », `cac` « Čačak »). Ici :
// le contexte sous le curseur (chaîne ouverte après `col =`, `<>`, `LIKE`, `IN (…`), la table
// de la colonne et la requête selon la base. Module sans état, testé (`values.test.ts`) ;
// lecture dans la session de l'onglet : `lib/valueCompletionActions.ts`.

import type { Provider, TableColumns } from '../types';
import type { OtherSchema } from './complete';
import { columnTables } from '../paramChoices';
import { quoteIdent, schemaIdent } from './ident';

/** Identifiant : entre guillemets, crochets ou accents graves, ou nom simple. */
const IDENT =
  String.raw`(?:"(?:[^"]|"")+"|\[[^\]]+\]|` + '`[^`]+`' + String.raw`|[\p{L}_$#][\p{L}\p{N}_$#]*)`;
const PATH = String.raw`${IDENT}(?:\s*\.\s*${IDENT})*`;
/** Littéral texte déjà écrit dans une liste `IN ('a', 'b', …`. */
const LITERAL = String.raw`[NnEe]?'(?:[^']|'')*'`;
/** Comparaison qui attend une valeur : `=`, `<>`, `!=`, `LIKE`, `IN (` (liste commencée). */
const OPERATOR =
  String.raw`(?:=|<>|!=|\b(?:not\s+)?i?like\b|\b(?:not\s+)?in\s*\(\s*(?:` +
  String.raw`${LITERAL}\s*,\s*)*)`;
const COMPARED = new RegExp(String.raw`(${PATH})\s*${OPERATOR}\s*$`, 'iu');
const PART = new RegExp(IDENT, 'gu');
/** Mots qui ne sont pas des colonnes (`… AND 'x' = …`). */
const KEYWORDS = new Set([
  'and',
  'or',
  'not',
  'where',
  'on',
  'when',
  'then',
  'else',
  'null',
  'set',
]);

const unquote = (ident: string) =>
  /^["[`]/.test(ident) ? ident.slice(1, -1).replace(/""/g, '"') : ident;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * Où en est `before` : dans une chaîne ouverte (position de son guillemet), hors chaîne
 * (`-1`), ou dans un commentaire ou un identifiant entre guillemets (`null`).
 */
export function openString(before: string): number | null {
  let state: 'code' | 'string' | 'line' | 'block' | 'ident' = 'code';
  let opened = -1;
  let closer = '';
  for (let i = 0; i < before.length; i++) {
    const ch = before[i];
    const next = before[i + 1];
    if (state === 'code') {
      if (ch === "'") [state, opened] = ['string', i];
      else if (ch === '-' && next === '-') state = 'line';
      else if (ch === '/' && next === '*') [state, i] = ['block', i + 1];
      else if (ch === '"' || ch === '`' || ch === '[') {
        state = 'ident';
        closer = ch === '[' ? ']' : ch;
      }
    } else if (state === 'string') {
      if (ch === "'" && next === "'") i++;
      else if (ch === "'") state = 'code';
    } else if (state === 'line') {
      if (ch === '\n') state = 'code';
    } else if (state === 'block') {
      if (ch === '*' && next === '/') [state, i] = ['code', i + 1];
    } else if (ch === closer) {
      state = 'code';
    }
  }
  if (state === 'string') return opened;
  return state === 'code' ? -1 : null;
}

/** Le curseur est-il dans une chaîne (les autres complétions s'y taisent) ? */
export const insideString = (before: string) => (openString(before) ?? 0) >= 0;

/** Colonne dont on propose les valeurs, et où insérer la valeur choisie. */
export interface ValueTarget {
  /** Schéma de la table (`''` : celui de la session). */
  schema: string;
  table: string;
  /** Nom de la colonne tel que le catalogue l'écrit (sinon tel qu'écrit dans la requête). */
  column: string;
  /** Début de la valeur déjà tapé (guillemets doublés défaits). */
  prefix: string;
  /** Dans une chaîne ouverte : la valeur s'y écrit sans ses guillemets. */
  inString: boolean;
  /** Début du remplacement, dans `before`. */
  from: number;
}

/**
 * Colonne comparée sous le curseur : `col = '…`, `t.col <> '…`, `col LIKE '…`,
 * `col IN ('a', '…` (chaîne ouverte), ou `col = ` sans rien après (valeur à écrire entière).
 * La table vient de l'alias ou du nom qui qualifie la colonne, sinon de la table de
 * l'instruction qui la contient. `null` ailleurs, ou si la colonne n'est pas trouvée.
 */
export function valueTarget(
  before: string,
  statement: string,
  tables: TableColumns[],
  defaultSchema = '',
  other?: OtherSchema,
): ValueTarget | null {
  const quote = openString(before);
  if (quote === null) return null;
  const inString = quote >= 0;
  // Préfixe de chaîne SQL Server (N'…) ou PostgreSQL (E'…) : il fait partie du littéral.
  const head = inString
    ? before.slice(0, quote).replace(/(?<![\p{L}\p{N}_$#])[NnEe]$/u, '')
    : before;
  // Hors chaîne, seulement juste après l'opérateur (rien de tapé).
  if (!inString && !/\s$|[=>(,]$/.test(head)) return null;
  const match = COMPARED.exec(head);
  if (!match) return null;
  const parts = Array.from(match[1].matchAll(PART), (m) => unquote(m[0]));
  const column = parts.pop();
  if (!column || KEYWORDS.has(column.toLowerCase())) return null;
  const candidates = columnTables(statement, { path: parts, column }, defaultSchema);
  const known = (schema: string, table: string) => {
    const inSchema =
      !schema || same(schema, defaultSchema) ? tables : (other?.(schema) ?? undefined);
    return inSchema?.find((t) => same(t.table, table));
  };
  // Table qui contient la colonne ; à défaut, la seule table possible.
  let found: { schema: string; table: string; column: string } | null = null;
  for (const c of candidates) {
    const columnName = known(c.schema, c.table)?.columns.find((name) => same(name, column));
    if (columnName) {
      found = { schema: c.schema, table: known(c.schema, c.table)!.table, column: columnName };
      break;
    }
  }
  if (!found && candidates.length === 1 && !known(candidates[0].schema, candidates[0].table))
    found = { ...candidates[0], column };
  if (!found) return null;
  const typed = inString ? before.slice(quote + 1) : '';
  return {
    schema: found.schema === defaultSchema ? '' : found.schema,
    table: found.table,
    column: found.column,
    prefix: typed.replace(/''/g, "'"),
    inString,
    from: inString ? quote + 1 : before.length,
  };
}

/**
 * Texte sans accents ni casse : « Élodie » → `ELODIE`, « Čačak » → `CACAK` (lettres
 * décomposées sans leurs signes, Đ et Ø ramenés à D et O). Sert à comparer le début tapé.
 */
export const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[Đđ]/g, 'D')
    .replace(/[Øø]/g, 'O')
    .toUpperCase();

/** Lettres accentuées (français, langues d'Europe de l'Ouest, serbe latin) et leur lettre de base. */
const ACCENTED = 'ÀÁÂÃÄÅàáâãäåÇçÈÉÊËèéêëÌÍÎÏìíîïÑñÒÓÔÕÖØòóôõöøÙÚÛÜùúûüÝŸýÿČčĆćŠšŽžĐđ';
const PLAIN = Array.from(ACCENTED, fold).join('');

/** Texte cherché par LIKE, sans accents ni casse : `!` échappe `%`, `_` (et `[` sous SQL Server). */
function likePattern(provider: Provider, prefix: string): string {
  const special = provider === 'sql-server' ? /[!%_[]/g : /[!%_]/g;
  return fold(prefix).replace(special, '!$&').replace(/'/g, "''");
}

/**
 * Colonne écrite en texte, sans accents ni casse, pour la comparer au début tapé : collation
 * insensible aux accents (SQL Server, MySQL / MariaDB), `strip_accents` (DuckDB), sinon
 * TRANSLATE (PostgreSQL, Oracle) ou REPLACE (SQLite, sans TRANSLATE) des lettres accentuées.
 */
function folded(provider: Provider, column: string): string {
  switch (provider) {
    case 'sql-server':
      return `CAST(${column} AS NVARCHAR(4000)) COLLATE Latin1_General_CI_AI`;
    case 'mysql':
    case 'mariadb':
      return `CONVERT(${column} USING utf8mb4) COLLATE utf8mb4_general_ci`;
    case 'duckdb':
      return `UPPER(strip_accents(CAST(${column} AS TEXT)))`;
    case 'oracle':
      return `UPPER(TRANSLATE(TO_CHAR(${column}), '${ACCENTED}', '${PLAIN}'))`;
    case 'sqlite':
      // SQLite : ni TRANSLATE ni UPPER au-delà de l'ASCII ; une lettre à la fois.
      return `UPPER(${Array.from(ACCENTED).reduce(
        (text, ch, i) => `REPLACE(${text}, '${ch}', '${PLAIN[i]}')`,
        `CAST(${column} AS TEXT)`,
      )})`;
    default:
      return `UPPER(TRANSLATE(CAST(${column} AS TEXT), '${ACCENTED}', '${PLAIN}'))`;
  }
}

/**
 * Requête des valeurs : distinctes, non nulles, commençant par `prefix` (casse et accents
 * ignorés),
 * triées, au plus `limit`. `null` pour Salesforce (SOQL sans DISTINCT).
 */
export function valuesStatement(
  provider: Provider,
  target: Pick<ValueTarget, 'schema' | 'table' | 'column' | 'prefix'>,
  limit: number,
): string | null {
  if (provider === 'salesforce') return null;
  const column = quoteIdent(provider, target.column);
  const table = target.schema
    ? `${schemaIdent(provider, target.schema)}.${quoteIdent(provider, target.table)}`
    : quoteIdent(provider, target.table);
  const tests = [`${column} IS NOT NULL`];
  if (target.prefix)
    tests.push(
      `${folded(provider, column)} LIKE ${provider === 'sql-server' ? 'N' : ''}'${likePattern(provider, target.prefix)}%' ESCAPE '!'`,
    );
  const body = `FROM ${table}\nWHERE ${tests.join(' AND ')}\nORDER BY ${column}`;
  switch (provider) {
    case 'sql-server':
      return `SELECT DISTINCT TOP ${limit} ${column}\n${body}`;
    case 'oracle':
      return `SELECT DISTINCT ${column}\n${body}\nFETCH FIRST ${limit} ROWS ONLY`;
    default:
      return `SELECT DISTINCT ${column}\n${body}\nLIMIT ${limit}`;
  }
}

/**
 * Texte inséré pour une valeur : dans une chaîne ouverte, la valeur (guillemets doublés),
 * plus le guillemet fermant s'il manque ; sinon le littéral entier (`'Apple'`, `42`).
 */
export function valueText(
  value: string | number | boolean,
  inString: boolean,
  closed: boolean,
): string {
  const text = String(value).replace(/'/g, "''");
  if (inString) return closed ? text : `${text}'`;
  return typeof value === 'string' ? `'${text}'` : String(value);
}
