//! Environnement d'affichage, pour l'affichage allégé de l'interface (Réglages ›
//! Apparence) : dans une session Bureau à distance, WebView2 dessine tout sur le
//! processeur et chaque image traverse le réseau ; flous, grandes ombres et animations y
//! coûtent cher. La carte graphique (rendu logiciel ou non) est détectée par l'interface,
//! d'après le moteur WebGL — sauf sous Linux, où WebKitGTK masque son nom (« Apple GPU ») :
//! le moteur regarde alors s'il existe un périphérique de rendu (`/dev/dri/renderD*`).
//!
//! Linux encore : le rendu DMABUF de WebKitGTK (2.42 et plus) est très lent, voire bloqué,
//! avec le pilote propriétaire NVIDIA ou sans carte graphique ; il est désactivé au
//! démarrage dans ces cas (`prepare_webview`), sauf choix contraire de l'utilisateur.

use serde::Serialize;

/// Ce que le moteur sait de l'affichage.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DisplayInfo {
    /// Session Windows ouverte à distance (Bureau à distance, RDP).
    pub remote_session: bool,
    /// Rendu sans carte graphique, d'après le système (Linux : aucun périphérique de rendu,
    /// ou `LIBGL_ALWAYS_SOFTWARE`) ; ailleurs, l'interface en juge par WebGL.
    pub software_rendering: bool,
    /// Tablette ou téléphone (iPad) : ni terminal, ni dossier à choisir, ni client Oracle, ni
    /// outil en ligne de commande ; l'interface ne les propose pas.
    pub mobile: bool,
}

/// Lu à chaque appel : une session locale peut être reprise à distance, et inversement.
pub fn display_info() -> DisplayInfo {
    DisplayInfo {
        remote_session: remote_session(),
        software_rendering: software_rendering(),
        mobile: cfg!(mobile),
    }
}

#[cfg(windows)]
fn remote_session() -> bool {
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_REMOTESESSION};
    // SAFETY : simple lecture d'une valeur du système, sans pointeur ni état partagé.
    unsafe { GetSystemMetrics(SM_REMOTESESSION) != 0 }
}

#[cfg(not(windows))]
fn remote_session() -> bool {
    false
}

// Les trois fonctions suivantes servent seulement sous Linux ; compilées partout pour leurs
// tests (clippy -D warnings sous macOS et Windows).
/// Valeur « vraie » d'une variable d'environnement (`1`, `true`, `yes`, `on`).
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn truthy(value: Option<&str>) -> bool {
    value.is_some_and(|v| {
        matches!(
            v.trim().to_ascii_lowercase().as_str(),
            "1" | "true" | "yes" | "on"
        )
    })
}

/// Un périphérique de rendu DRM (`renderD128`…) parmi les noms d'un dossier `/dev/dri`.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn has_render_node<I: IntoIterator<Item = String>>(names: I) -> bool {
    names.into_iter().any(|n| n.starts_with("renderD"))
}

#[cfg(target_os = "linux")]
fn render_node() -> bool {
    std::fs::read_dir("/dev/dri")
        .map(|dir| {
            has_render_node(
                dir.flatten()
                    .map(|e| e.file_name().to_string_lossy().into_owned()),
            )
        })
        .unwrap_or(false)
}

#[cfg(target_os = "linux")]
fn software_rendering() -> bool {
    truthy(std::env::var("LIBGL_ALWAYS_SOFTWARE").ok().as_deref()) || !render_node()
}

#[cfg(not(target_os = "linux"))]
fn software_rendering() -> bool {
    false
}

/// Désactiver le rendu DMABUF de WebKitGTK : pilote propriétaire NVIDIA ou pas de rendu
/// matériel, et l'utilisateur n'a rien choisi (`WEBKIT_DISABLE_DMABUF_RENDERER` absente).
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn disable_dmabuf(nvidia: bool, software: bool, chosen: bool) -> bool {
    !chosen && (nvidia || software)
}

/// Linux, avant la création de la fenêtre (et de tout fil d'exécution) : réglages de
/// WebKitGTK selon la machine. Sans effet ailleurs.
pub fn prepare_webview() {
    #[cfg(target_os = "linux")]
    {
        const DMABUF: &str = "WEBKIT_DISABLE_DMABUF_RENDERER";
        let nvidia = std::path::Path::new("/proc/driver/nvidia/version").exists();
        if disable_dmabuf(
            nvidia,
            software_rendering(),
            std::env::var_os(DMABUF).is_some(),
        ) {
            // Au démarrage, avant tout autre fil : la modification de l'environnement est sûre.
            std::env::set_var(DMABUF, "1");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serialise_en_camel_case() {
        let json = serde_json::to_string(&DisplayInfo {
            remote_session: true,
            software_rendering: false,
            mobile: false,
        })
        .unwrap();
        assert_eq!(
            json,
            r#"{"remoteSession":true,"softwareRendering":false,"mobile":false}"#
        );
    }

    #[cfg(not(windows))]
    #[test]
    fn jamais_distante_hors_windows() {
        assert!(!display_info().remote_session);
    }

    #[test]
    fn variables_vraies() {
        assert!(truthy(Some("1")));
        assert!(truthy(Some(" TRUE ")));
        assert!(!truthy(Some("0")));
        assert!(!truthy(Some("")));
        assert!(!truthy(None));
    }

    #[test]
    fn peripherique_de_rendu() {
        let names = |n: &[&str]| n.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert!(has_render_node(names(&["card0", "renderD128", "by-path"])));
        assert!(!has_render_node(names(&["card0", "by-path"])));
        assert!(!has_render_node(names(&[])));
    }

    #[test]
    fn rendu_dmabuf_desactive_seulement_si_utile() {
        assert!(disable_dmabuf(true, false, false));
        assert!(disable_dmabuf(false, true, false));
        assert!(!disable_dmabuf(false, false, false));
        // Choix de l'utilisateur respecté, quel qu'il soit.
        assert!(!disable_dmabuf(true, true, true));
    }
}
