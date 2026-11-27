//! Oracle sans installation préalable (#14) : Instant Client « Basic Light » téléchargé à la
//! demande depuis le site d'Oracle (version épinglée, taille et somme SHA-256 publiées par
//! Oracle vérifiées), ou une archive .zip choisie sur le poste (réseau fermé, proxy), puis
//! décompressé dans le dossier des données de Datanuki. Rien n'est redistribué avec
//! l'application : l'utilisateur récupère le client lui-même, auprès d'Oracle. Le pilote reste
//! ODPI-C (toutes les fonctions : CQN, AQ, débogueur) ; voir docs/ORACLE_CLIENT.md.

use std::fs::File;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

use datanuki_core::{err, Error};
use serde::Serialize;

/// Archive d'Instant Client pour un système et un processeur.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ClientPackage {
    pub os: &'static str,
    pub arch: &'static str,
    pub url: &'static str,
    pub size: u64,
    pub sha256: &'static str,
}

/// Instant Client 23.26.4 Basic Light (anglais seul, le plus léger), tels que publiés sur les
/// pages de téléchargement d'Oracle (taille et SHA-256 relevés le 27/11/2026). macOS : image
/// disque (.dmg), installation manuelle.
pub const PACKAGES: &[ClientPackage] = &[
    ClientPackage {
        os: "linux",
        arch: "x86_64",
        url: "https://download.oracle.com/otn_software/linux/instantclient/2326400/instantclient-basiclite-linux.x64-23.26.4.0.0.zip",
        size: 76_612_271,
        sha256: "d049e593bba0041feb15c14ea894e2f1a437377462b99d9bdb6b7ab30b2dd660",
    },
    ClientPackage {
        os: "linux",
        arch: "aarch64",
        url: "https://download.oracle.com/otn_software/linux/instantclient/2326400/instantclient-basiclite-linux.arm64-23.26.4.0.0.zip",
        size: 68_005_804,
        sha256: "61d55b028e9ba5792fbf497e9bcb8f2f14116ed81fc7a8625afc3dd5d0f28c27",
    },
    ClientPackage {
        os: "windows",
        arch: "x86_64",
        url: "https://download.oracle.com/otn_software/nt/instantclient/2326400/instantclient-basiclite-windows.x64-23.26.4.0.0.zip",
        size: 60_406_433,
        sha256: "7586c02a2926f619a0b16a9ae32e85bb3605798aa177155b065fffb48a1ee0b8",
    },
];

/// Archive du poste, s'il y en a une à télécharger.
pub fn package_for(os: &str, arch: &str) -> Option<&'static ClientPackage> {
    PACKAGES.iter().find(|p| p.os == os && p.arch == arch)
}

pub fn current_package() -> Option<&'static ClientPackage> {
    package_for(std::env::consts::OS, std::env::consts::ARCH)
}

/// Taille au plus d'une archive choisie, et une fois décompressée.
const MAX_ARCHIVE: u64 = 512 * 1024 * 1024;
const MAX_EXTRACTED: u64 = 1024 * 1024 * 1024;
const MAX_FILES: usize = 5_000;

/// Client installé : son dossier (pour les réglages) et sa version (nom du dossier).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientInstall {
    pub dir: String,
    pub version: Option<String>,
}

/// Avancement d'un téléchargement (octets reçus, total attendu).
#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub received: u64,
    pub total: u64,
}

fn download_error(detail: impl std::fmt::Display) -> Error {
    err!(OracleClientDownload)
        .subject("download.oracle.com")
        .detail(detail.to_string())
}

fn archive_error(subject: &str, detail: impl std::fmt::Display) -> Error {
    err!(OracleClientArchive)
        .subject(subject)
        .detail(detail.to_string())
}

/// Hexadécimal d'une empreinte.
fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Télécharge l'archive du poste (en flux, dans un fichier), vérifie sa taille et sa somme
/// SHA-256, puis la décompresse dans `root`.
pub async fn download(
    root: &Path,
    on_progress: impl Fn(Progress) + Send,
) -> Result<ClientInstall, Error> {
    let package = current_package().ok_or_else(|| err!(Unsupported).subject("oracle-client"))?;
    crate::ai::install_tls();
    let client = reqwest::Client::builder()
        .user_agent(concat!("Datanuki/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(20))
        .timeout(Duration::from_secs(1800))
        .build()
        .unwrap_or_default();
    std::fs::create_dir_all(root)?;
    let part = root.join("instantclient.zip.part");
    let mut file = File::create(&part)?;
    let mut digest = ring::digest::Context::new(&ring::digest::SHA256);
    let mut response = client
        .get(package.url)
        .send()
        .await
        .map_err(download_error)?;
    if !response.status().is_success() {
        return Err(download_error(response.status()));
    }
    let mut received = 0u64;
    while let Some(chunk) = response.chunk().await.map_err(download_error)? {
        received += chunk.len() as u64;
        if received > package.size {
            return Err(archive_error(package.url, "taille inattendue"));
        }
        digest.update(&chunk);
        file.write_all(&chunk)?;
        on_progress(Progress {
            received,
            total: package.size,
        });
    }
    file.flush()?;
    drop(file);
    let sum = hex(digest.finish().as_ref());
    if received != package.size || sum != package.sha256 {
        let _ = std::fs::remove_file(&part);
        return Err(archive_error(
            package.url,
            format!("taille {received}, SHA-256 {sum}"),
        ));
    }
    let installed = unpack(root, &part);
    let _ = std::fs::remove_file(&part);
    installed
}

/// Archive .zip choisie sur le poste (sans somme à vérifier : elle doit contenir le client).
pub fn install_zip(root: &Path, archive: &Path) -> Result<ClientInstall, Error> {
    let size = std::fs::metadata(archive)?.len();
    if size > MAX_ARCHIVE {
        return Err(archive_error(
            &archive.to_string_lossy(),
            "archive trop grande",
        ));
    }
    unpack(root, archive)
}

/// Bibliothèque principale d'un client, pour reconnaître une archive d'Instant Client.
fn is_client_library(name: &str) -> bool {
    let file = name.rsplit('/').next().unwrap_or(name);
    file == "oci.dll" || file.starts_with("libclntsh.") || file.starts_with("libclntsh.so")
}

/// Décompresse l'archive dans `root` (dossier `instantclient_xx_y` remplacé), liens
/// symboliques et droits d'exécution compris (Linux : `libclntsh.so` est un lien).
fn unpack(root: &Path, archive: &Path) -> Result<ClientInstall, Error> {
    let subject = archive.to_string_lossy().to_string();
    let mut zip =
        zip::ZipArchive::new(File::open(archive)?).map_err(|e| archive_error(&subject, e))?;
    if zip.len() > MAX_FILES {
        return Err(archive_error(&subject, "trop de fichiers"));
    }
    let names: Vec<String> = zip
        .file_names()
        .filter_map(|n| n.ok().map(|n| n.to_string()))
        .collect();
    if !names.iter().any(|n| is_client_library(n)) {
        return Err(archive_error(
            &subject,
            "pas d'Instant Client dans l'archive",
        ));
    }
    // Dossier de tête (`instantclient_23_26/`), sinon les fichiers vont dans `instantclient`.
    let top = names
        .iter()
        .filter_map(|n| n.split('/').next())
        .find(|d| d.starts_with("instantclient"))
        .unwrap_or("instantclient")
        .to_string();
    let target = root.join(&top);
    if target.exists() {
        std::fs::remove_dir_all(&target)?;
    }
    let mut total = 0u64;
    for i in 0..zip.len() {
        let mut entry = zip.by_index(i).map_err(|e| archive_error(&subject, e))?;
        // Chemin sûr seulement (pas de `..` ni de chemin absolu).
        let Some(relative) = entry.enclosed_name() else {
            continue;
        };
        let path = if relative.starts_with(&top) {
            root.join(&relative)
        } else {
            target.join(&relative)
        };
        if entry.is_dir() {
            std::fs::create_dir_all(&path)?;
            continue;
        }
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        total += entry.size();
        if total > MAX_EXTRACTED {
            return Err(archive_error(
                &subject,
                "archive trop grande une fois décompressée",
            ));
        }
        if entry.is_symlink() {
            let mut link = String::new();
            entry.read_to_string(&mut link)?;
            write_link(&link, &path)?;
            continue;
        }
        let mut out = File::create(&path)?;
        std::io::copy(&mut entry, &mut out)?;
        set_mode(&path, entry.unix_mode());
    }
    link_libaio(&target);
    Ok(ClientInstall {
        dir: target.to_string_lossy().to_string(),
        version: version_of(&top),
    })
}

/// Linux, Ubuntu 24.04 et suivantes : seule `libaio.so.1t64` est installée ; un lien
/// `libaio.so.1` dans le dossier du client suffit (l'application s'y relance avec ce dossier
/// dans `LD_LIBRARY_PATH`), sans droits d'administrateur.
#[cfg(target_os = "linux")]
fn link_libaio(target: &Path) {
    let libaio = crate::prerequisites::linux_libaio();
    if let (false, Some(t64)) = (libaio.found, libaio.t64_only) {
        let _ = std::os::unix::fs::symlink(t64, target.join("libaio.so.1"));
    }
}

#[cfg(not(target_os = "linux"))]
fn link_libaio(_target: &Path) {}

#[cfg(unix)]
fn write_link(link: &str, path: &Path) -> std::io::Result<()> {
    // Lien vers un voisin seulement (`libclntsh.so -> libclntsh.so.23.1`).
    let name = Path::new(link)
        .file_name()
        .map(PathBuf::from)
        .unwrap_or_default();
    std::os::unix::fs::symlink(name, path)
}

#[cfg(not(unix))]
fn write_link(_link: &str, _path: &Path) -> std::io::Result<()> {
    Ok(())
}

#[cfg(unix)]
fn set_mode(path: &Path, mode: Option<u32>) {
    use std::os::unix::fs::PermissionsExt;
    if let Some(mode) = mode {
        let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode & 0o755));
    }
}

#[cfg(not(unix))]
fn set_mode(_path: &Path, _mode: Option<u32>) {}

/// Version lue dans le nom du dossier (`instantclient_23_26` → `23.26`).
fn version_of(dir: &str) -> Option<String> {
    let rest = dir.strip_prefix("instantclient_")?;
    let parts: Vec<&str> = rest.split('_').collect();
    parts
        .iter()
        .all(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_digit()))
        .then(|| parts.join("."))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn archive_par_systeme() {
        assert_eq!(package_for("linux", "x86_64").unwrap().size, 76_612_271);
        assert!(package_for("windows", "x86_64").is_some());
        assert!(package_for("macos", "aarch64").is_none());
        for p in PACKAGES {
            assert_eq!(p.sha256.len(), 64);
            assert!(p.url.starts_with("https://download.oracle.com/"));
        }
    }

    #[test]
    fn version_et_bibliotheque() {
        assert_eq!(version_of("instantclient_23_26").as_deref(), Some("23.26"));
        assert_eq!(version_of("instantclient"), None);
        assert!(is_client_library("instantclient_23_26/libclntsh.so.23.1"));
        assert!(is_client_library("instantclient_23_26/oci.dll"));
        assert!(!is_client_library("instantclient_23_26/ojdbc11.jar"));
    }

    #[test]
    fn decompresse_une_archive() {
        let dir = std::env::temp_dir().join(format!("dnk-ic-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let archive = dir.join("ic.zip");
        {
            let mut zip = zip::ZipWriter::new(File::create(&archive).unwrap());
            let options = zip::write::SimpleFileOptions::default();
            zip.add_directory("instantclient_23_26/", options).unwrap();
            zip.start_file("instantclient_23_26/libclntsh.so.23.1", options)
                .unwrap();
            zip.write_all(b"ELF").unwrap();
            #[cfg(unix)]
            zip.add_symlink(
                "instantclient_23_26/libclntsh.so",
                "libclntsh.so.23.1",
                options,
            )
            .unwrap();
            zip.start_file("../evil.txt", options).unwrap();
            zip.write_all(b"x").unwrap();
            zip.finish().unwrap();
        }
        let root = dir.join("client");
        let installed = install_zip(&root, &archive).unwrap();
        assert_eq!(installed.version.as_deref(), Some("23.26"));
        let lib = Path::new(&installed.dir).join("libclntsh.so.23.1");
        assert_eq!(std::fs::read(&lib).unwrap(), b"ELF");
        #[cfg(unix)]
        assert_eq!(
            std::fs::read(Path::new(&installed.dir).join("libclntsh.so")).unwrap(),
            b"ELF"
        );
        // Chemin hors du dossier : ignoré.
        assert!(!dir.join("evil.txt").exists());
        // Une archive sans client est refusée.
        let other = dir.join("other.zip");
        {
            let mut zip = zip::ZipWriter::new(File::create(&other).unwrap());
            zip.start_file("readme.txt", zip::write::SimpleFileOptions::default())
                .unwrap();
            zip.finish().unwrap();
        }
        assert!(install_zip(&root, &other).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Parcours réel (réseau, ~75 Mo) : téléchargement, vérification, extraction dans
    /// `DATANUKI_IC_ROOT`, puis chargement du client par ODPI-C. Sous Linux, le chargement a
    /// besoin du dossier dans `LD_LIBRARY_PATH` (l'application s'y relance) : second passage
    /// avec `DATANUKI_IC_DIR`.
    /// `DATANUKI_IC_ROOT=/tmp/ic cargo test -p datanuki --lib oracle_client_kit -- --ignored`
    #[test]
    #[ignore]
    fn installe_et_charge_le_vrai_client() {
        if let Ok(dir) = std::env::var("DATANUKI_IC_DIR") {
            datanuki_core::oracle_client::set_directory(Some(PathBuf::from(&dir)));
            datanuki_core::oracle_client::load().unwrap();
            let status = datanuki_core::oracle_client::status();
            println!("client chargé : {:?}", status.version);
            assert!(status.version.is_some(), "{status:?}");
            return;
        }
        let Ok(root) = std::env::var("DATANUKI_IC_ROOT") else {
            return;
        };
        let installed = tauri::async_runtime::block_on(download(Path::new(&root), |_| {})).unwrap();
        println!("installé : {installed:?}");
        assert!(Path::new(&installed.dir).join("libclntsh.so").exists() || cfg!(windows));
    }
}
