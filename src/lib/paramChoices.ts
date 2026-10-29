// Liste de choix d'un paramètre : `WHERE SqlScriptKey = :key` compare le paramètre à une
// colonne ; si c'est une clé étrangère, ses valeurs possibles sont les lignes de la table
// référencée (clé et colonne lisible, `SqlScript.ScriptName`) ; si c'est la clé primaire de
// la table elle-même, ses propres lignes. Lues seulement à l'ouverture de la liste, limitées,
// cherchées dans la base. Module sans état, testé (`paramChoices.test.ts`).

import { statementTables } from './sql/complete';
import { qualifiedName, quoteIdent } from './sql/ident';
import type { Placeholder, ParamType } from './sql/params';
import type { ColumnInfo, Provider, Relation } from './types';

/** Identifiant : entre guillemets, crochets ou accents graves, ou nom simple. */
const IDENT =
  String.raw`(?:"(?:[^"]|"")+"|\[[^\]]+\]|` + '`[^`]+`' + String.raw`|[\p{L}_$#][\p{L}\p{N}_$#]*)`;
const PATH = String.raw`${IDENT}(?:\s*\.\s*${IDENT})*`;
/** Colonne juste avant le paramètre : `col = `, `t.col <> `, `col IN (1, `. */
const BEFORE = new RegExp(String.raw`(${PATH})\s*(?:=|<>|!=|\bin\s*\((?:[^()]*,)?)\s*$`, 'iu');
/** Colonne juste après : `:key = col`. */
const AFTER = new RegExp(String.raw`^\s*(?:=|<>|!=)\s*(${PATH})`, 'iu');
const PART = new RegExp(IDENT, 'gu');
/** Mots qui ne sont pas des colonnes (`… AND :p = x` ne vise pas la colonne AND). */
const KEYWORDS = new Set(['and', 'or', 'not', 'where', 'on', 'when', 'then', 'else', 'null']);

const unquote = (ident: string) =>
  /^["[`]/.test(ident) ? ident.slice(1, -1).replace(/""/g, '"') : ident;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Colonne comparée à un paramètre : `path` (alias, table ou schéma.table) puis `column`. */
export interface ParamColumn {
  path: string[];
  column: string;
}

function splitPath(text: string): ParamColumn | null {
  const parts = Array.from(text.matchAll(PART), (m) => unquote(m[0]));
  const column = parts.pop();
  if (!column || KEYWORDS.has(column.toLowerCase()) || /^\d/.test(column)) return null;
  return { path: parts, column };
}

/** Colonne à laquelle le paramètre est comparé dans l'instruction, sinon `null`. */
export function paramColumn(statement: string, placeholder: Placeholder): ParamColumn | null {
  const before = BEFORE.exec(statement.slice(0, placeholder.from));
  if (before) return splitPath(before[1]);
  const after = AFTER.exec(statement.slice(placeholder.to));
  return after ? splitPath(after[1]) : null;
}

/** Table d'une instruction ; `schema` vide : celui de la session. */
export interface StatementTableRef {
  schema: string;
  table: string;
}

/**
 * Tables où chercher la colonne : celle de l'alias ou du nom qui la qualifie, sinon toutes
 * celles de l'instruction (une seule le plus souvent).
 */
export function columnTables(
  statement: string,
  ref: ParamColumn,
  defaultSchema: string,
): StatementTableRef[] {
  const tables = statementTables(statement).map(({ path, alias }) => {
    const parts = path.map(unquote);
    return {
      schema: parts.length >= 2 ? parts[parts.length - 2] : defaultSchema,
      table: parts[parts.length - 1],
      alias: alias === undefined ? undefined : unquote(alias),
    };
  });
  const strip = ({ schema, table }: StatementTableRef) => ({ schema, table });
  if (ref.path.length === 0) return tables.map(strip);
  const qualifier = ref.path[ref.path.length - 1];
  const byAlias = tables.filter((t) => t.alias !== undefined && same(t.alias, qualifier));
  if (byAlias.length) return byAlias.map(strip);
  if (ref.path.length >= 2) return [{ schema: ref.path[ref.path.length - 2], table: qualifier }];
  return tables.filter((t) => same(t.table, qualifier)).map(strip);
}

/** Origine des choix : lignes de `table`, valeur prise dans `key`. */
export interface ChoiceSource {
  schema: string;
  table: string;
  key: string;
  /** Clé étrangère (table référencée) ou clé primaire (la table de la colonne). */
  via: 'fk' | 'pk';
}

/** Clé étrangère d'une seule colonne portée par `column` dans l'une des `tables`. */
export function foreignKeySource(
  tables: StatementTableRef[],
  column: string,
  relations: Relation[],
): ChoiceSource | null {
  for (const t of tables)
    for (const r of relations)
      if (
        r.columns.length === 1 &&
        same(r.columns[0], column) &&
        same(r.table, t.table) &&
        same(r.schema, t.schema)
      )
        return { schema: r.refSchema, table: r.refTable, key: r.refColumns[0], via: 'fk' };
  return null;
}

/** Clé primaire d'une seule colonne, `column`, de la table : ses propres lignes au choix. */
export function primaryKeySource(
  table: StatementTableRef,
  column: string,
  columns: ColumnInfo[],
): ChoiceSource | null {
  const keys = columns.filter((c) => c.primaryKey);
  if (keys.length !== 1 || !same(keys[0].name, column)) return null;
  return { schema: table.schema, table: table.table, key: keys[0].name, via: 'pk' };
}

const TEXT = /char|text|string|clob|varchar|nvarchar|citext|name|uuid|enum/i;
// Textes longs, jamais lisibles dans une liste (`text` de PostgreSQL ou SQLite est un texte
// ordinaire ; `ntext` de SQL Server, un texte long).
const LARGE = /^(n?clob|ntext|long|xml|json)/i;
const NUMBER = /int|number|numeric|decimal|float|double|real|serial|money/i;
/** Noms de colonnes lisibles, du plus parlant au moins parlant. */
const LABELS = [
  'name',
  'nom',
  'label',
  'libelle',
  'title',
  'titre',
  'caption',
  'code',
  'description',
  'desc',
];

/** Colonnes de texte proposées comme colonne lisible (hors la clé, hors textes longs). */
export const textColumns = (columns: ColumnInfo[], key: string) =>
  columns.filter((c) => !same(c.name, key) && TEXT.test(c.dataType) && !LARGE.test(c.dataType));

/**
 * Colonne lisible d'une table pour la liste de choix : la première dont le nom parle
 * (`ScriptName`, `LABEL`, `title`, `Code`…), sinon la première colonne de texte, sinon aucune.
 */
export function labelColumn(columns: ColumnInfo[], key: string): string | null {
  const texts = textColumns(columns, key);
  const words = (name: string) =>
    name
      .replace(/([a-z])([A-Z])/g, '$1_$2')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean);
  for (const label of LABELS) {
    const found = texts.find((c) => words(c.name).at(-1) === label);
    if (found) return found.name;
  }
  return texts[0]?.name ?? null;
}

/** Nature de la valeur d'une clé : nombre ou texte (comme l'écrira le paramètre). */
export const keyType = (columns: ColumnInfo[], key: string): ParamType =>
  NUMBER.test(columns.find((c) => same(c.name, key))?.dataType ?? '') ? 'number' : 'text';

/** Clé écrite en texte, pour la chercher comme la colonne lisible. */
function keyText(provider: Provider, key: string): string {
  switch (provider) {
    case 'oracle':
      return `TO_CHAR(${key})`;
    case 'sql-server':
      return `CAST(${key} AS NVARCHAR(100))`;
    case 'mysql':
    case 'mariadb':
      return `CAST(${key} AS CHAR)`;
    default:
      return `CAST(${key} AS TEXT)`;
  }
}

/**
 * Requête de la liste : clé et colonne lisible (si elle existe) des premières `limit` lignes,
 * triées par la colonne lisible ; `search` cherché dans la colonne lisible et dans la clé
 * (casse ignorée).
 */
export function choicesStatement(
  provider: Provider,
  source: ChoiceSource,
  label: string | null,
  search: string,
  limit: number,
): string {
  const key = quoteIdent(provider, source.key);
  const shown = label ? quoteIdent(provider, label) : null;
  const table = qualifiedName(provider, { schema: source.schema, name: source.table });
  const columns = shown ? `${key}, ${shown}` : key;
  const text = search.trim().replace(/'/g, "''");
  let where = '';
  if (text) {
    if (provider === 'salesforce') where = `WHERE ${shown ?? key} LIKE '%${text}%'`;
    else {
      const pattern = `'%${text.toUpperCase()}%'`;
      const tests = [
        ...(shown ? [`UPPER(${shown}) LIKE ${pattern}`] : []),
        `UPPER(${keyText(provider, key)}) LIKE ${pattern}`,
      ];
      where = `WHERE ${tests.join(' OR ')}`;
    }
  }
  const order = `ORDER BY ${shown ?? key}`;
  const body = [where, order].filter(Boolean).join('\n');
  switch (provider) {
    case 'sql-server':
      return `SELECT TOP ${limit} ${columns}\nFROM ${table}\n${body}`;
    case 'oracle':
      return `SELECT ${columns}\nFROM ${table}\n${body}\nFETCH FIRST ${limit} ROWS ONLY`;
    default:
      return `SELECT ${columns}\nFROM ${table}\n${body}\nLIMIT ${limit}`;
  }
}
