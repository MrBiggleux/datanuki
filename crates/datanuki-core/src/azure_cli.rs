//! Azure CLI (`az`) du poste : sa session donne les jetons d'Azure (Resource Manager pour le
//! pare-feu des serveurs, `src-tauri/src/azure.rs` ; Azure SQL pour l'authentification
//! Microsoft Entra ID, `entra.rs`), sans que Datanuki ne voie jamais de mot de passe.

use std::path::{Path, PathBuf};
use std::process::{Command, Output};

use crate::{err, Error};

/// Noms de la CLI : script `az.cmd` sous Windows, `az` ailleurs.
const NAMES: &[&str] = if cfg!(windows) {
    &["az.cmd", "az.exe"]
} else {
    &["az"]
};

/// Dossiers d'installation usuels en plus du PATH (une application lancée depuis un
/// raccourci n'hérite pas toujours du PATH mis à jour par l'installateur).
fn extra_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if cfg!(windows) {
        for var in ["ProgramFiles", "ProgramFiles(x86)"] {
            if let Some(base) = std::env::var_os(var) {
                dirs.push(
                    Path::new(&base)
                        .join("Microsoft SDKs")
                        .join("Azure")
                        .join("CLI2")
                        .join("wbin"),
                );
            }
        }
    } else {
        dirs.push("/opt/homebrew/bin".into());
        dirs.push("/usr/local/bin".into());
        dirs.push("/usr/bin".into());
    }
    dirs
}

/// Chemin d'Azure CLI, si elle est installée.
pub fn program() -> Option<PathBuf> {
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).collect())
        .unwrap_or_default();
    dirs.extend(extra_dirs());
    dirs.into_iter()
        .flat_map(|dir| NAMES.iter().map(move |name| dir.join(name)))
        .find(|path| path.is_file())
}

pub fn run(program: &Path, args: &[&str]) -> Result<Output, Error> {
    let mut cmd = Command::new(program);
    cmd.args(args)
        .args(["--output", "json", "--only-show-errors"]);
    cmd.env("AZURE_CORE_NO_COLOR", "1");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW : pas de console qui s'affiche
    }
    cmd.output().map_err(|e| err!(AzureCliMissing).detail(e))
}

/// Message d'erreur de la CLI : connexion à faire (ou expirée), sinon erreur brute.
pub fn cli_error(output: &Output) -> Error {
    let message = String::from_utf8_lossy(&output.stderr).trim().to_string();
    if needs_login(&message) {
        err!(AzureLogin).detail(message)
    } else {
        err!(AzureRequest).subject("Azure CLI").detail(message)
    }
}

/// La CLI demande une (nouvelle) connexion : « Please run 'az login' », jeton expiré…
pub fn needs_login(message: &str) -> bool {
    let lower = message.to_lowercase();
    lower.contains("az login")
        || lower.contains("aadsts700082")
        || lower.contains("aadsts50173")
        || lower.contains("refresh token has expired")
        || lower.contains("interaction_required")
}

/// `accessToken` de `az account get-access-token`.
pub fn access_token(json: &str) -> Option<String> {
    let value: serde_json::Value = serde_json::from_str(json).ok()?;
    value["accessToken"]
        .as_str()
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}
