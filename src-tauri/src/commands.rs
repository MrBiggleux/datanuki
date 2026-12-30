//! Commandes Tauri : une par méthode de `src/lib/backend/index.ts` (même nom en
//! snake_case). Les requêtes tournent sur le runtime asynchrone de Tauri ; les pilotes
//! bloquants (SQLite, Oracle) passent eux-mêmes sur des fils dédiés.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use datanuki_core::compare::{
    DataDiff, DataRequest, Jobs, ResultDiff, SchemaSnapshot, SnapshotOptions, SnapshotStep,
};
use datanuki_core::plan::Plan;
use datanuki_core::types::*;
use datanuki_core::{Error, Sessions};
use tauri::ipc::Channel;
use tauri::{Manager, State};

use std::collections::{BTreeMap, HashMap};

use datanuki_core::drivers::salesforce;

use crate::answers::{AiAnswer, AnswerStore};
use crate::checkups::{CheckupSnapshot, CheckupStore};
use crate::connections::{ConnectionStore, Origin, SavedConnection};
use crate::diagrams::{Diagram, DiagramStore};
use crate::environment::{self, Environment, EnvironmentSummary};
use crate::files::{self, FileEncoding, FileInfo, SqlFile};
use crate::share::{self, SharePick, SharePreview, Shared, SharedConnection};
use crate::snippets::{Snippet, SnippetStore};
use crate::worksheets::{Worksheet, WorksheetStore};
use crate::workspace::WorkspaceFile;

pub struct AppState {
    pub connections: ConnectionStore,
    pub worksheets: WorksheetStore,
    pub snippets: SnippetStore,
    /// Historique de l'assistant IA, par connexion.
    pub answers: AnswerStore,
    /// Instantanés du bilan de santé, par connexion et par schéma.
    pub checkups: CheckupStore,
    pub diagrams: DiagramStore,
    /// Onglets et feuilles ouverts, rouverts au démarrage.
    pub workspace: WorkspaceFile,
    pub sessions: Arc<Sessions>,
    /// Comparaisons de schémas ou de données en cours (annulation).
    pub compare_jobs: Jobs,
    /// Autorisations Salesforce obtenues, pas encore enregistrées : jeton d'actualisation par
    /// identifiant (l'interface ne voit que l'identifiant, `salesforce-grant:<id>`).
    pub grants: std::sync::Mutex<HashMap<String, String>>,
    /// Mots de passe trouvés par l'import des connexions d'autres outils : l'interface n'en
    /// voit que les jetons (`import-secret:<id>`).
    pub import_vault: crate::import_vault::ImportVault,
    /// Fichiers que l'interface peut faire lire (choisis, trouvés ou écrits par le moteur).
    pub file_access: crate::file_access::FileAccess,
    /// Collection d'équipe : connexions partagées dans un dossier, chiffrées.
    pub collection: crate::collection::CollectionState,
}

/// Préfixe d'une autorisation Salesforce passée à la place d'un mot de passe.
const GRANT: &str = "salesforce-grant:";

/// Secret à utiliser : jeton d'actualisation d'une autorisation Salesforce, mot de passe
/// trouvé par l'import (jeton du coffre), sinon le texte.
fn resolve_secret(state: &AppState, secret: String) -> CmdResult<String> {
    if secret.starts_with(crate::import_vault::PREFIX) {
        return state
            .import_vault
            .resolve(&secret)
            .ok_or_else(|| datanuki_core::err!(AuthFailed).detail("import-secret"));
    }
    match secret.strip_prefix(GRANT) {
        Some(id) => state
            .grants
            .lock()
            .map_err(|e| datanuki_core::err!(Task).detail(e))?
            .get(id)
            .cloned()
            .ok_or_else(|| datanuki_core::err!(AuthFailed).detail("grant")),
        None => Ok(secret),
    }
}

/// Erreurs structurées `{ code, subject?, detail? }`, traduites par l'interface.
type CmdResult<T> = Result<T, Error>;

/// Mot de passe saisi, sinon celui du trousseau.
fn password_for(state: &AppState, id: &str, typed: Option<String>) -> CmdResult<Option<String>> {
    match typed {
        Some(password) => resolve_secret(state, password).map(Some),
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

/// `tnsnames.ora` du poste (dossier des réglages, `TNS_ADMIN`, `ORACLE_HOME`, Instant Client)
/// et ses alias ; `None` s'il n'y en a pas.
#[tauri::command]
pub async fn tns_file() -> Option<datanuki_core::tns::TnsFile> {
    tauri::async_runtime::spawn_blocking(datanuki_core::tns::find)
        .await
        .ok()
        .flatten()
}

/// Dossier du `tnsnames.ora` choisi dans les réglages (vide : emplacements habituels).
#[tauri::command]
pub fn set_tns_directory(dir: Option<String>) {
    datanuki_core::tns::set_directory(dir.map(std::path::PathBuf::from));
}

/// Dossier d'Oracle Instant Client choisi dans les réglages (vide : emplacements du système).
#[tauri::command]
pub fn set_oracle_client_directory(app: tauri::AppHandle, dir: Option<String>) {
    // Retenu pour le prochain lancement (Linux : LD_LIBRARY_PATH, `oracle_env`).
    if let Ok(config) = tauri::Manager::path(&app).app_config_dir() {
        if let Err(e) = crate::oracle_env::remember(&config, dir.as_deref()) {
            log::warn!("dossier d'Instant Client non retenu : {e}");
        }
    }
    datanuki_core::oracle_client::set_directory(dir.map(std::path::PathBuf::from));
}

/// Prérequis du poste : système, client Oracle chargé, libaio, trousseau, Azure CLI.
#[tauri::command]
pub async fn prerequisites() -> CmdResult<crate::prerequisites::Prerequisites> {
    tauri::async_runtime::spawn_blocking(crate::prerequisites::check)
        .await
        .map_err(|e| Error::new(datanuki_core::ErrorCode::Task).detail(e))
}

/// utPLSQL à installer : dernière version téléchargée depuis GitHub, recopiée dans le cache.
#[tauri::command]
pub async fn utplsql_download(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> CmdResult<crate::utplsql_kit::UtplsqlSource> {
    let cache = app
        .path()
        .app_cache_dir()
        .map_err(|e| Error::new(datanuki_core::ErrorCode::Io).detail(e))?;
    let source = crate::utplsql_kit::download(&cache).await?;
    grant_kit(&state, &source);
    Ok(source)
}

/// Masquage des données imposé sur ce poste (`DATANUKI_MASK=force`) : l'interface ne permet
/// plus de le désactiver.
#[tauri::command]
pub fn masking_forced() -> bool {
    datanuki_core::masking::forced()
}

/// Entrées de la Jump List (Windows) et du menu du Dock (macOS), déjà traduites ; sans effet
/// ailleurs. Écrites hors du fil principal (COM sous Windows).
#[tauri::command]
pub async fn set_launcher(launcher: crate::launcher::Launcher) {
    let launcher = launcher.cleaned();
    let _ = tauri::async_runtime::spawn_blocking(move || crate::launcher::apply(&launcher)).await;
}

/// Action demandée au lancement de l'application (entrée de la Jump List), rendue une fois.
#[tauri::command]
pub fn take_launch(
    pending: State<'_, crate::launcher::PendingLaunch>,
) -> Option<crate::launcher::LaunchAction> {
    pending.take()
}

/// Instant Client téléchargeable pour ce poste (taille, version), `None` : installation
/// manuelle (macOS, processeur sans archive).
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OracleClientPackage {
    size: u64,
    version: String,
}

#[tauri::command]
pub fn oracle_client_package() -> Option<OracleClientPackage> {
    crate::oracle_client_kit::current_package().map(|p| OracleClientPackage {
        size: p.size,
        version: "23.26".into(),
    })
}

/// Installe Oracle Instant Client : téléchargé depuis le site d'Oracle (`path` absent), ou
/// depuis une archive .zip choisie ; décompressé dans le dossier des données de Datanuki.
#[tauri::command]
pub async fn oracle_client_install(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    path: Option<String>,
    on_progress: Channel<crate::oracle_client_kit::Progress>,
) -> CmdResult<crate::oracle_client_kit::ClientInstall> {
    let root = app
        .path()
        .app_data_dir()
        .map_err(|e| Error::new(datanuki_core::ErrorCode::Io).detail(e))?
        .join("oracle-client");
    match path {
        Some(path) => {
            // Archive choisie par l'utilisateur seulement.
            state.file_access.check(Path::new(&path))?;
            let archive = PathBuf::from(path);
            tauri::async_runtime::spawn_blocking(move || {
                crate::oracle_client_kit::install_zip(&root, &archive)
            })
            .await
            .map_err(|e| Error::new(datanuki_core::ErrorCode::Task).detail(e))?
        }
        None => {
            crate::oracle_client_kit::download(&root, move |p| {
                let _ = on_progress.send(p);
            })
            .await
        }
    }
}

/// Sources d'utPLSQL recopiées dans le cache : lisibles par les scripts d'installation
/// (`@@` de fichiers de toutes extensions, fichiers écrits par `spool`).
fn grant_kit(state: &AppState, source: &crate::utplsql_kit::UtplsqlSource) {
    state
        .file_access
        .grant_for_session(Path::new(&source.dir), crate::file_access::Kind::Dir);
}

/// utPLSQL à installer : archive `utPLSQL.zip` ou dossier choisis sur le poste, recopiés dans
/// le cache (les scripts d'installation y écrivent leurs fichiers).
#[tauri::command]
pub async fn utplsql_open(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> CmdResult<crate::utplsql_kit::UtplsqlSource> {
    // Archive ou dossier choisis par l'utilisateur seulement.
    state.file_access.check(Path::new(&path))?;
    let cache = app
        .path()
        .app_cache_dir()
        .map_err(|e| Error::new(datanuki_core::ErrorCode::Io).detail(e))?;
    let source = tauri::async_runtime::spawn_blocking(move || {
        crate::utplsql_kit::open(&cache, std::path::Path::new(&path))
    })
    .await
    .map_err(|e| Error::new(datanuki_core::ErrorCode::Task).detail(e))??;
    grant_kit(&state, &source);
    Ok(source)
}

/// Environnement d'affichage (session Bureau à distance…), pour l'affichage allégé.
#[tauri::command]
pub fn display_info() -> crate::display::DisplayInfo {
    crate::display::display_info()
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

/// Ouvre une page web (http ou https seulement) dans le navigateur par défaut.
#[tauri::command]
pub fn open_url(app: tauri::AppHandle, url: String) -> CmdResult<()> {
    use tauri_plugin_opener::OpenerExt;
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err(Error::new(datanuki_core::ErrorCode::Unsupported).subject(url));
    }
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| Error::new(datanuki_core::ErrorCode::Io).detail(e))
}

/// Geste retour d'Android sans rien à fermer : l'application passe à l'arrière-plan, ses sessions
/// restent ouvertes. Sans effet ailleurs.
#[tauri::command]
pub fn leave_app() {
    #[cfg(target_os = "android")]
    if let Err(e) = crate::android::call("leave", "", "") {
        log::warn!("arrière-plan refusé : {e}");
    }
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
    ssh_secret: Option<String>,
) -> CmdResult<SavedConnection> {
    let password = match password {
        // Mot de passe trouvé par l'import, oublié entre-temps (fenêtre restée ouverte plus
        // que `TTL`) : connexion enregistrée sans lui, il sera demandé à la connexion.
        Some(token)
            if token.starts_with(crate::import_vault::PREFIX)
                && state.import_vault.resolve(&token).is_none() =>
        {
            log::warn!("import: password token expired, connection saved without it");
            None
        }
        other => other.map(|p| resolve_secret(&state, p)).transpose()?,
    };
    let saved = state.connections.save(config, password)?;
    state
        .connections
        .set_ssh_secret(&saved.config.id, ssh_secret)
}

/// Crée une base vide dans un fichier (SQLite, chiffrée si un mot de passe est donné, ou DuckDB)
/// et rend son chemin : celui choisi par `pick_save_path`, sinon (tablette) un fichier au nom de
/// la base dans le dossier de Datanuki. Un fichier déjà rempli n'est jamais remplacé.
#[tauri::command]
pub async fn create_database_file(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    provider: Provider,
    path: Option<String>,
    name: String,
    password: Option<String>,
) -> CmdResult<String> {
    let path = match path {
        Some(path) => {
            let path = std::path::PathBuf::from(path);
            state.file_access.check_write_chosen(&path)?;
            path
        }
        None => {
            use tauri::Manager;
            let folder = app
                .path()
                .app_data_dir()
                .map_err(|e| datanuki_core::err!(Io).detail(e))?
                .join("databases");
            folder.join(datanuki_core::newdb::file_name(provider, &name))
        }
    };
    datanuki_core::newdb::create_file(provider, &path, password.as_deref()).await?;
    Ok(path.to_string_lossy().into_owned())
}

/// Connexion à une base créée sur le serveur d'une connexion enregistrée, avec le même compte.
#[tauri::command]
pub fn derive_connection(
    state: State<'_, AppState>,
    source_id: String,
    database: String,
    name: String,
    folder: Option<String>,
) -> CmdResult<SavedConnection> {
    state
        .connections
        .derive(&source_id, &database, &name, folder)
}

/// Secret du tunnel SSH d'une connexion en cours de saisie : celui saisi, sinon celui du
/// trousseau (connexion déjà enregistrée).
fn with_ssh_secret(
    state: &AppState,
    mut config: ConnectionConfig,
    typed: Option<String>,
) -> CmdResult<ConnectionConfig> {
    let id = config.id.clone();
    if let Some(ssh) = config.ssh.as_mut() {
        ssh.secret = match typed {
            Some(secret) => Some(secret),
            None if id.is_empty() => None,
            None => state.connections.ssh_secret(&id)?,
        };
    }
    Ok(config)
}

/// Clé du serveur SSH approuvée par l'utilisateur (empreinte montrée après le refus
/// `sshUnknownHost`), écrite dans le `known_hosts` de Datanuki.
#[tauri::command]
pub fn ssh_trust_host(host: String, fingerprint: String) -> CmdResult<()> {
    datanuki_core::ssh::trust_host(&host, &fingerprint)
}

/* ── Salesforce : autorisation OAuth (flux « device ») ───────────────────── */

/// Commence l'autorisation : code à saisir sur la page de Salesforce.
#[tauri::command]
pub async fn salesforce_device_start(
    host: String,
    client_id: String,
) -> CmdResult<salesforce::DeviceCode> {
    salesforce::device_start(&host, &client_id).await
}

/// État d'une autorisation Salesforce : en attente, ou donnée (identifiant à passer comme mot
/// de passe, compte autorisé). Le jeton d'actualisation reste dans le moteur.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SalesforcePoll {
    pub status: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub grant: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub username: Option<String>,
}

#[tauri::command]
pub async fn salesforce_device_poll(
    state: State<'_, AppState>,
    host: String,
    client_id: String,
    device_code: String,
) -> CmdResult<SalesforcePoll> {
    Ok(
        match salesforce::device_poll(&host, &client_id, &device_code).await? {
            salesforce::DevicePoll::Pending => SalesforcePoll {
                status: "pending",
                grant: None,
                username: None,
            },
            salesforce::DevicePoll::SlowDown => SalesforcePoll {
                status: "slow-down",
                grant: None,
                username: None,
            },
            salesforce::DevicePoll::Done {
                refresh_token,
                username,
                ..
            } => {
                let id = uuid::Uuid::new_v4().to_string();
                state
                    .grants
                    .lock()
                    .map_err(|e| datanuki_core::err!(Task).detail(e))?
                    .insert(id.clone(), refresh_token);
                SalesforcePoll {
                    status: "done",
                    grant: Some(format!("{GRANT}{id}")),
                    username: Some(username),
                }
            }
        },
    )
}

#[tauri::command]
pub fn delete_connection(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    state.connections.delete(&id)?;
    // Les feuilles et diagrammes de la connexion disparaissent avec elle.
    state.worksheets.delete_for_connection(&id)?;
    state.answers.delete_for_connection(&id)?;
    state.checkups.delete_for_connection(&id)?;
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

/* ── Snippets ─────────────────────────────────────────────────────────────── */

#[tauri::command]
pub fn list_snippets(state: State<'_, AppState>) -> Vec<Snippet> {
    state.snippets.list(None)
}

#[tauri::command]
pub fn save_snippet(state: State<'_, AppState>, snippet: Snippet) -> CmdResult<Snippet> {
    state.snippets.save(snippet)
}

/// Snippets de la bibliothèque d'équipe (dossier choisi dans les réglages).
#[tauri::command]
pub async fn library_snippets(dir: String) -> CmdResult<Vec<Snippet>> {
    tauri::async_runtime::spawn_blocking(move || crate::library::list(Path::new(&dir)))
        .await
        .map_err(|e| Error::new(datanuki_core::ErrorCode::Io).detail(e))?
}

/// Écrit un snippet de la bibliothèque d'équipe (créé, modifié ou renommé).
#[tauri::command]
pub fn save_library_snippet(dir: String, snippet: Snippet) -> CmdResult<Snippet> {
    crate::library::save(Path::new(&dir), snippet)
}

/// Supprime le fichier d'un snippet de la bibliothèque d'équipe.
#[tauri::command]
pub fn delete_library_snippet(dir: String, id: String) -> CmdResult<()> {
    crate::library::delete(Path::new(&dir), &id)
}

/* ── Bibliothèque d'équipe dans une base commune (`library_db.rs`) ─────────────── */

/// Snippets d'équipe lus dans la table d'une base ; `exists` faux : table à créer.
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DbLibrary {
    pub exists: bool,
    pub snippets: Vec<Snippet>,
}

/// Connexion enregistrée ouverte pour la bibliothèque (mot de passe du trousseau).
async fn library_driver(
    state: &AppState,
    connection_id: &str,
) -> CmdResult<(Box<dyn datanuki_core::driver::Driver>, Provider)> {
    let connection = state.connections.get(connection_id)?;
    let password = state.connections.password(connection_id)?;
    let driver = datanuki_core::driver::connect(&connection.config, password.as_deref()).await?;
    Ok((driver, connection.config.provider))
}

/// Compte du poste, gardé avec chaque modification (`updated_by`).
fn library_user() -> String {
    std::env::var("USERNAME")
        .or_else(|_| std::env::var("USER"))
        .unwrap_or_default()
}

#[tauri::command]
pub async fn db_library_snippets(
    state: State<'_, AppState>,
    connection_id: String,
    table: String,
) -> CmdResult<DbLibrary> {
    let table = crate::library_db::table_name(&table)?;
    let (mut driver, _) = library_driver(&state, &connection_id).await?;
    let read = driver
        .execute(
            &crate::library_db::select_statement(&table),
            crate::library_db::MAX_ROWS,
        )
        .await;
    match read {
        Ok(result) => Ok(DbLibrary {
            exists: true,
            snippets: crate::library_db::snippets_of(&result),
        }),
        Err(e) if crate::library_db::missing_table(&e) => Ok(DbLibrary {
            exists: false,
            snippets: Vec::new(),
        }),
        Err(e) => Err(e),
    }
}

/// Crée la table de la bibliothèque (demandé explicitement : elle modifie une base partagée).
#[tauri::command]
pub async fn create_db_library(
    state: State<'_, AppState>,
    connection_id: String,
    table: String,
) -> CmdResult<()> {
    let table = crate::library_db::table_name(&table)?;
    let (mut driver, provider) = library_driver(&state, &connection_id).await?;
    let sql = crate::library_db::create_statement(provider, &table)?;
    driver.execute(&sql, 1).await.map(drop)
}

/// Ajoute ou modifie un snippet d'équipe ; modifié entre-temps par un autre : `Conflict`.
#[tauri::command]
pub async fn save_db_library_snippet(
    state: State<'_, AppState>,
    connection_id: String,
    table: String,
    snippet: Snippet,
) -> CmdResult<Snippet> {
    use crate::library_db::{check_affected, insert_statement, row_id, update_statement};
    let table = crate::library_db::table_name(&table)?;
    if snippet.name.trim().is_empty() {
        return Err(Error::new(datanuki_core::ErrorCode::MissingParameter).subject("name"));
    }
    let (mut driver, provider) = library_driver(&state, &connection_id).await?;
    let now = crate::library_db::now_ms();
    let user = library_user();
    let (id, created_at) = match row_id(&snippet.id) {
        Some(id) => {
            let sql = update_statement(provider, &table, id, &snippet, now, &user);
            check_affected(&driver.execute(&sql, 1).await?)?;
            (id.to_string(), snippet.created_at)
        }
        None => {
            let id = uuid::Uuid::new_v4().simple().to_string();
            let sql = insert_statement(provider, &table, &id, &snippet, now, &user);
            driver.execute(&sql, 1).await?;
            (id, now)
        }
    };
    Ok(Snippet {
        id: format!("{}{id}", crate::library::ID_PREFIX),
        name: snippet.name.trim().to_string(),
        connection_id: String::new(),
        created_at,
        updated_at: now,
        ..snippet
    })
}

#[tauri::command]
pub async fn delete_db_library_snippet(
    state: State<'_, AppState>,
    connection_id: String,
    table: String,
    id: String,
) -> CmdResult<()> {
    let table = crate::library_db::table_name(&table)?;
    let row = crate::library_db::row_id(&id)
        .ok_or_else(|| Error::new(datanuki_core::ErrorCode::MissingParameter).subject("id"))?;
    let (mut driver, provider) = library_driver(&state, &connection_id).await?;
    let sql = crate::library_db::delete_statement(provider, &table, row);
    crate::library_db::check_affected(&driver.execute(&sql, 1).await?)
}

#[tauri::command]
pub fn delete_snippet(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    state.snippets.delete(&id)
}

/* ── Historique de l'assistant IA ─────────────────────────────────────────── */

#[tauri::command]
pub fn list_ai_answers(state: State<'_, AppState>, connection_id: String) -> Vec<AiAnswer> {
    state.answers.list(&connection_id)
}

#[tauri::command]
pub fn save_ai_answer(state: State<'_, AppState>, answer: AiAnswer) -> CmdResult<AiAnswer> {
    state.answers.save(answer)
}

#[tauri::command]
pub fn delete_ai_answer(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    state.answers.delete(&id)
}

#[tauri::command]
pub fn clear_ai_answers(state: State<'_, AppState>, connection_id: String) -> CmdResult<()> {
    state.answers.delete_for_connection(&connection_id)
}

/* ── Instantanés du bilan de santé ────────────────────────────────────────── */

#[tauri::command]
pub fn list_checkup_snapshots(
    state: State<'_, AppState>,
    connection_id: String,
) -> Vec<CheckupSnapshot> {
    state.checkups.list(&connection_id)
}

#[tauri::command]
pub fn save_checkup_snapshot(
    state: State<'_, AppState>,
    snapshot: CheckupSnapshot,
) -> CmdResult<CheckupSnapshot> {
    state.checkups.save(snapshot)
}

#[tauri::command]
pub fn delete_checkup_snapshot(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    state.checkups.delete(&id)
}

/* ── Environnement (export et import chiffrés) ───────────────────────────── */

/// Clés des services IA au trousseau.
fn ai_key_names() -> Vec<&'static str> {
    use crate::ai::Provider;
    [
        Provider::Anthropic,
        Provider::Openai,
        Provider::Gemini,
        Provider::Compatible,
    ]
    .into_iter()
    .filter_map(Provider::key_name)
    .collect()
}

/// Écrit l'environnement (connexions, feuilles, snippets, diagrammes, historique IA, réglages
/// `ui` de l'interface) dans `path`, chiffré par `password` ; mots de passe des connexions et
/// clés IA seulement si demandés.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn export_environment(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    ai: State<'_, crate::assist::AiState>,
    path: String,
    password: String,
    passwords: bool,
    ai_keys: bool,
    ui: BTreeMap<String, String>,
) -> CmdResult<EnvironmentSummary> {
    // Fichier choisi dans « Enregistrer sous » seulement : il porte les mots de passe.
    state.file_access.check_write_chosen(Path::new(&path))?;
    let connections = state.connections.list();
    let mut env = Environment {
        app_version: app.package_info().version.to_string(),
        exported_at: chrono::Utc::now().timestamp_millis(),
        worksheets: state.worksheets.list(None),
        snippets: state.snippets.list(None),
        diagrams: state.diagrams.list(None),
        answers: state.answers.all(),
        checkups: state.checkups.all(),
        ui,
        ..Default::default()
    };
    if passwords {
        for c in connections.iter().filter(|c| c.has_password) {
            if let Some(pw) = state.connections.password(&c.config.id)? {
                env.passwords.insert(c.config.id.clone(), pw);
            }
        }
        for c in connections.iter().filter(|c| c.has_ssh_secret) {
            if let Some(secret) = state.connections.ssh_secret(&c.config.id)? {
                env.ssh_secrets.insert(c.config.id.clone(), secret);
            }
        }
    }
    if ai_keys {
        let keys = ai.keys();
        for name in ai_key_names() {
            if let Some(key) = keys.get(name)? {
                env.ai_keys.insert(name.to_string(), key);
            }
        }
    }
    env.connections = connections;
    let summary = env.summary();
    // PBKDF2 (600 000 itérations) : hors du fil des commandes.
    tauri::async_runtime::spawn_blocking(move || {
        let text = environment::seal(&env, &password, environment::ITERATIONS)?;
        std::fs::write(&path, text)?;
        crate::documents::deliver(Path::new(&path))?;
        Ok::<_, Error>(())
    })
    .await
    .map_err(|e| datanuki_core::err!(Task).detail(e))??;
    Ok(summary)
}

/// Partage de connexions : texte chiffré par `passphrase` (mots de passe du trousseau inclus
/// si demandés, jamais renvoyés en clair), valable `expires_in_hours` heures (sans limite :
/// `None`).
#[tauri::command]
pub async fn share_connections(
    state: State<'_, AppState>,
    ids: Vec<String>,
    passphrase: String,
    include_passwords: bool,
    expires_in_hours: Option<u32>,
) -> CmdResult<String> {
    let mut connections = Vec::with_capacity(ids.len());
    for id in &ids {
        let saved = state.connections.get(id)?;
        let password = if include_passwords && saved.has_password {
            state.connections.password(id)?
        } else {
            None
        };
        let origin = Some(saved.shared_id().to_string());
        let mut config = saved.config;
        config.id = String::new();
        connections.push(SharedConnection {
            config,
            password,
            origin,
        });
    }
    let now = chrono::Utc::now().timestamp_millis();
    let shared = Shared {
        connections,
        shared_at: now,
        expires_at: expires_in_hours.map(|h| now + i64::from(h) * 3_600_000),
    };
    // PBKDF2 (600 000 itérations) : hors du fil des commandes.
    tauri::async_runtime::spawn_blocking(move || {
        share::seal(&shared, &passphrase, environment::ITERATIONS)
    })
    .await
    .map_err(|e| datanuki_core::err!(Task).detail(e))?
}

async fn open_share(text: String, passphrase: String) -> CmdResult<Shared> {
    tauri::async_runtime::spawn_blocking(move || {
        share::open(&text, &passphrase, chrono::Utc::now().timestamp_millis())
    })
    .await
    .map_err(|e| datanuki_core::err!(Task).detail(e))?
}

/// Contenu d'un partage (phrase de passe vérifiée), avant de l'importer : jamais les
/// mots de passe eux-mêmes.
#[tauri::command]
pub async fn inspect_share(text: String, passphrase: String) -> CmdResult<SharePreview> {
    Ok(open_share(text, passphrase).await?.preview())
}

/// Partage importé : connexions ajoutées, et celles qui n'ont pas pu l'être.
#[derive(serde::Serialize)]
pub struct ImportedShare {
    pub saved: Vec<SavedConnection>,
    pub failed: Vec<FailedImport>,
}

#[derive(serde::Serialize)]
pub struct FailedImport {
    pub name: String,
    pub error: Error,
}

/// Importe les connexions choisies d'un partage, leurs mots de passe au trousseau : nouvelles, ou
/// mises à jour de connexions du poste (`SharePick::replace`). Une connexion refusée (trousseau verrouillé…) n'empêche pas les autres.
#[tauri::command]
pub async fn import_share(
    state: State<'_, AppState>,
    text: String,
    passphrase: String,
    picks: Vec<SharePick>,
) -> CmdResult<ImportedShare> {
    let chosen = open_share(text, passphrase).await?.pick(&picks)?;
    let mut imported = ImportedShare {
        saved: Vec::new(),
        failed: Vec::new(),
    };
    for (connection, pick) in chosen.into_iter().zip(&picks) {
        let name = connection.config.name.clone();
        let origin = connection.origin.map(|id| Origin { id, at: None });
        match state.connections.receive(
            connection.config,
            connection.password,
            origin,
            pick.replace.as_deref(),
        ) {
            Ok(saved) => imported.saved.push(saved),
            Err(error) => imported.failed.push(FailedImport { name, error }),
        }
    }
    Ok(imported)
}

/* ── Collection d'équipe (`collection.rs`) ─────────────────────────────────────── */

/// Connexion de la collection, sans son mot de passe.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CollectionEntry {
    pub id: String,
    pub config: datanuki_core::types::ConnectionConfig,
    pub has_password: bool,
    pub updated_at: i64,
}

/// État du dossier : pas de collection (`exists` faux), phrase de passe à donner (`locked`), ou
/// son contenu.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CollectionView {
    pub exists: bool,
    pub locked: bool,
    pub entries: Vec<CollectionEntry>,
    pub unreadable: usize,
}

/// Lecture et déchiffrement hors du fil des commandes (PBKDF2, dossier réseau).
async fn in_collection<T: Send + 'static>(
    state: &AppState,
    work: impl FnOnce(crate::collection::CollectionState) -> CmdResult<T> + Send + 'static,
) -> CmdResult<T> {
    let collection = state.collection.clone();
    tauri::async_runtime::spawn_blocking(move || work(collection))
        .await
        .map_err(|e| datanuki_core::err!(Task).detail(e))?
}

#[tauri::command]
pub async fn read_collection(state: State<'_, AppState>, dir: String) -> CmdResult<CollectionView> {
    in_collection(&state, move |collection| {
        let dir = Path::new(&dir);
        let mut view = CollectionView {
            exists: crate::collection::id_of(dir)?.is_some(),
            locked: false,
            entries: Vec::new(),
            unreadable: 0,
        };
        if !view.exists {
            return Ok(view);
        }
        match collection.with(dir, |c| c.read()) {
            Ok(contents) => {
                view.unreadable = contents.unreadable;
                view.entries = contents
                    .entries
                    .into_iter()
                    .map(|(id, entry)| CollectionEntry {
                        id,
                        config: entry.config,
                        has_password: entry.password.is_some_and(|p| !p.is_empty()),
                        updated_at: entry.updated_at,
                    })
                    .collect();
            }
            Err(e) if e.code == datanuki_core::ErrorCode::WrongPassword => view.locked = true,
            Err(e) => return Err(e),
        }
        Ok(view)
    })
    .await
}

/// Crée la collection du dossier, ou ouvre celle qui s'y trouve ; la phrase de passe est
/// retenue dans le trousseau du système.
#[tauri::command]
pub async fn open_collection(
    state: State<'_, AppState>,
    dir: String,
    passphrase: String,
    create: bool,
) -> CmdResult<()> {
    in_collection(&state, move |collection| {
        let dir = Path::new(&dir);
        let opened = if create {
            crate::collection::create(dir, &passphrase, environment::ITERATIONS)?
        } else {
            crate::collection::open(dir, &passphrase)?
        };
        collection.remember(opened, &passphrase)
    })
    .await
}

#[tauri::command]
pub async fn change_collection_passphrase(
    state: State<'_, AppState>,
    dir: String,
    passphrase: String,
) -> CmdResult<()> {
    in_collection(&state, move |collection| {
        collection.change_passphrase(Path::new(&dir), &passphrase)
    })
    .await
}

/// Oublie la collection sur ce poste (phrase de passe retirée du trousseau).
#[tauri::command]
pub async fn forget_collection(state: State<'_, AppState>, dir: String) -> CmdResult<()> {
    in_collection(&state, move |collection| collection.forget(Path::new(&dir))).await
}

/// Connexion à publier : `expected`, version que l'interface a montrée (absente : nouvelle).
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Publication {
    pub connection_id: String,
    #[serde(default)]
    pub expected: Option<i64>,
}

/// Publie des connexions du poste dans la collection. Mots de passe seulement à la demande ;
/// jamais le secret du tunnel SSH, ni le jeton Salesforce, propre à chacun.
#[tauri::command]
pub async fn publish_connections(
    state: State<'_, AppState>,
    dir: String,
    items: Vec<Publication>,
    include_passwords: bool,
) -> CmdResult<ImportedShare> {
    let mut done = ImportedShare {
        saved: Vec::new(),
        failed: Vec::new(),
    };
    for item in items {
        let saved = state.connections.get(&item.connection_id)?;
        let personal = saved.config.provider == Provider::Salesforce;
        let password = if include_passwords && saved.has_password && !personal {
            state.connections.password(&item.connection_id)?
        } else {
            None
        };
        let id = match saved.shared_id() {
            id if crate::collection::valid_id(id) => id.to_string(),
            _ => uuid::Uuid::new_v4().to_string(),
        };
        let name = saved.config.name.clone();
        let mut config = saved.config;
        config.id = String::new();
        if let Some(ssh) = config.ssh.as_mut() {
            ssh.secret = None;
        }
        let entry = crate::collection::Entry {
            config,
            password,
            updated_at: chrono::Utc::now().timestamp_millis(),
        };
        let (path, entry_id) = (dir.clone(), id.clone());
        let published = in_collection(&state, move |collection| {
            collection.with(Path::new(&path), |c| {
                c.publish(&entry_id, entry, item.expected, |a, b| {
                    crate::connections::same_server(a, b)
                })
            })
        })
        .await;
        let kept = published.and_then(|entry| {
            let origin = Origin {
                id,
                at: Some(entry.updated_at),
            };
            state
                .connections
                .set_origin(&item.connection_id, Some(origin))
        });
        match kept {
            Ok(saved) => done.saved.push(saved),
            Err(error) => done.failed.push(FailedImport { name, error }),
        }
    }
    Ok(done)
}

/// Connexion prise dans la collection : nouvelle, ou mise à jour de `replace`.
#[derive(serde::Deserialize)]
pub struct CollectionPick {
    pub id: String,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub replace: Option<String>,
}

/// Ajoute au poste, ou met à jour, des connexions de la collection ; leurs mots de passe vont au
/// trousseau.
#[tauri::command]
pub async fn take_connections(
    state: State<'_, AppState>,
    dir: String,
    picks: Vec<CollectionPick>,
) -> CmdResult<ImportedShare> {
    let ids: Vec<String> = picks.iter().map(|p| p.id.clone()).collect();
    let entries = in_collection(&state, move |collection| {
        collection.with(Path::new(&dir), |c| {
            Ok(ids.iter().map(|id| c.get(id)).collect::<Vec<_>>())
        })
    })
    .await?;
    let mut done = ImportedShare {
        saved: Vec::new(),
        failed: Vec::new(),
    };
    for (entry, pick) in entries.into_iter().zip(picks) {
        let mut name = pick.name.clone().unwrap_or_else(|| pick.id.clone());
        let received = entry.and_then(|mut entry| {
            match &pick.name {
                Some(chosen) => entry.config.name.clone_from(chosen),
                None => name.clone_from(&entry.config.name),
            }
            let origin = Origin {
                id: pick.id,
                at: Some(entry.updated_at),
            };
            state.connections.receive(
                entry.config,
                entry.password,
                Some(origin),
                pick.replace.as_deref(),
            )
        });
        match received {
            Ok(saved) => done.saved.push(saved),
            Err(error) => done.failed.push(FailedImport { name, error }),
        }
    }
    Ok(done)
}

/// Retire des connexions de la collection ; celles des postes restent.
#[tauri::command]
pub async fn remove_from_collection(
    state: State<'_, AppState>,
    dir: String,
    ids: Vec<String>,
) -> CmdResult<()> {
    in_collection(&state, move |collection| {
        collection.with(Path::new(&dir), |c| {
            ids.iter().try_for_each(|id| c.remove(id))
        })
    })
    .await
}

async fn read_environment(
    state: &AppState,
    path: String,
    password: String,
) -> CmdResult<Environment> {
    state.file_access.check(Path::new(&path))?;
    tauri::async_runtime::spawn_blocking(move || {
        let text = std::fs::read_to_string(&path)
            .map_err(|_| datanuki_core::err!(FileNotFound).subject(&path))?;
        environment::open(&text, &password)
    })
    .await
    .map_err(|e| datanuki_core::err!(Task).detail(e))?
}

/// Contenu d'un environnement exporté (mot de passe vérifié), avant de l'importer.
#[tauri::command]
pub async fn inspect_environment(
    state: State<'_, AppState>,
    path: String,
    password: String,
) -> CmdResult<EnvironmentSummary> {
    Ok(read_environment(&state, path, password).await?.summary())
}

/// Environnement importé : bilan, et réglages de l'interface à reprendre.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedEnvironment {
    pub summary: EnvironmentSummary,
    pub ui: BTreeMap<String, String>,
}

/// Importe un environnement : connexions et enregistrements ajoutés, ou remplaçant ceux de
/// même identifiant ; mots de passe et clés IA remis au trousseau si demandés.
#[tauri::command]
pub async fn import_environment(
    state: State<'_, AppState>,
    ai: State<'_, crate::assist::AiState>,
    path: String,
    password: String,
    passwords: bool,
    ai_keys: bool,
) -> CmdResult<ImportedEnvironment> {
    let env = read_environment(&state, path, password).await?;
    let summary = env.summary();
    for connection in env.connections {
        let id = connection.config.id.clone();
        let pw = passwords.then(|| env.passwords.get(&id).cloned()).flatten();
        let (id, origin) = (connection.config.id.clone(), connection.origin);
        state.connections.save(connection.config, pw)?;
        if origin.is_some() {
            state.connections.set_origin(&id, origin)?;
        }
        let ssh = passwords
            .then(|| env.ssh_secrets.get(&id).cloned())
            .flatten();
        state.connections.set_ssh_secret(&id, ssh)?;
    }
    state.worksheets.import(env.worksheets)?;
    state.snippets.import(env.snippets)?;
    state.diagrams.import(env.diagrams)?;
    state.answers.import(env.answers)?;
    state.checkups.import(env.checkups)?;
    if ai_keys {
        let keys = ai.keys();
        for (name, key) in &env.ai_keys {
            if ai_key_names().contains(&name.as_str()) {
                keys.set(name, key)?;
            }
        }
    }
    Ok(ImportedEnvironment {
        summary,
        ui: env.ui,
    })
}

/* ── Espace de travail (onglets et feuilles ouverts) ─────────────────────── */

#[tauri::command]
pub fn load_workspace(state: State<'_, AppState>) -> Option<String> {
    state.workspace.load()
}

#[tauri::command]
pub fn save_workspace(state: State<'_, AppState>, text: String) -> CmdResult<()> {
    state.workspace.save(&text)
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
    ssh_secret: Option<String>,
) -> CmdResult<ServerInfo> {
    let password = password_for(&state, &config.id, password)?;
    let config = with_ssh_secret(&state, config, ssh_secret)?;
    datanuki_core::test_connection(&config, password.as_deref()).await
}

/// Schémas d'une connexion en cours de saisie (choix du schéma courant).
#[tauri::command]
pub async fn connection_schemas(
    state: State<'_, AppState>,
    config: ConnectionConfig,
    password: Option<String>,
    ssh_secret: Option<String>,
) -> CmdResult<Vec<SchemaInfo>> {
    let password = password_for(&state, &config.id, password)?;
    let config = with_ssh_secret(&state, config, ssh_secret)?;
    datanuki_core::connection_schemas(&config, password.as_deref()).await
}

/// Vérifie des connexions enregistrées (accueil) : chaque résultat arrive par `on_result`
/// dès qu'il est connu ; une connexion sans mot de passe enregistré n'est pas essayée.
#[tauri::command]
pub async fn check_connections(
    state: State<'_, AppState>,
    ids: Vec<String>,
    on_result: Channel<datanuki_core::check::ConnectionCheck>,
) -> CmdResult<()> {
    let items = ids
        .iter()
        .filter_map(|id| {
            let connection = state.connections.get(id).ok()?;
            Some(datanuki_core::check::CheckItem {
                config: connection.config,
                // Trousseau illisible : comme sans mot de passe (signalé, pas essayé).
                password: state.connections.password(id).ok().flatten(),
            })
        })
        .collect();
    datanuki_core::check::check_all(items, std::time::Duration::from_secs(15), move |result| {
        let _ = on_result.send(result);
    })
    .await;
    Ok(())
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

/// Asynchrone : hors du fil de l'interface (une commande synchrone s'y exécute), dans le
/// runtime où les connexions sont relâchées (`Sessions::close`).
#[tauri::command]
pub async fn close_session(state: State<'_, AppState>, session_id: String) -> CmdResult<()> {
    state.sessions.close(&session_id);
    Ok(())
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn execute(
    state: State<'_, AppState>,
    session_id: String,
    sql: String,
    max_rows: usize,
    binds: Option<Vec<BindVariable>>,
    run: Option<String>,
    paged: Option<bool>,
    documents: Option<datanuki_core::documents::DocumentQuery>,
) -> CmdResult<ExecOutcome> {
    let (run, binds) = (run.as_deref(), binds.unwrap_or_default());
    let sessions = &state.sessions;
    if paged.unwrap_or(false) {
        sessions
            .execute_paged(&session_id, run, &sql, max_rows, &binds, documents.as_ref())
            .await
    } else {
        sessions
            .execute_run(&session_id, run, &sql, max_rows, &binds)
            .await
    }
}

/// Lignes suivantes d'un résultat limité, sans relancer sa requête ; rien si son curseur n'est
/// plus ouvert.
#[tauri::command]
pub async fn fetch_more(
    state: State<'_, AppState>,
    result_id: String,
    max_rows: usize,
    run: Option<String>,
) -> CmdResult<Option<MoreRows>> {
    state
        .sessions
        .fetch_more(&result_id, run.as_deref(), max_rows)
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

/// Contenu binaire complet d'une cellule (visionneuse) : les octets bruts, sans JSON
/// (`ArrayBuffer` côté interface), lus dans le résultat gardé par le moteur, sinon dans la base.
#[tauri::command]
pub async fn cell_bytes(
    state: State<'_, AppState>,
    result_id: String,
    row: usize,
    column: usize,
) -> CmdResult<tauri::ipc::Response> {
    let bytes = state.sessions.cell_bytes(&result_id, row, column).await?;
    Ok(tauri::ipc::Response::new(bytes))
}

/// Extensions qu'un contenu binaire peut prendre pour être ouvert par l'application du système :
/// des documents, images, sons et vidéos, jamais un programme ni un script (ni SVG, HTML ou XML,
/// que le navigateur ouvrirait avec leurs scripts).
pub(crate) const OPENABLE: &[&str] = &[
    "pdf", "docx", "xlsx", "pptx", "doc", "xls", "ppt", "odt", "ods", "odp", "epub", "rtf", "txt",
    "md", "eml", "msg", "json", "png", "jpg", "gif", "webp", "bmp", "mp3", "wav", "mp4", "zip",
];

/// Ouvre le contenu d'une cellule binaire avec l'application du système (lecteur PDF,
/// traitement de texte…) : écrit dans le cache de Datanuki, propre à l'utilisateur (jamais un
/// dossier partagé de `/tmp`, où un autre compte pourrait lire ou remplacer les documents).
/// Sous Windows, le fichier est marqué comme venant d'Internet : Office l'ouvre en mode
/// protégé, sans macros, comme une pièce jointe (il vient d'une base, pas de l'utilisateur).
#[tauri::command]
pub async fn open_cell_file(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    result_id: String,
    row: usize,
    column: usize,
    extension: String,
) -> CmdResult<()> {
    #[cfg(not(target_os = "android"))]
    use tauri_plugin_opener::OpenerExt;
    if !OPENABLE.contains(&extension.as_str()) {
        return Err(Error::new(datanuki_core::ErrorCode::Unsupported).subject(extension));
    }
    let bytes = state.sessions.cell_bytes(&result_id, row, column).await?;
    let io = |e: std::io::Error| Error::new(datanuki_core::ErrorCode::Io).detail(e);
    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| Error::new(datanuki_core::ErrorCode::Io).detail(e))?
        .join("cells");
    std::fs::create_dir_all(&dir).map_err(io)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o700)).map_err(io)?;
    }
    let path = dir.join(format!("{}.{extension}", uuid::Uuid::new_v4()));
    std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .and_then(|mut file| std::io::Write::write_all(&mut file, &bytes))
        .map_err(io)?;
    #[cfg(windows)]
    {
        // « Mark of the Web » (flux NTFS Zone.Identifier, zone Internet) ; sans NTFS, rien.
        let mut zone = path.as_os_str().to_owned();
        zone.push(":Zone.Identifier");
        let _ = std::fs::write(zone, "[ZoneTransfer]\r\nZoneId=3\r\n");
    }
    // Android : une autre application ne lit pas nos fichiers sans une adresse partagée.
    #[cfg(target_os = "android")]
    return crate::android::call(
        "open",
        &path.to_string_lossy(),
        crate::documents::mime(&extension),
    )
    .map(drop)
    .map_err(|e| Error::new(datanuki_core::ErrorCode::Io).detail(e));
    #[cfg(not(target_os = "android"))]
    app.opener()
        .open_path(path.to_string_lossy(), None::<&str>)
        .map_err(|e| Error::new(datanuki_core::ErrorCode::Io).detail(e))
}

#[tauri::command]
pub async fn retain_result(state: State<'_, AppState>, result_id: String) -> CmdResult<String> {
    state.sessions.retain_result(&result_id).await
}

#[tauri::command]
pub async fn compare_results(
    state: State<'_, AppState>,
    result_a: String,
    result_b: String,
    key: Vec<String>,
    max_differences: usize,
) -> CmdResult<ResultDiff> {
    state
        .sessions
        .compare_results(&result_a, &result_b, key, max_differences)
        .await
}

#[tauri::command]
pub async fn release_result(state: State<'_, AppState>, result_id: String) -> CmdResult<()> {
    state.sessions.release(&result_id);
    Ok(())
}

/// État d'une exécution nommée : en attente d'une connexion, commencée ou finie.
#[tauri::command]
pub fn run_state(
    state: State<'_, AppState>,
    session_id: String,
    run: String,
) -> CmdResult<RunStatus> {
    state.sessions.run_state(&session_id, &run)
}

/// Annule l'exécution `run` (celle d'une feuille), sinon l'instruction en cours sur la
/// connexion de la feuille.
#[tauri::command]
pub async fn cancel(
    state: State<'_, AppState>,
    session_id: String,
    run: Option<String>,
) -> CmdResult<()> {
    match run {
        Some(run) => state.sessions.cancel_run(&session_id, &run).await,
        None => state.sessions.cancel(&session_id).await,
    }
}

/// Lecture seule de la connexion levée (`on`) ou rétablie pour la session de l'onglet.
#[tauri::command]
pub async fn set_session_writable(
    state: State<'_, AppState>,
    session_id: String,
    on: bool,
) -> CmdResult<()> {
    state.sessions.set_writable(&session_id, on).await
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

/// Connexion d'une session inactive vérifiée, rouverte si elle a été coupée.
#[tauri::command]
pub async fn check_session(
    state: State<'_, AppState>,
    session_id: String,
) -> CmdResult<SessionHealth> {
    state.sessions.check(&session_id).await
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
    state.file_access.check_write_chosen(&path)?;
    let rows = state.sessions.export(&result_id, &path, &options).await?;
    crate::documents::deliver(&path)?;
    Ok(rows)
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
pub async fn table_states(
    state: State<'_, AppState>,
    session_id: String,
    schema: String,
) -> CmdResult<Vec<DbObject>> {
    state.sessions.table_states(&session_id, &schema).await
}

#[tauri::command]
pub async fn completion(
    state: State<'_, AppState>,
    session_id: String,
    schema: String,
) -> CmdResult<Vec<TableColumns>> {
    // Durée et taille notées au journal : une auto-complétion vide ou lente s'explique.
    let started = std::time::Instant::now();
    let result = state.sessions.completion(&session_id, &schema).await;
    let ms = started.elapsed().as_millis();
    match &result {
        Ok(tables) => log::info!(
            "Auto-complétion {schema} : {} tables, vues et synonymes en {ms} ms",
            tables.len()
        ),
        Err(error) => log::warn!("Auto-complétion {schema} : échec après {ms} ms ({error:?})"),
    }
    result
}

#[tauri::command]
pub async fn routines(
    state: State<'_, AppState>,
    session_id: String,
    schema: String,
) -> CmdResult<Vec<RoutineName>> {
    state.sessions.routines(&session_id, &schema).await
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

/* ── Import des connexions d'autres outils ─────────────────────────────── */

/// Fichiers de connexions d'autres outils trouvés sur ce poste.
#[tauri::command]
pub async fn find_import_sources(
    state: State<'_, AppState>,
) -> CmdResult<Vec<crate::imports::ImportSource>> {
    let found = tauri::async_runtime::spawn_blocking(|| {
        crate::imports::find(&crate::imports::Places::current())
    })
    .await
    .unwrap_or_default();
    // Fichiers trouvés par le moteur : `read_import_source` peut les lire (ce lancement).
    for source in &found {
        state
            .file_access
            .grant_for_session(&source.path, crate::file_access::Kind::File);
    }
    Ok(found)
}

/// Fichier de connexions d'un autre outil, avec ses fichiers voisins utiles ; `key` : clé
/// de chiffrement d'un export de SQL Developer.
/// Les mots de passe trouvés restent dans le moteur : les voisins n'en portent que des jetons,
/// repassés à `save_connection`.
#[tauri::command]
pub async fn read_import_source(
    state: State<'_, AppState>,
    path: PathBuf,
    key: Option<String>,
) -> CmdResult<crate::imports::ImportFile> {
    // Fichier trouvé par le moteur ou choisi par l'utilisateur seulement.
    state.file_access.check(&path)?;
    let places = crate::imports::Places::current();
    crate::imports::read(&path, &places, key.as_deref(), &state.import_vault).await
}

/// Oublie les mots de passe trouvés par l'import (fenêtre d'import fermée).
#[tauri::command]
pub fn forget_import_secrets(state: State<'_, AppState>) {
    state.import_vault.clear();
}

/* ── Comparaison de schémas ───────────────────────────────────────────────── */

/// Instantané d'un schéma ; chaque étape est annoncée par `on_step`.
#[tauri::command]
pub async fn compare_snapshot(
    state: State<'_, AppState>,
    session_id: String,
    schema: String,
    options: SnapshotOptions,
    op_id: String,
    on_step: Channel<SnapshotStep>,
) -> CmdResult<SchemaSnapshot> {
    let cancel = state.compare_jobs.start(&op_id);
    let result = state
        .sessions
        .snapshot(&session_id, &schema, &options, &cancel, &mut |step| {
            let _ = on_step.send(step);
        })
        .await;
    state.compare_jobs.finish(&op_id);
    result
}

/// Lignes lues de chaque côté, envoyées pendant une comparaison de données.
#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DataProgress {
    rows_a: u64,
    rows_b: u64,
}

/// Lignes d'une table rapprochées de celles d'une autre ; la lecture avance par `on_progress`
/// (au plus une fois toutes les 100 ms).
#[tauri::command]
pub async fn compare_data(
    state: State<'_, AppState>,
    request: DataRequest,
    op_id: String,
    on_progress: Channel<DataProgress>,
) -> CmdResult<DataDiff> {
    let cancel = state.compare_jobs.start(&op_id);
    let mut last = std::time::Instant::now();
    let result = state
        .sessions
        .compare_data(&request, &cancel, &mut |rows_a, rows_b| {
            if last.elapsed() >= std::time::Duration::from_millis(100) {
                last = std::time::Instant::now();
                let _ = on_progress.send(DataProgress { rows_a, rows_b });
            }
        })
        .await;
    state.compare_jobs.finish(&op_id);
    result
}

/// Sessions du serveur (panneau « Activité »).
#[tauri::command]
pub async fn activity(state: State<'_, AppState>, session_id: String) -> CmdResult<Activity> {
    state.sessions.activity(&session_id).await
}

/// Arrête une session du serveur, ou seulement sa requête en cours.
#[tauri::command]
pub async fn end_session(
    state: State<'_, AppState>,
    session_id: String,
    kill_id: String,
    query_only: bool,
) -> CmdResult<()> {
    state
        .sessions
        .end_session(&session_id, &kill_id, query_only)
        .await
}

/// Aperçu d'un fichier à importer (CSV, classeur) : colonnes et premières lignes.
#[tauri::command]
pub async fn preview_data_file(
    state: State<'_, AppState>,
    options: datanuki_core::import::ReadOptions,
) -> CmdResult<datanuki_core::import::DataPreview> {
    state.file_access.check(Path::new(&options.path))?;
    tauri::async_runtime::spawn_blocking(move || datanuki_core::import::preview(&options))
        .await
        .map_err(|e| Error::new(datanuki_core::ErrorCode::Task).detail(e))?
}

/// Importe un fichier dans une table ; la progression (lignes insérées) arrive par
/// `on_progress`, l'annulation par `import_cancel`.
#[tauri::command]
pub async fn import_data(
    state: State<'_, AppState>,
    request: datanuki_core::import::ImportRequest,
    op_id: String,
    on_progress: Channel<usize>,
) -> CmdResult<datanuki_core::import::ImportResult> {
    state.file_access.check(Path::new(&request.read.path))?;
    let cancel = state.compare_jobs.start(&op_id);
    let result = state
        .sessions
        .import_data(&request, &cancel, &mut |rows| {
            let _ = on_progress.send(rows);
        })
        .await;
    state.compare_jobs.finish(&op_id);
    result
}

/// Copie le résultat d'une requête dans une table d'une autre session ; la progression (lignes
/// écrites) arrive par `on_progress`, `copy_cancel` l'interrompt sans rien laisser.
#[tauri::command]
pub async fn copy_table(
    state: State<'_, AppState>,
    request: datanuki_core::copy::CopyRequest,
    op_id: String,
    on_progress: Channel<usize>,
) -> CmdResult<datanuki_core::copy::CopyResult> {
    let cancel = state.compare_jobs.start(&op_id);
    let result = state
        .sessions
        .copy_table(&request, &cancel, &mut |rows| {
            let _ = on_progress.send(rows);
        })
        .await;
    state.compare_jobs.finish(&op_id);
    result
}

#[tauri::command]
pub fn copy_cancel(state: State<'_, AppState>, op_id: String) {
    state.compare_jobs.cancel(&op_id);
}

/// Cherche les lignes d'une extraction par les clés étrangères ; la progression (lignes
/// trouvées) arrive par `on_progress`, `copy_cancel` l'interrompt.
#[tauri::command]
pub async fn subset_collect(
    state: State<'_, AppState>,
    request: datanuki_core::subset::SubsetRequest,
    op_id: String,
    on_progress: Channel<usize>,
) -> CmdResult<datanuki_core::subset::SubsetFound> {
    let cancel = state.compare_jobs.start(&op_id);
    let result = state
        .sessions
        .subset_collect(&request, &cancel, &mut |rows| {
            let _ = on_progress.send(rows);
        })
        .await;
    state.compare_jobs.finish(&op_id);
    result
}

/// Écrit une extraction, anonymisée, dans un script choisi ou une autre session.
#[tauri::command]
pub async fn subset_write(
    state: State<'_, AppState>,
    request: datanuki_core::subset::WriteRequest,
    op_id: String,
    on_progress: Channel<usize>,
) -> CmdResult<datanuki_core::subset::SubsetWritten> {
    if let Some(path) = &request.path {
        state.file_access.check_write_chosen(path)?;
    }
    let cancel = state.compare_jobs.start(&op_id);
    let result = state
        .sessions
        .subset_write(&request, &cancel, &mut |rows| {
            let _ = on_progress.send(rows);
        })
        .await;
    state.compare_jobs.finish(&op_id);
    let written = result?;
    if let Some(path) = &request.path {
        crate::documents::deliver(path)?;
    }
    Ok(written)
}

#[tauri::command]
pub fn subset_forget(state: State<'_, AppState>, id: String) {
    state.sessions.subset_forget(&id);
}

/// Exporte tout le résultat d'une requête, relue en flux dans la session de l'onglet ; la
/// progression (lignes écrites) arrive par `on_progress`, `export_cancel` l'interrompt.
#[tauri::command]
pub async fn export_query(
    state: State<'_, AppState>,
    session_id: String,
    sql: String,
    path: PathBuf,
    options: ExportOptions,
    op_id: String,
    on_progress: Channel<usize>,
) -> CmdResult<datanuki_core::types::ExportSummary> {
    state.file_access.check_write_chosen(&path)?;
    let cancel = state.compare_jobs.start(&op_id);
    let result = state
        .sessions
        .export_query(&session_id, &sql, &path, &options, &cancel, &mut |rows| {
            let _ = on_progress.send(rows);
        })
        .await;
    state.compare_jobs.finish(&op_id);
    let summary = result?;
    crate::documents::deliver(&path)?;
    Ok(summary)
}

#[tauri::command]
pub fn export_cancel(state: State<'_, AppState>, op_id: String) {
    state.compare_jobs.cancel(&op_id);
}

#[tauri::command]
pub fn import_cancel(state: State<'_, AppState>, op_id: String) {
    state.compare_jobs.cancel(&op_id);
}

/// Écoute des notifications de la base (LISTEN, DBMS_ALERT, files…) jusqu'à `listen_stop` ;
/// chaque notification arrive par `on_notification`.
#[tauri::command]
pub async fn listen(
    state: State<'_, AppState>,
    request: datanuki_core::notifications::ListenRequest,
    op_id: String,
    on_notification: Channel<datanuki_core::notifications::Notification>,
) -> CmdResult<()> {
    let stop = state.compare_jobs.start(&op_id);
    let result = state
        .sessions
        .listen(&request, stop, &mut |notification| {
            let _ = on_notification.send(notification);
        })
        .await;
    state.compare_jobs.finish(&op_id);
    result
}

#[tauri::command]
pub fn listen_stop(state: State<'_, AppState>, op_id: String) {
    state.compare_jobs.cancel(&op_id);
}

/// Envoie une notification d'essai (NOTIFY, DBMS_ALERT.SIGNAL, DBMS_PIPE, file AQ).
#[tauri::command]
pub async fn notify_send(
    state: State<'_, AppState>,
    message: datanuki_core::notifications::NotifyMessage,
) -> CmdResult<()> {
    state.sessions.notify(&message).await
}

/// Arrête une comparaison en cours (la requête en cours est annulée par `cancel`).
#[tauri::command]
pub fn compare_cancel(state: State<'_, AppState>, op_id: String) {
    state.compare_jobs.cancel(&op_id);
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
pub async fn table_design_part(
    state: State<'_, AppState>,
    session_id: String,
    schema: String,
    table: String,
    part: DesignPart,
) -> CmdResult<TableDesign> {
    state
        .sessions
        .table_design_part(&session_id, &schema, &table, part)
        .await
}

/// Débogage PL/SQL lancé : son identifiant et l'état au démarrage.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DebugStarted {
    id: String,
    state: DebugState,
}

#[tauri::command]
pub async fn debug_start(
    state: State<'_, AppState>,
    request: DebugRequest,
) -> CmdResult<DebugStarted> {
    let (id, debug) = state.sessions.debug_start(&request).await?;
    Ok(DebugStarted { id, state: debug })
}

#[tauri::command]
pub async fn debug_step(
    state: State<'_, AppState>,
    id: String,
    action: DebugAction,
) -> CmdResult<DebugState> {
    state.sessions.debug_step(&id, action).await
}

#[tauri::command]
pub async fn debug_values(
    state: State<'_, AppState>,
    id: String,
    frame: u32,
    names: Vec<String>,
) -> CmdResult<Vec<DebugValue>> {
    state.sessions.debug_values(&id, frame, names).await
}

#[tauri::command]
pub async fn debug_breakpoints(
    state: State<'_, AppState>,
    id: String,
    breakpoints: Vec<DebugBreakpoint>,
) -> CmdResult<Vec<DebugBreakpoint>> {
    state.sessions.debug_breakpoints(&id, breakpoints).await
}

#[tauri::command]
pub async fn debug_stop(state: State<'_, AppState>, id: String) -> CmdResult<DebugState> {
    state.sessions.debug_stop(&id).await
}

#[tauri::command]
pub async fn unit_source(
    state: State<'_, AppState>,
    session_id: String,
    unit: DebugUnit,
) -> CmdResult<Vec<String>> {
    state.sessions.unit_source(&session_id, &unit).await
}

#[tauri::command]
pub async fn table_stats(
    state: State<'_, AppState>,
    session_id: String,
    schema: String,
    table: String,
) -> CmdResult<Option<TableStats>> {
    state
        .sessions
        .table_stats(&session_id, &schema, &table)
        .await
}

#[tauri::command]
pub async fn object_comment(
    state: State<'_, AppState>,
    session_id: String,
    object: DbObject,
) -> CmdResult<Option<String>> {
    state.sessions.comment(&session_id, &object).await
}

#[tauri::command]
pub async fn dependencies(
    state: State<'_, AppState>,
    session_id: String,
    object: DbObject,
) -> CmdResult<Dependencies> {
    state.sessions.dependencies(&session_id, &object).await
}

#[tauri::command]
pub async fn dependencies_part(
    state: State<'_, AppState>,
    session_id: String,
    object: DbObject,
    direction: DependencyDirection,
) -> CmdResult<Dependencies> {
    state
        .sessions
        .dependencies_part(&session_id, &object, direction)
        .await
}

/// Ouvre un fichier de données (CSV, JSON, Parquet, classeur) dans la base DuckDB de la
/// session : vue ou tables nommées d'après le fichier (issue #15). Fichier choisi ou déposé
/// par l'utilisateur seulement.
#[tauri::command]
pub async fn attach_data_file(
    state: State<'_, AppState>,
    session_id: String,
    path: String,
) -> CmdResult<datanuki_core::datafile::AttachedFile> {
    state.file_access.check(Path::new(&path))?;
    state.sessions.attach_data_file(&session_id, &path).await
}

/// Attache une connexion enregistrée à une session DuckDB, en lecture seule (`attach.rs`) :
/// mot de passe lu du trousseau par le moteur (jamais par l'interface), tunnel SSH au besoin.
/// Extension de la base à télécharger : `ExtensionMissing`, sauf avec `install` (accord de
/// l'utilisateur).
#[tauri::command]
pub async fn attach_connection(
    state: State<'_, AppState>,
    session_id: String,
    connection_id: String,
    install: bool,
) -> CmdResult<datanuki_core::attach::AttachedDatabase> {
    let saved = state.connections.get(&connection_id)?;
    let kind = datanuki_core::attach::check(&saved.config, datanuki_core::masking::forced())?;
    // Trousseau illisible : comme sans mot de passe (le serveur le dira).
    let password = state.connections.password(&connection_id).ok().flatten();
    let config = datanuki_core::ssh::tunneled(&saved.config)
        .await?
        .unwrap_or_else(|| saved.config.clone());
    let target = datanuki_core::attach::target(&config, password.as_deref())?;
    let alias = state
        .sessions
        .attach_database(&session_id, &saved.config.name, &target, install)
        .await?;
    Ok(datanuki_core::attach::AttachedDatabase { alias, kind })
}

/// Détache une base attachée par `attach_connection`.
#[tauri::command]
pub async fn detach_database(
    state: State<'_, AppState>,
    session_id: String,
    alias: String,
) -> CmdResult<()> {
    state.sessions.detach_database(&session_id, &alias).await
}

#[tauri::command]
pub async fn invalid_objects(
    state: State<'_, AppState>,
    session_id: String,
    schema: String,
) -> CmdResult<Vec<InvalidObject>> {
    state.sessions.invalid_objects(&session_id, &schema).await
}

#[tauri::command]
pub async fn recompile(
    state: State<'_, AppState>,
    session_id: String,
    schema: String,
    name: String,
    object_type: String,
) -> CmdResult<CompileOutcome> {
    state
        .sessions
        .recompile(&session_id, &schema, &name, &object_type)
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
    part: Option<SourcePart>,
) -> CmdResult<String> {
    state.sessions.source(&session_id, &object, part).await
}

#[tauri::command]
pub async fn compile_state(
    state: State<'_, AppState>,
    session_id: String,
    object: DbObject,
) -> CmdResult<Vec<CompiledUnit>> {
    state.sessions.compile_state(&session_id, &object).await
}

#[tauri::command]
pub fn categories(provider: Provider) -> Vec<ObjectKind> {
    provider.categories().to_vec()
}

/* ── Schéma sous forme de fichiers ───────────────────────────────────────── */

/// Écrit l'export d'un schéma dans un dossier choisi (`schema_folder.rs`).
#[tauri::command]
pub async fn write_schema_folder(
    state: State<'_, AppState>,
    folder: PathBuf,
    files: Vec<crate::schema_folder::SchemaFile>,
) -> CmdResult<crate::schema_folder::WriteSummary> {
    state.file_access.check(&folder)?;
    tauri::async_runtime::spawn_blocking(move || crate::schema_folder::write(&folder, &files))
        .await
        .map_err(|e| datanuki_core::err!(Task).detail(e))?
}

/// Relit un dossier de schéma choisi, pour une comparaison.
#[tauri::command]
pub async fn read_schema_folder(
    state: State<'_, AppState>,
    folder: PathBuf,
) -> CmdResult<crate::schema_folder::SchemaFolder> {
    state.file_access.check(&folder)?;
    tauri::async_runtime::spawn_blocking(move || crate::schema_folder::read(&folder))
        .await
        .map_err(|e| datanuki_core::err!(Task).detail(e))?
}

/* ── Fichiers .sql ───────────────────────────────────────────────────────── */

/// Script SQL, ou fichier choisi, trouvé ou écrit par le moteur (`file_access.rs`).
#[tauri::command]
pub async fn read_sql_file(state: State<'_, AppState>, path: PathBuf) -> CmdResult<SqlFile> {
    state.file_access.check_script(&path)?;
    tauri::async_runtime::spawn_blocking(move || {
        crate::documents::refresh(&path);
        let mut file = files::read(&path)?;
        file.modified = crate::documents::modified(&path).unwrap_or(file.modified);
        Ok(file)
    })
    .await
    .map_err(|e| datanuki_core::err!(Task).detail(e))?
}

/// Fichier choisi, script ou sortie de SPOOL (`FileAccess::check_write`) ; relisible
/// ensuite (son contenu vient de l'interface).
#[tauri::command]
pub async fn write_sql_file(
    state: State<'_, AppState>,
    path: PathBuf,
    text: String,
    encoding: FileEncoding,
) -> CmdResult<FileInfo> {
    state.file_access.check_write(&path)?;
    let target = path.clone();
    let info = tauri::async_runtime::spawn_blocking(move || {
        let mut info = files::write(&path, &text, encoding)?;
        crate::documents::publish(&path)?;
        info.modified = crate::documents::modified(&path).unwrap_or(info.modified);
        Ok::<_, Error>(info)
    })
    .await
    .map_err(|e| datanuki_core::err!(Task).detail(e))??;
    state
        .file_access
        .grant(&target, crate::file_access::Kind::File);
    Ok(info)
}

/// Filtre d'un sélecteur de fichiers.
#[derive(serde::Deserialize)]
pub struct FileFilter {
    /// Sans usage sur Android, dont le sélecteur n'a pas de filtre.
    #[cfg_attr(target_os = "android", allow(dead_code))]
    pub name: String,
    pub extensions: Vec<String>,
}

/// Sélecteur natif de fichiers : les fichiers choisis deviennent lisibles par l'interface
/// (`file_access.rs`). Vide si l'utilisateur annule.
#[tauri::command]
pub async fn pick_files(
    window: tauri::Window,
    state: State<'_, AppState>,
    title: String,
    filters: Vec<FileFilter>,
    multiple: bool,
) -> CmdResult<Vec<String>> {
    // Android : adresses, pas des chemins ; copies de travail (`documents.rs`). Pas de filtre : le
    // système ne connaît pas ces extensions.
    #[cfg(target_os = "android")]
    let picked = {
        let _ = (window, title);
        let extensions: Vec<String> = filters.into_iter().flat_map(|f| f.extensions).collect();
        tauri::async_runtime::spawn_blocking(move || crate::documents::pick(multiple, &extensions))
            .await
            .map_err(|e| datanuki_core::err!(Task).detail(e))??
            .into_iter()
            .map(tauri_plugin_dialog::FilePath::Path)
            .collect()
    };
    #[cfg(not(target_os = "android"))]
    let picked = {
        use tauri_plugin_dialog::DialogExt;
        let dialog = window.dialog().file().set_title(title);
        #[cfg(any(windows, target_os = "macos"))]
        let dialog = dialog.set_parent(&window);
        let dialog = filters.iter().fold(dialog, |dialog, filter| {
            let extensions: Vec<&str> = filter.extensions.iter().map(String::as_str).collect();
            dialog.add_filter(&filter.name, &extensions)
        });
        tauri::async_runtime::spawn_blocking(move || {
            if multiple {
                dialog.blocking_pick_files().unwrap_or_default()
            } else {
                dialog.blocking_pick_file().into_iter().collect()
            }
        })
        .await
        .map_err(|e| datanuki_core::err!(Task).detail(e))?
    };
    Ok(granted(&state, picked, crate::file_access::Kind::File))
}

/// Le fichier choisi est-il une base SQLite chiffrée ? (Son début n'est pas celui d'une base
/// SQLite : la fenêtre de connexion demande alors sa clé.)
#[tauri::command]
pub async fn sqlite_encrypted(state: State<'_, AppState>, path: String) -> CmdResult<bool> {
    let path = std::path::PathBuf::from(path);
    state.file_access.check(&path)?;
    Ok(datanuki_core::drivers::sqlite::looks_encrypted(&path))
}

/// Sélecteur natif de dossier : le dossier choisi et son contenu deviennent lisibles.
#[tauri::command]
pub async fn pick_folder(
    window: tauri::Window,
    state: State<'_, AppState>,
    title: String,
) -> CmdResult<Option<String>> {
    use tauri_plugin_dialog::DialogExt;
    let dialog = window.dialog().file().set_title(title);
    #[cfg(any(windows, target_os = "macos"))]
    let dialog = dialog.set_parent(&window);
    // iOS : pas de sélecteur de dossier dans le plugin, comme si l'utilisateur annulait.
    #[cfg(mobile)]
    let picked: Option<tauri_plugin_dialog::FilePath> = {
        drop(dialog);
        None
    };
    #[cfg(desktop)]
    let picked = tauri::async_runtime::spawn_blocking(move || dialog.blocking_pick_folder())
        .await
        .map_err(|e| datanuki_core::err!(Task).detail(e))?;
    Ok(granted(
        &state,
        picked.into_iter().collect(),
        crate::file_access::Kind::Dir,
    )
    .into_iter()
    .next())
}

/// « Enregistrer sous » natif : le fichier choisi (créé ou remplacé ensuite) devient
/// inscriptible et lisible. `None` si l'utilisateur annule.
#[tauri::command]
pub async fn pick_save_path(
    window: tauri::Window,
    state: State<'_, AppState>,
    title: String,
    default_name: String,
    extension: String,
) -> CmdResult<Option<String>> {
    #[cfg(target_os = "android")]
    let picked = {
        let _ = (window, title, extension);
        tauri::async_runtime::spawn_blocking(move || crate::documents::create(&default_name))
            .await
            .map_err(|e| datanuki_core::err!(Task).detail(e))??
            .map(tauri_plugin_dialog::FilePath::Path)
    };
    #[cfg(not(target_os = "android"))]
    let picked = {
        use tauri_plugin_dialog::DialogExt;
        let dialog = window
            .dialog()
            .file()
            .set_title(title)
            .set_file_name(default_name)
            .add_filter(&extension, &[extension.as_str()]);
        #[cfg(any(windows, target_os = "macos"))]
        let dialog = dialog.set_parent(&window);
        tauri::async_runtime::spawn_blocking(move || dialog.blocking_save_file())
            .await
            .map_err(|e| datanuki_core::err!(Task).detail(e))?
    };
    Ok(granted(
        &state,
        picked.into_iter().collect(),
        crate::file_access::Kind::File,
    )
    .into_iter()
    .next())
}

/// Chemins choisis, autorisés et rendus en texte.
fn granted(
    state: &AppState,
    picked: Vec<tauri_plugin_dialog::FilePath>,
    kind: crate::file_access::Kind,
) -> Vec<String> {
    picked
        .into_iter()
        .filter_map(|p| p.into_path().ok())
        .inspect(|path| state.file_access.grant(path, kind))
        .map(|path| path.display().to_string())
        .collect()
}

/// Fichier binaire : contenu brut dans le corps de l'appel, chemin dans l'en-tête `path`
/// (encodé pour un URI).
#[tauri::command]
pub async fn write_binary_file(
    state: State<'_, AppState>,
    request: tauri::ipc::Request<'_>,
) -> CmdResult<FileInfo> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err(datanuki_core::err!(Task).detail("contenu binaire attendu"));
    };
    let path = request
        .headers()
        .get("path")
        .and_then(|v| v.to_str().ok())
        .map(files::percent_decode)
        .ok_or_else(|| datanuki_core::err!(Task).detail("chemin manquant"))?;
    let target = PathBuf::from(&path);
    // Fichier choisi dans « Enregistrer sous » seulement (images, documents, rapports).
    state.file_access.check_write_chosen(&target)?;
    let bytes = bytes.clone();
    let info = tauri::async_runtime::spawn_blocking(move || {
        let info = files::write_bytes(Path::new(&path), &bytes)?;
        crate::documents::deliver(Path::new(&path))?;
        Ok::<_, Error>(info)
    })
    .await
    .map_err(|e| datanuki_core::err!(Task).detail(e))??;
    // Fichier écrit : relisible ensuite (son contenu vient de l'interface).
    state
        .file_access
        .grant(&target, crate::file_access::Kind::File);
    Ok(info)
}

#[tauri::command]
pub async fn file_modified(path: PathBuf) -> Option<i64> {
    // Hors du fil de l'interface : Android interroge l'application qui tient le document.
    tauri::async_runtime::spawn_blocking(move || crate::documents::modified(&path))
        .await
        .ok()
        .flatten()
}

/* ── Pare-feu Azure SQL (Azure CLI) ──────────────────────────────────────── */

/// Azure CLI installée, et compte connecté s'il y en a un.
#[tauri::command]
pub async fn azure_status() -> crate::azure::AzureStatus {
    tauri::async_runtime::spawn_blocking(crate::azure::status)
        .await
        .unwrap_or_default()
}

/// `az login` : le navigateur s'ouvre, la commande se termine une fois connecté.
#[tauri::command]
pub async fn azure_login() -> CmdResult<crate::azure::AzureStatus> {
    tauri::async_runtime::spawn_blocking(crate::azure::login)
        .await
        .map_err(|e| datanuki_core::err!(Task).detail(e))?
}

/// Serveur Azure SQL d'un nom d'hôte, dans les abonnements du compte de la CLI.
#[tauri::command]
pub async fn azure_find_server(host: String) -> CmdResult<crate::azure::AzureServer> {
    crate::azure::find_server(&host).await
}

/// Règle de pare-feu créée sur le serveur (identifiant de ressource) pour une plage d'adresses.
#[tauri::command]
pub async fn azure_add_firewall_rule(
    server_id: String,
    name: String,
    start_ip: String,
    end_ip: String,
) -> CmdResult<()> {
    crate::azure::add_firewall_rule(&server_id, &name, &start_ip, &end_ip).await
}
