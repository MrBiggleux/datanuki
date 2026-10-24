// Types échangés avec le moteur : miroir de crates/datanuki-core/src/types.rs et plan.rs
// (champs en camelCase, énumérations en kebab-case).

export type Provider =
  'sqlite' | 'postgres' | 'sql-server' | 'oracle' | 'mysql' | 'mariadb' | 'duckdb';

/** Ordre du choix de la base (fenêtre de connexion) : serveurs, puis fichiers locaux. */
export const PROVIDERS: Provider[] = [
  'sql-server',
  'postgres',
  'oracle',
  'mysql',
  'mariadb',
  'sqlite',
  'duckdb',
];

export const DEFAULT_PORTS: Record<Provider, number | null> = {
  sqlite: null,
  postgres: 5432,
  'sql-server': 1433,
  oracle: 1521,
  mysql: 3306,
  mariadb: 3306,
  duckdb: null,
};

/** Base dans un fichier local (SQLite, DuckDB) plutôt que sur un serveur. */
export const isFileProvider = (provider: Provider) =>
  provider === 'sqlite' || provider === 'duckdb';

export type SslMode = 'disable' | 'prefer' | 'require' | 'verify-full';

export interface ConnectionConfig {
  id: string;
  name: string;
  provider: Provider;
  host: string;
  port: number | null;
  /** Base (PostgreSQL, SQL Server) ou nom de service (Oracle). */
  database: string;
  username: string;
  /** Fichier de la base (SQLite). */
  file: string;
  ssl: SslMode;
  /** SQL Server : authentification Windows. */
  integrated: boolean;
  /** Couleur de la connexion (onglet, bandeau) : production en rouge… */
  color: string | null;
  folder: string | null;
}

/** Connexion enregistrée : le mot de passe reste dans le trousseau du système. */
export interface SavedConnection extends ConnectionConfig {
  hasPassword: boolean;
}

/** Encodage d'un fichier .sql, conservé à l'enregistrement. */
/** Niveau d'une entrée du journal de l'application. */
export type LogLevel = 'error' | 'warn' | 'info';

export type FileEncoding = 'utf-8' | 'utf-8-bom' | 'utf-16le' | 'utf-16be' | 'windows-1252';

/** Fichier .sql lu sur le disque. */
export interface SqlFile {
  path: string;
  name: string;
  text: string;
  encoding: FileEncoding;
  /** Dernière modification, en millisecondes. */
  modified: number;
}

export interface FileInfo {
  path: string;
  name: string;
  modified: number;
}

/** Feuille SQL enregistrée, rattachée à la connexion sur laquelle elle a été créée. */
export interface SavedWorksheet {
  /** Vide à la première sauvegarde : le moteur en attribue un. */
  id: string;
  connectionId: string;
  name: string;
  sql: string;
  /** Schéma courant au moment de l'enregistrement. */
  schema: string | null;
  /** Horodatages en millisecondes. */
  createdAt: number;
  updatedAt: number;
}

export interface ServerInfo {
  version: string;
  defaultSchema: string;
  database: string;
}

export interface SessionInfo {
  sessionId: string;
  provider: Provider;
  server: ServerInfo;
}

export type ObjectKind =
  | 'table'
  | 'view'
  | 'materialized-view'
  | 'column'
  | 'index'
  | 'primary-key'
  | 'foreign-key'
  | 'constraint'
  | 'trigger'
  | 'function'
  | 'procedure'
  | 'package'
  | 'sequence'
  | 'type'
  | 'synonym'
  | 'event';

/** Catégories d'objets d'un schéma, dans l'ordre de l'arborescence (Provider::categories). */
export const CATEGORIES: Record<Provider, ObjectKind[]> = {
  sqlite: ['table', 'view', 'index', 'trigger'],
  postgres: [
    'table',
    'view',
    'materialized-view',
    'function',
    'procedure',
    'sequence',
    'type',
    'trigger',
  ],
  'sql-server': [
    'table',
    'view',
    'procedure',
    'function',
    'trigger',
    'sequence',
    'synonym',
    'type',
  ],
  oracle: [
    'table',
    'view',
    'materialized-view',
    'package',
    'procedure',
    'function',
    'trigger',
    'sequence',
    'synonym',
    'type',
    'index',
  ],
  mysql: ['table', 'view', 'procedure', 'function', 'trigger', 'event'],
  mariadb: ['table', 'view', 'procedure', 'function', 'trigger', 'event', 'sequence'],
  duckdb: ['table', 'view', 'function', 'sequence', 'type', 'index'],
};

/** Sous-dossiers d'une table ou d'une vue. */
export const TABLE_CHILDREN: ObjectKind[] = [
  'column',
  'index',
  'foreign-key',
  'constraint',
  'trigger',
];

export interface SchemaInfo {
  name: string;
  isDefault: boolean;
  isSystem: boolean;
}

export interface DbObject {
  schema: string;
  name: string;
  kind: ObjectKind;
  parent?: string;
  detail?: string;
  invalid?: boolean;
}

/** Clé étrangère : colonnes d'une table qui référencent celles d'une autre. */
export interface Relation {
  name: string;
  schema: string;
  table: string;
  columns: string[];
  refSchema: string;
  refTable: string;
  refColumns: string[];
}

export type ParameterMode = 'in' | 'out' | 'in-out' | 'return';

/** Paramètre d'une fonction ou d'une procédure ; `return` : valeur renvoyée. */
/** Action d'une clé étrangère quand la ligne référencée est supprimée ou modifiée. */
export type ReferentialAction = 'no-action' | 'restrict' | 'cascade' | 'set-null' | 'set-default';

/** Index d'une table (hors clé primaire). */
export interface IndexInfo {
  name: string;
  /** Colonnes dans l'ordre (ou expressions, avec DESC le cas échéant). */
  columns: string[];
  unique: boolean;
  /** Index d'une contrainte UNIQUE : supprimé par ALTER TABLE … DROP CONSTRAINT. */
  constraint: boolean;
}

export interface ForeignKeyInfo {
  name: string;
  columns: string[];
  refSchema: string;
  refTable: string;
  refColumns: string[];
  onDelete: ReferentialAction;
  onUpdate: ReferentialAction;
}

export interface CheckInfo {
  name: string;
  /** Condition, sans le mot-clé CHECK. */
  expression: string;
}

/** Index, clés étrangères et contraintes CHECK d'une table (fenêtre de conception). */
export interface TableDesign {
  indexes: IndexInfo[];
  foreignKeys: ForeignKeyInfo[];
  checks: CheckInfo[];
}

export interface RoutineParameter {
  name: string;
  dataType: string;
  mode: ParameterMode;
}

/** Table ou vue placée sur un diagramme. */
export interface DiagramNode {
  schema: string;
  name: string;
  kind: 'table' | 'view';
  x: number;
  y: number;
}

/** Diagramme enregistré, rattaché à une connexion. */
export interface Diagram {
  /** Vide à la première sauvegarde : le moteur en attribue un. */
  id: string;
  connectionId: string;
  name: string;
  nodes: DiagramNode[];
  /** Modèle Entity Framework (.edmx) attaché. */
  edmx: string | null;
  /** Diagramme du concepteur de Visual Studio, dans cet EDMX, que le diagramme reflète. */
  edmxDiagram?: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface ColumnInfo {
  name: string;
  dataType: string;
  nullable: boolean;
  primaryKey: boolean;
  default?: string | null;
  /** Valeur attribuée par la base à l'insertion (IDENTITY, AUTO_INCREMENT, serial, rowid…). */
  autoIncrement?: boolean;
}

/** Colonnes détaillées d'une table ou d'une vue (`schemaColumns` : tout un schéma). */
export interface TableColumnInfo {
  table: string;
  columns: ColumnInfo[];
}

export interface TableColumns {
  table: string;
  kind: ObjectKind;
  columns: string[];
}

export type ValueKind = 'number' | 'text' | 'bool' | 'date' | 'binary' | 'json' | 'other';

export interface ColumnMeta {
  name: string;
  typeName: string;
  kind: ValueKind;
}

/** Valeur d'une cellule : décimaux exacts et dates en texte. */
export type CellValue = null | boolean | number | string;
export type Row = CellValue[];

export interface ExecOutcome {
  resultId: string | null;
  columns: ColumnMeta[];
  firstRows: Row[];
  rowCount: number;
  truncated: boolean;
  affected: number | null;
  messages: string[];
  elapsedMs: number;
  /** Jeux de résultats suivants (lot SQL Server, CALL MySQL d'une procédure qui en renvoie plusieurs). */
  more?: ExecOutcome[];
  /** Variables de liaison citées par l'instruction, après son exécution (Oracle). */
  binds?: BindOutcome[];
}

/** Type d'une variable de liaison (VARIABLE de SQL*Plus). */
export type BindKind =
  | 'number'
  | 'binary-float'
  | 'binary-double'
  | 'varchar2'
  | 'nvarchar2'
  | 'char'
  | 'nchar'
  | 'clob'
  | 'nclob'
  | 'refcursor';

/** Variable de liaison déclarée par VARIABLE, liée aux instructions Oracle qui la citent. */
export interface BindVariable {
  name: string;
  kind: BindKind;
  /** Longueur des types texte (4000 par défaut). */
  size?: number;
  /** Valeur en texte, absente : NULL. */
  value?: string;
}

/** Valeur d'une variable de liaison après une instruction ; curseur ouvert : son résultat. */
export interface BindOutcome {
  name: string;
  value: string | null;
  cursor?: ExecOutcome;
}

export type ExportFormat = 'csv' | 'xlsx';

export interface ExportOptions {
  format: ExportFormat;
  delimiter: string;
  header: boolean;
  sheetName?: string;
}

/* Plans d'exécution */

export type WarningKind = 'full-scan' | 'hotspot' | 'misestimate' | 'spill';

export interface PlanWarning {
  kind: WarningKind;
  value?: number;
}

export interface PlanNode {
  id: number;
  operation: string;
  object?: string;
  details?: string[];
  cost?: number;
  rows?: number;
  actualRows?: number;
  actualMs?: number;
  loops?: number;
  share?: number;
  warnings?: PlanWarning[];
  children?: PlanNode[];
}

export interface Plan {
  root: PlanNode;
  raw: string;
  format: 'json' | 'xml' | 'text';
  analyzed: boolean;
  planningMs?: number;
  executionMs?: number;
}
