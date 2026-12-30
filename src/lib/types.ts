// Types échangés avec le moteur : miroir de crates/datanuki-core/src/types.rs et plan.rs
// (champs en camelCase, énumérations en kebab-case).

export type Provider =
  'sqlite' | 'postgres' | 'sql-server' | 'oracle' | 'mysql' | 'mariadb' | 'duckdb' | 'salesforce';

/** Ordre du choix de la base (fenêtre de connexion) : serveurs, puis fichiers locaux. */
export const PROVIDERS: Provider[] = [
  'sql-server',
  'postgres',
  'oracle',
  'mysql',
  'mariadb',
  'sqlite',
  'duckdb',
  'salesforce',
];

export const DEFAULT_PORTS: Record<Provider, number | null> = {
  sqlite: null,
  postgres: 5432,
  'sql-server': 1433,
  oracle: 1521,
  mysql: 3306,
  mariadb: 3306,
  duckdb: null,
  salesforce: null,
};

/** Base dans un fichier local (SQLite, DuckDB) plutôt que sur un serveur. */
export const isFileProvider = (provider: Provider) =>
  provider === 'sqlite' || provider === 'duckdb';

/**
 * Préfixe du jeton d'un mot de passe trouvé par l'import des connexions d'autres outils
 * (`import_vault.rs`) : le mot de passe reste dans le moteur, l'interface ne passe que ce jeton
 * à `saveConnection`, à la place du mot de passe.
 */
export const IMPORT_SECRET = 'import-secret:';

/** Fichier SQLite déclaré chiffré : sa clé tient lieu de mot de passe. */
export const isEncryptedFile = (c: Pick<ConnectionConfig, 'provider' | 'encrypted'>) =>
  c.provider === 'sqlite' && !!c.encrypted;

/**
 * La connexion demande-t-elle un mot de passe ? Pas pour un fichier (sauf SQLite chiffré : sa
 * clé) ni en authentification Windows (champ ou chaîne de connexion). Même règle que `check::needs_password` du moteur.
 */
export function needsPassword(
  c: Pick<ConnectionConfig, 'provider' | 'integrated' | 'connectionString' | 'entra' | 'encrypted'>,
) {
  if (isEncryptedFile(c)) return true;
  if (isFileProvider(c.provider) || c.integrated) return false;
  // Entra ID par Azure CLI : la session du poste (le principal de service a un secret).
  if (c.entra?.method === 'azure-cli') return false;
  if (
    /authentication=activedirectory(default|interactive|integrated)/.test(
      (c.connectionString ?? '').toLowerCase().replace(/\s+/g, ''),
    )
  )
    return false;
  const raw = (c.connectionString ?? '').toLowerCase().replace(/\s+/g, ' ');
  return !/integrated security=(true|sspi)|trusted_connection=(yes|true)|integratedsecurity=true/.test(
    raw,
  );
}

export type SslMode = 'disable' | 'prefer' | 'require' | 'verify-full';

/** Privilège d'administration d'une connexion Oracle (`CONNECT … AS SYSDBA`). */
export type OraclePrivilege =
  'sysdba' | 'sysoper' | 'sysbackup' | 'sysdg' | 'syskm' | 'sysrac' | 'sysasm';

export const ORACLE_PRIVILEGES: OraclePrivilege[] = [
  'sysdba',
  'sysoper',
  'sysbackup',
  'sysdg',
  'syskm',
  'sysrac',
  'sysasm',
];

/** Privilège d'après son nom (« SYSDBA », « sysoper »…), `null` s'il n'en est pas un. */
export function oraclePrivilege(name: string | null | undefined): OraclePrivilege | null {
  const value = (name ?? '').trim().toLowerCase();
  return (ORACLE_PRIVILEGES as string[]).includes(value) ? (value as OraclePrivilege) : null;
}

/**
 * Compte Oracle écrit à la manière de SQL*Plus ou de DataGrip (« sys as sysdba ») : nom et
 * privilège séparés (même règle que `ConnectionConfig::oracle_account` du moteur).
 */
export function splitOracleAccount(username: string): {
  username: string;
  privilege: OraclePrivilege | null;
} {
  const m = /^(.*\S)\s+as\s+(\w+)\s*$/i.exec(username.trim());
  const privilege = m ? oraclePrivilege(m[2]) : null;
  return privilege
    ? { username: m![1], privilege }
    : { username: username.trim(), privilege: null };
}

/** Manière de masquer une valeur : remplacée, derniers caractères gardés, ou jeton stable. */
export type MaskMethod = 'hide' | 'partial' | 'hash';

/** Règle de masquage d'une colonne (nom, `*` joker ; préfixe de table ignoré). */
export interface MaskRule {
  column: string;
  method: MaskMethod;
}

/** Masquage des données d'une connexion (démonstrations, bases de clients). */
export interface MaskingConfig {
  enabled: boolean;
  /** Détection automatique (noms et forme des valeurs) en plus des règles. */
  auto: boolean;
  rules?: MaskRule[];
}

export interface ConnectionConfig {
  id: string;
  name: string;
  provider: Provider;
  host: string;
  port: number | null;
  /** Base (PostgreSQL, SQL Server) ou nom de service (Oracle ; SID avec `sid`). */
  database: string;
  /**
   * Oracle : `database` est le SID de l'instance, pas un nom de service (le moteur se
   * connecte alors par un descripteur `(CONNECT_DATA=(SID=…))`).
   */
  sid?: boolean;
  username: string;
  /** Fichier de la base (SQLite). */
  file: string;
  /**
   * SQLite : fichier chiffré par SQLCipher ; sa phrase secrète ou sa clé est rangée au trousseau,
   * comme un mot de passe.
   */
  encrypted?: boolean;
  ssl: SslMode;
  /**
   * SQL Server : authentification Windows ; Oracle : authentification par le système
   * d'exploitation (`/ AS SYSDBA`, comptes OPS$). Sans compte ni mot de passe.
   */
  integrated: boolean;
  /** Oracle : connexion en SYSDBA, SYSOPER… ; absent : connexion normale. */
  privilege?: OraclePrivilege | null;
  /** Couleur de la connexion (onglet, bandeau) : production en rouge… */
  color: string | null;
  /** Dossier de rangement ; sous-dossiers séparés par « / » (« Clients/Acme »). */
  folder: string | null;
  /** Schémas affichés (arborescence, listes de schémas) ; absent : tous. */
  schemaFilter?: SchemaFilter | null;
  /**
   * Schéma courant à l'ouverture (compte applicatif dont les objets sont dans un autre
   * schéma) : arborescence, auto-complétion et IA ; absent : celui du compte.
   */
  schema?: string | null;
  /** Étiquettes libres (« prod », « client X »…) pour filtrer les connexions. */
  tags?: string[];
  /**
   * Chaîne de connexion gardée telle quelle (bases réseau), sans mot de passe : le moteur s'en
   * sert à la place de l'hôte, du port et de la base (voir `lib/connectionString.ts`).
   */
  connectionString?: string | null;
  /**
   * Salesforce : clé du client de l'application connectée (OAuth). Le jeton d'actualisation
   * obtenu à l'autorisation est rangé au trousseau, comme un mot de passe.
   */
  clientId?: string | null;
  /**
   * Environnement de la base : la production est signalée partout (onglet, feuille, barre
   * d'état) et ses instructions risquées demandent confirmation (`lib/safeguards.ts`).
   */
  environment?: ConnectionEnvironment | null;
  /**
   * Lecture seule : modifications refusées par l'interface et, là où la base le permet, par la
   * session (`Driver::set_read_only`) ; levée le temps d'une session (`setSessionWritable`).
   */
  readOnly?: boolean;
  /**
   * Oracle : Diagnostics Pack sous licence. Sans lui, aucune vue du pack (ASH, AWR) n'est lue
   * (bilan de santé) : leur seule lecture peut être relevée par un audit de licences.
   */
  diagnosticsPack?: boolean;
  /** Masquage des données, appliqué par le moteur (`masking.rs`). */
  masking?: MaskingConfig | null;
  /**
   * SQL Server / Azure SQL : authentification Microsoft Entra ID (session d'Azure CLI, ou
   * principal de service : application dans `username`, secret client comme mot de passe).
   */
  entra?: EntraAuth | null;
  /**
   * Tunnel SSH vers la base (serveur de rebond) ; absent : connexion directe. Son secret (mot
   * de passe ou phrase de passe de la clé) est au trousseau, jamais ici.
   */
  ssh?: SshTunnel | null;
}

/** Authentification Microsoft Entra ID (moteur : `entra::EntraAuth`, `entra.rs`). */
export type EntraMethod = 'azure-cli' | 'service-principal';
export interface EntraAuth {
  method: EntraMethod;
  /** Locataire (identifiant ou domaine) : obligatoire pour un principal de service. */
  tenant?: string | null;
}

/** Méthode Entra ID nommée par `Authentication=` d'une chaîne de connexion (comme le moteur). */
export function entraMethodOf(value: string | undefined): EntraMethod | null {
  const compact = (value ?? '').replace(/\s+/g, '').toLowerCase();
  if (
    ['activedirectorydefault', 'activedirectoryinteractive', 'activedirectoryintegrated'].includes(
      compact,
    )
  )
    return 'azure-cli';
  return compact === 'activedirectoryserviceprincipal' ? 'service-principal' : null;
}

/** Tunnel SSH d'une connexion (moteur : `ssh::SshTunnel`, `crates/datanuki-core/src/ssh.rs`). */
export interface SshTunnel {
  host: string;
  /** Absent : 22. */
  port?: number | null;
  username: string;
  auth: SshAuth;
  /** Clé privée (OpenSSH ou PEM), `~` compris. */
  keyFile?: string | null;
}

export type SshAuth = 'password' | 'key';

/** Environnement d'une connexion (moteur : `ConnectionEnvironment`). */
export type ConnectionEnvironment = 'development' | 'test' | 'production';
export const CONNECTION_ENVIRONMENTS: ConnectionEnvironment[] = [
  'development',
  'test',
  'production',
];

/** Schémas retenus pour une connexion (souvent un seul sous Oracle : un compte, un schéma). */
export interface SchemaFilter {
  /** Schéma courant après connexion (celui du compte), quel que soit son nom. */
  current: boolean;
  /** Noms retenus, casse ignorée. */
  names: string[];
}

/** Alias d'un `tnsnames.ora` (nom en majuscules) et son descripteur `(DESCRIPTION=…)`. */
export interface TnsAlias {
  name: string;
  descriptor: string;
}

/** `tnsnames.ora` trouvé sur le poste et ses alias, dans l'ordre du fichier. */
export interface TnsFile {
  path: string;
  aliases: TnsAlias[];
}

/** Vérification d'une connexion enregistrée (accueil). */
export interface ConnectionCheck {
  id: string;
  /** Répond, en erreur, ou mot de passe absent du trousseau (pas essayée). */
  status: 'ok' | 'failed' | 'missing-password';
  /** Durée de l'ouverture (ms). */
  ms: number | null;
  /** Produit et version annoncés par le serveur. */
  version: string | null;
  /** Erreur du moteur (code et détail). */
  error: unknown;
}

/** Connexion enregistrée : le mot de passe reste dans le trousseau du système. */
export interface SavedConnection extends ConnectionConfig {
  hasPassword: boolean;
  /** Secret du tunnel SSH enregistré au trousseau. */
  hasSshSecret?: boolean;
  /**
   * Provenance (partage reçu, collection d'équipe), tenue par le moteur : `at`, version prise
   * dans la collection ou publiée.
   */
  origin?: { id: string; at?: number };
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
  /** Dossier de la liste (« a/b » : imbriqués) ; absent : à la racine. */
  folder?: string | null;
  /** Épinglée : en tête de la liste et sur la carte de la connexion (accueil). */
  pinned?: boolean;
  /** Horodatages en millisecondes. */
  createdAt: number;
  updatedAt: number;
}

/**
 * Snippet : requête type rangée par dossier, proposée à toutes les bases, à celles d'un type
 * (`provider`) ou à une seule connexion (`connectionId`). `${nom}` : champ à remplir après
 * l'insertion.
 */
export interface Snippet {
  /** Vide à la première sauvegarde : le moteur en attribue un. */
  id: string;
  name: string;
  sql: string;
  folder?: string | null;
  provider?: Provider | null;
  /** Une seule connexion ; vide : selon `provider`. */
  connectionId: string;
  description?: string | null;
  /** Icône du panneau : un emoji, ou `lucide:<nom>` (`SNIPPET_ICONS`) ; absente : `{}`. */
  icon?: string | null;
  /** Couleur de l'icône (nom d'une couleur des connexions) ; absente : celle du thème. */
  color?: string | null;
  createdAt: number;
  updatedAt: number;
  /**
   * Interface seulement : nouveau snippet destiné à la bibliothèque d'équipe (un snippet
   * d'équipe enregistré se reconnaît à son identifiant `team:…`, `lib/library.ts`).
   */
  library?: boolean;
}

/**
 * Réponse de l'assistant IA gardée dans l'historique de sa connexion (moteur : `answers.rs`,
 * 300 au plus par connexion).
 */
export interface SavedAiAnswer {
  id: string;
  connectionId: string;
  /** Début de l'instruction concernée. */
  name: string;
  kind: string;
  sql: string;
  /** Tâche envoyée au modèle (`AiSqlTask`). */
  task: unknown;
  text: string;
  sheetId?: string | null;
  sheetTitle?: string | null;
  model?: string | null;
  cancelled?: boolean;
  createdAt: number;
  updatedAt: number;
}

/**
 * Instantané d'un bilan de santé, gardé par connexion et par schéma (moteur : `checkups.rs`,
 * 30 au plus par schéma) ; `results` : `SnapshotResult[]` de `lib/checkup/history.ts`.
 */
export interface SavedCheckupSnapshot {
  id: string;
  connectionId: string;
  /** Schéma du bilan. */
  name: string;
  provider: string;
  serverVersion: string;
  /** Fin du bilan (ms). */
  at: number;
  results: unknown;
  createdAt: number;
  updatedAt: number;
}

/** Code à saisir dans le navigateur pour autoriser Datanuki dans Salesforce (flux « device »). */
export interface SalesforceDeviceCode {
  userCode: string;
  verificationUri: string;
  deviceCode: string;
  /** Secondes entre deux interrogations. */
  interval: number;
}

/**
 * État d'une autorisation Salesforce. Donnée : `grant` se passe à la place du mot de passe
 * (le jeton d'actualisation reste dans le moteur, puis va au trousseau).
 */
export interface SalesforcePoll {
  status: 'pending' | 'slow-down' | 'done';
  grant?: string;
  username?: string;
}

/** Contenu d'un environnement exporté (moteur : `environment.rs`). */
export interface EnvironmentSummary {
  appVersion: string;
  exportedAt: number;
  connections: number;
  passwords: number;
  aiKeys: number;
  worksheets: number;
  snippets: number;
  diagrams: number;
  answers: number;
  checkups: number;
  ui: number;
}

/** Options d'un export ou d'un import : secrets du trousseau compris ou non. */
/** Connexion d'un partage, lue avant l'import : jamais le mot de passe. */
export interface PreviewConnection {
  config: ConnectionConfig;
  hasPassword: boolean;
  /** Identifiant chez qui la partage (absent d'un partage d'avant 0.10). */
  origin?: string;
}

/** Partage lu avant l'import (phrase de passe vérifiée) : une connexion ou plusieurs. */
export interface SharePreview {
  connections: PreviewConnection[];
  /** Date du partage, en millisecondes. */
  sharedAt: number;
  /** Fin de validité, en millisecondes ; absente : sans limite. */
  expiresAt?: number;
}

/**
 * Connexion choisie à l'import d'un partage : son rang, et le nom qu'elle prendra, ou la connexion
 * du poste qu'elle met à jour (`replace` : identifiant, son nom ne change pas).
 */
export interface SharePick {
  index: number;
  name: string;
  replace?: string;
}

/** Connexion de la collection d'équipe (moteur : `collection.rs`), sans son mot de passe. */
export interface CollectionEntry {
  id: string;
  config: ConnectionConfig;
  hasPassword: boolean;
  /** Date de publication (millisecondes) : sa version. */
  updatedAt: number;
}

/** Dossier de la collection : absente, verrouillée (phrase à donner), ou son contenu. */
export interface CollectionView {
  exists: boolean;
  locked: boolean;
  entries: CollectionEntry[];
  /** Fichiers illisibles : abîmés, ou en conflit de fusion. */
  unreadable: number;
}

/** Connexion prise dans la collection : nouvelle (`name`), ou mise à jour de `replace`. */
export interface CollectionPick {
  id: string;
  name?: string;
  replace?: string;
}

/** Connexion publiée ; `expected` : version affichée (absente : pas encore dans la collection). */
export interface Publication {
  connectionId: string;
  expected?: number;
}

/** Partage importé : connexions ajoutées, et celles qui n'ont pas pu l'être. */
export interface ImportedShare {
  saved: SavedConnection[];
  failed: { name: string; error: unknown }[];
}

export interface EnvironmentSecrets {
  passwords: boolean;
  aiKeys: boolean;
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
  | 'event'
  | 'job';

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
    'job',
  ],
  mysql: ['table', 'view', 'procedure', 'function', 'trigger', 'event'],
  mariadb: ['table', 'view', 'procedure', 'function', 'trigger', 'event', 'sequence'],
  duckdb: ['table', 'view', 'function', 'sequence', 'type', 'index'],
  salesforce: ['table'],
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

/**
 * État particulier d'un objet (`ObjectState` du moteur) : erreurs de compilation, désactivé,
 * à reconstruire ou rafraîchir, contrainte aux lignes non vérifiées, vue en retard, tâche
 * planifiée en cours ou en échec.
 */
export type ObjectState =
  'error' | 'disabled' | 'unusable' | 'not-validated' | 'stale' | 'running' | 'failed';

export interface DbObject {
  schema: string;
  name: string;
  kind: ObjectKind;
  parent?: string;
  detail?: string;
  invalid?: boolean;
  /** Autres états à signaler, plusieurs à la fois ; absent d'un objet actif et valide. */
  states?: ObjectState[];
  /** Commentaire d'une table ou d'une vue (infobulle de l'arborescence). */
  comment?: string | null;
  /**
   * Package ou type (Oracle) qui a un corps : sa spécification et son corps, avec l'état de
   * chacun ; absent quand le code est d'un seul tenant.
   */
  parts?: ObjectPart[];
}

/** Partie du code d'un package ou d'un type : spécification (en-tête) ou corps. */
export type SourcePart = 'spec' | 'body';

export interface ObjectPart {
  part: SourcePart;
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

/* Débogueur PL/SQL (Oracle, moteur : `drivers/oracle_debug.rs`) */

/** Unité PL/SQL stockée : type d'ALL_SOURCE (`PROCEDURE`, `FUNCTION`, `PACKAGE BODY`…). */
export interface DebugUnit {
  owner: string;
  name: string;
  kind: string;
}

export interface DebugBreakpoint {
  unit: DebugUnit;
  line: number;
}

export interface DebugRequest {
  sessionId: string;
  block: string;
  breakpoints: DebugBreakpoint[];
}

export type DebugAction = 'continue' | 'step-over' | 'step-into' | 'step-out';

/** Niveau de la pile (`unit` absent : le bloc anonyme lancé). */
export interface DebugFrame {
  unit: DebugUnit | null;
  line: number;
}

export interface DebugState {
  terminated: boolean;
  /** `breakpoint`, `line`, `starting`, `exception`, `exit`, `abort`… */
  reason: string;
  /** Pile, la plus récente d'abord. */
  frames: DebugFrame[];
  output?: string[];
  error?: string;
  /** Points d'arrêt refusés (ligne non exécutable, unité compilée sans DEBUG). */
  rejected?: DebugBreakpoint[];
}

export interface DebugValue {
  name: string;
  value: string | null;
  /** `ok`, `null`, `no-debug-info`, `unknown`, `bad-frame` ou un code de DBMS_DEBUG. */
  status: string;
}

/**
 * Statistiques de l'optimiseur d'une table (moteur : `Driver::table_stats`) : date de leur
 * dernier calcul, lignes estimées ; dates en heure du serveur, `AAAA-MM-JJ HH:MM:SS`.
 */
export interface TableStats {
  /** Dernier calcul (DBMS_STATS, ANALYZE, UPDATE STATISTICS). */
  analyzed: string | null;
  /** Dernier calcul automatique (autovacuum de PostgreSQL). */
  autoAnalyzed: string | null;
  /** Lignes estimées par les statistiques. */
  rows: number | null;
  /** Lignes modifiées depuis le dernier calcul (approximatif). */
  modified: number | null;
  /** Périmées d'après la base (Oracle). */
  stale: boolean | null;
  /** Verrouillées (Oracle) : jamais recalculées d'office. */
  locked: boolean | null;
}

/** Index, clés étrangères et contraintes CHECK d'une table (fenêtre de conception). */
export interface TableDesign {
  indexes: IndexInfo[];
  foreignKeys: ForeignKeyInfo[];
  checks: CheckInfo[];
  /** Seulement pour la partie `triggers` (`tableDesignPart`). */
  triggers?: TriggerInfo[];
}

/** Moment d'un déclencheur ; `compound` : déclencheur composé d'Oracle. */
export type TriggerTiming = 'before' | 'after' | 'instead-of' | 'compound';
export type TriggerEvent = 'insert' | 'update' | 'delete' | 'truncate';

/** Déclencheur d'une table (onglet « Déclencheurs » du concepteur). */
export interface TriggerInfo {
  name: string;
  /** `null` : moment non reconnu. */
  timing: TriggerTiming | null;
  events: TriggerEvent[];
  /** Une fois par ligne plutôt qu'une fois par instruction. */
  forEachRow: boolean;
  enabled: boolean;
  /** Script de création ; `null` s'il est illisible (SQL Server WITH ENCRYPTION). */
  definition: string | null;
}

/* ── Comparaison de schémas (moteur : `compare.rs`) ─────────────────────── */

/** Ce qu'un instantané lit en plus des tables, vues et colonnes. */
export interface SnapshotOptions {
  /** Index, clés étrangères et contraintes CHECK des tables. */
  design: boolean;
  /** Routines, séquences, déclencheurs… et définitions (vues comprises). */
  programmable: boolean;
}

/** Table, vue ou vue matérialisée d'un instantané, avec ses colonnes. */
export interface SnapshotTable {
  name: string;
  kind: ObjectKind;
  comment?: string;
  columns: ColumnInfo[];
  design?: TableDesign;
  /** Définition d'une vue. */
  source?: string;
}

/** Routine, package, séquence, déclencheur, type, synonyme… d'un instantané. */
export interface SnapshotObject {
  name: string;
  kind: ObjectKind;
  /** Table d'un déclencheur. */
  parent?: string;
  /** Arguments d'une routine surchargée (PostgreSQL) : font partie de son identité. */
  detail?: string;
  source?: string;
}

export interface SchemaSnapshot {
  provider: Provider;
  schema: string;
  tables: SnapshotTable[];
  objects: SnapshotObject[];
  /** Durée de la lecture (ms). */
  elapsed: number;
}

/** Fichier d'un schéma exporté (`lib/schemaFiles.ts`) : chemin relatif (`/`), texte. */
export interface SchemaFile {
  path: string;
  text: string;
}

/** Bilan d'un export de schéma en fichiers. */
export interface SchemaFolderSummary {
  /** Fichiers créés ou modifiés. */
  written: number;
  /** Fichiers déjà identiques. */
  unchanged: number;
  /** Fichiers d'objets disparus depuis l'export précédent, retirés. */
  removed: number;
}

/** Dossier de schéma relu : manifeste et `.sql` (chemin relatif → texte). */
export interface SchemaFolderContent {
  manifest: string;
  files: Record<string, string>;
}

export type SnapshotStep = 'tables' | 'columns' | 'design' | 'objects' | 'sources';

/**
 * Comparaison des lignes d'une table : un SELECT par côté, mêmes colonnes dans le même
 * ordre, les `keyColumns` premières formant la clé (triées par elle).
 */
export interface DataRequest {
  sessionA: string;
  sqlA: string;
  sessionB: string;
  sqlB: string;
  keyColumns: number;
  /** Différences gardées (les compteurs comptent tout). */
  maxDifferences: number;
}

export type RowDiffKind = 'changed' | 'only-a' | 'only-b';

/** Ligne différente : ses deux versions (une seule d'un côté) et les colonnes qui diffèrent. */
export interface RowDiff {
  kind: RowDiffKind;
  a?: Row;
  b?: Row;
  changed?: number[];
}

export interface DataDiff {
  rowsA: number;
  rowsB: number;
  same: number;
  changed: number;
  onlyA: number;
  onlyB: number;
  /** Lignes de même clé en double d'un côté (clé non unique). */
  duplicates: number;
  differences: RowDiff[];
  /** Plus de différences que celles gardées. */
  truncated: boolean;
  elapsed: number;
}

/** Comparaison de deux résultats de requête (moteur : `compare_result_rows`). */
export interface ResultDiff {
  /** Colonnes comparées, celles de la clé d'abord (ordre des valeurs de `diff`). */
  columns: string[];
  keyColumns: number;
  /** Colonnes d'un seul côté, laissées de côté. */
  onlyA: string[];
  onlyB: string[];
  diff: DataDiff;
}

export interface DataProgress {
  rowsA: number;
  rowsB: number;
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
  /** Commentaire de la colonne (COMMENT ON, MS_Description, COMMENT de MySQL). */
  comment?: string | null;
  /** Valeur reprise à chaque modification de la ligne (ON UPDATE de MySQL et MariaDB). */
  onUpdate?: string | null;
}

/**
 * Requête simple sur une table, découpée pour ne lire d'abord que le début de ses documents
 * (`lib/documentQuery.ts`, moteur `documents.rs`).
 */
export interface DocumentQuery {
  schema: string;
  table: string;
  /** Table telle qu'elle est écrite dans la requête. */
  source: string;
  /** Texte avant la liste des colonnes (`SELECT TOP 10 `), puis à partir de FROM. */
  before: string;
  items: DocumentItem[];
  after: string;
  /** À partir de ORDER BY. */
  orderBy?: string;
}

/** Élément de la liste d'un SELECT : `*`, une colonne (et son alias), ou une expression. */
export interface DocumentItem {
  text: string;
  /** Alias de la table devant la colonne, point compris (`d.`), ou vide. */
  qualifier: string;
  star?: boolean;
  /** Nom de la colonne dans le catalogue. */
  column?: string;
  expression?: string;
  alias?: string;
}

/** Colonnes détaillées d'une table ou d'une vue (`schemaColumns` : tout un schéma). */
export interface TableColumnInfo {
  table: string;
  columns: ColumnInfo[];
  /** Commentaire de la table ou de la vue. */
  comment?: string | null;
}

export interface TableColumns {
  table: string;
  kind: ObjectKind;
  columns: string[];
  /**
   * Vue du dictionnaire (Oracle : USER_TABLES, V$SESSION…), hors du schéma : proposée à
   * l'écriture, jamais prise pour un objet du schéma (définition, concepteurs).
   */
  system?: boolean;
}

/**
 * Fonction, procédure ou package d'un schéma, pour l'auto-complétion. Membre d'un package
 * (Oracle) : `package` le nomme ; une entrée par surcharge.
 */
export interface RoutineName {
  name: string;
  package?: string;
  kind: ObjectKind;
  /** Noms des paramètres, dans l'ordre. */
  arguments: string[];
}

export type ValueKind = 'number' | 'text' | 'bool' | 'date' | 'binary' | 'json' | 'other';

export interface ColumnMeta {
  name: string;
  typeName: string;
  kind: ValueKind;
  /** Valeurs masquées par le moteur (masquage des données de la connexion) : non modifiables. */
  masked?: boolean;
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
  /**
   * Connexion trouvée coupée et rouverte, l'instruction relancée dessus (elle n'avait pas
   * atteint le serveur, ou ne modifiait rien).
   */
  reconnected?: boolean;
}

/** Résultat limité complété par la suite de sa lecture (`backend.fetchMore`). */
export interface MoreRows {
  /** Lignes du résultat, celles-ci comprises. */
  rowCount: number;
  truncated: boolean;
  elapsedMs: number;
}

/** Prérequis du poste (`src-tauri/src/prerequisites.rs`). */
export interface Prerequisites {
  os: 'windows' | 'macos' | 'linux';
  /** `x86_64`, `aarch64`. */
  arch: string;
  /** Linux : distribution (`ubuntu`…), parentes (`debian`…), version. */
  distribution: { id: string; like: string[]; version: string | null; name: string | null } | null;
  oracle: {
    /** Version du client chargé ; `null` : introuvable (`error` dit pourquoi). */
    version: string | null;
    error: string | null;
    /** Dossier choisi dans les réglages. */
    directory: string | null;
    /** Dossier changé après le chargement : pris en compte au prochain lancement. */
    restartNeeded: boolean;
  };
  /** Linux : libaio (`t64Only` : seule libaio.so.1t64, lien à créer). */
  libaio: { found: boolean; t64Only: string | null } | null;
  /** Trousseau du système inutilisable : le message reçu. */
  keyringError: string | null;
  azureCli: boolean;
}

/** Session vérifiée : connexion rouverte (elle était coupée), transaction alors perdue. */
export interface SessionHealth {
  reopened: boolean;
  transactionLost: boolean;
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

export type ExportFormat = 'csv' | 'xlsx' | 'json' | 'sql' | 'markdown' | 'parquet';
export const EXPORT_FORMATS: ExportFormat[] = ['xlsx', 'csv', 'json', 'parquet', 'sql', 'markdown'];

export interface ExportOptions {
  format: ExportFormat;
  delimiter: string;
  header: boolean;
  sheetName?: string;
  /** Texte d'une valeur NULL (CSV, Markdown) ; absent : vide. */
  nullText?: string | null;
  /** Table des INSERT (SQL), déjà citée et qualifiée. */
  table?: string | null;
  /** Base dont les INSERT suivent l'écriture (littéraux, noms de colonnes). */
  provider?: Provider | null;
}

/** Bilan d'un export complet : lignes écrites, coupé à la limite d'Excel. */
export interface ExportSummary {
  rows: number;
  truncated: boolean;
}

/* Plans d'exécution */

export type WarningKind = 'full-scan' | 'hotspot' | 'misestimate' | 'spill' | 'non-selective';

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
  /** Plan retenu par la base parmi des plans candidats (Salesforce). */
  chosen?: boolean;
  /**
   * Lectures du sous-arbre, plan réel, en blocs : `logical`, tous ceux que la requête a demandés
   * (PostgreSQL hit + read, Oracle buffer gets, SQL Server logical reads) ; `physical`, ceux
   * qu'il a fallu lire sur disque.
   */
  buffers?: PlanBuffers;
  children?: PlanNode[];
}

export interface PlanBuffers {
  logical: number;
  physical: number;
}

/** Index manquant signalé par la base (SQL Server : `MissingIndexGroup` du plan). */
export interface MissingIndex {
  schema: string;
  table: string;
  /** Colonnes comparées par égalité, puis par inégalité, puis à inclure (INCLUDE). */
  equality: string[];
  inequality: string[];
  include: string[];
  /** Gain estimé par la base (%). */
  impact?: number;
}

export interface Plan {
  root: PlanNode;
  raw: string;
  format: 'json' | 'xml' | 'text';
  analyzed: boolean;
  planningMs?: number;
  executionMs?: number;
  /** Index manquants signalés par la base (SQL Server). */
  missingIndexes?: MissingIndex[];
  /** Mesures de l'exécution (plan réel), dans l'ordre d'affichage. */
  statistics?: PlanStat[];
}

/** Mesure d'une exécution (`plan.rs`, `StatKind`) ; unités dans `lib/planStats.ts`. */
export type StatKind =
  | 'logical-reads'
  | 'consistent-gets'
  | 'current-gets'
  | 'physical-reads'
  | 'read-ahead'
  | 'lob-reads'
  | 'blocks-dirtied'
  | 'temp-read'
  | 'temp-written'
  | 'redo-size'
  | 'wal-size'
  | 'work-memory'
  | 'granted-memory'
  | 'peak-memory'
  | 'bytes-read'
  | 'temp-space'
  | 'cpu-time'
  | 'io-time'
  | 'recursive-calls'
  | 'sorts-memory'
  | 'sorts-disk'
  | 'parallelism'
  | 'rows-scanned'
  | 'rows-indexed'
  | 'rows-sorted'
  | 'sort-passes'
  | 'temp-tables'
  | 'temp-disk-tables';

export interface PlanStat {
  kind: StatKind;
  value: number;
}

/* Aides IA (application : src-tauri/src/ai.rs, assist.rs ; reprises de Makeneko) */

/**
 * Fournisseur d'IA : Claude, OpenAI, Gemini (clé d'API), GitHub Copilot (sa CLI), modèle
 * local (serveur compatible OpenAI : LM Studio, Ollama…) ou point d'accès compatible OpenAI
 * avec une clé personnelle (Azure OpenAI, Mistral, OpenRouter… ; repris de Kodama).
 */
export type AiService = 'anthropic' | 'openai' | 'gemini' | 'copilot' | 'local' | 'compatible';

/** Fournisseur à clé d'API et à adresse connue (modèles proposés par l'application). */
export type AiKeyedService = Exclude<AiService, 'copilot' | 'local' | 'compatible'>;

/** Clés enregistrées (les clés elles-mêmes ne quittent jamais le moteur). */
export interface AiStatus {
  anthropicKey: boolean;
  openaiKey: boolean;
  geminiKey: boolean;
  /** Clé du point d'accès compatible OpenAI. */
  compatibleKey: boolean;
}

/** GitHub Copilot CLI : installée (trouvée) ou non, et sa version. */
export interface CopilotStatus {
  installed: boolean;
  version: string | null;
  /**
   * Identification que la CLI utilisera, lue sur la machine sans requête (`null` ou absente :
   * aucune, connexion à faire). Ne dit pas si le jeton est encore accepté.
   */
  auth?: CopilotAuth | null;
}

export interface CopilotAuth {
  /** Variable d'environnement, `copilot login` ou session de GitHub CLI. */
  source: 'env' | 'login' | 'gh';
  login: string | null;
  /** Hôte, ou nom de la variable d'environnement. */
  detail: string | null;
}

/** Code à saisir sur la page de GitHub pour connecter la CLI (`copilot login --device-code`). */
export interface CopilotDeviceCode {
  url: string;
  code: string;
}

/**
 * Règle du poste (`DATANUKI_AI`) : aides désactivées, modèle local seulement, jamais
 * d'échantillon de données (`noData`).
 */
export interface AiPolicy {
  disabled: boolean;
  localOnly: boolean;
  noData: boolean;
}

/** Morceau de texte reçu pour la demande `opId` (évènement `datanuki://ai`). */
export interface AiChunk {
  opId: string;
  text: string;
}

/** Réponse complète, et si elle a été interrompue. */
export interface AiText {
  text: string;
  cancelled: boolean;
}

/** Fournisseur, modèle et langue d'une demande. */
export interface AiOptions {
  provider: AiService;
  model: string;
  /** Adresse du serveur, pour un modèle local ou un point d'accès compatible. */
  endpoint?: string;
  /** Langue de la réponse, en anglais (« French »). */
  language: string;
}

/** Ce qui est demandé au modèle (voir `SqlTask` dans src-tauri/src/ai.rs). */
export type AiSqlTask =
  /** `snippet` : requête d'un snippet, avec des champs `${nom}` pour les valeurs à saisir. */
  | { kind: 'write'; instruction: string; current: string; snippet?: boolean }
  /**
   * Discussion libre (panneau « Assistant IA », vue « Discussion ») : la question, les échanges
   * précédents de la discussion, et l'instruction jointe (`sql`, vide sinon). `thread` et
   * `sampled` ne servent qu'à l'interface (gardés avec la réponse, ignorés par le moteur) : la
   * discussion de l'échange, et le nombre de tables dont un échantillon était joint.
   */
  | {
      kind: 'chat';
      question: string;
      history: { question: string; answer: string }[];
      sql: string;
      thread?: string;
      sampled?: number;
    }
  | { kind: 'explain-error'; sql: string; error: string }
  | { kind: 'explain-query'; sql: string }
  | { kind: 'explain-plan'; sql: string; plan: string }
  | { kind: 'optimize'; sql: string; plan?: string }
  | {
      kind: 'pick-objects';
      instruction: string;
      target: AiPickTarget;
      /** Fonctions et procédures proposées, une par ligne (modèle seulement). */
      routines?: string;
      /** Objets déjà retenus (`schéma.nom`). */
      current?: string[];
    }
  | { kind: 'review-model'; model: string; changes?: string }
  | { kind: 'explain-changes'; model: string; changes: string }
  | { kind: 'propose-model-changes'; model: string; instruction?: string; review?: string }
  | { kind: 'propose-comments'; targets: string[]; instruction?: string; overwrite?: boolean }
  /**
   * Modélisation (`lib/modeler/`) : tables à créer ou à changer d'après une demande, en JSON,
   * contrôlées puis relues avant tout script ; `empty` : aucune table encore ; `history` :
   * demandes précédentes, la structure envoyée portant déjà leurs changements retenus.
   */
  | {
      kind: 'design-schema';
      instruction: string;
      empty: boolean;
      history: { request: string; note: string }[];
    }
  /**
   * Bilan de santé (`lib/checkup/ai.ts`) : un constat à expliquer, ou les constats d'un bilan à
   * résumer en plan d'action ; `sql` : script proposé (vide pour un résumé), `title` : titre de
   * la réponse dans le panneau. Littéraux des requêtes remplacés par `?`.
   */
  | { kind: 'explain-finding'; sql: string; title: string; finding: string }
  | { kind: 'checkup-summary'; sql: string; title: string; findings: string }
  /**
   * Diagnostic guidé (`lib/diagnosis/`) : le symptôme, l'heure locale, le catalogue des lectures
   * permises et les étapes déjà faites (résultats sans littéraux) ; `last` : conclure sans
   * nouvelle lecture. Le modèle répond par une demande de lectures (JSON) ou le diagnostic.
   */
  | {
      kind: 'diagnose';
      symptom: string;
      now: string;
      tools: string;
      steps: { reason: string; results: string }[];
      last: boolean;
    };

/** Objets choisis par l'IA pour un modèle Entity Framework, ou pour un diagramme. */
export type AiPickTarget = 'model' | 'diagram';

/** Demande SQL : base visée et structure du schéma (jamais de données), puis la tâche. */
export interface AiSqlRequest extends AiOptions {
  /** Base et version (« PostgreSQL 17.2 »). */
  database: string;
  schema: string;
  /** Tables, colonnes, clés et index utiles, en texte (`lib/aiContext.ts`). */
  tables: string;
  task: AiSqlTask;
  /**
   * Écriture pour plusieurs bases (« Exécuter sur plusieurs bases ») : leur nombre et leur
   * nature seulement (« SQL Server »), jamais leurs noms ni leurs données.
   */
  targets?: { count: number; databases: string[] };
  /**
   * Échantillon de données (option de Réglages › IA, choisi à chaque demande) : quelques lignes
   * des tables utiles, en texte (`lib/aiSamples.ts`), colonnes sensibles masquées.
   */
  samples?: string;
}

/* ── Import de données (moteur : `import.rs`) ───────────────────────────── */

/** Lecture d'un fichier à importer ; séparateur et encodage absents : reconnus. */
/** Nature d'un fichier de données ouvert comme une base (issue #15). */
export type DataFileKind = 'csv' | 'json' | 'parquet' | 'workbook';

/** Fichier rattaché à la base DuckDB d'un onglet : ses vues, ou les tables de ses feuilles. */
export interface AttachedFile {
  path: string;
  kind: DataFileKind;
  objects: string[];
}

/** Famille d'une base attachée à un onglet DuckDB (`attach.rs`). */
export type AttachKind = 'postgres' | 'mysql' | 'sqlite' | 'duckdb';

/** Base attachée à un onglet DuckDB, en lecture seule : son nom dans les requêtes. */
export interface AttachedDatabase {
  alias: string;
  kind: AttachKind;
}

/** Fichiers déposés sur la fenêtre : scripts (lus) et fichiers de données (chemins). */
export interface DroppedFiles {
  sql: SqlFile[];
  data: string[];
}

export interface ReadOptions {
  path: string;
  sheet?: string | null;
  delimiter?: string | null;
  encoding?: string | null;
  header: boolean;
}

export interface DataPreview {
  /** Feuilles d'un classeur (vide pour un CSV) et celle lue. */
  sheets: string[];
  sheet: string | null;
  delimiter: string | null;
  encoding: string | null;
  columns: string[];
  rows: (string | null)[][];
  /** Lignes de données en tout (en-tête exclu). */
  total: number;
}

export type ImportKind = 'text' | 'number' | 'date' | 'bool';

export interface ImportColumn {
  /** Nom tel qu'il s'écrit dans la requête. */
  name: string;
  kind: ImportKind;
  /** Rang de la colonne du fichier. */
  source: number;
}

export interface ImportRequest {
  sessionId: string;
  /** Table telle qu'elle s'écrit dans la requête. */
  table: string;
  columns: ImportColumn[];
  read: ReadOptions;
  emptyAsNull: boolean;
  dayFirst: boolean;
  truncate: boolean;
}

/* ── Copie vers une autre connexion (moteur : `copy.rs`) ────────────────── */

/** Nature d'une colonne de la table cible : décide de l'écriture des valeurs. */
export type CopyKind = 'text' | 'number' | 'date' | 'bool' | 'binary';

export interface CopyColumn {
  /** Nom tel qu'il s'écrit dans la requête. */
  name: string;
  kind: CopyKind;
  /** Rang de la colonne de la requête. */
  source: number;
  /** Décimales de seconde acceptées par un type plus strict que sa base (`datetime` : 3). */
  fraction?: number | null;
}

export interface CopyRequest {
  /** Session de l'onglet, où la requête est lue. */
  sourceSession: string;
  /** Session ouverte pour la copie sur la connexion cible. */
  targetSession: string;
  query: string;
  /** Table cible telle qu'elle s'écrit dans la requête. */
  table: string;
  columns: CopyColumn[];
  /** Valeurs de la source gardées dans une colonne numérotée par la base. */
  identity: boolean;
  /** Table vidée d'abord, dans la même transaction. */
  emptyFirst: boolean;
  /** Création de la table, avant les lignes. */
  prepare: string[];
  /** Après les lignes : index, clés étrangères, suite d'une séquence. */
  finish: string[];
  /** Suppression de la table créée, là où sa création est déjà validée. */
  undo: string[];
}

export interface CopyResult {
  rows: number;
  /** Colonnes de la source copiées masquées. */
  masked: string[];
}

/* ── Extraction d'un sous-ensemble (issue #13) ───────────────────────────── */

/** Sorte de valeur inventée à la place d'une valeur sensible (moteur : `anonymize.rs`). */
export type FakeMethod =
  | 'first-name'
  | 'last-name'
  | 'full-name'
  | 'company'
  | 'email'
  | 'phone'
  | 'address'
  | 'city'
  | 'iban'
  | 'card'
  | 'shape'
  | 'random'
  | 'text'
  | 'birth-date'
  | 'date'
  | 'empty';

export interface FakeColumn {
  /** Absent : valeur gardée. */
  method: FakeMethod | null;
  kind: CopyKind;
  /** Longueur acceptée par la colonne. */
  max?: number | null;
  /** Deux valeurs différentes ne donnent jamais le même remplacement. */
  unique: boolean;
  /** Colonnes portant les mêmes valeurs (une clé et celles qui la désignent). */
  domain?: number | null;
  /** Valeur neutre d'une colonne obligatoire (`empty`). */
  neutral?: string | null;
}

export interface SubsetRequest {
  sessionId: string;
  tables: {
    /** Table telle qu'elle s'écrit dans la requête. */
    name: string;
    columns: { name: string; label: string; kind: CopyKind; sample: boolean }[];
    /** Colonnes qui désignent une ligne. */
    key: number[];
  }[];
  relations: {
    table: number;
    columns: number[];
    refTable: number;
    refColumns: number[];
    /** Suivie aussi vers les lignes liées. */
    down: boolean;
  }[];
  start: number;
  /** Requête qui donne les clés des lignes de départ. */
  query: string;
  /** Lignes liées gardées au plus par table. */
  maxRows: number | null;
}

/** Forme reconnue aux valeurs ; `null` : colonne protégée par le masquage de la connexion. */
export type DetectedShape = 'email' | 'iban' | 'card' | 'phone';

export interface SubsetFound {
  id: string;
  /** Lignes trouvées, par table de la demande. */
  rows: number[];
  /** Tables où la limite a été atteinte. */
  truncated: number[];
  detected: { table: number; column: number; shape: DetectedShape | null }[];
}

export interface SubsetWriteTable {
  /** Rang de la table dans la recherche. */
  index: number;
  table: string;
  columns: CopyColumn[];
  /** Une entrée par colonne de la source. */
  fakes: FakeColumn[];
  identity: boolean;
  /** Clés étrangères d'une boucle entre tables, remplies à la fin (rangs des colonnes). */
  deferred: number[][];
  /** Clés étrangères vers la table elle-même. */
  own: number[][];
  prepare: string[];
  finish: string[];
  undo: string[];
}

export interface SubsetWriteRequest {
  subset: string;
  /** Session ouverte sur la connexion cible, sinon un script (`path`). */
  targetSession?: string | null;
  path?: string | null;
  tables: SubsetWriteTable[];
  /** Lignes déjà dans la cible (même clé) laissées telles quelles. */
  skipExisting: boolean;
}

export interface SubsetWritten {
  rows: number[];
  skipped: number[];
  /** Colonnes remplacées d'office (masquage de la connexion). */
  protected: string[];
}

/**
 * Mécanisme de notification écouté (moteur : `notifications::ListenKind`) : LISTEN / NOTIFY de
 * PostgreSQL ; alertes, tubes, files AQ et changements (CQN) d'Oracle ; files Service Broker
 * de SQL Server.
 */
export type ListenKind =
  | 'pg-notify'
  | 'oracle-alert'
  | 'oracle-pipe'
  | 'oracle-queue'
  | 'oracle-change'
  | 'sql-server-queue';

export interface ListenRequest {
  sessionId: string;
  kind: ListenKind;
  /** Canaux, alertes, tubes, file (une seule) ou, pour CQN, requêtes enregistrées. */
  sources: string[];
  /** File AQ multi-consommateurs : abonné qui lit les messages. */
  consumer?: string | null;
  /** File AQ : parcourir sans retirer. */
  browse?: boolean;
}

/** Information d'une notification, traduite par l'interface. */
export type NotificationField =
  | 'sender'
  | 'message-type'
  | 'conversation'
  | 'message-id'
  | 'correlation'
  | 'priority'
  | 'attempts'
  | 'operation'
  | 'rowid'
  | 'event'
  | 'query';

/** Notification reçue de la base. */
export interface DbNotification {
  kind: ListenKind;
  /** Canal, alerte, tube, file ou table d'où elle vient. */
  source: string;
  payload: string | null;
  details: { name: NotificationField; value: string }[];
}

/** Notification d'essai envoyée depuis l'interface. */
export interface NotifyMessage {
  sessionId: string;
  kind: ListenKind;
  target: string;
  payload: string;
}

/** Nature du lien entre deux objets (moteur : `DependencyKind`). */
export type DependencyKind =
  'foreign-key' | 'code' | 'trigger' | 'default' | 'constraint' | 'synonym' | 'other';

/** Objet lié à un autre : celui dont il dépend, ou qui dépend de lui. */
export interface ObjectDependency {
  schema: string;
  name: string;
  kind: ObjectKind;
  /** Table d'un déclencheur. */
  parent?: string;
  via: DependencyKind;
  /** Nom de la clé étrangère, signature d'une fonction… */
  detail?: string;
}

/** Sens des dépendances d'un objet, lus chacun à part. */
export type DependencyDirection = 'uses' | 'used-by';

/** Partie de la conception d'une table, lue à part par le concepteur. */
export type DesignPart = 'indexes' | 'foreign-keys' | 'checks' | 'triggers';

/** État d'une exécution nommée (`runState`). */
export type RunStatus = 'waiting' | 'started' | 'unknown';

/** Erreur (ou avertissement) de compilation, comme SHOW ERRORS de SQL*Plus. */
export interface CompileError {
  line: number;
  position: number;
  text: string;
  warning?: boolean;
}

/** Objet invalide (Oracle : à recompiler) et ses erreurs de compilation. */
export interface InvalidObject {
  object: DbObject;
  /** Type de la base (« PACKAGE BODY », « VIEW »…), celui que `recompile` attend. */
  objectType: string;
  errors: CompileError[];
}

/**
 * Unité compilée d'un objet (la spécification et le corps d'un package en sont deux) : son état
 * et ses erreurs, montrées dans le code affiché.
 */
export interface CompiledUnit {
  /** Type de la base (« PACKAGE BODY », « VIEW »…). */
  objectType: string;
  valid: boolean;
  errors: CompileError[];
}

export interface CompileOutcome {
  valid: boolean;
  errors: CompileError[];
}

/** Ce qu'un objet emploie (`uses`) et ce qui l'emploie (`usedBy`, touché par sa suppression). */
export interface Dependencies {
  uses: ObjectDependency[];
  usedBy: ObjectDependency[];
}

/** Activité d'un serveur ; `limited` : le compte ne peut pas lire la vue des sessions. */
export interface Activity {
  sessions: ActivitySession[];
  limited: boolean;
}

/** Session du serveur (panneau « Activité », moteur : `Driver::activity`). */
export interface ActivitySession {
  /** Identifiant affiché et désigné par `blockedBy` (pid, spid, SID). */
  id: string;
  /** Identifiant pour l'arrêter (`sid,serial#` pour Oracle). */
  killId: string;
  user: string | null;
  program: string | null;
  host: string | null;
  database: string | null;
  state: string | null;
  /** Requête en cours (sinon la session attend le client). */
  active: boolean;
  query: string | null;
  elapsedMs: number | null;
  wait: string | null;
  /** Sessions qui la bloquent (verrous). */
  blockedBy: string[];
  /** Connexion de Datanuki qui a lu la liste. */
  current: boolean;
}

/** Azure CLI du poste (pare-feu des serveurs Azure SQL). */
export interface AzureStatus {
  installed: boolean;
  /** Compte de la session de la CLI ; `null` : `az login` à faire. */
  account: string | null;
}

/** Serveur Azure SQL retrouvé dans les abonnements du compte. */
export interface AzureServer {
  /** Identifiant de ressource Azure du serveur. */
  id: string;
  name: string;
  resourceGroup: string;
  subscriptionId: string;
  subscriptionName: string | null;
  /** Compte Azure utilisé. */
  account: string | null;
}

/** Sources d'utPLSQL préparées par le moteur (téléchargées, ou archive / dossier choisi). */
export interface UtplsqlSource {
  /** Dossier `source` (contient `install_headless.sql`), copie privée dans le cache. */
  dir: string;
  /** Version lue dans `core/ut_utils.pks` (`gc_version`), si trouvée. */
  version: string | null;
}

/** Environnement d'affichage lu par le moteur (`display.rs`), pour l'affichage allégé. */
export interface DisplayInfo {
  /** Session Windows ouverte à distance (Bureau à distance, RDP). */
  remoteSession: boolean;
  /**
   * Rendu sans carte graphique d'après le système (Linux : WebKitGTK masque le nom du moteur
   * WebGL, « Apple GPU »).
   */
  softwareRendering: boolean;
  /** Tablette ou téléphone (iPad) : voir `store/platform.ts`. */
  mobile: boolean;
}

/**
 * Action d'une entrée de la Jump List (Windows) ou du menu du Dock (macOS), reçue au
 * lancement ou pendant que la fenêtre est ouverte (`src-tauri/src/launcher.rs`).
 */
export type LaunchAction =
  | { kind: 'new-sheet' }
  | { kind: 'open-file' }
  | { kind: 'new-connection' }
  | { kind: 'connect'; id: string };

/** Entrée affichée par le système : action, titre, info-bulle (Windows). */
export interface LaunchItem {
  action: LaunchAction;
  title: string;
  hint?: string | null;
}

/** Contenu de la Jump List / du menu du Dock : tâches et groupes de connexions. */
export interface Launcher {
  tasks: LaunchItem[];
  groups: { title: string; items: LaunchItem[] }[];
}

/* ── Terminal (#112, src-tauri/src/terminal.rs) ─────────────────────────── */

/** Profil du panneau Terminal : un interpréteur du système, ou SQL*Plus. */
export interface TerminalProfile {
  /**
   * Identifiant demandé au moteur (`shell:pwsh`, `sqlplus`, `tool:psql`), jamais une ligne de
   * commande.
   */
  id: string;
  /** Interpréteur du système, SQL*Plus, ou outil d'une autre base (toujours connecté). */
  kind: 'shell' | 'sqlplus' | 'tool';
  /**
   * `pwsh`, `powershell`, `cmd`, `git-bash`, `zsh`, `bash`, `fish`, `sh`, `sqlplus`, ou l'outil
   * (`psql`, `sqlcmd`, `mysql`, `sqlite3`).
   */
  shell: string;
  /** Programme lancé (infobulle). */
  program: string;
  default: boolean;
}

/** Ce que le panneau peut ouvrir sur ce poste. */
export interface TerminalInfo {
  /** Faux sur iPad, ou interdit par `DATANUKI_TERMINAL=off`. */
  allowed: boolean;
  policy: { disabled: boolean };
  profiles: TerminalProfile[];
  /**
   * SQL*Plus absent mais téléchargeable depuis le site d'Oracle : octets à télécharger (le
   * client compris s'il manque) ; `null` : déjà là, ou à installer soi-même (macOS).
   */
  sqlplusDownload: number | null;
  /** Masquage imposé sur ce poste (`DATANUKI_MASK=force`) : pas de SQL*Plus connecté. */
  maskForced: boolean;
}

/** Ouverture d'un terminal : SQL*Plus connecté à une connexion enregistrée. */
export interface TerminalOpenOptions {
  /** Connexion enregistrée (le moteur lit son adresse et son mot de passe lui-même). */
  connection?: string;
  /**
   * Session ouverte de l'onglet : son mot de passe (gardé par le moteur) sert quand il n'est
   * pas enregistré dans le trousseau.
   */
  session?: string;
  /** Base de production : l'utilisateur a confirmé. */
  confirmed?: boolean;
  /** « Exécuter dans SQL*Plus » : script lancé par SQL*Plus à son ouverture. */
  script?: TerminalScript;
}

/**
 * Script exécuté par SQL*Plus à son ouverture (`TerminalScript` de `src-tauri/src/terminal.rs`) :
 * `file` (appelé par `@`, dossier de travail : le sien), sinon `text` (dossier de travail :
 * `dir`, celui du fichier de la feuille).
 */
export interface TerminalScript {
  text?: string;
  file?: string;
  dir?: string | null;
}

/** Évènement d'un terminal (la sortie arrive à part, en octets). */
export type TerminalEvent =
  | { kind: 'answered' }
  /** Outil connecté sans mot de passe à lui donner (`unreadable` : trousseau illisible). */
  | { kind: 'no-password'; unreadable: boolean }
  | { kind: 'exit'; code: number | null; signal: string | null };

/* Mises à jour automatiques (moteur : src-tauri/src/updates.rs) */

/** Ce que l'interface peut proposer sur ce poste. */
export interface UpdateStatus {
  /** Faux sur iPad, sur Android depuis le Play Store, ou interdit par `DATANUKI_UPDATES=off`. */
  allowed: boolean;
  policy: { disabled: boolean };
  currentVersion: string;
}

/** Release GitHub plus récente que la version en cours. */
export interface UpdateInfo {
  version: string;
  currentVersion: string;
  /** Date de publication (RFC 3339) ; absente si `latest.json` ne la donne pas. */
  date: string | null;
  /** Notes de version (Markdown, texte de la release). */
  notes: string | null;
  /** Android : APK à télécharger dans le navigateur et à installer soi-même ; sinon `null`. */
  download: string | null;
}

/** Avancement du téléchargement (`total` absent : taille inconnue). */
export interface UpdateProgress {
  received: number;
  total: number | null;
}
