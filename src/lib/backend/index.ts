import type { ImportFile, ImportSource } from '../connectionImport';
import type {
  AttachedDatabase,
  SchemaFile,
  SchemaFolderContent,
  SchemaFolderSummary,
  DebugAction,
  DebugBreakpoint,
  DebugRequest,
  DebugState,
  DebugUnit,
  DebugValue,
  TableStats,
  Activity,
  DisplayInfo,
  UtplsqlSource,
  AzureServer,
  AzureStatus,
  DataPreview,
  ImportRequest,
  DbNotification,
  ListenRequest,
  NotifyMessage,
  ReadOptions,
  AiChunk,
  AiKeyedService,
  AiPolicy,
  AiService,
  AiSqlRequest,
  AiStatus,
  AiText,
  CopilotDeviceCode,
  CopilotStatus,
  BindVariable,
  DataDiff,
  DataProgress,
  DataRequest,
  SchemaSnapshot,
  SnapshotOptions,
  SnapshotStep,
  Diagram,
  LogLevel,
  TableDesign,
  TnsFile,
  Relation,
  RoutineParameter,
  Provider,
  ColumnInfo,
  CopyRequest,
  CopyResult,
  SubsetFound,
  SubsetRequest,
  SubsetWriteRequest,
  SubsetWritten,
  ConnectionCheck,
  ConnectionConfig,
  DbObject,
  DocumentQuery,
  Dependencies,
  ResultDiff,
  ExecOutcome,
  MoreRows,
  ExportOptions,
  ExportSummary,
  ObjectKind,
  Plan,
  Row,
  SavedConnection,
  SavedWorksheet,
  Snippet,
  SqlFile,
  AttachedFile,
  DroppedFiles,
  FileEncoding,
  FileInfo,
  SchemaInfo,
  ServerInfo,
  Prerequisites,
  SessionHealth,
  SessionInfo,
  SourcePart,
  TableColumnInfo,
  TableColumns,
  RoutineName,
  SavedAiAnswer,
  SavedCheckupSnapshot,
  EnvironmentSecrets,
  EnvironmentSummary,
  ImportedShare,
  SharePick,
  CollectionPick,
  CollectionView,
  Publication,
  SharePreview,
  SalesforceDeviceCode,
  SalesforcePoll,
  CompiledUnit,
  CompileOutcome,
  InvalidObject,
  RunStatus,
  DesignPart,
  DependencyDirection,
  LaunchAction,
  Launcher,
  TerminalEvent,
  TerminalInfo,
  UpdateInfo,
  UpdateProgress,
  UpdateStatus,
  TerminalOpenOptions,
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
  /** Choisit le fichier d'une base locale (SQLite, DuckDB). */
  pickDatabaseFile(title: string, provider: Provider): Promise<string | null>;
  /** Le fichier choisi est-il chiffré (son début n'est pas celui d'une base SQLite) ? */
  sqliteEncrypted(path: string): Promise<boolean>;
  /**
   * Crée une base vide dans un fichier (SQLite, chiffrée si `password` est donné, ou DuckDB) et
   * rend son chemin. `path` : choisi par `pickSavePath`, `null` pour la ranger dans le dossier de
   * Datanuki sous `name`. Un fichier qui contient déjà quelque chose est refusé (`fileExists`).
   */
  createDatabaseFile(
    provider: Provider,
    path: string | null,
    name: string,
    password?: string,
  ): Promise<string>;
  /** Choisit un dossier (code généré) ; `null` si l'utilisateur renonce. */
  pickDirectory(title: string): Promise<string | null>;
  /** Choisit une archive .zip (sources d'utPLSQL d'un environnement fermé). */
  pickZipFile(title: string): Promise<string | null>;
  /** Masquage des données imposé sur ce poste (`DATANUKI_MASK=force`). */
  maskingForced(): Promise<boolean>;
  /** Jump List (Windows) et menu du Dock (macOS) ; sans effet ailleurs. */
  setLauncher(launcher: Launcher): Promise<void>;
  /** Action demandée au lancement (entrée de la Jump List), rendue une fois. */
  takeLaunch(): Promise<LaunchAction | null>;
  /** Actions reçues fenêtre ouverte (Jump List, menu du Dock) ; renvoie de quoi arrêter. */
  onLaunch(callback: (action: LaunchAction) => void): () => void;
  /**
   * Oracle Instant Client téléchargeable pour ce poste (taille en octets, version) ; `null` :
   * installation manuelle (macOS, processeur sans archive).
   */
  oracleClientPackage(): Promise<{ size: number; version: string } | null>;
  /**
   * Installe Instant Client depuis le site d'Oracle (`path` null : taille et SHA-256
   * vérifiées) ou une archive .zip choisie ; renvoie son dossier, à mettre dans les réglages.
   */
  oracleClientInstall(
    path: string | null,
    onProgress: (progress: { received: number; total: number }) => void,
  ): Promise<{ dir: string; version: string | null }>;
  /** Clé privée SSH (fichier sans extension en général : aucun filtre). */
  pickKeyFile(title: string): Promise<string | null>;
  /**
   * Choisit où enregistrer un fichier ; moteur : le fichier choisi devient inscriptible (seul
   * moyen pour un export, un fichier binaire ou un environnement : `file_access.rs`).
   */
  pickSavePath(title: string, defaultName: string, extension: string): Promise<string | null>;

  /* Fichiers .sql */
  /** Choisit et lit des fichiers .sql ; liste vide si l'utilisateur renonce. */
  openSqlFiles(title: string): Promise<SqlFile[]>;
  /**
   * Lit un fichier par son chemin. Moteur : un script SQL (`.sql`, `.pkb`, `.edmx`…), ou un
   * fichier choisi dans un sélecteur (`pick*`, `open*`), glissé sur la fenêtre, trouvé ou
   * écrit par le moteur ; sinon erreur `fileNotAllowed` (`src-tauri/src/file_access.rs`). Les
   * `pick*` du moteur autorisent ce qu'ils rendent : un chemin venu d'ailleurs ne l'est pas.
   */
  readSqlFile(path: string): Promise<SqlFile>;
  /** Choisit et lit un fichier texte (EDMX…) ; `null` si l'utilisateur renonce. */
  openTextFile(
    title: string,
    /** `allFiles` : libellé d'un second filtre « tous les fichiers » (format lu au contenu). */
    filter: { name: string; extensions: string[]; allFiles?: string },
  ): Promise<SqlFile | null>;
  /**
   * Écrit le fichier dans son encodage (UTF-8 pour un nouveau fichier). Moteur : fichier choisi
   * (`pick*`, glisser-déposer), dans un dossier choisi ou voisin d'un EDMX choisi, sinon script
   * ou sortie de SPOOL (`.sql`, `.txt`, `.csv`…), jamais `login.sql` ; sinon `fileNotAllowed`.
   */
  writeSqlFile(path: string, text: string, encoding: FileEncoding): Promise<FileInfo>;
  /**
   * Écrit l'export d'un schéma dans un dossier choisi par `pickDirectory` (moteur :
   * `schema_folder.rs`) : fichiers identiques laissés tels quels, ceux des objets disparus
   * d'un export précédent retirés.
   */
  writeSchemaFolder(folder: string, files: SchemaFile[]): Promise<SchemaFolderSummary>;
  /** Relit un dossier de schéma choisi : `datanuki-schema.json` et les `.sql` des objets. */
  readSchemaFolder(folder: string): Promise<SchemaFolderContent>;
  /** Écrit un fichier binaire (image d'un diagramme…), choisi par `pickSavePath`. */
  writeBinaryFile(path: string, data: Uint8Array): Promise<FileInfo>;
  /** Dernière modification (ms), `null` si inconnue ou fichier absent. */
  fileModified(path: string): Promise<number | null>;
  /**
   * Fichiers déposés sur la fenêtre : scripts .sql (lus) et fichiers de données (chemins, à
   * ouvrir dans un onglet DuckDB) ; `onHover` : des fichiers la survolent. Renvoie la fonction
   * de désabonnement.
   */
  onFilesDropped(
    callback: (files: DroppedFiles) => void,
    onHover?: (hovering: boolean) => void,
  ): () => void;
  /**
   * Fermeture de la fenêtre demandée : `confirm` décide, après avoir demandé à l'utilisateur
   * s'il le faut, si elle a lieu. Le navigateur (démonstration) n'attend pas de réponse
   * asynchrone : il consulte `pending` et affiche son avertissement générique. Renvoie la
   * fonction de désabonnement.
   */
  onCloseRequested(confirm: () => Promise<boolean>, pending: () => boolean): () => void;
  /** Geste retour d'Android (rien ailleurs) ; renvoie la fonction de désabonnement. */
  onBackButton(callback: () => void): () => void;
  /** Passe l'application à l'arrière-plan (Android ; sans effet ailleurs), sessions ouvertes. */
  leaveApp(): Promise<void>;
  /**
   * Icône de la fenêtre (barre des tâches et Alt+Tab sous Windows, Linux sous X11 ; sans effet
   * sur le Dock de macOS), dessinée par lib/seasonIcon.ts et posée par le moteur
   * (`app_icon.rs`) ; la démonstration change celle de l'onglet. Rejetée si elle n'est pas posée.
   */
  setAppIcon(icon: HTMLCanvasElement): Promise<void>;
  /* Mises à jour automatiques (releases GitHub, `updates.rs`) */
  /** Mises à jour possibles sur ce poste, et version en cours. */
  updateStatus(): Promise<UpdateStatus>;
  /**
   * Release plus récente que la version en cours (`null` : à jour). Erreur `updateUnavailable`
   * quand la dernière release ne propose pas de paquet pour cette installation. Notes dans
   * `language` (langue de l'interface), anglais à défaut de traduction.
   */
  updateCheck(language: string): Promise<UpdateInfo | null>;
  /** Télécharge le paquet de la mise à jour trouvée et vérifie sa signature ; rien n'est installé. */
  updateDownload(onProgress: (progress: UpdateProgress) => void): Promise<void>;
  /**
   * Installe le paquet téléchargé puis redémarre l'application (ne revient qu'en cas d'échec) ;
   * transactions réglées et espace de travail enregistré avant.
   */
  updateInstall(): Promise<void>;
  /** Les fichiers peuvent-ils être relus par leur chemin (fichiers récents, rechargement) ? */
  readonly filesByPath: boolean;

  /* Journal de l'application */
  /** Écrit une entrée dans le journal en fichiers (nettoyée, débit limité, côté Rust). */
  logFrontend(level: LogLevel, message: string): Promise<void>;
  /** Ouvre le dossier des journaux ; `false` sans journal (démonstration). */
  openLogDir(): Promise<boolean>;

  /* Connexions enregistrées */
  listConnections(): Promise<SavedConnection[]>;
  /**
   * `password` : `undefined` inchangé, chaîne vide : supprimé du trousseau ; jeton d'un mot
   * de passe trouvé par l'import (`IMPORT_SECRET`…) : remplacé par le moteur (oublié entre-temps :
   * connexion enregistrée sans mot de passe).
   * `sshSecret` : secret du tunnel SSH (absent inchangé, vide supprimé).
   */
  saveConnection(
    config: ConnectionConfig,
    password?: string,
    sshSecret?: string,
  ): Promise<SavedConnection>;
  /**
   * Connexion à une autre base du serveur de `sourceId`, avec le même compte : ses secrets sont
   * recopiés par le moteur, jamais rendus à l'interface.
   */
  deriveConnection(
    sourceId: string,
    database: string,
    name: string,
    folder: string | null,
  ): Promise<SavedConnection>;
  deleteConnection(id: string): Promise<void>;
  /** Mot de passe saisi, sinon celui du trousseau (connexion déjà enregistrée). */
  testConnection(
    config: ConnectionConfig,
    password?: string,
    sshSecret?: string,
  ): Promise<ServerInfo>;
  /** Schémas où le compte a accès (fenêtre de connexion : choix du schéma courant). */
  connectionSchemas(
    config: ConnectionConfig,
    password?: string,
    sshSecret?: string,
  ): Promise<SchemaInfo[]>;
  /** Clé du serveur SSH `host` (`hôte:port`) approuvée par son empreinte (`sshUnknownHost`). */
  trustSshHost(host: string, fingerprint: string): Promise<void>;
  /**
   * Vérifie des connexions enregistrées (quelques-unes à la fois) : chaque résultat arrive
   * par `onResult` dès qu'il est connu ; celles sans mot de passe enregistré ne sont pas
   * essayées.
   */
  checkConnections(ids: string[], onResult: (check: ConnectionCheck) => void): Promise<void>;
  /**
   * `tnsnames.ora` du poste (dossier des réglages, `TNS_ADMIN`, `ORACLE_HOME`, Instant
   * Client) et ses alias, inclusions comprises ; `null` s'il n'y en a pas.
   */
  tnsFile(): Promise<TnsFile | null>;
  /** Dossier du `tnsnames.ora` choisi dans les réglages (`null` : emplacements habituels). */
  setTnsDirectory(dir: string | null): Promise<void>;
  /** Dossier d'Oracle Instant Client (réglage) ; vide : emplacements du système. */
  setOracleClientDirectory(dir: string | null): Promise<void>;
  /** Prérequis du poste : client Oracle chargé, libaio, trousseau, Azure CLI. */
  prerequisites(): Promise<Prerequisites>;
  /**
   * Environnement d'affichage (session Bureau à distance…), lu par le moteur pour
   * l'affichage allégé automatique (voir lib/renderMode.ts).
   */
  displayInfo(): Promise<DisplayInfo>;
  /** Télécharge la dernière version d'utPLSQL (GitHub), vérifiée par sa somme SHA-256. */
  utplsqlDownload(): Promise<UtplsqlSource>;
  /** Sources d'utPLSQL d'une archive .zip ou d'un dossier du poste (environnement fermé). */
  utplsqlOpen(path: string): Promise<UtplsqlSource>;
  /** Fichiers de connexions d'autres outils (SQL Developer, DBeaver…) trouvés sur ce poste. */
  findImportSources(): Promise<ImportSource[]>;
  /**
   * Fichier de connexions d'un autre outil, avec ses fichiers voisins utiles ; `key` : clé
   * de chiffrement d'un export de SQL Developer. Les mots de passe trouvés restent dans le
   * moteur : les voisins n'en portent que des jetons (`IMPORT_SECRET`…), à passer à
   * `saveConnection`.
   */
  readImportSource(path: string, key?: string): Promise<ImportFile>;
  /** Oublie les mots de passe trouvés par l'import (fenêtre d'import fermée). */
  forgetImportSecrets(): Promise<void>;

  /* Feuilles enregistrées */
  /** Feuilles d'une connexion (toutes sans `connectionId`), les plus récentes d'abord. */
  listWorksheets(connectionId?: string): Promise<SavedWorksheet[]>;
  /** Crée (`id` vide) ou met à jour une feuille. */
  saveWorksheet(worksheet: SavedWorksheet): Promise<SavedWorksheet>;
  deleteWorksheet(id: string): Promise<void>;
  /** Snippets (requêtes types), tous ; exemples au premier lancement. */
  listSnippets(): Promise<Snippet[]>;
  saveSnippet(snippet: Snippet): Promise<Snippet>;
  deleteSnippet(id: string): Promise<void>;
  /**
   * Snippets de la bibliothèque d'équipe : un fichier `.sql` chacun dans le dossier `dir` (le
   * clone d'un dépôt Git ; pull et push restent à l'utilisateur), sous-dossiers compris.
   */
  listLibrarySnippets(dir: string): Promise<Snippet[]>;
  /** Écrit un snippet d'équipe (fichier créé, réécrit ou renommé) ; identifiant = son chemin. */
  saveLibrarySnippet(dir: string, snippet: Snippet): Promise<Snippet>;
  deleteLibrarySnippet(dir: string, id: string): Promise<void>;
  /**
   * Bibliothèque d'équipe dans une base commune : table `table` (`DATANUKI_SNIPPETS` si
   * vide) d'une connexion enregistrée ; `exists` faux : table à créer (`createDbLibrary`).
   */
  dbLibrarySnippets(
    connectionId: string,
    table: string,
  ): Promise<{ exists: boolean; snippets: Snippet[] }>;
  createDbLibrary(connectionId: string, table: string): Promise<void>;
  /** Ajoute ou modifie un snippet ; modifié entre-temps par un autre : erreur `conflict`. */
  saveDbLibrarySnippet(connectionId: string, table: string, snippet: Snippet): Promise<Snippet>;
  deleteDbLibrarySnippet(connectionId: string, table: string, id: string): Promise<void>;
  /** Salesforce : commence l'autorisation (code à saisir dans le navigateur). */
  salesforceDeviceStart(host: string, clientId: string): Promise<SalesforceDeviceCode>;
  /** Salesforce : état de l'autorisation commencée. */
  salesforceDevicePoll(host: string, clientId: string, deviceCode: string): Promise<SalesforcePoll>;
  /**
   * Partage de connexions : texte `DNK1.…` (une seule) ou `DNK2.…` (plusieurs) chiffré par
   * `passphrase` (mots de passe du trousseau compris si `includePasswords`), valable
   * `expiresInHours` heures (`null` : sans limite).
   */
  shareConnections(
    ids: string[],
    passphrase: string,
    includePasswords: boolean,
    expiresInHours: number | null,
  ): Promise<string>;
  /* Pare-feu Azure SQL (session d'Azure CLI ; jeton gardé par le moteur) */
  /** Azure CLI installée, et compte connecté s'il y en a un. */
  azureStatus(): Promise<AzureStatus>;
  /** `az login` : le navigateur s'ouvre ; résolu une fois connecté. */
  azureLogin(): Promise<AzureStatus>;
  /** Serveur Azure SQL d'un nom d'hôte, cherché dans les abonnements du compte. */
  azureFindServer(host: string): Promise<AzureServer>;
  /** Règle de pare-feu créée (ou remplacée) sur le serveur pour une plage d'adresses. */
  azureAddFirewallRule(
    serverId: string,
    name: string,
    startIp: string,
    endIp: string,
  ): Promise<void>;
  /** Contenu d'un partage (phrase vérifiée, expiration contrôlée), avant l'import. */
  inspectShare(text: string, passphrase: string): Promise<SharePreview>;
  /** Importe les connexions choisies d'un partage, leurs mots de passe au trousseau. */
  importShare(text: string, passphrase: string, picks: SharePick[]): Promise<ImportedShare>;
  /* Collection d'équipe : connexions chiffrées dans un dossier partagé (`collection.rs`) */
  /** État et contenu de la collection du dossier (phrase de passe lue au trousseau). */
  readCollection(dir: string): Promise<CollectionView>;
  /** Crée la collection (`create`) ou ouvre celle du dossier ; la phrase va au trousseau. */
  openCollection(dir: string, passphrase: string, create: boolean): Promise<void>;
  /** Nouvelle phrase de passe (et nouvelle clé) pour toute l'équipe. */
  changeCollectionPassphrase(dir: string, passphrase: string): Promise<void>;
  /** Oublie la collection sur ce poste ; ses fichiers restent. */
  forgetCollection(dir: string): Promise<void>;
  /** Publie des connexions du poste ; version dépassée entre-temps : erreur `conflict`. */
  publishConnections(
    dir: string,
    items: Publication[],
    includePasswords: boolean,
  ): Promise<ImportedShare>;
  /** Ajoute au poste, ou met à jour, des connexions de la collection. */
  takeConnections(dir: string, picks: CollectionPick[]): Promise<ImportedShare>;
  removeFromCollection(dir: string, ids: string[]): Promise<void>;
  /** Fichier d'environnement à importer. */
  pickEnvironmentFile(title: string): Promise<string | null>;
  /**
   * Écrit l'environnement (connexions, feuilles, snippets, diagrammes, historique IA,
   * réglages `ui` de l'interface) dans `path`, chiffré par `password`.
   */
  exportEnvironment(
    path: string,
    password: string,
    secrets: EnvironmentSecrets,
    ui: Record<string, string>,
  ): Promise<EnvironmentSummary>;
  /** Contenu d'un environnement (mot de passe vérifié). */
  inspectEnvironment(path: string, password: string): Promise<EnvironmentSummary>;
  /** Importe un environnement ; renvoie son bilan et les réglages de l'interface. */
  importEnvironment(
    path: string,
    password: string,
    secrets: EnvironmentSecrets,
  ): Promise<{ summary: EnvironmentSummary; ui: Record<string, string> }>;
  /** Historique de l'assistant IA d'une connexion, le plus récent d'abord. */
  listAiAnswers(connectionId: string): Promise<SavedAiAnswer[]>;
  saveAiAnswer(answer: SavedAiAnswer): Promise<SavedAiAnswer>;
  deleteAiAnswer(id: string): Promise<void>;
  clearAiAnswers(connectionId: string): Promise<void>;
  /** Instantanés du bilan de santé d'une connexion, les plus récents d'abord. */
  listCheckupSnapshots(connectionId: string): Promise<SavedCheckupSnapshot[]>;
  /** Enregistre un instantané (nouveau, ou mis à jour par son identifiant). */
  saveCheckupSnapshot(snapshot: SavedCheckupSnapshot): Promise<SavedCheckupSnapshot>;
  deleteCheckupSnapshot(id: string): Promise<void>;

  /* Espace de travail : onglets et texte des feuilles ouvertes (JSON de store/tabs.ts) */
  /** Texte enregistré, `null` au premier démarrage. */
  loadWorkspace(): Promise<string | null>;
  saveWorkspace(text: string): Promise<void>;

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
  /**
   * `run` : nom de l'exécution (feuille), pour l'annuler seule avec `cancel`. Une instruction
   * lancée pendant qu'une autre occupe la connexion part sur une connexion de plus (validation
   * automatique) ou attend son tour (validation manuelle).
   * `paged` : la suite d'un résultat limité pourra être demandée à `fetchMore`.
   *
   * `documents` (avec `paged`) : la même requête découpée (`documentQuery`), pour ne lire de ses
   * documents (BLOB…) que la taille et le début ; `cellBytes` lit le reste à la demande.
   */
  execute(
    sessionId: string,
    sql: string,
    maxRows: number,
    binds?: BindVariable[],
    run?: string,
    paged?: boolean,
    documents?: DocumentQuery | null,
  ): Promise<ExecOutcome>;
  /**
   * Lit au plus `maxRows` lignes de plus d'un résultat limité, là où sa lecture s'était arrêtée ;
   * elles s'ajoutent au résultat (`resultPage`). `null` : la lecture n'est plus ouverte dans la
   * base (délai passé, connexion employée depuis…), la requête est à relancer.
   */
  fetchMore(resultId: string, maxRows: number, run?: string): Promise<MoreRows | null>;
  resultPage(resultId: string, offset: number, limit: number): Promise<Row[]>;
  /** Contenu complet d'une cellule binaire (visionneuse) ; NULL : vide. */
  cellBytes(resultId: string, row: number, column: number): Promise<Uint8Array>;
  /**
   * Ouvre le contenu d'une cellule binaire avec l'application du système (fichier temporaire,
   * `extension` parmi les documents, images et sons admis par le moteur).
   */
  openCellFile(resultId: string, row: number, column: number, extension: string): Promise<void>;
  releaseResult(resultId: string): Promise<void>;
  /** Garde un résultat sous un autre identifiant (comparaison avant / après). */
  retainResult(resultId: string): Promise<string>;
  /** Compare deux résultats déjà lus ; `key` : colonnes qui identifient une ligne. */
  compareResults(
    resultA: string,
    resultB: string,
    key: string[],
    maxDifferences: number,
  ): Promise<ResultDiff>;
  /**
   * État d'une exécution nommée : `waiting` quand une autre feuille occupe la connexion
   * (validation manuelle avec des modifications, plus de connexion libre…).
   */
  runState(sessionId: string, run: string): Promise<RunStatus>;
  /** Annule l'exécution `run`, sinon l'instruction en cours sur la connexion de la feuille. */
  cancel(sessionId: string, run?: string): Promise<void>;
  /**
   * Validation automatique de chaque instruction (par défaut), ou manuelle : les
   * modifications attendent `commit` ou `rollback`.
   */
  setAutoCommit(sessionId: string, on: boolean): Promise<void>;
  /** Lecture seule de la connexion levée (`on`) ou rétablie pour la session. */
  setSessionWritable(sessionId: string, on: boolean): Promise<void>;
  /** Transaction ouverte : modifications à valider ou annuler. */
  inTransaction(sessionId: string): Promise<boolean>;
  /**
   * Connexion d'une session inactive vérifiée (aller-retour borné) et rouverte si elle a été
   * coupée ; appelée régulièrement, ce qui la garde aussi ouverte.
   */
  checkSession(sessionId: string): Promise<SessionHealth>;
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
  /**
   * Contraintes, clés étrangères et index (hors catégorie à part) des tables d'un schéma qui
   * ont un état à signaler, leur table en `parent` : filtre par état de l'arborescence.
   */
  tableStates(sessionId: string, schema: string): Promise<DbObject[]>;
  completion(sessionId: string, schema: string): Promise<TableColumns[]>;
  /** Fonctions, procédures, packages et leurs membres (auto-complétion). */
  routines(sessionId: string, schema: string): Promise<RoutineName[]>;
  /** Code ou définition ; `part` : la spécification ou le corps seulement (Oracle). */
  objectSource(sessionId: string, object: DbObject, part?: SourcePart): Promise<string>;
  /** État de compilation d'un objet et ses erreurs, par unité (Oracle ; vide ailleurs). */
  compileState(sessionId: string, object: DbObject): Promise<CompiledUnit[]>;
  /** Clés étrangères des tables d'un schéma (diagrammes, EDMX). */
  relations(sessionId: string, schema: string): Promise<Relation[]>;
  /** Paramètres d'une fonction ou d'une procédure, valeur renvoyée comprise. */
  parameters(sessionId: string, object: DbObject): Promise<RoutineParameter[]>;
  /** Colonnes renvoyées par une fonction table ou une procédure (vide : inconnues). */
  routineColumns(sessionId: string, object: DbObject): Promise<ColumnInfo[]>;
  /** Index, clés étrangères et contraintes CHECK d'une table. */
  tableDesign(sessionId: string, schema: string, table: string): Promise<TableDesign>;
  /** Une partie de `tableDesign` (index, clés étrangères ou CHECK), lue à part. */
  tableDesignPart(
    sessionId: string,
    schema: string,
    table: string,
    part: DesignPart,
  ): Promise<TableDesign>;
  /**
   * Instantané d'un schéma (comparaison de schémas), lu en quelques requêtes groupées ;
   * `onStep` annonce chaque étape. `opId` permet de l'arrêter (`compareCancel`).
   */
  compareSnapshot(
    sessionId: string,
    schema: string,
    options: SnapshotOptions,
    opId: string,
    onStep: (step: SnapshotStep) => void,
  ): Promise<SchemaSnapshot>;
  /** Lignes d'une table lues en flux des deux côtés et rapprochées par leur clé. */
  compareData(
    request: DataRequest,
    opId: string,
    onProgress: (progress: DataProgress) => void,
  ): Promise<DataDiff>;
  /** Arrête une comparaison (la requête en cours s'annule avec `cancel`). */
  compareCancel(opId: string): Promise<void>;
  /** Dépendances d'un objet (fenêtre « Dépendances », avertissement avant une suppression). */
  dependencies(sessionId: string, object: DbObject): Promise<Dependencies>;
  /** Un sens des dépendances (« Emploie » ou « Employé par »), lu à part. */
  dependenciesPart(
    sessionId: string,
    object: DbObject,
    direction: DependencyDirection,
  ): Promise<Dependencies>;
  /** Objets invalides d'un schéma et leurs erreurs de compilation (Oracle). */
  invalidObjects(sessionId: string, schema: string): Promise<InvalidObject[]>;
  /**
   * Recompile un objet (`objectType` : « PACKAGE BODY », « VIEW »…), sur une connexion à part
   * (le DDL d'Oracle validerait la transaction de la feuille).
   */
  recompile(
    sessionId: string,
    schema: string,
    name: string,
    objectType: string,
  ): Promise<CompileOutcome>;
  /** Sessions du serveur (panneau « Activité »), sur une connexion de catalogue. */
  activity(sessionId: string): Promise<Activity>;
  /** Arrête une session du serveur, ou seulement sa requête en cours (`queryOnly`). */
  endSession(sessionId: string, killId: string, queryOnly: boolean): Promise<void>;
  /** Fichier de données à importer (CSV, classeur Excel ou OpenDocument). */
  pickDataFile(title: string): Promise<string | null>;
  /** Fichiers de données à ouvrir comme une base (CSV, JSON, Parquet, classeurs). */
  pickOpenDataFiles(title: string): Promise<string[]>;
  /**
   * Ouvre un fichier de données dans la base DuckDB de la session (onglet « Fichiers de
   * données ») : une vue, ou une table par feuille d'un classeur.
   */
  attachDataFile(sessionId: string, path: string): Promise<AttachedFile>;
  /**
   * Attache une connexion enregistrée à la session DuckDB, en lecture seule ; mot de passe lu
   * du trousseau par le moteur. Extension à télécharger : erreur `extensionMissing`, sauf avec
   * `install` (accord de l'utilisateur).
   */
  attachConnection(
    sessionId: string,
    connectionId: string,
    install: boolean,
  ): Promise<AttachedDatabase>;
  /** Détache une base attachée par `attachConnection`. */
  detachDatabase(sessionId: string, alias: string): Promise<void>;
  /** Colonnes et premières lignes d'un fichier à importer. */
  previewDataFile(options: ReadOptions): Promise<DataPreview>;
  /**
   * Importe un fichier dans une table, par lots, dans une transaction (tout ou rien en
   * validation automatique) ; `onProgress` reçoit le nombre de lignes insérées.
   */
  importData(
    request: ImportRequest,
    opId: string,
    onProgress: (rows: number) => void,
  ): Promise<{ rows: number }>;
  /**
   * Exporte tout le résultat d'une requête, relue en flux dans la session (jamais gardée en
   * mémoire) ; `onProgress` reçoit les lignes écrites, `exportCancel` l'interrompt.
   */
  exportQuery(
    sessionId: string,
    sql: string,
    path: string,
    options: ExportOptions,
    opId: string,
    onProgress: (rows: number) => void,
  ): Promise<ExportSummary>;
  exportCancel(opId: string): Promise<void>;
  importCancel(opId: string): Promise<void>;
  /**
   * Copie le résultat d'une requête dans une table d'une autre session, tout ou rien ;
   * `onProgress` reçoit les lignes écrites, `copyCancel` l'interrompt sans rien laisser.
   */
  copyTable(
    request: CopyRequest,
    opId: string,
    onProgress: (rows: number) => void,
  ): Promise<CopyResult>;
  copyCancel(opId: string): Promise<void>;
  /**
   * Cherche un sous-ensemble cohérent de lignes en suivant les clés étrangères ; le moteur n'en
   * garde que les clés, jusqu'à `subsetForget`. `onProgress` : lignes trouvées ; `copyCancel`
   * l'interrompt.
   */
  subsetCollect(
    request: SubsetRequest,
    opId: string,
    onProgress: (rows: number) => void,
  ): Promise<SubsetFound>;
  /**
   * Écrit ce sous-ensemble, anonymisé par le moteur, dans un script choisi par `pickSavePath`
   * ou dans une autre session, tout ou rien ; `copyCancel` l'interrompt.
   */
  subsetWrite(
    request: SubsetWriteRequest,
    opId: string,
    onProgress: (rows: number) => void,
  ): Promise<SubsetWritten>;
  subsetForget(id: string): Promise<void>;
  /**
   * Écoute des notifications de la base (LISTEN, DBMS_ALERT, DBMS_PIPE, files AQ ou Service
   * Broker, changements CQN) sur une connexion à part, jusqu'à `listenStop` : la promesse se
   * résout à l'arrêt, chaque notification arrive par `onNotification`.
   */
  listen(
    request: ListenRequest,
    opId: string,
    onNotification: (notification: DbNotification) => void,
  ): Promise<void>;
  listenStop(opId: string): Promise<void>;
  /** Envoie une notification d'essai (validée aussitôt, sur une connexion à part). */
  notifySend(message: NotifyMessage): Promise<void>;
  /**
   * Débogueur PL/SQL (Oracle) : lance le bloc sur deux connexions ouvertes pour lui, renvoie
   * l'identifiant du débogage et l'état au démarrage (programme pas encore commencé).
   */
  debugStart(request: DebugRequest): Promise<{ id: string; state: DebugState }>;
  debugStep(id: string, action: DebugAction): Promise<DebugState>;
  /** Valeurs de variables d'un niveau de la pile (0 : là où le programme est arrêté). */
  debugValues(id: string, frame: number, names: string[]): Promise<DebugValue[]>;
  /** Points d'arrêt ajoutés en cours de route ; renvoie ceux refusés. */
  debugBreakpoints(id: string, breakpoints: DebugBreakpoint[]): Promise<DebugBreakpoint[]>;
  debugStop(id: string): Promise<DebugState>;
  /** Code d'une unité stockée, ligne par ligne (numéros d'ALL_SOURCE). */
  unitSource(sessionId: string, unit: DebugUnit): Promise<string[]>;
  /**
   * Statistiques de l'optimiseur d'une table (dernier calcul, lignes estimées) ; `null` pour une
   * base qui n'en date pas (SQLite, DuckDB) ou une table sans statistiques.
   */
  tableStats(sessionId: string, schema: string, table: string): Promise<TableStats | null>;
  /** Commentaire d'une table, d'une vue ou d'une vue matérialisée (`null` : aucun). */
  objectComment(sessionId: string, object: DbObject): Promise<string | null>;

  /** Ouvre une page web dans le navigateur par défaut. */
  openUrl(url: string): Promise<void>;

  /* Aides IA (src-tauri/src/ai.rs) : clés dans le trousseau, jamais renvoyées ici. */
  /** Règle du poste (`DATANUKI_AI`). */
  aiPolicy(): Promise<AiPolicy>;
  /** Clés d'API enregistrées (présence seulement). */
  aiStatus(): Promise<AiStatus>;
  /**
   * Enregistre (ou, avec `null`, supprime) la clé d'API d'un fournisseur, ou celle du point
   * d'accès compatible OpenAI.
   */
  setAiKey(provider: AiKeyedService | 'compatible', key: string | null): Promise<void>;
  /**
   * Vérifie la clé saisie, sinon celle enregistrée (liste des modèles : gratuit). Jamais pour
   * le point d'accès compatible : sa clé ne part que vers son adresse (`aiLocalModels`).
   */
  aiCheck(provider: AiKeyedService, key: string | null): Promise<void>;
  /**
   * Modèles d'un serveur local, ou d'un point d'accès compatible OpenAI (`provider`, avec la
   * clé saisie, sinon celle du trousseau) : sert aussi de test de connexion.
   */
  aiLocalModels(endpoint: string, provider?: AiService, key?: string | null): Promise<string[]>;
  copilotStatus(): Promise<CopilotStatus>;
  /** Modèles proposés par l'abonnement Copilot (`auto` en tête), demandés à sa CLI. */
  copilotModels(): Promise<string[]>;
  /**
   * Connecte GitHub Copilot CLI : `onCode` reçoit le code à saisir sur github.com dès que la
   * CLI l'affiche ; la promesse se termine une fois l'accès autorisé.
   */
  copilotLogin(onCode: (code: CopilotDeviceCode) => void): Promise<void>;
  /** Arrête la connexion en cours (la CLI est arrêtée ; `copilotLogin` échoue alors). */
  copilotLoginCancel(): Promise<void>;
  /** Demande SQL (écrire, expliquer, optimiser) ; le texte arrive aussi par `onAiChunk`. */
  aiSql(request: AiSqlRequest, opId: string): Promise<AiText>;
  /** Interrompt une demande (le texte reçu est gardé). */
  aiCancel(opId: string): Promise<void>;
  onAiChunk(callback: (chunk: AiChunk) => void): () => void;
  /** Panneau Terminal (#112) : profils trouvés sur ce poste, règle `DATANUKI_TERMINAL`. */
  terminalProfiles(): Promise<TerminalInfo>;
  /**
   * Ouvre un terminal du profil `profile` (jamais une ligne de commande), SQL*Plus connecté
   * à `options.connection` (et exécutant `options.script`) : rend son identifiant ; sa sortie
   * arrive en octets par `onOutput`, l'invite du mot de passe et sa fin par `onEvent`.
   */
  terminalOpen(
    profile: string,
    size: { cols: number; rows: number },
    onOutput: (bytes: Uint8Array) => void,
    onEvent: (event: TerminalEvent) => void,
    options?: TerminalOpenOptions,
  ): Promise<number>;
  /** Télécharge SQL*Plus depuis le site d'Oracle (et le client s'il manque). */
  terminalSqlplusInstall(
    onProgress: (progress: { received: number; total: number }) => void,
  ): Promise<{ dir: string; version: string | null }>;
  /** Saisie de l'utilisateur (octets). */
  terminalWrite(id: number, data: Uint8Array): Promise<void>;
  terminalResize(id: number, cols: number, rows: number): Promise<void>;
  /** Arrête le programme du terminal. */
  terminalClose(id: number): Promise<void>;
}

const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/**
 * Moteur de l'application (pas la démonstration du navigateur) : ce que la démonstration ne
 * sait pas faire (bases attachées, export Parquet) n'est proposé qu'avec lui.
 */
export const realEngine = isTauri;

/** Moteur actif (astuce React : un module partagé plutôt qu'un contexte, qui ne change pas). */
export const backend: Backend = isTauri
  ? (await import('./tauri')).tauriBackend
  : (await import('./demo')).demoBackend;
