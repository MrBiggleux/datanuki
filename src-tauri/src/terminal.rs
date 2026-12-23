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
//!
//! Outils des autres bases (profil `tool:psql`, `tool:sqlcmd`, `tool:mysql`, `tool:sqlite3`),
//! toujours connectés : ligne de commande de `datanuki_core::dbcli`, mot de passe dans
//! l'environnement du programme (`PGPASSWORD`, `SQLCMDPASSWORD`) ou écrit à l'invite (mysql,
//! mariadb), mêmes refus que SQL*Plus. Cherchés dans le `PATH`, puis aux emplacements usuels
//! que le `PATH` d'une application ne contient pas toujours (`tool_dirs`).
//!
//! « Exécuter dans SQL*Plus » : `terminal_open` reçoit aussi un script (`TerminalScript`), texte
//! d'une feuille ou fichier `.sql` (lisible par l'interface, `file_access`), lancé par le script
//! de départ de SQL*Plus après le schéma courant. Jamais une commande : le texte n'est lu que par
//! SQL*Plus, connecté et refusé comme sans script.

use datanuki_core::types::{ConnectionConfig, ConnectionEnvironment};
use datanuki_core::{err, Error};
use serde::{Deserialize, Serialize};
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
    /// Famille : `shell` (interpréteur du système), `sqlplus` ou `tool` (outil d'une base).
    pub kind: String,
    /// Interpréteur (`pwsh`, `powershell`, `cmd`, `git-bash`, `zsh`, `bash`, `fish`, `sh`),
    /// ou l'outil (`sqlplus`, `psql`, `sqlcmd`, `mysql`, `sqlite3`).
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

/// Script lancé par SQL*Plus à son ouverture (« Exécuter dans SQL*Plus ») : `file` (appelé par
/// `@`, dossier de travail : le sien), sinon `text` (dossier de travail : `dir`, celui du fichier
/// de la feuille, pour ses `@` relatifs).
#[derive(Debug, Clone, Default, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TerminalScript {
    pub text: Option<String>,
    pub file: Option<String>,
    pub dir: Option<String>,
}

/// Fin d'un terminal, invite reconnue, ou mot de passe à taper soi-même.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum TerminalEvent {
    Answered,
    /// Outil connecté sans mot de passe à lui donner : pas enregistré, ou (`unreadable`)
    /// trousseau illisible. Envoyé avant le lancement.
    NoPassword {
        unreadable: bool,
    },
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
/// et les autres outils peuvent tout modifier et tout montrer) ; production : seulement après
/// confirmation.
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
    if config.is_encrypted_file() {
        return Err(err!(TerminalEncrypted).subject(&config.name));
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

/// Sous-dossiers de `parent` dont le nom commence par `prefix` (`PostgreSQL/16`,
/// `MySQL Server 8.4`), la version la plus récente d'abord, suivis de `tail`.
#[cfg(desktop)]
fn versioned_dirs(parent: &Path, prefix: &str, tail: &[&str]) -> Vec<PathBuf> {
    let version = |name: &str| -> Vec<u32> {
        name[prefix.len()..]
            .split(|c: char| !c.is_ascii_digit())
            .filter_map(|n| n.parse().ok())
            .collect()
    };
    let mut found: Vec<(Vec<u32>, PathBuf)> = std::fs::read_dir(parent)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.path().is_dir())
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            name.starts_with(prefix).then(|| {
                let dir = tail.iter().fold(e.path(), |d, t| d.join(t));
                (version(&name), dir)
            })
        })
        .collect();
    found.sort_by(|a, b| b.0.cmp(&a.0));
    found.into_iter().map(|(_, d)| d).collect()
}

/// Emplacements usuels d'un outil absent du `PATH` : installateurs de Windows (dossiers
/// versionnés de Program Files), Homebrew et Postgres.app (une application lancée depuis le
/// Finder n'a pas leur `PATH`), outils de Microsoft sous Linux (`/opt/mssql-tools18`).
#[cfg(desktop)]
fn tool_dirs(tool: datanuki_core::dbcli::Tool) -> Vec<PathBuf> {
    use datanuki_core::dbcli::Tool;
    let mut dirs = Vec::new();
    if cfg!(windows) {
        let roots: Vec<PathBuf> = ["ProgramFiles", "ProgramW6432", "ProgramFiles(x86)"]
            .iter()
            .filter_map(std::env::var_os)
            .map(PathBuf::from)
            .collect();
        for root in &roots {
            match tool {
                Tool::Psql => dirs.extend(versioned_dirs(&root.join("PostgreSQL"), "", &["bin"])),
                Tool::Mysql => {
                    dirs.extend(versioned_dirs(
                        &root.join("MySQL"),
                        "MySQL Server",
                        &["bin"],
                    ));
                    dirs.extend(versioned_dirs(root, "MariaDB", &["bin"]));
                }
                Tool::Sqlcmd => {
                    dirs.push(root.join("SqlCmd"));
                    dirs.extend(versioned_dirs(
                        &root.join(r"Microsoft SQL Server\Client SDK\ODBC"),
                        "",
                        &["Tools", "Binn"],
                    ));
                }
                Tool::Sqlite => {}
            }
        }
    } else {
        if cfg!(target_os = "macos") {
            for prefix in ["/opt/homebrew", "/usr/local"] {
                let prefix = Path::new(prefix);
                dirs.push(prefix.join("bin"));
                match tool {
                    Tool::Psql => dirs.push(prefix.join("opt/libpq/bin")),
                    Tool::Mysql => {
                        dirs.push(prefix.join("opt/mysql-client/bin"));
                        dirs.push(prefix.join("opt/mariadb/bin"));
                    }
                    Tool::Sqlite => dirs.push(prefix.join("opt/sqlite/bin")),
                    Tool::Sqlcmd => {}
                }
            }
            match tool {
                Tool::Psql => {
                    dirs.push("/Applications/Postgres.app/Contents/Versions/latest/bin".into())
                }
                Tool::Mysql => dirs.push("/usr/local/mysql/bin".into()),
                _ => {}
            }
        }
        if tool == Tool::Sqlcmd {
            dirs.push("/opt/mssql-tools18/bin".into());
            dirs.push("/opt/mssql-tools/bin".into());
        }
    }
    dirs
}

/// Programme d'un outil : celui de la base d'abord (`mariadb` pour MariaDB), dans le `PATH`
/// puis aux emplacements usuels.
#[cfg(desktop)]
fn find_tool(
    tool: datanuki_core::dbcli::Tool,
    provider: Option<datanuki_core::types::Provider>,
) -> Option<PathBuf> {
    let extra = tool_dirs(tool);
    tool.programs(provider)
        .iter()
        .find_map(|name| bestiaire_terminal::shells::find_program_or(name, &extra))
}

#[cfg(desktop)]
fn tool_profile(tool: datanuki_core::dbcli::Tool, program: &Path) -> TerminalProfile {
    TerminalProfile {
        id: format!("tool:{}", tool.id()),
        kind: "tool".into(),
        shell: tool.id().into(),
        program: program.display().to_string(),
        default: false,
    }
}

/// Sortie de `program` lancé avec les arguments de `probe_args` (version, aide), pour choisir
/// ses options ; `None` s'il ne répond pas dans les 5 s. Jamais de fenêtre de console sous
/// Windows.
#[cfg(desktop)]
async fn probe_tool(program: &Path, args: &'static [&'static str]) -> Option<String> {
    use std::io::Read;
    use std::process::Stdio;
    let program = program.to_path_buf();
    tauri::async_runtime::spawn_blocking(move || {
        let mut command = std::process::Command::new(&program);
        command
            .args(args)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            command.creation_flags(CREATE_NO_WINDOW);
        }
        let mut child = command.spawn().ok()?;
        // Sortie courte (version, aide) : elle tient dans le tampon du tube pendant l'attente.
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
        while child.try_wait().ok()?.is_none() {
            if std::time::Instant::now() > deadline {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        let mut text = String::new();
        let mut bytes = Vec::new();
        for pipe in [
            child.stdout.take().map(|p| Box::new(p) as Box<dyn Read>),
            child.stderr.take().map(|p| Box::new(p) as Box<dyn Read>),
        ]
        .into_iter()
        .flatten()
        {
            bytes.clear();
            let _ = pipe.take(1 << 20).read_to_end(&mut bytes);
            text.push_str(&String::from_utf8_lossy(&bytes));
        }
        Some(text)
    })
    .await
    .ok()
    .flatten()
}

/// Console et jeu de caractères de SQL*Plus sous Windows : la page OEM que ConPTY donne au
/// programme, ou une autre si son client « Light » la refuse (`console_charset`).
#[cfg(windows)]
fn console_of(sqlplus: &SqlPlus) -> Option<datanuki_core::sqlplus::ConsoleCharset> {
    let files: Vec<String> = sqlplus
        .client
        .as_deref()
        .and_then(|dir| std::fs::read_dir(dir).ok())
        .into_iter()
        .flatten()
        .filter_map(|e| e.ok()?.file_name().into_string().ok())
        .collect();
    let light = datanuki_core::sqlplus::is_light_client(files.iter().map(String::as_str));
    // SAFETY : simple lecture d'un réglage du système, sans argument.
    let oem = unsafe { windows_sys::Win32::Globalization::GetOEMCP() };
    datanuki_core::sqlplus::console_charset(oem, light)
}

/// Pseudo-terminal d'Unix : UTF-8, accepté par tous les clients.
#[cfg(all(desktop, not(windows)))]
fn console_of(_sqlplus: &SqlPlus) -> Option<datanuki_core::sqlplus::ConsoleCharset> {
    datanuki_core::sqlplus::console_charset(65001, false)
}

/// Environnement de SQL*Plus : jeu de caractères du terminal, dossier du `tnsnames.ora`
/// (alias tapés dans `CONNECT`), bibliothèques d'Instant Client (Linux).
#[cfg(desktop)]
fn sqlplus_command(
    sqlplus: &SqlPlus,
    console: Option<datanuki_core::sqlplus::ConsoleCharset>,
) -> bestiaire_terminal::Command {
    let mut command =
        bestiaire_terminal::Command::new(&sqlplus.program).env("TERM_PROGRAM", "Datanuki");
    if let Some(console) = console {
        let current = std::env::var("NLS_LANG").ok();
        command = command.env(
            "NLS_LANG",
            datanuki_core::sqlplus::nls_lang(current.as_deref(), console.charset),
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

/// Octets d'un script pour SQL*Plus, qui lit ses fichiers dans le jeu de caractères de
/// `NLS_LANG` (`sqlplus_command`) : UTF-8, sauf sous Windows où c'est la page de la console
/// (caractère absent de la page : « ? », comme à la saisie).
#[cfg(desktop)]
fn script_bytes(text: &str, console: Option<datanuki_core::sqlplus::ConsoleCharset>) -> Vec<u8> {
    #[cfg(windows)]
    if let Some(bytes) = console.and_then(|c| page_bytes(text, c.code_page)) {
        return bytes;
    }
    let _ = console;
    text.as_bytes().to_vec()
}

/// Texte dans une page de code de Windows ; `None` : UTF-8, laissé tel quel.
#[cfg(windows)]
fn page_bytes(text: &str, code_page: u32) -> Option<Vec<u8>> {
    use windows_sys::Win32::Globalization::WideCharToMultiByte;
    if code_page == 65001 {
        return None;
    }
    let wide: Vec<u16> = text.encode_utf16().collect();
    if wide.is_empty() {
        return Some(Vec::new());
    }
    let count = i32::try_from(wide.len()).ok()?;
    // SAFETY : tampons valides pour les longueurs données ; premier appel pour la taille.
    let size = unsafe {
        WideCharToMultiByte(
            code_page,
            0,
            wide.as_ptr(),
            count,
            std::ptr::null_mut(),
            0,
            std::ptr::null(),
            std::ptr::null_mut(),
        )
    };
    if size <= 0 {
        return None;
    }
    let mut out = vec![0u8; size as usize];
    // SAFETY : `out` a la taille rendue par le premier appel.
    let written = unsafe {
        WideCharToMultiByte(
            code_page,
            0,
            wide.as_ptr(),
            count,
            out.as_mut_ptr(),
            size,
            std::ptr::null(),
            std::ptr::null_mut(),
        )
    };
    if written <= 0 {
        return None;
    }
    out.truncate(written as usize);
    Some(out)
}

/// Script de départ de SQL*Plus (schéma courant, script à exécuter), dans le dossier
/// temporaire ; retiré à la fin du terminal. Aucun secret dedans.
#[cfg(desktop)]
fn write_start_script(
    text: &str,
    console: Option<datanuki_core::sqlplus::ConsoleCharset>,
) -> CmdResult<PathBuf> {
    use std::sync::atomic::{AtomicU64, Ordering};
    static NEXT: AtomicU64 = AtomicU64::new(1);
    let path = std::env::temp_dir().join(format!(
        "datanuki-sqlplus-{}-{}.sql",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    ));
    std::fs::write(&path, script_bytes(text, console))?;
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
    profiles.extend(
        datanuki_core::dbcli::Tool::ALL
            .into_iter()
            .filter_map(|tool| find_tool(tool, None).map(|program| tool_profile(tool, &program))),
    );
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

/// Script à lancer et dossier de travail : fichier lisible par l'interface (script SQL ou
/// fichier choisi) et son dossier, ou texte et dossier du fichier de la feuille s'il existe.
/// Seulement pour SQL*Plus.
#[cfg(desktop)]
fn script_folder(
    state: &crate::commands::AppState,
    profile: &str,
    script: Option<&TerminalScript>,
) -> CmdResult<Option<PathBuf>> {
    let Some(script) = script else {
        return Ok(None);
    };
    if profile != "sqlplus" {
        return Err(err!(TerminalProfile).subject(profile));
    }
    if let Some(file) = &script.file {
        let path = Path::new(file);
        if !path.is_absolute() {
            return Err(err!(FileNotAllowed).subject(file.as_str()));
        }
        state.file_access.check_script(path)?;
        return Ok(path.parent().map(Path::to_path_buf));
    }
    Ok(script
        .dir
        .as_deref()
        .map(PathBuf::from)
        .filter(|dir| dir.is_absolute() && dir.is_dir()))
}

/// Script de `script` pour `datanuki_core::sqlplus::start_script` : le fichier, appelé par son
/// seul nom (SQL*Plus est lancé dans son dossier, `script_folder`) : ses `@@` restent relatifs
/// au dossier courant, que SQL*Plus ne sait pas couper quand il contient une espace ; sinon
/// le texte.
#[cfg(desktop)]
fn script_of(script: Option<&TerminalScript>) -> Option<datanuki_core::sqlplus::Script<'_>> {
    use datanuki_core::sqlplus::Script;
    let script = script?;
    match (&script.file, &script.text) {
        (Some(file), _) => Path::new(file)
            .file_name()
            .and_then(std::ffi::OsStr::to_str)
            .map(Script::File),
        (None, Some(text)) => Some(Script::Text(text)),
        (None, None) => None,
    }
}

/// Ajoute à SQL*Plus son script de départ (page de code de la console s'il faut la changer,
/// schéma courant `start`, puis le script demandé) : rend le fichier temporaire écrit, à retirer à la fin du terminal.
#[cfg(desktop)]
fn with_start(
    command: bestiaire_terminal::Command,
    console: Option<datanuki_core::sqlplus::ConsoleCharset>,
    start: Option<&str>,
    script: Option<&TerminalScript>,
) -> CmdResult<(bestiaire_terminal::Command, Option<PathBuf>)> {
    let mut before = console
        .filter(|c| c.switch)
        .map(|c| datanuki_core::sqlplus::code_page_command(c.code_page))
        .unwrap_or_default();
    before.push_str(start.unwrap_or_default());
    match datanuki_core::sqlplus::start_script(Some(&before), script_of(script))? {
        Some(text) => {
            let path = write_start_script(&text, console)?;
            let command = command.arg(datanuki_core::sqlplus::start_arg(&path.to_string_lossy()));
            Ok((command, Some(path)))
        }
        None => Ok((command, None)),
    }
}

/// Programme prêt à lancer.
#[cfg(desktop)]
struct Launch {
    command: bestiaire_terminal::Command,
    /// Script de départ temporaire, à retirer à la fin du terminal.
    start: Option<PathBuf>,
    /// Aucun mot de passe à donner (`TerminalEvent::NoPassword`).
    no_password: Option<TerminalEvent>,
}

/// Mot de passe d'une connexion pour un outil connecté : celui avec lequel la session de
/// l'onglet s'est ouverte (saisi à l'ouverture, il n'est pas toujours enregistré), sinon celui
/// du trousseau. S'il en faut un et qu'il n'y en a pas, de quoi le dire à l'utilisateur.
#[cfg(desktop)]
fn password_of(
    state: &crate::commands::AppState,
    config: &ConnectionConfig,
    session: Option<&str>,
) -> (Option<String>, Option<TerminalEvent>) {
    let opened = session.and_then(|s| state.sessions.password(s, &config.id));
    if opened.is_some() {
        return (opened, None);
    }
    let saved = state.connections.password(&config.id);
    let unreadable = saved.is_err();
    let password = saved.ok().flatten().filter(|p| !p.is_empty());
    let missing = password.is_none() && datanuki_core::check::needs_password(config);
    (
        password,
        missing.then_some(TerminalEvent::NoPassword { unreadable }),
    )
}

/// Invite du mot de passe de ce SQL*Plus : dans la langue du `NLS_LANG` qu'il reçoit, si ses
/// messages y sont (client complet : `ORACLE_HOME/sqlplus/mesg`, langues choisies à
/// l'installation ; Instant Client : toutes, dans sa bibliothèque). Console pas encore sur la page
/// de code de SQL*Plus : sa fin sans accent.
#[cfg(desktop)]
fn sqlplus_prompt(
    sqlplus: &SqlPlus,
    console: Option<datanuki_core::sqlplus::ConsoleCharset>,
) -> &'static str {
    let messages = sqlplus
        .program
        .parent()
        .and_then(Path::parent)
        .map(|home| home.join("sqlplus").join("mesg"))
        .filter(|dir| dir.is_dir());
    let language = std::env::var("NLS_LANG").ok();
    let prompt = datanuki_core::sqlplus::password_prompt(language.as_deref(), |suffix| {
        messages
            .as_ref()
            .is_none_or(|dir| dir.join(format!("sp2{suffix}.msb")).is_file())
    });
    if console.is_some_and(|c| c.switch) {
        datanuki_core::sqlplus::prompt_end(prompt)
    } else {
        prompt
    }
}

/// Programme et arguments d'un profil : interpréteur, ou SQL*Plus (générique, ou connecté à
/// `connection` : mot de passe (`password_of`) écrit à l'invite, script du schéma courant, puis
/// `script` s'il y en a un).
#[cfg(desktop)]
async fn profile_command(
    app: &tauri::AppHandle,
    state: &crate::commands::AppState,
    profile: &str,
    connection: Option<&str>,
    session: Option<&str>,
    confirmed: bool,
    script: Option<&TerminalScript>,
) -> CmdResult<Launch> {
    if let Some(id) = profile.strip_prefix("shell:") {
        let shell = shell_profiles()
            .into_iter()
            .find(|(p, _)| p.shell == id)
            .map(|(_, shell)| shell)
            .ok_or_else(|| err!(TerminalProfile).subject(profile))?;
        return Ok(Launch {
            command: shell.command().env("TERM_PROGRAM", "Datanuki"),
            start: None,
            no_password: None,
        });
    }
    if let Some(id) = profile.strip_prefix("tool:") {
        let tool = datanuki_core::dbcli::Tool::from_id(id)
            .ok_or_else(|| err!(TerminalProfile).subject(profile))?;
        // Toujours connecté : sans connexion, un interpréteur suffit.
        let connection = connection.ok_or_else(|| err!(TerminalProfile).subject(profile))?;
        return tool_command(state, tool, connection, session, confirmed).await;
    }
    if profile != "sqlplus" {
        return Err(err!(TerminalProfile).subject(profile));
    }
    let sqlplus = find_sqlplus(client_root(app).as_deref()).ok_or_else(|| err!(SqlplusMissing))?;
    let console = console_of(&sqlplus);
    let command = sqlplus_command(&sqlplus, console);
    let Some(id) = connection else {
        let command = command.args(datanuki_core::sqlplus::generic_args());
        let (command, start) = with_start(command, console, None, script)?;
        return Ok(Launch {
            command,
            start,
            no_password: None,
        });
    };
    let saved = state.connections.get(id)?;
    check_connected(&saved.config, confirmed, datanuki_core::masking::forced())?;
    let (password, no_password) = password_of(state, &saved.config, session);
    let config = datanuki_core::ssh::tunneled(&saved.config)
        .await?
        .unwrap_or(saved.config);
    let login = datanuki_core::sqlplus::connected(&config)?;
    let mut command = command.args(&login.args);
    if let (true, Some(password)) = (login.password, password) {
        command = command.answer(bestiaire_terminal::Prompt::new(
            sqlplus_prompt(&sqlplus, console),
            datanuki_core::sqlplus::password_answer(&password),
        ));
    }
    let (command, start) = with_start(command, console, login.start.as_deref(), script)?;
    Ok(Launch {
        command,
        start,
        no_password,
    })
}

/// Outil `tool` connecté à la connexion enregistrée `id` : refus de `check_connected`, mot de
/// passe (`password_of`) dans l'environnement ou à l'invite, tunnel SSH, options selon la famille
/// du programme trouvé.
#[cfg(desktop)]
async fn tool_command(
    state: &crate::commands::AppState,
    tool: datanuki_core::dbcli::Tool,
    id: &str,
    session: Option<&str>,
    confirmed: bool,
) -> CmdResult<Launch> {
    use datanuki_core::dbcli::{self, SecretSlot};
    let saved = state.connections.get(id)?;
    check_connected(&saved.config, confirmed, datanuki_core::masking::forced())?;
    if dbcli::Tool::for_provider(saved.config.provider) != Some(tool) {
        return Err(err!(TerminalProfile).subject(tool.id()));
    }
    let program = find_tool(tool, Some(saved.config.provider))
        .ok_or_else(|| err!(TerminalToolMissing).subject(tool.id()))?;
    let (password, no_password) = password_of(state, &saved.config, session);
    let config = datanuki_core::ssh::tunneled(&saved.config)
        .await?
        .unwrap_or(saved.config);
    let probe = match tool.probe_args() {
        Some(args) => probe_tool(&program, args).await,
        None => None,
    };
    let login = dbcli::connected(
        tool,
        dbcli::flavor(tool, probe.as_deref()),
        &config,
        password.is_some(),
    )?;
    let mut command = bestiaire_terminal::Command::new(&program)
        .args(&login.args)
        .env("TERM_PROGRAM", "Datanuki");
    if let Some(locale) = bestiaire_terminal::shells::utf8_locale() {
        command = command.env("LANG", locale);
    }
    for (key, value) in &login.env {
        command = command.env(key, value);
    }
    match (login.secret, password) {
        (Some(SecretSlot::Env(key)), Some(password)) => command = command.env(key, password),
        (Some(SecretSlot::Prompt(prompt)), Some(password)) => {
            command = command.answer(bestiaire_terminal::Prompt::new(prompt, password));
        }
        _ => {}
    }
    Ok(Launch {
        command,
        start: None,
        no_password,
    })
}

/// Ouvre un terminal du profil `profile` (connecté à `connection` pour SQL*Plus), de
/// `cols` × `rows` caractères, dans le dossier personnel : rend son identifiant. Sortie sur
/// `on_output` (octets), invite reconnue et fin sur `on_event`. `confirmed` : connexion à une
/// base de production confirmée par l'utilisateur. `script` : SQL*Plus l'exécute à son
/// ouverture (dossier de travail : celui du script). `session` : celle de l'onglet, dont le mot
/// de passe sert s'il n'est pas dans le trousseau.
#[cfg(desktop)]
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn terminal_open(
    app: tauri::AppHandle,
    state: State<'_, TerminalState>,
    app_state: State<'_, crate::commands::AppState>,
    profile: String,
    connection: Option<String>,
    session: Option<String>,
    confirmed: Option<bool>,
    cols: u16,
    rows: u16,
    on_output: Channel<InvokeResponseBody>,
    on_event: Channel<TerminalEvent>,
    script: Option<TerminalScript>,
) -> CmdResult<u64> {
    check_allowed()?;
    let folder = script_folder(&app_state, &profile, script.as_ref())?;
    let Launch {
        mut command,
        start: script,
        no_password,
    } = profile_command(
        &app,
        &app_state,
        &profile,
        connection.as_deref(),
        session.as_deref(),
        confirmed.unwrap_or(false),
        script.as_ref(),
    )
    .await?;
    if let Some(dir) = folder.or_else(|| app.path().home_dir().ok()) {
        command = command.cwd(dir);
    }
    if let Some(event) = no_password {
        let _ = on_event.send(event);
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
        assert_eq!(
            serde_json::to_value(TerminalEvent::NoPassword { unreadable: true }).unwrap(),
            serde_json::json!({ "kind": "no-password", "unreadable": true })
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
        let encrypted = oracle(serde_json::json!({ "provider": "sqlite", "encrypted": true }));
        assert_eq!(code(&encrypted, true, false), ErrorCode::TerminalEncrypted);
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
        // Sortie jusqu'à la fin du programme (« exit » tapé une fois connecté).
        let run = |config: &ConnectionConfig, nls: &str, secret: &str| {
            let login = datanuki_core::sqlplus::connected(config).unwrap();
            let command = sqlplus_command(&sqlplus, console_of(&sqlplus))
                .env("NLS_LANG", nls)
                .args(&login.args)
                .answer(bestiaire_terminal::Prompt::new(
                    datanuki_core::sqlplus::password_prompt(Some(nls), |_| true),
                    datanuki_core::sqlplus::password_answer(secret),
                ));
            let (tx, rx) = std::sync::mpsc::channel();
            let terminal = bestiaire_terminal::Terminal::spawn(
                command,
                bestiaire_terminal::Size::new(24, 100),
                move |e| {
                    let _ = tx.send(e);
                },
            )
            .unwrap();
            let (mut output, mut answered, mut left) = (Vec::new(), false, false);
            loop {
                match rx.recv_timeout(std::time::Duration::from_secs(90)).unwrap() {
                    bestiaire_terminal::Event::Output(bytes) => output.extend(bytes),
                    bestiaire_terminal::Event::Answered => answered = true,
                    bestiaire_terminal::Event::Exit(_) => break,
                }
                if !left && String::from_utf8_lossy(&output).contains("SQL>") {
                    left = true;
                    terminal.write(b"exit\r").unwrap();
                }
            }
            let text = String::from_utf8_lossy(&output).into_owned();
            assert!(answered, "{nls} : {text}");
            assert!(!text.contains(secret), "{nls} : {text}");
            text
        };
        let nobody = oracle(serde_json::json!({ "host": "127.0.0.1", "port": 9, "schema": "app" }));
        for (nls, prompt) in [
            (".AL32UTF8", "Enter password:"),
            ("FRENCH_FRANCE.AL32UTF8", "Entrez le mot de passe :"),
            ("SPANISH_SPAIN.AL32UTF8", "Introduzca la contraseña:"),
            ("BRAZILIAN PORTUGUESE_BRAZIL.AL32UTF8", "Informe a senha:"),
            ("JAPANESE_JAPAN.AL32UTF8", "パスワードを入力してください:"),
        ] {
            let text = run(&nobody, nls, "s3cr3t-Datanuki");
            assert!(text.contains(prompt), "{text}");
            assert!(text.contains("ORA-"), "{text}");
        }
        // Vrai serveur : réellement connecté (compte au mot de passe `p@ss/1`, par exemple).
        let Ok(server) = std::env::var("DATANUKI_TEST_ORACLE") else {
            return;
        };
        let p: Vec<&str> = server.split(':').collect();
        let config = oracle(serde_json::json!({
            "host": p[0], "port": p[1].parse::<u16>().unwrap(),
            "username": p[2], "database": p[5],
        }));
        let text = run(&config, "FRENCH_FRANCE.AL32UTF8", p[3]);
        assert!(text.contains("SQL>"), "{text}");
    }

    /// Vrai SQL*Plus sans connexion (`DATANUKI_TEST_SQLPLUS`) qui exécute un script de départ,
    /// fichier puis texte (dossier avec une espace) : `@` relatif au dossier de travail, `@@` à
    /// celui du script, accents
    /// lus dans le jeu de caractères de `NLS_LANG`, `EXIT` du script.
    #[cfg(all(desktop, unix))]
    #[test]
    #[ignore]
    fn vrai_sqlplus_execute_un_script() {
        let Ok(dir) = std::env::var("DATANUKI_TEST_SQLPLUS") else {
            return;
        };
        let dir = PathBuf::from(dir);
        let sqlplus = SqlPlus {
            program: dir.join("sqlplus"),
            client: Some(dir),
        };
        let work = std::env::temp_dir().join(format!("dnk run-{}", std::process::id()));
        std::fs::create_dir_all(work.join("lot")).unwrap();
        std::fs::write(work.join("voisin.sql"), "prompt Voisin trouvé\n").unwrap();
        std::fs::write(work.join("lot/suite.sql"), "prompt Suite trouvée\n").unwrap();
        let main = work.join("lot/déploie.sql");
        std::fs::write(&main, "prompt Fichier é\n@@suite.sql\nexit\n").unwrap();
        let run = |script: TerminalScript, cwd: &Path| {
            let command = sqlplus_command(&sqlplus, console_of(&sqlplus))
                .args(datanuki_core::sqlplus::generic_args());
            let (command, start) =
                with_start(command, console_of(&sqlplus), None, Some(&script)).unwrap();
            let (tx, rx) = std::sync::mpsc::channel();
            let _terminal = bestiaire_terminal::Terminal::spawn(
                command.cwd(cwd),
                bestiaire_terminal::Size::new(24, 100),
                move |e| {
                    let _ = tx.send(e);
                },
            )
            .unwrap();
            let mut output = Vec::new();
            loop {
                match rx.recv_timeout(std::time::Duration::from_secs(30)) {
                    Ok(bestiaire_terminal::Event::Output(bytes)) => output.extend(bytes),
                    Ok(bestiaire_terminal::Event::Answered) => {}
                    Ok(bestiaire_terminal::Event::Exit(_)) => break,
                    Err(e) => panic!("{e:?} : {}", String::from_utf8_lossy(&output)),
                }
            }
            let _ = std::fs::remove_file(start.unwrap());
            String::from_utf8_lossy(&output).into_owned()
        };
        let text = run(
            TerminalScript {
                file: Some(main.to_string_lossy().into_owned()),
                ..Default::default()
            },
            main.parent().unwrap(),
        );
        println!("{text}");
        assert!(text.contains("Fichier é"), "{text}");
        assert!(text.contains("Suite trouvée"), "{text}");
        let text = run(
            TerminalScript {
                text: Some("prompt Texte é\n@voisin.sql\nexit".into()),
                ..Default::default()
            },
            &work,
        );
        println!("{text}");
        assert!(text.contains("Texte é"), "{text}");
        assert!(text.contains("Voisin trouvé"), "{text}");
        let _ = std::fs::remove_dir_all(&work);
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

    #[cfg(all(desktop, unix))]
    #[test]
    fn script_de_depart_ecrit() {
        let script = TerminalScript {
            text: Some("select 'é' from dual;".into()),
            file: None,
            dir: None,
        };
        let (_, path) = with_start(
            bestiaire_terminal::Command::new("sqlplus"),
            datanuki_core::sqlplus::console_charset(65001, true),
            Some("ALTER SESSION SET CURRENT_SCHEMA = HR;\n"),
            Some(&script),
        )
        .unwrap();
        let path = path.unwrap();
        let written = std::fs::read(&path).unwrap();
        std::fs::remove_file(&path).unwrap();
        assert_eq!(
            written,
            "ALTER SESSION SET CURRENT_SCHEMA = HR;\nselect 'é' from dual;\n".as_bytes()
        );
        // Fichier : appelé par son nom (SQL*Plus lancé dans son dossier), prioritaire sur le texte.
        let script = TerminalScript {
            text: Some("ignoré".into()),
            file: Some("/srv/mes scripts/a.sql".into()),
            dir: None,
        };
        assert_eq!(
            script_of(Some(&script)),
            Some(datanuki_core::sqlplus::Script::File("a.sql"))
        );
        let (_, path) = with_start(
            bestiaire_terminal::Command::new("sqlplus"),
            datanuki_core::sqlplus::console_charset(65001, true),
            None,
            Some(&TerminalScript::default()),
        )
        .unwrap();
        assert_eq!(path, None);
        // Client « Light » sur une console en page 437 (ORA-12735) : page changée d'abord.
        let (_, path) = with_start(
            bestiaire_terminal::Command::new("sqlplus"),
            datanuki_core::sqlplus::console_charset(437, true),
            Some("ALTER SESSION SET CURRENT_SCHEMA = HR;\n"),
            None,
        )
        .unwrap();
        let path = path.unwrap();
        let written = std::fs::read_to_string(&path).unwrap();
        std::fs::remove_file(&path).unwrap();
        assert_eq!(
            written,
            "HOST chcp 1252 >nul\nALTER SESSION SET CURRENT_SCHEMA = HR;\n"
        );
    }

    #[test]
    fn dossiers_versionnes() {
        let dir = std::env::temp_dir().join(format!("dnk-tools-{}", std::process::id()));
        for name in [
            "9.6",
            "16",
            "13",
            "MySQL Server 8.0",
            "MySQL Server 8.4",
            "autre",
        ] {
            std::fs::create_dir_all(dir.join(name)).unwrap();
        }
        std::fs::write(dir.join("17"), b"fichier").unwrap();
        let names = |dirs: Vec<PathBuf>| -> Vec<String> {
            dirs.iter()
                .map(|d| d.strip_prefix(&dir).unwrap().display().to_string())
                .collect()
        };
        let pg = names(versioned_dirs(&dir, "", &["bin"]));
        assert_eq!(pg[..3], ["16/bin", "13/bin", "9.6/bin"]);
        assert_eq!(
            names(versioned_dirs(&dir, "MySQL Server", &["bin"])),
            ["MySQL Server 8.4/bin", "MySQL Server 8.0/bin"]
        );
        let _ = std::fs::remove_dir_all(&dir);
        let tool = datanuki_core::dbcli::Tool::Psql;
        let profile = tool_profile(tool, Path::new("/usr/bin/psql"));
        assert_eq!(
            (
                profile.id.as_str(),
                profile.kind.as_str(),
                profile.shell.as_str()
            ),
            ("tool:psql", "tool", "psql")
        );
    }

    /// Outil lancé pour de vrai dans un pseudo-terminal, connecté à `config` : `input` tapé une
    /// fois l'invite de l'outil affichée ; rend la sortie. Le secret n'y paraît jamais.
    #[cfg(all(desktop, unix))]
    fn run_tool(
        tool: datanuki_core::dbcli::Tool,
        config: &ConnectionConfig,
        secret: &str,
        ready: &str,
        input: &str,
    ) -> String {
        use datanuki_core::dbcli::{self, SecretSlot};
        let Some(program) = find_tool(tool, Some(config.provider)) else {
            panic!("{} introuvable", tool.id());
        };
        let probe = tool
            .probe_args()
            .and_then(|args| tauri::async_runtime::block_on(probe_tool(&program, args)));
        let login =
            dbcli::connected(tool, dbcli::flavor(tool, probe.as_deref()), config, true).unwrap();
        let mut command = bestiaire_terminal::Command::new(&program).args(&login.args);
        for (key, value) in &login.env {
            command = command.env(key, value);
        }
        command = match login.secret.unwrap() {
            SecretSlot::Env(key) => command.env(key, secret),
            SecretSlot::Prompt(prompt) => {
                command.answer(bestiaire_terminal::Prompt::new(prompt, secret))
            }
        };
        let (tx, rx) = std::sync::mpsc::channel();
        let terminal = bestiaire_terminal::Terminal::spawn(
            command,
            bestiaire_terminal::Size::new(24, 120),
            move |e| {
                let _ = tx.send(e);
            },
        )
        .unwrap();
        let (mut output, mut typed) = (Vec::new(), false);
        loop {
            match rx.recv_timeout(std::time::Duration::from_secs(30)) {
                Ok(bestiaire_terminal::Event::Output(bytes)) => output.extend(bytes),
                Ok(bestiaire_terminal::Event::Exit(_)) | Err(_) => break,
                Ok(_) => {}
            }
            if !typed && String::from_utf8_lossy(&output).trim_end().ends_with(ready) {
                terminal.write(input.as_bytes()).unwrap();
                typed = true;
            }
        }
        let text = String::from_utf8_lossy(&output).into_owned();
        println!("{text}");
        assert!(!text.contains(secret), "{text}");
        text
    }

    /// Vrais psql et mysql / mariadb (`DATANUKI_TEST_PG=hôte:port:base:compte:mot de passe`,
    /// `DATANUKI_TEST_MYSQL=hôte:port:compte:mot de passe`) : connectés sans mot de passe sur
    /// la ligne de commande, schéma courant appliqué.
    #[cfg(all(desktop, unix))]
    #[test]
    #[ignore]
    fn vrais_outils_connectes() {
        use datanuki_core::dbcli::Tool;
        if let Ok(spec) = std::env::var("DATANUKI_TEST_PG") {
            let p: Vec<&str> = spec.splitn(5, ':').collect();
            let config: ConnectionConfig = serde_json::from_value(serde_json::json!({
                "id": "pg", "name": "PG", "provider": "postgres", "host": p[0],
                "port": p[1].parse::<u16>().unwrap(), "database": p[2], "username": p[3],
                "ssl": "disable", "schema": "Mon Schéma",
            }))
            .unwrap();
            let text = run_tool(
                Tool::Psql,
                &config,
                p[4],
                "=#",
                "select current_user || '/' || current_setting('search_path') as qui;\r\\q\r",
            );
            assert!(
                text.contains(&format!("{}/\"Mon Schéma\",public", p[3])),
                "{text}"
            );
        }
        if let Ok(spec) = std::env::var("DATANUKI_TEST_MYSQL") {
            let p: Vec<&str> = spec.splitn(4, ':').collect();
            let config: ConnectionConfig = serde_json::from_value(serde_json::json!({
                "id": "my", "name": "My", "provider": "mariadb", "host": p[0],
                "port": p[1].parse::<u16>().unwrap(), "username": p[2], "ssl": "prefer",
            }))
            .unwrap();
            let text = run_tool(
                Tool::Mysql,
                &config,
                p[3],
                ">",
                "select concat('qui=', current_user()) as r;\rexit\r",
            );
            assert!(text.contains(&format!("qui={}@", p[2])), "{text}");
        }
    }
}
