//! Fichiers que l'interface peut faire lire ou écrire au moteur. La WebView ne passe jamais
//! un chemin quelconque : une faille (XSS) ne doit pas pouvoir lire `~/.ssh/id_rsa` ou un
//! fichier de mots de passe par `read_sql_file`, `read_import_source`, `preview_data_file`…,
//! ni écrire `~/.bashrc`, un raccourci de démarrage ou un `login.sql` par `write_sql_file`,
//! `write_binary_file` ou un export.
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
//! Écriture (`check_write`) : fichier choisi (sélecteurs, dont « Enregistrer sous » ouvert par
//! le moteur, `pick_save_path`), contenu d'un dossier choisi, voisins d'un EDMX choisi
//! (`.diagram`, modèles T4 `.tt`), sinon script ou sortie de SPOOL (`SCRIPT_EXTENSIONS`,
//! `SPOOL_EXTENSIONS` : rien qui s'exécute en l'ouvrant), jamais `login.sql` / `glogin.sql`
//! (exécutés au démarrage de SQL*Plus et SQLcl). Exports, fichiers binaires et environnement
//! (`check_write_chosen`) : fichier choisi seulement.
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

/// Sorties de SPOOL (`SPOOL resultat.txt`) que l'interface peut écrire sans les avoir fait
/// choisir, comme les scripts.
pub const SPOOL_EXTENSIONS: &[&str] = &["txt", "csv", "tsv", "log", "out", "tmp"];

/// Scripts exécutés d'eux-mêmes au démarrage de SQL*Plus et SQLcl : jamais écrits sans choix.
const AUTORUN: &[&str] = &["login.sql", "glogin.sql"];

/// Voisins d'un EDMX choisi (`Modele.edmx` → `Modele.edmx.diagram`, `Modele.tt`,
/// `Modele.Context.tt`) : diagramme du concepteur et modèles T4.
const EDMX_COMPANIONS: &[&str] = &["diagram", "tt"];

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
    /// Un fichier pas encore créé (« Enregistrer sous ») l'est aussi, dans un dossier existant.
    pub fn grant(&self, path: &Path, kind: Kind) {
        let Ok(path) = std::fs::canonicalize(path).or_else(|_| write_target(path)) else {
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
        if self.granted(&canonical(path)?) {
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

    /// Fichier que l'interface peut écrire (texte : enregistrement, SPOOL, EDMX, code généré).
    pub fn check_write(&self, path: &Path) -> Result<(), Error> {
        let target = write_target(path)?;
        if self.granted(&target) {
            return Ok(());
        }
        let name = file_name(&target);
        let writable = |p: &Path| {
            extension(p).is_some_and(|e| {
                SCRIPT_EXTENSIONS.contains(&e.as_str()) || SPOOL_EXTENSIONS.contains(&e.as_str())
            })
        };
        if !AUTORUN.contains(&name.as_str()) && writable(path) && writable(&target) {
            Ok(())
        } else {
            Err(not_allowed(path))
        }
    }

    /// Fichier choisi par l'utilisateur seulement (exports, fichiers binaires, environnement).
    pub fn check_write_chosen(&self, path: &Path) -> Result<(), Error> {
        if self.granted(&write_target(path)?) {
            Ok(())
        } else {
            Err(not_allowed(path))
        }
    }

    fn granted(&self, real: &Path) -> bool {
        [&self.kept, &self.session]
            .iter()
            .any(|grants| covers(&lock(grants), real))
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
    grants
        .files
        .iter()
        .any(|f| f == real || edmx_companion(f, real))
        || grants.dirs.iter().any(|d| real.starts_with(d))
}

/// `real` est-il un voisin (diagramme, modèle T4) de l'EDMX choisi `edmx` ?
fn edmx_companion(edmx: &Path, real: &Path) -> bool {
    let (Some(stem), Some(ext)) = (edmx.file_stem(), extension(real)) else {
        return false;
    };
    extension(edmx).as_deref() == Some("edmx")
        && real.parent() == edmx.parent()
        && EDMX_COMPANIONS.contains(&ext.as_str())
        && file_name(real).starts_with(&format!("{}.", stem.to_string_lossy().to_lowercase()))
}

/// Fichier réellement écrit : dossier réel (liens résolus) et nom. L'écriture remplace
/// l'entrée elle-même (fichier temporaire renommé, `files.rs`) : un lien n'est pas suivi.
fn write_target(path: &Path) -> Result<PathBuf, Error> {
    let missing = || err!(FileNotFound).subject(path.display().to_string());
    let name = path.file_name().ok_or_else(missing)?;
    let dir = match path.parent() {
        Some(p) if !p.as_os_str().is_empty() => p,
        _ => Path::new("."),
    };
    Ok(std::fs::canonicalize(dir)
        .map_err(|_| missing())?
        .join(name))
}

fn extension(path: &Path) -> Option<String> {
    path.extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .map(|n| n.to_string_lossy().to_lowercase())
        .unwrap_or_default()
}

/// Chemin réel (liens et `..` résolus), sinon `FileNotFound`.
fn canonical(path: &Path) -> Result<PathBuf, Error> {
    std::fs::canonicalize(path).map_err(|_| err!(FileNotFound).subject(path.display().to_string()))
}

fn not_allowed(path: &Path) -> Error {
    err!(FileNotAllowed).subject(path.display().to_string())
}

pub fn is_script(path: &Path) -> bool {
    extension(path).is_some_and(|e| SCRIPT_EXTENSIONS.contains(&e.as_str()))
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
    fn ecritures_choisies_scripts_et_spool() {
        let root = tempfile::tempdir().unwrap();
        let home = root.path().join("home");
        std::fs::create_dir_all(home.join(".config/autostart")).unwrap();
        let access = FileAccess::memory();
        // Rien qui s'exécute ou se lit au démarrage, sans choix de l'utilisateur.
        for path in [
            home.join(".bashrc"),
            home.join(".config/autostart/x.desktop"),
            home.join("run.bat"),
            home.join("login.sql"),
            home.join("GLOGIN.SQL"),
            home.join("rapport.pdf"),
        ] {
            assert!(refused(access.check_write(&path)), "{}", path.display());
        }
        // Scripts et sorties de SPOOL, même pas encore créés.
        for path in [
            home.join("install.sql"),
            home.join("sortie.TXT"),
            home.join("params.sql.tmp"),
        ] {
            assert!(access.check_write(&path).is_ok(), "{}", path.display());
        }
        // Dossier absent : introuvable.
        let missing = access.check_write(&home.join("absent/x.sql")).unwrap_err();
        assert_eq!(missing.code, datanuki_core::ErrorCode::FileNotFound);
        // Exports et binaires : fichier choisi (« Enregistrer sous », pas encore créé).
        let export = home.join("ventes.xlsx");
        assert!(refused(access.check_write_chosen(&export)));
        assert!(refused(access.check_write_chosen(&home.join("sortie.txt"))));
        access.grant(&export, Kind::File);
        assert!(access.check_write_chosen(&export).is_ok());
        // Dossier choisi (code généré, feuilles exportées) : tout ce qu'il contient.
        let code = home.join("Projet");
        std::fs::create_dir_all(&code).unwrap();
        access.grant(&code, Kind::Dir);
        assert!(access.check_write(&code.join("Context.cs")).is_ok());
        assert!(access.check_write_chosen(&code.join("Context.cs")).is_ok());
    }

    #[test]
    fn voisins_d_un_edmx_choisi() {
        let root = tempfile::tempdir().unwrap();
        let edmx = root.path().join("Modele.edmx");
        touch(&edmx);
        let access = FileAccess::memory();
        assert!(refused(access.check_write(&root.path().join("Modele.tt"))));
        access.grant(&edmx, Kind::File);
        for name in ["Modele.tt", "Modele.Context.tt", "Modele.edmx.diagram"] {
            assert!(
                access.check_write(&root.path().join(name)).is_ok(),
                "{name}"
            );
        }
        assert!(refused(access.check_write(&root.path().join("Autre.tt"))));
        assert!(refused(access.check_write(&root.path().join("Modele.bat"))));
    }

    #[cfg(unix)]
    #[test]
    fn lien_vers_un_dossier_resolu() {
        let root = tempfile::tempdir().unwrap();
        let ssh = root.path().join("home/.ssh");
        std::fs::create_dir_all(&ssh).unwrap();
        let link = root.path().join("sorties");
        std::os::unix::fs::symlink(&ssh, &link).unwrap();
        let access = FileAccess::memory();
        // Nom sans extension sûre, même par un détour : refusé.
        assert!(refused(access.check_write(&link.join("authorized_keys"))));
        access.grant(&root.path().join("home"), Kind::Dir);
        // Dossier réel autorisé : le détour mène bien dedans.
        assert!(access.check_write(&link.join("authorized_keys")).is_ok());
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
