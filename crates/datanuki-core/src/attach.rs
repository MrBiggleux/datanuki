//! Bases attachées à un onglet DuckDB (issue #15, phase 2) : une connexion enregistrée
//! (PostgreSQL, MySQL / MariaDB, SQLite, fichier DuckDB) rattachée par `ATTACH`, toujours en
//! lecture seule, pour joindre ses tables à des fichiers de données ou à une autre base dans
//! une seule requête.
//!
//! Le mot de passe, lu du trousseau par le moteur, passe par un secret DuckDB temporaire (en
//! mémoire, jamais écrit dans un fichier, montré masqué par `duckdb_secrets()`), supprimé dès
//! l'ATTACH fait : l'extension garde la connexion et s'y reconnecte seule. Le chemin de l'ATTACH
//! (visible dans `duckdb_databases()`) ne porte jamais de mot de passe.
//!
//! Les extensions des bases réseau et de SQLite ne sont pas compilées dans Datanuki : DuckDB les
//! télécharge, seulement avec l'accord de l'utilisateur (`ErrorCode::ExtensionMissing`, puis
//! `install`).

use serde::{Deserialize, Serialize};

use crate::datafile::{quote_ident, quote_text};
use crate::types::{ConnectionConfig, Provider, SslMode};
use crate::{err, Result};

/// Nom du secret temporaire, supprimé aussitôt l'ATTACH fait (réussi ou non).
pub const SECRET_NAME: &str = "datanuki_attach";

/// Fichier DuckDB de l'atelier « Données locales » (résolu par le pilote DuckDB).
pub const WORKBENCH_FILE: &str = ":workbench:";

/// Famille de la base attachée, d'après le type de la connexion.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum AttachKind {
    Postgres,
    Mysql,
    Sqlite,
    Duckdb,
}

impl AttachKind {
    /// Bases que DuckDB sait attacher ; `None` : pas d'extension pour elle (Oracle, SQL
    /// Server, Salesforce).
    pub fn for_provider(provider: Provider) -> Option<Self> {
        match provider {
            Provider::Postgres => Some(Self::Postgres),
            Provider::Mysql | Provider::Mariadb => Some(Self::Mysql),
            Provider::Sqlite => Some(Self::Sqlite),
            Provider::Duckdb => Some(Self::Duckdb),
            Provider::SqlServer | Provider::Oracle | Provider::Salesforce => None,
        }
    }

    /// Extension à installer et charger (`INSTALL …`, `LOAD …`) ; `None` : DuckDB lui-même.
    pub fn extension(self) -> Option<&'static str> {
        match self {
            Self::Postgres => Some("postgres"),
            Self::Mysql => Some("mysql"),
            Self::Sqlite => Some("sqlite"),
            Self::Duckdb => None,
        }
    }

    /// Nom de l'extension dans `duckdb_extensions()`.
    pub fn extension_id(self) -> Option<&'static str> {
        match self {
            Self::Postgres => Some("postgres_scanner"),
            Self::Mysql => Some("mysql_scanner"),
            Self::Sqlite => Some("sqlite_scanner"),
            Self::Duckdb => None,
        }
    }

    fn type_name(self) -> &'static str {
        match self {
            Self::Postgres => "postgres",
            Self::Mysql => "mysql",
            Self::Sqlite => "sqlite",
            Self::Duckdb => "duckdb",
        }
    }
}

/// Base à attacher : chemin de l'ATTACH (fichier, ou options sans secret) et paramètres du
/// secret temporaire (hôte, compte, mot de passe…).
#[derive(Clone, PartialEq, Eq)]
pub struct AttachTarget {
    pub kind: AttachKind,
    pub path: String,
    /// Paramètres du secret, dans l'ordre ; vide : pas de secret (fichiers).
    pub secret: Vec<(&'static str, SecretValue)>,
}

/// Jamais affiché : `Debug` masque le mot de passe.
impl std::fmt::Debug for AttachTarget {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let secret: Vec<(&str, String)> = self
            .secret
            .iter()
            .map(|(key, value)| match (key, value) {
                (&"PASSWORD", _) => (*key, "***".to_string()),
                (_, value) => (*key, value.sql()),
            })
            .collect();
        f.debug_struct("AttachTarget")
            .field("kind", &self.kind)
            .field("path", &self.path)
            .field("secret", &secret)
            .finish()
    }
}

/// Valeur d'un paramètre du secret.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SecretValue {
    Text(String),
    Number(u16),
}

impl SecretValue {
    fn sql(&self) -> String {
        match self {
            Self::Text(text) => quote_text(text),
            Self::Number(n) => n.to_string(),
        }
    }
}

/// Connexion attachable ? Refus avant toute lecture du trousseau : type sans extension,
/// données masquées (DuckDB les lirait en clair), authentification intégrée (pas de mot de
/// passe à transmettre).
pub fn check(config: &ConnectionConfig, mask_forced: bool) -> Result<AttachKind> {
    let kind = AttachKind::for_provider(config.provider)
        .ok_or_else(|| err!(Unsupported).subject("attach"))?;
    if crate::masking::Masker::for_config(config.masking.as_ref(), mask_forced).is_some() {
        return Err(err!(AttachMasked).subject(&config.name));
    }
    if config.is_encrypted_file() {
        return Err(err!(AttachEncrypted).subject(&config.name));
    }
    if config.integrated {
        return Err(err!(Unsupported).subject("authentication"));
    }
    Ok(kind)
}

fn required(value: &str, name: &str) -> Result<String> {
    let value = value.trim();
    if value.is_empty() {
        return Err(err!(MissingParameter).subject(name));
    }
    Ok(value.to_string())
}

/// Base à attacher pour `config` (déjà passée par `check` et, au besoin, par son tunnel SSH)
/// et son mot de passe.
pub fn target(config: &ConnectionConfig, password: Option<&str>) -> Result<AttachTarget> {
    let kind = check(config, false)?;
    let text = |s: &str| SecretValue::Text(s.to_string());
    let password = password.filter(|p| !p.is_empty());
    let target = match kind {
        AttachKind::Postgres => {
            let mut secret = Vec::new();
            let path = match config.raw_connection_string() {
                // Chaîne libpq (mots-clés ou URL), comme pour psql ; le compte des champs
                // l'emporte, comme `PGUSER`.
                Some(raw) => {
                    crate::drivers::postgres::config_from_string(raw)?;
                    raw.to_string()
                }
                None => {
                    secret.push(("HOST", text(&required(&config.host, "host")?)));
                    secret.push(("PORT", SecretValue::Number(config.port.unwrap_or(5432))));
                    let database = match config.database.trim() {
                        "" => "postgres",
                        d => d,
                    };
                    secret.push(("DATABASE", text(database)));
                    let mut path = format!("sslmode={}", pg_ssl_mode(config.ssl));
                    // Vérification du certificat : autorités du système, comme le pilote.
                    if config.ssl == SslMode::VerifyFull {
                        path.push_str(" sslrootcert=system");
                    }
                    path
                }
            };
            if !config.username.trim().is_empty() {
                secret.push(("USER", text(config.username.trim())));
            }
            if let Some(password) = password {
                secret.push(("PASSWORD", text(password)));
            }
            AttachTarget { kind, path, secret }
        }
        AttachKind::Mysql => {
            let (host, port, user, database, ssl) = match config.raw_connection_string() {
                Some(raw) => {
                    let opts = crate::drivers::mysql::url_opts(raw)?;
                    let ssl = match opts.ssl_opts() {
                        None => SslMode::Disable,
                        Some(s) if s.accept_invalid_certs() || s.skip_domain_validation() => {
                            SslMode::Require
                        }
                        Some(_) => SslMode::VerifyFull,
                    };
                    (
                        opts.ip_or_hostname().to_string(),
                        opts.tcp_port(),
                        opts.user()
                            .map(str::to_string)
                            .unwrap_or_else(|| config.username.trim().to_string()),
                        opts.db_name().map(str::to_string),
                        ssl,
                    )
                }
                None => (
                    required(&config.host, "host")?,
                    config.port.unwrap_or(3306),
                    config.username.trim().to_string(),
                    Some(config.database.trim().to_string()).filter(|d| !d.is_empty()),
                    config.ssl,
                ),
            };
            let mut secret = vec![("HOST", text(&host)), ("PORT", SecretValue::Number(port))];
            if let Some(database) = database {
                secret.push(("DATABASE", text(&database)));
            }
            if !user.is_empty() {
                secret.push(("USER", text(&user)));
            }
            if let Some(password) = password {
                secret.push(("PASSWORD", text(password)));
            }
            AttachTarget {
                kind,
                path: format!("ssl_mode={}", mysql_ssl_mode(ssl)),
                secret,
            }
        }
        AttachKind::Sqlite | AttachKind::Duckdb => {
            let file = required(&config.file, "file")?;
            // Base en mémoire ou atelier : rien à lire depuis un autre onglet.
            if file == ":memory:" || file == WORKBENCH_FILE {
                return Err(err!(Unsupported).subject("memory"));
            }
            AttachTarget {
                kind,
                path: file,
                secret: Vec::new(),
            }
        }
    };
    Ok(target)
}

fn pg_ssl_mode(ssl: SslMode) -> &'static str {
    match ssl {
        SslMode::Disable => "disable",
        SslMode::Prefer => "prefer",
        SslMode::Require => "require",
        SslMode::VerifyFull => "verify-full",
    }
}

fn mysql_ssl_mode(ssl: SslMode) -> &'static str {
    match ssl {
        SslMode::Disable => "disabled",
        SslMode::Prefer => "preferred",
        SslMode::Require => "required",
        SslMode::VerifyFull => "verify_identity",
    }
}

/// Instructions de l'ATTACH : le secret temporaire (s'il y en a un), puis l'ATTACH en lecture
/// seule sous `alias`. Le secret est supprimé ensuite par `drop_secret_sql`, quoi qu'il arrive.
pub fn attach_sql(alias: &str, target: &AttachTarget) -> (Option<String>, String) {
    let secret = (!target.secret.is_empty()).then(|| {
        let params: Vec<String> = std::iter::once(format!("TYPE {}", target.kind.type_name()))
            .chain(
                target
                    .secret
                    .iter()
                    .map(|(key, value)| format!("{key} {}", value.sql())),
            )
            .collect();
        format!(
            "CREATE OR REPLACE TEMPORARY SECRET {SECRET_NAME} ({})",
            params.join(", ")
        )
    });
    let mut options = Vec::new();
    if target.kind != AttachKind::Duckdb {
        options.push(format!("TYPE {}", target.kind.type_name()));
    }
    if secret.is_some() {
        options.push(format!("SECRET {SECRET_NAME}"));
    }
    options.push("READ_ONLY".into());
    let attach = format!(
        "ATTACH {} AS {} ({})",
        quote_text(&target.path),
        quote_ident(alias),
        options.join(", ")
    );
    (secret, attach)
}

/// Suppression du secret temporaire.
pub fn drop_secret_sql() -> String {
    format!("DROP TEMPORARY SECRET IF EXISTS {SECRET_NAME}")
}

/// Base attachée à un onglet DuckDB.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachedDatabase {
    /// Nom de la base dans DuckDB (`alias.schéma.table`).
    pub alias: String,
    pub kind: AttachKind,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn config(provider: &str, extra: serde_json::Value) -> ConnectionConfig {
        let mut base = serde_json::json!({
            "id": "c1", "name": "Ventes", "provider": provider,
            "host": "db.example.test", "port": null, "database": "shop",
            "username": "lecteur", "file": "", "ssl": "prefer", "integrated": false,
        });
        base.as_object_mut()
            .unwrap()
            .extend(extra.as_object().unwrap().clone());
        serde_json::from_value(base).unwrap()
    }

    #[test]
    fn postgres_fields_go_to_the_secret() {
        let target = target(&config("postgres", serde_json::json!({})), Some("s3cr'et")).unwrap();
        assert_eq!(target.path, "sslmode=prefer");
        let (secret, attach) = attach_sql("ventes", &target);
        assert_eq!(
            secret.unwrap(),
            "CREATE OR REPLACE TEMPORARY SECRET datanuki_attach (TYPE postgres, \
             HOST 'db.example.test', PORT 5432, DATABASE 'shop', USER 'lecteur', \
             PASSWORD 's3cr''et')"
        );
        assert_eq!(
            attach,
            "ATTACH 'sslmode=prefer' AS \"ventes\" (TYPE postgres, SECRET datanuki_attach, READ_ONLY)"
        );
        // Jamais le mot de passe dans le chemin ni dans une trace.
        assert!(!format!("{target:?}").contains("s3cr"));
        let verify = config(
            "postgres",
            serde_json::json!({ "ssl": "verify-full", "port": 6432 }),
        );
        let target = super::target(&verify, None).unwrap();
        assert_eq!(target.path, "sslmode=verify-full sslrootcert=system");
        assert!(target.secret.contains(&("PORT", SecretValue::Number(6432))));
        assert!(!target.secret.iter().any(|(k, _)| *k == "PASSWORD"));
    }

    #[test]
    fn postgres_connection_string_is_the_path() {
        let raw = config(
            "postgres",
            serde_json::json!({ "connectionString": "host=pg.example.test dbname=crm", "username": "" }),
        );
        let target = target(&raw, Some("pw")).unwrap();
        assert_eq!(target.path, "host=pg.example.test dbname=crm");
        assert_eq!(
            target.secret,
            vec![("PASSWORD", SecretValue::Text("pw".into()))]
        );
    }

    #[test]
    fn mysql_fields_and_connection_string() {
        let target = target(
            &config("mariadb", serde_json::json!({ "ssl": "require" })),
            Some("pw"),
        )
        .unwrap();
        assert_eq!(target.kind, AttachKind::Mysql);
        assert_eq!(target.path, "ssl_mode=required");
        let (secret, _) = attach_sql("ventes", &target);
        assert_eq!(
            secret.unwrap(),
            "CREATE OR REPLACE TEMPORARY SECRET datanuki_attach (TYPE mysql, \
             HOST 'db.example.test', PORT 3306, DATABASE 'shop', USER 'lecteur', PASSWORD 'pw')"
        );
        let raw = config(
            "mysql",
            serde_json::json!({ "connectionString": "mysql://app@my.example.test:3307/crm" }),
        );
        let target = super::target(&raw, None).unwrap();
        assert_eq!(target.path, "ssl_mode=disabled");
        assert_eq!(
            target.secret,
            vec![
                ("HOST", SecretValue::Text("my.example.test".into())),
                ("PORT", SecretValue::Number(3307)),
                ("DATABASE", SecretValue::Text("crm".into())),
                ("USER", SecretValue::Text("app".into())),
            ]
        );
    }

    #[test]
    fn files_are_attached_without_a_secret() {
        let lite = config("sqlite", serde_json::json!({ "file": "/data/o'neil.db" }));
        let target = target(&lite, Some("ignoré")).unwrap();
        assert!(target.secret.is_empty());
        let (secret, attach) = attach_sql("o_neil", &target);
        assert!(secret.is_none());
        assert_eq!(
            attach,
            "ATTACH '/data/o''neil.db' AS \"o_neil\" (TYPE sqlite, READ_ONLY)"
        );
        let duck = config(
            "duckdb",
            serde_json::json!({ "file": "/data/stock.duckdb" }),
        );
        let (_, attach) = attach_sql("stock", &super::target(&duck, None).unwrap());
        assert_eq!(
            attach,
            "ATTACH '/data/stock.duckdb' AS \"stock\" (READ_ONLY)"
        );
        for file in [":memory:", WORKBENCH_FILE] {
            let memory = config("duckdb", serde_json::json!({ "file": file }));
            assert!(super::target(&memory, None).is_err());
        }
    }

    #[test]
    fn refusals() {
        let oracle = config("oracle", serde_json::json!({}));
        assert_eq!(
            check(&oracle, false).unwrap_err().code,
            crate::ErrorCode::Unsupported
        );
        let masked = config(
            "postgres",
            serde_json::json!({ "masking": { "enabled": true } }),
        );
        assert_eq!(
            check(&masked, false).unwrap_err().code,
            crate::ErrorCode::AttachMasked
        );
        let plain = config("postgres", serde_json::json!({}));
        assert_eq!(
            check(&plain, true).unwrap_err().code,
            crate::ErrorCode::AttachMasked
        );
        let integrated = config("postgres", serde_json::json!({ "integrated": true }));
        assert!(check(&integrated, false).is_err());
        assert_eq!(check(&plain, false).unwrap(), AttachKind::Postgres);
        // SQLite chiffré : illisible pour l'extension de DuckDB.
        let encrypted = config(
            "sqlite",
            serde_json::json!({ "file": "/data/a.db", "encrypted": true }),
        );
        assert_eq!(
            check(&encrypted, false).unwrap_err().code,
            crate::ErrorCode::AttachEncrypted
        );
    }
}
