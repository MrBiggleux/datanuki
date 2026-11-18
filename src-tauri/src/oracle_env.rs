//! Linux : dossier d'Oracle Instant Client choisi dans les réglages, donné au processus par
//! `LD_LIBRARY_PATH`. L'éditeur de liens ne cherche les dépendances de `libclntsh` (dont
//! `libnnz.so`, sans nom interne) que là et dans les chemins du système, et ne lit cette
//! variable qu'au lancement : le dossier est retenu dans un fichier de la configuration, et
//! l'application se relance une fois au démarrage avec lui (`relaunch_if_needed`).

use std::path::Path;
#[cfg(target_os = "linux")]
use std::path::PathBuf;

/// Fichier de la configuration qui retient le dossier.
const FILE: &str = "oracle-client-dir";
/// Marque d'un processus déjà relancé (jamais deux fois).
#[cfg(target_os = "linux")]
const RELAUNCHED: &str = "DATANUKI_ORACLE_RELAUNCHED";

/// Retient le dossier choisi (aucun : fichier retiré).
pub fn remember(config_dir: &Path, dir: Option<&str>) -> std::io::Result<()> {
    let file = config_dir.join(FILE);
    match dir.map(str::trim).filter(|d| !d.is_empty()) {
        Some(dir) => {
            std::fs::create_dir_all(config_dir)?;
            std::fs::write(file, dir)
        }
        None => match std::fs::remove_file(file) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e),
            _ => Ok(()),
        },
    }
}

/// Nouveau `LD_LIBRARY_PATH` quand le dossier existe et n'y est pas encore (et que le
/// processus n'a pas déjà été relancé) ; `None` : rien à faire. Linux seulement : ailleurs,
/// le séparateur des chemins n'est pas celui de `LD_LIBRARY_PATH`.
#[cfg(target_os = "linux")]
pub(crate) fn library_path(dir: &Path, current: Option<&str>, relaunched: bool) -> Option<String> {
    if relaunched || !dir.is_dir() {
        return None;
    }
    let paths: Vec<PathBuf> = current
        .map(|c| std::env::split_paths(c).collect())
        .unwrap_or_default();
    if paths.iter().any(|p| p == dir) {
        return None;
    }
    let joined = std::env::join_paths(std::iter::once(dir.to_path_buf()).chain(paths)).ok()?;
    Some(joined.to_string_lossy().into_owned())
}

/// Dossier de configuration de l'application (celui de Tauri : `$XDG_CONFIG_HOME` ou
/// `~/.config`, puis l'identifiant), lu avant le démarrage de Tauri.
#[cfg(target_os = "linux")]
fn config_dir() -> Option<PathBuf> {
    let base = std::env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))?;
    Some(base.join("io.github.mrbiggleux.datanuki"))
}

/// Au démarrage (Linux) : relance l'application avec le dossier choisi dans
/// `LD_LIBRARY_PATH` s'il n'y est pas ; sans effet ailleurs, ou si la relance échoue.
pub fn relaunch_if_needed() {
    #[cfg(target_os = "linux")]
    {
        use std::os::unix::process::CommandExt;
        let Some(dir) = config_dir()
            .and_then(|c| std::fs::read_to_string(c.join(FILE)).ok())
            .map(|d| PathBuf::from(d.trim()))
        else {
            return;
        };
        let current = std::env::var("LD_LIBRARY_PATH").ok();
        let relaunched = std::env::var_os(RELAUNCHED).is_some();
        let Some(paths) = library_path(&dir, current.as_deref(), relaunched) else {
            return;
        };
        let Ok(exe) = std::env::current_exe() else {
            return;
        };
        // `exec` ne rend la main qu'en cas d'échec : l'application démarre alors sans.
        let error = std::process::Command::new(exe)
            .args(std::env::args_os().skip(1))
            .env("LD_LIBRARY_PATH", paths)
            .env(RELAUNCHED, "1")
            .exec();
        eprintln!("relance avec LD_LIBRARY_PATH impossible : {error}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[cfg(target_os = "linux")]
    fn library_path_puts_the_folder_first_once() {
        let dir = std::env::temp_dir();
        let shown = dir.to_string_lossy().into_owned();
        assert_eq!(library_path(&dir, None, false), Some(shown.clone()));
        assert_eq!(
            library_path(&dir, Some("/opt/x"), false),
            Some(format!("{shown}:/opt/x"))
        );
        // Déjà là, déjà relancé, ou dossier absent : rien.
        assert_eq!(library_path(&dir, Some(&shown), false), None);
        assert_eq!(library_path(&dir, None, true), None);
        assert_eq!(library_path(Path::new("/nexiste/pas"), None, false), None);
    }

    #[test]
    fn remembers_and_forgets_the_folder() {
        let config = std::env::temp_dir().join(format!("dnk-oracle-env-{}", std::process::id()));
        remember(&config, Some(" /opt/oracle/instantclient_23_6 ")).unwrap();
        assert_eq!(
            std::fs::read_to_string(config.join(FILE)).unwrap(),
            "/opt/oracle/instantclient_23_6"
        );
        remember(&config, None).unwrap();
        assert!(!config.join(FILE).exists());
        remember(&config, Some("")).unwrap();
        let _ = std::fs::remove_dir_all(config);
    }
}
