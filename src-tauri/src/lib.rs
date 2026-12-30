//! Application de bureau Datanuki : fenêtre, plugins, état et commandes Tauri.
//! Le moteur (pilotes, sessions, plans, export) est dans `crates/datanuki-core` ; ce crate
//! ajoute les connexions enregistrées et le trousseau du système.

mod ai;
#[cfg(target_os = "android")]
mod android;
mod answers;
mod app_icon;
mod applog;
mod assist;
mod azure;
mod checkups;
mod collection;
mod commands;
mod connections;
mod copilot;
mod diagrams;
mod display;
#[cfg(target_os = "macos")]
mod dock;
#[cfg_attr(not(any(target_os = "android", test)), allow(dead_code))]
mod documents;
mod environment;
mod file_access;
mod files;
mod import_secrets;
mod import_vault;
mod imports;
#[cfg(windows)]
mod jumplist;
mod launcher;
mod library;
mod library_db;
#[cfg(desktop)]
mod menu;
mod oracle_client_kit;
mod oracle_env;
mod prerequisites;
mod schema_folder;
mod secrets;
mod share;
mod snippets;
mod sqlcl_archive;
mod store;
mod terminal;
#[cfg(target_os = "macos")]
mod terminate;
mod updates;
mod utplsql_kit;
mod worksheets;
mod workspace;

use std::sync::Arc;

use datanuki_core::compare::Jobs;
use datanuki_core::Sessions;
use tauri::Manager;
#[cfg(desktop)]
use tauri_plugin_window_state::StateFlags;

use commands::AppState;
use connections::ConnectionStore;
use diagrams::DiagramStore;
use secrets::KeyringStore;
use worksheets::WorksheetStore;
use workspace::WorkspaceFile;

/// Montre la fenêtre principale au premier plan (réduite : rétablie).
fn show_main(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        #[cfg(desktop)]
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Linux : réglages de WebKitGTK selon la machine, avant la création de la fenêtre (voir
/// `display.rs`) ; sans effet ailleurs.
pub fn prepare_webview() {
    display::prepare_webview();
}

/// Linux : relance unique avec le dossier d'Oracle Instant Client des réglages dans
/// `LD_LIBRARY_PATH` (sans effet ailleurs).
pub fn relaunch_for_oracle_client() {
    oracle_env::relaunch_if_needed();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    applog::install_panic_hook();
    let builder = tauri::Builder::default();
    // Bureau seulement : sur iPad, le système garantit déjà une seule instance et place
    // la fenêtre lui-même.
    #[cfg(desktop)]
    let builder = builder
        // Une seule instance (enregistré en premier, comme dans Gitsune) : un second
        // lancement ne crée ni fenêtre ni état (connexions, sessions, workspace.json écrits
        // par deux processus) ; il ramène celle déjà ouverte au premier plan et s'arrête.
        // Une entrée de la Jump List lance un second processus : son action (`--launch=…`)
        // est transmise à la fenêtre ouverte.
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            show_main(app);
            if let Some(action) = launcher::LaunchAction::from_args(&argv) {
                launcher::deliver(app, action);
            }
        }))
        // Fenêtre telle qu'on l'a laissée : taille, position, agrandie ou plein écran
        // (enregistrées à la fermeture, rétablies à la création de la fenêtre). Elle est
        // créée cachée (tauri.conf.json) et montrée dans `setup`, une fois replacée : sinon
        // elle apparaît d'abord à sa taille par défaut puis saute. La visibilité n'est pas
        // mémorisée : un état « cachée » enregistré ne doit jamais la laisser invisible.
        // Même réglage que Loginu et Gitsune.
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::all() - StateFlags::VISIBLE)
                .build(),
        )
        // Mises à jour depuis les releases GitHub (`updates.rs`) : vérifiées et installées à
        // la demande de l'interface, jamais d'elles-mêmes.
        .plugin(tauri_plugin_updater::Builder::new().build());
    builder
        .plugin(applog::plugin())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            // Fenêtre créée (et replacée par window-state) avant `setup` : on la montre.
            show_main(app.handle());
            log::info!("Datanuki {} démarré", app.package_info().version);
            app.manage(applog::FrontLimiter::default());
            app.manage(launcher::PendingLaunch::from_process());
            app.manage(assist::AiState::new());
            app.manage(terminal::TerminalState::new());
            app.manage(updates::UpdateState::new());
            let config = app.path().app_config_dir()?;
            // Atelier « Données locales » : base DuckDB du dossier des données, créée au
            // premier usage.
            datanuki_core::drivers::duckdb::set_workbench_file(
                app.path().app_data_dir()?.join("workbench.duckdb"),
            );
            // Copies de travail des fichiers choisis (Android).
            #[cfg(target_os = "android")]
            documents::init(app.path().app_data_dir()?.join("documents"));
            // Clés des serveurs SSH approuvées dans Datanuki (tunnels).
            datanuki_core::ssh::set_known_hosts(config.join("known_hosts"));
            let secrets = Arc::new(KeyringStore::new());
            let connections =
                ConnectionStore::load(config.join("connections.json"), secrets.clone());
            // Fichiers lisibles par l'interface ; au premier lancement de cette version, ceux
            // des feuilles déjà liées à un fichier le restent.
            let (file_access, fresh) =
                file_access::FileAccess::load(config.join("file-grants.json"));
            let workspace = WorkspaceFile::new(config.join("workspace.json"));
            if fresh {
                if let Some(text) = workspace.load() {
                    file_access.seed(&text);
                }
            }
            app.manage(AppState {
                connections,
                worksheets: WorksheetStore::load(config.join("worksheets.json")),
                snippets: snippets::load(config.join("snippets.json")),
                answers: answers::AnswerStore::load(config.join("ai-answers.json")),
                checkups: checkups::CheckupStore::load(config.join("checkups.json")),
                diagrams: DiagramStore::load(config.join("diagrams.json")),
                workspace,
                sessions: Arc::new(Sessions::new()),
                compare_jobs: Jobs::default(),
                grants: Default::default(),
                import_vault: Default::default(),
                file_access,
                collection: collection::CollectionState::new(secrets),
            });
            // macOS : ⌘Q, le « Quitter » du Dock ou la fin de session ferment la fenêtre,
            // donc passent par la confirmation des transactions ouvertes.
            #[cfg(target_os = "macos")]
            {
                menu::install(app.handle())?;
                let handle = app.handle().clone();
                terminate::intercept(move || menu::close_main_window(&handle));
                // Menu du Dock : connexions épinglées et récentes, tâches (`dock.rs`).
                let handle = app.handle().clone();
                if !dock::install(move |action| {
                    show_main(&handle);
                    launcher::deliver(&handle, action);
                }) {
                    log::warn!("Menu du Dock non installé");
                }
            }
            Ok(())
        })
        // Fichiers glissés sur la fenêtre : choisis par l'utilisateur, donc lisibles. Tauri
        // appelle ce gestionnaire dans le même tour que l'envoi de l'événement à l'interface,
        // donc avant qu'elle ne demande à les lire.
        .on_webview_event(|webview, event| {
            if let tauri::WebviewEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) = event {
                if let Some(state) = webview.try_state::<commands::AppState>() {
                    for path in paths {
                        let kind = if path.is_dir() {
                            file_access::Kind::Dir
                        } else {
                            file_access::Kind::File
                        };
                        state.file_access.grant(path, kind);
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::log_frontend,
            commands::open_log_dir,
            commands::list_connections,
            commands::save_connection,
            commands::delete_connection,
            commands::test_connection,
            commands::connection_schemas,
            commands::check_connections,
            commands::tns_file,
            commands::set_tns_directory,
            commands::display_info,
            commands::utplsql_download,
            commands::utplsql_open,
            commands::open_session,
            commands::close_session,
            commands::execute,
            commands::fetch_more,
            commands::result_page,
            commands::cell_bytes,
            commands::open_cell_file,
            commands::run_state,
            commands::invalid_objects,
            commands::dependencies_part,
            commands::recompile,
            commands::release_result,
            commands::retain_result,
            commands::compare_results,
            commands::cancel,
            commands::set_auto_commit,
            commands::set_session_writable,
            commands::ssh_trust_host,
            commands::in_transaction,
            commands::check_session,
            commands::set_oracle_client_directory,
            commands::prerequisites,
            commands::commit,
            commands::rollback,
            commands::explain,
            commands::export_result,
            commands::schemas,
            commands::objects,
            commands::columns,
            commands::table_objects,
            commands::table_states,
            commands::completion,
            commands::routines,
            commands::object_source,
            commands::compile_state,
            commands::categories,
            commands::list_worksheets,
            commands::list_snippets,
            commands::list_ai_answers,
            commands::salesforce_device_start,
            commands::salesforce_device_poll,
            commands::export_environment,
            commands::inspect_environment,
            commands::import_environment,
            commands::share_connections,
            commands::azure_status,
            commands::azure_login,
            commands::azure_find_server,
            commands::azure_add_firewall_rule,
            commands::inspect_share,
            commands::import_share,
            commands::read_collection,
            commands::open_collection,
            commands::change_collection_passphrase,
            commands::forget_collection,
            commands::publish_connections,
            commands::take_connections,
            commands::remove_from_collection,
            commands::save_ai_answer,
            commands::delete_ai_answer,
            commands::clear_ai_answers,
            commands::list_checkup_snapshots,
            commands::save_checkup_snapshot,
            commands::delete_checkup_snapshot,
            commands::save_snippet,
            commands::delete_snippet,
            commands::library_snippets,
            commands::save_library_snippet,
            commands::delete_library_snippet,
            commands::db_library_snippets,
            commands::create_db_library,
            commands::save_db_library_snippet,
            commands::delete_db_library_snippet,
            commands::save_worksheet,
            commands::delete_worksheet,
            commands::load_workspace,
            commands::save_workspace,
            commands::list_diagrams,
            commands::save_diagram,
            commands::delete_diagram,
            commands::relations,
            commands::schema_columns,
            commands::parameters,
            commands::routine_columns,
            commands::dependencies,
            commands::table_design,
            commands::table_design_part,
            commands::compare_snapshot,
            commands::compare_data,
            commands::compare_cancel,
            commands::preview_data_file,
            commands::attach_data_file,
            commands::attach_connection,
            commands::detach_database,
            commands::activity,
            commands::end_session,
            commands::import_data,
            commands::import_cancel,
            commands::copy_table,
            commands::copy_cancel,
            commands::subset_collect,
            commands::subset_write,
            commands::subset_forget,
            commands::export_query,
            commands::export_cancel,
            commands::listen,
            commands::listen_stop,
            commands::notify_send,
            commands::find_import_sources,
            commands::read_import_source,
            commands::pick_files,
            commands::sqlite_encrypted,
            commands::create_database_file,
            commands::derive_connection,
            commands::pick_folder,
            commands::pick_save_path,
            commands::forget_import_secrets,
            commands::object_comment,
            commands::table_stats,
            commands::masking_forced,
            commands::set_launcher,
            app_icon::set_app_icon,
            updates::update_status,
            updates::update_check,
            updates::update_download,
            updates::update_install,
            commands::take_launch,
            commands::oracle_client_package,
            commands::oracle_client_install,
            commands::debug_start,
            commands::debug_step,
            commands::debug_values,
            commands::debug_breakpoints,
            commands::debug_stop,
            commands::unit_source,
            commands::read_sql_file,
            commands::write_schema_folder,
            commands::read_schema_folder,
            commands::write_sql_file,
            commands::write_binary_file,
            commands::file_modified,
            commands::open_url,
            commands::leave_app,
            assist::ai_policy,
            assist::ai_status,
            assist::set_ai_key,
            assist::ai_check,
            assist::ai_local_models,
            assist::ai_sql,
            assist::copilot_status,
            assist::copilot_models,
            assist::copilot_login,
            assist::copilot_login_cancel,
            assist::ai_cancel,
            terminal::terminal_profiles,
            terminal::terminal_open,
            terminal::terminal_write,
            terminal::terminal_resize,
            terminal::terminal_close,
            terminal::terminal_sqlplus_install,
        ])
        .run(tauri::generate_context!())
        .expect("erreur au lancement de Datanuki");
}
