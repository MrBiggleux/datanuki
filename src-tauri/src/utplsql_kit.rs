//! utPLSQL à installer (panneau Tests › « Préparer les tests… ») : dernière version téléchargée
//! depuis GitHub (somme SHA-256 publiée avec elle vérifiée), ou archive / dossier choisis sur le
//! poste (environnement fermé). Le tout est recopié dans le cache de Datanuki : les scripts
//! d'installation y écrivent leurs fichiers (`params.sql.tmp`, `install.log`) sans toucher au
//! dossier d'origine, parfois en lecture seule (partage réseau). L'installation elle-même est
//! jouée par l'interface (`install_headless.sql`, exécuteur SQL*Plus de `lib/actions.ts`).

use std::io::{Cursor, Read};
use std::path::{Path, PathBuf};
use std::time::Duration;

use datanuki_core::{err, Error};
use serde::Serialize;

/// Archive de la dernière version publiée (GitHub redirige vers le fichier de la version).
const LATEST: &str = "https://github.com/utPLSQL/utPLSQL/releases/latest/download/utPLSQL.zip";
/// Taille au plus de l'archive (une version fait quelques mégaoctets).
const MAX_ARCHIVE: u64 = 64 * 1024 * 1024;
/// Taille et nombre de fichiers au plus une fois décompressée.
const MAX_EXTRACTED: u64 = 256 * 1024 * 1024;
const MAX_FILES: usize = 20_000;

/// Sources d'utPLSQL prêtes à installer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UtplsqlSource {
    /// Dossier `source` (celui de `install_headless.sql`), dans le cache de Datanuki.
    pub dir: String,
    /// Version des sources (`v3.1.14.4278`), lue dans `core/ut_utils.pks`.
    pub version: Option<String>,
}

/// Dernière version publiée sur GitHub, sa somme SHA-256 vérifiée.
pub async fn download(cache: &Path) -> Result<UtplsqlSource, Error> {
    crate::ai::install_tls();
    let client = datanuki_core::drivers::tls::http_client()
        .user_agent(concat!("Datanuki/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(20))
        .timeout(Duration::from_secs(300))
        .build()
        .unwrap_or_default();
    let archive = fetch(&client, LATEST).await?;
    let sums = fetch(&client, &format!("{LATEST}.sha256")).await?;
    verify(&archive, &String::from_utf8_lossy(&sums))?;
    unpack(cache, &archive)
}

async fn fetch(client: &reqwest::Client, url: &str) -> Result<Vec<u8>, Error> {
    let failed = |detail: String| err!(UtplsqlDownload).subject("github.com").detail(detail);
    let response = client
        .get(url)
        .send()
        .await
        .map_err(|e| failed(e.to_string()))?;
    if !response.status().is_success() {
        return Err(failed(format!("{url} : {}", response.status())));
    }
    if response
        .content_length()
        .is_some_and(|len| len > MAX_ARCHIVE)
    {
        return Err(failed(format!("{url} : archive trop grande")));
    }
    let bytes = response.bytes().await.map_err(|e| failed(e.to_string()))?;
    if bytes.len() as u64 > MAX_ARCHIVE {
        return Err(failed(format!("{url} : archive trop grande")));
    }
    Ok(bytes.to_vec())
}

/// Somme publiée (`SHA256 (utPLSQL.zip) = 4f…`, ou `4f…  utPLSQL.zip`) comparée à l'archive.
fn verify(archive: &[u8], sums: &str) -> Result<(), Error> {
    let expected = sums
        .split(|c: char| !c.is_ascii_hexdigit())
        .find(|word| word.len() == 64)
        .ok_or_else(|| err!(UtplsqlChecksum))?;
    let digest = ring::digest::digest(&ring::digest::SHA256, archive);
    let actual: String = digest.as_ref().iter().map(|b| format!("{b:02x}")).collect();
    if actual.eq_ignore_ascii_case(expected) {
        Ok(())
    } else {
        Err(err!(UtplsqlChecksum))
    }
}

/// Archive (`utPLSQL.zip`) ou dossier choisis sur le poste, recopiés dans le cache.
pub fn open(cache: &Path, path: &Path) -> Result<UtplsqlSource, Error> {
    let not_found = || err!(UtplsqlNotFound).subject(path.display().to_string());
    let meta = std::fs::metadata(path).map_err(|_| not_found())?;
    if meta.is_dir() {
        let root = fresh(cache)?;
        let mut budget = Budget::default();
        copy_dir(path, &root, &mut budget)?;
        return ready(&root).ok_or_else(not_found);
    }
    if meta.len() > MAX_ARCHIVE {
        return Err(not_found());
    }
    let bytes = std::fs::read(path)?;
    unpack(cache, &bytes).map_err(|e| match e.code {
        datanuki_core::ErrorCode::UtplsqlNotFound => not_found(),
        _ => e,
    })
}

/// Archive décompressée dans un dossier neuf du cache (chemins hors de ce dossier ignorés).
fn unpack(cache: &Path, bytes: &[u8]) -> Result<UtplsqlSource, Error> {
    let not_found = || err!(UtplsqlNotFound).subject("utPLSQL.zip");
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| not_found())?;
    let root = fresh(cache)?;
    let mut budget = Budget::default();
    for index in 0..zip.len() {
        let mut entry = zip.by_index(index).map_err(|_| not_found())?;
        // Chemin sûr seulement (ni `..`, ni chemin absolu) : jamais d'écriture hors du dossier.
        let Some(relative) = entry.enclosed_name() else {
            continue;
        };
        let target = root.join(relative);
        if entry.is_dir() {
            std::fs::create_dir_all(&target)?;
            continue;
        }
        if let Some(parent) = target.parent() {
            std::fs::create_dir_all(parent)?;
        }
        // Octets réellement lus (pas la taille annoncée par l'archive), bornés.
        let mut content = Vec::new();
        entry
            .by_ref()
            .take(MAX_EXTRACTED - budget.bytes + 1)
            .read_to_end(&mut content)?;
        budget.add(content.len() as u64)?;
        std::fs::write(&target, content)?;
    }
    ready(&root).ok_or_else(not_found)
}

/// Taille et nombre de fichiers écrits, bornés (archive piégée, dossier immense choisi).
#[derive(Default)]
struct Budget {
    bytes: u64,
    files: usize,
}

impl Budget {
    fn add(&mut self, bytes: u64) -> Result<(), Error> {
        self.bytes += bytes;
        self.files += 1;
        if self.bytes > MAX_EXTRACTED || self.files > MAX_FILES {
            return Err(err!(UtplsqlNotFound).subject("utPLSQL"));
        }
        Ok(())
    }
}

/// Dossier neuf pour une version ; les précédentes sont effacées (une seule à la fois).
fn fresh(cache: &Path) -> Result<PathBuf, Error> {
    let base = cache.join("utplsql");
    if base.exists() {
        let _ = std::fs::remove_dir_all(&base);
    }
    let root = base.join(uuid::Uuid::new_v4().simple().to_string());
    std::fs::create_dir_all(&root)?;
    Ok(root)
}

/// Copie d'un dossier (liens symboliques ignorés : rien ne sort du dossier choisi).
fn copy_dir(from: &Path, to: &Path, budget: &mut Budget) -> Result<(), Error> {
    std::fs::create_dir_all(to)?;
    for entry in std::fs::read_dir(from)? {
        let entry = entry?;
        let kind = entry.file_type()?;
        let target = to.join(entry.file_name());
        if kind.is_dir() {
            copy_dir(&entry.path(), &target, budget)?;
        } else if kind.is_file() {
            budget.add(entry.metadata()?.len())?;
            std::fs::copy(entry.path(), &target)?;
        }
    }
    Ok(())
}

/// Sources trouvées dans `root` : le dossier de `install_headless.sql` (et de `core`), à la
/// racine ou un peu plus bas (`utPLSQL/source` dans l'archive d'une version).
fn ready(root: &Path) -> Option<UtplsqlSource> {
    let dir = find_source(root, 0)?;
    Some(UtplsqlSource {
        version: version(&dir),
        dir: dir.display().to_string(),
    })
}

fn find_source(dir: &Path, depth: usize) -> Option<PathBuf> {
    if dir.join("install_headless.sql").is_file() && dir.join("core").is_dir() {
        return Some(dir.to_path_buf());
    }
    if depth >= 3 {
        return None;
    }
    let mut children: Vec<PathBuf> = std::fs::read_dir(dir)
        .ok()?
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .map(|e| e.path())
        .collect();
    // `source` d'abord (archive d'une version : `utPLSQL/source`).
    children.sort_by_key(|p| p.file_name().is_none_or(|n| n != "source"));
    children
        .iter()
        .find_map(|child| find_source(child, depth + 1))
}

/// `gc_version constant varchar2(50) := 'v3.1.14.4278';` de `core/ut_utils.pks`.
fn version(source: &Path) -> Option<String> {
    let text = std::fs::read_to_string(source.join("core").join("ut_utils.pks")).ok()?;
    let line = text.lines().find(|l| l.contains("gc_version"))?;
    let start = line.find('\'')? + 1;
    let end = start + line[start..].find('\'')?;
    Some(line[start..end].to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    /// Archive d'une version (`utPLSQL/source/…`), avec un fichier piégé hors du dossier.
    fn release_zip() -> Vec<u8> {
        let mut out = Cursor::new(Vec::new());
        let mut zip = zip::ZipWriter::new(&mut out);
        let options = zip::write::SimpleFileOptions::default();
        for (name, text) in [
            ("utPLSQL/readme.md", "utPLSQL"),
            ("utPLSQL/source/install_headless.sql", "@@install.sql\n"),
            (
                "utPLSQL/source/core/ut_utils.pks",
                "  gc_version constant varchar2(50) := 'v3.1.14.4278';\n",
            ),
            ("../evil.sql", "drop user sys"),
        ] {
            zip.start_file(name, options).unwrap();
            zip.write_all(text.as_bytes()).unwrap();
        }
        zip.finish().unwrap();
        out.into_inner()
    }

    #[test]
    fn decompresse_une_version_dans_le_cache() {
        let cache = tempfile::tempdir().unwrap();
        let source = unpack(cache.path(), &release_zip()).unwrap();
        assert!(source.dir.ends_with("source"));
        assert!(Path::new(&source.dir)
            .join("install_headless.sql")
            .is_file());
        assert_eq!(source.version.as_deref(), Some("v3.1.14.4278"));
        // Rien d'écrit hors du dossier de la version.
        assert!(!cache.path().join("evil.sql").exists());
        assert!(!cache.path().join("utplsql").join("evil.sql").exists());
    }

    #[test]
    fn archive_ou_dossier_sans_utplsql() {
        let cache = tempfile::tempdir().unwrap();
        let file = cache.path().join("autre.zip");
        std::fs::write(&file, b"pas une archive").unwrap();
        let error = open(cache.path(), &file).unwrap_err();
        assert_eq!(error.code, datanuki_core::ErrorCode::UtplsqlNotFound);
        let empty = tempfile::tempdir().unwrap();
        assert_eq!(
            open(cache.path(), empty.path()).unwrap_err().code,
            datanuki_core::ErrorCode::UtplsqlNotFound
        );
    }

    #[test]
    fn dossier_choisi_recopie() {
        let cache = tempfile::tempdir().unwrap();
        let chosen = tempfile::tempdir().unwrap();
        let source = chosen.path().join("utPLSQL").join("source");
        std::fs::create_dir_all(source.join("core")).unwrap();
        std::fs::write(source.join("install_headless.sql"), "exit\n").unwrap();
        let found = open(cache.path(), chosen.path()).unwrap();
        // Copie dans le cache : le dossier d'origine reste intact.
        assert!(found.dir.starts_with(&cache.path().display().to_string()));
        assert_eq!(found.version, None);
    }

    #[test]
    fn somme_de_controle() {
        let archive = b"utPLSQL";
        let digest: String = ring::digest::digest(&ring::digest::SHA256, archive)
            .as_ref()
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect();
        assert!(verify(archive, &format!("SHA256 (utPLSQL.zip) = {digest}\n")).is_ok());
        assert!(verify(archive, &format!("{digest}  utPLSQL.zip")).is_ok());
        let wrong = format!("SHA256 (utPLSQL.zip) = {}", "0".repeat(64));
        assert_eq!(
            verify(archive, &wrong).unwrap_err().code,
            datanuki_core::ErrorCode::UtplsqlChecksum
        );
        assert!(verify(archive, "rien").is_err());
    }
}
