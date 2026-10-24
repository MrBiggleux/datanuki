//! Menu de l'application sur macOS : celui de Tauri, dont « Quitter » (⌘Q) ferme la fenêtre
//! principale au lieu de terminer l'application aussitôt. La fermeture passe ainsi par la
//! confirmation de l'interface (transactions ouvertes à valider ou annuler).
//!
//! Le « Quitter » du Dock et la fin de session passent, eux, par `terminate.rs`.
//!
//! Compilé partout (vérifié par `cargo clippy` sous Linux), installé seulement sur macOS.

#![cfg_attr(not(target_os = "macos"), allow(dead_code))]

use tauri::menu::{Menu, MenuEvent, MenuItem, MenuItemKind};
use tauri::{AppHandle, Manager, Runtime};

/// Identifiant de notre élément « Quitter ».
const QUIT_ID: &str = "datanuki-quit";

/// Installe le menu par défaut, son « Quitter » prédéfini remplacé par le nôtre (même
/// libellé, même raccourci ⌘Q).
pub fn install<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    let menu = Menu::default(app)?;
    // Sous-menu de l'application (le premier) : « Quitter » en est le dernier élément.
    if let Some(MenuItemKind::Submenu(submenu)) = menu.items()?.into_iter().next() {
        let items = submenu.items()?;
        if let Some(MenuItemKind::Predefined(quit)) = items.last() {
            let position = items.len() - 1;
            let text = quit.text()?;
            submenu.remove(quit)?;
            let item = MenuItem::with_id(app, QUIT_ID, text, true, Some("CmdOrCtrl+Q"))?;
            submenu.insert(&item, position)?;
        }
    }
    app.set_menu(menu)?;
    app.on_menu_event(on_menu_event);
    Ok(())
}

/// « Quitter » : la fenêtre principale est fermée comme par son bouton ; sans fenêtre,
/// l'application se termine.
fn on_menu_event<R: Runtime>(app: &AppHandle<R>, event: MenuEvent) {
    if event.id() == QUIT_ID && !close_main_window(app) {
        app.exit(0);
    }
}

/// Demande la fermeture de la fenêtre principale, comme par son bouton : l'interface demande
/// d'abord quoi faire des transactions ouvertes, puis la ferme (l'application se termine
/// alors). `false` s'il n'y a pas de fenêtre à fermer.
pub fn close_main_window<R: Runtime>(app: &AppHandle<R>) -> bool {
    app.get_webview_window("main")
        .is_some_and(|window| window.close().is_ok())
}
