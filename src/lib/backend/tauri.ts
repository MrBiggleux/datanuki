import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { open, save } from '@tauri-apps/plugin-dialog';
import type { FileInfo, SqlFile } from '../types';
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

export const tauriBackend: Backend = {
  kind: 'tauri',
  filesByPath: true,

  async openSqlFiles(title) {
    const result = await open({
      title,
      multiple: true,
      directory: false,
      filters: [
        { name: 'SQL', extensions: SQL_EXTENSIONS },
        { name: '*', extensions: ['*'] },
      ],
    });
    const paths = Array.isArray(result) ? result : typeof result === 'string' ? [result] : [];
    return Promise.all(paths.map(readSqlFile));
  },
  readSqlFile,
  logFrontend: (level, message) => call<void>('log_frontend')({ level, message }),
  openLogDir: () => call<boolean>('open_log_dir')(),
  async openTextFile(title, filter) {
    const path = await open({ title, multiple: false, directory: false, filters: [filter] });
    return typeof path === 'string' ? readSqlFile(path) : null;
  },
  writeSqlFile: (path, text, encoding) =>
    call<FileInfo>('write_sql_file')({ path, text, encoding }),
  // Contenu brut dans le corps de l'appel (pas de JSON), chemin dans un en-tête.
  writeBinaryFile: (path, data) =>
    invoke<FileInfo>('write_binary_file', data, {
      headers: { path: encodeURIComponent(path) },
    }),
  fileModified: (path) => call<number | null>('file_modified')({ path }),
  onSqlFilesDropped(callback, onHover) {
    // Glisser-déposer natif de Tauri : chemins des fichiers déposés sur la fenêtre.
    const unlisten = getCurrentWebview().onDragDropEvent(async (event) => {
      const { payload } = event;
      if (payload.type === 'enter') onHover?.(payload.paths.some(isSqlPath));
      if (payload.type === 'leave') onHover?.(false);
      if (payload.type !== 'drop') return;
      onHover?.(false);
      const paths = payload.paths.filter(isSqlPath);
      if (paths.length) callback(await Promise.all(paths.map(readSqlFile)));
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

  async pickDatabaseFile(title, provider) {
    const filter =
      provider === 'duckdb'
        ? { name: 'DuckDB', extensions: ['duckdb', 'ddb', 'db'] }
        : { name: 'SQLite', extensions: ['db', 'sqlite', 'sqlite3', 'db3'] };
    const result = await open({
      title,
      multiple: false,
      directory: false,
      filters: [filter, { name: '*', extensions: ['*'] }],
    });
    return typeof result === 'string' ? result : null;
  },
  async pickDirectory(title) {
    const result = await open({ title, directory: true, multiple: false });
    return typeof result === 'string' ? result : null;
  },
  pickSavePath: (title, defaultName, extension) =>
    save({
      title,
      defaultPath: defaultName,
      filters: [{ name: extension, extensions: [extension] }],
    }),

  listConnections: () => call<never>('list_connections')(),
  saveConnection: (config, password) => call<never>('save_connection')({ config, password }),
  deleteConnection: (id) => call<void>('delete_connection')({ id }),
  testConnection: (config, password) => call<never>('test_connection')({ config, password }),

  listWorksheets: (connectionId) => call<never>('list_worksheets')({ connectionId }),
  saveWorksheet: (worksheet) => call<never>('save_worksheet')({ worksheet }),
  deleteWorksheet: (id) => call<void>('delete_worksheet')({ id }),

  listDiagrams: (connectionId) => call<never>('list_diagrams')({ connectionId }),
  saveDiagram: (diagram) => call<never>('save_diagram')({ diagram }),
  deleteDiagram: (id) => call<void>('delete_diagram')({ id }),

  openSession: (connectionId, password) => call<never>('open_session')({ connectionId, password }),
  closeSession: (sessionId) => call<void>('close_session')({ sessionId }),
  execute: (sessionId, sql, maxRows, binds) =>
    call<never>('execute')({ sessionId, sql, maxRows, binds }),
  resultPage: (resultId, offset, limit) => call<never>('result_page')({ resultId, offset, limit }),
  releaseResult: (resultId) => call<void>('release_result')({ resultId }),
  cancel: (sessionId) => call<void>('cancel')({ sessionId }),
  setAutoCommit: (sessionId, on) => call<void>('set_auto_commit')({ sessionId, on }),
  inTransaction: (sessionId) => call<boolean>('in_transaction')({ sessionId }),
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
  completion: (sessionId, schema) => call<never>('completion')({ sessionId, schema }),
  relations: (sessionId, schema) => call<never>('relations')({ sessionId, schema }),
  parameters: (sessionId, object) => call<never>('parameters')({ sessionId, object }),
  routineColumns: (sessionId, object) => call<never>('routine_columns')({ sessionId, object }),
  tableDesign: (sessionId, schema, table) =>
    call<never>('table_design')({ sessionId, schema, table }),
  objectSource: (sessionId, object) => call<string>('object_source')({ sessionId, object }),
};
