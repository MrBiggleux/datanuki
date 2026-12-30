import { onBackButtonPress } from '@tauri-apps/api/app';
import { Channel, invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type {
  SchemaFolderContent,
  SchemaFolderSummary,
  AiChunk,
  ConnectionCheck,
  CopilotDeviceCode,
  DataProgress,
  DbNotification,
  FileInfo,
  LaunchAction,
  Prerequisites,
  SessionHealth,
  SnapshotStep,
  SqlFile,
  TerminalEvent,
  UpdateProgress,
} from '../types';
import { DATA_FILE_EXTENSIONS, isDataPath } from '../dataFiles';
import type { Backend } from './index';

/** Extensions des scripts SQL (PL/SQL compris : packages, procédures, déclencheurs…). */
const SQL_EXTENSIONS = ['sql', 'pls', 'pks', 'pkb', 'prc', 'fnc', 'trg', 'ddl'];
const isSqlPath = (path: string) =>
  SQL_EXTENSIONS.includes(path.split('.').pop()?.toLowerCase() ?? '');

/**
 * Moteur Rust, par les commandes Tauri (`src-tauri/src/commands.rs`). Tauri convertit les
 * noms d'arguments camelCase en snake_case côté Rust.
 */
const call =
  <T>(command: string) =>
  (args?: Record<string, unknown>) =>
    invoke<T>(command, args);

const readSqlFile = (path: string) => invoke<SqlFile>('read_sql_file', { path });

/** Filtre d'un sélecteur de fichiers (extensions sans point, `*` pour tout). */
interface FileFilter {
  name: string;
  extensions: string[];
}

/**
 * Sélecteurs natifs ouverts par le moteur (`pick_files`, `pick_folder`) : les fichiers choisis
 * deviennent lisibles par l'interface (`src-tauri/src/file_access.rs`), un chemin quelconque
 * ne l'est pas ; de même pour l'écriture (`pick_save_path`). Le greffon de dialogue n'est plus
 * appelé par l'interface.
 */
const pickFiles = (title: string, filters: FileFilter[], multiple = false) =>
  invoke<string[]>('pick_files', { title, filters, multiple });
const pickFile = async (title: string, filters: FileFilter[] = []) =>
  (await pickFiles(title, filters))[0] ?? null;
const pickFolder = (title: string) => invoke<string | null>('pick_folder', { title });

export const tauriBackend: Backend = {
  kind: 'tauri',
  filesByPath: true,

  async openSqlFiles(title) {
    const paths = await pickFiles(
      title,
      [
        { name: 'SQL', extensions: SQL_EXTENSIONS },
        { name: 'Runbook (Markdown)', extensions: ['md'] },
        { name: '*', extensions: ['*'] },
      ],
      true,
    );
    return Promise.all(paths.map(readSqlFile));
  },
  readSqlFile,
  logFrontend: (level, message) => call<void>('log_frontend')({ level, message }),
  openLogDir: () => call<boolean>('open_log_dir')(),
  async openTextFile(title, filter) {
    const { allFiles, ...first } = filter;
    const filters = allFiles ? [first, { name: allFiles, extensions: ['*'] }] : [first];
    const path = await pickFile(title, filters);
    return path ? readSqlFile(path) : null;
  },
  writeSqlFile: (path, text, encoding) =>
    call<FileInfo>('write_sql_file')({ path, text, encoding }),
  writeSchemaFolder: (folder, files) =>
    call<SchemaFolderSummary>('write_schema_folder')({ folder, files }),
  readSchemaFolder: (folder) => call<SchemaFolderContent>('read_schema_folder')({ folder }),
  // Contenu brut dans le corps de l'appel (pas de JSON), chemin dans un en-tête.
  writeBinaryFile: (path, data) =>
    invoke<FileInfo>('write_binary_file', data, {
      headers: { path: encodeURIComponent(path) },
    }),
  fileModified: (path) => call<number | null>('file_modified')({ path }),
  onFilesDropped(callback, onHover) {
    // Glisser-déposer natif de Tauri : chemins des fichiers déposés sur la fenêtre (le moteur
    // les rend lisibles, `lib.rs`). Les fichiers de données restent des chemins : DuckDB les lit.
    const wanted = (path: string) => isSqlPath(path) || isDataPath(path);
    const unlisten = getCurrentWebview().onDragDropEvent(async (event) => {
      const { payload } = event;
      if (payload.type === 'enter') onHover?.(payload.paths.some(wanted));
      if (payload.type === 'leave') onHover?.(false);
      if (payload.type !== 'drop') return;
      onHover?.(false);
      const sql = payload.paths.filter(isSqlPath);
      const data = payload.paths.filter((p) => !isSqlPath(p) && isDataPath(p));
      if (sql.length || data.length)
        callback({ sql: await Promise.all(sql.map(readSqlFile)), data });
    });
    return () => void unlisten.then((stop) => stop());
  },

  onCloseRequested(confirm) {
    // Tauri attend le gestionnaire : sans `preventDefault`, la fenêtre est ensuite détruite.
    const unlisten = getCurrentWindow().onCloseRequested(async (event) => {
      if (!(await confirm())) event.preventDefault();
    });
    return () => void unlisten.then((stop) => stop());
  },

  onBackButton(callback) {
    // Astuce : s'abonner suffit à retirer le comportement par défaut (fermer l'activité).
    const listener = onBackButtonPress(callback);
    // Écouter n'existe que sur Android : un refus ailleurs ne change rien.
    listener.catch(() => undefined);
    return () =>
      void listener.then(
        (l) => l.unregister(),
        () => undefined,
      );
  },
  leaveApp: () => call<void>('leave_app')(),

  async setAppIcon(icon) {
    // 64 × 64 suffit à la barre des tâches (Windows la réduit) et garde l'appel léger.
    const size = 64;
    const small = document.createElement('canvas');
    small.width = size;
    small.height = size;
    const ctx = small.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(icon, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);
    // Pose par le moteur (app_icon.rs) : sous Windows, la grande icône aussi (barre des tâches).
    const applied = await call<boolean>('set_app_icon')({
      rgba: Array.from(data),
      width: size,
      height: size,
    });
    if (!applied) throw new Error('setAppIcon');
  },

  async pickDatabaseFile(title, provider) {
    const filter =
      provider === 'duckdb'
        ? { name: 'DuckDB', extensions: ['duckdb', 'ddb', 'db'] }
        : { name: 'SQLite', extensions: ['db', 'sqlite', 'sqlite3', 'db3'] };
    return pickFile(title, [filter, { name: '*', extensions: ['*'] }]);
  },
  sqliteEncrypted: (path) => call<boolean>('sqlite_encrypted')({ path }),
  createDatabaseFile: (provider, path, name, password) =>
    call<string>('create_database_file')({ provider, path, name, password }),
  pickZipFile: (title) => pickFile(title, [{ name: 'ZIP', extensions: ['zip'] }]),
  pickDirectory: pickFolder,
  // « Enregistrer sous » ouvert par le moteur : le fichier choisi devient inscriptible.
  pickSavePath: (title, defaultName, extension) =>
    invoke<string | null>('pick_save_path', { title, defaultName, extension }),

  listConnections: () => call<never>('list_connections')(),
  saveConnection: (config, password, sshSecret) =>
    call<never>('save_connection')({ config, password, sshSecret }),
  deriveConnection: (sourceId, database, name, folder) =>
    call<never>('derive_connection')({ sourceId, database, name, folder }),
  deleteConnection: (id) => call<void>('delete_connection')({ id }),
  testConnection: (config, password, sshSecret) =>
    call<never>('test_connection')({ config, password, sshSecret }),
  connectionSchemas: (config, password, sshSecret) =>
    call<never>('connection_schemas')({ config, password, sshSecret }),
  trustSshHost: (host, fingerprint) => call<void>('ssh_trust_host')({ host, fingerprint }),
  checkConnections(ids, onResult) {
    // Canal Tauri : les résultats arrivent pendant que la commande attend les autres.
    const channel = new Channel<ConnectionCheck>();
    channel.onmessage = onResult;
    return call<void>('check_connections')({ ids, onResult: channel });
  },
  tnsFile: () => call<never>('tns_file')(),
  setTnsDirectory: (dir) => call<void>('set_tns_directory')({ dir }),
  setOracleClientDirectory: (dir) => call<void>('set_oracle_client_directory')({ dir }),
  prerequisites: () => call<Prerequisites>('prerequisites')({}),
  displayInfo: () => call<never>('display_info')(),
  utplsqlDownload: () => call<never>('utplsql_download')(),
  utplsqlOpen: (path) => call<never>('utplsql_open')({ path }),
  findImportSources: () => call<never>('find_import_sources')(),
  readImportSource: (path, key) => call<never>('read_import_source')({ path, key }),
  forgetImportSecrets: () => call<void>('forget_import_secrets')(),

  listWorksheets: (connectionId) => call<never>('list_worksheets')({ connectionId }),
  saveWorksheet: (worksheet) => call<never>('save_worksheet')({ worksheet }),
  deleteWorksheet: (id) => call<void>('delete_worksheet')({ id }),
  listSnippets: () => call<never>('list_snippets')({}),
  saveSnippet: (snippet) => call<never>('save_snippet')({ snippet }),
  deleteSnippet: (id) => call<void>('delete_snippet')({ id }),
  listLibrarySnippets: (dir) => call<never>('library_snippets')({ dir }),
  saveLibrarySnippet: (dir, snippet) => call<never>('save_library_snippet')({ dir, snippet }),
  deleteLibrarySnippet: (dir, id) => call<void>('delete_library_snippet')({ dir, id }),
  dbLibrarySnippets: (connectionId, table) =>
    call<never>('db_library_snippets')({ connectionId, table }),
  createDbLibrary: (connectionId, table) =>
    call<void>('create_db_library')({ connectionId, table }),
  saveDbLibrarySnippet: (connectionId, table, snippet) =>
    call<never>('save_db_library_snippet')({ connectionId, table, snippet }),
  deleteDbLibrarySnippet: (connectionId, table, id) =>
    call<void>('delete_db_library_snippet')({ connectionId, table, id }),
  salesforceDeviceStart: (host, clientId) =>
    call<never>('salesforce_device_start')({ host, clientId }),
  salesforceDevicePoll: (host, clientId, deviceCode) =>
    call<never>('salesforce_device_poll')({ host, clientId, deviceCode }),
  shareConnections: (ids, passphrase, includePasswords, expiresInHours) =>
    call<never>('share_connections')({ ids, passphrase, includePasswords, expiresInHours }),
  azureStatus: () => invoke('azure_status'),
  azureLogin: () => call<never>('azure_login')(),
  azureFindServer: (host) => call<never>('azure_find_server')({ host }),
  azureAddFirewallRule: (serverId, name, startIp, endIp) =>
    call<never>('azure_add_firewall_rule')({ serverId, name, startIp, endIp }),
  inspectShare: (text, passphrase) => call<never>('inspect_share')({ text, passphrase }),
  importShare: (text, passphrase, picks) =>
    call<never>('import_share')({ text, passphrase, picks }),
  readCollection: (dir) => call<never>('read_collection')({ dir }),
  openCollection: (dir, passphrase, create) =>
    call<void>('open_collection')({ dir, passphrase, create }),
  changeCollectionPassphrase: (dir, passphrase) =>
    call<void>('change_collection_passphrase')({ dir, passphrase }),
  forgetCollection: (dir) => call<void>('forget_collection')({ dir }),
  publishConnections: (dir, items, includePasswords) =>
    call<never>('publish_connections')({ dir, items, includePasswords }),
  takeConnections: (dir, picks) => call<never>('take_connections')({ dir, picks }),
  removeFromCollection: (dir, ids) => call<void>('remove_from_collection')({ dir, ids }),
  pickKeyFile: (title) => pickFile(title),
  pickEnvironmentFile: (title) => pickFile(title, [{ name: 'Datanuki', extensions: ['datanuki'] }]),
  exportEnvironment: (path, password, secrets, ui) =>
    call<never>('export_environment')({
      path,
      password,
      passwords: secrets.passwords,
      aiKeys: secrets.aiKeys,
      ui,
    }),
  inspectEnvironment: (path, password) => call<never>('inspect_environment')({ path, password }),
  importEnvironment: (path, password, secrets) =>
    call<never>('import_environment')({
      path,
      password,
      passwords: secrets.passwords,
      aiKeys: secrets.aiKeys,
    }),
  listAiAnswers: (connectionId) => call<never>('list_ai_answers')({ connectionId }),
  saveAiAnswer: (answer) => call<never>('save_ai_answer')({ answer }),
  deleteAiAnswer: (id) => call<void>('delete_ai_answer')({ id }),
  clearAiAnswers: (connectionId) => call<void>('clear_ai_answers')({ connectionId }),
  listCheckupSnapshots: (connectionId) => call<never>('list_checkup_snapshots')({ connectionId }),
  saveCheckupSnapshot: (snapshot) => call<never>('save_checkup_snapshot')({ snapshot }),
  deleteCheckupSnapshot: (id) => call<void>('delete_checkup_snapshot')({ id }),

  loadWorkspace: () => call<string | null>('load_workspace')(),
  saveWorkspace: (text) => call<void>('save_workspace')({ text }),

  listDiagrams: (connectionId) => call<never>('list_diagrams')({ connectionId }),
  saveDiagram: (diagram) => call<never>('save_diagram')({ diagram }),
  deleteDiagram: (id) => call<void>('delete_diagram')({ id }),

  openSession: (connectionId, password) => call<never>('open_session')({ connectionId, password }),
  closeSession: (sessionId) => call<void>('close_session')({ sessionId }),
  execute: (sessionId, sql, maxRows, binds, run, paged, documents) =>
    call<never>('execute')({ sessionId, sql, maxRows, binds, run, paged, documents }),
  fetchMore: (resultId, maxRows, run) => call<never>('fetch_more')({ resultId, maxRows, run }),
  resultPage: (resultId, offset, limit) => call<never>('result_page')({ resultId, offset, limit }),
  // Octets bruts (`ipc::Response` du moteur) : un ArrayBuffer, pas un tableau JSON.
  openCellFile: (resultId, row, column, extension) =>
    invoke('open_cell_file', { resultId, row, column, extension }),
  cellBytes: async (resultId, row, column) =>
    new Uint8Array(await invoke<ArrayBuffer>('cell_bytes', { resultId, row, column })),
  releaseResult: (resultId) => call<void>('release_result')({ resultId }),
  retainResult: (resultId) => call<string>('retain_result')({ resultId }),
  compareResults: (resultA, resultB, key, maxDifferences) =>
    call<never>('compare_results')({ resultA, resultB, key, maxDifferences }),
  cancel: (sessionId, run) => call<void>('cancel')({ sessionId, run }),
  runState: (sessionId, run) => call<never>('run_state')({ sessionId, run }),
  setAutoCommit: (sessionId, on) => call<void>('set_auto_commit')({ sessionId, on }),
  setSessionWritable: (sessionId, on) => call<void>('set_session_writable')({ sessionId, on }),
  inTransaction: (sessionId) => call<boolean>('in_transaction')({ sessionId }),
  checkSession: (sessionId) => call<SessionHealth>('check_session')({ sessionId }),
  commit: (sessionId) => call<void>('commit')({ sessionId }),
  rollback: (sessionId) => call<void>('rollback')({ sessionId }),
  explain: (sessionId, sql, analyze) => call<never>('explain')({ sessionId, sql, analyze }),
  exportResult: (resultId, path, options) =>
    call<number>('export_result')({ resultId, path, options }),

  schemas: (sessionId) => call<never>('schemas')({ sessionId }),
  objects: (sessionId, schema, kind) => call<never>('objects')({ sessionId, schema, kind }),
  columns: (sessionId, schema, table) => call<never>('columns')({ sessionId, schema, table }),
  schemaColumns: (sessionId, schema) => call<never>('schema_columns')({ sessionId, schema }),
  tableObjects: (sessionId, schema, table, kind) =>
    call<never>('table_objects')({ sessionId, schema, table, kind }),
  tableStates: (sessionId, schema) => call<never>('table_states')({ sessionId, schema }),
  completion: (sessionId, schema) => call<never>('completion')({ sessionId, schema }),
  routines: (sessionId, schema) => call<never>('routines')({ sessionId, schema }),
  relations: (sessionId, schema) => call<never>('relations')({ sessionId, schema }),
  parameters: (sessionId, object) => call<never>('parameters')({ sessionId, object }),
  routineColumns: (sessionId, object) => call<never>('routine_columns')({ sessionId, object }),
  compareSnapshot: (sessionId, schema, options, opId, onStep) => {
    const channel = new Channel<SnapshotStep>();
    channel.onmessage = onStep;
    return invoke('compare_snapshot', { sessionId, schema, options, opId, onStep: channel });
  },
  compareData: (request, opId, onProgress) => {
    const channel = new Channel<DataProgress>();
    channel.onmessage = onProgress;
    return invoke('compare_data', { request, opId, onProgress: channel });
  },
  compareCancel: (opId) => invoke('compare_cancel', { opId }),
  pickDataFile: (title) =>
    pickFile(title, [
      {
        name: 'CSV, Excel, OpenDocument',
        extensions: ['csv', 'tsv', 'txt', 'xlsx', 'xlsm', 'xls', 'xlsb', 'ods'],
      },
      { name: '*', extensions: ['*'] },
    ]),
  pickOpenDataFiles: (title) =>
    pickFiles(
      title,
      [
        { name: 'CSV, JSON, Parquet, Excel, OpenDocument', extensions: DATA_FILE_EXTENSIONS },
        { name: '*', extensions: ['*'] },
      ],
      true,
    ),
  attachDataFile: (sessionId, path) => call<never>('attach_data_file')({ sessionId, path }),
  attachConnection: (sessionId, connectionId, install) =>
    call<never>('attach_connection')({ sessionId, connectionId, install }),
  detachDatabase: (sessionId, alias) => call<never>('detach_database')({ sessionId, alias }),
  dependencies: (sessionId, object) => call<never>('dependencies')({ sessionId, object }),
  dependenciesPart: (sessionId, object, direction) =>
    call<never>('dependencies_part')({ sessionId, object, direction }),
  invalidObjects: (sessionId, schema) => call<never>('invalid_objects')({ sessionId, schema }),
  recompile: (sessionId, schema, name, objectType) =>
    call<never>('recompile')({ sessionId, schema, name, objectType }),
  activity: (sessionId) => call<never>('activity')({ sessionId }),
  endSession: (sessionId, killId, queryOnly) =>
    call<void>('end_session')({ sessionId, killId, queryOnly }),
  previewDataFile: (options) => call<never>('preview_data_file')({ options }),
  importData: (request, opId, onProgress) => {
    const channel = new Channel<number>();
    channel.onmessage = onProgress;
    return invoke('import_data', { request, opId, onProgress: channel });
  },
  importCancel: (opId) => invoke('import_cancel', { opId }),
  copyTable: (request, opId, onProgress) => {
    const channel = new Channel<number>();
    channel.onmessage = onProgress;
    return invoke('copy_table', { request, opId, onProgress: channel });
  },
  copyCancel: (opId) => invoke('copy_cancel', { opId }),
  subsetCollect: (request, opId, onProgress) => {
    const channel = new Channel<number>();
    channel.onmessage = onProgress;
    return invoke('subset_collect', { request, opId, onProgress: channel });
  },
  subsetWrite: (request, opId, onProgress) => {
    const channel = new Channel<number>();
    channel.onmessage = onProgress;
    return invoke('subset_write', { request, opId, onProgress: channel });
  },
  subsetForget: (id) => invoke('subset_forget', { id }),
  exportQuery: (sessionId, sql, path, options, opId, onProgress) => {
    const channel = new Channel<number>();
    channel.onmessage = onProgress;
    return invoke('export_query', { sessionId, sql, path, options, opId, onProgress: channel });
  },
  exportCancel: (opId) => invoke('export_cancel', { opId }),
  listen: (request, opId, onNotification) => {
    const channel = new Channel<DbNotification>();
    channel.onmessage = onNotification;
    return invoke('listen', { request, opId, onNotification: channel });
  },
  listenStop: (opId) => invoke('listen_stop', { opId }),
  notifySend: (message) => invoke('notify_send', { message }),
  tableDesign: (sessionId, schema, table) =>
    call<never>('table_design')({ sessionId, schema, table }),
  tableDesignPart: (sessionId, schema, table, part) =>
    call<never>('table_design_part')({ sessionId, schema, table, part }),
  debugStart: (request) => call<never>('debug_start')({ request }),
  debugStep: (id, action) => call<never>('debug_step')({ id, action }),
  debugValues: (id, frame, names) => call<never>('debug_values')({ id, frame, names }),
  debugBreakpoints: (id, breakpoints) => call<never>('debug_breakpoints')({ id, breakpoints }),
  debugStop: (id) => call<never>('debug_stop')({ id }),
  unitSource: (sessionId, unit) => call<never>('unit_source')({ sessionId, unit }),
  maskingForced: () => call<never>('masking_forced')(),
  setLauncher: (launcher) => call<never>('set_launcher')({ launcher }),
  takeLaunch: () => call<never>('take_launch')(),
  onLaunch(callback) {
    // Évènement du moteur : second lancement par la Jump List, clic dans le menu du Dock.
    const unlisten = listen<LaunchAction>('datanuki://launch', (e) => callback(e.payload));
    return () => void unlisten.then((stop) => stop());
  },
  updateStatus: () => invoke('update_status'),
  updateCheck: (language) => invoke('update_check', { language }),
  updateDownload(onProgress) {
    const channel = new Channel<UpdateProgress>();
    channel.onmessage = onProgress;
    return call<never>('update_download')({ onProgress: channel });
  },
  updateInstall: () => call<never>('update_install')(),
  oracleClientPackage: () => call<never>('oracle_client_package')(),
  oracleClientInstall(path, onProgress) {
    const channel = new Channel<{ received: number; total: number }>();
    channel.onmessage = onProgress;
    return call<never>('oracle_client_install')({ path, onProgress: channel });
  },
  tableStats: (sessionId, schema, table) =>
    call<never>('table_stats')({ sessionId, schema, table }),
  objectComment: (sessionId, object) => call<never>('object_comment')({ sessionId, object }),
  objectSource: (sessionId, object, part) =>
    call<string>('object_source')({ sessionId, object, part: part ?? null }),
  compileState: (sessionId, object) => call<never>('compile_state')({ sessionId, object }),
  openUrl: (url) => invoke('open_url', { url }),

  aiPolicy: () => invoke('ai_policy'),
  aiStatus: () => invoke('ai_status'),
  setAiKey: (provider, key) => invoke('set_ai_key', { provider, key }),
  aiCheck: (provider, key) => invoke('ai_check', { provider, key }),
  aiLocalModels: (endpoint, provider, key) =>
    invoke('ai_local_models', { endpoint, provider: provider ?? null, key: key ?? null }),
  copilotStatus: () => invoke('copilot_status'),
  copilotModels: () => invoke('copilot_models'),
  copilotLogin: (onCode) => {
    // Canal Tauri : le code arrive pendant que la commande attend l'autorisation.
    const channel = new Channel<CopilotDeviceCode>();
    channel.onmessage = onCode;
    return invoke('copilot_login', { onCode: channel });
  },
  copilotLoginCancel: () => invoke('copilot_login_cancel'),
  aiSql: (request, opId) => invoke('ai_sql', { request, opId }),
  aiCancel: (opId) => invoke('ai_cancel', { opId }),
  onAiChunk(callback) {
    const unlisten = listen<AiChunk>('datanuki://ai', (e) => callback(e.payload));
    return () => void unlisten.then((stop) => stop());
  },
  terminalProfiles: () => invoke('terminal_profiles'),
  terminalOpen(profile, size, onOutput, onEvent, options = {}) {
    // Sortie en octets bruts (`InvokeResponseBody::Raw`) : reçue en ArrayBuffer, sans JSON.
    const output = new Channel<ArrayBuffer>();
    output.onmessage = (buffer) => onOutput(new Uint8Array(buffer));
    const events = new Channel<TerminalEvent>();
    events.onmessage = onEvent;
    return invoke('terminal_open', {
      profile,
      connection: options.connection ?? null,
      session: options.session ?? null,
      confirmed: options.confirmed ?? false,
      cols: size.cols,
      rows: size.rows,
      onOutput: output,
      onEvent: events,
      script: options.script ?? null,
    });
  },
  terminalWrite: (id, data) => invoke('terminal_write', { id, data: Array.from(data) }),
  terminalResize: (id, cols, rows) => invoke('terminal_resize', { id, cols, rows }),
  terminalClose: (id) => invoke('terminal_close', { id }),
  terminalSqlplusInstall(onProgress) {
    const channel = new Channel<{ received: number; total: number }>();
    channel.onmessage = onProgress;
    return invoke('terminal_sqlplus_install', { onProgress: channel });
  },
};
