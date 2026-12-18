//! Mise à jour automatique depuis les releases GitHub (`tauri-plugin-updater`, bureau seulement).
//!
//! Le workflow de release publie, à côté des installateurs, leurs signatures (`.sig`, clé privée
//! gardée dans les secrets du dépôt) et `latest.json`, lu ici à l'adresse
//! `releases/latest/download/latest.json` de tauri.conf.json : seule la dernière release publiée
//! (ni brouillon, ni préversion) compte. Le paquet téléchargé n'est installé que si sa signature
//! correspond à la clé publique de tauri.conf.json.
//!
//! Trois temps, pour que l'utilisateur garde la main : `update_check` (la release annoncée),
//! `update_download` (paquet téléchargé et vérifié, gardé en mémoire pendant qu'on continue à
//! travailler) puis `update_install` (une fois les transactions réglées et l'espace de travail
//! enregistré par l'interface) : installation et redémarrage.
//!
//! `DATANUKI_UPDATES=off` (postes gérés, mises à jour déployées par le service informatique)
//! coupe tout : ni vérification, ni téléchargement.

use datanuki_core::{Error, ErrorCode};
use serde::Serialize;
#[cfg(desktop)]
use std::sync::Mutex;
#[cfg(desktop)]
use tauri::{ipc::Channel, State};

type CmdResult<T> = Result<T, Error>;

/// Règle du poste (`DATANUKI_UPDATES`).
#[derive(Debug, Clone, Copy, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdatePolicy {
    /// Aucune mise à jour automatique, quels que soient les réglages.
    pub disabled: bool,
}

/// Règle lue dans `DATANUKI_UPDATES` (casse ignorée ; une valeur inconnue est sans effet).
fn policy_of(value: Option<&str>) -> UpdatePolicy {
    let text = value.unwrap_or_default().to_ascii_lowercase();
    UpdatePolicy {
        disabled: text
            .split([',', ';', ' '])
            .map(str::trim)
            .any(|w| matches!(w, "off" | "0" | "false" | "no" | "disabled")),
    }
}

fn policy() -> UpdatePolicy {
    policy_of(std::env::var("DATANUKI_UPDATES").ok().as_deref())
}

/// Ce que l'interface peut proposer sur ce poste.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateStatus {
    /// Mises à jour possibles : application de bureau, pas de règle contraire.
    pub allowed: bool,
    pub policy: UpdatePolicy,
    pub current_version: String,
}

/// Release plus récente que la version en cours.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub version: String,
    pub current_version: String,
    /// Date de publication (RFC 3339), telle que `latest.json` la donne.
    pub date: Option<String>,
    /// Notes de version (Markdown, texte de la release).
    pub notes: Option<String>,
}

/// Avancement du téléchargement.
#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgress {
    pub received: u64,
    /// Taille annoncée par le serveur (absente : avancement inconnu).
    pub total: Option<u64>,
}

/// Mise à jour trouvée par `update_check`, puis son paquet une fois téléchargé et vérifié.
#[derive(Default)]
pub struct UpdateState {
    #[cfg(desktop)]
    found: Mutex<Option<Found>>,
}

#[cfg(desktop)]
struct Found {
    update: tauri_plugin_updater::Update,
    package: Option<Vec<u8>>,
}

impl UpdateState {
    pub fn new() -> Self {
        Self::default()
    }
}

#[cfg(desktop)]
fn info_of(update: &tauri_plugin_updater::Update) -> UpdateInfo {
    UpdateInfo {
        version: update.version.clone(),
        current_version: update.current_version.clone(),
        // Date telle que publiée, sans dépendre d'un formateur de dates.
        date: update
            .raw_json
            .get("pub_date")
            .and_then(|d| d.as_str())
            .map(str::to_string),
        notes: update.body.clone().filter(|b| !b.trim().is_empty()),
    }
}

/// Code d'erreur d'une vérification.
#[cfg(desktop)]
fn check_error(error: tauri_plugin_updater::Error) -> Error {
    use tauri_plugin_updater::Error as E;
    let code = match &error {
        // Pas de `latest.json` dans la dernière release (publiée depuis un poste, sans
        // signature) ou pas de paquet pour ce type d'installation : rien à installer ici.
        E::ReleaseNotFound | E::TargetNotFound(_) | E::TargetsNotFound(_) => {
            ErrorCode::UpdateUnavailable
        }
        E::UnsupportedOs | E::UnsupportedArch => ErrorCode::Unsupported,
        _ => ErrorCode::UpdateCheck,
    };
    Error::new(code).subject("github.com").detail(error)
}

/// Code d'erreur d'un téléchargement ou d'une installation.
#[cfg(desktop)]
fn install_error(error: tauri_plugin_updater::Error) -> Error {
    use tauri_plugin_updater::Error as E;
    let code = match &error {
        // Paquet qui ne correspond pas à sa signature : jamais installé.
        E::Minisign(_) | E::Base64(_) | E::SignatureUtf8(_) => ErrorCode::UpdateSignature,
        // Mot de passe administrateur refusé ou fenêtre fermée (paquets deb / rpm).
        E::AuthenticationFailed => ErrorCode::UpdateCancelled,
        _ => ErrorCode::UpdateInstall,
    };
    Error::new(code).detail(error)
}

#[cfg(desktop)]
fn refuse_if_disabled() -> CmdResult<()> {
    if policy().disabled {
        return Err(Error::new(ErrorCode::UpdatesDisabled));
    }
    Ok(())
}

/// Mises à jour possibles sur ce poste, et version en cours.
#[tauri::command]
pub fn update_status(app: tauri::AppHandle) -> UpdateStatus {
    let policy = policy();
    UpdateStatus {
        allowed: cfg!(desktop) && !policy.disabled,
        policy,
        current_version: app.package_info().version.to_string(),
    }
}

/// Release plus récente que la version en cours (aucune : `None`).
#[cfg(desktop)]
#[tauri::command]
pub async fn update_check(
    app: tauri::AppHandle,
    state: State<'_, UpdateState>,
) -> CmdResult<Option<UpdateInfo>> {
    use tauri_plugin_updater::UpdaterExt;
    refuse_if_disabled()?;
    let updater = app.updater().map_err(check_error)?;
    let found = updater.check().await.map_err(check_error)?;
    let mut slot = state.found.lock().unwrap_or_else(|e| e.into_inner());
    let info = found.as_ref().map(info_of);
    match found {
        // Même version déjà téléchargée : le paquet est gardé.
        Some(update)
            if slot
                .as_ref()
                .is_some_and(|f| f.update.version == update.version && f.package.is_some()) => {}
        Some(update) => {
            *slot = Some(Found {
                update,
                package: None,
            })
        }
        None => *slot = None,
    }
    Ok(info)
}

#[cfg(mobile)]
#[tauri::command]
pub async fn update_check() -> CmdResult<Option<UpdateInfo>> {
    Err(Error::new(ErrorCode::Unsupported))
}

/// Télécharge le paquet de la mise à jour trouvée et vérifie sa signature ; avancement sur
/// `on_progress`. Rien n'est installé.
#[cfg(desktop)]
#[tauri::command]
pub async fn update_download(
    state: State<'_, UpdateState>,
    on_progress: Channel<UpdateProgress>,
) -> CmdResult<()> {
    refuse_if_disabled()?;
    let update = {
        let slot = state.found.lock().unwrap_or_else(|e| e.into_inner());
        match slot.as_ref() {
            Some(found) if found.package.is_some() => return Ok(()),
            Some(found) => found.update.clone(),
            None => return Err(Error::new(ErrorCode::UpdateUnavailable)),
        }
    };
    let mut received = 0u64;
    // Avancement envoyé par paliers (un message par morceau reçu en ferait des milliers).
    let mut sent = 0u64;
    let package = update
        .download(
            |chunk, total| {
                received += chunk as u64;
                if received - sent >= 256 * 1024 || total.is_some_and(|t| received >= t) {
                    sent = received;
                    let _ = on_progress.send(UpdateProgress { received, total });
                }
            },
            || {},
        )
        .await
        .map_err(install_error)?;
    let mut slot = state.found.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(found) = slot.as_mut().filter(|f| f.update.version == update.version) {
        found.package = Some(package);
    }
    Ok(())
}

#[cfg(mobile)]
#[tauri::command]
pub async fn update_download() -> CmdResult<()> {
    Err(Error::new(ErrorCode::Unsupported))
}

/// Installe le paquet téléchargé puis redémarre Datanuki. Windows : l'installateur ferme
/// lui-même l'application et la relance une fois installé. L'interface a réglé les
/// transactions et enregistré l'espace de travail avant.
#[cfg(desktop)]
#[tauri::command]
pub async fn update_install(app: tauri::AppHandle, state: State<'_, UpdateState>) -> CmdResult<()> {
    refuse_if_disabled()?;
    let (update, package) = {
        let slot = state.found.lock().unwrap_or_else(|e| e.into_inner());
        match slot.as_ref() {
            Some(Found {
                update,
                package: Some(package),
            }) => (update.clone(), package.clone()),
            _ => return Err(Error::new(ErrorCode::UpdateUnavailable)),
        }
    };
    // Installation hors du fil asynchrone : copie de fichiers, voire attente du mot de passe
    // administrateur (paquets deb / rpm).
    tauri::async_runtime::spawn_blocking(move || update.install(package))
        .await
        .map_err(|e| Error::new(ErrorCode::Task).detail(e))?
        .map_err(install_error)?;
    log::info!("Mise à jour installée : redémarrage");
    app.restart()
}

#[cfg(mobile)]
#[tauri::command]
pub async fn update_install() -> CmdResult<()> {
    Err(Error::new(ErrorCode::Unsupported))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn policy_reads_the_usual_words() {
        assert!(!policy_of(None).disabled);
        assert!(!policy_of(Some("")).disabled);
        assert!(!policy_of(Some("on")).disabled);
        assert!(policy_of(Some("off")).disabled);
        assert!(policy_of(Some("OFF")).disabled);
        assert!(policy_of(Some(" 0 ")).disabled);
        assert!(policy_of(Some("quiet, disabled")).disabled);
    }

    #[test]
    fn info_is_sent_in_camel_case() {
        let info = UpdateInfo {
            version: "0.9.0".into(),
            current_version: "0.8.1".into(),
            date: Some("2026-12-20T10:00:00Z".into()),
            notes: None,
        };
        let json = serde_json::to_value(&info).unwrap();
        assert_eq!(json["currentVersion"], "0.8.1");
        assert_eq!(json["date"], "2026-12-20T10:00:00Z");
    }
}
