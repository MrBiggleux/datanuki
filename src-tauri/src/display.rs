//! Environnement d'affichage, pour l'affichage allégé de l'interface (Réglages ›
//! Apparence) : dans une session Bureau à distance, WebView2 dessine tout sur le
//! processeur et chaque image traverse le réseau ; flous, grandes ombres et animations y
//! coûtent cher. La carte graphique (rendu logiciel ou non) est détectée par l'interface,
//! d'après le moteur WebGL.

use serde::Serialize;

/// Ce que le moteur sait de l'affichage.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DisplayInfo {
    /// Session Windows ouverte à distance (Bureau à distance, RDP).
    pub remote_session: bool,
}

/// Lu à chaque appel : une session locale peut être reprise à distance, et inversement.
pub fn display_info() -> DisplayInfo {
    DisplayInfo {
        remote_session: remote_session(),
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serialise_en_camel_case() {
        let json = serde_json::to_string(&DisplayInfo {
            remote_session: true,
        })
        .unwrap();
        assert_eq!(json, r#"{"remoteSession":true}"#);
    }

    #[cfg(not(windows))]
    #[test]
    fn jamais_distante_hors_windows() {
        assert!(!display_info().remote_session);
    }
}
