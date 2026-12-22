// Copie d'une table ou d'un résultat vers une autre connexion (issue #16) : type de chaque
// colonne dans la base cible, script de création (`lib/ddl`), colonnes rapprochées par leur
// nom pour une table existante, ordre des tables selon leurs clés étrangères. Module sans
// état, testé (tableCopy.test.ts) ; la lecture et l'écriture des lignes sont dans le moteur
// (`copy.rs`), l'enchaînement dans `lib/tableCopyActions.ts`.

import { autoMapping } from './dataImport';
import {
  alterTable,
  createStatements,
  newKey,
  REFERENTIAL_ACTIONS,
  suggestedName,
  unwrapExpression,
  type ColumnDraft,
  type ForeignKeyDraft,
  type IndexDraft,
  type TableDraft,
} from './ddl/table';
import { sqlString } from './ddl/comment';
import { qualifiedName, quoteIdent } from './sql/ident';
import {
  needsPassword,
  type ColumnInfo,
  type ColumnMeta,
  type CopyColumn,
  type CopyKind,
  type Provider,
  type SavedConnection,
  type TableDesign,
  type ValueKind,
} from './types';

/* ── Types ───────────────────────────────────────────────────────────────── */

/** Type d'une colonne indépendant de la base. */
export type NeutralType =
  | { kind: 'int'; bits: 16 | 32 | 64 }
  /** Sans précision : un décimal exact dont on ne connaît pas la taille. */
  | { kind: 'decimal'; precision?: number; scale?: number }
  | { kind: 'float'; bits: 32 | 64 }
  | { kind: 'bool' }
  /** Sans longueur : un texte long. */
  | { kind: 'text'; length?: number; fixed?: boolean }
  | { kind: 'date' }
  | { kind: 'time' }
  | { kind: 'timestamp'; precision?: number; zoned?: boolean }
  | { kind: 'uuid' }
  | { kind: 'json' }
  | { kind: 'binary'; length?: number };

const isMysql = (p: Provider) => p === 'mysql' || p === 'mariadb';
/** Bases dont les types s'écrivent de la même façon. */
export const sameDialect = (a: Provider, b: Provider) => a === b || (isMysql(a) && isMysql(b));

const FALLBACK: Record<ValueKind, NeutralType> = {
  number: { kind: 'decimal' },
  text: { kind: 'text' },
  bool: { kind: 'bool' },
  date: { kind: 'timestamp' },
  binary: { kind: 'binary' },
  json: { kind: 'json' },
  other: { kind: 'text' },
};

/**
 * Type neutre d'un type de colonne (catalogue ou résultat) ; `null` s'il n'est pas reconnu
 * (type défini par l'utilisateur, géométrie, intervalle, tableau…).
 */
export function neutralType(provider: Provider, dataType: string): NeutralType | null {
  const text = dataType.trim().toLowerCase();
  // « numeric(10, 2) », « timestamp(3) with time zone », « varchar2(20 char) ».
  const m = /^([a-z_][\w ]*)(?:\(([^)]*)\)([a-z ]*))?$/.exec(text);
  if (!m) return null;
  const name = `${m[1].trim()} ${m[3]?.trim() ?? ''}`.trim();
  const args = (m[2] ?? '').split(',').map((a) => parseInt(a, 10));
  const [a, b] = args.map((n) => (Number.isFinite(n) ? n : undefined));
  const base = name.replace(/ (unsigned|signed|zerofill)\b/g, '');
  const unsigned = name !== base;
  switch (base) {
    case 'bool':
    case 'boolean':
    case 'bitn':
      return { kind: 'bool' };
    case 'bit':
      return (a ?? 1) > 1 ? null : { kind: 'bool' };
    case 'tinyint':
      if (isMysql(provider) && a === 1) return { kind: 'bool' };
      return { kind: 'int', bits: 16 };
    case 'int1':
    case 'int2':
    case 'smallint':
    case 'smallserial':
    case 'year':
    case 'utinyint':
      return { kind: 'int', bits: unsigned ? 32 : 16 };
    case 'mediumint':
    case 'int3':
    case 'int4':
    case 'serial':
    case 'usmallint':
      return { kind: 'int', bits: 32 };
    case 'int':
    case 'integer':
      // SQLite : tout entier tient sur 64 bits.
      return { kind: 'int', bits: provider === 'sqlite' || unsigned ? 64 : 32 };
    case 'bigint':
      return unsigned ? { kind: 'decimal', precision: 20, scale: 0 } : { kind: 'int', bits: 64 };
    case 'int8':
      return { kind: 'int', bits: 64 };
    case 'bigserial':
    case 'intn':
    case 'uinteger':
      return { kind: 'int', bits: 64 };
    case 'hugeint':
    case 'uhugeint':
    case 'ubigint':
      return { kind: 'decimal', precision: 38, scale: 0 };
    case 'number': {
      if (a === undefined) return { kind: 'decimal' };
      const scale = b ?? 0;
      if (scale < 0 || scale > a) return { kind: 'decimal' };
      if (scale > 0) return { kind: 'decimal', precision: a, scale };
      if (a <= 4) return { kind: 'int', bits: 16 };
      if (a <= 9) return { kind: 'int', bits: 32 };
      return a <= 18 ? { kind: 'int', bits: 64 } : { kind: 'decimal', precision: a, scale: 0 };
    }
    case 'decimal':
    case 'numeric':
    case 'dec':
    case 'decimaln':
    case 'numericn':
      return a === undefined
        ? { kind: 'decimal' }
        : { kind: 'decimal', precision: a, scale: b ?? 0 };
    case 'money':
      return provider === 'postgres' ? null : { kind: 'decimal', precision: 19, scale: 4 };
    case 'smallmoney':
    case 'money4':
      return { kind: 'decimal', precision: 10, scale: 4 };
    case 'currency':
      return { kind: 'decimal' };
    case 'real':
    case 'float4':
    case 'binary_float':
      return { kind: 'float', bits: provider === 'sqlite' ? 64 : 32 };
    case 'float':
      return { kind: 'float', bits: isMysql(provider) || provider === 'duckdb' ? 32 : 64 };
    case 'double':
    case 'double precision':
    case 'float8':
    case 'floatn':
    case 'percent':
    case 'binary_double':
      return { kind: 'float', bits: 64 };
    case 'char':
    case 'character':
    case 'nchar':
    case 'bpchar':
    case 'bigchar':
      return { kind: 'text', length: a, fixed: a !== undefined };
    case 'varchar':
    case 'character varying':
    case 'varchar2':
    case 'nvarchar':
    case 'nvarchar2':
    case 'bigvarchar':
    case 'name':
    case 'string':
    case 'rowid':
    case 'urowid':
      return { kind: 'text', length: a };
    case 'text':
    case 'tinytext':
    case 'mediumtext':
    case 'longtext':
    case 'ntext':
    case 'clob':
    case 'nclob':
    case 'long':
    case 'xml':
    case 'xmltype':
    case 'citext':
      return { kind: 'text' };
    case 'date':
    case 'daten':
      // La DATE d'Oracle porte une heure.
      return provider === 'oracle' ? { kind: 'timestamp', precision: 0 } : { kind: 'date' };
    case 'time':
    case 'timen':
    case 'time without time zone':
      return { kind: 'time' };
    case 'datetime':
    case 'datetimen':
      if (provider === 'sql-server') return { kind: 'timestamp', precision: 3 };
      return { kind: 'timestamp', precision: isMysql(provider) ? (a ?? 0) : a };
    case 'datetime2':
    case 'timestamp without time zone':
    case 'timestamp_ns':
      return { kind: 'timestamp', precision: a };
    case 'smalldatetime':
    case 'datetime4':
    case 'timestamp_s':
      return { kind: 'timestamp', precision: 0 };
    case 'timestamp':
      // SQL Server : compteur de version de la ligne, pas une date.
      if (provider === 'sql-server') return { kind: 'binary', length: 8 };
      return { kind: 'timestamp', precision: isMysql(provider) ? (a ?? 0) : a };
    case 'rowversion':
      return { kind: 'binary', length: 8 };
    case 'timestamptz':
    case 'timestamp with time zone':
    case 'timestamp with local time zone':
    case 'datetimeoffset':
    case 'datetimeoffsetn':
      return { kind: 'timestamp', precision: a, zoned: true };
    case 'uuid':
    case 'uniqueidentifier':
    case 'guid':
      return { kind: 'uuid' };
    case 'json':
    case 'jsonb':
      return { kind: 'json' };
    case 'bytea':
    case 'blob':
    case 'tinyblob':
    case 'mediumblob':
    case 'longblob':
    case 'image':
    case 'long raw':
    case 'bfile':
      return { kind: 'binary' };
    case 'raw':
    case 'binary':
    case 'varbinary':
    case 'bigbinary':
    case 'bigvarbin':
      return { kind: 'binary', length: a };
    default:
      return null;
  }
}

/** Textes plus longs : colonne de texte long (lignes de MySQL limitées à 64 Ko en tout). */
const MYSQL_VARCHAR_MAX = 1000;

/**
 * Écriture d'un type neutre dans la base cible. `keyed` : colonne d'une clé primaire ou
 * unique, qui doit garder une longueur bornée là où un texte long ne s'indexe pas.
 */
export function renderType(provider: Provider, type: NeutralType, keyed = false): string {
  const mysqlLike = isMysql(provider);
  /** Précision des secondes, bornée à ce que la base accepte. */
  const seconds = (max: number, usual: number) => {
    if (type.kind !== 'timestamp' || type.precision === undefined) return '';
    const p = Math.min(type.precision, max);
    return p === usual ? '' : `(${p})`;
  };
  switch (type.kind) {
    case 'int':
      if (provider === 'sqlite') return 'INTEGER';
      if (provider === 'oracle')
        return `NUMBER(${type.bits === 16 ? 5 : type.bits === 32 ? 10 : 19})`;
      if (provider === 'postgres' || provider === 'duckdb')
        return type.bits === 16 ? 'smallint' : type.bits === 32 ? 'integer' : 'bigint';
      return type.bits === 16 ? 'smallint' : type.bits === 32 ? 'int' : 'bigint';
    case 'decimal': {
      const name = { oracle: 'NUMBER', postgres: 'numeric', sqlite: 'NUMERIC' }[
        provider as 'oracle'
      ];
      // Sans précision : illimité là où c'est possible, sinon de la place des deux côtés.
      if (type.precision === undefined) return name ?? 'decimal(38,10)';
      const most = mysqlLike ? 65 : provider === 'postgres' ? 1000 : 38;
      if (type.precision > most) return name ?? 'decimal(38,10)';
      return `${name ?? 'decimal'}(${type.precision},${type.scale ?? 0})`;
    }
    case 'float':
      if (provider === 'sqlite') return 'REAL';
      if (provider === 'oracle') return type.bits === 32 ? 'BINARY_FLOAT' : 'BINARY_DOUBLE';
      if (provider === 'postgres' || provider === 'duckdb')
        return type.bits === 32 ? 'real' : 'double precision';
      if (provider === 'sql-server') return type.bits === 32 ? 'real' : 'float';
      return type.bits === 32 ? 'float' : 'double';
    case 'bool':
      if (provider === 'oracle') return 'NUMBER(1)';
      if (provider === 'sql-server') return 'bit';
      if (mysqlLike) return 'tinyint(1)';
      return provider === 'sqlite' ? 'BOOLEAN' : 'boolean';
    case 'text': {
      const { length, fixed } = type;
      if (provider === 'sqlite') return 'TEXT';
      if (provider === 'duckdb') return 'varchar';
      if (provider === 'postgres')
        return length === undefined ? 'text' : `${fixed ? 'char' : 'varchar'}(${length})`;
      if (provider === 'oracle') {
        const word = fixed && length! <= 2000 ? 'CHAR' : 'VARCHAR2';
        if (length !== undefined && length <= 4000) return `${word}(${length} CHAR)`;
        return keyed ? 'VARCHAR2(1000 CHAR)' : 'CLOB';
      }
      if (provider === 'sql-server') {
        if (keyed && (length === undefined || length > 450)) return 'nvarchar(450)';
        if (length === undefined || length > 4000) return 'nvarchar(max)';
        return `${fixed ? 'nchar' : 'nvarchar'}(${length})`;
      }
      if (keyed && (length === undefined || length > 768)) return 'varchar(255)';
      if (length === undefined || length > MYSQL_VARCHAR_MAX) return 'longtext';
      return `${fixed && length <= 255 ? 'char' : 'varchar'}(${length})`;
    }
    case 'date':
      return provider === 'oracle' || provider === 'sqlite' ? 'DATE' : 'date';
    case 'time':
      // Oracle n'a pas d'heure seule.
      if (provider === 'oracle') return 'VARCHAR2(20)';
      if (provider === 'sqlite') return 'TIME';
      return mysqlLike ? 'time(6)' : 'time';
    case 'timestamp':
      switch (provider) {
        case 'postgres':
          return `${type.zoned ? 'timestamptz' : 'timestamp'}${seconds(6, 6)}`;
        case 'duckdb':
          return type.zoned ? 'timestamptz' : 'timestamp';
        case 'sqlite':
          return 'DATETIME';
        case 'sql-server':
          return `${type.zoned ? 'datetimeoffset' : 'datetime2'}${seconds(7, 7)}`;
        case 'oracle':
          if (type.precision === 0 && !type.zoned) return 'DATE';
          return `TIMESTAMP${seconds(9, 6)}${type.zoned ? ' WITH TIME ZONE' : ''}`;
        default:
          // Sans précision, MySQL perdrait les décimales de seconde.
          return `datetime${type.precision === undefined ? '(6)' : seconds(6, 0)}`;
      }
    case 'uuid':
      if (provider === 'postgres' || provider === 'duckdb') return 'uuid';
      if (provider === 'sql-server') return 'uniqueidentifier';
      if (provider === 'oracle') return 'VARCHAR2(36)';
      return provider === 'sqlite' ? 'TEXT' : 'char(36)';
    case 'json':
      if (provider === 'postgres') return 'jsonb';
      if (provider === 'duckdb' || mysqlLike) return 'json';
      if (provider === 'sql-server') return 'nvarchar(max)';
      return provider === 'oracle' ? 'CLOB' : 'TEXT';
    case 'binary': {
      const { length } = type;
      if (provider === 'postgres') return 'bytea';
      if (provider === 'sqlite' || provider === 'duckdb') return 'BLOB';
      if (provider === 'oracle')
        return length !== undefined && length <= 2000
          ? `RAW(${length})`
          : keyed
            ? 'RAW(2000)'
            : 'BLOB';
      if (provider === 'sql-server') {
        if (length !== undefined && length <= 8000) return `varbinary(${length})`;
        return keyed ? 'varbinary(900)' : 'varbinary(max)';
      }
      if (length !== undefined && length <= 8000) return `varbinary(${length})`;
      return keyed ? 'varbinary(255)' : 'longblob';
    }
  }
}

/** Types propres à PostgreSQL qui se réécrivent tels quels (sans extension ni type à créer). */
const POSTGRES_NATIVE =
  /^(inet|cidr|macaddr8?|money|xml|tsvector|tsquery|interval|point|line|lseg|box|path|polygon|circle|bit|bit varying|varbit|(int4|int8|num|ts|tstz|date)(multi)?range)\b/i;

/**
 * Type d'une colonne dans la base cible : gardé tel quel entre deux bases du même type,
 * sinon son équivalent ; un type sans équivalent devient un texte. `kind` : nature lue par le
 * pilote, pour les colonnes d'un résultat dont le type n'est pas nommé.
 */
export function targetType(
  from: Provider,
  to: Provider,
  dataType: string,
  {
    keyed = false,
    kind,
    exact = true,
  }: { keyed?: boolean; kind?: ValueKind; exact?: boolean } = {},
): string {
  const element = /^(.*)\[\]$/.exec(dataType.trim());
  // Tableaux : seuls PostgreSQL et DuckDB en ont, chacun chez soi.
  if (element) return exact && from === to ? dataType : renderType(to, { kind: 'text' }, keyed);
  const neutral = neutralType(from, dataType);
  if (exact && sameDialect(from, to)) {
    // Compteur de version de SQL Server : la base refuse qu'on l'écrive.
    if (
      from === 'sql-server' &&
      neutral?.kind === 'binary' &&
      /timestamp|rowversion/i.test(dataType)
    )
      return 'binary(8)';
    if (neutral || from !== 'postgres' || POSTGRES_NATIVE.test(dataType)) return dataType;
  }
  return renderType(to, neutral ?? FALLBACK[kind ?? 'other'], keyed);
}

/** Écriture des valeurs d'une colonne de la table cible, d'après son type. */
export function copyKind(provider: Provider, dataType: string): CopyKind {
  const neutral = neutralType(provider, dataType);
  switch (neutral?.kind) {
    case 'int':
    case 'decimal':
    case 'float':
      return 'number';
    case 'bool':
      return 'bool';
    case 'date':
    case 'timestamp':
      return 'date';
    case 'binary':
      return 'binary';
    default:
      return 'text';
  }
}

/** Décimales de seconde que le type accepte au plus, s'il est plus strict que sa base. */
function fractionOf(provider: Provider, dataType: string): number | null {
  if (provider !== 'sql-server') return null;
  if (/^datetime$/i.test(dataType.trim())) return 3;
  return /^smalldatetime$/i.test(dataType.trim()) ? 0 : null;
}

const copyColumn = (
  provider: Provider,
  name: string,
  dataType: string,
  source: number,
): CopyColumn => ({
  name: quoteIdent(provider, name),
  kind: copyKind(provider, dataType),
  source,
  fraction: fractionOf(provider, dataType),
});

/* ── Noms et valeurs par défaut ──────────────────────────────────────────── */

/**
 * Nom dans la base cible : un nom écrit dans la casse ordinaire de sa base (majuscules pour
 * Oracle, minuscules pour PostgreSQL) prend celle de l'autre, pour s'écrire sans guillemets.
 */
export function targetName(from: Provider, to: Provider, name: string): string {
  if (from === to) return name;
  if (from === 'oracle') return /[a-z]/.test(name) ? name : name.toLowerCase();
  if (to === 'oracle') return /[A-Z]/.test(name) ? name : name.toUpperCase();
  return name;
}

const NOW =
  /^(sysdate|systimestamp|getdate\(\)|getutcdate\(\)|sysdatetime\(\)|now\(\)|datetime\('now'\)|(current_timestamp|localtimestamp)(\(\d*\))?)$/i;

/**
 * Valeur par défaut dans la base cible, vide si elle n'y a pas d'équivalent sûr : constantes et
 * instant présent entre deux types de base, tout le reste (sauf une séquence) entre deux
 * bases du même type.
 */
export function targetDefault(
  from: Provider,
  to: Provider,
  value: string | null | undefined,
  type: string,
): string {
  const text = value?.trim() ?? '';
  if (!text || /nextval/i.test(text)) return '';
  if (sameDialect(from, to)) return text;
  const neutral = neutralType(to, type);
  const bare = text.replace(/::[\w ]+(\(\d+\))?$/, '').replace(/^N'/, "'");
  if (NOW.test(bare)) {
    if (neutral?.kind !== 'timestamp') return '';
    // MySQL : la même précision que la colonne.
    const precision = isMysql(to) ? /\((\d+)\)/.exec(type)?.[1] : undefined;
    return precision ? `CURRENT_TIMESTAMP(${precision})` : 'CURRENT_TIMESTAMP';
  }
  // Oracle : un booléen y est un NUMBER(1).
  const bool = /^(true|false)$/i.exec(bare);
  if (neutral?.kind === 'bool' || (bool && neutral?.kind === 'int')) {
    if (!bool && !/^'?[01]'?$/.test(bare)) return '';
    const on = /1|true/i.test(bare);
    if (to === 'postgres' || to === 'duckdb') return on ? 'TRUE' : 'FALSE';
    return on ? '1' : '0';
  }
  const numeric = neutral && ['int', 'decimal', 'float'].includes(neutral.kind);
  if (/^[-+]?\d+(\.\d+)?$/.test(bare)) return numeric ? bare : '';
  // MySQL refuse une valeur par défaut sur un texte long.
  if (/^'([^']|'')*'$/.test(bare) && neutral?.kind === 'text' && !/^longtext$/i.test(type))
    return bare;
  return '';
}

/* ── Plan d'une table ────────────────────────────────────────────────────── */

/** Table, vue ou résultat à copier. */
export interface CopySource {
  /** Nom d'origine (table), ou proposé (résultat). */
  name: string;
  /** Requête lue dans la session de l'onglet. */
  query: string;
  columns: ColumnInfo[];
  design?: Pick<TableDesign, 'indexes' | 'foreignKeys' | 'checks'>;
  comment?: string | null;
  /** Nature des colonnes d'un résultat (types sans longueur, jamais repris tels quels). */
  kinds?: ValueKind[];
}

/** `create` : table créée ; `append` : lignes ajoutées ; `replace` : table vidée d'abord. */
export type CopyMode = 'create' | 'append' | 'replace';

export interface CopyOptions {
  /** Clé primaire et numérotation automatique. */
  keys: boolean;
  /** Index, contraintes UNIQUE et CHECK. */
  indexes: boolean;
  /** Clés étrangères entre les tables copiées ensemble. */
  foreignKeys: boolean;
}

/** Table cible : son schéma et son nom, dans une base donnée. */
export interface CopyTarget {
  provider: Provider;
  schema: string;
  name: string;
}

export interface CopyPlan {
  /** Table cible telle qu'elle s'écrit. */
  table: string;
  columns: CopyColumn[];
  identity: boolean;
  emptyFirst: boolean;
  prepare: string[];
  finish: string[];
  /** Début de `finish` qui dépend des lignes écrites : suite d'une numérotation. */
  resume: string[];
  undo: string[];
  /** Colonnes de la source sans équivalent dans la table existante. */
  leftOut: string[];
  /** Index, contraintes ou clés étrangères non repris. */
  dropped: string[];
  /** Table créée : ce que les clés étrangères des suivantes doivent en savoir. */
  created?: CreatedTable;
}

export interface CreatedTable {
  name: string;
  /** Type de chaque colonne dans la cible, par son nom d'origine. */
  types: ReadonlyMap<string, string>;
}

/** Colonnes d'un résultat, comme celles d'une table (noms uniques et jamais vides). */
export function resultColumns(columns: ColumnMeta[]): Pick<CopySource, 'columns' | 'kinds'> {
  const taken = new Set<string>();
  return {
    kinds: columns.map((c) => c.kind),
    columns: columns.map((c, i) => {
      const base = c.name.trim() && c.name !== '?column?' ? c.name.trim() : `column_${i + 1}`;
      let name = base;
      for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base}_${n}`;
      taken.add(name.toLowerCase());
      return { name, dataType: c.typeName, nullable: true, primaryKey: false };
    }),
  };
}

/** Requête qui lit une table ou une vue, colonne par colonne. */
export function tableQuery(
  provider: Provider,
  object: { schema: string; name: string },
  columns: ColumnInfo[],
): string {
  const list = columns.map((c) => quoteIdent(provider, c.name)).join(', ');
  return `SELECT ${list} FROM ${qualifiedName(provider, object)}`;
}

/** Suite d'une numérotation automatique après des valeurs écrites par la copie. */
function resumeIdentity(target: CopyTarget, table: string, column: string): string[] {
  const { provider } = target;
  const name = quoteIdent(provider, column);
  if (provider === 'postgres') {
    const sequence = `pg_get_serial_sequence(${sqlString(provider, table)}, ${sqlString(provider, column)})`;
    return [
      `SELECT setval(${sequence}, GREATEST(MAX(${name}), nextval(${sequence}))) FROM ${table}`,
    ];
  }
  if (provider === 'oracle')
    return [
      `ALTER TABLE ${table} MODIFY (${name} GENERATED BY DEFAULT AS IDENTITY (START WITH LIMIT VALUE))`,
    ];
  // SQL Server et MySQL suivent d'eux-mêmes la plus grande valeur écrite.
  return [];
}

/** « prix DESC » → `['prix', ' DESC']`. */
const indexPart = (part: string): [string, string] => {
  const m = /^(.*?)(\s+(?:ASC|DESC))?$/i.exec(part.trim())!;
  return [m[1], m[2] ?? ''];
};

/** Types qu'un index refuse dans la base cible (texte ou contenu long). */
const unindexable = (provider: Provider, type: string) =>
  provider !== 'postgres' &&
  provider !== 'sqlite' &&
  provider !== 'duckdb' &&
  /^(longtext|longblob|clob|blob|json|n?varchar\(max\)|varbinary\(max\))$/i.test(type);

/** Noms jamais donnés deux fois (deux clés étrangères sur la même colonne). */
function uniqueNames() {
  const taken = new Set<string>();
  return (name: string) => {
    let free = name;
    for (let n = 2; taken.has(free.toLowerCase()); n++) free = `${name}_${n}`;
    taken.add(free.toLowerCase());
    return free;
  };
}

/**
 * Table à créer. `created` : tables créées avant elle par la même copie, par leur nom
 * d'origine : ses clés étrangères ne sont reprises que vers elles.
 */
export function planCreate(
  from: Provider,
  source: CopySource,
  target: CopyTarget,
  options: CopyOptions,
  created: ReadonlyMap<string, CreatedTable> = new Map(),
): CopyPlan {
  const to = target.provider;
  const design = source.design ?? { indexes: [], foreignKeys: [], checks: [] };
  const name = target.name.trim();
  const rename = (column: string) => targetName(from, to, column);
  const known = new Map(source.columns.map((c) => [c.name, rename(c.name)]));
  const dropped: string[] = [];
  const same = sameDialect(from, to);
  // Table renommée (ou copiée à côté d'elle-même) : noms de contraintes refaits, puisqu'ils
  // sont uniques dans un schéma pour la plupart des bases.
  const kept = targetName(from, to, source.name) === name;

  const keyed = new Set<string>();
  if (options.keys) for (const c of source.columns) if (c.primaryKey) keyed.add(c.name);
  if (options.indexes)
    for (const i of design.indexes)
      if (i.unique) for (const part of i.columns) keyed.add(indexPart(part)[0]);

  const firstKey = source.columns.find((c) => c.primaryKey)?.name;
  const columns: ColumnDraft[] = source.columns.map((c, i) => {
    const primaryKey = options.keys && c.primaryKey;
    // Numérotation : seulement en tête de la clé primaire (exigé par MySQL).
    const auto = options.keys && c.name === firstKey && !!c.autoIncrement && to !== 'duckdb';
    let type = targetType(from, to, c.dataType, {
      keyed: keyed.has(c.name),
      kind: source.kinds?.[i],
      exact: !source.kinds,
    });
    // Une identité veut un entier (NUMBER sans précision d'Oracle : un décimal ailleurs).
    if (auto && !same && neutralType(from, c.dataType)?.kind !== 'int')
      type = renderType(to, { kind: 'int', bits: 64 });
    return {
      key: newKey(),
      name: rename(c.name),
      type,
      nullable: c.nullable && !primaryKey,
      defaultValue: auto ? '' : targetDefault(from, to, c.default, type),
      onUpdate: same ? (c.onUpdate ?? '') : '',
      primaryKey,
      autoIncrement: auto,
      comment: c.comment ?? '',
    };
  });
  // SQLite et DuckDB : clés étrangères dans le CREATE TABLE, donc pas vers la table elle-même
  // (une ligne pourrait précéder celle qu'elle désigne). Ailleurs, ajoutées après les lignes.
  const inline = to === 'sqlite' || to === 'duckdb';
  const unique = uniqueNames();
  const foreignKeys: ForeignKeyDraft[] = [];
  for (const k of options.foreignKeys ? design.foreignKeys : []) {
    const self = k.refTable === source.name;
    const ref = self
      ? { name, types: new Map(source.columns.map((c, i) => [c.name, columns[i].type])) }
      : created.get(k.refTable);
    if (!ref || !options.keys || (self && inline)) {
      dropped.push(k.name);
      continue;
    }
    // Même type que la colonne désignée, exigé partout (NUMBER sans précision d'Oracle : un
    // entier s'il est numéroté, un décimal sinon).
    k.columns.forEach((c, i) => {
      const column = columns.find((x) => x.name === known.get(c));
      const type = ref.types.get(k.refColumns[i]);
      if (column && type) column.type = type;
    });
    const actions = REFERENTIAL_ACTIONS[to];
    foreignKeys.push({
      key: newKey(),
      name: unique(
        kept && k.name ? rename(k.name) : rename(suggestedName('foreign-key', name, k.columns)),
      ),
      columns: k.columns.map(rename),
      refSchema: target.schema,
      refTable: ref.name,
      refColumns: k.refColumns.map(rename),
      onDelete: actions.onDelete.includes(k.onDelete) ? k.onDelete : 'no-action',
      onUpdate: actions.onUpdate.includes(k.onUpdate) ? k.onUpdate : 'no-action',
    });
  }

  const typeOf = new Map(columns.map((c) => [c.name, c.type]));

  const indexes: IndexDraft[] = [];
  for (const i of options.indexes ? design.indexes : []) {
    const parts = i.columns.map(indexPart);
    const plain = parts.every(([n]) => known.has(n));
    if (
      (!plain && !same) ||
      parts.some(([n]) => unindexable(to, typeOf.get(known.get(n) ?? '') ?? ''))
    ) {
      dropped.push(i.name);
      continue;
    }
    const list = parts.map(([n, order]) => `${known.get(n) ?? n}${order}`);
    indexes.push({
      key: newKey(),
      name: unique(
        kept && !/^sqlite_autoindex_/i.test(i.name)
          ? rename(i.name)
          : rename(suggestedName(i.unique ? 'unique' : 'index', name, list)),
      ),
      columns: list,
      unique: i.unique,
      constraint: i.constraint,
    });
  }

  const checks = options.indexes ? design.checks : [];
  if (!same) dropped.push(...checks.map((c) => c.name));
  const draft: TableDraft = {
    schema: target.schema,
    name,
    comment: source.comment ?? '',
    columns,
    indexes: indexes.filter((i) => i.constraint && i.unique),
    foreignKeys: inline ? foreignKeys : [],
    checks: same
      ? checks.map((c, i) => ({
          key: newKey(),
          name: kept && c.name ? c.name : suggestedName('check', name, String(i + 1)),
          expression: unwrapExpression(c.expression),
        }))
      : [],
  };
  const prepare = createStatements(to, draft);
  const full = createStatements(to, { ...draft, indexes });
  const table = qualifiedName(to, { schema: target.schema, name });
  const auto = columns.find((c) => c.autoIncrement);
  const resume = auto ? resumeIdentity(target, table, auto.name) : [];
  /** Table sans ses contraintes, à laquelle les clés étrangères sont ajoutées. */
  const bare: TableDraft = {
    schema: target.schema,
    name,
    columns: columns.map((c) => ({ ...c, original: c.name })),
  };
  return {
    table,
    columns: columns.map((c, i) => copyColumn(to, c.name, c.type, i)),
    // GENERATED BY DEFAULT et AUTO_INCREMENT acceptent une valeur donnée.
    identity: to === 'sql-server' && !!auto,
    emptyFirst: false,
    prepare,
    resume,
    finish: [
      ...resume,
      ...full.filter((sql) => !prepare.includes(sql)),
      ...(inline ? [] : alterTable(to, bare, { ...bare, foreignKeys }).statements),
    ],
    undo: [`DROP TABLE ${table}`],
    leftOut: [],
    dropped,
    created: { name, types: new Map(source.columns.map((c, i) => [c.name, columns[i].type])) },
  };
}

/** Lignes ajoutées à une table existante : colonnes rapprochées par leur nom. */
export function planAppend(
  source: CopySource,
  target: CopyTarget,
  existing: ColumnInfo[],
  mode: 'append' | 'replace',
): CopyPlan {
  const to = target.provider;
  // Compteur de version de SQL Server : jamais écrit.
  const writable = existing.filter(
    (c) => !(to === 'sql-server' && /^(timestamp|rowversion)$/i.test(c.dataType.trim())),
  );
  const mapping = autoMapping(
    writable,
    source.columns.map((c) => c.name),
    true,
  );
  const table = qualifiedName(to, { schema: target.schema, name: target.name.trim() });
  const chosen = writable
    .map((column, i) => ({ column, from: mapping[i] }))
    .filter((m) => m.from >= 0);
  const auto = chosen.find((m) => m.column.autoIncrement)?.column.name;
  const resume = auto && to === 'postgres' ? resumeIdentity(target, table, auto) : [];
  return {
    table,
    columns: chosen.map((m) => copyColumn(to, m.column.name, m.column.dataType, m.from)),
    identity: !!auto,
    emptyFirst: mode === 'replace',
    prepare: [],
    finish: resume,
    resume,
    undo: [],
    leftOut: source.columns.filter((_, i) => !mapping.includes(i)).map((c) => c.name),
    dropped: [],
  };
}

/* ── Plusieurs tables ────────────────────────────────────────────────────── */

/**
 * Tables dans l'ordre de leurs clés étrangères (référencées d'abord) ; une boucle garde
 * l'ordre donné.
 */
export function copyOrder<T extends Pick<CopySource, 'name' | 'design'>>(sources: T[]): T[] {
  const pending = [...sources];
  const ordered: T[] = [];
  while (pending.length) {
    const at = pending.findIndex((s) =>
      (s.design?.foreignKeys ?? []).every(
        (k) => k.refTable === s.name || !pending.some((p) => p.name === k.refTable),
      ),
    );
    ordered.push(...pending.splice(Math.max(at, 0), 1));
  }
  return ordered;
}

/** Pourquoi une connexion ne peut pas recevoir de copie (`null` : elle le peut). */
export type CopyRefusal = 'provider' | 'read-only' | 'memory' | 'password';

export function copyRefusal(
  c: Pick<
    SavedConnection,
    'provider' | 'file' | 'readOnly' | 'hasPassword' | 'integrated' | 'connectionString' | 'entra'
  >,
): CopyRefusal | null {
  if (c.provider === 'salesforce') return 'provider';
  if (c.readOnly) return 'read-only';
  // Base en mémoire : la session de la copie fermée, il n'en resterait rien.
  if ((c.provider === 'duckdb' || c.provider === 'sqlite') && c.file.trim() === ':memory:')
    return 'memory';
  return needsPassword(c) && !c.hasPassword ? 'password' : null;
}
