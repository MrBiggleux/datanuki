// Concepteur de table : script CREATE TABLE d'une nouvelle table, ou ALTER TABLE d'une table
// existante (différence entre les colonnes chargées et les colonnes modifiées), dans la
// syntaxe de chaque base. Ce qu'une base ne sait pas faire est signalé, jamais deviné.

import { qualifiedName, quoteIdent } from '../sql/ident';
import { commentStatement, sqlString } from './comment';
import type {
  CheckInfo,
  ColumnInfo,
  ForeignKeyInfo,
  IndexInfo,
  Provider,
  ReferentialAction,
} from '../types';

export interface ColumnDraft {
  /** Identifiant stable dans le formulaire (une colonne renommée reste la même). */
  key: string;
  name: string;
  type: string;
  nullable: boolean;
  /** Expression SQL de la valeur par défaut, vide s'il n'y en a pas. */
  defaultValue: string;
  /**
   * MySQL et MariaDB : valeur reprise à chaque modification de la ligne
   * (`ON UPDATE CURRENT_TIMESTAMP`), vide s'il n'y en a pas.
   */
  onUpdate?: string;
  primaryKey: boolean;
  /** Valeur attribuée par la base à l'insertion (colonne d'une table existante). */
  autoIncrement?: boolean;
  /** Commentaire de la colonne (vide : aucun). */
  comment?: string;
  /** Colonne existante : son nom en base. */
  original?: string;
}

export interface IndexDraft {
  key: string;
  name: string;
  /** Colonnes dans l'ordre (« prix DESC » pour un ordre décroissant) ou expressions. */
  columns: string[];
  unique: boolean;
  /** Index d'une contrainte UNIQUE (supprimé avec la contrainte). */
  constraint?: boolean;
  /** Nom proposé tant que l'utilisateur ne l'a pas changé (suit les colonnes). */
  auto?: boolean;
  /** Index existant : son nom en base. */
  original?: string;
}

export interface ForeignKeyDraft {
  key: string;
  name: string;
  columns: string[];
  refSchema: string;
  refTable: string;
  refColumns: string[];
  onDelete: ReferentialAction;
  onUpdate: ReferentialAction;
  auto?: boolean;
  original?: string;
}

export interface CheckDraft {
  key: string;
  name: string;
  /** Condition, sans le mot-clé CHECK ni parenthèses autour. */
  expression: string;
  auto?: boolean;
  original?: string;
}

export interface TableDraft {
  schema: string;
  name: string;
  /** Commentaire de la table (vide : aucun). */
  comment?: string;
  columns: ColumnDraft[];
  indexes?: IndexDraft[];
  foreignKeys?: ForeignKeyDraft[];
  checks?: CheckDraft[];
}

/** Modification impossible ou à faire à la main (message traduit par l'interface). */
export type DdlWarning =
  'sqlite-alter-column' | 'primary-key' | 'table-constraints' | 'identity-change';

let counter = 0;
export const newKey = () => `c${Date.now().toString(36)}${(counter++).toString(36)}`;

/** Colonnes d'une table existante, prêtes à modifier. */
export const draftColumns = (columns: ColumnInfo[]): ColumnDraft[] =>
  columns.map((c) => ({
    key: newKey(),
    name: c.name,
    type: c.dataType,
    nullable: c.nullable,
    defaultValue: c.default ?? '',
    onUpdate: c.onUpdate ?? '',
    primaryKey: c.primaryKey,
    autoIncrement: c.autoIncrement,
    comment: c.comment ?? '',
    original: c.name,
  }));

/** « (prix > 0) » → « prix > 0 » : parenthèses qui entourent toute la condition. */
export function unwrapExpression(expression: string): string {
  let text = expression.trim();
  while (text.startsWith('(') && text.endsWith(')')) {
    let depth = 0;
    let closesEarly = false;
    for (let i = 0; i < text.length - 1; i++) {
      if (text[i] === '(') depth++;
      else if (text[i] === ')') depth--;
      if (depth === 0) {
        closesEarly = true;
        break;
      }
    }
    if (closesEarly) break;
    text = text.slice(1, -1).trim();
  }
  return text;
}

/** Index, clés étrangères et contraintes CHECK d'une table existante, prêts à modifier. */
export const draftDesign = (design: {
  indexes: IndexInfo[];
  foreignKeys: ForeignKeyInfo[];
  checks: CheckInfo[];
}): Required<Pick<TableDraft, 'indexes' | 'foreignKeys' | 'checks'>> => ({
  indexes: design.indexes.map((i) => ({
    key: newKey(),
    name: i.name,
    columns: i.columns,
    unique: i.unique,
    constraint: i.constraint,
    original: i.name,
  })),
  foreignKeys: design.foreignKeys.map((k) => ({
    key: newKey(),
    name: k.name,
    columns: k.columns,
    refSchema: k.refSchema,
    refTable: k.refTable,
    refColumns: k.refColumns,
    onDelete: k.onDelete,
    onUpdate: k.onUpdate,
    original: k.name,
  })),
  checks: design.checks.map((c) => ({
    key: newKey(),
    name: c.name,
    expression: unwrapExpression(c.expression),
    original: c.name,
  })),
});

/** Actions de clé étrangère que chaque base accepte (aucune action : toujours possible). */
export const REFERENTIAL_ACTIONS: Record<
  Provider,
  { onDelete: ReferentialAction[]; onUpdate: ReferentialAction[] }
> = (() => {
  const all: ReferentialAction[] = ['no-action', 'restrict', 'cascade', 'set-null', 'set-default'];
  const sqlServer: ReferentialAction[] = ['no-action', 'cascade', 'set-null', 'set-default'];
  return {
    postgres: { onDelete: all, onUpdate: all },
    sqlite: { onDelete: all, onUpdate: all },
    'sql-server': { onDelete: sqlServer, onUpdate: sqlServer },
    // Oracle : pas d'action à la modification ; MySQL ignore SET DEFAULT (InnoDB).
    oracle: { onDelete: ['no-action', 'cascade', 'set-null'], onUpdate: ['no-action'] },
    mysql: { onDelete: all.slice(0, 4), onUpdate: all.slice(0, 4) },
    mariadb: { onDelete: all.slice(0, 4), onUpdate: all.slice(0, 4) },
    duckdb: { onDelete: ['no-action'], onUpdate: ['no-action'] },
    salesforce: { onDelete: [], onUpdate: [] },
  };
})();

const identifierPart = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\W+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();

/** Nom proposé : ix_commandes_client_id, uq_…, fk_commandes_clients, ck_commandes_1. */
export function suggestedName(
  kind: 'index' | 'unique' | 'foreign-key' | 'check',
  table: string,
  detail: string[] | string,
): string {
  const prefix = { index: 'ix', unique: 'uq', 'foreign-key': 'fk', check: 'ck' }[kind];
  const parts = (Array.isArray(detail) ? detail : [detail])
    .map((d) => identifierPart(d.replace(/\s+(ASC|DESC)$/i, '')))
    .filter(Boolean);
  return [prefix, identifierPart(table) || 'table', ...parts].join('_').slice(0, 60);
}

/** Types proposés à la saisie, par base. */
export const TYPE_SUGGESTIONS: Record<Provider, string[]> = {
  postgres: [
    'integer',
    'bigint',
    'serial',
    'bigserial',
    'numeric(12,2)',
    'text',
    'varchar(255)',
    'boolean',
    'date',
    'timestamp',
    'timestamptz',
    'uuid',
    'jsonb',
    'bytea',
  ],
  'sql-server': [
    'int',
    'bigint',
    'decimal(12,2)',
    'nvarchar(255)',
    'nvarchar(max)',
    'varchar(255)',
    'bit',
    'date',
    'datetime2',
    'datetimeoffset',
    'uniqueidentifier',
    'varbinary(max)',
  ],
  oracle: [
    'NUMBER',
    'NUMBER(10)',
    'NUMBER(12,2)',
    'VARCHAR2(255)',
    'NVARCHAR2(255)',
    'CHAR(1)',
    'DATE',
    'TIMESTAMP',
    'CLOB',
    'BLOB',
  ],
  mysql: [
    'int',
    'bigint',
    'decimal(12,2)',
    'varchar(255)',
    'text',
    'tinyint(1)',
    'date',
    'datetime',
    'timestamp',
    'json',
    'blob',
  ],
  mariadb: [
    'int',
    'bigint',
    'decimal(12,2)',
    'varchar(255)',
    'text',
    'tinyint(1)',
    'date',
    'datetime',
    'timestamp',
    'json',
    'blob',
  ],
  sqlite: ['INTEGER', 'REAL', 'NUMERIC', 'TEXT', 'BLOB', 'DATE', 'DATETIME', 'BOOLEAN'],
  duckdb: [
    'INTEGER',
    'BIGINT',
    'DECIMAL(12,2)',
    'DOUBLE',
    'VARCHAR',
    'BOOLEAN',
    'DATE',
    'TIMESTAMP',
    'UUID',
    'JSON',
    'BLOB',
    'VARCHAR[]',
  ],
  salesforce: [],
};

const table = (provider: Provider, draft: Pick<TableDraft, 'schema' | 'name'>) =>
  qualifiedName(provider, draft);

/** Définition d'une colonne : nom, type, valeur par défaut, NOT NULL. */
/**
 * Colonne auto-incrémentée dans la syntaxe de la base, et sa valeur par défaut gardée :
 * la séquence d'un serial (PostgreSQL) ou d'une identité (Oracle) n'existe pas ailleurs, la
 * colonne devient une identité. SQLite (alias du rowid : INTEGER PRIMARY KEY) et DuckDB
 * (séquence par défaut) n'ont rien à ajouter.
 */
function autoIncrement(
  provider: Provider,
  c: ColumnDraft,
): { clause?: string; keepDefault: boolean } {
  const value = c.defaultValue.trim();
  // nextval('…') de PostgreSQL ; "SCHEMA"."ISEQ$$_…".nextval d'une identité Oracle.
  const sequence = /^nextval\(|\."?nextval"?$/i.test(value);
  switch (provider) {
    case 'postgres':
    case 'oracle':
      return { clause: 'GENERATED BY DEFAULT AS IDENTITY', keepDefault: !sequence };
    case 'sql-server':
      return { clause: 'IDENTITY(1,1)', keepDefault: true };
    case 'mysql':
    case 'mariadb':
      return { clause: 'AUTO_INCREMENT', keepDefault: true };
    default:
      return { keepDefault: true };
  }
}

function definition(provider: Provider, c: ColumnDraft) {
  const parts = [quoteIdent(provider, c.name.trim()), c.type.trim()];
  const auto = c.autoIncrement ? autoIncrement(provider, c) : { keepDefault: true };
  if (c.defaultValue.trim() && auto.keepDefault) parts.push(`DEFAULT ${c.defaultValue.trim()}`);
  // MySQL : AUTO_INCREMENT après NOT NULL ; les autres : identité avant.
  const mysqlLike = provider === 'mysql' || provider === 'mariadb';
  // Gardé par MODIFY COLUMN, qui sinon le retirerait sans un mot.
  if (mysqlLike && onUpdateOf(c)) parts.push(`ON UPDATE ${onUpdateOf(c)}`);
  if (auto.clause && !mysqlLike) parts.push(auto.clause);
  if (!c.nullable) parts.push('NOT NULL');
  if (auto.clause && mysqlLike) parts.push(auto.clause);
  // MySQL : le commentaire fait partie de la définition (gardé par MODIFY COLUMN).
  if (mysqlLike && c.comment?.trim())
    parts.push(`COMMENT ${sqlString(provider, c.comment.trim())}`);
  return parts.join(' ');
}

const commentOf = (item: { comment?: string }) => item.comment?.trim() ?? '';
const onUpdateOf = (c: ColumnDraft) => c.onUpdate?.trim() ?? '';

/**
 * MySQL et MariaDB : `ON UPDATE CURRENT_TIMESTAMP` proposé pour une colonne TIMESTAMP ou
 * DATETIME, avec la précision de son type (DATETIME(3) exige CURRENT_TIMESTAMP(3)) ; vide
 * pour les autres bases et les autres types.
 */
export function onUpdateFor(provider: Provider, type: string): string {
  if (provider !== 'mysql' && provider !== 'mariadb') return '';
  const match = /^\s*(?:timestamp|datetime)\s*(?:\(\s*(\d+)\s*\))?/i.exec(type);
  if (!match) return '';
  return match[1] && match[1] !== '0' ? `CURRENT_TIMESTAMP(${match[1]})` : 'CURRENT_TIMESTAMP';
}

/**
 * Commentaires d'une table et de ses colonnes (`columns` : celles à commenter), en
 * instructions séparées ; MySQL les écrit dans la définition de la table et des colonnes.
 */
function commentStatements(
  provider: Provider,
  target: { schema: string; name: string },
  table: { comment: string; existed: boolean } | null,
  columns: { name: string; comment: string; existed: boolean }[],
): string[] {
  const on = { ...target, kind: 'table' as const };
  return [
    ...(table ? [commentStatement(provider, on, undefined, table.comment, table.existed)] : []),
    ...columns.map((c) => commentStatement(provider, on, c.name, c.comment, c.existed)),
  ].filter((x): x is string => !!x);
}

const keyColumns = (provider: Provider, columns: ColumnDraft[]) =>
  columns
    .filter((c) => c.primaryKey)
    .map((c) => quoteIdent(provider, c.name.trim()))
    .join(', ');

/** Colonnes incomplètes (sans nom ou sans type) ou noms en double. */
export function invalidColumns(draft: TableDraft): Set<string> {
  const invalid = new Set<string>();
  const seen = new Map<string, string>();
  for (const c of draft.columns) {
    const name = c.name.trim().toLowerCase();
    if (!name || !c.type.trim()) invalid.add(c.key);
    const other = seen.get(name);
    if (name && other) {
      invalid.add(c.key);
      invalid.add(other);
    }
    seen.set(name, c.key);
  }
  return invalid;
}

/** Index, clés étrangères et contraintes incomplets, ou noms en double (tous objets). */
export function invalidConstraints(draft: TableDraft): Set<string> {
  const invalid = new Set<string>();
  const seen = new Map<string, string>();
  const named = (key: string, name: string) => {
    const lower = name.trim().toLowerCase();
    if (!lower) invalid.add(key);
    const other = seen.get(lower);
    if (lower && other) {
      invalid.add(key);
      invalid.add(other);
    }
    seen.set(lower, key);
  };
  for (const i of draft.indexes ?? []) {
    named(i.key, i.name);
    if (!i.columns.length) invalid.add(i.key);
  }
  for (const k of draft.foreignKeys ?? []) {
    named(k.key, k.name);
    if (!k.columns.length || !k.refTable.trim() || k.columns.length !== k.refColumns.length)
      invalid.add(k.key);
  }
  for (const c of draft.checks ?? []) {
    named(c.key, c.name);
    if (!c.expression.trim()) invalid.add(c.key);
  }
  return invalid;
}

/* ── Index, clés étrangères, CHECK ───────────────────────────────────────── */

const ACTION_SQL: Record<ReferentialAction, string> = {
  'no-action': 'NO ACTION',
  restrict: 'RESTRICT',
  cascade: 'CASCADE',
  'set-null': 'SET NULL',
  'set-default': 'SET DEFAULT',
};

/** Colonne d'index : nom (avec ASC / DESC) écrit selon la base, sinon expression. */
function indexPart(provider: Provider, part: string, columns: Set<string>): string {
  const m = /^(.*?)\s+(ASC|DESC)$/i.exec(part.trim());
  const [name, order] = m ? [m[1], ` ${m[2].toUpperCase()}`] : [part.trim(), ''];
  if (columns.has(name)) return `${quoteIdent(provider, name)}${order}`;
  // Expression : entre parenthèses (exigées par MySQL et pour un calcul ailleurs).
  const call = /^[\w.]+\(.*\)$/.test(name);
  return provider === 'mysql' || provider === 'mariadb' || !call
    ? `(${name})${order}`
    : `${name}${order}`;
}

const columnList = (provider: Provider, names: string[]) =>
  names.map((n) => quoteIdent(provider, n.trim())).join(', ');

function createIndex(provider: Provider, draft: TableDraft, index: IndexDraft): string {
  const columns = new Set(draft.columns.map((c) => c.name.trim()));
  const parts = index.columns.map((c) => indexPart(provider, c, columns)).join(', ');
  const target = { schema: draft.schema, name: draft.name.trim() };
  // SQLite et Oracle rangent l'index dans le schéma donné avec son nom ; SQLite veut alors
  // une table sans schéma.
  const name =
    provider === 'oracle' || (provider === 'sqlite' && draft.schema !== 'main')
      ? qualifiedName(provider, { schema: draft.schema, name: index.name.trim() })
      : quoteIdent(provider, index.name.trim());
  const on = provider === 'sqlite' ? quoteIdent(provider, target.name) : table(provider, target);
  return `CREATE ${index.unique ? 'UNIQUE ' : ''}INDEX ${name} ON ${on} (${parts})`;
}

/** Table référencée et actions d'une clé étrangère (`REFERENCES t (id) ON DELETE CASCADE`). */
function referenceClause(provider: Provider, key: ForeignKeyDraft): string {
  const ref = qualifiedName(provider, { schema: key.refSchema, name: key.refTable.trim() });
  let clause = `REFERENCES ${ref} (${columnList(provider, key.refColumns)})`;
  if (key.onDelete !== 'no-action') clause += ` ON DELETE ${ACTION_SQL[key.onDelete]}`;
  if (key.onUpdate !== 'no-action' && provider !== 'oracle')
    clause += ` ON UPDATE ${ACTION_SQL[key.onUpdate]}`;
  return clause;
}

const constraintName = (provider: Provider, key: ForeignKeyDraft) =>
  `CONSTRAINT ${quoteIdent(provider, key.name.trim())}`;

const foreignKeyClause = (provider: Provider, key: ForeignKeyDraft) =>
  `${constraintName(provider, key)} FOREIGN KEY (${columnList(provider, key.columns)}) ` +
  referenceClause(provider, key);

const checkClause = (provider: Provider, check: CheckDraft) =>
  `CONSTRAINT ${quoteIdent(provider, check.name.trim())} CHECK (${check.expression.trim()})`;

/** Contrainte UNIQUE d'une table existante, recréée comme contrainte (pas comme index). */
const isUniqueConstraint = (index: IndexDraft) => !!index.constraint && index.unique;

/** Clause UNIQUE ; sans le nom interne que SQLite donne à ses contraintes (réservé). */
function uniqueClause(provider: Provider, index: IndexDraft): string {
  const name = index.name.trim();
  const named = name && !/^sqlite_autoindex_/i.test(name);
  return `${named ? `CONSTRAINT ${quoteIdent(provider, name)} ` : ''}UNIQUE (${columnList(provider, index.columns)})`;
}

export function createTable(provider: Provider, draft: TableDraft): string {
  const lines = draft.columns.map((c) => `    ${definition(provider, c)}`);
  const keys = keyColumns(provider, draft.columns);
  if (keys) lines.push(`    PRIMARY KEY (${keys})`);
  for (const i of (draft.indexes ?? []).filter(isUniqueConstraint))
    lines.push(`    ${uniqueClause(provider, i)}`);
  for (const k of draft.foreignKeys ?? []) lines.push(`    ${foreignKeyClause(provider, k)}`);
  for (const c of draft.checks ?? []) lines.push(`    ${checkClause(provider, c)}`);
  const mysqlComment =
    (provider === 'mysql' || provider === 'mariadb') && commentOf(draft)
      ? ` COMMENT = ${sqlString(provider, commentOf(draft))}`
      : '';
  return `CREATE TABLE ${table(provider, draft)} (\n${lines.join(',\n')}\n)${mysqlComment}`;
}

/**
 * Script d'une nouvelle table : CREATE TABLE (contraintes UNIQUE comprises), ses index, puis
 * les commentaires de la table et des colonnes.
 */
export const createStatements = (provider: Provider, draft: TableDraft): string[] => {
  const mysqlLike = provider === 'mysql' || provider === 'mariadb';
  const target = { schema: draft.schema, name: draft.name.trim() };
  return [
    createTable(provider, draft),
    ...(draft.indexes ?? [])
      .filter((i) => !isUniqueConstraint(i))
      .map((i) => createIndex(provider, draft, i)),
    ...(mysqlLike
      ? []
      : commentStatements(
          provider,
          target,
          commentOf(draft) ? { comment: commentOf(draft), existed: false } : null,
          draft.columns
            .filter((c) => commentOf(c))
            .map((c) => ({ name: c.name.trim(), comment: commentOf(c), existed: false })),
        )),
  ];
};

/** Remplace un nom de colonne dans une condition, délimité ou non, hors des chaînes. */
function replaceName(expression: string, from: string, to: string): string {
  const name = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(
    `'(?:[^']|'')*'|\\[${name}\\]|"${name}"|\`${name}\`|(?<![\\p{L}\\p{N}_$#@])${name}(?![\\p{L}\\p{N}_$#@])`,
    'giu',
  );
  return expression.replace(pattern, (found) => (found.startsWith("'") ? found : to));
}

/** La condition lit-elle cette colonne ? */
export const mentions = (expression: string, column: string) =>
  replaceName(expression, column, '\0').includes('\0');

/** Littéral SQL d'un nom (sp_rename de SQL Server). */
const text = (value: string) => `'${value.replace(/'/g, "''")}'`;

/**
 * ALTER TABLE d'une table existante : renommage de la table, colonnes supprimées,
 * renommées, modifiées et ajoutées, puis clé primaire.
 */
export function alterTable(
  provider: Provider,
  before: TableDraft,
  after: TableDraft,
): { statements: string[]; warnings: DdlWarning[] } {
  const statements: string[] = [];
  const warnings = new Set<DdlWarning>();
  const target = { schema: after.schema, name: after.name.trim() };
  let current = table(provider, before);

  if (target.name && target.name !== before.name) {
    const renamed = table(provider, target);
    if (provider === 'sql-server') {
      statements.push(
        `EXEC sp_rename ${text(`${before.schema}.${before.name}`)}, ${text(target.name)}`,
      );
    } else if (provider === 'mysql' || provider === 'mariadb') {
      statements.push(`RENAME TABLE ${current} TO ${renamed}`);
    } else {
      statements.push(`ALTER TABLE ${current} RENAME TO ${quoteIdent(provider, target.name)}`);
    }
    current = renamed;
  }
  const alter = (clause: string) => `ALTER TABLE ${current} ${clause}`;
  const kept = after.columns.filter((c) => c.original !== undefined);

  // Index, clés et contraintes changés : supprimés d'abord (avant les colonnes qu'ils
  // utilisent), recréés à la fin. Une colonne renommée est suivie par la base.
  const renamed = new Map(
    kept
      .filter((c) => c.original !== c.name.trim())
      .map((c) => [c.original!, c.name.trim()] as const),
  );
  const follow = (names: string[]) =>
    names.map((n) => {
      const m = /^(.*?)(\s+(?:ASC|DESC))?$/i.exec(n)!;
      return `${renamed.get(m[1]) ?? m[1]}${m[2] ?? ''}`;
    });
  const sameList = (a: string[], b: string[]) =>
    a.length === b.length && a.every((x, i) => x.trim() === b[i].trim());
  const changes = <T extends { original?: string; name: string }>(
    old: T[] | undefined,
    next: T[] | undefined,
    same: (a: T, b: T) => boolean,
  ) => {
    const list = next ?? [];
    const dropped = (old ?? []).filter((o) => {
      const now = list.find((n) => n.original === o.original);
      return !now || now.name.trim() !== o.name || !same(o, now);
    });
    const created = list.filter((n) => {
      const was = (old ?? []).find((o) => o.original !== undefined && o.original === n.original);
      return !was || dropped.includes(was);
    });
    return { dropped, created };
  };
  const indexes = changes(
    before.indexes,
    after.indexes,
    (a, b) => a.unique === b.unique && sameList(follow(a.columns), b.columns),
  );
  const keysChanged = changes(
    before.foreignKeys,
    after.foreignKeys,
    (a, b) =>
      sameList(follow(a.columns), b.columns) &&
      a.refSchema === b.refSchema &&
      a.refTable === b.refTable.trim() &&
      sameList(a.refColumns, b.refColumns) &&
      a.onDelete === b.onDelete &&
      a.onUpdate === b.onUpdate,
  );
  const checksChanged = changes(
    before.checks,
    after.checks,
    (a, b) => a.expression.trim() === b.expression.trim(),
  );
  // SQL Server refuse de renommer ou de retyper une colonne lue par une contrainte CHECK, MySQL
  // de la renommer : contrainte retirée le temps du changement, puis remise.
  if (provider === 'sql-server' || provider === 'mysql') {
    const touched = kept.filter((c) => {
      const old = before.columns.find((b) => b.original === c.original)!;
      const retyped = c.type.trim() !== old.type || c.nullable !== old.nullable;
      return c.name.trim() !== c.original || (provider === 'sql-server' && retyped);
    });
    for (const check of after.checks ?? []) {
      const was = before.checks?.find(
        (b) => b.original !== undefined && b.original === check.original,
      );
      if (!was || checksChanged.dropped.includes(was)) continue;
      if (!touched.some((c) => mentions(check.expression, c.original!))) continue;
      checksChanged.dropped.push(was);
      checksChanged.created.push({
        ...check,
        expression: [...renamed].reduce(
          (sql, [from, to]) => replaceName(sql, from, quoteIdent(provider, to)),
          check.expression,
        ),
      });
    }
  }
  // SQLite : la clé étrangère d'une colonne ajoutée peut s'écrire avec elle (colonne sans valeur
  // par défaut et qui admet NULL, exigé quand les clés étrangères sont actives).
  const inline = new Map<string, ForeignKeyDraft>();
  if (provider === 'sqlite') {
    for (const k of keysChanged.created) {
      const own = after.columns.find((c) => c.name.trim() === k.columns[0]?.trim());
      if (
        k.original === undefined &&
        k.columns.length === 1 &&
        own?.original === undefined &&
        own?.nullable &&
        !own.defaultValue.trim() &&
        !inline.has(own.key)
      )
        inline.set(own.key, k);
    }
    keysChanged.created = keysChanged.created.filter((k) => ![...inline.values()].includes(k));
  }
  // SQLite et DuckDB n'ajoutent ni ne suppriment de contrainte sur une table existante.
  const fixedConstraints = provider === 'sqlite' || provider === 'duckdb';
  const mysqlLike = provider === 'mysql' || provider === 'mariadb';
  if (
    fixedConstraints &&
    (keysChanged.dropped.length ||
      keysChanged.created.length ||
      checksChanged.dropped.length ||
      checksChanged.created.length ||
      indexes.dropped.some((i) => i.constraint))
  )
    warnings.add('table-constraints');
  if (!fixedConstraints) {
    for (const k of keysChanged.dropped) {
      const name = quoteIdent(provider, k.original ?? k.name);
      statements.push(alter(mysqlLike ? `DROP FOREIGN KEY ${name}` : `DROP CONSTRAINT ${name}`));
    }
    for (const c of checksChanged.dropped) {
      // MariaDB : contrainte écrite avec sa colonne (elle en porte le nom), partie avec elle.
      const own = before.columns.find((b) => b.name === (c.original ?? c.name));
      if (provider === 'mariadb' && own && !kept.some((k) => k.original === own.original)) continue;
      const name = quoteIdent(provider, c.original ?? c.name);
      statements.push(
        alter(provider === 'mysql' ? `DROP CHECK ${name}` : `DROP CONSTRAINT ${name}`),
      );
    }
  }
  for (const i of indexes.dropped) {
    const name = i.original ?? i.name;
    if (i.constraint && !mysqlLike) {
      if (!fixedConstraints)
        statements.push(alter(`DROP CONSTRAINT ${quoteIdent(provider, name)}`));
      continue;
    }
    statements.push(
      provider === 'sql-server' || mysqlLike
        ? `DROP INDEX ${quoteIdent(provider, name)} ON ${current}`
        : `DROP INDEX ${qualifiedName(provider, { schema: before.schema, name })}`,
    );
  }
  const added = after.columns.filter((c) => c.original === undefined);
  const removed = before.columns.filter((b) => !kept.some((c) => c.original === b.original));

  for (const c of removed) {
    if (provider === 'sql-server' && c.defaultValue.trim())
      statements.push(dropDefault(provider, target, c.original ?? c.name));
    statements.push(alter(`DROP COLUMN ${quoteIdent(provider, c.original ?? c.name)}`));
  }

  const columnComments: { name: string; comment: string; existed: boolean }[] = [];

  for (const c of kept) {
    const old = before.columns.find((b) => b.original === c.original)!;
    const name = c.name.trim();
    if (name !== old.name) {
      statements.push(
        provider === 'sql-server'
          ? `EXEC sp_rename ${text(`${target.schema}.${target.name || before.name}.${old.name}`)}, ${text(name)}, 'COLUMN'`
          : alter(
              `RENAME COLUMN ${quoteIdent(provider, old.name)} TO ${quoteIdent(provider, name)}`,
            ),
      );
    }
    const typeChanged = c.type.trim() !== old.type;
    const nullChanged = c.nullable !== old.nullable;
    // ON UPDATE (MySQL) : avec la valeur par défaut, redonnée par MODIFY COLUMN.
    const defaultChanged =
      c.defaultValue.trim() !== old.defaultValue.trim() || onUpdateOf(c) !== onUpdateOf(old);
    const autoChanged = !!c.autoIncrement !== !!old.autoIncrement;
    const commentChanged = commentOf(c) !== commentOf(old);
    // Commentaire : instruction à part, après les modifications (sauf MySQL, dans MODIFY).
    if (commentChanged && !mysqlLike)
      columnComments.push({ name, comment: commentOf(c), existed: !!commentOf(old) });
    const unchanged = !typeChanged && !nullChanged && !defaultChanged && !autoChanged;
    if (unchanged && !(mysqlLike && commentChanged)) continue;
    // MySQL : MODIFY redonne la définition complète, AUTO_INCREMENT et commentaire compris.
    if (
      typeChanged ||
      nullChanged ||
      defaultChanged ||
      (mysqlLike && (autoChanged || commentChanged))
    )
      statements.push(
        ...modifyColumn(
          provider,
          current,
          target,
          c,
          { typeChanged, nullChanged, defaultChanged, hadDefault: !!old.defaultValue.trim() },
          warnings,
        ),
      );
    if (autoChanged && !mysqlLike)
      statements.push(...identityChange(provider, current, c, old, defaultChanged, warnings));
  }

  for (const c of added) {
    const key = inline.get(c.key);
    const column = `${definition(provider, c)}${key ? ` ${constraintName(provider, key)} ${referenceClause(provider, key)}` : ''}`;
    statements.push(
      provider === 'sql-server'
        ? alter(`ADD ${column}`)
        : provider === 'oracle'
          ? alter(`ADD (${column})`)
          : alter(`ADD COLUMN ${column}`),
    );
    if (commentOf(c) && !mysqlLike)
      columnComments.push({ name: c.name.trim(), comment: commentOf(c), existed: false });
  }

  // Noms d'avant suivis de leurs renommages : une colonne de la clé renommée ne la change pas.
  const keysBefore = keyColumns(
    provider,
    before.columns.map((b) => ({
      ...b,
      name: after.columns.find((c) => c.original === (b.original ?? b.name))?.name ?? b.name,
    })),
  );
  const keysAfter = keyColumns(provider, after.columns);
  if (keysBefore !== keysAfter) {
    if (provider === 'mysql' || provider === 'mariadb') {
      const clauses = [
        ...(keysBefore ? ['DROP PRIMARY KEY'] : []),
        ...(keysAfter ? [`ADD PRIMARY KEY (${keysAfter})`] : []),
      ];
      statements.push(alter(clauses.join(', ')));
    } else if (!keysBefore && keysAfter && provider !== 'sqlite' && provider !== 'duckdb') {
      statements.push(alter(`ADD PRIMARY KEY (${keysAfter})`));
    } else {
      // Supprimer une clé primaire demande le nom de sa contrainte : à faire à la main.
      warnings.add('primary-key');
    }
  }

  const final = { ...after, name: target.name || before.name };
  for (const i of indexes.created) {
    // Contrainte UNIQUE modifiée : recréée comme contrainte (sauf SQLite, DuckDB et MySQL).
    statements.push(
      i.constraint && i.unique && !fixedConstraints && !mysqlLike
        ? alter(
            `ADD CONSTRAINT ${quoteIdent(provider, i.name.trim())} UNIQUE (${columnList(provider, i.columns)})`,
          )
        : createIndex(provider, final, i),
    );
  }
  if (!fixedConstraints) {
    for (const c of checksChanged.created)
      statements.push(alter(`ADD ${checkClause(provider, c)}`));
    for (const k of keysChanged.created)
      statements.push(alter(`ADD ${foreignKeyClause(provider, k)}`));
  }
  const tableComment =
    commentOf(after) !== commentOf(before)
      ? { comment: commentOf(after), existed: !!commentOf(before) }
      : null;
  statements.push(
    ...commentStatements(provider, target.name ? target : before, tableComment, columnComments),
  );
  return { statements, warnings: [...warnings] };
}

/**
 * Auto-incrément ajouté ou retiré d'une colonne existante (après ses autres modifications :
 * PostgreSQL veut une colonne NOT NULL). SQL Server, DuckDB et l'ajout sous Oracle ne le
 * permettent pas : il faut recréer la table.
 */
function identityChange(
  provider: Provider,
  current: string,
  c: ColumnDraft,
  old: ColumnDraft,
  defaultChanged: boolean,
  warnings: Set<DdlWarning>,
): string[] {
  const name = quoteIdent(provider, c.name.trim());
  const alter = (clause: string) => `ALTER TABLE ${current} ${clause}`;
  switch (provider) {
    case 'postgres':
      if (c.autoIncrement)
        return [alter(`ALTER COLUMN ${name} ADD GENERATED BY DEFAULT AS IDENTITY`)];
      // serial : valeur par défaut tirée de la séquence, retirée ; sinon colonne d'identité.
      if (/^nextval\(/i.test(old.defaultValue.trim()))
        return defaultChanged ? [] : [alter(`ALTER COLUMN ${name} DROP DEFAULT`)];
      return [alter(`ALTER COLUMN ${name} DROP IDENTITY IF EXISTS`)];
    case 'oracle':
      if (!c.autoIncrement) return [alter(`MODIFY (${name} DROP IDENTITY)`)];
      warnings.add('identity-change');
      return [];
    case 'sqlite':
      warnings.add('sqlite-alter-column');
      return [];
    default:
      warnings.add('identity-change');
      return [];
  }
}

function modifyColumn(
  provider: Provider,
  current: string,
  target: { schema: string; name: string },
  c: ColumnDraft,
  changed: {
    typeChanged: boolean;
    nullChanged: boolean;
    defaultChanged: boolean;
    /** Valeur par défaut avant le changement. */
    hadDefault: boolean;
  },
  warnings: Set<DdlWarning>,
): string[] {
  const name = quoteIdent(provider, c.name.trim());
  const type = c.type.trim();
  const value = c.defaultValue.trim();
  const alter = (clause: string) => `ALTER TABLE ${current} ${clause}`;
  switch (provider) {
    case 'postgres':
    case 'duckdb': {
      const out: string[] = [];
      if (changed.typeChanged) out.push(alter(`ALTER COLUMN ${name} TYPE ${type}`));
      if (changed.nullChanged)
        out.push(alter(`ALTER COLUMN ${name} ${c.nullable ? 'DROP' : 'SET'} NOT NULL`));
      if (changed.defaultChanged)
        out.push(alter(`ALTER COLUMN ${name} ${value ? `SET DEFAULT ${value}` : 'DROP DEFAULT'}`));
      return out;
    }
    case 'mysql':
    case 'mariadb':
      // MODIFY redonne la définition complète de la colonne.
      return [alter(`MODIFY COLUMN ${definition(provider, c)}`)];
    case 'oracle': {
      // Seulement ce qui change : redire NOT NULL sur une colonne NOT NULL est une erreur.
      const parts = [name];
      if (changed.typeChanged) parts.push(type);
      if (changed.defaultChanged) parts.push(`DEFAULT ${value || 'NULL'}`);
      if (changed.nullChanged) parts.push(c.nullable ? 'NULL' : 'NOT NULL');
      return [alter(`MODIFY (${parts.join(' ')})`)];
    }
    case 'sql-server': {
      const out: string[] = [];
      const altered = changed.typeChanged || changed.nullChanged;
      // Colonne modifiable seulement sans sa valeur par défaut : retirée, puis remise.
      if (changed.defaultChanged || (altered && changed.hadDefault))
        out.push(dropDefault(provider, target, c.name.trim()));
      if (altered)
        out.push(alter(`ALTER COLUMN ${name} ${type} ${c.nullable ? 'NULL' : 'NOT NULL'}`));
      if (value && (changed.defaultChanged || (altered && changed.hadDefault)))
        out.push(alter(`ADD DEFAULT ${value} FOR ${name}`));
      return out;
    }
    default:
      // SQLite ne modifie pas une colonne existante (il faut recréer la table).
      warnings.add('sqlite-alter-column');
      return [];
  }
}

/**
 * SQL Server : la valeur par défaut est une contrainte nommée par le serveur, dont la colonne
 * dépend. Retrouvée puis supprimée.
 */
function dropDefault(
  provider: Provider,
  table: { schema: string; name: string },
  column: string,
): string {
  const text = (value: string) => `'${value.replace(/'/g, "''")}'`;
  const object = text(`${table.schema}.${table.name}`);
  const quoted = qualifiedName(provider, table).replace(/'/g, "''");
  return (
    `DECLARE @df sysname = (SELECT d.name FROM sys.default_constraints d ` +
    `WHERE d.parent_object_id = OBJECT_ID(${object}) ` +
    `AND d.parent_column_id = COLUMNPROPERTY(OBJECT_ID(${object}), ${text(column)}, 'ColumnId'));\n` +
    // EXEC n'accepte pas d'appel de fonction dans son texte : une variable le compose.
    `DECLARE @drop nvarchar(max) = N'ALTER TABLE ${quoted} DROP CONSTRAINT ' + QUOTENAME(@df);\n` +
    `IF @df IS NOT NULL EXEC(@drop)`
  );
}

/* ── Modifications du formulaire ─────────────────────────────────────────── */

const columnOf = (part: string) => /^(.*?)(\s+(?:ASC|DESC))?$/i.exec(part)!;

/** Colonne renommée dans le formulaire : index et clés étrangères suivent. */
export function renameReferences(draft: TableDraft, from: string, to: string): TableDraft {
  if (!from || from === to) return draft;
  const rename = (part: string) => {
    const m = columnOf(part);
    return m[1] === from ? `${to}${m[2] ?? ''}` : part;
  };
  const self = draft.name.trim();
  return {
    ...draft,
    indexes: draft.indexes?.map((i) => ({ ...i, columns: i.columns.map(rename) })),
    foreignKeys: draft.foreignKeys?.map((k) => ({
      ...k,
      columns: k.columns.map(rename),
      // Clé vers la table elle-même : ses colonnes référencées aussi.
      refColumns: k.refTable === self ? k.refColumns.map(rename) : k.refColumns,
    })),
  };
}

/** Colonne supprimée du formulaire : retirée des index et des clés étrangères. */
export function dropReferences(draft: TableDraft, name: string): TableDraft {
  const keep = (part: string) => columnOf(part)[1] !== name;
  return {
    ...draft,
    indexes: draft.indexes?.map((i) => ({ ...i, columns: i.columns.filter(keep) })),
    foreignKeys: draft.foreignKeys?.map((k) => {
      const index = k.columns.findIndex((c) => !keep(c));
      if (index < 0) return k;
      return {
        ...k,
        columns: k.columns.filter((_, i) => i !== index),
        refColumns: k.refColumns.filter((_, i) => i !== index),
      };
    }),
  };
}

/** Noms proposés (`auto`) recalculés d'après la table, les colonnes ou la table référencée. */
export function withAutoNames(draft: TableDraft): TableDraft {
  const table = draft.name.trim();
  return {
    ...draft,
    indexes: draft.indexes?.map((i) =>
      i.auto ? { ...i, name: suggestedName(i.unique ? 'unique' : 'index', table, i.columns) } : i,
    ),
    foreignKeys: (() => {
      // Deux clés vers la même table : fk_commandes_clients, fk_commandes_clients_2…
      const taken = new Set(draft.foreignKeys?.filter((k) => !k.auto).map((k) => k.name));
      return draft.foreignKeys?.map((k) => {
        if (!k.auto) return k;
        const base = suggestedName('foreign-key', table, k.refTable);
        let name = base;
        for (let n = 2; taken.has(name); n++) name = `${base}_${n}`;
        taken.add(name);
        return { ...k, name };
      });
    })(),
    checks: (() => {
      // Premier numéro libre : ck_commandes_1, ck_commandes_2…
      const taken = new Set(draft.checks?.filter((c) => !c.auto).map((c) => c.name));
      return draft.checks?.map((c) => {
        if (!c.auto) return c;
        let n = 1;
        while (taken.has(suggestedName('check', table, String(n)))) n++;
        const name = suggestedName('check', table, String(n));
        taken.add(name);
        return { ...c, name };
      });
    })(),
  };
}

/** Nouveaux éléments (nom proposé, recalculé tant qu'il n'est pas modifié). */
export const blankIndex = (): IndexDraft => ({
  key: newKey(),
  name: '',
  columns: [],
  unique: false,
  auto: true,
});
export const blankForeignKey = (schema: string): ForeignKeyDraft => ({
  key: newKey(),
  name: '',
  columns: [],
  refSchema: schema,
  refTable: '',
  refColumns: [],
  onDelete: 'no-action',
  onUpdate: 'no-action',
  auto: true,
});
export const blankCheck = (): CheckDraft => ({
  key: newKey(),
  name: '',
  expression: '',
  auto: true,
});
