//! Schéma sous forme de fichiers : un dossier (en pratique dans un dépôt Git) avec
//! `datanuki-schema.json`, la structure lisible par la machine (tables, colonnes, index,
//! clés…), et un fichier `.sql` par objet, rangé dans le sous-dossier de sa sorte
//! (`tables/`, `views/`, `packages/`…), plus les données de référence choisies (`data/`, un
//! `.json` par table : `src/lib/referenceData.ts`). L'interface prépare les fichiers
//! (`src/lib/schemaFiles.ts`) ; le moteur les écrit, sans toucher aux fichiers qui n'ont pas
//! changé, retire ceux des objets disparus d'un export précédent, et relit le tout pour une
//! comparaison.

use std::collections::{BTreeMap, HashSet};
use std::path::{Component, Path, PathBuf};

use datanuki_core::{err, Error};
use serde::{Deserialize, Serialize};

use crate::files::{self, FileEncoding};

/// Structure du schéma, à la racine du dossier.
pub const MANIFEST: &str = "datanuki-schema.json";

/// Sous-dossiers gérés, un par sorte d'objet (miroir de `KIND_FOLDERS`,
/// `src/lib/schemaFiles.ts`) : les seuls où un fichier est écrit, lu ou retiré.
pub const FOLDERS: [&str; 12] = [
    "tables",
    "views",
    "materialized-views",
    "functions",
    "procedures",
    "packages",
    "triggers",
    "sequences",
    "types",
    "synonyms",
    "events",
    DATA_FOLDER,
];

/// Données de référence (miroir de `DATA_FOLDER`, `src/lib/schemaFiles.ts`) : des `.json`.
pub const DATA_FOLDER: &str = "data";

/// Extension des fichiers d'un sous-dossier géré.
fn extension(folder: &str) -> &'static str {
    if folder == DATA_FOLDER {
        ".json"
    } else {
        ".sql"
    }
}

/// Fichiers lus au plus, et taille au plus d'un fichier (un dossier mal choisi ne fige rien).
const MAX_FILES: usize = 50_000;
const MAX_SIZE: u64 = 8 * 1024 * 1024;
const MAX_MANIFEST: u64 = 256 * 1024 * 1024;

/// Fichier à écrire : chemin relatif (`tables/CLIENTS.sql`, séparateur `/`) et contenu.
#[derive(Debug, Clone, Deserialize)]
pub struct SchemaFile {
    pub path: String,
    pub text: String,
}

/// Bilan d'un export.
#[derive(Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteSummary {
    /// Fichiers créés ou modifiés.
    pub written: usize,
    /// Fichiers déjà identiques.
    pub unchanged: usize,
    /// Fichiers d'objets disparus, retirés.
    pub removed: usize,
}

/// Dossier relu : `datanuki-schema.json`, les `.sql` des sous-dossiers gérés et les `.json`
/// de `data/` (chemin
/// relatif → texte, fins de ligne `\n` : Git peut les avoir changées sous Windows).
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SchemaFolder {
    pub manifest: String,
    pub files: BTreeMap<String, String>,
}

fn refused(path: &str) -> Error {
    err!(SchemaFolder).subject(path.to_string())
}

/// Chemin relatif accepté : le manifeste, ou `<sous-dossier géré>/<nom>.sql` (`.json` pour
/// `data/`), sans `..`,
/// sans racine ni lecteur, sans `\`.
fn relative_path(path: &str) -> Result<PathBuf, Error> {
    if path == MANIFEST {
        return Ok(PathBuf::from(MANIFEST));
    }
    let parts: Vec<&str> = path.split('/').collect();
    let [folder, name] = parts[..] else {
        return Err(refused(path));
    };
    let name_ok = !name.is_empty()
        && !name.starts_with('.')
        && !name.contains(['\\', ':', '\0'])
        && name.to_ascii_lowercase().ends_with(extension(folder))
        && Path::new(name)
            .components()
            .all(|c| matches!(c, Component::Normal(_)));
    if FOLDERS.contains(&folder) && name_ok {
        Ok(Path::new(folder).join(name))
    } else {
        Err(refused(path))
    }
}

/// Sous-dossier géré, créé au besoin ; jamais un lien symbolique (l'écriture sortirait du
/// dossier choisi).
fn managed_dir(dir: &Path, folder: &str) -> Result<PathBuf, Error> {
    let path = dir.join(folder);
    match std::fs::symlink_metadata(&path) {
        Ok(meta) if meta.is_dir() => Ok(path),
        Ok(_) => Err(refused(folder)),
        Err(_) => {
            std::fs::create_dir(&path)?;
            Ok(path)
        }
    }
}

/// Écrit les fichiers dans `dir` (tous les chemins vérifiés avant la première écriture).
/// Un dossier qui a déjà son manifeste (export précédent) perd les `.sql` des objets
/// disparus, dans les sous-dossiers gérés seulement.
pub fn write(dir: &Path, files: &[SchemaFile]) -> Result<WriteSummary, Error> {
    if !dir.is_dir() {
        return Err(err!(FileNotFound).subject(dir.display().to_string()));
    }
    let planned = files
        .iter()
        .map(|f| relative_path(&f.path).map(|p| (p, f)))
        .collect::<Result<Vec<_>, _>>()?;
    let previous = dir.join(MANIFEST).is_file();
    let mut summary = WriteSummary::default();
    let mut kept: HashSet<String> = HashSet::new();
    for (relative, file) in planned {
        let target = match relative.parent().and_then(|p| p.to_str()) {
            Some(folder) if !folder.is_empty() => {
                let name = relative.file_name().unwrap_or_default();
                managed_dir(dir, folder)?.join(name)
            }
            _ => dir.join(&relative),
        };
        kept.insert(file.path.to_lowercase());
        let same = std::fs::symlink_metadata(&target).is_ok_and(|m| m.is_file())
            && std::fs::read(&target).is_ok_and(|bytes| bytes == file.text.as_bytes());
        if same {
            summary.unchanged += 1;
        } else {
            files::write(&target, &file.text, FileEncoding::Utf8)?;
            summary.written += 1;
        }
    }
    if previous {
        for folder in FOLDERS {
            let path = dir.join(folder);
            let Ok(meta) = std::fs::symlink_metadata(&path) else {
                continue;
            };
            if !meta.is_dir() {
                continue;
            }
            for (name, entry) in entries(&path, extension(folder)) {
                if !kept.contains(&format!("{folder}/{name}").to_lowercase()) {
                    std::fs::remove_file(entry)?;
                    summary.removed += 1;
                }
            }
            // Sous-dossier vidé : retiré (échec ignoré s'il contient autre chose).
            let _ = std::fs::remove_dir(&path);
        }
    }
    Ok(summary)
}

/// Fichiers d'un sous-dossier portant l'extension (fichiers ordinaires, ni cachés ni liens).
fn entries(dir: &Path, extension: &str) -> Vec<(String, PathBuf)> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    entries
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_file()))
        .filter_map(|e| {
            let name = e.file_name().to_str()?.to_string();
            (!name.starts_with('.') && name.to_ascii_lowercase().ends_with(extension))
                .then(|| (name, e.path()))
        })
        .collect()
}

/// Relit un dossier exporté.
pub fn read(dir: &Path) -> Result<SchemaFolder, Error> {
    let manifest_path = dir.join(MANIFEST);
    let meta = std::fs::symlink_metadata(&manifest_path)
        .map_err(|_| refused(&dir.display().to_string()))?;
    if !meta.is_file() || meta.len() > MAX_MANIFEST {
        return Err(refused(&dir.display().to_string()));
    }
    let manifest =
        std::fs::read_to_string(&manifest_path).map_err(|_| refused(&dir.display().to_string()))?;
    let mut out = BTreeMap::new();
    'folders: for folder in FOLDERS {
        let path = dir.join(folder);
        if !std::fs::symlink_metadata(&path).is_ok_and(|m| m.is_dir()) {
            continue;
        }
        for (name, entry) in entries(&path, extension(folder)) {
            if out.len() >= MAX_FILES {
                break 'folders;
            }
            if !std::fs::metadata(&entry).is_ok_and(|m| m.len() <= MAX_SIZE) {
                continue;
            }
            if let Ok(file) = files::read(&entry) {
                out.insert(format!("{folder}/{name}"), file.text.replace("\r\n", "\n"));
            }
        }
    }
    Ok(SchemaFolder {
        manifest: manifest.replace("\r\n", "\n"),
        files: out,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file(path: &str, text: &str) -> SchemaFile {
        SchemaFile {
            path: path.into(),
            text: text.into(),
        }
    }

    fn temp() -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "datanuki-schema-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn paths_are_checked() {
        assert!(relative_path(MANIFEST).is_ok());
        assert!(relative_path("tables/CLIENTS.sql").is_ok());
        assert!(relative_path("data/PAYS.json").is_ok());
        assert!(relative_path("packages/PKG_PAIE.SQL").is_ok());
        for bad in [
            "../x.sql",
            "tables/../../x.sql",
            "tables/x.txt",
            "other/x.sql",
            "/etc/x.sql",
            "tables/a/b.sql",
            "tables/.x.sql",
            "tables/a\\b.sql",
            "C:/x.sql",
            "tables/",
            "x.sql",
            "data/PAYS.sql",
            "tables/PAYS.json",
        ] {
            let e = relative_path(bad).unwrap_err();
            assert_eq!(e.code, datanuki_core::ErrorCode::SchemaFolder, "{bad}");
        }
    }

    #[test]
    fn writes_only_changes_then_prunes_and_reads_back() {
        let dir = temp();
        let first = vec![
            file(MANIFEST, "{}\n"),
            file("tables/A.sql", "CREATE TABLE A (id int);\n"),
            file("views/V.sql", "CREATE VIEW V AS SELECT 1;\n"),
            file("data/A.json", "{}\n"),
        ];
        assert_eq!(
            write(&dir, &first).unwrap(),
            WriteSummary {
                written: 4,
                unchanged: 0,
                removed: 0
            }
        );
        // Fichier d'un autre outil dans un sous-dossier géré : gardé tant qu'il n'est pas un .sql.
        std::fs::write(dir.join("tables/README.md"), "notes").unwrap();
        let second = vec![
            file(MANIFEST, "{}\n"),
            file("tables/A.sql", "CREATE TABLE A (id bigint);\n"),
            file("data/A.json", "{\"rows\": []}\n"),
        ];
        assert_eq!(
            write(&dir, &second).unwrap(),
            WriteSummary {
                written: 2,
                unchanged: 1,
                removed: 1
            }
        );
        assert!(!dir.join("views").exists());
        assert!(dir.join("tables/README.md").exists());
        std::fs::write(
            dir.join("tables/A.sql"),
            "CREATE TABLE A\r\n(id bigint);\r\n",
        )
        .unwrap();
        let read = read(&dir).unwrap();
        assert_eq!(read.manifest, "{}\n");
        assert_eq!(
            read.files.get("tables/A.sql").map(String::as_str),
            Some("CREATE TABLE A\n(id bigint);\n")
        );
        assert_eq!(
            read.files.get("data/A.json").map(String::as_str),
            Some("{\"rows\": []}\n")
        );
        assert_eq!(read.files.len(), 2);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn first_export_never_prunes() {
        let dir = temp();
        std::fs::create_dir(dir.join("tables")).unwrap();
        std::fs::write(dir.join("tables/mine.sql"), "-- à moi").unwrap();
        let summary = write(&dir, &[file(MANIFEST, "{}")]).unwrap();
        assert_eq!(summary.removed, 0);
        assert!(dir.join("tables/mine.sql").exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_bad_path_writes_nothing() {
        let dir = temp();
        let files = [file(MANIFEST, "{}"), file("../evil.sql", "x")];
        assert!(write(&dir, &files).is_err());
        assert!(!dir.join(MANIFEST).exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn missing_manifest_is_refused() {
        let dir = temp();
        let e = read(&dir).unwrap_err();
        assert_eq!(e.code, datanuki_core::ErrorCode::SchemaFolder);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn symlinked_folder_is_refused() {
        let dir = temp();
        let outside = temp();
        std::os::unix::fs::symlink(&outside, dir.join("tables")).unwrap();
        assert!(write(&dir, &[file("tables/A.sql", "x")]).is_err());
        assert!(!outside.join("A.sql").exists());
        std::fs::remove_dir_all(&dir).unwrap();
        std::fs::remove_dir_all(&outside).unwrap();
    }
}
