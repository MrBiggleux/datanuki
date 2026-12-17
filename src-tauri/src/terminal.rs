//! Panneau Terminal (#112) : interpréteurs du système (PowerShell, cmd, zsh, bash…) dans un
//! pseudo-terminal, par la crate `bestiaire-terminal` du kit (ConPTY sous Windows, pty sous
//! macOS et Linux). Bureau seulement : l'iPad n'a ni interpréteur ni processus fils.
//!
//! L'interface demande un **profil** (`shell:pwsh`, `shell:zsh`…), jamais une ligne de
//! commande : le moteur choisit le programme et ses arguments parmi ce qu'il a trouvé. La
//! sortie part en octets bruts sur un canal (décodée par xterm.js, caractères coupés entre deux
//! morceaux compris) ; la fin du programme sur un second canal.
//!
//! `DATANUKI_TERMINAL=off` (postes verrouillés) refuse tout terminal, comme `DATANUKI_AI`.

use datanuki_core::{err, Error};
use serde::Serialize;
#[cfg(desktop)]
use tauri::ipc::{Channel, InvokeResponseBody};
#[cfg(desktop)]
use tauri::{Manager, State};

type CmdResult<T> = Result<T, Error>;

/// Règle du poste (`DATANUKI_TERMINAL`).
#[derive(Debug, Clone, Copy, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TerminalPolicy {
    /// Aucun terminal, quels que soient les réglages.
    pub disabled: bool,
}

/// Règle lue dans `DATANUKI_TERMINAL` (casse ignorée ; une valeur inconnue est sans effet).
fn policy_of(value: Option<&str>) -> TerminalPolicy {
    let text = value.unwrap_or_default().to_ascii_lowercase();
    TerminalPolicy {
        disabled: text
            .split([',', ';', ' '])
            .map(str::trim)
            .any(|w| matches!(w, "off" | "0" | "false" | "no" | "disabled")),
    }
}

fn policy() -> TerminalPolicy {
    policy_of(std::env::var("DATANUKI_TERMINAL").ok().as_deref())
}

/// Profil proposé par le panneau.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TerminalProfile {
    /// Identifiant demandé par l'interface (`shell:pwsh`).
    pub id: String,
    /// Famille : `shell` pour l'instant (outils des bases ensuite).
    pub kind: String,
    /// Interpréteur (`pwsh`, `powershell`, `cmd`, `git-bash`, `zsh`, `bash`, `fish`, `sh`).
    pub shell: String,
    /// Programme lancé (chemin affiché en infobulle).
    pub program: String,
    /// Profil par défaut (le premier).
    pub default: bool,
}

/// Ce que le panneau peut ouvrir sur ce poste.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TerminalInfo {
    /// Terminaux possibles : bureau, et pas interdits par la règle du poste.
    pub allowed: bool,
    pub policy: TerminalPolicy,
    pub profiles: Vec<TerminalProfile>,
}

/// Fin d'un terminal, ou invite reconnue (outils des bases, plus tard).
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum TerminalEvent {
    Answered,
    #[serde(rename_all = "camelCase")]
    Exit {
        code: Option<u32>,
        signal: Option<String>,
    },
}

/// Terminaux ouverts de l'application.
#[derive(Default)]
pub struct TerminalState {
    #[cfg(desktop)]
    terminals: bestiaire_terminal::Terminals,
}

impl TerminalState {
    pub fn new() -> Self {
        Self::default()
    }
}

#[cfg(desktop)]
fn shell_profiles() -> Vec<(TerminalProfile, bestiaire_terminal::Shell)> {
    bestiaire_terminal::system_shells()
        .into_iter()
        .map(|shell| {
            (
                TerminalProfile {
                    id: format!("shell:{}", shell.id),
                    kind: "shell".into(),
                    shell: shell.id.clone(),
                    program: shell.program.display().to_string(),
                    default: shell.default,
                },
                shell,
            )
        })
        .collect()
}

/// Erreur du kit traduite en code de Datanuki (jamais de texte).
#[cfg(desktop)]
fn terminal_error(e: bestiaire_terminal::Error) -> Error {
    use bestiaire_terminal::ErrorCode as Code;
    let code = match e.code {
        Code::Pty | Code::Spawn => datanuki_core::ErrorCode::TerminalSpawn,
        Code::Closed => datanuki_core::ErrorCode::TerminalClosed,
        Code::Io => datanuki_core::ErrorCode::Io,
    };
    let mut error = Error::new(code);
    if let Some(subject) = e.subject {
        error = error.subject(subject);
    }
    match e.detail {
        Some(detail) => error.detail(detail),
        None => error,
    }
}

#[cfg(desktop)]
fn check_allowed() -> CmdResult<()> {
    if policy().disabled {
        return Err(err!(TerminalDisabled));
    }
    Ok(())
}

/// Profils trouvés sur ce poste.
#[tauri::command]
pub fn terminal_profiles() -> TerminalInfo {
    let policy = policy();
    #[cfg(desktop)]
    let profiles = if policy.disabled {
        Vec::new()
    } else {
        shell_profiles().into_iter().map(|(p, _)| p).collect()
    };
    #[cfg(mobile)]
    let profiles = Vec::new();
    TerminalInfo {
        allowed: !policy.disabled && cfg!(desktop),
        policy,
        profiles,
    }
}

/// Ouvre un terminal du profil `profile`, de `cols` × `rows` caractères, dans le dossier
/// personnel : rend son identifiant. Sortie sur `on_output` (octets), fin sur `on_event`.
#[cfg(desktop)]
#[tauri::command]
pub fn terminal_open(
    app: tauri::AppHandle,
    state: State<'_, TerminalState>,
    profile: String,
    cols: u16,
    rows: u16,
    on_output: Channel<InvokeResponseBody>,
    on_event: Channel<TerminalEvent>,
) -> CmdResult<u64> {
    check_allowed()?;
    let shell = profile
        .strip_prefix("shell:")
        .and_then(|id| shell_profiles().into_iter().find(|(p, _)| p.shell == id))
        .map(|(_, shell)| shell)
        .ok_or_else(|| err!(TerminalProfile).subject(&profile))?;
    let mut command = shell.command().env("TERM_PROGRAM", "Datanuki");
    if let Ok(home) = app.path().home_dir() {
        command = command.cwd(home);
    }
    let size = bestiaire_terminal::Size::new(rows, cols);
    state
        .terminals
        .open(command, size, move |event| match event {
            bestiaire_terminal::Event::Output(bytes) => {
                let _ = on_output.send(InvokeResponseBody::Raw(bytes));
            }
            bestiaire_terminal::Event::Answered => {
                let _ = on_event.send(TerminalEvent::Answered);
            }
            bestiaire_terminal::Event::Exit(status) => {
                let _ = on_event.send(TerminalEvent::Exit {
                    code: status.code,
                    signal: status.signal,
                });
            }
        })
        .map_err(terminal_error)
}

/// Saisie de l'utilisateur (octets UTF-8, ou bruts pour certains rapports de souris).
#[cfg(desktop)]
#[tauri::command]
pub fn terminal_write(state: State<'_, TerminalState>, id: u64, data: Vec<u8>) -> CmdResult<()> {
    state.terminals.write(id, &data).map_err(terminal_error)
}

/// Nouvelle taille du panneau.
#[cfg(desktop)]
#[tauri::command]
pub fn terminal_resize(
    state: State<'_, TerminalState>,
    id: u64,
    cols: u16,
    rows: u16,
) -> CmdResult<()> {
    state
        .terminals
        .resize(id, bestiaire_terminal::Size::new(rows, cols))
        .map_err(terminal_error)
}

/// Ferme le terminal (arrête son programme).
#[cfg(desktop)]
#[tauri::command]
pub fn terminal_close(state: State<'_, TerminalState>, id: u64) {
    state.terminals.close(id);
}

/* iPad : aucune commande ne peut aboutir (le panneau ne propose rien, `allowed` faux). */

#[cfg(mobile)]
#[tauri::command]
pub fn terminal_open() -> CmdResult<u64> {
    Err(err!(Unsupported))
}

#[cfg(mobile)]
#[tauri::command]
pub fn terminal_write() -> CmdResult<()> {
    Err(err!(Unsupported))
}

#[cfg(mobile)]
#[tauri::command]
pub fn terminal_resize() -> CmdResult<()> {
    Err(err!(Unsupported))
}

#[cfg(mobile)]
#[tauri::command]
pub fn terminal_close() {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn regle_du_poste() {
        assert!(!policy_of(None).disabled);
        assert!(!policy_of(Some("")).disabled);
        assert!(policy_of(Some("off")).disabled);
        assert!(policy_of(Some("OFF")).disabled);
        assert!(policy_of(Some("shell, disabled")).disabled);
        assert!(!policy_of(Some("on")).disabled);
    }

    #[test]
    fn evenements_serialises() {
        let exit = TerminalEvent::Exit {
            code: Some(0),
            signal: None,
        };
        assert_eq!(
            serde_json::to_value(&exit).unwrap(),
            serde_json::json!({ "kind": "exit", "code": 0, "signal": null })
        );
        assert_eq!(
            serde_json::to_value(TerminalEvent::Answered).unwrap(),
            serde_json::json!({ "kind": "answered" })
        );
    }

    #[cfg(all(desktop, unix))]
    #[test]
    fn profils_des_interpreteurs() {
        let profiles = shell_profiles();
        assert!(profiles.iter().any(|(p, _)| p.id == "shell:sh"));
        assert!(profiles[0].0.default);
        let info = terminal_profiles();
        assert_eq!(info.allowed, !policy().disabled);
    }

    #[cfg(desktop)]
    #[test]
    fn erreurs_codees() {
        let e = terminal_error(
            bestiaire_terminal::Error::new(bestiaire_terminal::ErrorCode::Spawn)
                .subject("/bin/absent")
                .detail("No such file"),
        );
        assert_eq!(e.code, datanuki_core::ErrorCode::TerminalSpawn);
        assert_eq!(e.subject.as_deref(), Some("/bin/absent"));
        let e = terminal_error(bestiaire_terminal::ErrorCode::Closed.into());
        assert_eq!(e.code, datanuki_core::ErrorCode::TerminalClosed);
    }
}
