// Modèle Entity Framework 6 (EDMX) : correspondance entre les tables de la base (modèle de
// stockage, SSDL) et les entités (modèle conceptuel, CSDL) — noms, types, clés, associations.
// Partagé par la génération d'un EDMX et sa mise à jour depuis la base.

import type { ColumnInfo, Provider, Relation, RoutineParameter } from '../types';

export interface EdmTable {
  schema: string;
  name: string;
  kind: 'table' | 'view';
  columns: ColumnInfo[];
}

export interface EdmxOptions {
  /** Espace de noms du modèle conceptuel (« VentesModel »). */
  namespace: string;
  /** Conteneur d'entités (classe du contexte : « VentesEntities »). */
  container: string;
  provider: Provider;
  /** Nom invariant du fournisseur ADO.NET (System.Data.SqlClient, Npgsql…). */
  providerName: string;
  providerManifestToken: string;
  /** Entités au singulier, ensembles au pluriel (comme l'assistant de Visual Studio). */
  pluralize: boolean;
}

/** Fournisseur ADO.NET et jeton du manifeste proposés pour chaque base. */
export const EF_PROVIDERS: Record<Provider, { name: string; token: string }> = {
  'sql-server': { name: 'System.Data.SqlClient', token: '2012' },
  postgres: { name: 'Npgsql', token: '8.1.3' },
  oracle: { name: 'Oracle.ManagedDataAccess.Client', token: '11.2' },
  mysql: { name: 'MySql.Data.MySqlClient', token: '5.7' },
  mariadb: { name: 'MySql.Data.MySqlClient', token: '5.7' },
  sqlite: { name: 'System.Data.SQLite.EF6', token: 'data source=database.db' },
  duckdb: { name: 'DuckDB.NET.Data', token: '1.0' },
  salesforce: { name: 'Salesforce', token: '62.0' },
};

/* ── Noms ────────────────────────────────────────────────────────────────── */

/** Identifiant C# valide (lettres, chiffres, _ ; pas de chiffre en tête). */
export function identifier(name: string): string {
  const cleaned = name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\W+/g, '_');
  return /^\d/.test(cleaned) ? `_${cleaned}` : cleaned || '_';
}

const VOWEL_Y = /[aeiou]y$/i;

/** Singulier anglais approché (categories → category, boxes → box, orders → order). */
export function singular(word: string): string {
  if (/ies$/i.test(word) && word.length > 4)
    return word.slice(0, -3) + (word.endsWith('IES') ? 'Y' : 'y');
  if (/(ss|x|z|ch|sh|s)es$/i.test(word)) return word.slice(0, -2);
  // Status, Analysis, Address : déjà au singulier.
  if (/(us|is|ss)$/i.test(word)) return word;
  if (/[^s]s$/i.test(word)) return word.slice(0, -1);
  return word;
}

/** Pluriel anglais approché (category → categories, box → boxes, order → orders). */
export function plural(word: string): string {
  if (/y$/i.test(word) && !VOWEL_Y.test(word))
    return word.slice(0, -1) + (word.endsWith('Y') ? 'IES' : 'ies');
  if (/(s|x|z|ch|sh)$/i.test(word)) return `${word}es`;
  return `${word}s`;
}

/** Premier nom libre : `base`, `base1`, `base2`… */
export function unique(base: string, taken: Set<string>): string {
  let name = base;
  for (let i = 1; taken.has(name.toLowerCase()); i++) name = `${base}${i}`;
  taken.add(name.toLowerCase());
  return name;
}

/* ── Types ───────────────────────────────────────────────────────────────── */

export interface StoreType {
  /** Type de la base sans longueur (« nvarchar », « numeric »). */
  base: string;
  maxLength?: string;
  precision?: number;
  scale?: number;
}

/** « nvarchar(50) » → nvarchar, 50 ; « numeric(12,2) » → numeric, 12, 2. */
export function storeType(dataType: string): StoreType {
  const text = dataType
    .trim()
    .toLowerCase()
    .replace(/\s+unsigned$/, '');
  const m = /^(.*?)\s*\(\s*(max|\d+)(?:\s+(?:byte|char))?\s*(?:,\s*(-?\d+)\s*)?\)(.*)$/.exec(text);
  if (!m) return { base: text };
  const base = `${m[1]}${m[4]}`.trim();
  if (m[2] === 'max') return { base, maxLength: 'max' };
  const size = Number(m[2]);
  if (/char|binary|raw|bit varying/.test(base)) return { base, maxLength: String(size) };
  return { base, precision: size, scale: m[3] !== undefined ? Number(m[3]) : undefined };
}

/** Types de PostgreSQL (format_type) → noms du manifeste de Npgsql pour Entity Framework 6. */
const NPGSQL: Record<string, string> = {
  integer: 'int4',
  int: 'int4',
  int4: 'int4',
  serial: 'int4',
  smallint: 'int2',
  int2: 'int2',
  smallserial: 'int2',
  bigint: 'int8',
  int8: 'int8',
  bigserial: 'int8',
  real: 'float4',
  float4: 'float4',
  'double precision': 'float8',
  float8: 'float8',
  numeric: 'numeric',
  decimal: 'numeric',
  boolean: 'bool',
  bool: 'bool',
  'character varying': 'varchar',
  varchar: 'varchar',
  character: 'bpchar',
  char: 'bpchar',
  bpchar: 'bpchar',
  text: 'text',
  xml: 'xml',
  timestamp: 'timestamp',
  'timestamp without time zone': 'timestamp',
  timestamptz: 'timestamptz',
  'timestamp with time zone': 'timestamptz',
  date: 'date',
  interval: 'interval',
  time: 'time',
  'time without time zone': 'time',
  bytea: 'bytea',
  uuid: 'uuid',
};

/**
 * Type du modèle de stockage tel que le fournisseur d'Entity Framework le connaît :
 * noms de Npgsql pour PostgreSQL (un type inconnu d'EF 6, json, tableau…, devient du texte),
 * « nvarchar(max) » pour SQL Server.
 */
export function storeTypeFor(provider: Provider, dataType: string): StoreType {
  const type = storeType(dataType);
  if (provider === 'postgres') {
    // Facettes déclarées par Npgsql : longueur des chaînes, précision des décimaux.
    const base = NPGSQL[type.base];
    if (!base) return { base: 'text' };
    if (base === 'varchar' || base === 'bpchar') return { base, maxLength: type.maxLength };
    if (base === 'numeric') return { base, precision: type.precision, scale: type.scale };
    return { base };
  }
  if (provider === 'sql-server') {
    if (type.base === 'sysname') return { base: 'nvarchar', maxLength: '128' };
    if (type.maxLength === 'max') return { base: `${type.base}(max)` };
  }
  return type;
}

const EDM: [RegExp, string][] = [
  [/^(bit|bool|boolean)$/, 'Boolean'],
  [/^tinyint$/, 'Byte'],
  [/^(smallint|int2|smallserial)$/, 'Int16'],
  [/^(int|integer|int4|serial|mediumint)$/, 'Int32'],
  [/^(bigint|int8|bigserial|long)$/, 'Int64'],
  [/^(real|float4|binary_float)$/, 'Single'],
  [/^(float|double|double precision|float8|binary_double)$/, 'Double'],
  [/^(decimal|numeric|money|smallmoney|number|dec)$/, 'Decimal'],
  [
    /^(datetimeoffset|timestamptz|timestamp with time zone|timestamp with local time zone)$/,
    'DateTimeOffset',
  ],
  [/^(date|datetime|datetime2|smalldatetime|timestamp|timestamp without time zone)$/, 'DateTime'],
  [/^(time|time without time zone|interval)$/, 'Time'],
  [/^(uniqueidentifier|uuid)$/, 'Guid'],
  [
    /^(binary|varbinary|image|blob|bytea|raw|long raw|longblob|mediumblob|tinyblob|rowversion|geometry|geography)$/,
    'Binary',
  ],
];

export interface ConceptualType {
  type: string;
  maxLength?: string;
  fixedLength?: boolean;
  unicode?: boolean;
  precision?: number;
  scale?: number;
}

/** Type conceptuel (EDM) d'une colonne, avec ses facettes. */
export function conceptualType(provider: Provider, dataType: string): ConceptualType {
  const store = storeType(dataType);
  // Type inconnu de Npgsql, lu comme du texte : une chaîne, des deux côtés.
  if (provider === 'postgres' && !NPGSQL[store.base])
    return { type: 'String', maxLength: 'Max', unicode: true };
  // SQL Server : timestamp est un rowversion (binaire) ; MySQL : tinyint(1) est un booléen.
  if (provider === 'sql-server' && store.base === 'timestamp')
    return { type: 'Binary', maxLength: '8', fixedLength: true };
  if ((provider === 'mysql' || provider === 'mariadb') && /^tinyint\(1\)/i.test(dataType.trim()))
    return { type: 'Boolean' };
  if (store.base === 'number' && store.scale === 0 && store.precision !== undefined) {
    if (store.precision === 1) return { type: 'Boolean' };
    return {
      type: store.precision <= 9 ? 'Int32' : store.precision <= 18 ? 'Int64' : 'Decimal',
      precision: store.precision > 18 ? store.precision : undefined,
      scale: store.precision > 18 ? 0 : undefined,
    };
  }
  const type = EDM.find(([pattern]) => pattern.test(store.base))?.[1] ?? 'String';
  if (type === 'Decimal')
    return { type, precision: store.precision ?? 18, scale: store.scale ?? 0 };
  if (type === 'Binary')
    return {
      type,
      maxLength: store.maxLength === 'max' ? 'Max' : store.maxLength,
      fixedLength: store.base === 'binary' ? true : undefined,
    };
  if (type !== 'String') return { type };
  return {
    type,
    maxLength: store.maxLength === 'max' ? 'Max' : (store.maxLength ?? 'Max'),
    fixedLength: /^n?char$|^character$/.test(store.base) ? true : undefined,
    // Chaînes Unicode : nvarchar, nchar, ntext ; varchar/char de SQL Server ne le sont pas.
    unicode: provider === 'sql-server' ? /^n/.test(store.base) : true,
  };
}

/**
 * Valeur générée par la base (séquence, auto-incrément, identité) : signalée par le moteur,
 * sinon devinée d'après la valeur par défaut ou le type (serial).
 */
export const isIdentity = (column: ColumnInfo) =>
  !!column.autoIncrement ||
  /^(nextval\(|generated|identity)/i.test(column.default?.trim() ?? '') ||
  /serial$/i.test(storeType(column.dataType).base);

/* ── Correspondance tables ↔ entités ─────────────────────────────────────── */

export interface Entity {
  /** « schéma.table ». */
  key: string;
  table: EdmTable;
  /** Noms côté stockage (SSDL). */
  storeType: string;
  storeSet: string;
  /** Noms côté conceptuel (CSDL). */
  type: string;
  set: string;
  /** Propriété de chaque colonne. */
  properties: Map<string, string>;
  /** Colonnes de la clé : clé primaire, sinon (vue, table sans clé) colonnes non NULL. */
  keys: string[];
}

export interface Association {
  name: string;
  relation: Relation;
  principal: Entity;
  dependent: Entity;
  principalRole: string;
  dependentRole: string;
  principalMultiplicity: '1' | '0..1';
  dependentMultiplicity: '*' | '0..1';
  /** Propriétés de navigation (côté principal : la collection ; côté dépendant : la référence). */
  principalNavigation: string;
  dependentNavigation: string;
}

export const tableKey = (t: { schema: string; name: string }) => `${t.schema}.${t.name}`;

/** Colonnes de clé d'une table (clé primaire, sinon colonnes non NULL, sinon toutes). */
export function keyColumns(table: EdmTable): string[] {
  const primary = table.columns.filter((c) => c.primaryKey).map((c) => c.name);
  if (primary.length) return primary;
  const required = table.columns.filter((c) => !c.nullable).map((c) => c.name);
  return required.length ? required : table.columns.map((c) => c.name);
}

/** Colonnes de la clé non NULL (exigé par Entity Framework, même pour une clé déduite). */
export function withKeys(table: EdmTable): EdmTable {
  const keys = new Set(keyColumns(table));
  return {
    ...table,
    columns: table.columns.map((c) =>
      keys.has(c.name) && c.nullable ? { ...c, nullable: false } : c,
    ),
  };
}

/** Noms des entités nouvelles (évitant ceux déjà pris). */
export function newEntity(
  table: EdmTable,
  options: EdmxOptions,
  taken: { storeTypes: Set<string>; types: Set<string>; sets: Set<string> },
  duplicateName: boolean,
): Entity {
  const base = identifier(duplicateName ? `${table.schema}_${table.name}` : table.name);
  const storeName = unique(base, taken.storeTypes);
  const type = unique(options.pluralize ? singular(base) : base, taken.types);
  const set = unique(options.pluralize ? plural(type) : base, taken.sets);
  const members = new Set([type.toLowerCase()]);
  const properties = new Map(
    table.columns.map((c) => [c.name, unique(identifier(c.name), members)]),
  );
  return {
    key: tableKey(table),
    table,
    storeType: storeName,
    storeSet: storeName,
    type,
    set,
    properties,
    keys: keyColumns(table),
  };
}

/**
 * Associations des clés étrangères entre entités du modèle ; une clé qui ne référence pas
 * la clé primaire est ignorée (Entity Framework 6 ne sait pas la représenter).
 */
export function associations(
  entities: Map<string, Entity>,
  relations: Relation[],
  takenNames: Set<string>,
  members: (entity: Entity) => Set<string>,
): { list: Association[]; skipped: string[] } {
  const list: Association[] = [];
  const skipped: string[] = [];
  for (const relation of relations) {
    const dependent = entities.get(tableKey({ schema: relation.schema, name: relation.table }));
    const principal = entities.get(
      tableKey({ schema: relation.refSchema, name: relation.refTable }),
    );
    if (!dependent || !principal) continue;
    const sameKey =
      relation.refColumns.length === principal.keys.length &&
      relation.refColumns.every((c) => principal.keys.includes(c));
    if (!sameKey || principal.table.kind === 'view' || dependent.table.kind === 'view') {
      skipped.push(relation.name);
      continue;
    }
    const name = unique(identifier(relation.name), takenNames);
    const columns = relation.columns.map((c) => dependent.table.columns.find((x) => x.name === c));
    const required = columns.every((c) => c && !c.nullable);
    const oneToOne =
      dependent.keys.length === relation.columns.length &&
      relation.columns.every((c) => dependent.keys.includes(c));
    const principalRole = principal.type;
    const dependentRole = principal === dependent ? `${dependent.type}1` : dependent.type;
    list.push({
      name,
      relation,
      principal,
      dependent,
      principalRole,
      dependentRole,
      principalMultiplicity: required ? '1' : '0..1',
      dependentMultiplicity: oneToOne ? '0..1' : '*',
      principalNavigation: unique(
        oneToOne ? dependent.type : plural(dependent.type),
        members(principal),
      ),
      dependentNavigation: unique(
        principal === dependent ? `${principal.type}1` : principal.type,
        members(dependent),
      ),
    });
  }
  return { list, skipped };
}

/* ── Fonctions et procédures ─────────────────────────────────────────────── */

export interface EdmRoutine {
  schema: string;
  name: string;
  kind: 'function' | 'procedure';
  /** Paramètres, sans la valeur renvoyée. */
  parameters: RoutineParameter[];
  /** Type renvoyé par une fonction (« int », « SETOF … », « void »). */
  returns?: string;
  /** Colonnes des lignes renvoyées ; vide : aucune ligne, ou colonnes inconnues. */
  columns: ColumnInfo[];
}

export interface Routine {
  /** « schéma.nom ». */
  key: string;
  routine: EdmRoutine;
  /** Fonction du modèle de stockage (SSDL). */
  storeName: string;
  /** Fonction composable dans le modèle de stockage (fonction SQL, et non procédure). */
  storeComposable: boolean;
  /**
   * Import dans le modèle conceptuel (méthode du contexte générée par les modèles T4) ;
   * absent pour une fonction scalaire, qu'Entity Framework 6 garde dans le stockage.
   */
  importName?: string;
  /** Import composable : fonction table de SQL Server (IQueryable dans le contexte). */
  importComposable: boolean;
  /** Type complexe des lignes renvoyées (« ClientsCommandes_Result »). */
  resultType?: string;
  /** Nom (identifiant) de chaque paramètre, dans l'ordre. */
  parameterNames: string[];
  /** Propriété du type complexe pour chaque colonne renvoyée. */
  resultProperties: Map<string, string>;
}

export const routineKey = (r: { schema: string; name: string }) => `${r.schema}.${r.name}`;

/** Fonction scalaire : une valeur, pas de lignes (modèle de stockage seulement). */
export const isScalar = (r: EdmRoutine) =>
  r.kind === 'function' &&
  !r.columns.length &&
  !!r.returns &&
  !/^(void|setof\b)/i.test(r.returns.trim());

/** Paramètre écrit sans « @ » (SQL Server), identifiant C# valide et unique. */
export function parameterNames(routine: EdmRoutine): string[] {
  const taken = new Set<string>();
  return routine.parameters.map((p, i) =>
    unique(identifier(p.name.replace(/^[@:]/, '') || `param${i + 1}`), taken),
  );
}

/** Noms des éléments d'une nouvelle fonction ou procédure (évitant ceux déjà pris). */
export function newRoutine(
  routine: EdmRoutine,
  options: EdmxOptions,
  taken: { store: Set<string>; imports: Set<string>; types: Set<string> },
): Routine {
  const scalar = isScalar(routine);
  // Fonctions de PostgreSQL : appelées comme des procédures par Npgsql (non composables).
  const storeComposable =
    routine.kind === 'function' && (scalar || options.provider === 'sql-server');
  const importName = scalar ? undefined : unique(identifier(routine.name), taken.imports);
  const resultType =
    importName && routine.columns.length ? unique(`${importName}_Result`, taken.types) : undefined;
  const members = new Set<string>();
  return {
    key: routineKey(routine),
    routine,
    storeName: unique(identifier(routine.name), taken.store),
    storeComposable,
    importName,
    importComposable: !!importName && storeComposable,
    resultType,
    parameterNames: parameterNames(routine),
    resultProperties: new Map(
      routine.columns.map((c) => [c.name, unique(identifier(c.name), members)]),
    ),
  };
}
