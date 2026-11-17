// Script qui met la base B à l'image de A, d'après leurs différences (`diffSchemas`), pour
// deux bases du même type : tables créées ou modifiées par `lib/ddl` (ALTER TABLE minimal,
// seulement ce qui diffère), vues et routines reprises de A, suppressions sur demande.
// Le schéma de A cité dans ses définitions devient celui de B.

import {
  alterTable,
  draftColumns,
  draftDesign,
  newKey,
  type CheckDraft,
  type ColumnDraft,
  type DdlWarning,
  type ForeignKeyDraft,
  type IndexDraft,
  type TableDraft,
} from '../ddl/table';
import { creationStatements } from '../ddl/script';
import { dropObject, dropTables } from '../ddl/drop';
import { quoteIdent } from '../sql/ident';
import type {
  CheckInfo,
  ForeignKeyInfo,
  IndexInfo,
  ObjectKind,
  Provider,
  Relation,
  SchemaSnapshot,
  SnapshotObject,
  SnapshotTable,
} from '../types';
import {
  DEFAULT_COMPARE_OPTIONS,
  type ColumnField,
  type CompareOptions,
  type ConstraintChange,
  type ObjectDiff,
  type SchemaDiff,
  type SnapshotItem,
} from './diff';

export interface SyncOptions {
  /** Objets à reprendre (clés de `ObjectDiff`) ; tous ceux qui diffèrent sinon. */
  keys?: Set<string>;
  /** Supprimer de B ce qui n'existe que dans B (objets, colonnes, index, contraintes). */
  drop: boolean;
  compare?: CompareOptions;
}

/** Instruction du script ; `block` : bloc PL/SQL d'Oracle (terminé par `/`). */
export interface ScriptStatement {
  sql: string;
  /** Objet concerné (clé de `ObjectDiff`). */
  key: string;
  block?: boolean;
}

/** Ce que le script ne fait pas (à faire à la main), par objet. */
export interface SyncWarning {
  key: string;
  name: string;
  kind: DdlWarning | 'no-source' | 'manual';
}

export interface SyncScript {
  statements: ScriptStatement[];
  warnings: SyncWarning[];
}

const isTable = (item: SnapshotItem | undefined): item is SnapshotTable =>
  !!item && 'columns' in item;

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Le schéma `from` cité dans une définition (qualifiant un nom) devient `to`. */
export function retarget(provider: Provider, source: string, from: string, to: string) {
  if (!from || from === to) return source;
  const e = escape(from);
  return source.replace(
    new RegExp(`(?:"${e}"|\\[${e}\\]|\`${e}\`|\\b${e}\\b)(\\s*)\\.`, 'gi'),
    (_m, space: string) => `${quoteIdent(provider, to)}${space}.`,
  );
}

/** Définition sans son séparateur final (`;`, `/` d'Oracle, `GO`) ni clause DEFINER de MySQL. */
function bare(provider: Provider, source: string) {
  let text = source.trim().replace(/(\n\s*(\/|GO))+\s*$/i, '');
  // SQLite, MySQL (CREATE TRIGGER … END;) : le `;` final appartient au séparateur.
  text = text.replace(/;\s*$/, '').trim();
  if (provider === 'mysql' || provider === 'mariadb')
    text = text.replace(/\s+DEFINER\s*=\s*(?:`[^`]*`|'[^']*'|\S+?)@(?:`[^`]*`|'[^']*'|\S+)/i, '');
  return text;
}

/**
 * Instructions qui créent l'objet de A dans B, ou le remplacent s'il y existe déjà
 * (`exists`) : CREATE OR ALTER de SQL Server, CREATE OR REPLACE, sinon DROP puis CREATE.
 * Un package Oracle donne deux blocs (spécification et corps).
 */
function replaceStatements(
  provider: Provider,
  schema: string,
  item: SnapshotItem,
  source: string,
  exists: boolean,
): { sql: string; block?: boolean }[] | null {
  if (provider === 'oracle' && /^\s*CREATE\s+OR\s+REPLACE\s+(?!.*\bVIEW\b)/i.test(source)) {
    // Code PL/SQL : un bloc par partie, chacun terminé par `/`.
    return source
      .split(/\n\s*\/\s*(?:\n|$)/)
      .map((part) => part.trim())
      .filter(Boolean)
      .map((sql) => ({ sql, block: true }));
  }
  const text = bare(provider, source);
  if (!exists) return [{ sql: text }];
  if (/^\s*CREATE\s+OR\s+(REPLACE|ALTER)\b/i.test(text)) return [{ sql: text }];
  if (
    provider === 'sql-server' &&
    /^\s*CREATE\s+(PROC|PROCEDURE|FUNCTION|TRIGGER|VIEW)\b/i.test(text)
  )
    return [{ sql: text.replace(/^\s*CREATE\b/i, 'CREATE OR ALTER') }];
  if ((provider === 'mysql' || provider === 'mariadb') && item.kind === 'view')
    return [{ sql: text.replace(/^\s*CREATE\b/i, 'CREATE OR REPLACE') }];
  if (item.kind === 'sequence' || item.kind === 'type' || item.kind === 'synonym') return null;
  const drop = dropObject(provider, schema, item as SnapshotObject);
  return drop ? [{ sql: drop }, { sql: text }] : null;
}

/** Brouillon d'une table de l'instantané, dans le schéma `schema`. */
function draftOf(table: SnapshotTable, schema: string, from: string): TableDraft {
  const design = draftDesign(table.design ?? { indexes: [], foreignKeys: [], checks: [] });
  return {
    schema,
    name: table.name,
    comment: table.comment ?? '',
    columns: draftColumns(table.columns),
    ...design,
    foreignKeys: design.foreignKeys.map((k) => ({
      ...k,
      refSchema: k.refSchema === from ? schema : k.refSchema,
    })),
  };
}

/**
 * Table de B modifiée pour ressembler à celle de A : seuls les champs que la comparaison
 * signale changent (les écritures différentes d'un même type restent celles de B).
 */
function targetDraft(
  diff: ObjectDiff,
  a: SnapshotTable,
  b: SnapshotTable,
  schemas: [string, string],
  options: SyncOptions,
  compare: CompareOptions,
): { before: TableDraft; after: TableDraft } {
  const before = draftOf(b, schemas[1], schemas[1]);
  const fold = compare.ignoreCase ? (s: string) => s.toLowerCase() : (s: string) => s;
  const fromA = draftOf(a, schemas[1], schemas[0]);
  const columnsB = new Map(before.columns.map((c) => [fold(c.name), c]));
  const columns: ColumnDraft[] = [];
  for (const ca of fromA.columns) {
    const cb = columnsB.get(fold(ca.name));
    if (!cb) {
      columns.push({ ...ca, key: newKey(), original: undefined });
      continue;
    }
    columnsB.delete(fold(ca.name));
    const change = diff.columns.find((c) => fold(c.name) === fold(ca.name));
    const has = (field: ColumnField) => !!change?.fields.includes(field);
    columns.push({
      ...cb,
      type: has('type') ? ca.type : cb.type,
      nullable: has('nullable') ? ca.nullable : cb.nullable,
      defaultValue: has('default') ? ca.defaultValue : cb.defaultValue,
      onUpdate: has('default') ? ca.onUpdate : cb.onUpdate,
      primaryKey: has('primaryKey') ? ca.primaryKey : cb.primaryKey,
      autoIncrement: has('autoIncrement') ? ca.autoIncrement : cb.autoIncrement,
      comment: has('comment') ? ca.comment : cb.comment,
    });
  }
  // Colonnes de B seulement : gardées (à la fin), sauf suppression demandée.
  if (!options.drop) columns.push(...columnsB.values());

  const constraints = <T extends IndexDraft | ForeignKeyDraft | CheckDraft>(
    kind: ConstraintChange['kind'],
    current: T[],
    wanted: T[],
  ): T[] => {
    const changes = diff.constraints.filter((c) => c.kind === kind);
    const out: T[] = [];
    for (const item of current) {
      const change = changes.find((c) => c.b && fold(c.b.name) === fold(item.name));
      if (!change) {
        out.push(item);
        continue;
      }
      if (change.status === 'only-b') {
        if (!options.drop) out.push(item);
        continue;
      }
      // Modifié (ou renommé) : définition de A, reconnue comme la même par `alterTable`.
      const source = wanted.find((w) => change.a && fold(w.name) === fold(change.a.name));
      out.push(source ? { ...source, key: item.key, original: item.original } : item);
    }
    for (const change of changes.filter((c) => c.status === 'only-a')) {
      const source = wanted.find((w) => fold(w.name) === fold(change.a!.name));
      if (source) out.push({ ...source, key: newKey(), original: undefined });
    }
    return out;
  };
  const after: TableDraft = {
    ...before,
    comment: diff.comment ? fromA.comment : before.comment,
    columns,
    indexes: constraints('index', before.indexes ?? [], fromA.indexes ?? []),
    foreignKeys: constraints('foreign-key', before.foreignKeys ?? [], fromA.foreignKeys ?? []),
    checks: constraints('check', before.checks ?? [], fromA.checks ?? []),
  };
  return { before, after };
}

const RANK: ObjectKind[] = [
  'sequence',
  'type',
  'table',
  'view',
  'materialized-view',
  'function',
  'procedure',
  'package',
  'synonym',
  'trigger',
  'event',
];
const rank = (kind: ObjectKind) => {
  const i = RANK.indexOf(kind);
  return i < 0 ? RANK.length : i;
};

/**
 * Script qui met B à l'image de A, ou `null` pour deux bases de types différents. Ordre :
 * suppressions (objets, puis tables), séquences et types, nouvelles tables (clés étrangères
 * ensuite), tables modifiées, vues, routines, déclencheurs.
 */
export function syncScript(
  diff: SchemaDiff,
  a: SchemaSnapshot,
  b: SchemaSnapshot,
  options: SyncOptions,
): SyncScript | null {
  if (a.provider !== b.provider) return null;
  const provider = b.provider;
  const compare = options.compare ?? DEFAULT_COMPARE_OPTIONS;
  const schemas: [string, string] = [a.schema, b.schema];
  const statements: ScriptStatement[] = [];
  const warnings: SyncWarning[] = [];
  const chosen = diff.objects.filter(
    (o) => o.status !== 'same' && (!options.keys || options.keys.has(o.key)),
  );
  const ordered = [...chosen].sort((x, y) => rank(x.kind) - rank(y.kind));
  const push = (key: string, list: { sql: string; block?: boolean }[]) =>
    statements.push(...list.map((s) => ({ ...s, key })));

  // 1. Suppressions : objets programmables d'abord (ils dépendent des tables), puis tables.
  if (options.drop) {
    for (const o of [...ordered].reverse().filter((o) => o.status === 'only-b' && !isTable(o.b))) {
      const sql = dropObject(provider, b.schema, o.b! as SnapshotObject);
      if (sql) push(o.key, [{ sql }]);
    }
    const tables = ordered.filter((o) => o.status === 'only-b' && o.kind === 'table');
    if (tables.length) {
      const relations: Relation[] = b.tables.flatMap((t) =>
        (t.design?.foreignKeys ?? []).map((k: ForeignKeyInfo) => ({
          name: k.name,
          schema: b.schema,
          table: t.name,
          columns: k.columns,
          refSchema: k.refSchema,
          refTable: k.refTable,
          refColumns: k.refColumns,
        })),
      );
      const objects = tables.map((o) => ({ schema: b.schema, name: o.name }));
      for (const sql of dropTables(provider, objects, relations))
        push(tables.find((t) => sql.includes(quoteIdent(provider, t.name)))?.key ?? tables[0].key, [
          { sql },
        ]);
    }
  }

  const programmable = (o: ObjectDiff) => {
    const item = o.a!;
    if (o.status === 'changed' && !o.source && !o.parent) return;
    if (item.source === undefined) {
      warnings.push({ key: o.key, name: o.name, kind: 'no-source' });
      return;
    }
    const source = retarget(provider, item.source, a.schema, b.schema);
    const list = replaceStatements(provider, b.schema, item, source, o.status === 'changed');
    if (list) push(o.key, list);
    else warnings.push({ key: o.key, name: o.name, kind: 'manual' });
  };

  // 2. Séquences et types nouveaux (des tables peuvent s'en servir).
  for (const o of ordered.filter(
    (o) => (o.kind === 'sequence' || o.kind === 'type') && o.status !== 'only-b',
  ))
    programmable(o);

  // 3. Nouvelles tables : créées ensemble (clés étrangères après, ou tables dans l'ordre de
  // leurs dépendances), dans le schéma de B.
  const created = ordered.filter((o) => o.status === 'only-a' && o.kind === 'table');
  if (created.length) {
    const tables = created.map((o) => {
      const draft = draftOf(o.a as SnapshotTable, b.schema, a.schema);
      const table = o.a as SnapshotTable;
      return {
        schema: b.schema,
        name: table.name,
        columns: table.columns,
        design: {
          indexes: (table.design?.indexes ?? []) as IndexInfo[],
          checks: (table.design?.checks ?? []) as CheckInfo[],
          foreignKeys: (draft.foreignKeys ?? []).map((k) => ({
            name: k.name,
            columns: k.columns,
            refSchema: k.refSchema,
            refTable: k.refTable,
            refColumns: k.refColumns,
            onDelete: k.onDelete,
            onUpdate: k.onUpdate,
          })),
        },
      };
    });
    for (const sql of creationStatements(provider, tables, [])) {
      const owner = created.find((o) => sql.includes(quoteIdent(provider, o.name)));
      push(owner?.key ?? created[0].key, [{ sql }]);
    }
    // Commentaires : `creationStatements` les écrit déjà avec la table.
  }

  // 4. Tables modifiées : ALTER TABLE de ce qui diffère.
  for (const o of ordered.filter((o) => o.status === 'changed' && o.kind === 'table')) {
    if (!isTable(o.a) || !isTable(o.b)) continue;
    const { before, after } = targetDraft(o, o.a, o.b, schemas, options, compare);
    const result = alterTable(provider, before, after);
    push(
      o.key,
      result.statements.map((sql) => ({ sql })),
    );
    for (const kind of result.warnings) warnings.push({ key: o.key, name: o.name, kind });
  }

  // 5. Vues, routines, packages, déclencheurs… (dans l'ordre de leurs dépendances).
  for (const o of ordered.filter(
    (o) =>
      o.status !== 'only-b' && o.kind !== 'table' && o.kind !== 'sequence' && o.kind !== 'type',
  ))
    programmable(o);

  return { statements, warnings };
}

/** Texte du script : `;` entre les instructions, `GO` pour SQL Server, `/` après un bloc PL/SQL. */
export function scriptText(provider: Provider, statements: ScriptStatement[], header = '') {
  const body = statements
    .map((s) =>
      provider === 'sql-server' ? `${s.sql};\nGO\n` : s.block ? `${s.sql}\n/\n` : `${s.sql};\n`,
    )
    .join('\n');
  return header ? `${header}\n\n${body}` : body;
}
