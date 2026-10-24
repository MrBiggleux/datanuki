//! Commandes Tauri : une par méthode de `src/lib/backend/index.ts` (même nom en
//! snake_case). Les requêtes tournent sur le runtime asynchrone de Tauri ; les pilotes
//! bloquants (SQLite, Oracle) passent eux-mêmes sur des fils dédiés.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use datanuki_core::plan::Plan;
use datanuki_core::types::*;
use datanuki_core::{Error, Sessions};
use tauri::State;

use crate::connections::{ConnectionStore, SavedConnection};
use crate::diagrams::{Diagram, DiagramStore};
use crate::files::{self, FileEncoding, FileInfo, SqlFile};
use crate::worksheets::{Worksheet, WorksheetStore};

pub struct AppState {
    pub connections: ConnectionStore,
    pub worksheets: WorksheetStore,
    pub diagrams: DiagramStore,
    pub sessions: Arc<Sessions>,
}

/// Erreurs structurées `{ code, subject?, detail? }`, traduites par l'interface.
type CmdResult<T> = Result<T, Error>;

/// Mot de passe saisi, sinon celui du trousseau.
fn password_for(state: &AppState, id: &str, typed: Option<String>) -> CmdResult<Option<String>> {
    match typed {
        Some(password) => Ok(Some(password)),
        None if id.is_empty() => Ok(None),
        None => state.connections.password(id),
    }
}

/* ── Journal de l'application ─────────────────────────────────────────────── */

/// Entrée du journal envoyée par l'interface (commandes en échec, instructions SQL en
/// erreur, erreurs non rattrapées), nettoyée et limitée en débit.
#[tauri::command]
pub fn log_frontend(
    limiter: State<'_, crate::applog::FrontLimiter>,
    level: crate::applog::FrontLevel,
    message: String,
) {
    crate::applog::log_front(&limiter, level, &message);
}

/// Ouvre le dossier des journaux dans l'explorateur ; `false` s'il est introuvable.
#[tauri::command]
pub fn open_log_dir(app: tauri::AppHandle) -> bool {
    use tauri_plugin_opener::OpenerExt;
    crate::applog::log_dir(&app).is_some_and(|dir| {
        app.opener()
            .open_path(dir.to_string_lossy(), None::<&str>)
            .is_ok()
    })
}

/* ── Connexions enregistrées ─────────────────────────────────────────────── */

#[tauri::command]
pub fn list_connections(state: State<'_, AppState>) -> Vec<SavedConnection> {
    state.connections.list()
}

#[tauri::command]
pub fn save_connection(
    state: State<'_, AppState>,
    config: ConnectionConfig,
    password: Option<String>,
) -> CmdResult<SavedConnection> {
    state.connections.save(config, password)
}

#[tauri::command]
pub fn delete_connection(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    state.connections.delete(&id)?;
    // Les feuilles et diagrammes de la connexion disparaissent avec elle.
    state.worksheets.delete_for_connection(&id)?;
    state.diagrams.delete_for_connection(&id)
}

/* ── Feuilles enregistrées ───────────────────────────────────────────────── */

#[tauri::command]
pub fn list_worksheets(
    state: State<'_, AppState>,
    connection_id: Option<String>,
) -> Vec<Worksheet> {
    state.worksheets.list(connection_id.as_deref())
}

#[tauri::command]
pub fn save_worksheet(state: State<'_, AppState>, worksheet: Worksheet) -> CmdResult<Worksheet> {
    state.worksheets.save(worksheet)
}

#[tauri::command]
pub fn delete_worksheet(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    state.worksheets.delete(&id)
}

/* ── Diagrammes ──────────────────────────────────────────────────────────── */

#[tauri::command]
pub fn list_diagrams(state: State<'_, AppState>, connection_id: Option<String>) -> Vec<Diagram> {
    state.diagrams.list(connection_id.as_deref())
}

#[tauri::command]
pub fn save_diagram(state: State<'_, AppState>, diagram: Diagram) -> CmdResult<Diagram> {
    state.diagrams.save(diagram)
}

#[tauri::command]
pub fn delete_diagram(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    state.diagrams.delete(&id)
}

#[tauri::command]
pub async fn test_connection(
    state: State<'_, AppState>,
    config: ConnectionConfig,
    password: Option<String>,
) -> CmdResult<ServerInfo> {
    let password = password_for(&state, &config.id, password)?;
    datanuki_core::test_connection(&config, password.as_deref()).await
}

/* ── Sessions et exécution ───────────────────────────────────────────────── */

#[tauri::command]
pub async fn open_session(
    state: State<'_, AppState>,
    connection_id: String,
    password: Option<String>,
) -> CmdResult<SessionInfo> {
    let connection = state.connections.get(&connection_id)?;
    let password = password_for(&state, &connection_id, password)?;
    state
        .sessions
        .open(&connection.config, password.as_deref())
        .await
}

#[tauri::command]
pub fn close_session(state: State<'_, AppState>, session_id: String) {
    state.sessions.close(&session_id);
}

#[tauri::command]
pub async fn execute(
    state: State<'_, AppState>,
    session_id: String,
    sql: String,
    max_rows: usize,
    binds: Option<Vec<BindVariable>>,
) -> CmdResult<ExecOutcome> {
    state
        .sessions
        .execute_binds(&session_id, &sql, max_rows, &binds.unwrap_or_default())
        .await
}

#[tauri::command]
pub async fn result_page(
    state: State<'_, AppState>,
    result_id: String,
    offset: usize,
    limit: usize,
) -> CmdResult<Vec<Row>> {
    state.sessions.page(&result_id, offset, limit)
}

#[tauri::command]
pub fn release_result(state: State<'_, AppState>, result_id: String) {
    state.sessions.release(&result_id);
}

#[tauri::command]
pub async fn cancel(state: State<'_, AppState>, session_id: String) -> CmdResult<()> {
    state.sessions.cancel(&session_id).await
}

#[tauri::command]
pub async fn set_auto_commit(
    state: State<'_, AppState>,
    session_id: String,
    on: bool,
) -> CmdResult<()> {
    state.sessions.set_auto_commit(&session_id, on).await
}

#[tauri::command]
pub async fn in_transaction(state: State<'_, AppState>, session_id: String) -> CmdResult<bool> {
    state.sessions.in_transaction(&session_id).await
}

#[tauri::command]
pub async fn commit(state: State<'_, AppState>, session_id: String) -> CmdResult<()> {
    state.sessions.commit(&session_id).await
}

#[tauri::command]
pub async fn rollback(state: State<'_, AppState>, session_id: String) -> CmdResult<()> {
    state.sessions.rollback(&session_id).await
}

#[tauri::command]
pub async fn explain(
    state: State<'_, AppState>,
    session_id: String,
    sql: String,
    analyze: bool,
) -> CmdResult<Plan> {
    state.sessions.explain(&session_id, &sql, analyze).await
}

#[tauri::command]
pub async fn export_result(
    state: State<'_, AppState>,
    result_id: String,
    path: PathBuf,
    options: ExportOptions,
) -> CmdResult<usize> {
    // L'écriture d'un gros classeur prend du temps : sur un fil dédié.
    let sessions = state.sessions.clone();
    tauri::async_runtime::spawn_blocking(move || sessions.export(&result_id, &path, &options))
        .await
        .map_err(|e| datanuki_core::err!(Task).detail(e))?
}

/* ── Métadonnées ─────────────────────────────────────────────────────────── */

#[tauri::command]
pub async fn schemas(state: State<'_, AppState>, session_id: String) -> CmdResult<Vec<SchemaInfo>> {
    state.sessions.schemas(&session_id).await
}

#[tauri::command]
pub async fn objects(
    state: State<'_, AppState>,
    session_id: String,
    schema: String,
    kind: ObjectKind,
) -> CmdResult<Vec<DbObject>> {
    state.sessions.objects(&session_id, &schema, kind).await
}

#[tauri::command]
pub async fn columns(
    state: State<'_, AppState>,
    session_id: String,
    schema: String,
    table: String,
) -> CmdResult<Vec<ColumnInfo>> {
    state.sessions.columns(&session_id, &schema, &table).await
}

#[tauri::command]
pub async fn table_objects(
    state: State<'_, AppState>,
    session_id: String,
    schema: String,
    table: String,
    kind: ObjectKind,
) -> CmdResult<Vec<DbObject>> {
    state
        .sessions
        .table_objects(&session_id, &schema, &table, kind)
        .await
}

#[tauri::command]
pub async fn completion(
    state: State<'_, AppState>,
    session_id: String,
    schema: String,
) -> CmdResult<Vec<TableColumns>> {
    state.sessions.completion(&session_id, &schema).await
}

#[tauri::command]
pub async fn schema_columns(
    state: State<'_, AppState>,
    session_id: String,
    schema: String,
) -> CmdResult<Vec<TableColumnInfo>> {
    state.sessions.schema_columns(&session_id, &schema).await
}

#[tauri::command]
pub async fn relations(
    state: State<'_, AppState>,
    session_id: String,
    schema: String,
) -> CmdResult<Vec<Relation>> {
    state.sessions.relations(&session_id, &schema).await
}

#[tauri::command]
pub async fn table_design(
    state: State<'_, AppState>,
    session_id: String,
    schema: String,
    table: String,
) -> CmdResult<TableDesign> {
    state
        .sessions
        .table_design(&session_id, &schema, &table)
        .await
}

#[tauri::command]
pub async fn routine_columns(
    state: State<'_, AppState>,
    session_id: String,
    object: DbObject,
) -> CmdResult<Vec<ColumnInfo>> {
    state.sessions.routine_columns(&session_id, &object).await
}

#[tauri::command]
pub async fn parameters(
    state: State<'_, AppState>,
    session_id: String,
    object: DbObject,
) -> CmdResult<Vec<RoutineParameter>> {
    state.sessions.parameters(&session_id, &object).await
}

#[tauri::command]
pub async fn object_source(
    state: State<'_, AppState>,
    session_id: String,
    object: DbObject,
) -> CmdResult<String> {
    state.sessions.source(&session_id, &object).await
}

#[tauri::command]
pub fn categories(provider: Provider) -> Vec<ObjectKind> {
    provider.categories().to_vec()
}

/* ── Fichiers .sql ───────────────────────────────────────────────────────── */

#[tauri::command]
pub async fn read_sql_file(path: PathBuf) -> CmdResult<SqlFile> {
    tauri::async_runtime::spawn_blocking(move || files::read(&path))
        .await
        .map_err(|e| datanuki_core::err!(Task).detail(e))?
}

#[tauri::command]
pub async fn write_sql_file(
    path: PathBuf,
    text: String,
    encoding: FileEncoding,
) -> CmdResult<FileInfo> {
    tauri::async_runtime::spawn_blocking(move || files::write(&path, &text, encoding))
        .await
        .map_err(|e| datanuki_core::err!(Task).detail(e))?
}

/// Fichier binaire : contenu brut dans le corps de l'appel, chemin dans l'en-tête `path`
/// (encodé pour un URI).
#[tauri::command]
pub async fn write_binary_file(request: tauri::ipc::Request<'_>) -> CmdResult<FileInfo> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err(datanuki_core::err!(Task).detail("contenu binaire attendu"));
    };
    let path = request
        .headers()
        .get("path")
        .and_then(|v| v.to_str().ok())
        .map(files::percent_decode)
        .ok_or_else(|| datanuki_core::err!(Task).detail("chemin manquant"))?;
    let bytes = bytes.clone();
    tauri::async_runtime::spawn_blocking(move || files::write_bytes(Path::new(&path), &bytes))
        .await
        .map_err(|e| datanuki_core::err!(Task).detail(e))?
}

#[tauri::command]
pub fn file_modified(path: PathBuf) -> Option<i64> {
    files::modified(&path)
}
