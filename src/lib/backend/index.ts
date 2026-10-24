import type {
  BindVariable,
  Diagram,
  LogLevel,
  TableDesign,
  Relation,
  RoutineParameter,
  Provider,
  ColumnInfo,
  ConnectionConfig,
  DbObject,
  ExecOutcome,
  ExportOptions,
  ObjectKind,
  Plan,
  Row,
  SavedConnection,
  SavedWorksheet,
  SqlFile,
  FileEncoding,
  FileInfo,
  SchemaInfo,
  ServerInfo,
  SessionInfo,
  TableColumnInfo,
  TableColumns,
} from '../types';

/**
 * Contrat entre l'interface et le moteur. Deux implémentations :
 * - `tauri` : le vrai moteur Rust, dans l'application de bureau ;
 * - `demo`  : des bases de démonstration dans le navigateur (SQLite compilé en WebAssembly,
 *   par sql.js), pour développer l'interface et faire des captures avec `npm run dev`.
 *
 * Chaque méthode correspond à une commande Tauri du même nom en snake_case
 * (`src-tauri/src/commands.rs`) ; les arguments sont passés en camelCase.
 */
export interface Backend {
  readonly kind: 'tauri' | 'demo';

  /* Fichiers */
  /** Choisit un fichier de base SQLite. */
  /** Choisit le fichier d'une base locale (SQLite, DuckDB). */
  pickDatabaseFile(title: string, provider: Provider): Promise<string | null>;
  /** Choisit un dossier (code généré) ; `null` si l'utilisateur renonce. */
  pickDirectory(title: string): Promise<string | null>;
  /** Choisit où enregistrer un export. */
  pickSavePath(title: string, defaultName: string, extension: string): Promise<string | null>;

  /* Fichiers .sql */
  /** Choisit et lit des fichiers .sql ; liste vide si l'utilisateur renonce. */
  openSqlFiles(title: string): Promise<SqlFile[]>;
  readSqlFile(path: string): Promise<SqlFile>;
  /** Choisit et lit un fichier texte (EDMX…) ; `null` si l'utilisateur renonce. */
  openTextFile(
    title: string,
    filter: { name: string; extensions: string[] },
  ): Promise<SqlFile | null>;
  /** Écrit le fichier dans son encodage (UTF-8 pour un nouveau fichier). */
  writeSqlFile(path: string, text: string, encoding: FileEncoding): Promise<FileInfo>;
  /** Écrit un fichier binaire (image d'un diagramme…). */
  writeBinaryFile(path: string, data: Uint8Array): Promise<FileInfo>;
  /** Dernière modification (ms), `null` si inconnue ou fichier absent. */
  fileModified(path: string): Promise<number | null>;
  /**
   * Fichiers .sql déposés sur la fenêtre (`onHover` : des fichiers la survolent) ; renvoie la
   * fonction de désabonnement.
   */
  onSqlFilesDropped(
    callback: (files: SqlFile[]) => void,
    onHover?: (hovering: boolean) => void,
  ): () => void;
  /**
   * Fermeture de la fenêtre demandée : `confirm` décide, après avoir demandé à l'utilisateur
   * s'il le faut, si elle a lieu. Le navigateur (démonstration) n'attend pas de réponse
   * asynchrone : il consulte `pending` et affiche son avertissement générique. Renvoie la
   * fonction de désabonnement.
   */
  onCloseRequested(confirm: () => Promise<boolean>, pending: () => boolean): () => void;
  /** Les fichiers peuvent-ils être relus par leur chemin (fichiers récents, rechargement) ? */
  readonly filesByPath: boolean;

  /* Journal de l'application */
  /** Écrit une entrée dans le journal en fichiers (nettoyée, débit limité, côté Rust). */
  logFrontend(level: LogLevel, message: string): Promise<void>;
  /** Ouvre le dossier des journaux ; `false` sans journal (démonstration). */
  openLogDir(): Promise<boolean>;

  /* Connexions enregistrées */
  listConnections(): Promise<SavedConnection[]>;
  /** `password` : `undefined` inchangé, chaîne vide : supprimé du trousseau. */
  saveConnection(config: ConnectionConfig, password?: string): Promise<SavedConnection>;
  deleteConnection(id: string): Promise<void>;
  /** Mot de passe saisi, sinon celui du trousseau (connexion déjà enregistrée). */
  testConnection(config: ConnectionConfig, password?: string): Promise<ServerInfo>;

  /* Feuilles enregistrées */
  /** Feuilles d'une connexion (toutes sans `connectionId`), les plus récentes d'abord. */
  listWorksheets(connectionId?: string): Promise<SavedWorksheet[]>;
  /** Crée (`id` vide) ou met à jour une feuille. */
  saveWorksheet(worksheet: SavedWorksheet): Promise<SavedWorksheet>;
  deleteWorksheet(id: string): Promise<void>;

  /* Diagrammes */
  listDiagrams(connectionId?: string): Promise<Diagram[]>;
  /** Crée (`id` vide) ou met à jour un diagramme. */
  saveDiagram(diagram: Diagram): Promise<Diagram>;
  deleteDiagram(id: string): Promise<void>;

  /* Sessions et exécution */
  openSession(connectionId: string, password?: string): Promise<SessionInfo>;
  closeSession(sessionId: string): Promise<void>;
  /** Exécute une instruction ; au plus `maxRows` lignes sont gardées par le moteur. */
  /** `binds` : variables de liaison (VARIABLE de SQL*Plus), Oracle seulement. */
  execute(
    sessionId: string,
    sql: string,
    maxRows: number,
    binds?: BindVariable[],
  ): Promise<ExecOutcome>;
  resultPage(resultId: string, offset: number, limit: number): Promise<Row[]>;
  releaseResult(resultId: string): Promise<void>;
  cancel(sessionId: string): Promise<void>;
  /**
   * Validation automatique de chaque instruction (par défaut), ou manuelle : les
   * modifications attendent `commit` ou `rollback`.
   */
  setAutoCommit(sessionId: string, on: boolean): Promise<void>;
  /** Transaction ouverte : modifications à valider ou annuler. */
  inTransaction(sessionId: string): Promise<boolean>;
  commit(sessionId: string): Promise<void>;
  rollback(sessionId: string): Promise<void>;
  explain(sessionId: string, sql: string, analyze: boolean): Promise<Plan>;
  /** Exporte un résultat ; renvoie le nombre de lignes écrites. */
  exportResult(resultId: string, path: string, options: ExportOptions): Promise<number>;

  /* Métadonnées */
  schemas(sessionId: string): Promise<SchemaInfo[]>;
  objects(sessionId: string, schema: string, kind: ObjectKind): Promise<DbObject[]>;
  columns(sessionId: string, schema: string, table: string): Promise<ColumnInfo[]>;
  /** Colonnes de toutes les tables et vues d'un schéma, en une requête (diagrammes). */
  schemaColumns(sessionId: string, schema: string): Promise<TableColumnInfo[]>;
  tableObjects(
    sessionId: string,
    schema: string,
    table: string,
    kind: ObjectKind,
  ): Promise<DbObject[]>;
  completion(sessionId: string, schema: string): Promise<TableColumns[]>;
  objectSource(sessionId: string, object: DbObject): Promise<string>;
  /** Clés étrangères des tables d'un schéma (diagrammes, EDMX). */
  relations(sessionId: string, schema: string): Promise<Relation[]>;
  /** Paramètres d'une fonction ou d'une procédure, valeur renvoyée comprise. */
  parameters(sessionId: string, object: DbObject): Promise<RoutineParameter[]>;
  /** Colonnes renvoyées par une fonction table ou une procédure (vide : inconnues). */
  routineColumns(sessionId: string, object: DbObject): Promise<ColumnInfo[]>;
  /** Index, clés étrangères et contraintes CHECK d'une table. */
  tableDesign(sessionId: string, schema: string, table: string): Promise<TableDesign>;
}

const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/** Moteur actif (astuce React : un module partagé plutôt qu'un contexte, qui ne change pas). */
export const backend: Backend = isTauri
  ? (await import('./tauri')).tauriBackend
  : (await import('./demo')).demoBackend;
