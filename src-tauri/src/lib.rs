//! Application de bureau Datanuki : fenêtre, plugins, état et commandes Tauri.
//! Le moteur (pilotes, sessions, plans, export) est dans `crates/datanuki-core` ; ce crate
//! ajoute les connexions enregistrées et le trousseau du système.

mod applog;
mod commands;
mod connections;
mod diagrams;
mod files;
mod menu;
mod secrets;
mod store;
#[cfg(target_os = "macos")]
mod terminate;
mod worksheets;

use std::sync::Arc;

use datanuki_core::Sessions;
use tauri::Manager;

use commands::AppState;
use connections::ConnectionStore;
use diagrams::DiagramStore;
use secrets::KeyringStore;
use worksheets::WorksheetStore;

pub fn run() {
    applog::install_panic_hook();
    tauri::Builder::default()
        .plugin(applog::plugin())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            log::info!("Datanuki {} démarré", app.package_info().version);
            app.manage(applog::FrontLimiter::default());
            let config = app.path().app_config_dir()?;
            let connections = ConnectionStore::load(
                config.join("connections.json"),
                Arc::new(KeyringStore::new()),
            );
            app.manage(AppState {
                connections,
                worksheets: WorksheetStore::load(config.join("worksheets.json")),
                diagrams: DiagramStore::load(config.join("diagrams.json")),
                sessions: Arc::new(Sessions::new()),
            });
            // macOS : ⌘Q, le « Quitter » du Dock ou la fin de session ferment la fenêtre,
            // donc passent par la confirmation des transactions ouvertes.
            #[cfg(target_os = "macos")]
            {
                menu::install(app.handle())?;
                let handle = app.handle().clone();
                terminate::intercept(move || menu::close_main_window(&handle));
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::log_frontend,
            commands::open_log_dir,
            commands::list_connections,
            commands::save_connection,
            commands::delete_connection,
            commands::test_connection,
            commands::open_session,
            commands::close_session,
            commands::execute,
            commands::result_page,
            commands::release_result,
            commands::cancel,
            commands::set_auto_commit,
            commands::in_transaction,
            commands::commit,
            commands::rollback,
            commands::explain,
            commands::export_result,
            commands::schemas,
            commands::objects,
            commands::columns,
            commands::table_objects,
            commands::completion,
            commands::object_source,
            commands::categories,
            commands::list_worksheets,
            commands::save_worksheet,
            commands::delete_worksheet,
            commands::list_diagrams,
            commands::save_diagram,
            commands::delete_diagram,
            commands::relations,
            commands::schema_columns,
            commands::parameters,
            commands::routine_columns,
            commands::table_design,
            commands::read_sql_file,
            commands::write_sql_file,
            commands::write_binary_file,
            commands::file_modified,
        ])
        .run(tauri::generate_context!())
        .expect("erreur au lancement de Datanuki");
}
