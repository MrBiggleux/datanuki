//! Fichiers que l'interface peut faire lire au moteur. La WebView ne passe jamais un chemin
//! quelconque : une faille (XSS) ne doit pas pouvoir lire `~/.ssh/id_rsa` ou un fichier de
//! mots de passe par `read_sql_file`, `read_import_source`, `preview_data_file`…
//!
//! Un fichier est lisible quand l'utilisateur l'a désigné lui-même, ou que le moteur l'a
//! trouvé ou écrit :
//! - choisi dans un sélecteur natif ouvert par le moteur (`pick_files`, `pick_folder` : un
//!   dossier autorise ce qu'il contient), ou glissé sur la fenêtre (`grant_dropped`) ;
//! - trouvé par le moteur (fichiers de connexions des autres outils, `find_import_sources`) ;
//! - écrit par le moteur (`write_sql_file`…) : son contenu vient alors de l'interface ;
//! - script SQL (`SCRIPT_EXTENSIONS`) : `@script` de SQL*Plus, fichiers liés aux feuilles,
//!   bibliothèque d'équipe, EDMX ; ces fichiers sont lus par leur chemin, partout.
//!
//! Les autorisations des fichiers choisis sont gardées (`file-grants.json`) : fichiers
//! récents et feuilles liées se rouvrent après un redémarrage. Ce fichier n'est écrit que par
//! le moteur ; aucune commande ne permet à l'interface d'y ajouter un chemin. Propre au poste
//! (des chemins), il ne part pas avec le transfert d'environnement.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use datanuki_core::{err, Error};
use serde::{Deserialize, Serialize};

/// Extensions des scripts lisibles sans autorisation (SQL, PL/SQL, spool, EDMX).
pub const SCRIPT_EXTENSIONS: &[&str] = &[
    "sql", "pls", "plb", "pks", "pkb", "pck", "prc", "fnc", "trg", "typ", "tps", "tpb", "ddl",
    "lst", "edmx", "diagram",
];

/// Autorisations gardées au plus (les plus anciennes oubliées d'abord).
const MAX_GRANTS: usize = 2000;

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
struct Grants {
    #[serde(default)]
    files: Vec<PathBuf>,
    #[serde(default)]
    dirs: Vec<PathBuf>,
}

/// Fichier ou dossier autorisé.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    File,
    /// Le dossier et tout ce qu'il contient.
    Dir,
}

pub struct FileAccess {
    /// `file-grants.json` ; `None` : rien n'est gardé (tests).
    store: Option<PathBuf>,
    /// Autorisations gardées d'un lancement à l'autre.
    kept: Mutex<Grants>,
    /// Autorisations de ce lancement seulement (fichiers trouvés par le moteur).
    session: Mutex<Grants>,
}

impl FileAccess {
    /// Autorisations gardées ; `fresh` vaut vrai au premier lancement de cette version (pas
    /// encore de fichier), pour reprendre les fichiers des feuilles déjà liées (`seed`).
    pub fn load(store: PathBuf) -> (Self, bool) {
        let text = std::fs::read_to_string(&store).ok();
        let fresh = text.is_none();
        let kept = text
            .and_then(|t| serde_json::from_str(&t).ok())
            .unwrap_or_default();
        (
            Self {
                store: Some(store),
                kept: Mutex::new(kept),
                session: Mutex::default(),
            },
            fresh,
        )
    }

    #[cfg(test)]
    pub fn memory() -> Self {
        Self {
            store: None,
            kept: Mutex::default(),
            session: Mutex::default(),
        }
    }

    /// Autorise un fichier ou un dossier désigné par l'utilisateur (gardé) ; un chemin qui
    /// n'existe pas est ignoré.
    pub fn grant(&self, path: &Path, kind: Kind) {
        let Ok(path) = std::fs::canonicalize(path) else {
            return;
        };
        let mut kept = lock(&self.kept);
        add(&mut kept, path, kind);
        let snapshot = kept.clone();
        drop(kept);
        self.save(&snapshot);
    }

    /// Autorise un fichier pour ce lancement seulement (trouvé par le moteur).
    pub fn grant_for_session(&self, path: &Path, kind: Kind) {
        if let Ok(path) = std::fs::canonicalize(path) {
            add(&mut lock(&self.session), path, kind);
        }
    }

    /// Chemin autorisé (fichier ou contenu d'un dossier autorisés), sinon `FileNotAllowed`.
    pub fn check(&self, path: &Path) -> Result<(), Error> {
        let real = canonical(path)?;
        if [&self.kept, &self.session]
            .iter()
            .any(|grants| covers(&lock(grants), &real))
        {
            Ok(())
        } else {
            Err(not_allowed(path))
        }
    }

    /// Script SQL (`SCRIPT_EXTENSIONS`, vérifiée sur le fichier réel : un lien `x.sql` vers un
    /// autre fichier ne passe pas), sinon fichier autorisé.
    pub fn check_script(&self, path: &Path) -> Result<(), Error> {
        let real = canonical(path)?;
        if is_script(path) && is_script(&real) {
            return Ok(());
        }
        self.check(path)
    }

    /// Premier lancement : les fichiers des feuilles liées de `workspace.json` (choisis
    /// avant que les lectures soient limitées) restent lisibles.
    pub fn seed(&self, workspace: &str) {
        let Ok(json) = serde_json::from_str::<serde_json::Value>(workspace) else {
            return;
        };
        let mut paths = Vec::new();
        linked_files(&json, &mut paths);
        for path in paths {
            self.grant(Path::new(&path), Kind::File);
        }
    }

    fn save(&self, grants: &Grants) {
        let Some(store) = &self.store else { return };
        let result = (|| -> std::io::Result<()> {
            if let Some(dir) = store.parent() {
                std::fs::create_dir_all(dir)?;
            }
            let tmp = store.with_extension("json.tmp");
            std::fs::write(&tmp, serde_json::to_string(grants)?)?;
            std::fs::rename(&tmp, store)
        })();
        if let Err(e) = result {
            log::warn!("file grants not saved: {e}");
        }
    }
}

fn lock(grants: &Mutex<Grants>) -> std::sync::MutexGuard<'_, Grants> {
    grants
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// Ajout en fin de liste (le plus récent), sans doublon, liste bornée.
fn add(grants: &mut Grants, path: PathBuf, kind: Kind) {
    let list = match kind {
        Kind::File => &mut grants.files,
        Kind::Dir => &mut grants.dirs,
    };
    list.retain(|p| p != &path);
    list.push(path);
    if list.len() > MAX_GRANTS {
        let excess = list.len() - MAX_GRANTS;
        list.drain(..excess);
    }
}

fn covers(grants: &Grants, real: &Path) -> bool {
    grants.files.iter().any(|f| f == real) || grants.dirs.iter().any(|d| real.starts_with(d))
}

/// Chemin réel (liens et `..` résolus), sinon `FileNotFound`.
fn canonical(path: &Path) -> Result<PathBuf, Error> {
    std::fs::canonicalize(path).map_err(|_| err!(FileNotFound).subject(path.display().to_string()))
}

fn not_allowed(path: &Path) -> Error {
    err!(FileNotAllowed).subject(path.display().to_string())
}

pub fn is_script(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| SCRIPT_EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()))
}

/// Chemins des objets `"file": { "path": … }` (feuilles liées à un fichier) d'un JSON.
fn linked_files(value: &serde_json::Value, out: &mut Vec<String>) {
    match value {
        serde_json::Value::Object(map) => {
            if let Some(path) = map
                .get("file")
                .and_then(|f| f.get("path"))
                .and_then(serde_json::Value::as_str)
            {
                out.push(path.to_string());
            }
            for v in map.values() {
                linked_files(v, out);
            }
        }
        serde_json::Value::Array(items) => items.iter().for_each(|v| linked_files(v, out)),
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn touch(path: &Path) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, "x").unwrap();
    }

    fn refused(result: Result<(), Error>) -> bool {
        matches!(result, Err(e) if e.code == datanuki_core::ErrorCode::FileNotAllowed)
    }

    #[test]
    fn fichier_lisible_seulement_s_il_est_autorise() {
        let root = tempfile::tempdir().unwrap();
        let secret = root.path().join("home/.ssh/id_rsa");
        let chosen = root.path().join("home/export.csv");
        touch(&secret);
        touch(&chosen);
        let access = FileAccess::memory();
        assert!(refused(access.check(&secret)));
        assert!(refused(access.check(&chosen)));
        access.grant(&chosen, Kind::File);
        assert!(access.check(&chosen).is_ok());
        // Détour par `..` : même fichier réel, toujours refusé pour l'autre.
        let detour = root.path().join("home/.ssh/../.ssh/id_rsa");
        assert!(refused(access.check(&detour)));
        // Fichier absent : introuvable, pas « non autorisé ».
        let missing = access.check(&root.path().join("absent.csv")).unwrap_err();
        assert_eq!(missing.code, datanuki_core::ErrorCode::FileNotFound);
    }

    #[test]
    fn dossier_autorise_et_fichiers_du_lancement() {
        let root = tempfile::tempdir().unwrap();
        let kit = root.path().join("utplsql/source");
        let inside = kit.join("core/ut_utils.pks.tmp");
        let outside = root.path().join("utplsql/other.txt");
        touch(&inside);
        touch(&outside);
        let access = FileAccess::memory();
        access.grant(&kit, Kind::Dir);
        assert!(access.check(&inside).is_ok());
        assert!(refused(access.check(&outside)));
        access.grant_for_session(&outside, Kind::File);
        assert!(access.check(&outside).is_ok());
    }

    #[test]
    fn scripts_lisibles_partout_mais_pas_un_lien_deguise() {
        let root = tempfile::tempdir().unwrap();
        let script = root.path().join("scripts/install.SQL");
        let secret = root.path().join("home/.pgpass");
        touch(&script);
        touch(&secret);
        let access = FileAccess::memory();
        assert!(access.check_script(&script).is_ok());
        assert!(refused(access.check_script(&secret)));
        #[cfg(unix)]
        {
            let disguised = root.path().join("scripts/innocent.sql");
            std::os::unix::fs::symlink(&secret, &disguised).unwrap();
            assert!(refused(access.check_script(&disguised)));
        }
    }

    #[test]
    fn autorisations_gardees_et_reprises_de_workspace() {
        let root = tempfile::tempdir().unwrap();
        let store = root.path().join("config/file-grants.json");
        let notes = root.path().join("notes.txt");
        let linked = root.path().join("projet/requete.txt");
        touch(&notes);
        touch(&linked);
        let (access, fresh) = FileAccess::load(store.clone());
        assert!(fresh);
        access.grant(&notes, Kind::File);
        let workspace = serde_json::json!({
            "tabs": [{ "sheets": [
                { "id": "a", "file": { "path": linked.display().to_string(), "name": "requete.txt" } },
                { "id": "b", "sql": "select 1" }
            ]}]
        });
        access.seed(&workspace.to_string());
        let (again, fresh) = FileAccess::load(store);
        assert!(!fresh);
        assert!(again.check(&notes).is_ok());
        assert!(again.check(&linked).is_ok());
    }

    #[test]
    fn liste_bornee_sans_doublon() {
        let mut grants = Grants::default();
        for i in 0..MAX_GRANTS + 5 {
            add(&mut grants, PathBuf::from(format!("/f{i}")), Kind::File);
        }
        add(&mut grants, PathBuf::from("/f10"), Kind::File);
        assert_eq!(grants.files.len(), MAX_GRANTS);
        assert_eq!(grants.files.last(), Some(&PathBuf::from("/f10")));
        assert_eq!(grants.files.first(), Some(&PathBuf::from("/f5")));
    }
}
