//! Prérequis du poste, vérifiés à la demande (Réglages, aide, erreur « client Oracle
//! introuvable ») : système, client Oracle réellement chargé (avec le message d'ODPI-C sinon),
//! libaio sous Linux, trousseau du système, Azure CLI. L'interface en tire des instructions
//! adaptées à la machine (`src/lib/prerequisites.ts`).

use std::process::Command;

use datanuki_core::oracle_client::{self, ClientStatus};
use serde::Serialize;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Prerequisites {
    /// `windows`, `macos`, `linux`.
    pub os: &'static str,
    /// `x86_64`, `aarch64`.
    pub arch: &'static str,
    /// Linux : distribution (`ubuntu`, `fedora`…), parentes (`debian`, `rhel`…) et version.
    pub distribution: Option<Distribution>,
    pub oracle: ClientStatus,
    /// Linux : libaio (exigée par Instant Client), `None` ailleurs.
    pub libaio: Option<Libaio>,
    /// Trousseau du système inutilisable (mots de passe) : le message reçu ; `None` : utilisable.
    pub keyring_error: Option<String>,
    /// Azure CLI présente (règles de pare-feu d'Azure SQL).
    pub azure_cli: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Distribution {
    pub id: String,
    pub like: Vec<String>,
    pub version: Option<String>,
    pub name: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Libaio {
    /// `libaio.so.1` trouvée.
    pub found: bool,
    /// Seule `libaio.so.1t64` est installée (Ubuntu 24.04 et suivantes) : lien à créer.
    pub t64_only: Option<String>,
}

/// Lignes `CLÉ=valeur` de `/etc/os-release`.
pub(crate) fn os_release(text: &str) -> Option<Distribution> {
    let value = |key: &str| {
        text.lines()
            .find_map(|l| l.strip_prefix(key)?.strip_prefix('='))
            .map(|v| v.trim().trim_matches('"').to_string())
            .filter(|v| !v.is_empty())
    };
    Some(Distribution {
        id: value("ID")?.to_lowercase(),
        like: value("ID_LIKE")
            .map(|v| v.split_whitespace().map(str::to_lowercase).collect())
            .unwrap_or_default(),
        version: value("VERSION_ID"),
        name: value("PRETTY_NAME"),
    })
}

/// libaio dans la liste de `ldconfig -p`.
pub(crate) fn libaio_in(ldconfig: &str) -> Libaio {
    let path = |name: &str| {
        ldconfig.lines().find_map(|l| {
            let (lib, path) = l.trim().split_once(" => ")?;
            lib.starts_with(&format!("{name} "))
                .then(|| path.trim().to_string())
        })
    };
    let found = path("libaio.so.1").is_some();
    Libaio {
        found,
        t64_only: if found { None } else { path("libaio.so.1t64") },
    }
}

pub(crate) fn linux_libaio() -> Libaio {
    for program in ["/sbin/ldconfig", "/usr/sbin/ldconfig", "ldconfig"] {
        if let Ok(output) = Command::new(program).arg("-p").output() {
            if output.status.success() {
                return libaio_in(&String::from_utf8_lossy(&output.stdout));
            }
        }
    }
    // Sans ldconfig : emplacements habituels.
    let dirs = [
        "/usr/lib/x86_64-linux-gnu",
        "/usr/lib/aarch64-linux-gnu",
        "/usr/lib64",
        "/usr/lib",
        "/lib64",
    ];
    let exists = |name: &str| {
        dirs.iter()
            .map(|d| std::path::Path::new(d).join(name))
            .find(|p| p.exists())
    };
    let found = exists("libaio.so.1").is_some();
    Libaio {
        found,
        t64_only: if found {
            None
        } else {
            exists("libaio.so.1t64").map(|p| p.to_string_lossy().into_owned())
        },
    }
}

/// Trousseau joignable : une entrée absente répond « pas d'entrée », pas une erreur du
/// système (service Secret Service absent sous Linux…).
fn keyring() -> Result<(), String> {
    let entry = keyring::Entry::new("datanuki-check", "probe").map_err(|e| e.to_string())?;
    match entry.get_password() {
        Ok(_) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

/// Vérifie tout (fil bloquant : chargement du client, commandes).
pub fn check() -> Prerequisites {
    let os = if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else {
        "linux"
    };
    let linux = os == "linux";
    Prerequisites {
        os,
        arch: std::env::consts::ARCH,
        distribution: if linux {
            std::fs::read_to_string("/etc/os-release")
                .ok()
                .and_then(|t| os_release(&t))
        } else {
            None
        },
        oracle: oracle_client::status(),
        libaio: linux.then(linux_libaio),
        keyring_error: keyring().err(),
        azure_cli: crate::azure::program().is_some(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_distribution() {
        let ubuntu = "NAME=\"Ubuntu\"\nVERSION_ID=\"24.04\"\nID=ubuntu\nID_LIKE=debian\nPRETTY_NAME=\"Ubuntu 24.04.1 LTS\"\n";
        let d = os_release(ubuntu).unwrap();
        assert_eq!(d.id, "ubuntu");
        assert_eq!(d.like, vec!["debian"]);
        assert_eq!(d.version.as_deref(), Some("24.04"));
        let fedora = "ID=fedora\nVERSION_ID=41\nID_LIKE=\"rhel centos\"\n";
        assert_eq!(os_release(fedora).unwrap().like, vec!["rhel", "centos"]);
        assert!(os_release("NAME=x").is_none());
    }

    #[test]
    fn finds_libaio_in_ldconfig() {
        let t64 = "\t\tlibaio.so.1t64 (libc6,x86-64) => /lib/x86_64-linux-gnu/libaio.so.1t64\n";
        let found = libaio_in(t64);
        assert!(!found.found);
        assert_eq!(
            found.t64_only.as_deref(),
            Some("/lib/x86_64-linux-gnu/libaio.so.1t64")
        );
        let classic = "\tlibaio.so.1 (libc6,x86-64) => /lib/x86_64-linux-gnu/libaio.so.1\n";
        assert!(libaio_in(classic).found);
        assert!(!libaio_in("").found);
    }
}
