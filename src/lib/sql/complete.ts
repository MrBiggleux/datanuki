// Auto-complétion après un point : colonnes de « table. » ou « alias. » (alias déclarés dans
// l'instruction, casse indifférente pour les noms sans guillemets), tables de « schéma. » ;
// les autres schémas que celui par défaut, lus à la demande (`OtherSchema`, `neededSchemas`).

import type { Relation, TableColumns } from '../types';
import type { Dialect } from './dialect';

/** Identifiant : entre guillemets, crochets ou accents graves, ou nom simple. */
const IDENT =
  String.raw`(?:"(?:[^"]|"")+"|\[[^\]]+\]|` + '`[^`]+`' + String.raw`|[\p{L}_$#][\p{L}\p{N}_$#]*)`;
const IDENT_RE = new RegExp(IDENT, 'gu');
/** Chemin d'identifiants terminé par un point, puis le début du mot en cours. */
const DOTTED = new RegExp(
  String.raw`(?<![\p{L}\p{N}_$#"\]` + '`' + String.raw`])((?:${IDENT}\.)+)([\p{L}\p{N}_$#]*)$`,
  'u',
);

/** Mots qui suivent une table sans être son alias (« FROM t WHERE … »). */
const NOT_ALIAS = new Set(
  (
    'where on join inner left right full outer cross natural group order having limit union ' +
    'except intersect minus set values select using connect start fetch offset window ' +
    'qualify pivot unpivot for into as with lateral apply partition sample tablesample when'
  ).split(' '),
);

/** Mots-clés jamais pris pour un alias après un nom (NOT_ALIAS, plus ceux d'une expression). */
const KEYWORD = `(?:${[
  ...NOT_ALIAS,
  ...'from and or not is in by asc desc then else end case between like exists null top distinct all returning output option order group'.split(
    ' ',
  ),
].join('|')})`;

const quoted = (ident: string) => /^["[`]/.test(ident);
const unquote = (ident: string) => (quoted(ident) ? ident.slice(1, -1).replace(/""/g, '"') : ident);
/** Même nom : exact entre guillemets, sans casse sinon (comme la base le résout). */
const sameName = (ident: string, name: string) =>
  quoted(ident) ? unquote(ident) === name : ident.toLowerCase() === name.toLowerCase();

const pathOf = (text: string) => Array.from(text.matchAll(IDENT_RE), (m) => m[0]);

/**
 * Tables d'un autre schéma que celui par défaut (nom tel qu'écrit), `undefined` tant qu'il
 * n'est pas lu : `HR.` propose les tables de HR, `FROM hr.employees e WHERE e.` leurs colonnes.
 */
export type OtherSchema = (schema: string) => TableColumns[] | undefined;

/**
 * Tables de l'instruction et leurs alias : `FROM clients c`, `JOIN hr.employes AS e`,
 * `FROM a x, b y`, `UPDATE t u`… Clé : alias en minuscules (ou entre guillemets, tel quel).
 */
export function tableAliases(statement: string): Map<string, string[]> {
  const aliases = new Map<string, string[]>();
  const key = (alias: string) => (quoted(alias) ? unquote(alias) : alias.toLowerCase());
  // Lecture par jetons d'abord (clauses, sous-requêtes, chaînes et commentaires compris).
  for (const t of analyze(statement).tables) if (t.alias) aliases.set(key(t.alias), t.path);
  // Puis les formes qu'elle ne voit pas encore (texte en cours de frappe…) : un mot-clé qui
  // suit le nom n'est jamais pris pour un alias, ni avalé (« SELECT a.x, b.y FROM t AS a »).
  const path = String.raw`(${IDENT}(?:\s*\.\s*${IDENT})*)`;
  const re = new RegExp(
    String.raw`(?:\b(?:from|join|update|into)\b|,)\s*${path}(?:\s+(?:as\s+)?(?!${KEYWORD}\b)(${IDENT}))?`,
    'giu',
  );
  for (const m of statement.matchAll(re)) {
    const alias = m[2];
    if (!alias || NOT_ALIAS.has(alias.toLowerCase()) || aliases.has(key(alias))) continue;
    aliases.set(key(alias), pathOf(m[1]));
  }
  return aliases;
}

export interface DotCompletion {
  /** Début du mot à remplacer, en position dans `before`. */
  from: number;
  kind: 'columns' | 'tables';
  names: string[];
}

/**
 * Complétion pour le texte `before` (de l'instruction jusqu'au curseur) quand il se termine
 * par « nom. » ou « nom.début » : colonnes de la table (nom, alias, schéma.table), ou tables
 * du schéma par défaut. `null` si ce n'est pas le cas ou si le nom est inconnu.
 */
export function dotCompletion(
  before: string,
  statement: string,
  tables: TableColumns[],
  defaultSchema?: string,
  other?: OtherSchema,
): DotCompletion | null {
  const m = DOTTED.exec(before);
  if (!m) return null;
  let path = pathOf(m[1]);
  const from = before.length - m[2].length;
  const findTable = (name: string) => tables.find((t) => sameName(name, t.table));
  if (path.length === 1) {
    const [only] = path;
    const alias = tableAliases(statement).get(quoted(only) ? unquote(only) : only.toLowerCase());
    if (alias) path = alias;
    else if (!findTable(only) && defaultSchema && sameName(only, defaultSchema))
      return { from, kind: 'tables', names: tables.map((t) => t.table) };
    else if (!findTable(only)) {
      // « schéma. » d'un autre schéma, déjà lu.
      const others = other?.(unquote(only));
      return others ? { from, kind: 'tables', names: others.map((t) => t.table) } : null;
    }
  }
  if (path.length > 2) return null;
  const table = resolveTable(path, tables, defaultSchema, other);
  return table ? { from, kind: 'columns', names: table.columns } : null;
}

/** Table d'un chemin `table` ou `schéma.table` (schéma par défaut, ou autre schéma lu). */
function resolveTable(
  path: string[],
  tables: TableColumns[],
  defaultSchema?: string,
  other?: OtherSchema,
): TableColumns | undefined {
  if (path.length > 2 || path.length === 0) return undefined;
  const name = path[path.length - 1];
  const inSchema =
    path.length === 1 || (defaultSchema && sameName(path[0], defaultSchema))
      ? tables
      : other?.(unquote(path[0]));
  return inSchema?.find((t) => sameName(name, t.table));
}

/**
 * Schémas que la complétion devrait lire pour répondre : celui de « schéma. » (ou de
 * « schéma.table. ») sous le curseur, et ceux des tables `schéma.table` de l'instruction,
 * hors schéma par défaut, alias et tables connues. Noms tels qu'écrits, sans guillemets.
 */
export function neededSchemas(
  before: string,
  statement: string,
  tables: TableColumns[],
  defaultSchema?: string,
): string[] {
  const out = new Set<string>();
  const other = (name: string) => {
    if (!(defaultSchema && sameName(name, defaultSchema))) out.add(unquote(name));
  };
  const m = DOTTED.exec(before);
  if (m) {
    const path = pathOf(m[1]);
    const aliases = tableAliases(statement);
    const alias =
      path.length === 1 && aliases.get(quoted(path[0]) ? unquote(path[0]) : path[0].toLowerCase());
    if (alias) {
      if (alias.length === 2) other(alias[0]);
    } else if (path.length === 1) {
      if (!tables.some((t) => sameName(path[0], t.table))) other(path[0]);
    } else if (path.length === 2) other(path[0]);
  }
  for (const { path } of statementTables(statement)) if (path.length === 2) other(path[0]);
  return [...out];
}

/**
 * Après « package. » ou « schéma.package. » (« schéma. » : `schema` seul) : nom du package
 * (ou du schéma), tel que la base le résout, et début du mot à remplacer. `packages` : noms
 * connus, en majuscules ou tels quels.
 */
export function packageAfterDot(
  before: string,
  packages: string[],
  defaultSchema?: string,
): { from: number; package?: string; schema?: boolean } | null {
  const m = DOTTED.exec(before);
  if (!m) return null;
  const path = pathOf(m[1]);
  const from = before.length - m[2].length;
  const known = (ident: string) => packages.find((name) => sameName(ident, name));
  if (path.length === 1) {
    const found = known(path[0]);
    if (found) return { from, package: found };
    return defaultSchema && sameName(path[0], defaultSchema) ? { from, schema: true } : null;
  }
  if (path.length === 2 && defaultSchema && sameName(path[0], defaultSchema)) {
    const found = known(path[1]);
    return found ? { from, package: found } : null;
  }
  return null;
}

/** Le curseur suit-il un point (« t. », « t.co ») ? Les mots-clés n'y ont pas leur place. */
export const afterDot = (before: string) => /\.[\p{L}\p{N}_$#]*$/u.test(before);

/* Complétion selon la clause : colonnes après SET, WHERE, SELECT…, tables après FROM… */

/** Lexème utile à l'analyse : mot, identifiant entre guillemets, valeur, ponctuation. */
interface Token {
  kind: 'word' | 'quoted' | 'literal' | 'punct';
  text: string;
}

/** Ce qui est sauté (blancs, commentaires) ou lu comme un lexème, dans cet ordre. */
const LEXEMES: [RegExp, Token['kind'] | null][] = [
  [/\s+/y, null],
  [/--[^\n]*/y, null],
  [/\/\*[\s\S]*?(?:\*\/|$)/y, null],
  [/'(?:[^']|'')*'?/y, 'literal'],
  [/"(?:[^"]|"")*"?|\[[^\]]*\]?|`[^`]*`?/y, 'quoted'],
  [/[\p{L}_$#@][\p{L}\p{N}_$#@]*/uy, 'word'],
  [/\d+(?:\.\d*)?/y, 'literal'],
];

function tokenize(sql: string): Token[] {
  const tokens: Token[] = [];
  let at = 0;
  while (at < sql.length) {
    let matched = false;
    for (const [re, kind] of LEXEMES) {
      re.lastIndex = at;
      const m = re.exec(sql);
      if (!m || m[0].length === 0) continue;
      if (kind) tokens.push({ kind, text: m[0] });
      at += m[0].length;
      matched = true;
      break;
    }
    if (!matched) tokens.push({ kind: 'punct', text: sql[at++] });
  }
  return tokens;
}

/**
 * Clause en cours : `tables` (FROM, JOIN, UPDATE, INTO, TABLE), `columns` (SELECT, WHERE,
 * SET, ON, HAVING, GROUP / ORDER BY, RETURNING), `insert` (liste des colonnes d'un INSERT),
 * `other` (VALUES, LIMIT…). Les autres mots (AND, CASE, AS, LEFT…) ne la changent pas.
 */
type Clause = 'tables' | 'columns' | 'insert' | 'other';

const CLAUSES = new Map<string, Clause>(
  Object.entries({
    from: 'tables',
    join: 'tables',
    update: 'tables',
    into: 'tables',
    table: 'tables',
    select: 'columns',
    where: 'columns',
    set: 'columns',
    on: 'columns',
    having: 'columns',
    by: 'columns',
    returning: 'columns',
    values: 'other',
    limit: 'other',
    offset: 'other',
    fetch: 'other',
    union: 'other',
    intersect: 'other',
    except: 'other',
    minus: 'other',
    with: 'other',
    insert: 'other',
    delete: 'other',
    merge: 'other',
    create: 'other',
    alter: 'other',
    drop: 'other',
    truncate: 'other',
    begin: 'other',
    declare: 'other',
  } satisfies Record<string, Clause>),
);

/** Mots possibles entre FROM (ou UPDATE…) et le nom de la table. */
const BEFORE_TABLE = new Set(['only', 'lateral']);

/** Table nommée dans l'instruction (chemin schéma.table) et son alias. */
export interface StatementTable {
  path: string[];
  alias?: string;
}

interface Frame {
  clause: Clause;
  /** Clause de tables : le prochain identifiant est un nom de table. */
  expectTable: boolean;
  /** Dernière table lue dans cette clause (liste des colonnes d'un INSERT). */
  last?: string[];
  /** INSERT INTO t ( … : la table dont on écrit les colonnes. */
  insertInto?: string[];
  /** La table attendue suit un JOIN. */
  join?: boolean;
}

/** Dernière table lue : introduite par JOIN ou non, et son dernier lexème (alias compris). */
interface LastTable {
  table: StatementTable;
  join: boolean;
  end: number;
}

/** Parcourt l'instruction : tables nommées et clause en cours à la fin du texte. */
function analyze(sql: string): {
  tables: StatementTable[];
  frame: Frame;
  tokens: Token[];
  last?: LastTable;
} {
  const tokens = tokenize(sql);
  const tables: StatementTable[] = [];
  let last: LastTable | undefined;
  const stack: Frame[] = [{ clause: 'other', expectTable: false }];
  const identifier = (tok?: Token) => tok?.kind === 'word' || tok?.kind === 'quoted';
  for (let i = 0; i < tokens.length; i++) {
    const frame = stack[stack.length - 1];
    const tok = tokens[i];
    if (tok.kind === 'punct') {
      if (tok.text === '(') {
        // Sous-requête, appel de fonction, liste : même clause, sauf INSERT INTO t (…).
        const insert = frame.clause === 'tables' && !frame.expectTable && frame.last;
        stack.push(
          insert
            ? { clause: 'insert', expectTable: false, insertInto: frame.last }
            : { clause: frame.clause, expectTable: false },
        );
      } else if (tok.text === ')') {
        if (stack.length > 1) stack.pop();
      } else if (tok.text === ',' && frame.clause === 'tables') {
        frame.expectTable = true;
      } else if (tok.text === ';') {
        stack.length = 1;
        Object.assign(stack[0], { clause: 'other', expectTable: false });
      }
      continue;
    }
    const lower = tok.kind === 'word' ? tok.text.toLowerCase() : '';
    if (frame.expectTable && identifier(tok) && !BEFORE_TABLE.has(lower) && !CLAUSES.has(lower)) {
      // Chemin schéma.table, puis alias éventuel (avec ou sans AS).
      const path = [tok.text];
      while (tokens[i + 1]?.text === '.' && identifier(tokens[i + 2])) {
        path.push(tokens[i + 2].text);
        i += 2;
      }
      let alias: string | undefined;
      let next = i + 1;
      if (tokens[next]?.kind === 'word' && tokens[next].text.toLowerCase() === 'as') next++;
      const candidate = tokens[next];
      if (
        identifier(candidate) &&
        !(candidate.kind === 'word' && NOT_ALIAS.has(candidate.text.toLowerCase())) &&
        !(candidate.kind === 'word' && CLAUSES.has(candidate.text.toLowerCase()))
      ) {
        alias = candidate.text;
        i = next;
      }
      const table = alias ? { path, alias } : { path };
      tables.push(table);
      last = { table, join: frame.join === true, end: i };
      frame.join = false;
      frame.expectTable = false;
      frame.last = path;
      continue;
    }
    const clause = CLAUSES.get(lower);
    if (clause) {
      frame.clause = clause;
      frame.expectTable = clause === 'tables';
      frame.last = undefined;
      frame.join = lower === 'join';
    }
  }
  return { tables, frame: stack[stack.length - 1], tokens, last };
}

/** Tables nommées dans l'instruction (FROM, JOIN, UPDATE, INTO…), avec leur alias. */
export const statementTables = (statement: string) => analyze(statement).tables;

export type ClauseCompletion =
  | { kind: 'tables'; names: string[] }
  | { kind: 'columns'; columns: { name: string; table: string }[] };

/**
 * Complétion selon la clause où se trouve le curseur (`before` : de l'instruction jusqu'au
 * curseur, mot commencé compris) : tables après FROM, JOIN, UPDATE, INTO ; colonnes des
 * tables de l'instruction après SELECT, WHERE, SET, ON, GROUP / ORDER BY ; colonnes de la
 * table visée dans INSERT INTO t ( … ). `null` ailleurs (VALUES…) ou sans table connue.
 */
export function clauseCompletion(
  before: string,
  statement: string,
  tables: TableColumns[],
  defaultSchema?: string,
  other?: OtherSchema,
): ClauseCompletion | null {
  // Le mot commencé ne compte pas (« UPDATE t SE » est encore dans la clause UPDATE).
  const { frame } = analyze(before.replace(/[\p{L}\p{N}_$#@]+$/u, ''));
  if (frame.expectTable) return { kind: 'tables', names: tables.map((t) => t.table) };
  const resolve = (path: string[]) => resolveTable(path, tables, defaultSchema, other);
  let targets: TableColumns[];
  if (frame.clause === 'insert' && frame.insertInto) {
    const table = resolve(frame.insertInto);
    targets = table ? [table] : [];
  } else if (frame.clause === 'columns') {
    targets = [];
    for (const { path } of statementTables(statement)) {
      const table = resolve(path);
      if (table && !targets.includes(table)) targets.push(table);
    }
  } else {
    return null;
  }
  if (targets.length === 0) return null;
  return {
    kind: 'columns',
    columns: targets.flatMap((t) => t.columns.map((name) => ({ name, table: t.table }))),
  };
}

/* Conditions d'un JOIN tirées des clés étrangères */

export interface JoinCondition {
  /** Texte inséré : `o.client_id = c.id` (précédé de ON juste après la table jointe). */
  text: string;
  /** Clé étrangère d'où vient la condition. */
  relation: string;
}

/**
 * Conditions proposées juste après `JOIN table [alias]` (avec ON) ou après son `ON` : égalités
 * des colonnes des clés étrangères entre la table jointe et chacune des tables déjà nommées
 * dans l'instruction, la plus proche d'abord. `before` : de l'instruction jusqu'au curseur ;
 * `quote` : nom de colonne tel qu'il doit être écrit ; `on` : le mot ON, dans la casse voulue.
 */
export function joinConditions(
  before: string,
  relations: Relation[],
  quote: (name: string) => string,
  on: string,
  defaultSchema?: string,
): JoinCondition[] {
  const { tables, tokens, last } = analyze(before.replace(/[\p{L}\p{N}_$#@]+$/u, ''));
  if (!last?.join || relations.length === 0) return [];
  const afterTable = last.end === tokens.length - 1;
  const afterOn =
    last.end === tokens.length - 2 && tokens[tokens.length - 1].text.toLowerCase() === 'on';
  if (!afterTable && !afterOn) return [];
  const joined = last.table;
  const others = tables.slice(0, tables.indexOf(joined)).reverse();
  const is = (table: StatementTable, schema: string, name: string) => {
    const { path } = table;
    if (!sameName(path[path.length - 1], name)) return false;
    if (path.length === 2) return sameName(path[0], schema);
    return path.length === 1 && (!defaultSchema || schema === defaultSchema);
  };
  const nameOf = (table: StatementTable) => table.alias ?? table.path[table.path.length - 1];
  const pairs = (a: StatementTable, aColumns: string[], b: StatementTable, bColumns: string[]) =>
    aColumns
      .map((column, i) => `${nameOf(a)}.${quote(column)} = ${nameOf(b)}.${quote(bColumns[i])}`)
      .join(' AND ');
  const out: JoinCondition[] = [];
  for (const other of others) {
    for (const r of relations) {
      let text: string | null = null;
      if (is(joined, r.schema, r.table) && is(other, r.refSchema, r.refTable))
        text = pairs(joined, r.columns, other, r.refColumns);
      else if (is(other, r.schema, r.table) && is(joined, r.refSchema, r.refTable))
        text = pairs(joined, r.refColumns, other, r.columns);
      if (text && !out.some((c) => c.text.endsWith(text!)))
        out.push({ text: afterTable ? `${on} ${text}` : text, relation: r.name });
    }
  }
  return out;
}

/**
 * Texte inséré pour un nom proposé : `undefined` (le nom tel quel) quand il s'écrit sans
 * délimiteurs, sinon entre guillemets, crochets ou accents graves. Un nom simple n'est délimité
 * que si la base distingue sa casse : Oracle range les noms non délimités en majuscules,
 * PostgreSQL en minuscules ; SQL Server, MySQL, SQLite et SOQL ignorent la casse.
 */
export function completionQuote(name: string, dialect: Dialect): string | undefined {
  if (dialect === 'soql') return undefined;
  const simple = /^[\p{L}_][\p{L}\p{N}_$#]*$/u.test(name);
  const keepsCase =
    dialect === 'plsql'
      ? name === name.toUpperCase()
      : dialect === 'postgres'
        ? name === name.toLowerCase()
        : true;
  if (simple && keepsCase) return undefined;
  if (dialect === 'tsql') return `[${name.replace(/]/g, ']]')}]`;
  if (dialect === 'mysql') return `\`${name.replace(/`/g, '``')}\``;
  return `"${name.replace(/"/g, '""')}"`;
}
