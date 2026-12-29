//! Client Oracle (Instant Client) : dossier choisi dans les réglages, chargement (une fois par
//! processus, réessayé tant qu'il échoue) et état pour la vérification des prérequis.

use std::path::PathBuf;
use std::sync::Mutex;

use serde::Serialize;

use crate::{err, Result};

/// Dossier d'Instant Client choisi dans les réglages ; vide : emplacements du système (PATH,
/// `ldconfig`, `~/lib` sous macOS).
static DIRECTORY: Mutex<Option<PathBuf>> = Mutex::new(None);

/// Dossier retenu pour le prochain chargement (sans effet une fois le client chargé : il
/// faut alors relancer l'application).
pub fn set_directory(dir: Option<PathBuf>) {
    *DIRECTORY.lock().unwrap_or_else(|e| e.into_inner()) =
        dir.filter(|d| !d.as_os_str().is_empty());
}

/// Dossier avec lequel le client a été chargé (`Some(None)` : emplacements du système).
static LOADED_FROM: Mutex<Option<Option<PathBuf>>> = Mutex::new(None);

/// Dossier d'Instant Client choisi dans les réglages (aussi pour trouver SQL*Plus).
pub fn directory() -> Option<PathBuf> {
    DIRECTORY.lock().unwrap_or_else(|e| e.into_inner()).clone()
}

/// Linux : les dépendances de `libclntsh` (dont `libnnz.so`, sans nom interne) ne sont
/// cherchées que dans les chemins du système et `LD_LIBRARY_PATH`, lu au lancement du
/// processus ; l'application s'y relance avec le dossier choisi (`src-tauri`, `oracle_env`).
/// Ailleurs, le dossier suffit.
pub fn in_library_path(dir: &std::path::Path) -> bool {
    if !cfg!(target_os = "linux") {
        return true;
    }
    std::env::var_os("LD_LIBRARY_PATH")
        .is_some_and(|paths| std::env::split_paths(&paths).any(|p| p == dir))
}

/// Charge le client Oracle s'il ne l'est pas encore, depuis le dossier des réglages s'il y en
/// a un. Introuvable : `OracleClientMissing` avec le message d'ODPI-C (bibliothèque, libaio…).
pub fn load() -> Result<()> {
    // Rien à installer : Oracle ne publie pas de client pour les tablettes.
    if cfg!(any(target_os = "ios", target_os = "android")) {
        return Err(err!(OracleMobile));
    }
    if oracle::InitParams::is_initialized() {
        return Ok(());
    }
    let mut params = oracle::InitParams::new();
    let dir = directory();
    if let Some(dir) = &dir {
        params
            .oracle_client_lib_dir(dir.to_string_lossy().as_ref())
            .map_err(|e| err!(OracleClientMissing).detail(e))?;
    }
    params
        .init()
        .map_err(|e| err!(OracleClientMissing).detail(e))?;
    *LOADED_FROM.lock().unwrap_or_else(|e| e.into_inner()) = Some(dir);
    Ok(())
}

/// État du client Oracle pour la fenêtre des prérequis.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientStatus {
    /// Version du client chargé (« 23.6.0.24.10 »).
    pub version: Option<String>,
    /// Message d'ODPI-C quand le chargement échoue (bibliothèque introuvable, dépendance…).
    pub error: Option<String>,
    /// Dossier des réglages.
    pub directory: Option<String>,
    /// Dossier changé après le chargement : pris en compte au prochain lancement.
    pub restart_needed: bool,
}

/// Charge le client (si besoin) et dit sa version, ou pourquoi il est introuvable.
pub fn status() -> ClientStatus {
    let chosen = directory();
    // Chargé avant ce choix (autre dossier, ou par une connexion) : relance nécessaire.
    let restart_needed = LOADED_FROM
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_ref()
        .is_some_and(|loaded| *loaded != chosen)
        || chosen.as_deref().is_some_and(|dir| !in_library_path(dir));
    let directory = chosen.map(|d| d.to_string_lossy().into_owned());
    match load()
        .and_then(|()| oracle::Version::client().map_err(|e| err!(OracleClientMissing).detail(e)))
    {
        Ok(version) => ClientStatus {
            version: Some(version.to_string()),
            error: None,
            directory,
            restart_needed,
        },
        Err(e) => ClientStatus {
            version: None,
            error: e.detail,
            directory,
            restart_needed,
        },
    }
}

#[cfg(test)]
mod tests {
    /// Chargement depuis un dossier choisi (sans PATH ni LD_LIBRARY_PATH) :
    /// `DATANUKI_TEST_ORACLE_CLIENT` donne le dossier d'un Instant Client.
    #[test]
    fn loads_the_client_from_the_chosen_folder() {
        let Ok(dir) = std::env::var("DATANUKI_TEST_ORACLE_CLIENT") else {
            eprintln!("DATANUKI_TEST_ORACLE_CLIENT absent : test ignoré");
            return;
        };
        super::set_directory(Some(dir.clone().into()));
        let status = super::status();
        // Linux sans le dossier dans LD_LIBRARY_PATH : dépendances introuvables, relance
        // demandée (l'application se relance avec lui, `oracle_env`).
        if !super::in_library_path(dir.as_ref()) {
            assert!(
                status.restart_needed && status.version.is_none(),
                "{status:?}"
            );
            return;
        }
        assert!(status.version.is_some(), "{status:?}");
        assert_eq!(status.directory.as_deref(), Some(dir.as_str()));
        assert_eq!(status.restart_needed, !super::in_library_path(dir.as_ref()));
        // Autre dossier après le chargement : pris en compte au prochain lancement.
        super::set_directory(Some("/autre/dossier".into()));
        assert!(super::status().restart_needed);
    }
}
