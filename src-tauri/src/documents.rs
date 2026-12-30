//! Fichiers choisis sur Android. Le sélecteur du système rend des adresses (`content://…`), pas des
//! chemins, alors que tout le moteur (DuckDB, SQLite, exports, scripts) lit et écrit des chemins :
//! chaque document a une copie de travail dans le dossier de l'application, sous son vrai nom.
//!
//! - Texte (script, EDMX, CSV…) : la copie est relue à l'ouverture (`refresh`) et chaque
//!   enregistrement est reporté dans le document (`publish`).
//! - Export : écrit dans la copie, remis au document, puis la copie est supprimée (`deliver`).
//! - Base (SQLite, DuckDB) : importée. Elle vit ensuite dans l'application et n'est jamais relue ni
//!   reportée : un report en cours d'écriture abîmerait l'original.
//!
//! Ailleurs qu'Android, un chemin choisi est un vrai chemin : rien à faire.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// Extensions des bases : importées, jamais reportées dans l'original.
const DATABASES: &[&str] = &["db", "sqlite", "sqlite3", "db3", "duckdb", "ddb"];

pub struct Documents {
    root: PathBuf,
    /// Copie de travail → adresse du document.
    links: Mutex<BTreeMap<PathBuf, String>>,
}

impl Documents {
    pub fn load(root: PathBuf) -> Self {
        let links = std::fs::read_to_string(root.join("documents.json"))
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default();
        Self {
            root,
            links: Mutex::new(links),
        }
    }

    /// Copie de travail d'un document choisi (dossier créé, fichier pas encore écrit). Le même
    /// document retrouve la même copie, donc la même feuille ; une base est importée à part
    /// chaque fois, pour ne pas écraser celle qui a été modifiée ici.
    pub fn place(&self, uri: &str, name: &str, database: bool) -> std::io::Result<PathBuf> {
        let name = safe_name(name);
        let folder = if database {
            uuid::Uuid::new_v4().simple().to_string()
        } else {
            digest(uri)
        };
        let dir = self.root.join(folder);
        std::fs::create_dir_all(&dir)?;
        let path = dir.join(name);
        if !database {
            let mut links = self.lock();
            links.insert(path.clone(), uri.to_string());
            self.save(&links)?;
        }
        Ok(path)
    }

    /// Adresse du document dont `path` est la copie de travail.
    pub fn uri(&self, path: &Path) -> Option<String> {
        self.lock().get(path).cloned()
    }

    /// Copie supprimée (export remis) : le document, lui, reste.
    pub fn forget(&self, path: &Path) -> std::io::Result<()> {
        let mut links = self.lock();
        if links.remove(path).is_none() {
            return Ok(());
        }
        self.save(&links)?;
        match std::fs::remove_file(path) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e),
            _ => Ok(()),
        }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, BTreeMap<PathBuf, String>> {
        self.links
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    fn save(&self, links: &BTreeMap<PathBuf, String>) -> std::io::Result<()> {
        std::fs::create_dir_all(&self.root)?;
        let tmp = self.root.join("documents.json.tmp");
        std::fs::write(&tmp, serde_json::to_string(links)?)?;
        std::fs::rename(&tmp, self.root.join("documents.json"))
    }
}

/// Base demandée (filtres du sélecteur : son fichier peut porter n'importe quel nom) ou reconnue
/// à son extension.
pub fn is_database<'a>(name: &'a str, mut wanted: impl Iterator<Item = &'a str>) -> bool {
    let known = |e: &str| DATABASES.contains(&e.to_ascii_lowercase().as_str());
    wanted.any(known) || name.rsplit_once('.').is_some_and(|(_, e)| known(e))
}

/// Nom donné par une autre application : jamais un chemin, jamais un fichier caché.
fn safe_name(name: &str) -> String {
    let clean: String = name
        .chars()
        .map(|c| {
            if c == '/' || c == '\\' || c.is_control() {
                '_'
            } else {
                c
            }
        })
        .collect();
    let clean = clean.trim().trim_start_matches('.');
    if clean.is_empty() {
        return "document".to_string();
    }
    // Fin gardée (l'extension) ; 255 octets au plus pour un nom de fichier.
    let excess = clean.chars().count().saturating_sub(80);
    clean.chars().skip(excess).collect()
}

fn digest(uri: &str) -> String {
    ring::digest::digest(&ring::digest::SHA256, uri.as_bytes())
        .as_ref()
        .iter()
        .take(12)
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// Type annoncé à Android, qui choisit l'application avec lui (extensions d'`OPENABLE`, `commands.rs`).
pub fn mime(extension: &str) -> &'static str {
    match extension {
        "pdf" => "application/pdf",
        "docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "pptx" => "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "doc" => "application/msword",
        "xls" => "application/vnd.ms-excel",
        "ppt" => "application/vnd.ms-powerpoint",
        "odt" => "application/vnd.oasis.opendocument.text",
        "ods" => "application/vnd.oasis.opendocument.spreadsheet",
        "odp" => "application/vnd.oasis.opendocument.presentation",
        "epub" => "application/epub+zip",
        "rtf" => "application/rtf",
        "txt" => "text/plain",
        "md" => "text/markdown",
        "eml" => "message/rfc822",
        "msg" => "application/vnd.ms-outlook",
        "json" => "application/json",
        "png" => "image/png",
        "jpg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        "mp3" => "audio/mpeg",
        "wav" => "audio/x-wav",
        "mp4" => "video/mp4",
        "zip" => "application/zip",
        _ => "*/*",
    }
}

#[cfg(target_os = "android")]
mod android {
    use std::path::{Path, PathBuf};
    use std::sync::OnceLock;

    use datanuki_core::{err, Error};

    use super::{is_database, Documents};
    use crate::android::call;

    static DOCUMENTS: OnceLock<Documents> = OnceLock::new();

    pub fn init(root: PathBuf) {
        let _ = DOCUMENTS.set(Documents::load(root));
    }

    fn documents() -> Result<&'static Documents, Error> {
        DOCUMENTS
            .get()
            .ok_or_else(|| err!(Task).detail("documents"))
    }

    fn failed(path: &Path) -> impl Fn(String) -> Error + '_ {
        move |e| err!(Io).subject(name(path)).detail(e)
    }

    fn name(path: &Path) -> String {
        path.file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default()
    }

    /// Sélecteur du système : copies de travail des documents choisis (fil bloquant).
    pub fn pick(multiple: bool, extensions: &[String]) -> Result<Vec<PathBuf>, Error> {
        let mode = if multiple { "multiple" } else { "" };
        let picked = call("pick", mode, "").map_err(|e| err!(Io).detail(e))?;
        picked
            .iter()
            .flat_map(|uris| uris.lines())
            .map(|uri| {
                let path = place(uri, extensions)?;
                call("copy-in", uri, &path.to_string_lossy()).map_err(failed(&path))?;
                Ok(path)
            })
            .collect()
    }

    /// « Enregistrer sous » du système : copie de travail du document créé, vide.
    pub fn create(default_name: &str) -> Result<Option<PathBuf>, Error> {
        call("create", default_name, "")
            .map_err(|e| err!(Io).detail(e))?
            .map(|uri| place(&uri, &[]))
            .transpose()
    }

    fn place(uri: &str, extensions: &[String]) -> Result<PathBuf, Error> {
        let name = call("name", uri, "").ok().flatten().unwrap_or_default();
        let database = is_database(&name, extensions.iter().map(String::as_str));
        Ok(documents()?.place(uri, &name, database)?)
    }

    /// Relit le document avant de lire sa copie. Document inaccessible (supprimé, accès retiré,
    /// hors ligne) : la copie reste, avec son dernier contenu.
    pub fn refresh(path: &Path) {
        let Some(uri) = documents().ok().and_then(|d| d.uri(path)) else {
            return;
        };
        let fresh = path.with_extension("relu.tmp");
        match call("copy-in", &uri, &fresh.to_string_lossy()) {
            Ok(_) => {
                let _ = std::fs::rename(&fresh, path);
            }
            Err(e) => {
                let _ = std::fs::remove_file(&fresh);
                log::warn!("document non relu : {e}");
            }
        }
    }

    /// Reporte la copie de travail dans le document.
    pub fn publish(path: &Path) -> Result<(), Error> {
        let Some(uri) = documents()?.uri(path) else {
            return Ok(());
        };
        call("copy-out", &path.to_string_lossy(), &uri).map_err(failed(path))?;
        Ok(())
    }

    /// Remet un export au document choisi, puis supprime la copie.
    pub fn deliver(path: &Path) -> Result<(), Error> {
        publish(path)?;
        documents()?.forget(path)?;
        Ok(())
    }

    /// Date du document (une autre application a pu le changer), sinon celle de la copie.
    pub fn modified(path: &Path) -> Option<i64> {
        documents()
            .ok()
            .and_then(|d| d.uri(path))
            .and_then(|uri| call("modified", &uri, "").ok().flatten())
            .and_then(|date| date.parse().ok())
            .or_else(|| crate::files::modified(path))
    }
}

#[cfg(target_os = "android")]
pub use android::{create, deliver, init, modified, pick, publish, refresh};

#[cfg(not(target_os = "android"))]
mod elsewhere {
    use std::path::Path;

    use datanuki_core::Error;

    pub fn refresh(_: &Path) {}

    pub fn publish(_: &Path) -> Result<(), Error> {
        Ok(())
    }

    pub fn deliver(_: &Path) -> Result<(), Error> {
        Ok(())
    }

    pub fn modified(path: &Path) -> Option<i64> {
        crate::files::modified(path)
    }
}

#[cfg(not(target_os = "android"))]
pub use elsewhere::{deliver, modified, publish, refresh};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn meme_document_meme_copie_sauf_une_base() {
        let root = tempfile::tempdir().unwrap();
        let docs = Documents::load(root.path().join("documents"));
        let uri = "content://com.android.providers.media.documents/document/12";
        let path = docs.place(uri, "requete.sql", false).unwrap();
        assert_eq!(path.file_name().unwrap(), "requete.sql");
        assert_eq!(docs.place(uri, "requete.sql", false).unwrap(), path);
        let other = docs.place("content://autre/12", "requete.sql", false);
        assert_ne!(other.unwrap(), path);
        assert_eq!(docs.uri(&path).as_deref(), Some(uri));
        // Base : importée à part à chaque choix, sans lien vers l'original.
        let first = docs.place(uri, "ventes.dat", true).unwrap();
        assert_ne!(docs.place(uri, "ventes.dat", true).unwrap(), first);
        assert_eq!(docs.uri(&first), None);
        assert!(is_database("ventes.SQLite", [].into_iter()));
        assert!(is_database("ventes.dat", ["db", "sqlite"].into_iter()));
        assert!(!is_database("ventes.csv", ["csv", "*"].into_iter()));
    }

    #[test]
    fn liens_gardes_et_export_oublie() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("documents");
        let path = Documents::load(dir.clone())
            .place("content://x/1", "export.csv", false)
            .unwrap();
        std::fs::write(&path, "a;b").unwrap();
        let again = Documents::load(dir.clone());
        assert_eq!(again.uri(&path).as_deref(), Some("content://x/1"));
        again.forget(&path).unwrap();
        assert!(!path.exists());
        assert_eq!(Documents::load(dir).uri(&path), None);
        // Un fichier qui n'est pas une copie de travail n'est jamais supprimé.
        let other = root.path().join("autre.csv");
        std::fs::write(&other, "x").unwrap();
        again.forget(&other).unwrap();
        assert!(other.exists());
    }

    #[test]
    fn type_android_pour_chaque_fichier_ouvrable() {
        assert!(crate::commands::OPENABLE.iter().all(|e| mime(e) != "*/*"));
        assert_eq!(mime("exe"), "*/*");
    }

    #[test]
    fn nom_d_une_autre_application_sans_danger() {
        assert_eq!(safe_name("ventes été.csv"), "ventes été.csv");
        assert_eq!(safe_name("../../connections.json"), "_.._connections.json");
        assert_eq!(safe_name("a/b\\c\n.sql"), "a_b_c_.sql");
        assert_eq!(safe_name("..."), "document");
        assert_eq!(safe_name(""), "document");
        let long = safe_name(&format!("{}.sql", "é".repeat(300)));
        assert!(long.len() <= 255 && long.ends_with(".sql"));
    }
}
