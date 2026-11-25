//! Journal de l'application, en fichiers : erreurs des commandes et des instructions SQL
//! (remontées par l'interface), erreurs non rattrapées de l'interface, paniques.
//!
//! Fichiers `datanuki.log` dans le dossier des journaux du système (macOS :
//! `~/Library/Logs/<identifiant>`, Windows : `%LOCALAPPDATA%\<identifiant>\logs`, Linux :
//! `~/.local/share/<identifiant>/logs`), 1 Mo au plus chacun, les 5 plus récents gardés.
//! Tout texte est nettoyé avant d'être écrit : identifiants dans les URL, mots de passe des
//! chaînes de connexion, jetons, en-têtes d'autorisation (voir [`sanitize`]). Les mots de
//! passe des connexions ne passent jamais par ici (trousseau du système).

use std::collections::VecDeque;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use log::LevelFilter;
use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_log::{RotationStrategy, Target, TargetKind, TimezoneStrategy};

/// Taille d'un fichier de journal avant rotation, et nombre de fichiers gardés.
const MAX_FILE_SIZE: u128 = 1_000_000;
const KEEP_FILES: usize = 5;

/// Greffon de journalisation : nos modules au niveau « info », les dépendances à partir
/// de « warn » (sans quoi les pilotes des bases noieraient le reste).
pub fn plugin<R: Runtime>() -> tauri::plugin::TauriPlugin<R> {
    let mut builder = tauri_plugin_log::Builder::new()
        .clear_targets()
        .target(Target::new(TargetKind::LogDir {
            file_name: Some("datanuki".into()),
        }))
        .max_file_size(MAX_FILE_SIZE)
        .rotation_strategy(RotationStrategy::KeepSome(KEEP_FILES))
        .timezone_strategy(TimezoneStrategy::UseLocal)
        .level(LevelFilter::Warn)
        .level_for("datanuki_lib", LevelFilter::Info)
        .level_for("datanuki_core", LevelFilter::Info)
        // Un avertissement par connexion SQL Server chiffrée sans vérifier le certificat :
        // c'est le mode SSL choisi pour la connexion (« Si possible » / « Exigé », comme
        // TrustServerCertificate=true), pas une anomalie ; il noyait le journal.
        .level_for("tiberius::client::tls_stream", LevelFilter::Error)
        .format(|out, message, record| {
            out.finish(format_args!(
                "{} {:<5} [{}] {}",
                chrono::Local::now().format("%Y-%m-%d %H:%M:%S%.3f"),
                record.level(),
                record.target(),
                sanitize(&message.to_string())
            ))
        });
    if cfg!(debug_assertions) {
        builder = builder.target(Target::new(TargetKind::Stdout));
    }
    builder.build()
}

/// Paniques notées dans le journal (avant le message habituel sur la sortie d'erreur).
pub fn install_panic_hook() {
    let default = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let location = info
            .location()
            .map(|l| format!(" ({}:{})", l.file(), l.line()))
            .unwrap_or_default();
        let payload = info
            .payload()
            .downcast_ref::<&str>()
            .map(|s| s.to_string())
            .or_else(|| info.payload().downcast_ref::<String>().cloned())
            .unwrap_or_else(|| "panique".into());
        log::error!("panique{location} : {payload}");
        default(info);
    }));
}

/// Dossier des journaux (créé au besoin), pour « Ouvrir le dossier des journaux ».
pub fn log_dir<R: Runtime>(app: &AppHandle<R>) -> Option<std::path::PathBuf> {
    let dir = app.path().app_log_dir().ok()?;
    let _ = std::fs::create_dir_all(&dir);
    Some(dir)
}

/// Niveau d'une entrée envoyée par l'interface.
#[derive(Debug, Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum FrontLevel {
    Error,
    Warn,
    Info,
}

/// Limite des entrées de l'interface : 60 par minute (une boucle d'erreurs ne remplit pas
/// le disque) ; les entrées écartées sont comptées et signalées à la suivante acceptée.
pub struct FrontLimiter {
    recent: Mutex<(VecDeque<Instant>, usize)>,
}

const FRONT_PER_MINUTE: usize = 60;

impl Default for FrontLimiter {
    fn default() -> Self {
        Self {
            recent: Mutex::new((VecDeque::new(), 0)),
        }
    }
}

impl FrontLimiter {
    /// `Some(écartées depuis la dernière acceptée)` si l'entrée peut être écrite.
    pub fn admit(&self, now: Instant) -> Option<usize> {
        let mut guard = self.recent.lock().ok()?;
        let (times, dropped) = &mut *guard;
        while times
            .front()
            .is_some_and(|t| now.duration_since(*t) > Duration::from_secs(60))
        {
            times.pop_front();
        }
        if times.len() >= FRONT_PER_MINUTE {
            *dropped += 1;
            return None;
        }
        times.push_back(now);
        Some(std::mem::take(dropped))
    }
}

/// Écrit une entrée de l'interface (message limité à 4 000 caractères).
pub fn log_front(limiter: &FrontLimiter, level: FrontLevel, message: &str) {
    let Some(dropped) = limiter.admit(Instant::now()) else {
        return;
    };
    if dropped > 0 {
        log::warn!(target: "datanuki_lib::interface", "{dropped} entrées de l'interface écartées (trop nombreuses)");
    }
    let text: String = message.chars().take(4000).collect();
    match level {
        FrontLevel::Error => log::error!(target: "datanuki_lib::interface", "{text}"),
        FrontLevel::Warn => log::warn!(target: "datanuki_lib::interface", "{text}"),
        FrontLevel::Info => log::info!(target: "datanuki_lib::interface", "{text}"),
    }
}

/// Retire d'un texte ce qui ne doit jamais finir dans un journal : identifiants dans les
/// URL (`postgres://utilisateur:secret@hôte` → `postgres://hôte`), mots de passe des chaînes
/// de connexion (`Password=…`, `Pwd=…`), valeurs des en-têtes `Authorization` et jetons
/// `Bearer`/`Basic`, mot de passe d'un `IDENTIFIED BY` (création d'un utilisateur Oracle).
pub fn sanitize(text: &str) -> String {
    let mut out = mask_after(&strip_userinfo(text), "authorization:", true);
    for marker in [
        "bearer ",
        "basic ",
        "token=",
        "password=",
        "pwd=",
        "identified by ",
    ] {
        out = mask_after(&out, marker, false);
    }
    out
}

/// `scheme://user:pass@host` → `scheme://host` (toutes les occurrences).
fn strip_userinfo(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(pos) = rest.find("://") {
        let (head, tail) = rest.split_at(pos + 3);
        out.push_str(head);
        // Fin de l'autorité : premier séparateur de chemin, d'espace ou de guillemet.
        let end = tail
            .find(|c: char| c == '/' || c.is_whitespace() || c == '\'' || c == '"' || c == '>')
            .unwrap_or(tail.len());
        let authority = &tail[..end];
        match authority.rfind('@') {
            Some(at) => out.push_str(&authority[at + 1..]),
            None => out.push_str(authority),
        }
        rest = &tail[end..];
    }
    out.push_str(rest);
    out
}

/// Masque le mot qui suit `marker` (insensible à la casse), ou toute la fin de la ligne
/// (`line` : valeur d'un en-tête).
fn mask_after(text: &str, marker: &str, line: bool) -> String {
    let lower = text.to_ascii_lowercase();
    let mut out = String::with_capacity(text.len());
    let mut last = 0;
    let mut search = 0;
    while let Some(found) = lower[search..].find(marker) {
        let start = search + found + marker.len();
        let skip = text[start..]
            .find(|c: char| !c.is_whitespace())
            .unwrap_or(text.len() - start);
        let value_start = start + skip;
        // Valeur entre guillemets (mot de passe Oracle, chaîne de connexion) : jusqu'au
        // guillemet fermant.
        let quote = text[value_start..]
            .chars()
            .next()
            .filter(|c| !line && (*c == '"' || *c == '\''));
        let value_end = if let Some(q) = quote {
            text[value_start + 1..]
                .find(q)
                .map_or(text.len(), |i| value_start + i + 2)
        } else {
            text[value_start..]
                .find(|c: char| {
                    if line {
                        c == '\n' || c == '\r'
                    } else {
                        c.is_whitespace() || c == '"' || c == '\'' || c == ',' || c == ';'
                    }
                })
                .map(|i| value_start + i)
                .unwrap_or(text.len())
        };
        if value_end > value_start {
            out.push_str(&text[last..value_start]);
            out.push_str("***");
            last = value_end;
        }
        search = value_end.max(start);
        if search >= text.len() {
            break;
        }
    }
    out.push_str(&text[last..]);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nettoie_les_secrets() {
        assert_eq!(
            sanitize("connexion postgres://moi:secret@db.local:5432/app refusée"),
            "connexion postgres://db.local:5432/app refusée"
        );
        assert_eq!(
            sanitize("Server=db;User Id=sa;Password=S3cret!;Encrypt=true"),
            "Server=db;User Id=sa;Password=***;Encrypt=true"
        );
        assert_eq!(sanitize("uid=sa;pwd=abc"), "uid=sa;pwd=***");
        assert_eq!(
            sanitize("CREATE USER app IDENTIFIED BY \"Tr0p $ecret\" DEFAULT TABLESPACE users"),
            "CREATE USER app IDENTIFIED BY *** DEFAULT TABLESPACE users"
        );
        assert_eq!(
            sanitize("ALTER USER app IDENTIFIED BY s3cret"),
            "ALTER USER app IDENTIFIED BY ***"
        );
        assert_eq!(
            sanitize("Authorization: Bearer abc.def.ghi\nsuite"),
            "Authorization: ***\nsuite"
        );
        assert_eq!(sanitize("rien à cacher"), "rien à cacher");
    }

    #[test]
    fn limite_les_entrees_de_l_interface() {
        let limiter = FrontLimiter::default();
        let now = Instant::now();
        for _ in 0..FRONT_PER_MINUTE {
            assert_eq!(limiter.admit(now), Some(0));
        }
        assert_eq!(limiter.admit(now), None);
        assert_eq!(limiter.admit(now), None);
        assert_eq!(limiter.admit(now + Duration::from_secs(61)), Some(2));
    }
}
