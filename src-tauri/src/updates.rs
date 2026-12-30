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
//! Notes de la mise à jour dans la langue de l'interface (comme Gitsune) : `CHANGELOG.md` (en
//! anglais) du tag de la release et sa traduction (`src/help/changelog/<langue>.md`), lus sur
//! raw.githubusercontent.com, pour toutes les versions sautées ; à défaut, le texte de la
//! release (anglais, version annoncée seule).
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
    /// Notes de version (Markdown) : changelog du tag dans la langue de l'interface, sinon
    /// texte de la release.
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

/// Dépôt des releases, et ses fichiers bruts (changelog d'un tag).
#[cfg(desktop)]
const RAW: &str = "https://raw.githubusercontent.com/MrBiggleux/datanuki";

/// Version `x.y.z` comparable (suffixe de préversion ignoré : seules les versions publiées,
/// jamais les préversions, sont proposées).
#[cfg(desktop)]
fn version_key(text: &str) -> Option<(u64, u64, u64)> {
    let core = text.trim().trim_start_matches('v');
    let core = core.split(['-', '+']).next()?;
    let mut parts = core.split('.').map(|n| n.parse::<u64>().ok());
    let key = (parts.next()??, parts.next()??, parts.next()??);
    parts.next().is_none().then_some(key)
}

/// Version d'un titre de section du changelog (`## 0.9.0 (2026-12-20)`, `## [0.9.0](…)`).
#[cfg(desktop)]
fn heading_version(line: &str) -> Option<(u64, u64, u64)> {
    let rest = line.strip_prefix("## ")?.trim_start_matches('[');
    let end = rest.find([']', ' ', '(']).unwrap_or(rest.len());
    version_key(&rest[..end])
}

/// Sections du changelog par version (texte Markdown sans le titre de version ni les
/// commentaires HTML de l'en-tête).
#[cfg(desktop)]
fn changelog_sections(markdown: &str) -> Vec<((u64, u64, u64), String)> {
    let mut out: Vec<((u64, u64, u64), String)> = Vec::new();
    for line in markdown.lines() {
        if line.starts_with("## ") {
            if let Some(version) = heading_version(line) {
                out.push((version, String::new()));
            }
            continue;
        }
        let Some((_, text)) = out.last_mut() else {
            continue;
        };
        let line = line.trim_end();
        // Une seule ligne vide à la suite.
        if line.is_empty() && (text.is_empty() || text.ends_with("\n\n")) {
            continue;
        }
        text.push_str(line);
        text.push('\n');
    }
    for (_, text) in &mut out {
        *text = text.trim().to_string();
    }
    out.retain(|(_, text)| !text.is_empty());
    out
}

/// Notes des versions de `from` (exclue) à `to` (comprise), la plus récente d'abord : la
/// traduction de chaque version, sinon le texte anglais. Titre de version seulement s'il y en
/// a plusieurs ; `None` si le changelog n'a aucune de ces versions.
#[cfg(desktop)]
fn notes_between(original: &str, translated: Option<&str>, from: &str, to: &str) -> Option<String> {
    let (from, to) = (version_key(from)?, version_key(to)?);
    let translated = translated.map(changelog_sections).unwrap_or_default();
    let mut sections: Vec<_> = changelog_sections(original)
        .into_iter()
        .filter(|(v, _)| *v > from && *v <= to)
        .map(|(v, text)| {
            let text = translated
                .iter()
                .find(|(t, _)| *t == v)
                .map_or(text, |(_, body)| body.clone());
            (v, text)
        })
        .collect();
    sections.sort_by(|(a, _), (b, _)| b.cmp(a));
    match sections.len() {
        0 => None,
        1 => sections.pop().map(|(_, text)| text),
        _ => Some(
            sections
                .into_iter()
                .map(|((x, y, z), text)| format!("## {x}.{y}.{z}\n\n{text}"))
                .collect::<Vec<_>>()
                .join("\n\n"),
        ),
    }
}

/// Fichier texte du dépôt au tag donné (`None` : absent ou illisible).
#[cfg(desktop)]
async fn raw_file(client: &reqwest::Client, tag: &str, path: &str) -> Option<String> {
    let response = client
        .get(format!("{RAW}/{tag}/{path}"))
        .send()
        .await
        .ok()?
        .error_for_status()
        .ok()?;
    response.text().await.ok()
}

/// Notes de la mise à jour dans la langue de l'interface (`en`, `fr`, `sr`) ; `None` si le
/// changelog du tag ne peut pas être lu (la recherche aboutit quand même).
#[cfg(desktop)]
async fn release_notes(language: &str, from: &str, to: &str) -> Option<String> {
    use std::time::Duration;
    crate::ai::install_tls();
    let client = datanuki_core::drivers::tls::http_client()
        .user_agent(concat!("Datanuki/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(20))
        .build()
        .ok()?;
    let tag = format!("v{to}");
    let original = raw_file(&client, &tag, "CHANGELOG.md").await?;
    let translated = match language {
        "fr" | "sr" => raw_file(&client, &tag, &format!("src/help/changelog/{language}.md")).await,
        _ => None,
    };
    notes_between(&original, translated.as_deref(), from, to)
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

/// Release plus récente que la version en cours (aucune : `None`), ses notes dans `language`
/// (langue de l'interface).
#[cfg(desktop)]
#[tauri::command]
pub async fn update_check(
    app: tauri::AppHandle,
    state: State<'_, UpdateState>,
    language: Option<String>,
) -> CmdResult<Option<UpdateInfo>> {
    use tauri_plugin_updater::UpdaterExt;
    refuse_if_disabled()?;
    let updater = app.updater().map_err(check_error)?;
    let found = updater.check().await.map_err(check_error)?;
    let mut info = found.as_ref().map(info_of);
    if let Some(info) = info.as_mut() {
        let language = language.as_deref().unwrap_or("en");
        if let Some(notes) = release_notes(language, &info.current_version, &info.version).await {
            info.notes = Some(notes);
        }
    }
    let mut slot = state.found.lock().unwrap_or_else(|e| e.into_inner());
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

    const ORIGINAL: &str = "# Changelog\n\nIntro.\n\n## 0.10.0 (2026-12-22)\n\n### ✨ New features\n\n* tabs\n\n## 0.9.0 (2026-12-20)\n\n### 🐛 Fixes\n\n* grid\n\n## 0.8.2 (2026-12-18)\n\n### ✨ New features\n\n* ARM64\n";
    const FRENCH: &str = "# Changelog (français)\n\n<!--\n  Traduction.\n-->\n\n## 0.11.0\n\n### ✨ Nouveautés\n\n* d'avance\n\n## 0.10.0 (2026-12-22)\n\n### ✨ Nouveautés\n\n* onglets\n";

    #[test]
    fn versions_are_compared_by_number() {
        assert_eq!(version_key("0.10.0"), Some((0, 10, 0)));
        assert_eq!(version_key("v1.2.3-beta.1"), Some((1, 2, 3)));
        assert!(version_key("0.10.0") > version_key("0.9.1"));
        assert_eq!(version_key("1.2"), None);
        assert_eq!(
            heading_version("## [0.9.0](https://x) (2026-12-20)"),
            Some((0, 9, 0))
        );
        assert_eq!(heading_version("### ✨ New features"), None);
    }

    #[test]
    fn notes_of_the_skipped_versions_in_the_language() {
        // Une seule version : pas de titre de version.
        assert_eq!(
            notes_between(ORIGINAL, None, "0.9.0", "0.10.0").as_deref(),
            Some("### ✨ New features\n\n* tabs")
        );
        // Plusieurs : la plus récente d'abord, traduite si possible, sinon en anglais.
        assert_eq!(
            notes_between(ORIGINAL, Some(FRENCH), "0.8.2", "0.10.0").as_deref(),
            Some(
                "## 0.10.0\n\n### ✨ Nouveautés\n\n* onglets\n\n## 0.9.0\n\n### 🐛 Fixes\n\n* grid"
            )
        );
        // Version absente du changelog : le texte de la release reste.
        assert_eq!(
            notes_between(ORIGINAL, Some(FRENCH), "0.10.0", "0.11.0"),
            None
        );
        assert_eq!(notes_between(ORIGINAL, None, "x", "0.10.0"), None);
    }
}
