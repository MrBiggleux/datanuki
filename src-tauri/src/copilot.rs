//! Fournisseur GitHub Copilot : la demande passe par GitHub Copilot CLI (`copilot`),
//! installée et connectée par l'utilisateur (`copilot login`, ou la session de `gh`). Datanuki
//! ne voit aucun jeton : la CLI s'authentifie seule, et l'usage est décompté de l'abonnement
//! Copilot de l'utilisateur (ou de son entreprise).
//!
//! Mode non interactif, sans aucun outil (`--available-tools none`) : le modèle ne peut ni
//! lire, ni écrire, ni lancer de commande ; il répond seulement. La demande est passée sur
//! l'entrée standard (pas de limite de longueur de la ligne de commande sous Windows), la
//! réponse lue au fil de l'eau sur la sortie (`-s` : la réponse seule).

use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use datanuki_core::{err, Error};
use serde::Serialize;

use crate::ai::{AiText, Prompt};

/// Délai maximal d'une demande (au-delà, la CLI est arrêtée).
const TIMEOUT: Duration = Duration::from_secs(300);

#[cfg(windows)]
const NAMES: &[&str] = &["copilot.exe", "copilot.cmd"];
#[cfg(not(windows))]
const NAMES: &[&str] = &["copilot"];

/// Dossiers où chercher la CLI en plus du PATH : une application lancée depuis le Finder
/// (macOS) ou un raccourci n'hérite pas du PATH du terminal (Homebrew, npm…).
fn extra_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    let home =
        std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from);
    if cfg!(windows) {
        if let Some(appdata) = std::env::var_os("APPDATA") {
            dirs.push(Path::new(&appdata).join("npm"));
        }
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            let local = Path::new(&local);
            dirs.push(local.join("Microsoft").join("WinGet").join("Links"));
            dirs.push(local.join("Programs").join("GitHub Copilot CLI"));
        }
    } else {
        dirs.push("/opt/homebrew/bin".into());
        dirs.push("/usr/local/bin".into());
        if let Some(home) = &home {
            dirs.push(home.join(".local/bin"));
            dirs.push(home.join(".npm-global/bin"));
            dirs.push(home.join(".volta/bin"));
        }
    }
    dirs
}

/// PATH donné à la CLI : celui de Datanuki, complété des dossiers usuels (la version npm
/// de la CLI a besoin de `node`, souvent rangé à côté).
fn search_path() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).collect())
        .unwrap_or_default();
    for dir in extra_dirs() {
        if !dirs.contains(&dir) {
            dirs.push(dir);
        }
    }
    dirs
}

/// Chemin de la CLI, si elle est installée.
pub fn program() -> Option<PathBuf> {
    search_path()
        .into_iter()
        .flat_map(|dir| NAMES.iter().map(move |name| dir.join(name)))
        .find(|path| path.is_file())
}

fn command(program: &Path) -> Command {
    let mut cmd = Command::new(program);
    if let Ok(path) = std::env::join_paths(search_path()) {
        cmd.env("PATH", path);
    }
    cmd.env("NO_COLOR", "1");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW : pas de console qui s'affiche
    }
    cmd
}

/// État de la CLI pour les réglages : installée ou non, sa version et sa connexion.
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CopilotStatus {
    pub installed: bool,
    pub version: Option<String>,
    /// Identification que la CLI utilisera (`None` : aucune trouvée, connexion à faire).
    pub auth: Option<CopilotAuth>,
}

/// D'où la CLI tire son identification, dans son ordre de recherche.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum CopilotAuthSource {
    /// Variable d'environnement (`COPILOT_GITHUB_TOKEN`, `GH_TOKEN`, `GITHUB_TOKEN`).
    Env,
    /// Compte connecté par `copilot login` (jeton dans le trousseau du système).
    Login,
    /// Session de GitHub CLI (`gh auth login`).
    Gh,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CopilotAuth {
    pub source: CopilotAuthSource,
    /// Identifiant GitHub, s'il est connu.
    pub login: Option<String>,
    /// Hôte (`https://github.com`, GHE…) ou nom de la variable d'environnement.
    pub detail: Option<String>,
}

/// Variables lues par la CLI avant tout (la première non vide l'emporte).
const TOKEN_VARS: [&str; 3] = ["COPILOT_GITHUB_TOKEN", "GH_TOKEN", "GITHUB_TOKEN"];

/// Compte retenu par `copilot login` d'après `config.json` : le dernier connecté s'il est
/// toujours dans la liste des comptes, sinon le premier ; ou un jeton rangé dans le
/// fichier faute de trousseau. Le jeton lui-même n'est jamais lu. Les versions 1.x de la
/// CLI écrivent les clés en camelCase (`lastLoggedInUser`, `loggedInUsers`,
/// `copilotTokens`), les précédentes en snake_case : les deux sont lues.
fn login_from_config(text: &str) -> Option<CopilotAuth> {
    // Le fichier peut commencer par des lignes de commentaire (`//`).
    let json: String = text
        .lines()
        .filter(|l| !l.trim_start().starts_with("//"))
        .collect::<Vec<_>>()
        .join("\n");
    let value: serde_json::Value = serde_json::from_str(&json).ok()?;
    let user = |v: &serde_json::Value| {
        let login = v["login"].as_str().filter(|s| !s.trim().is_empty())?;
        Some((login.to_string(), v["host"].as_str().map(str::to_string)))
    };
    // Première clé présente parmi ses deux orthographes.
    let key = |camel: &str, snake: &str| {
        let v = &value[camel];
        if v.is_null() {
            value[snake].clone()
        } else {
            v.clone()
        }
    };
    let users: Option<Vec<(String, Option<String>)>> = key("loggedInUsers", "logged_in_users")
        .as_array()
        .map(|list| list.iter().filter_map(user).collect());
    let last = user(&key("lastLoggedInUser", "last_logged_in_user"));
    let chosen = match (&users, last) {
        (Some(users), Some(last)) if users.iter().any(|u| u.0 == last.0) => Some(last),
        (Some(users), _) => users.first().cloned(),
        (None, last) => last,
    };
    if let Some((login, host)) = chosen {
        return Some(CopilotAuth {
            source: CopilotAuthSource::Login,
            login: Some(login),
            detail: host,
        });
    }
    let has_tokens = match &key("copilotTokens", "copilot_tokens") {
        serde_json::Value::String(s) => !s.trim().is_empty(),
        serde_json::Value::Object(o) => !o.is_empty(),
        _ => false,
    };
    has_tokens.then_some(CopilotAuth {
        source: CopilotAuthSource::Login,
        login: None,
        detail: None,
    })
}

/// Compte de GitHub CLI pour github.com d'après `hosts.yml` (seule la ligne `user:` est
/// lue : un éventuel jeton du fichier est ignoré).
fn login_from_gh_hosts(text: &str) -> Option<CopilotAuth> {
    let mut in_github = false;
    for line in text.lines() {
        if !line.starts_with(' ') && !line.starts_with('\t') {
            in_github = line.trim_end() == "github.com:";
            continue;
        }
        if in_github {
            if let Some(user) = line.trim().strip_prefix("user:") {
                let user = user.trim().trim_matches(['"', '\'']);
                if !user.is_empty() {
                    return Some(CopilotAuth {
                        source: CopilotAuthSource::Gh,
                        login: Some(user.to_string()),
                        detail: Some("github.com".into()),
                    });
                }
            }
        }
    }
    None
}

fn home() -> Option<PathBuf> {
    std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from)
}

/// Fichier de configuration de Copilot CLI (`COPILOT_HOME`, sinon `~/.copilot`).
fn copilot_config() -> Option<PathBuf> {
    let dir = std::env::var_os("COPILOT_HOME")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .or_else(|| home().map(|h| h.join(".copilot")))?;
    Some(dir.join("config.json"))
}

/// `hosts.yml` de GitHub CLI (`GH_CONFIG_DIR`, sinon son dossier de configuration).
fn gh_hosts() -> Option<PathBuf> {
    let env = |name: &str| {
        std::env::var_os(name)
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
    };
    let dir = env("GH_CONFIG_DIR").or_else(|| {
        if cfg!(windows) {
            env("APPDATA").map(|d| d.join("GitHub CLI"))
        } else {
            env("XDG_CONFIG_HOME")
                .map(|d| d.join("gh"))
                .or_else(|| home().map(|h| h.join(".config").join("gh")))
        }
    })?;
    Some(dir.join("hosts.yml"))
}

/// Identification que la CLI utilisera, dans son ordre de recherche ; locale, sans réseau
/// ni requête facturée (elle ne dit pas si le jeton est encore accepté).
pub fn auth() -> Option<CopilotAuth> {
    if let Some(var) = TOKEN_VARS
        .iter()
        .find(|v| std::env::var_os(v).is_some_and(|x| !x.is_empty()))
    {
        return Some(CopilotAuth {
            source: CopilotAuthSource::Env,
            login: None,
            detail: Some((*var).to_string()),
        });
    }
    config_auth().or_else(|| {
        let text = std::fs::read_to_string(gh_hosts()?).ok()?;
        login_from_gh_hosts(&text)
    })
}

/// Compte connecté par `copilot login`, d'après son `config.json`.
fn config_auth() -> Option<CopilotAuth> {
    let text = std::fs::read_to_string(copilot_config()?).ok()?;
    login_from_config(&text)
}

/// Cherche la CLI et lit sa version (rapide, sans réseau ni requête facturée).
pub fn status() -> CopilotStatus {
    let Some(program) = program() else {
        return CopilotStatus::default();
    };
    let version = command(&program)
        .arg("--version")
        .stdin(Stdio::null())
        .output()
        .ok()
        .filter(|o| o.status.success())
        .and_then(|o| {
            let text = String::from_utf8_lossy(&o.stdout).into_owned();
            text.split_whitespace()
                .find(|w| w.chars().next().is_some_and(|c| c.is_ascii_digit()))
                .map(|v| v.trim_end_matches('.').to_string())
        });
    CopilotStatus {
        installed: true,
        version,
        auth: auth(),
    }
}

/// Code à saisir sur GitHub pour connecter la CLI (flux « device code »).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceCode {
    /// Code à usage unique (« 1234-ABCD »).
    pub code: String,
    /// Page où le saisir (`https://github.com/login/device`).
    pub url: String,
}

/// Page de saisie du code si la CLI ne la donne pas (GitHub.com).
const DEVICE_URL: &str = "https://github.com/login/device";

/// Délai laissé à la CLI pour se terminer une fois la connexion constatée.
const LOGIN_GRACE: Duration = Duration::from_secs(8);

/// Demande d'arrêt de la connexion en cours (bouton « Annuler »).
static LOGIN_CANCEL: AtomicBool = AtomicBool::new(false);

/// Arrête la connexion en cours, s'il y en a une.
pub fn cancel_login() {
    LOGIN_CANCEL.store(true, Ordering::SeqCst);
}

/// Sortie de la CLI sans séquences d'échappement ANSI (couleurs, styles).
fn strip_ansi(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\u{1b}' {
            if chars.peek() == Some(&'[') {
                chars.next();
                // Paramètres puis une lettre finale.
                for c in chars.by_ref() {
                    if c.is_ascii_alphabetic() {
                        break;
                    }
                }
            }
            continue;
        }
        out.push(c);
    }
    out
}

/// Code et page de saisie dans la sortie de `copilot login --device-code` : « To
/// authenticate, visit https://github.com/login/device and enter code 1234-5678 ».
fn device_code(output: &str) -> Option<DeviceCode> {
    let text = strip_ansi(output);
    let trim = |w: &str| {
        w.trim_matches(|c: char| !c.is_ascii_alphanumeric() && c != '/' && c != '-')
            .to_string()
    };
    let words: Vec<String> = text.split_whitespace().map(trim).collect();
    let code = words.iter().find(|w| {
        let parts: Vec<&str> = w.split('-').collect();
        parts.len() == 2
            && parts.iter().all(|p| {
                p.len() == 4
                    && p.chars()
                        .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit())
            })
    })?;
    let url = text
        .split_whitespace()
        .find(|w| w.starts_with("http") && w.contains("/login/device"))
        .map(|w| {
            w.trim_end_matches(|c: char| ".,;:)\"'".contains(c))
                .to_string()
        })
        .unwrap_or_else(|| DEVICE_URL.to_string());
    Some(DeviceCode {
        code: code.clone(),
        url,
    })
}

/// Lit un flux de la CLI au fil de l'eau et transmet chaque morceau (texte brut).
fn forward(mut stream: impl Read + Send + 'static, tx: std::sync::mpsc::Sender<String>) {
    std::thread::spawn(move || {
        let mut buf = [0u8; 1024];
        while let Ok(n) = stream.read(&mut buf) {
            if n == 0
                || tx
                    .send(String::from_utf8_lossy(&buf[..n]).into_owned())
                    .is_err()
            {
                break;
            }
        }
    });
}

/// Délai maximal d'une connexion : le code de GitHub reste valable 15 minutes.
const LOGIN_TIMEOUT: Duration = Duration::from_secs(900);

/// Connexion de la CLI au compte GitHub par code (`copilot login --device-code`) : la CLI
/// affiche un code à usage unique, transmis à `on_code` pour que l'interface le montre ;
/// l'utilisateur le saisit sur GitHub, et la CLI se termine une fois l'accès autorisé (au
/// plus `LOGIN_TIMEOUT`). Le flux « navigateur » (`--web-flow`) finit parfois sur une erreur
/// 500 de GitHub : il n'est plus utilisé.
pub fn login(on_code: impl Fn(DeviceCode)) -> Result<(), Error> {
    let program = program().ok_or_else(|| err!(CopilotMissing))?;
    LOGIN_CANCEL.store(false, Ordering::SeqCst);
    match login_with(&program, &["login", "--device-code"], &on_code) {
        // CLI antérieure à `--device-code` (avant 1.0.77) : le code y était le seul flux.
        Err(e) if unknown_option(e.detail.as_deref().unwrap_or_default()) => {
            login_with(&program, &["login"], &on_code)
        }
        other => other,
    }
}

/// Option refusée par une ancienne version de la CLI.
fn unknown_option(output: &str) -> bool {
    let lower = output.to_lowercase();
    lower.contains("unknown option") || lower.contains("unknown argument")
}

fn login_with(program: &Path, args: &[&str], on_code: &impl Fn(DeviceCode)) -> Result<(), Error> {
    let mut child = command(program)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| {
            err!(AiProvider)
                .subject("copilot login")
                .detail(e.to_string())
        })?;
    // Le code peut arriver sur l'une ou l'autre sortie : les deux sont lues ensemble.
    let (tx, rx) = std::sync::mpsc::channel();
    if let Some(stdout) = child.stdout.take() {
        forward(stdout, tx.clone());
    }
    if let Some(stderr) = child.stderr.take() {
        forward(stderr, tx);
    }
    let mut output = String::new();
    let mut shown = false;
    let started = Instant::now();
    // Compte avant la connexion : un changement dans `config.json` signale qu'elle a abouti,
    // même si la CLI tarde à se terminer (le jeton reste à son seul usage).
    let before = config_auth();
    let mut signed_in: Option<Instant> = None;
    let mut ticks = 0u32;
    let stop = |child: &mut Child| {
        let _ = child.kill();
        let _ = child.wait();
    };
    loop {
        while let Ok(chunk) = rx.try_recv() {
            output.push_str(&chunk);
        }
        if !shown {
            if let Some(code) = device_code(&output) {
                shown = true;
                on_code(code);
            }
        }
        // Connexion aboutie : message de la CLI, ou compte apparu dans sa configuration
        // (relue chaque seconde environ).
        ticks += 1;
        if signed_in.is_none()
            && (output.contains("Signed in successfully")
                || (ticks.is_multiple_of(7)
                    && config_auth().is_some_and(|now| Some(now) != before)))
        {
            signed_in = Some(Instant::now());
        }
        if let Some(status) = child
            .try_wait()
            .map_err(|e| err!(Io).detail(e.to_string()))?
        {
            if status.success() {
                return Ok(());
            }
            // Dernière sortie (message d'erreur), le temps que les lecteurs la transmettent.
            std::thread::sleep(Duration::from_millis(100));
            while let Ok(chunk) = rx.try_recv() {
                output.push_str(&chunk);
            }
            let detail = strip_ansi(&output).trim().to_string();
            return Err(err!(AiProvider).subject("copilot login").detail(detail));
        }
        if LOGIN_CANCEL.swap(false, Ordering::SeqCst) {
            stop(&mut child);
            // L'interface sait qu'elle a annulé : elle ne montre pas cette erreur.
            return Err(err!(AiProvider).subject("copilot login").detail("annulé"));
        }
        // Connectée mais la CLI ne se termine pas : arrêtée après un court délai (le temps
        // d'enregistrer le jeton et de vérifier la politique de l'organisation).
        if signed_in.is_some_and(|at| at.elapsed() > LOGIN_GRACE) {
            stop(&mut child);
            return Ok(());
        }
        if started.elapsed() > LOGIN_TIMEOUT {
            stop(&mut child);
            let said = strip_ansi(&output);
            let detail = match said.trim() {
                "" => "délai dépassé".to_string(),
                text => format!("délai dépassé — {text}"),
            };
            return Err(err!(AiProvider).subject("copilot login").detail(detail));
        }
        std::thread::sleep(Duration::from_millis(150));
    }
}

/// Délai maximal de la lecture des modèles (démarrage de la CLI et appel à GitHub compris).
const MODELS_TIMEOUT: Duration = Duration::from_secs(45);

/// Modèles que l'abonnement propose, `auto` en tête : la CLI ne les liste que dans une session
/// (`/model`), ou à l'ouverture d'une session de son serveur ACP (`copilot --acp`), par
/// messages JSON d'une ligne. Aucune demande n'est envoyée à un modèle. Bloquant.
pub fn models() -> Result<Vec<String>, Error> {
    let program = program().ok_or_else(|| err!(CopilotMissing))?;
    models_with(&program, MODELS_TIMEOUT)
}

fn models_with(program: &Path, timeout: Duration) -> Result<Vec<String>, Error> {
    let failed = |detail: String| err!(AiProvider).subject("GitHub Copilot").detail(detail);
    // Dossier de travail vide, comme pour une demande : rien d'un dépôt n'est chargé.
    let work = std::env::temp_dir().join("datanuki-copilot");
    std::fs::create_dir_all(&work).map_err(|e| err!(Io).detail(e.to_string()))?;
    let mut child = command(program)
        .args([
            "--acp",
            "--no-custom-instructions",
            "--disable-builtin-mcps",
            "--log-level",
            "none",
        ])
        .current_dir(&work)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| failed(e.to_string()))?;
    let (tx, rx) = std::sync::mpsc::channel();
    if let Some(stdout) = child.stdout.take() {
        std::thread::spawn(move || {
            use std::io::BufRead;
            for line in std::io::BufReader::new(stdout).lines() {
                let Ok(line) = line else { break };
                if tx.send(line).is_err() {
                    break;
                }
            }
        });
    }
    let mut stderr = child.stderr.take();
    let errors = std::thread::spawn(move || {
        let mut text = String::new();
        if let Some(stderr) = stderr.as_mut() {
            let _ = stderr.read_to_string(&mut text);
        }
        text
    });
    let requests = [
        serde_json::json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize",
            "params": { "protocolVersion": 1, "clientCapabilities": {} } }),
        serde_json::json!({ "jsonrpc": "2.0", "id": 2, "method": "session/new",
            "params": { "cwd": work, "mcpServers": [] } }),
    ];
    let mut stdin = child.stdin.take();
    let deadline = Instant::now() + timeout;
    let mut answer = None;
    for request in &requests {
        // Écriture refusée : la CLI s'est arrêtée (option inconnue), son erreur est lue après.
        let sent = stdin
            .as_mut()
            .is_some_and(|s| writeln!(s, "{request}").and_then(|()| s.flush()).is_ok());
        answer = sent
            .then(|| wait_answer(&rx, &request["id"], deadline))
            .flatten();
        if answer.as_ref().is_none_or(|a| a.get("error").is_some()) {
            break;
        }
    }
    // Entrée fermée : le serveur se termine seul ; arrêté sinon.
    drop(stdin);
    for _ in 0..10 {
        if matches!(child.try_wait(), Ok(Some(_))) {
            break;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    let _ = child.kill();
    let _ = child.wait();
    match answer {
        Some(answer) => models_of(&answer),
        None if Instant::now() >= deadline => Err(err!(AiTimeout).subject("GitHub Copilot")),
        None => Err(failure(&strip_ansi(&errors.join().unwrap_or_default()))),
    }
}

/// Réponse au message `id` ; les notifications du serveur sont sautées.
fn wait_answer(
    lines: &std::sync::mpsc::Receiver<String>,
    id: &serde_json::Value,
    deadline: Instant,
) -> Option<serde_json::Value> {
    loop {
        let left = deadline.saturating_duration_since(Instant::now());
        let line = lines.recv_timeout(left).ok()?;
        if let Ok(value) = serde_json::from_str::<serde_json::Value>(&line) {
            if value.get("id") == Some(id) && value.get("method").is_none() {
                return Some(value);
            }
        }
    }
}

/// Modèles d'une réponse à `session/new` : `models.availableModels`, ou l'option « model » de
/// `configOptions` (forme qui la remplace dans ACP). Ceux que l'organisation interdit
/// (`copilotEnablement: disabled`) sont écartés : Copilot les refuserait.
fn models_of(answer: &serde_json::Value) -> Result<Vec<String>, Error> {
    if let Some(error) = answer.get("error") {
        let message = error["message"].as_str().unwrap_or_default();
        // -32000 : « Authentication required » dans ACP.
        if error["code"] == -32000 || message.to_lowercase().contains("authentication") {
            return Err(err!(CopilotLogin).detail(message.to_string()));
        }
        return Err(failure(message));
    }
    let result = &answer["result"];
    let (list, key) = match result["models"]["availableModels"].as_array() {
        Some(list) => (Some(list), "modelId"),
        None => (
            result["configOptions"].as_array().and_then(|options| {
                options
                    .iter()
                    .find(|o| o["category"] == "model" || o["id"] == "model")?["options"]
                    .as_array()
            }),
            "value",
        ),
    };
    let mut models = vec!["auto".to_string()];
    for model in list.into_iter().flatten() {
        let Some(id) = model[key].as_str() else {
            continue;
        };
        let allowed = model["_meta"]["copilotEnablement"] != "disabled";
        if allowed && !id.is_empty() && !models.iter().any(|m| m == id) {
            models.push(id.to_string());
        }
    }
    Ok(models)
}

/// Texte envoyé à la CLI : la consigne puis la demande. La CLI garde sa propre consigne
/// d'agent ; la nôtre, dans le message, lui dit de répondre directement.
pub fn prompt_text(prompt: &Prompt) -> String {
    format!(
        "<instructions>\n{}\n\nYou have no tools: answer directly with the requested output \
         only, whatever its length.\n</instructions>\n\n{}\n",
        prompt.system, prompt.user
    )
}

/// Erreur d'après la sortie d'erreur de la CLI.
fn failure(stderr: &str) -> Error {
    let text = stderr.trim();
    let lower = text.to_lowercase();
    if lower.contains("no authentication information")
        || lower.contains("could not be validated")
        || lower.contains("/login")
        || lower.contains("not authenticated")
    {
        return err!(CopilotLogin).detail(text.to_string());
    }
    if lower.contains("rate limit") || lower.contains("quota") {
        return err!(AiBusy)
            .subject("GitHub Copilot")
            .detail(text.to_string());
    }
    err!(AiProvider)
        .subject("GitHub Copilot")
        .detail(text.to_string())
}

/// Ajoute à `pending` les octets lus et rend le texte complet (un caractère UTF-8 coupé
/// entre deux lectures attend la suivante).
fn take_text(pending: &mut Vec<u8>, bytes: &[u8]) -> String {
    pending.extend_from_slice(bytes);
    let valid = match std::str::from_utf8(pending) {
        Ok(_) => pending.len(),
        Err(e) if e.error_len().is_none() => e.valid_up_to(),
        // Octets invalides : remplacés, rien n'est retenu.
        Err(_) => pending.len(),
    };
    let text = String::from_utf8_lossy(&pending[..valid]).into_owned();
    pending.drain(..valid);
    text
}

/// Envoie `prompt` à Copilot (`model` : `auto` ou vide pour laisser Copilot choisir) ;
/// `on_text` reçoit chaque morceau de texte. Bloquant : à lancer hors du fil principal.
pub fn complete(
    model: &str,
    prompt: &Prompt,
    cancel: Arc<AtomicBool>,
    mut on_text: impl FnMut(&str),
) -> Result<AiText, Error> {
    let program = program().ok_or_else(|| err!(CopilotMissing))?;
    // Dossier de travail vide : rien d'un dépôt n'est chargé (instructions, skills…).
    let work = std::env::temp_dir().join("datanuki-copilot");
    std::fs::create_dir_all(&work).map_err(|e| err!(Io).detail(e.to_string()))?;
    let mut cmd = command(&program);
    cmd.args([
        "-s",
        "--no-color",
        "--stream",
        "on",
        "--available-tools",
        "none",
        "--no-custom-instructions",
        "--disable-builtin-mcps",
        "--no-ask-user",
        "--log-level",
        "none",
    ]);
    let model = model.trim();
    if !model.is_empty() && model != "auto" {
        cmd.args(["--model", model]);
    }
    let mut child: Child = cmd
        .current_dir(&work)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| err!(AiProvider).subject("copilot").detail(e.to_string()))?;

    // Entrée et sortie d'erreur dans leurs fils : une longue demande ne bloque pas la
    // lecture de la réponse (tampons des tubes limités).
    let input = prompt_text(prompt);
    let mut stdin = child.stdin.take();
    let writer = std::thread::spawn(move || {
        if let Some(stdin) = stdin.as_mut() {
            let _ = stdin.write_all(input.as_bytes());
        }
        drop(stdin);
    });
    let mut stderr = child.stderr.take();
    let errors = std::thread::spawn(move || {
        let mut text = String::new();
        if let Some(stderr) = stderr.as_mut() {
            let _ = stderr.read_to_string(&mut text);
        }
        text
    });
    let mut stdout = child.stdout.take().ok_or_else(|| err!(Io))?;

    // Surveillance : annulation demandée ou délai dépassé, la CLI est arrêtée (la lecture
    // de la sortie se termine alors d'elle-même).
    let child = Arc::new(Mutex::new(child));
    let done = Arc::new(AtomicBool::new(false));
    let stopped = Arc::new(AtomicBool::new(false));
    let watcher = {
        let child = child.clone();
        let done = done.clone();
        let stopped = stopped.clone();
        let cancel = cancel.clone();
        let started = Instant::now();
        std::thread::spawn(move || {
            while !done.load(Ordering::Relaxed) {
                if cancel.load(Ordering::Relaxed) || started.elapsed() > TIMEOUT {
                    stopped.store(true, Ordering::Relaxed);
                    if let Ok(mut child) = child.lock() {
                        let _ = child.kill();
                    }
                    break;
                }
                std::thread::sleep(Duration::from_millis(100));
            }
        })
    };

    let mut out = AiText::default();
    let mut pending = Vec::new();
    let mut buf = [0u8; 4096];
    loop {
        match stdout.read(&mut buf) {
            Ok(0) | Err(_) => break,
            Ok(n) => {
                let text = take_text(&mut pending, &buf[..n]);
                if !text.is_empty() {
                    out.text.push_str(&text);
                    on_text(&text);
                }
            }
        }
    }
    let status = child
        .lock()
        .map_err(|e| err!(Task).detail(e.to_string()))?
        .wait()
        .map_err(|e| err!(Io).detail(e.to_string()))?;
    done.store(true, Ordering::Relaxed);
    let _ = watcher.join();
    let _ = writer.join();
    let stderr = errors.join().unwrap_or_default();
    if stopped.load(Ordering::Relaxed) {
        out.cancelled = cancel.load(Ordering::Relaxed);
        if !out.cancelled {
            return Err(err!(AiTimeout).subject("GitHub Copilot"));
        }
        return Ok(out);
    }
    if !status.success() {
        return Err(failure(&stderr));
    }
    // `-s` termine la réponse par une fin de ligne.
    let trimmed = out.text.trim_end().len();
    out.text.truncate(trimmed);
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn texte_coupe_entre_deux_lectures() {
        let mut pending = Vec::new();
        let bytes = "é".as_bytes();
        assert_eq!(take_text(&mut pending, &[b'a', bytes[0]]), "a");
        assert_eq!(take_text(&mut pending, &bytes[1..]), "é");
        assert!(pending.is_empty());
    }

    #[test]
    fn erreurs_de_la_cli() {
        assert_eq!(
            failure("Error: No authentication information found.").code,
            datanuki_core::ErrorCode::CopilotLogin
        );
        assert_eq!(
            failure("Error: model unknown").code,
            datanuki_core::ErrorCode::AiProvider
        );
    }

    /// Réponses de Copilot CLI 1.0.129 (`session/new`), raccourcies.
    #[test]
    fn modeles_de_l_abonnement() {
        let answer = serde_json::json!({ "id": 2, "result": { "models": { "availableModels": [
            { "modelId": "auto", "name": "Auto" },
            { "modelId": "claude-sonnet", "name": "Claude Sonnet",
              "_meta": { "copilotUsage": "1x", "copilotEnablement": "enabled" } },
            { "modelId": "interdit", "_meta": { "copilotEnablement": "disabled" } },
            { "modelId": "gpt", "name": "GPT" } ], "currentModelId": "auto" } } });
        assert_eq!(
            models_of(&answer).unwrap(),
            ["auto", "claude-sonnet", "gpt"]
        );
        let options = serde_json::json!({ "result": { "configOptions": [
            { "id": "mode", "category": "mode", "options": [{ "value": "agent" }] },
            { "id": "model", "category": "model",
              "options": [{ "value": "auto" }, { "value": "gpt" }] } ] } });
        assert_eq!(models_of(&options).unwrap(), ["auto", "gpt"]);
        let refused = serde_json::json!({ "error": { "code": -32000, "message": "Authentication required" } });
        assert_eq!(
            models_of(&refused).unwrap_err().code,
            datanuki_core::ErrorCode::CopilotLogin
        );
    }

    /// Fausse CLI : dialogue complet, puis une ancienne version qui ne connaît pas `--acp`.
    #[cfg(unix)]
    #[test]
    fn modeles_demandes_a_la_cli() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let script = |name: &str, body: &str| {
            let path = dir.path().join(name);
            std::fs::write(&path, format!("#!/bin/sh\n{body}\n")).unwrap();
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
            path
        };
        let good = script(
            "copilot",
            r#"read a; echo '{"jsonrpc":"2.0","id":1,"result":{}}'
read b; echo '{"jsonrpc":"2.0","method":"session/update","params":{}}'
echo '{"jsonrpc":"2.0","id":2,"result":{"models":{"availableModels":[{"modelId":"gpt"}]}}}'
read c"#,
        );
        let timeout = Duration::from_secs(20);
        assert_eq!(models_with(&good, timeout).unwrap(), ["auto", "gpt"]);
        let old = script(
            "ancienne",
            "echo \"error: unknown option '--acp'\" >&2; exit 1",
        );
        let error = models_with(&old, timeout).unwrap_err();
        assert_eq!(error.code, datanuki_core::ErrorCode::AiProvider);
        let mute = script("muette", "exec sleep 30");
        let error = models_with(&mute, Duration::from_millis(300)).unwrap_err();
        assert_eq!(error.code, datanuki_core::ErrorCode::AiTimeout);
    }

    /// Vraie CLI : `DATANUKI_TEST_COPILOT=/chemin/copilot`, connectée ou avec un fournisseur
    /// personnel (`COPILOT_PROVIDER_BASE_URL`, `COPILOT_MODEL`).
    #[test]
    #[ignore]
    fn modeles_de_la_vraie_cli() {
        if let Ok(path) = std::env::var("DATANUKI_TEST_COPILOT") {
            let models = models_with(Path::new(&path), MODELS_TIMEOUT).unwrap();
            println!("{models:?}");
            assert!(models.len() > 1);
        }
    }

    #[test]
    fn demande_envoyee() {
        let text = prompt_text(&Prompt {
            system: "Sois bref.".into(),
            user: "<diff>\n+a\n</diff>".into(),
            max_tokens: 10,
            effort: "low",
        });
        assert!(text.starts_with("<instructions>\nSois bref."));
        assert!(text.ends_with("<diff>\n+a\n</diff>\n"));
    }

    #[test]
    fn code_de_connexion() {
        let out = "\u{1b}[1mTo authenticate, visit https://github.com/login/device and enter code \
                   \u{1b}[33m1A2B-3C4D\u{1b}[0m.\nWaiting for authorization...";
        assert_eq!(
            device_code(out),
            Some(DeviceCode {
                code: "1A2B-3C4D".into(),
                url: "https://github.com/login/device".into(),
            })
        );
        // Code seul (autre hôte non indiqué) : page de GitHub.com.
        assert_eq!(
            device_code("enter code ABCD-1234").map(|c| c.url),
            Some(DEVICE_URL.to_string())
        );
        assert_eq!(device_code("Waiting for authorization..."), None);
        assert_eq!(device_code("version 1.0-beta"), None);
        assert!(unknown_option("error: unknown option '--device-code'"));
    }

    #[test]
    fn compte_de_copilot_login_1_x() {
        // Copilot CLI 1.x : clés en camelCase.
        let config = r#"{
  "lastLoggedInUser": { "host": "https://github.com", "login": "MrBiggleux" },
  "loggedInUsers": [{ "host": "https://github.com", "login": "MrBiggleux" }],
  "trustedFolders": []
}"#;
        let auth = login_from_config(config).unwrap();
        assert_eq!(auth.source, CopilotAuthSource::Login);
        assert_eq!(auth.login.as_deref(), Some("MrBiggleux"));
        assert_eq!(auth.detail.as_deref(), Some("https://github.com"));
        let tokens = login_from_config(r#"{ "copilotTokens": { "https://github.com:x": "…" } }"#);
        assert!(tokens.is_some_and(|a| a.login.is_none()));
        assert_eq!(login_from_config(r#"{ "trustedFolders": [] }"#), None);
    }

    #[test]
    fn compte_de_copilot_login() {
        let config = r#"// Fichier de Copilot CLI
{
  "banner": "never",
  "last_logged_in_user": { "host": "https://github.com", "login": "MrBiggleux" },
  "logged_in_users": [
    { "host": "https://github.com", "login": "autre" },
    { "host": "https://github.com", "login": "MrBiggleux" }
  ]
}"#;
        let auth = login_from_config(config).unwrap();
        assert_eq!(auth.source, CopilotAuthSource::Login);
        assert_eq!(auth.login.as_deref(), Some("MrBiggleux"));
        // Déconnecté : le dernier compte n'est plus dans la liste.
        let logged_out =
            r#"{ "last_logged_in_user": { "login": "MrBiggleux" }, "logged_in_users": [] }"#;
        assert_eq!(login_from_config(logged_out), None);
        // Jeton rangé dans le fichier faute de trousseau.
        let file_token = r#"{ "copilot_tokens": { "https://github.com:moi": "…" } }"#;
        assert_eq!(login_from_config(file_token).unwrap().login, None);
        assert_eq!(login_from_config(r#"{ "theme": "dark" }"#), None);
        assert_eq!(login_from_config("pas du json"), None);
    }

    #[test]
    fn session_de_github_cli() {
        let hosts = "github.example.com:\n    user: pro\ngithub.com:\n    git_protocol: https\n    users:\n        moi:\n    user: moi\n";
        let auth = login_from_gh_hosts(hosts).unwrap();
        assert_eq!(
            (auth.source, auth.login.as_deref()),
            (CopilotAuthSource::Gh, Some("moi"))
        );
        assert_eq!(
            login_from_gh_hosts("github.example.com:\n    user: pro\n"),
            None
        );
    }
}
