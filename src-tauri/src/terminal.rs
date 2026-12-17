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
//!
//! SQL*Plus : générique (`/nolog`), ou connecté à une connexion enregistrée (profil `sqlplus`
//! avec son identifiant). Le moteur lit lui-même la connexion et son mot de passe au trousseau,
//! construit la ligne de commande sans mot de passe (`datanuki_core::sqlplus`) et l'écrit à
//! l'invite « Enter password: » une fois l'écho coupé (`Prompt` du kit). Refusé pour une
//! connexion en lecture seule ou masquée ; la production demande une confirmation.

use datanuki_core::types::{ConnectionConfig, ConnectionEnvironment};
use datanuki_core::{err, Error};
use serde::Serialize;
#[cfg(desktop)]
use std::path::{Path, PathBuf};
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
    /// Famille : `shell` (interpréteur du système) ou `sqlplus`.
    pub kind: String,
    /// Interpréteur (`pwsh`, `powershell`, `cmd`, `git-bash`, `zsh`, `bash`, `fish`, `sh`),
    /// ou l'outil (`sqlplus`).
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
    /// SQL*Plus absent mais téléchargeable depuis le site d'Oracle : octets à télécharger
    /// (paquet SQL*Plus, et le client s'il manque) ; `None` : déjà là, ou pas de paquet.
    pub sqlplus_download: Option<u64>,
    /// Masquage imposé sur ce poste (`DATANUKI_MASK=force`) : pas de SQL*Plus connecté.
    pub mask_forced: bool,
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

/// Dossier où Datanuki installe Instant Client (et SQL*Plus).
#[cfg(desktop)]
pub fn client_root(app: &tauri::AppHandle) -> Option<PathBuf> {
    app.path()
        .app_data_dir()
        .ok()
        .map(|d| d.join("oracle-client"))
}

/// SQL*Plus trouvé sur le poste, et le dossier d'Instant Client qui le porte (bibliothèques).
#[cfg(desktop)]
#[derive(Debug, Clone, PartialEq, Eq)]
struct SqlPlus {
    program: PathBuf,
    client: Option<PathBuf>,
}

/// SQL*Plus : dossier d'Instant Client des réglages, client installé par Datanuki,
/// `ORACLE_HOME/bin`, puis le `PATH`.
#[cfg(desktop)]
fn find_sqlplus(root: Option<&Path>) -> Option<SqlPlus> {
    use crate::oracle_client_kit::{has_client_library, installed_client, SQLPLUS};
    let dirs = datanuki_core::oracle_client::directory()
        .into_iter()
        .chain(root.and_then(|r| installed_client(r, true)))
        .chain(std::env::var_os("ORACLE_HOME").map(|h| PathBuf::from(h).join("bin")));
    let program = dirs
        .map(|d| d.join(SQLPLUS))
        .find(|p| p.is_file())
        .or_else(|| bestiaire_terminal::shells::find_program("sqlplus"))?;
    let client = program
        .parent()
        .filter(|d| has_client_library(d))
        .map(Path::to_path_buf);
    Some(SqlPlus { program, client })
}

#[cfg(desktop)]
fn sqlplus_profile(sqlplus: &SqlPlus) -> TerminalProfile {
    TerminalProfile {
        id: "sqlplus".into(),
        kind: "sqlplus".into(),
        shell: "sqlplus".into(),
        program: sqlplus.program.display().to_string(),
        default: false,
    }
}

/// Terminal connecté permis pour cette connexion ? Lecture seule et masquage : refusés (SQL*Plus
/// peut tout modifier et tout montrer) ; production : seulement après confirmation.
pub fn check_connected(
    config: &ConnectionConfig,
    confirmed: bool,
    mask_forced: bool,
) -> CmdResult<()> {
    if config.read_only {
        return Err(err!(TerminalReadOnly).subject(&config.name));
    }
    if datanuki_core::masking::Masker::for_config(config.masking.as_ref(), mask_forced).is_some() {
        return Err(err!(TerminalMasked).subject(&config.name));
    }
    if config.environment == Some(ConnectionEnvironment::Production) && !confirmed {
        return Err(err!(TerminalConfirm).subject(&config.name));
    }
    Ok(())
}

/// `dir` en tête d'une liste de chemins (`LD_LIBRARY_PATH`, `PATH`), une seule fois.
#[cfg(desktop)]
fn prepend_path(dir: &Path, current: Option<&std::ffi::OsStr>) -> std::ffi::OsString {
    let rest = current
        .map(|c| {
            std::env::split_paths(c)
                .filter(|p| p != dir)
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    std::env::join_paths(std::iter::once(dir.to_path_buf()).chain(rest))
        .unwrap_or_else(|_| dir.as_os_str().to_owned())
}

/// Jeu de caractères du terminal pour `NLS_LANG` : UTF-8 (pty) ; Windows : la page OEM de la
/// console que ConPTY donne au programme.
#[cfg(desktop)]
fn terminal_charset() -> Option<&'static str> {
    #[cfg(windows)]
    {
        // SAFETY : simple lecture d'un réglage du système, sans argument.
        let code_page = unsafe { windows_sys::Win32::Globalization::GetOEMCP() };
        datanuki_core::sqlplus::charset_of_code_page(code_page)
    }
    #[cfg(not(windows))]
    {
        Some("AL32UTF8")
    }
}

/// Environnement de SQL*Plus : jeu de caractères du terminal, dossier du `tnsnames.ora`
/// (alias tapés dans `CONNECT`), bibliothèques d'Instant Client (Linux).
#[cfg(desktop)]
fn sqlplus_command(sqlplus: &SqlPlus) -> bestiaire_terminal::Command {
    let mut command =
        bestiaire_terminal::Command::new(&sqlplus.program).env("TERM_PROGRAM", "Datanuki");
    if let Some(charset) = terminal_charset() {
        let current = std::env::var("NLS_LANG").ok();
        command = command.env(
            "NLS_LANG",
            datanuki_core::sqlplus::nls_lang(current.as_deref(), charset),
        );
    }
    if std::env::var_os("TNS_ADMIN").is_none() {
        if let Some(dir) = datanuki_core::tns::locate()
            .as_deref()
            .and_then(Path::parent)
        {
            command = command.env("TNS_ADMIN", dir);
        }
    }
    if let Some(client) = &sqlplus.client {
        let var = if cfg!(windows) {
            "PATH"
        } else {
            "LD_LIBRARY_PATH"
        };
        if cfg!(any(windows, target_os = "linux")) {
            command = command.env(var, prepend_path(client, std::env::var_os(var).as_deref()));
        }
    }
    command
}

/// Script de départ de SQL*Plus (schéma courant), dans le dossier temporaire ; retiré à la fin
/// du terminal. Aucun secret dedans.
#[cfg(desktop)]
fn write_start_script(text: &str) -> CmdResult<PathBuf> {
    use std::sync::atomic::{AtomicU64, Ordering};
    static NEXT: AtomicU64 = AtomicU64::new(1);
    let path = std::env::temp_dir().join(format!(
        "datanuki-sqlplus-{}-{}.sql",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    ));
    std::fs::write(&path, text)?;
    Ok(path)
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
#[cfg(desktop)]
#[tauri::command]
pub fn terminal_profiles(app: tauri::AppHandle) -> TerminalInfo {
    let policy = policy();
    if policy.disabled {
        return TerminalInfo {
            allowed: false,
            policy,
            profiles: Vec::new(),
            sqlplus_download: None,
            mask_forced: datanuki_core::masking::forced(),
        };
    }
    let mut profiles: Vec<TerminalProfile> = shell_profiles().into_iter().map(|(p, _)| p).collect();
    let root = client_root(&app);
    let sqlplus = find_sqlplus(root.as_deref());
    profiles.extend(sqlplus.as_ref().map(sqlplus_profile));
    let sqlplus_download = match (&sqlplus, &root) {
        (None, Some(root)) => crate::oracle_client_kit::sqlplus_download_size(root),
        _ => None,
    };
    TerminalInfo {
        allowed: true,
        policy,
        profiles,
        sqlplus_download,
        mask_forced: datanuki_core::masking::forced(),
    }
}

#[cfg(mobile)]
#[tauri::command]
pub fn terminal_profiles() -> TerminalInfo {
    TerminalInfo {
        allowed: false,
        policy: policy(),
        profiles: Vec::new(),
        sqlplus_download: None,
        mask_forced: datanuki_core::masking::forced(),
    }
}

/// Télécharge SQL*Plus depuis le site d'Oracle (et le client s'il manque), dans le dossier des
/// données de Datanuki ; avancement sur `on_progress`.
#[cfg(desktop)]
#[tauri::command]
pub async fn terminal_sqlplus_install(
    app: tauri::AppHandle,
    on_progress: Channel<crate::oracle_client_kit::Progress>,
) -> CmdResult<crate::oracle_client_kit::ClientInstall> {
    check_allowed()?;
    let root = client_root(&app).ok_or_else(|| err!(Io).subject("oracle-client"))?;
    crate::oracle_client_kit::install_sqlplus(&root, move |p| {
        let _ = on_progress.send(p);
    })
    .await
}

#[cfg(mobile)]
#[tauri::command]
pub fn terminal_sqlplus_install() -> CmdResult<()> {
    Err(err!(Unsupported))
}

/// Programme et arguments d'un profil : interpréteur, ou SQL*Plus (générique, ou connecté à
/// `connection` : mot de passe du trousseau écrit à l'invite, script du schéma courant).
#[cfg(desktop)]
async fn profile_command(
    app: &tauri::AppHandle,
    state: &crate::commands::AppState,
    profile: &str,
    connection: Option<&str>,
    confirmed: bool,
) -> CmdResult<(bestiaire_terminal::Command, Option<PathBuf>)> {
    if let Some(id) = profile.strip_prefix("shell:") {
        let shell = shell_profiles()
            .into_iter()
            .find(|(p, _)| p.shell == id)
            .map(|(_, shell)| shell)
            .ok_or_else(|| err!(TerminalProfile).subject(profile))?;
        return Ok((shell.command().env("TERM_PROGRAM", "Datanuki"), None));
    }
    if profile != "sqlplus" {
        return Err(err!(TerminalProfile).subject(profile));
    }
    let sqlplus = find_sqlplus(client_root(app).as_deref()).ok_or_else(|| err!(SqlplusMissing))?;
    let command = sqlplus_command(&sqlplus);
    let Some(id) = connection else {
        return Ok((command.args(datanuki_core::sqlplus::generic_args()), None));
    };
    let saved = state.connections.get(id)?;
    check_connected(&saved.config, confirmed, datanuki_core::masking::forced())?;
    // Trousseau illisible : SQL*Plus demandera le mot de passe, comme sans mot de passe.
    let password = state
        .connections
        .password(id)
        .ok()
        .flatten()
        .filter(|p| !p.is_empty());
    let config = datanuki_core::ssh::tunneled(&saved.config)
        .await?
        .unwrap_or(saved.config);
    let login = datanuki_core::sqlplus::connected(&config)?;
    let mut command = command.args(&login.args);
    if let (true, Some(password)) = (login.password, password) {
        command = command.answer(bestiaire_terminal::Prompt::new(
            datanuki_core::sqlplus::PASSWORD_PROMPT,
            password,
        ));
    }
    let script = match &login.start {
        Some(text) => {
            let path = write_start_script(text)?;
            command = command.arg(datanuki_core::sqlplus::start_arg(&path.to_string_lossy()));
            Some(path)
        }
        None => None,
    };
    Ok((command, script))
}

/// Ouvre un terminal du profil `profile` (connecté à `connection` pour SQL*Plus), de
/// `cols` × `rows` caractères, dans le dossier personnel : rend son identifiant. Sortie sur
/// `on_output` (octets), invite reconnue et fin sur `on_event`. `confirmed` : connexion à une
/// base de production confirmée par l'utilisateur.
#[cfg(desktop)]
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn terminal_open(
    app: tauri::AppHandle,
    state: State<'_, TerminalState>,
    app_state: State<'_, crate::commands::AppState>,
    profile: String,
    connection: Option<String>,
    confirmed: Option<bool>,
    cols: u16,
    rows: u16,
    on_output: Channel<InvokeResponseBody>,
    on_event: Channel<TerminalEvent>,
) -> CmdResult<u64> {
    check_allowed()?;
    let (mut command, script) = profile_command(
        &app,
        &app_state,
        &profile,
        connection.as_deref(),
        confirmed.unwrap_or(false),
    )
    .await?;
    if let Ok(home) = app.path().home_dir() {
        command = command.cwd(home);
    }
    let size = bestiaire_terminal::Size::new(rows, cols);
    let cleanup = script.clone();
    let opened = state
        .terminals
        .open(command, size, move |event| match event {
            bestiaire_terminal::Event::Output(bytes) => {
                let _ = on_output.send(InvokeResponseBody::Raw(bytes));
            }
            bestiaire_terminal::Event::Answered => {
                let _ = on_event.send(TerminalEvent::Answered);
            }
            bestiaire_terminal::Event::Exit(status) => {
                if let Some(path) = &cleanup {
                    let _ = std::fs::remove_file(path);
                }
                let _ = on_event.send(TerminalEvent::Exit {
                    code: status.code,
                    signal: status.signal,
                });
            }
        });
    if opened.is_err() {
        if let Some(path) = &script {
            let _ = std::fs::remove_file(path);
        }
    }
    opened.map_err(terminal_error)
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
    }

    fn oracle(extra: serde_json::Value) -> ConnectionConfig {
        let mut base = serde_json::json!({
            "id": "c1", "name": "RH", "provider": "oracle",
            "host": "db.local", "database": "PDB1", "username": "hr",
        });
        base.as_object_mut()
            .unwrap()
            .extend(extra.as_object().unwrap().clone());
        serde_json::from_value(base).unwrap()
    }

    #[test]
    fn terminal_connecte_permis() {
        use datanuki_core::ErrorCode;
        assert!(check_connected(&oracle(serde_json::json!({})), false, false).is_ok());
        let code = |c: &ConnectionConfig, confirmed, forced| {
            check_connected(c, confirmed, forced).unwrap_err().code
        };
        let read_only = oracle(serde_json::json!({ "readOnly": true }));
        assert_eq!(code(&read_only, true, false), ErrorCode::TerminalReadOnly);
        let masked = oracle(serde_json::json!({ "masking": { "enabled": true } }));
        assert_eq!(code(&masked, true, false), ErrorCode::TerminalMasked);
        // Masquage désactivé, mais imposé sur le poste (`DATANUKI_MASK=force`).
        let plain = oracle(serde_json::json!({}));
        assert_eq!(code(&plain, true, true), ErrorCode::TerminalMasked);
        let production = oracle(serde_json::json!({ "environment": "production" }));
        assert_eq!(code(&production, false, false), ErrorCode::TerminalConfirm);
        assert!(check_connected(&production, true, false).is_ok());
    }

    /// Vrai SQL*Plus (`DATANUKI_TEST_SQLPLUS` : dossier d'Instant Client avec SQL*Plus) vers
    /// une adresse où rien n'écoute : l'invite du mot de passe est reconnue, la réponse écrite
    /// une fois l'écho coupé, jamais affichée, puis la connexion échoue (`-L` : un essai).
    #[cfg(all(desktop, unix))]
    #[test]
    #[ignore]
    fn vrai_sqlplus_repond_a_l_invite() {
        let Ok(dir) = std::env::var("DATANUKI_TEST_SQLPLUS") else {
            return;
        };
        let dir = PathBuf::from(dir);
        let sqlplus = SqlPlus {
            program: dir.join("sqlplus"),
            client: Some(dir),
        };
        let config = oracle(serde_json::json!({ "host": "127.0.0.1", "port": 9, "schema": "app" }));
        let login = datanuki_core::sqlplus::connected(&config).unwrap();
        let secret = "s3cr3t-Datanuki";
        let command =
            sqlplus_command(&sqlplus)
                .args(&login.args)
                .answer(bestiaire_terminal::Prompt::new(
                    datanuki_core::sqlplus::PASSWORD_PROMPT,
                    secret,
                ));
        let (tx, rx) = std::sync::mpsc::channel();
        let _terminal = bestiaire_terminal::Terminal::spawn(
            command,
            bestiaire_terminal::Size::new(24, 100),
            move |e| {
                let _ = tx.send(e);
            },
        )
        .unwrap();
        let (mut output, mut answered) = (Vec::new(), false);
        loop {
            match rx.recv_timeout(std::time::Duration::from_secs(90)).unwrap() {
                bestiaire_terminal::Event::Output(bytes) => output.extend(bytes),
                bestiaire_terminal::Event::Answered => answered = true,
                bestiaire_terminal::Event::Exit(_) => break,
            }
        }
        let text = String::from_utf8_lossy(&output);
        println!("{text}");
        assert!(answered, "{text}");
        assert!(text.contains("Enter password:"), "{text}");
        assert!(text.contains("ORA-"), "{text}");
        assert!(!text.contains(secret), "{text}");
    }

    #[cfg(all(desktop, unix))]
    #[test]
    fn chemins_et_sqlplus_installe() {
        let dir = std::env::temp_dir().join(format!("dnk-term-{}", std::process::id()));
        let client = dir.join("instantclient_23_26");
        std::fs::create_dir_all(&client).unwrap();
        assert_eq!(
            prepend_path(&client, Some(std::ffi::OsStr::new("/usr/lib"))),
            std::ffi::OsString::from(format!("{}:/usr/lib", client.display()))
        );
        // Déjà là : une seule fois, en tête.
        let twice = format!("/usr/lib:{}", client.display());
        assert_eq!(
            prepend_path(&client, Some(std::ffi::OsStr::new(&twice))),
            std::ffi::OsString::from(format!("{}:/usr/lib", client.display()))
        );
        std::fs::write(client.join("libclntsh.so.23.1"), b"x").unwrap();
        std::fs::write(client.join("sqlplus"), b"x").unwrap();
        if datanuki_core::oracle_client::directory().is_none()
            && std::env::var_os("ORACLE_HOME").is_none()
        {
            let found = find_sqlplus(Some(&dir)).unwrap();
            assert_eq!(found.program, client.join("sqlplus"));
            assert_eq!(found.client.as_deref(), Some(client.as_path()));
            let profile = sqlplus_profile(&found);
            assert_eq!(
                (profile.id.as_str(), profile.kind.as_str()),
                ("sqlplus", "sqlplus")
            );
        }
        let _ = std::fs::remove_dir_all(&dir);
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
