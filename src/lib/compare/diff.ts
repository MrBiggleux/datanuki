// Différences entre deux instantanés de schéma (A : la source, B : la cible) : objets
// présents d'un seul côté ou modifiés, et pour une table ce qui change (colonnes, index,
// clés étrangères, contraintes CHECK, commentaires). Pur et déterministe : tout le calcul se
// fait ici, l'interface n'affiche que le résultat.

import { unwrapExpression } from '../ddl/table';
import type {
  CheckInfo,
  ColumnInfo,
  ForeignKeyInfo,
  IndexInfo,
  ObjectKind,
  SchemaSnapshot,
  SnapshotObject,
  SnapshotTable,
} from '../types';

export type DiffStatus = 'same' | 'changed' | 'only-a' | 'only-b';

export interface CompareOptions {
  /** Noms rapprochés sans tenir compte de la casse (Oracle ↔ PostgreSQL…). */
  ignoreCase: boolean;
  /** Définitions comparées sans les espaces, retours à la ligne et indentation. */
  ignoreWhitespace: boolean;
  /** Commentaires des tables et des colonnes comparés. */
  comments: boolean;
  /** Ordre des colonnes comparé. */
  columnOrder: boolean;
}

export const DEFAULT_COMPARE_OPTIONS: CompareOptions = {
  ignoreCase: false,
  ignoreWhitespace: true,
  comments: true,
  columnOrder: false,
};

export type ColumnField =
  'type' | 'nullable' | 'default' | 'autoIncrement' | 'primaryKey' | 'comment' | 'position';

export interface ColumnChange {
  name: string;
  status: Exclude<DiffStatus, 'same'>;
  a?: ColumnInfo;
  b?: ColumnInfo;
  fields: ColumnField[];
}

export type ConstraintKind = 'index' | 'foreign-key' | 'check';

export type ConstraintField =
  'name' | 'columns' | 'unique' | 'reference' | 'onDelete' | 'onUpdate' | 'expression';

export interface ConstraintChange {
  kind: ConstraintKind;
  name: string;
  status: Exclude<DiffStatus, 'same'>;
  a?: IndexInfo | ForeignKeyInfo | CheckInfo;
  b?: IndexInfo | ForeignKeyInfo | CheckInfo;
  fields: ConstraintField[];
}

export type SnapshotItem = SnapshotTable | SnapshotObject;

export interface ObjectDiff {
  /** Identité de l'objet : sorte, nom (et arguments d'une routine surchargée). */
  key: string;
  kind: ObjectKind;
  /** Nom côté A (sinon côté B). */
  name: string;
  /** Arguments d'une routine surchargée. */
  detail?: string;
  status: DiffStatus;
  a?: SnapshotItem;
  b?: SnapshotItem;
  columns: ColumnChange[];
  constraints: ConstraintChange[];
  /** Commentaire de la table ou de la vue différent. */
  comment: boolean;
  /** Définition (vue, routine, déclencheur…) différente. */
  source: boolean;
  /** Table du déclencheur différente. */
  parent: boolean;
}

export interface SchemaDiff {
  objects: ObjectDiff[];
  counts: Record<DiffStatus, number>;
}

/** Ordre d'affichage des sortes d'objets. */
export const KIND_ORDER: ObjectKind[] = [
  'table',
  'view',
  'materialized-view',
  'function',
  'procedure',
  'package',
  'trigger',
  'sequence',
  'type',
  'synonym',
  'event',
];

const isTable = (item: SnapshotItem | undefined): item is SnapshotTable =>
  !!item && 'columns' in item;

/** Liste rapprochée par une clé : paires (a, b), l'un des deux pouvant manquer. */
function pair<T>(a: T[], b: T[], key: (item: T) => string): [T | undefined, T | undefined][] {
  const byKey = new Map<string, T>();
  for (const item of b) if (!byKey.has(key(item))) byKey.set(key(item), item);
  const out: [T | undefined, T | undefined][] = [];
  const used = new Set<string>();
  for (const item of a) {
    const k = key(item);
    if (used.has(k)) continue;
    used.add(k);
    out.push([item, byKey.get(k)]);
    byKey.delete(k);
  }
  for (const item of byKey.values()) out.push([undefined, item]);
  return out;
}

const compact = (text: string) => text.replace(/\s+/g, '').toLowerCase();
/** Valeur par défaut comparable : « ((0)) » de SQL Server, casse, espaces. */
function defaultValue(value: string | null | undefined): string {
  const text = (value ?? '').trim();
  return text ? compact(unwrapExpression(text)) : '';
}

/** Type comparable : casse et espaces (« VARCHAR (40) » = « varchar(40) »). */
const typeName = (type: string) => compact(type);

/**
 * Définition comparable : fins de ligne, espaces en fin de ligne, `GO` / `/` final, le
 * schéma de l'instantané (deux schémas d'une même base) et la clause DEFINER de MySQL ;
 * avec `ignoreWhitespace`, tous les espaces.
 */
export function normalizeSource(source: string, schema: string, ignoreWhitespace: boolean) {
  let text = source.replace(/\r\n?/g, '\n');
  if (schema) {
    const escaped = schema.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    text = text.replace(
      new RegExp(`(?:"${escaped}"|\\[${escaped}\\]|\`${escaped}\`|\\b${escaped}\\b)\\s*\\.`, 'gi'),
      '§.',
    );
  }
  text = text
    .replace(/\bDEFINER\s*=\s*(?:`[^`]*`|'[^']*'|\S+?)@(?:`[^`]*`|'[^']*'|\S+)\s*/gi, '')
    .replace(/\n\s*(?:GO|\/)\s*$/i, '')
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .trim();
  return ignoreWhitespace ? text.replace(/\s+/g, ' ') : text;
}

function columnChanges(
  a: ColumnInfo[],
  b: ColumnInfo[],
  options: CompareOptions,
  fold: (s: string) => string,
): ColumnChange[] {
  const out: ColumnChange[] = [];
  const position = new Map(b.map((c, i) => [fold(c.name), i]));
  const commonA = a.filter((c) => position.has(fold(c.name))).map((c) => fold(c.name));
  const commonB = b.filter((c) => commonA.includes(fold(c.name))).map((c) => fold(c.name));
  for (const [ca, cb] of pair(a, b, (c) => fold(c.name))) {
    if (!ca || !cb) {
      out.push({
        name: (ca ?? cb)!.name,
        status: ca ? 'only-a' : 'only-b',
        a: ca,
        b: cb,
        fields: [],
      });
      continue;
    }
    const fields: ColumnField[] = [];
    if (typeName(ca.dataType) !== typeName(cb.dataType)) fields.push('type');
    if (ca.nullable !== cb.nullable) fields.push('nullable');
    if (
      defaultValue(ca.default) !== defaultValue(cb.default) ||
      defaultValue(ca.onUpdate) !== defaultValue(cb.onUpdate)
    )
      fields.push('default');
    if (!!ca.autoIncrement !== !!cb.autoIncrement) fields.push('autoIncrement');
    if (ca.primaryKey !== cb.primaryKey) fields.push('primaryKey');
    if (options.comments && (ca.comment ?? '').trim() !== (cb.comment ?? '').trim())
      fields.push('comment');
    if (options.columnOrder && commonA.indexOf(fold(ca.name)) !== commonB.indexOf(fold(cb.name)))
      fields.push('position');
    if (fields.length) out.push({ name: ca.name, status: 'changed', a: ca, b: cb, fields });
  }
  return out;
}

/**
 * Index, clés ou contraintes rapprochés par leur nom, puis (noms générés différents d'une
 * base à l'autre) par leur définition : un même objet sous un autre nom est « renommé ».
 */
function constraintChanges<T extends IndexInfo | ForeignKeyInfo | CheckInfo>(
  kind: ConstraintKind,
  a: T[],
  b: T[],
  signature: (item: T, side: 0 | 1) => string,
  fields: (x: T, y: T) => ConstraintField[],
  fold: (s: string) => string,
): ConstraintChange[] {
  const out: ConstraintChange[] = [];
  const pairs = pair(a, b, (x) => fold(x.name));
  const onlyA = pairs.filter(([x, y]) => x && !y).map(([x]) => x!);
  const onlyB = pairs.filter(([x, y]) => !x && y).map(([, y]) => y!);
  for (const [x, y] of pairs) {
    if (!x || !y) continue;
    const changed = fields(x, y);
    if (changed.length)
      out.push({ kind, name: x.name, status: 'changed', a: x, b: y, fields: changed });
  }
  const bySignature = new Map<string, T>();
  for (const y of onlyB) if (!bySignature.has(signature(y, 1))) bySignature.set(signature(y, 1), y);
  for (const x of onlyA) {
    const y = bySignature.get(signature(x, 0));
    if (y) {
      bySignature.delete(signature(x, 0));
      out.push({ kind, name: x.name, status: 'changed', a: x, b: y, fields: ['name'] });
    } else out.push({ kind, name: x.name, status: 'only-a', a: x, fields: [] });
  }
  for (const y of bySignature.values())
    out.push({ kind, name: y.name, status: 'only-b', b: y, fields: [] });
  return out;
}

function tableConstraints(
  a: SnapshotTable,
  b: SnapshotTable,
  schemas: [string, string],
  fold: (s: string) => string,
): ConstraintChange[] {
  if (!a.design || !b.design) return [];
  const cols = (list: string[]) => list.map((c) => compact(fold(c))).join(',');
  // Référence d'une clé : le schéma de l'instantané compte comme « le même schéma ».
  const reference = (k: ForeignKeyInfo, own: string) =>
    `${fold(k.refSchema) === fold(own) ? '' : fold(k.refSchema)}.${fold(k.refTable)}(${cols(k.refColumns)})`;
  const indexes = constraintChanges<IndexInfo>(
    'index',
    a.design.indexes,
    b.design.indexes,
    (i) => `${i.unique}|${cols(i.columns)}`,
    (x, y) => [
      ...(cols(x.columns) !== cols(y.columns) ? (['columns'] as const) : []),
      ...(x.unique !== y.unique ? (['unique'] as const) : []),
    ],
    fold,
  );
  const foreignKeys = constraintChanges<ForeignKeyInfo>(
    'foreign-key',
    a.design.foreignKeys,
    b.design.foreignKeys,
    (k, side) => `${cols(k.columns)}>${reference(k, schemas[side])}`,
    (x, y) => [
      ...(cols(x.columns) !== cols(y.columns) ? (['columns'] as const) : []),
      ...(reference(x, schemas[0]) !== reference(y, schemas[1]) ? (['reference'] as const) : []),
      ...(x.onDelete !== y.onDelete ? (['onDelete'] as const) : []),
      ...(x.onUpdate !== y.onUpdate ? (['onUpdate'] as const) : []),
    ],
    fold,
  );
  const expression = (c: CheckInfo) => compact(unwrapExpression(c.expression));
  const checks = constraintChanges<CheckInfo>(
    'check',
    a.design.checks,
    b.design.checks,
    expression,
    (x, y) => (expression(x) !== expression(y) ? ['expression'] : []),
    fold,
  );
  return [...indexes, ...foreignKeys, ...checks];
}

/** Clé d'un objet : sorte, nom, et arguments d'une routine (PostgreSQL : surcharges). */
function objectKey(item: SnapshotItem, fold: (s: string) => string): string {
  const detail = 'detail' in item && item.detail ? `|${compact(item.detail)}` : '';
  return `${item.kind}|${fold(item.name)}${detail}`;
}

/** Compare deux instantanés : A est la référence, B la base à comparer (ou à mettre à jour). */
export function diffSchemas(
  a: SchemaSnapshot,
  b: SchemaSnapshot,
  options: CompareOptions = DEFAULT_COMPARE_OPTIONS,
): SchemaDiff {
  const fold = options.ignoreCase ? (s: string) => s.toLowerCase() : (s: string) => s;
  const items = (s: SchemaSnapshot): SnapshotItem[] => [...s.tables, ...s.objects];
  const source = (item: SnapshotItem | undefined, schema: string) =>
    item?.source === undefined
      ? undefined
      : normalizeSource(item.source, schema, options.ignoreWhitespace);
  const objects: ObjectDiff[] = pair(items(a), items(b), (x) => objectKey(x, fold)).map(
    ([x, y]) => {
      const item = (x ?? y)!;
      const diff: ObjectDiff = {
        key: objectKey(item, fold),
        kind: item.kind,
        name: item.name,
        ...('detail' in item && item.detail ? { detail: item.detail } : {}),
        status: x && y ? 'same' : x ? 'only-a' : 'only-b',
        a: x,
        b: y,
        columns: [],
        constraints: [],
        comment: false,
        source: false,
        parent: false,
      };
      if (!x || !y) return diff;
      if (isTable(x) && isTable(y)) {
        diff.columns = columnChanges(x.columns, y.columns, options, fold);
        diff.constraints = tableConstraints(x, y, [a.schema, b.schema], fold);
        diff.comment = options.comments && (x.comment ?? '').trim() !== (y.comment ?? '').trim();
      }
      // Définition absente d'un côté (illisible) : rien n'est conclu.
      const [sa, sb] = [source(x, a.schema), source(y, b.schema)];
      diff.source = sa !== undefined && sb !== undefined && sa !== sb;
      const parent = (i: SnapshotItem) => ('parent' in i && i.parent ? fold(i.parent) : '');
      diff.parent = parent(x) !== parent(y);
      if (
        diff.columns.length ||
        diff.constraints.length ||
        diff.comment ||
        diff.source ||
        diff.parent
      )
        diff.status = 'changed';
      return diff;
    },
  );
  const rank = (kind: ObjectKind) => {
    const i = KIND_ORDER.indexOf(kind);
    return i < 0 ? KIND_ORDER.length : i;
  };
  objects.sort(
    (x, y) =>
      rank(x.kind) - rank(y.kind) ||
      x.name.localeCompare(y.name, undefined, { sensitivity: 'base' }) ||
      (x.detail ?? '').localeCompare(y.detail ?? ''),
  );
  const counts: Record<DiffStatus, number> = { same: 0, changed: 0, 'only-a': 0, 'only-b': 0 };
  for (const o of objects) counts[o.status]++;
  return { objects, counts };
}

/** Colonnes communes aux deux tables (dans l'ordre de A), pour comparer leurs données. */
export function commonColumns(a: SnapshotTable, b: SnapshotTable, ignoreCase: boolean) {
  const fold = ignoreCase ? (s: string) => s.toLowerCase() : (s: string) => s;
  const inB = new Map(b.columns.map((c) => [fold(c.name), c]));
  return a.columns
    .filter((c) => inB.has(fold(c.name)))
    .map((c) => ({ a: c, b: inB.get(fold(c.name))! }));
}
