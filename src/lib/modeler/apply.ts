// Changements proposés par l'IA appliqués à la structure lue dans la base : le modèle obtenu,
// et pour chaque changement ce qui l'empêche (table inconnue, impossible sur cette base…) ou ce
// qu'il faut savoir avant de l'accepter (données effacées, lignes à vérifier…). Rien n'est
// exécuté ici ; `script.ts` écrit le SQL qui mène d'une structure à l'autre.

import { COMMENTS } from '../ddl/comment';
import {
  alterTable,
  draftColumns,
  draftDesign,
  newKey,
  REFERENTIAL_ACTIONS,
  renameReferences,
  mentions,
  suggestedName,
  type ColumnDraft,
  type ForeignKeyDraft,
  type IndexDraft,
  type TableDraft,
} from '../ddl/table';
import type { Provider, ReferentialAction, SnapshotTable } from '../types';
import {
  safeFragment,
  type ModelChange,
  type ModelColumn,
  type ModelForeignKey,
  type ModelIndex,
  type ModelOperation,
} from './changes';

/** Table du modèle ; `original` : son nom en base (absent : à créer). */
export interface ModelTable extends Required<
  Pick<TableDraft, 'schema' | 'name' | 'columns' | 'indexes' | 'foreignKeys' | 'checks'>
> {
  comment: string;
  original?: string;
}

/** Ce qui empêche un changement. */
export type ProblemCode =
  | 'unknown-table'
  | 'unknown-column'
  | 'unknown-item'
  | 'duplicate-table'
  | 'duplicate-column'
  | 'duplicate-name'
  | 'bad-name'
  | 'bad-type'
  | 'bad-expression'
  | 'unknown-reference'
  | 'not-a-key'
  | 'last-column'
  | 'not-a-table'
  | 'unsupported';

/** Ce qu'il faut savoir d'un changement possible. */
export type WarningCode =
  | 'drops-data'
  | 'converts-data'
  | 'needs-values'
  | 'needs-default'
  | 'checks-rows'
  | 'no-primary-key'
  | 'key-skipped'
  | 'keys-dropped'
  | 'type-differs'
  | 'action-changed';

export interface Notice<C> {
  code: C;
  /** Nom à citer (colonne, table, clé…). */
  name: string;
}

export interface Outcome {
  /** Changement retenu et possible : dans le modèle et le script. */
  applied: boolean;
  problem?: Notice<ProblemCode>;
  warnings: Notice<WarningCode>[];
}

export interface AppliedModel {
  provider: Provider;
  /** Structure en base, clés de rapprochement comprises. */
  base: ModelTable[];
  /** Structure obtenue : tables gardées, changées et créées. */
  tables: ModelTable[];
  /** Tables de la base supprimées. */
  dropped: ModelTable[];
  outcomes: Record<string, Outcome>;
  /** Séquences à créer avant leurs tables (auto-incrément de DuckDB). */
  sequences: { name: string; table: string }[];
}

const NAME_MAX: Partial<Record<Provider, number>> = {
  postgres: 63,
  mysql: 64,
  mariadb: 64,
  oracle: 128,
  'sql-server': 128,
};

/** Structure lue par le moteur (`compareSnapshot`) ; les vues n'en font pas partie. */
export const modelTables = (tables: SnapshotTable[], schema: string): ModelTable[] =>
  tables
    .filter((t) => t.kind === 'table')
    .map((t) => ({
      schema,
      name: t.name,
      original: t.name,
      comment: t.comment ?? '',
      columns: draftColumns(t.columns),
      ...draftDesign(t.design ?? { indexes: [], foreignKeys: [], checks: [] }),
    }));

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Élément de ce nom : casse exacte d'abord, sinon ignorée. */
const byName = <T extends { name: string }>(list: T[], name: string): T | undefined =>
  list.find((x) => x.name === name) ?? list.find((x) => same(x.name, name));

/** « total DESC » → colonne et sens. */
const indexColumn = (part: string) => /^(.*?)(\s+(?:ASC|DESC))?$/i.exec(part.trim())!;

/**
 * Oracle range en majuscules les noms écrits sans guillemets : un nom ordinaire proposé en
 * minuscules devient celui qu'un développeur obtiendrait en l'écrivant.
 */
const written = (provider: Provider, name: string) =>
  provider === 'oracle' && /^[a-z][a-z0-9_$#]*$/.test(name) ? name.toUpperCase() : name;

/** Types d'une même famille : une clé étrangère et la clé qu'elle vise doivent s'accorder. */
function comparableType(type: string): string {
  const text = type
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/ ?([(),]) ?/g, '$1')
    .trim()
    .replace(/^character varying/, 'varchar')
    .replace(/^character(?=\()/, 'char')
    .replace(/^decimal/, 'numeric')
    .replace(/^timestamp(\(\d+\))?without time zone$/, 'timestamp$1')
    .replace(/ without time zone$/, '')
    .replace(/^timestamp(?: with time zone|tz)$/, 'timestamptz')
    // MySQL : largeur d'affichage, sans effet sur la valeur (sauf tinyint(1), un booléen).
    .replace(/^((?:small|medium|big)?int)\(\d+\)/, '$1');
  const alias: Record<string, string> = {
    serial: 'integer',
    int: 'integer',
    int4: 'integer',
    bigserial: 'bigint',
    int8: 'bigint',
    bool: 'boolean',
  };
  return alias[text] ?? text;
}

/**
 * Type qui se lit comme un type : un nom, une longueur, une précision, rien d'autre. Une
 * apostrophe doublée s'y lit comme deux chaînes accolées : la dire à part rendrait l'expression
 * exponentielle sur une réponse mal formée.
 */
const TYPE =
  /^[\p{L}_"[][\p{L}\p{N}_ ."\]]*(?:\((?:[^()']|'[^'\\]*')*\))?(?: [a-z ]+)?(?:\[\d*\])*$/iu;
const NOT_A_TYPE = /\b(?:references|check|default|unique|constraint|key|null|collate|as)\b/i;

const validType = (type: string) =>
  safeFragment(type) && TYPE.test(type) && !NOT_A_TYPE.test(type.replace(/'(?:[^']|'')*'/g, ''));

/** Valeur par défaut dans la syntaxe de la base. */
function defaultFor(provider: Provider, value: string): string {
  const text = value.trim();
  if (!text || /^null$/i.test(text)) return '';
  if (/^(?:true|false)$/i.test(text) && (provider === 'sql-server' || provider === 'oracle'))
    return /^true$/i.test(text) ? '1' : '0';
  // SQLite et MySQL : un calcul se met entre parenthèses, un littéral non.
  const plain =
    /^(?:[-+]?[\d.]+|N?'(?:[^']|'')*'|true|false|current_(?:timestamp|date|time)(?:\(\d*\))?)$/i.test(
      text,
    );
  return ['sqlite', 'mysql'].includes(provider) && !plain && !/^\(.*\)$/s.test(text)
    ? `(${text})`
    : text;
}

const INTEGER_TYPE = /^(?:(?:tiny|small|medium|big)?int(?:eger)?|(?:small|big)?serial|int[248])\b/i;

/** Colonne proposée, prête pour le concepteur (types et auto-incrément selon la base). */
function draftOf(provider: Provider, column: ModelColumn): ColumnDraft {
  let type = column.type;
  let autoIncrement = column.autoIncrement;
  if (provider === 'postgres' && /^(?:small|big)?serial$/i.test(type)) {
    // `serial` : l'entier de même taille, en colonne d'identité.
    autoIncrement = true;
    type = type.toLowerCase().replace('serial', 'int').replace(/^int$/, 'integer');
  }
  // SQLite : seule une clé INTEGER, exactement, se numérote toute seule.
  if (provider === 'sqlite' && autoIncrement && INTEGER_TYPE.test(type)) type = 'INTEGER';
  return {
    key: newKey(),
    name: written(provider, column.name),
    type,
    nullable: column.nullable && !column.primaryKey,
    defaultValue: defaultFor(provider, column.default),
    primaryKey: column.primaryKey,
    autoIncrement,
    comment: COMMENTS[provider].column ? column.comment : '',
  };
}

/** Refus d'un changement : lancé par les étapes, rapporté dans son résultat. */
class Refused {
  readonly notice: Notice<ProblemCode>;
  constructor(code: ProblemCode, name: string) {
    this.notice = { code, name };
  }
}

interface Context {
  provider: Provider;
  schema: string;
  /** Vues et autres objets dont le nom est pris. */
  taken: string[];
  tables: ModelTable[];
  dropped: ModelTable[];
  sequences: AppliedModel['sequences'];
  /** Modèle final (premier passage) : cibles des clés étrangères, créées plus loin ou non. */
  final: ModelTable[] | null;
}

function checkName(provider: Provider, name: string) {
  const max = NAME_MAX[provider];
  const length = provider === 'postgres' ? new TextEncoder().encode(name).length : name.length;
  // eslint-disable-next-line no-control-regex
  if (!name.trim() || /[\u0000-\u001f"`[\]]/.test(name) || (max && length > max))
    throw new Refused('bad-name', name);
}

const checkType = (type: string) => {
  if (!validType(type)) throw new Refused('bad-type', type);
};
const checkExpression = (text: string) => {
  if (text && !safeFragment(text)) throw new Refused('bad-expression', text);
};

function tableOf(ctx: Context, name: string): ModelTable {
  const table = byName(ctx.tables, name);
  if (table) return table;
  throw new Refused(ctx.taken.some((n) => same(n, name)) ? 'not-a-table' : 'unknown-table', name);
}

function columnIn(table: ModelTable, name: string): ColumnDraft {
  const column = byName(table.columns, name);
  if (!column) throw new Refused('unknown-column', `${table.name}.${name}`);
  return column;
}

/** Nom libre parmi les index et les contraintes du schéma (uniques par schéma, souvent). */
function freeName(ctx: Context, name: string): string {
  const used = new Set(
    ctx.tables.flatMap((t) =>
      [...t.indexes, ...t.foreignKeys, ...t.checks].map((x) => x.name.toLowerCase()),
    ),
  );
  const base = written(ctx.provider, name);
  let free = base;
  for (let n = 2; used.has(free.toLowerCase()); n++) free = `${base}_${n}`;
  return free;
}

/** Nom demandé (libre), sinon nom proposé. */
function itemName(ctx: Context, asked: string | undefined, suggested: () => string): string {
  if (!asked) return freeName(ctx, suggested());
  const name = written(ctx.provider, asked);
  checkName(ctx.provider, name);
  if (freeName(ctx, name) !== name) throw new Refused('duplicate-name', name);
  return name;
}

/** Clé étrangère proposée ; lance un refus si sa cible n'existe pas ou n'est pas une clé. */
function foreignKeyOf(
  ctx: Context,
  table: ModelTable,
  key: ModelForeignKey,
  warnings: Notice<WarningCode>[],
): ForeignKeyDraft {
  const columns = key.columns.map((c) => columnIn(table, c));
  // Premier passage : la table visée peut être créée plus loin.
  const target =
    byName(ctx.final ?? ctx.tables, key.refTable) ??
    (same(table.name, key.refTable) ? table : undefined);
  if (!target && ctx.final) throw new Refused('unknown-reference', key.refTable);
  const primary = target?.columns.filter((c) => c.primaryKey).map((c) => c.name) ?? [];
  const wanted = key.refColumns.length ? key.refColumns : primary;
  const refColumns = target
    ? wanted.map((name) => {
        const column = byName(target.columns, name);
        if (!column && ctx.final) throw new Refused('unknown-reference', `${target.name}.${name}`);
        return column;
      })
    : [];
  if (target && ctx.final) {
    const list = refColumns.map((c) => c!.name);
    const sameSet = (names: string[]) =>
      names.length === list.length && list.every((n) => names.includes(n));
    if (
      !list.length ||
      list.length !== columns.length ||
      !(sameSet(primary) || target.indexes.some((i) => i.unique && sameSet(i.columns)))
    )
      throw new Refused('not-a-key', `${target.name} (${list.join(', ')})`);
    columns.forEach((c, i) => {
      if (comparableType(c.type) !== comparableType(refColumns[i]!.type))
        warnings.push({
          code: 'type-differs',
          name: `${c.name} ${c.type} → ${target.name}.${refColumns[i]!.name} ${refColumns[i]!.type}`,
        });
    });
  }
  const allowed = REFERENTIAL_ACTIONS[ctx.provider];
  const accept = (action: ReferentialAction, list: ReferentialAction[]) => {
    if (list.includes(action)) return action;
    // RESTRICT et « aucune action » refusent tous deux la suppression : rien à signaler.
    if (action !== 'restrict') warnings.push({ code: 'action-changed', name: action });
    return 'no-action' as const;
  };
  const refTable = target?.name ?? key.refTable;
  return {
    key: newKey(),
    name: itemName(ctx, key.name, () => suggestedName('foreign-key', table.name, refTable)),
    columns: columns.map((c) => c.name),
    refSchema: ctx.schema,
    refTable,
    refColumns: refColumns.length ? refColumns.map((c) => c?.name ?? '') : wanted,
    onDelete: accept(key.onDelete, allowed.onDelete),
    onUpdate: accept(key.onUpdate, allowed.onUpdate),
  };
}

function indexOf(ctx: Context, table: ModelTable, index: ModelIndex): IndexDraft {
  const columns = index.columns.map((part) => {
    const [, name, order = ''] = indexColumn(part);
    const column = byName(table.columns, name.replace(/^["`[]|["`\]]$/g, ''));
    if (column) return `${column.name}${order.toUpperCase()}`;
    // Ni une colonne, ni une expression : un nom inventé.
    if (/^[\p{L}_][\p{L}\p{N}_$#]*$/u.test(name))
      throw new Refused('unknown-column', `${table.name}.${name}`);
    checkExpression(part);
    return part.trim();
  });
  return {
    key: newKey(),
    name: itemName(ctx, index.name, () =>
      suggestedName(index.unique ? 'unique' : 'index', table.name, columns),
    ),
    columns,
    unique: index.unique,
  };
}

const replace = (ctx: Context, table: ModelTable, next: ModelTable) => {
  ctx.tables = ctx.tables.map((t) => (t === table ? next : t));
  return next;
};

/** Clés étrangères des autres tables (ou d'elle-même) retirées avec ce qu'elles visaient. */
function dropKeysTo(
  ctx: Context,
  target: string,
  column: string | null,
  warnings: Notice<WarningCode>[],
) {
  for (const table of ctx.tables) {
    const kept = table.foreignKeys.filter(
      (k) =>
        !(
          k.refTable === target &&
          k.refSchema === ctx.schema &&
          (column === null || k.refColumns.includes(column))
        ),
    );
    if (kept.length === table.foreignKeys.length) continue;
    for (const k of table.foreignKeys)
      if (!kept.includes(k))
        warnings.push({ code: 'keys-dropped', name: `${table.name}.${k.name}` });
    replace(ctx, table, { ...table, foreignKeys: kept });
  }
}

function createTable(
  ctx: Context,
  operation: Extract<ModelOperation, { op: 'create-table' }>,
  warnings: Notice<WarningCode>[],
) {
  const { provider } = ctx;
  const name = written(provider, operation.table);
  checkName(provider, name);
  if (byName(ctx.tables, name) || ctx.taken.some((n) => same(n, name)))
    throw new Refused('duplicate-table', name);
  const columns: ColumnDraft[] = [];
  for (const c of operation.columns) {
    checkName(provider, c.name);
    checkType(c.type);
    checkExpression(c.default);
    if (byName(columns, c.name)) throw new Refused('duplicate-column', c.name);
    columns.push(draftOf(provider, c));
  }
  let table: ModelTable = {
    schema: ctx.schema,
    name,
    comment: COMMENTS[provider].table ? operation.comment : '',
    columns,
    indexes: [],
    foreignKeys: [],
    checks: [],
  };
  ctx.tables = [...ctx.tables, table];
  for (const index of operation.indexes)
    table = replace(ctx, table, {
      ...table,
      indexes: [...table.indexes, indexOf(ctx, table, index)],
    });
  for (const check of operation.checks) {
    checkExpression(check.expression);
    const draft = {
      key: newKey(),
      name: itemName(ctx, check.name, () => suggestedName('check', table.name, '1')),
      expression: check.expression,
    };
    table = replace(ctx, table, { ...table, checks: [...table.checks, draft] });
  }
  for (const key of operation.foreignKeys) {
    try {
      const draft = foreignKeyOf(ctx, table, key, warnings);
      table = replace(ctx, table, { ...table, foreignKeys: [...table.foreignKeys, draft] });
    } catch (refused) {
      // La table se crée sans la clé dont la cible manque (décochée, par exemple).
      if (!(refused instanceof Refused)) throw refused;
      warnings.push({ code: 'key-skipped', name: refused.notice.name });
    }
  }
  // DuckDB : une clé étrangère vise une contrainte UNIQUE, pas un index unique.
  if (provider === 'duckdb')
    table = replace(ctx, table, {
      ...table,
      indexes: table.indexes.map((i) =>
        i.unique && i.columns.every((c) => table.columns.some((x) => x.name === c))
          ? { ...i, constraint: true }
          : i,
      ),
    });
  if (provider === 'duckdb')
    for (const c of table.columns)
      if (c.autoIncrement) {
        // DuckDB n'a pas d'identité : une séquence donne la valeur par défaut.
        const sequence = `seq_${table.name}_${c.name}`.replace(/\W+/g, '_');
        ctx.sequences = [...ctx.sequences, { name: sequence, table: table.name }];
        const qualified = ctx.schema === 'main' ? sequence : `${ctx.schema}.${sequence}`;
        c.defaultValue = `nextval('${qualified.replace(/'/g, "''")}')`;
      }
  if (!table.columns.some((c) => c.primaryKey))
    warnings.push({ code: 'no-primary-key', name: table.name });
}

function changeColumn(
  ctx: Context,
  operation: Extract<ModelOperation, { op: 'change-column' }>,
  warnings: Notice<WarningCode>[],
) {
  const { provider } = ctx;
  const table = tableOf(ctx, operation.table);
  const old = columnIn(table, operation.column);
  const {
    name,
    type,
    nullable,
    default: value,
    primaryKey,
    autoIncrement,
    comment,
  } = operation.changes;
  const next: ColumnDraft = { ...old };
  if (name !== undefined) {
    next.name = written(provider, name);
    checkName(provider, next.name);
    if (table.columns.some((c) => c !== old && same(c.name, next.name)))
      throw new Refused('duplicate-column', next.name);
  }
  if (type !== undefined) {
    checkType(type);
    // Même type, écrit autrement (`varchar`, `character varying`) : rien à changer.
    next.type = comparableType(type) === comparableType(old.type) ? old.type : type;
  }
  if (nullable !== undefined) next.nullable = nullable;
  if (value !== undefined) {
    checkExpression(value);
    next.defaultValue = defaultFor(provider, value);
  }
  if (primaryKey !== undefined) next.primaryKey = primaryKey;
  if (autoIncrement !== undefined) next.autoIncrement = autoIncrement;
  if (comment !== undefined) {
    if (!COMMENTS[provider].column) {
      if (Object.keys(operation.changes).length === 1)
        throw new Refused('unsupported', `${table.name}.${old.name}`);
    } else next.comment = comment;
  }
  if (table.original !== undefined && old.original !== undefined) {
    const at = `${table.name}.${old.name}`;
    if (comparableType(next.type) !== comparableType(old.type))
      warnings.push({ code: 'converts-data', name: at });
    if (old.nullable && !next.nullable) warnings.push({ code: 'needs-values', name: at });
  }
  const renamed = next.name !== old.name;
  let changed: ModelTable = {
    ...table,
    columns: table.columns.map((c) => (c === old ? next : c)),
  };
  if (renamed) changed = renameReferences(changed, old.name, next.name) as ModelTable;
  replace(ctx, table, changed);
  if (renamed)
    for (const other of ctx.tables)
      if (other.foreignKeys.some((k) => k.refTable === table.name && k.refSchema === ctx.schema))
        replace(ctx, other, {
          ...other,
          foreignKeys: other.foreignKeys.map((k) =>
            k.refTable === table.name && k.refSchema === ctx.schema
              ? { ...k, refColumns: k.refColumns.map((c) => (c === old.name ? next.name : c)) }
              : k,
          ),
        });
}

/** Exécute une opération sur le contexte ; lance `Refused` si elle n'est pas possible. */
function perform(ctx: Context, operation: ModelOperation, warnings: Notice<WarningCode>[]) {
  const { provider } = ctx;
  const table = operation.op === 'create-table' ? null : tableOf(ctx, operation.table);
  const existing = table?.original !== undefined;
  switch (operation.op) {
    case 'create-table':
      return createTable(ctx, operation, warnings);
    case 'drop-table':
      if (existing) warnings.push({ code: 'drops-data', name: table!.name });
      ctx.tables = ctx.tables.filter((t) => t !== table);
      if (existing) ctx.dropped = [...ctx.dropped, table!];
      ctx.sequences = ctx.sequences.filter((s) => s.table !== table!.name || existing);
      return dropKeysTo(ctx, table!.name, null, warnings);
    case 'rename-table': {
      const to = written(provider, operation.to);
      checkName(provider, to);
      if (
        ctx.tables.some((t) => t !== table && same(t.name, to)) ||
        ctx.taken.some((n) => same(n, to))
      )
        throw new Refused('duplicate-table', to);
      const from = table!.name;
      const refers = (k: ForeignKeyDraft) => k.refTable === from && k.refSchema === ctx.schema;
      // Les tables non concernées gardent leur objet : elles se reconnaissent inchangées.
      ctx.tables = ctx.tables.map((t) =>
        t === table || t.foreignKeys.some(refers)
          ? {
              ...t,
              name: t === table ? to : t.name,
              foreignKeys: t.foreignKeys.map((k) => (refers(k) ? { ...k, refTable: to } : k)),
            }
          : t,
      );
      ctx.sequences = ctx.sequences.map((s) => (s.table === from ? { ...s, table: to } : s));
      return;
    }
    case 'set-table-comment':
      if (!COMMENTS[provider].table) throw new Refused('unsupported', table!.name);
      replace(ctx, table!, { ...table!, comment: operation.comment });
      return;
    case 'add-column': {
      const { column } = operation;
      checkName(provider, column.name);
      checkType(column.type);
      checkExpression(column.default);
      if (byName(table!.columns, column.name))
        throw new Refused('duplicate-column', `${table!.name}.${column.name}`);
      const draft = draftOf(provider, column);
      if (existing && !draft.nullable && !draft.defaultValue && !draft.autoIncrement)
        warnings.push({ code: 'needs-default', name: `${table!.name}.${draft.name}` });
      if (provider === 'duckdb' && draft.autoIncrement)
        throw new Refused('unsupported', `${table!.name}.${draft.name}`);
      replace(ctx, table!, { ...table!, columns: [...table!.columns, draft] });
      return;
    }
    case 'change-column':
      return changeColumn(ctx, operation, warnings);
    case 'drop-column': {
      const column = columnIn(table!, operation.column);
      if (table!.columns.length === 1) throw new Refused('last-column', table!.name);
      if (existing && column.original !== undefined)
        warnings.push({ code: 'drops-data', name: `${table!.name}.${column.name}` });
      dropKeysTo(ctx, table!.name, column.name, warnings);
      // Relue : `dropKeysTo` a pu la remplacer (clé vers elle-même).
      const now = tableOf(ctx, table!.name);
      const uses = (parts: string[]) => parts.some((p) => indexColumn(p)[1] === column.name);
      for (const k of now.foreignKeys)
        if (uses(k.columns)) warnings.push({ code: 'keys-dropped', name: `${now.name}.${k.name}` });
      for (const i of now.indexes)
        if (uses(i.columns)) warnings.push({ code: 'keys-dropped', name: `${now.name}.${i.name}` });
      const reads = (c: { expression: string }) => mentions(c.expression, column.name);
      for (const c of now.checks)
        if (reads(c)) warnings.push({ code: 'keys-dropped', name: `${now.name}.${c.name}` });
      replace(ctx, now, {
        ...now,
        columns: now.columns.filter((c) => c !== column),
        indexes: now.indexes.filter((i) => !uses(i.columns)),
        foreignKeys: now.foreignKeys.filter((k) => !uses(k.columns)),
        checks: now.checks.filter((c) => !reads(c)),
      });
      return;
    }
    case 'add-foreign-key': {
      const key = foreignKeyOf(ctx, table!, operation.foreignKey, warnings);
      if (existing && key.columns.some((c) => byName(table!.columns, c)?.original !== undefined))
        warnings.push({ code: 'checks-rows', name: key.name });
      replace(ctx, table!, { ...table!, foreignKeys: [...table!.foreignKeys, key] });
      return;
    }
    case 'add-index': {
      const index = indexOf(ctx, table!, operation.index);
      if (existing && index.unique) warnings.push({ code: 'checks-rows', name: index.name });
      replace(ctx, table!, { ...table!, indexes: [...table!.indexes, index] });
      return;
    }
    case 'add-check': {
      checkExpression(operation.check.expression);
      const name = itemName(ctx, operation.check.name, () =>
        suggestedName('check', table!.name, String(table!.checks.length + 1)),
      );
      if (existing) warnings.push({ code: 'checks-rows', name });
      const check = { key: newKey(), name, expression: operation.check.expression };
      replace(ctx, table!, { ...table!, checks: [...table!.checks, check] });
      return;
    }
    case 'drop-foreign-key':
    case 'drop-index':
    case 'drop-check': {
      const field = (
        {
          'drop-foreign-key': 'foreignKeys',
          'drop-index': 'indexes',
          'drop-check': 'checks',
        } as const
      )[operation.op];
      const item = byName<{ name: string }>(table![field], operation.name);
      if (!item) throw new Refused('unknown-item', `${table!.name}.${operation.name}`);
      replace(ctx, table!, { ...table!, [field]: table![field].filter((x) => x !== item) });
      return;
    }
  }
}

/** Table telle que la base la porte, noms des tables et colonnes référencées suivis. */
export function followed(base: ModelTable, tables: ModelTable[], all: ModelTable[]): ModelTable {
  return {
    ...base,
    foreignKeys: base.foreignKeys.map((k) => {
      if (k.refSchema !== base.schema) return k;
      const before = all.find((t) => t.name === k.refTable);
      const now = tables.find((t) => t.original !== undefined && t.original === k.refTable);
      if (!before || !now) return k;
      return {
        ...k,
        refTable: now.name,
        refColumns: k.refColumns.map(
          (name) => now.columns.find((c) => c.original === name)?.name ?? name,
        ),
      };
    }),
  };
}

/**
 * DuckDB : changements refusés tant qu'un index ou la clé étrangère d'une autre table dépend de
 * la table (tout sauf ajouter une colonne, une valeur par défaut ou un commentaire).
 */
export const rebuilds = (before: ModelTable, after: ModelTable) =>
  before.name !== after.name ||
  before.columns.some((b) => {
    const now = after.columns.find((c) => c.original === b.original);
    return !now || now.name !== b.name || now.type !== b.type || now.nullable !== b.nullable;
  });

/** Tables de la base que la syntaxe d'ALTER TABLE ne sait pas amener à leur nouvelle forme. */
function unsupportedTables(ctx: Context, base: ModelTable[], doomed: Set<string>): string[] {
  return ctx.tables
    .filter((t) => t.original !== undefined && !doomed.has(t.original) && !base.includes(t))
    .filter((t) => {
      const before = base.find((b) => b.original === t.original);
      if (!before) return false;
      // DuckDB ne retire pas une clé étrangère : la table visée reste comme elle est. Ni une
      // contrainte CHECK : le type d'une colonne qu'elle lit non plus.
      const pinned =
        ctx.provider === 'duckdb' &&
        ((rebuilds(before, t) &&
          ctx.tables.some(
            (o) =>
              o !== t &&
              o.foreignKeys.some((k) => k.original !== undefined && k.refTable === t.name),
          )) ||
          t.columns.some((c) => {
            const old = before.columns.find((b) => b.original === c.original);
            return (
              old &&
              old.type !== c.type &&
              before.checks.some((k) => mentions(k.expression, old.name))
            );
          }));
      return (
        pinned || alterTable(ctx.provider, followed(before, ctx.tables, base), t).warnings.length
      );
    })
    .map((t) => t.name);
}

function pass(
  provider: Provider,
  schema: string,
  base: ModelTable[],
  taken: string[],
  changes: ModelChange[],
  final: ModelTable[] | null,
  /** Tables qu'un changement retenu supprime : peu importe la forme qu'elles auraient prise. */
  doomed: Set<string>,
): AppliedModel {
  const ctx: Context = {
    provider,
    schema,
    taken,
    tables: base,
    dropped: [],
    sequences: [],
    final,
  };
  const outcomes: Record<string, Outcome> = {};
  for (const change of changes) {
    if (change.done) continue;
    // Un changement décoché est quand même essayé : ses avertissements aident à choisir.
    const { tables, dropped, sequences } = ctx;
    const warnings: Notice<WarningCode>[] = [];
    let problem: Notice<ProblemCode> | undefined;
    try {
      perform(ctx, change.operation, warnings);
      // Ce que la base ne sait pas modifier (SQLite, DuckDB…) : refusé, plutôt qu'oublié.
      if (ctx.tables !== tables) {
        const blocked = unsupportedTables(ctx, base, doomed);
        if (blocked.length) problem = { code: 'unsupported', name: blocked[0] };
      }
    } catch (refused) {
      if (!(refused instanceof Refused)) throw refused;
      problem = refused.notice;
    }
    const applied = change.on && !problem;
    if (!applied) Object.assign(ctx, { tables, dropped, sequences });
    outcomes[change.id] = { applied, problem, warnings: problem ? [] : warnings };
  }
  return {
    provider,
    base,
    tables: ctx.tables,
    dropped: ctx.dropped,
    outcomes,
    sequences: ctx.sequences,
  };
}

/**
 * Applique les changements retenus, dans l'ordre. Deux passages : une clé étrangère peut viser
 * une table créée plus loin, connue seulement une fois tout lu.
 */
export function applyChanges(
  provider: Provider,
  schema: string,
  base: ModelTable[],
  changes: ModelChange[],
  taken: string[] = [],
): AppliedModel {
  // Tables à supprimer, moins celles dont la suppression se révèle impossible.
  let doomed = new Set(
    changes.flatMap(({ on, done, operation }) =>
      on && !done && operation.op === 'drop-table'
        ? (byName(base, operation.table)?.original ?? [])
        : [],
    ),
  );
  for (;;) {
    const draft = pass(provider, schema, base, taken, changes, null, doomed);
    const model = pass(provider, schema, base, taken, changes, draft.tables, doomed);
    const gone = new Set(model.dropped.map((t) => t.original!));
    const kept = new Set([...doomed].filter((name) => gone.has(name)));
    if (kept.size === doomed.size) return model;
    doomed = kept;
  }
}

/**
 * Le changement est-il déjà dans la base ? Relu après un script arrêté en route (MySQL et Oracle
 * valident chaque instruction) : ce qui est passé n'est pas à refaire.
 */
export function isDone(provider: Provider, base: ModelTable[], operation: ModelOperation): boolean {
  const table = byName(base, operation.table);
  const sameNames = (a: string[], b: string[]) =>
    a.length === b.length && a.every((x, i) => same(x, b[i]));
  switch (operation.op) {
    case 'create-table':
      return !!table;
    case 'drop-table':
      return !table;
    case 'rename-table':
      return !table && !!byName(base, operation.to);
    case 'set-table-comment':
      return table?.comment === operation.comment;
    case 'add-column':
      return !!table && !!byName(table.columns, operation.column.name);
    case 'drop-column':
      return !!table && !byName(table.columns, operation.column);
    case 'change-column': {
      const { changes } = operation;
      const column = table && byName(table.columns, changes.name ?? operation.column);
      return (
        !!column &&
        (changes.type === undefined ||
          comparableType(changes.type) === comparableType(column.type)) &&
        (changes.nullable === undefined || changes.nullable === column.nullable) &&
        (changes.default === undefined ||
          defaultFor(provider, changes.default) === column.defaultValue.trim())
      );
    }
    case 'add-foreign-key':
      return !!table?.foreignKeys.some(
        (k) =>
          same(k.refTable, operation.foreignKey.refTable) &&
          sameNames(k.columns, operation.foreignKey.columns),
      );
    case 'add-index':
      return !!table?.indexes.some(
        (i) => i.unique === operation.index.unique && sameNames(i.columns, operation.index.columns),
      );
    case 'add-check':
      return !!table && !!operation.check.name && !!byName(table.checks, operation.check.name);
    case 'drop-foreign-key':
      return !!table && !byName(table.foreignKeys, operation.name);
    case 'drop-index':
      return !!table && !byName(table.indexes, operation.name);
    case 'drop-check':
      return !!table && !byName(table.checks, operation.name);
  }
}

/**
 * Ce qui manque encore à une table créée par un script arrêté en route : ses clés étrangères et
 * ses index, écrits après elle. À proposer en changements à part.
 */
export function leftOver(base: ModelTable[], operation: ModelOperation): ModelOperation[] {
  if (operation.op !== 'create-table') return [];
  const { table, foreignKeys, indexes } = operation;
  const rest: ModelOperation[] = [
    ...indexes.map((index) => ({ op: 'add-index' as const, table, index })),
    ...foreignKeys.map((foreignKey) => ({ op: 'add-foreign-key' as const, table, foreignKey })),
  ];
  // Le fournisseur ne compte pas ici : seuls les changements de colonnes le regardent.
  return rest.filter((o) => !isDone('postgres', base, o));
}
