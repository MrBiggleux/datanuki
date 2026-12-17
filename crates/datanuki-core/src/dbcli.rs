//! Outils en ligne de commande des bases dans le panneau Terminal (#112) : psql (PostgreSQL),
//! sqlcmd (SQL Server), mysql / mariadb (MySQL, MariaDB) et sqlite3, connectés à une connexion
//! enregistrée. Ici, rien que du texte (arguments, environnement), testable seul ; le
//! programme est lancé par l'application (`src-tauri/src/terminal.rs`). SQL*Plus a son
//! propre module (`sqlplus.rs`).
//!
//! Le mot de passe n'est **jamais** sur la ligne de commande (lisible par les autres comptes
//! du poste, gardé par l'historique) : psql et sqlcmd le lisent dans leur environnement
//! (`PGPASSWORD`, `SQLCMDPASSWORD` : celui d'un processus n'est lisible que par son compte),
//! mysql et mariadb le demandent à l'invite « Enter password: », où l'application l'écrit,
//! une fois l'écho coupé. Le client se connecte comme le pilote : même chaîne de connexion
//! ou mêmes champs, même mode TLS, même schéma courant.
//!
//! DuckDB n'a pas d'outil : un seul processus peut ouvrir un fichier DuckDB en écriture, et
//! Datanuki le tient déjà ouvert. SQLcl non plus pour le moment : son invite du mot de passe
//! n'a pas de texte reconnaissable.

use crate::types::{ConnectionConfig, Provider, SslMode};
use crate::{err, Result};

/// Outil d'une base de données.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Tool {
    Psql,
    Sqlcmd,
    /// Client `mysql`, ou `mariadb` (même outil, programmes de MySQL ou de MariaDB).
    Mysql,
    Sqlite,
}

impl Tool {
    pub const ALL: [Tool; 4] = [Tool::Psql, Tool::Sqlcmd, Tool::Mysql, Tool::Sqlite];

    /// Identifiant du profil (`tool:psql`) et nom affiché.
    pub fn id(self) -> &'static str {
        match self {
            Tool::Psql => "psql",
            Tool::Sqlcmd => "sqlcmd",
            Tool::Mysql => "mysql",
            Tool::Sqlite => "sqlite3",
        }
    }

    pub fn from_id(id: &str) -> Option<Tool> {
        Tool::ALL.into_iter().find(|t| t.id() == id)
    }

    /// Outil des bases de ce type.
    pub fn for_provider(provider: Provider) -> Option<Tool> {
        match provider {
            Provider::Postgres => Some(Tool::Psql),
            Provider::SqlServer => Some(Tool::Sqlcmd),
            Provider::Mysql | Provider::Mariadb => Some(Tool::Mysql),
            Provider::Sqlite => Some(Tool::Sqlite),
            Provider::Oracle | Provider::Duckdb | Provider::Salesforce => None,
        }
    }

    /// Programmes à chercher, dans l'ordre : le client de la base d'abord (`mariadb` pour
    /// MariaDB, `mysql` sinon), l'autre ensuite (ils se comprennent).
    pub fn programs(self, provider: Option<Provider>) -> &'static [&'static str] {
        match self {
            Tool::Psql => &["psql"],
            Tool::Sqlcmd => &["sqlcmd"],
            Tool::Mysql if provider == Some(Provider::Mariadb) => &["mariadb", "mysql"],
            Tool::Mysql => &["mysql", "mariadb"],
            Tool::Sqlite => &["sqlite3"],
        }
    }

    /// Arguments qui font dire au programme de quelle famille il est (`--version`, aide), si
    /// ses options en dépendent.
    pub fn probe_args(self) -> Option<&'static [&'static str]> {
        match self {
            Tool::Mysql => Some(&["--version"]),
            Tool::Sqlcmd => Some(&["-?"]),
            Tool::Psql | Tool::Sqlite => None,
        }
    }
}

/// Famille d'un programme, quand ses options en dépendent.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum Flavor {
    /// Options actuelles : client de MySQL (`--ssl-mode`), sqlcmd 18 ou go-sqlcmd (`-N[s|m|o]`).
    #[default]
    Standard,
    /// Client de MariaDB (`--ssl`, `--ssl-verify-server-cert`).
    MariaDb,
    /// sqlcmd 17 et avant (pilote ODBC 17) : `-N` sans valeur.
    LegacySqlcmd,
}

/// Famille d'après la sortie de `probe_args` (`None` : programme pas lancé).
pub fn flavor(tool: Tool, probe: Option<&str>) -> Flavor {
    let text = probe.unwrap_or_default().to_ascii_lowercase();
    match tool {
        Tool::Mysql if text.contains("mariadb") => Flavor::MariaDb,
        // sqlcmd 18 : `-N[s|m|o]` ; go-sqlcmd : `--encrypt-connection`. Aide illisible :
        // options actuelles (celles des installations récentes).
        Tool::Sqlcmd
            if !text.is_empty()
                && !text.contains("[s|m|o]")
                && !text.contains("encrypt-connection") =>
        {
            Flavor::LegacySqlcmd
        }
        _ => Flavor::Standard,
    }
}

/// Où va le mot de passe du trousseau.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SecretSlot {
    /// Variable d'environnement du programme.
    Env(&'static str),
    /// Réponse à l'invite (fin de son texte, casse ignorée).
    Prompt(&'static str),
}

/// Lancement d'un outil connecté à une base.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ToolLogin {
    /// Arguments du programme (sans mot de passe).
    pub args: Vec<String>,
    /// Environnement ajouté (jamais de secret).
    pub env: Vec<(&'static str, String)>,
    /// Où écrire le mot de passe, s'il y en a un ; `None` : pas de mot de passe (compte du
    /// système, fichier).
    pub secret: Option<SecretSlot>,
}

/// Invite de mysql et mariadb.
pub const MYSQL_PROMPT: &str = "enter password:";

/// `tool` connecté à la base de `config` (déjà passée par son tunnel SSH s'il y en a un).
/// `password` : un mot de passe sera donné (sinon, mysql se connecte sans, psql et sqlcmd le
/// demandent eux-mêmes).
pub fn connected(
    tool: Tool,
    flavor: Flavor,
    config: &ConnectionConfig,
    password: bool,
) -> Result<ToolLogin> {
    if Tool::for_provider(config.provider) != Some(tool) {
        return Err(err!(TerminalProfile).subject(tool.id()));
    }
    match tool {
        Tool::Psql => psql(config),
        Tool::Sqlcmd => sqlcmd(flavor, config),
        Tool::Mysql => mysql(flavor, config, password),
        Tool::Sqlite => sqlite(config),
    }
}

fn required(value: &str, name: &str) -> Result<String> {
    let value = value.trim();
    if value.is_empty() {
        return Err(err!(MissingParameter).subject(name));
    }
    Ok(value.to_string())
}

/* ---------- psql ---------- */

/// Valeur de `PGOPTIONS` qui règle le `search_path` comme le pilote (le schéma, puis
/// `public`) : nom entre guillemets, espaces et barres obliques inverses échappés (libpq
/// découpe `PGOPTIONS` aux espaces).
fn pg_search_path(schema: &str) -> String {
    let quoted = format!("\"{}\"", schema.replace('"', "\"\""));
    let path = if schema == "public" {
        quoted
    } else {
        format!("{quoted},public")
    };
    let escaped: String = path
        .chars()
        .flat_map(|c| match c {
            ' ' | '\\' => vec!['\\', c],
            c => vec![c],
        })
        .collect();
    format!("-c search_path={escaped}")
}

fn pg_ssl_mode(ssl: SslMode) -> &'static str {
    match ssl {
        SslMode::Disable => "disable",
        SslMode::Prefer => "prefer",
        SslMode::Require => "require",
        SslMode::VerifyFull => "verify-full",
    }
}

fn psql(config: &ConnectionConfig) -> Result<ToolLogin> {
    // Valeurs par défaut de libpq : la chaîne de connexion, si elle en donne, l'emporte.
    let mut env = vec![("PGAPPNAME", "Datanuki".to_string())];
    let mut args = Vec::new();
    match config.raw_connection_string() {
        Some(text) => {
            // Vérifiée comme par le pilote (message clair si elle est mal formée).
            crate::drivers::postgres::config_from_string(text)?;
            let lower = text.to_ascii_lowercase();
            // Vérification du certificat : autorités du système, comme le pilote (libpq 16).
            if lower.contains("sslmode=verify") && !lower.contains("sslrootcert") {
                env.push(("PGSSLROOTCERT", "system".into()));
            }
            if !config.username.trim().is_empty() {
                env.push(("PGUSER", config.username.trim().to_string()));
            }
            args.push("-d".into());
            args.push(text.trim().to_string());
        }
        None => {
            args.extend(["-h".into(), required(&config.host, "host")?]);
            args.extend(["-p".into(), config.port.unwrap_or(5432).to_string()]);
            if !config.username.trim().is_empty() {
                args.extend(["-U".into(), config.username.trim().to_string()]);
            }
            let database = match config.database.trim() {
                "" => "postgres",
                d => d,
            };
            args.extend(["-d".into(), database.to_string()]);
            env.push(("PGSSLMODE", pg_ssl_mode(config.ssl).into()));
            if config.ssl == SslMode::VerifyFull {
                env.push(("PGSSLROOTCERT", "system".into()));
            }
        }
    }
    if let Some(schema) = config.default_schema() {
        env.push(("PGOPTIONS", pg_search_path(schema)));
    }
    Ok(ToolLogin {
        args,
        env,
        secret: Some(SecretSlot::Env("PGPASSWORD")),
    })
}

/* ---------- sqlcmd ---------- */

/// Chiffrement demandé à sqlcmd.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Encrypt {
    Optional,
    Mandatory,
    Strict,
}

/// Connexion SQL Server lue dans les champs ou la chaîne.
#[derive(Debug, Default)]
struct SqlServerTarget {
    server: String,
    database: Option<String>,
    user: Option<String>,
    integrated: bool,
    entra: bool,
    encrypt: Option<Encrypt>,
    trust: bool,
}

fn truthy(value: &str) -> bool {
    matches!(
        value.trim().to_ascii_lowercase().as_str(),
        "true" | "yes" | "1" | "sspi" | "mandatory"
    )
}

fn encrypt_of(value: &str) -> Encrypt {
    match value.trim().to_ascii_lowercase().as_str() {
        "strict" => Encrypt::Strict,
        "false" | "no" | "0" | "optional" => Encrypt::Optional,
        _ => Encrypt::Mandatory,
    }
}

/// Chaîne ADO.NET (`Server=…;Database=…`) ou JDBC (`jdbc:sqlserver://…`) : serveur, base,
/// compte et chiffrement, comme le pilote.
fn sqlserver_string(text: &str) -> Result<SqlServerTarget> {
    use connection_string::{AdoNetString, JdbcString};
    let invalid = |e: &dyn std::fmt::Display| err!(InvalidConnectionString).detail(e);
    let jdbc = text.trim_start().to_ascii_lowercase().starts_with("jdbc:");
    let (server, pairs): (Option<String>, Vec<(String, String)>) = if jdbc {
        let parsed: JdbcString = text.parse().map_err(|e| invalid(&e))?;
        let server = parsed.server_name().map(|host| {
            let mut server = host.to_string();
            if let Some(instance) = parsed.instance_name() {
                server = format!("{server}\\{instance}");
            }
            match parsed.port() {
                Some(port) => format!("tcp:{server},{port}"),
                None => server,
            }
        });
        (server, parsed.properties().clone().into_iter().collect())
    } else {
        let parsed: AdoNetString = text.parse().map_err(|e| invalid(&e))?;
        (
            None,
            parsed.iter().map(|(k, v)| (k.clone(), v.clone())).collect(),
        )
    };
    let value = |keys: &[&str]| {
        pairs
            .iter()
            .find(|(k, _)| keys.contains(&k.to_ascii_lowercase().as_str()))
            .map(|(_, v)| v.trim().to_string())
            .filter(|v| !v.is_empty())
    };
    let server = server
        .or_else(|| {
            value(&[
                "server",
                "data source",
                "address",
                "addr",
                "network address",
                "servername",
            ])
        })
        .ok_or_else(|| err!(MissingParameter).subject("host"))?;
    Ok(SqlServerTarget {
        server,
        database: value(&["database", "initial catalog", "databasename"]),
        user: value(&["user id", "uid", "user", "username"]),
        integrated: value(&[
            "integrated security",
            "trusted_connection",
            "integratedsecurity",
        ])
        .is_some_and(|v| truthy(&v)),
        entra: value(&["authentication"]).is_some_and(|v| {
            let v = v.to_ascii_lowercase();
            v.contains("active directory") || v.contains("activedirectory")
        }),
        encrypt: Some(value(&["encrypt"]).map_or(Encrypt::Mandatory, |v| encrypt_of(&v))),
        trust: value(&["trustservercertificate", "trust server certificate"])
            .is_some_and(|v| truthy(&v)),
    })
}

fn sqlserver_fields(config: &ConnectionConfig) -> Result<SqlServerTarget> {
    let host = required(&config.host, "host")?;
    // Instance nommée : port demandé au service SQL Browser, comme le pilote.
    let server = if host.contains('\\') {
        host
    } else {
        format!("tcp:{host},{}", config.port.unwrap_or(1433))
    };
    let (encrypt, trust) = match config.ssl {
        SslMode::Disable | SslMode::Prefer => (Encrypt::Optional, true),
        SslMode::Require => (Encrypt::Mandatory, true),
        SslMode::VerifyFull => (Encrypt::Mandatory, false),
    };
    Ok(SqlServerTarget {
        server,
        database: Some(config.database.trim().to_string()).filter(|d| !d.is_empty()),
        user: Some(config.username.trim().to_string()).filter(|u| !u.is_empty()),
        integrated: config.integrated,
        entra: false,
        encrypt: Some(encrypt),
        trust,
    })
}

fn sqlcmd(flavor: Flavor, config: &ConnectionConfig) -> Result<ToolLogin> {
    let mut target = match config.raw_connection_string() {
        Some(text) => sqlserver_string(text)?,
        None => sqlserver_fields(config)?,
    };
    // Compte absent de la chaîne : celui des champs.
    if target.user.is_none() && !config.username.trim().is_empty() {
        target.user = Some(config.username.trim().to_string());
    }
    // Microsoft Entra ID : options propres à chaque sqlcmd (`-G`, `--authentication-method`),
    // pas encore proposées.
    if target.entra || config.entra.is_some() {
        return Err(err!(TerminalAuth).subject("sqlcmd"));
    }
    let mut args = vec!["-S".to_string(), target.server];
    if let Some(database) = target.database {
        args.extend(["-d".into(), database]);
    }
    let secret = if target.integrated {
        args.push("-E".into());
        None
    } else {
        let user = target
            .user
            .ok_or_else(|| err!(MissingParameter).subject("username"))?;
        args.extend(["-U".into(), user]);
        Some(SecretSlot::Env("SQLCMDPASSWORD"))
    };
    match (flavor, target.encrypt) {
        (Flavor::LegacySqlcmd, Some(Encrypt::Mandatory | Encrypt::Strict)) => {
            args.push("-N".into());
        }
        (Flavor::LegacySqlcmd, _) | (_, None) => {}
        (_, Some(Encrypt::Optional)) => args.push("-No".into()),
        (_, Some(Encrypt::Mandatory)) => args.push("-Nm".into()),
        (_, Some(Encrypt::Strict)) => args.push("-Ns".into()),
    }
    if target.trust {
        args.push("-C".into());
    }
    // Identifiants entre guillemets, comme SSMS et le pilote (QUOTED_IDENTIFIER ON).
    args.push("-I".into());
    Ok(ToolLogin {
        args,
        env: Vec::new(),
        secret,
    })
}

/* ---------- mysql / mariadb ---------- */

fn mysql(flavor: Flavor, config: &ConnectionConfig, password: bool) -> Result<ToolLogin> {
    let (host, port, user, database, ssl) = match config.raw_connection_string() {
        Some(text) => {
            let opts = crate::drivers::mysql::opts_from_string(text, "")?;
            // URL sans TLS : en clair, comme le pilote ; certificat non vérifié : `require`.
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
    // TCP toujours (le pilote n'utilise pas le socket local, même pour `localhost`).
    let mut args = vec![
        "--protocol=TCP".to_string(),
        format!("--host={host}"),
        format!("--port={port}"),
    ];
    if !user.is_empty() {
        args.push(format!("--user={user}"));
    }
    if let Some(database) = database {
        args.push(format!("--database={database}"));
    }
    args.push("--default-character-set=utf8mb4".into());
    let tls: &[&str] = match (flavor, ssl) {
        (Flavor::MariaDb, SslMode::Disable) => &["--skip-ssl"],
        (Flavor::MariaDb, SslMode::Prefer) => &["--skip-ssl-verify-server-cert"],
        (Flavor::MariaDb, SslMode::Require) => &["--ssl", "--skip-ssl-verify-server-cert"],
        (Flavor::MariaDb, SslMode::VerifyFull) => &["--ssl", "--ssl-verify-server-cert"],
        (_, SslMode::Disable) => &["--ssl-mode=DISABLED"],
        (_, SslMode::Prefer) => &["--ssl-mode=PREFERRED"],
        (_, SslMode::Require) => &["--ssl-mode=REQUIRED"],
        (_, SslMode::VerifyFull) => &["--ssl-mode=VERIFY_IDENTITY"],
    };
    args.extend(tls.iter().map(|a| a.to_string()));
    // `--password` sans valeur : le client demande le mot de passe à l'invite.
    let secret = password.then(|| {
        args.push("--password".into());
        SecretSlot::Prompt(MYSQL_PROMPT)
    });
    Ok(ToolLogin {
        args,
        env: Vec::new(),
        secret,
    })
}

/* ---------- sqlite3 ---------- */

fn sqlite(config: &ConnectionConfig) -> Result<ToolLogin> {
    Ok(ToolLogin {
        args: vec![required(&config.file, "file")?],
        env: Vec::new(),
        secret: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn config(provider: &str, extra: serde_json::Value) -> ConnectionConfig {
        let mut base = serde_json::json!({
            "id": "c1", "name": "Base", "provider": provider,
            "host": "db.local", "database": "ventes", "username": "app",
        });
        base.as_object_mut()
            .unwrap()
            .extend(extra.as_object().unwrap().clone());
        serde_json::from_value(base).unwrap()
    }

    fn env(login: &ToolLogin, key: &str) -> Option<String> {
        login
            .env
            .iter()
            .find(|(k, _)| *k == key)
            .map(|(_, v)| v.clone())
    }

    #[test]
    fn outils_et_programmes() {
        assert_eq!(Tool::for_provider(Provider::Postgres), Some(Tool::Psql));
        assert_eq!(Tool::for_provider(Provider::Mariadb), Some(Tool::Mysql));
        assert_eq!(Tool::for_provider(Provider::Duckdb), None);
        assert_eq!(Tool::for_provider(Provider::Oracle), None);
        assert_eq!(Tool::from_id("sqlite3"), Some(Tool::Sqlite));
        assert_eq!(Tool::from_id("sqlplus"), None);
        assert_eq!(
            Tool::Mysql.programs(Some(Provider::Mariadb)),
            ["mariadb", "mysql"]
        );
        assert_eq!(Tool::Mysql.programs(None), ["mysql", "mariadb"]);
        let e = connected(
            Tool::Psql,
            Flavor::Standard,
            &config("mysql", serde_json::json!({})),
            true,
        )
        .unwrap_err();
        assert_eq!(e.code, crate::ErrorCode::TerminalProfile);
    }

    #[test]
    fn familles() {
        let maria = "mysql  Ver 15.1 Distrib 10.11.14-MariaDB, for debian-linux-gnu (x86_64)";
        assert_eq!(flavor(Tool::Mysql, Some(maria)), Flavor::MariaDb);
        let mysql = "mysql  Ver 8.4.3 for Linux on x86_64 (MySQL Community Server - GPL)";
        assert_eq!(flavor(Tool::Mysql, Some(mysql)), Flavor::Standard);
        let odbc18 = "usage: sqlcmd [-U login id] [-N[s|m|o] Encrypt Connection]";
        assert_eq!(flavor(Tool::Sqlcmd, Some(odbc18)), Flavor::Standard);
        let go = "  -N, --encrypt-connection string";
        assert_eq!(flavor(Tool::Sqlcmd, Some(go)), Flavor::Standard);
        let odbc17 =
            "usage: Sqlcmd [-U login id] [-N Encrypt Connection][-C Trust Server Certificate]";
        assert_eq!(flavor(Tool::Sqlcmd, Some(odbc17)), Flavor::LegacySqlcmd);
        assert_eq!(flavor(Tool::Sqlcmd, None), Flavor::Standard);
    }

    #[test]
    fn psql_par_les_champs() {
        let login = connected(
            Tool::Psql,
            Flavor::Standard,
            &config(
                "postgres",
                serde_json::json!({ "port": 5433, "ssl": "verify-full", "schema": "Mon Schéma" }),
            ),
            true,
        )
        .unwrap();
        assert_eq!(
            login.args,
            ["-h", "db.local", "-p", "5433", "-U", "app", "-d", "ventes"]
        );
        assert_eq!(env(&login, "PGSSLMODE").as_deref(), Some("verify-full"));
        assert_eq!(env(&login, "PGSSLROOTCERT").as_deref(), Some("system"));
        assert_eq!(env(&login, "PGAPPNAME").as_deref(), Some("Datanuki"));
        assert_eq!(
            env(&login, "PGOPTIONS").as_deref(),
            Some(r#"-c search_path="Mon\ Schéma",public"#)
        );
        assert_eq!(login.secret, Some(SecretSlot::Env("PGPASSWORD")));
        assert!(login.env.iter().all(|(k, _)| *k != "PGPASSWORD"));
        // Base vide : `postgres`, comme le pilote ; `public` seul.
        let login = connected(
            Tool::Psql,
            Flavor::Standard,
            &config(
                "postgres",
                serde_json::json!({ "database": "", "schema": "public" }),
            ),
            true,
        )
        .unwrap();
        assert_eq!(login.args[6..], ["-d", "postgres"]);
        assert_eq!(
            env(&login, "PGOPTIONS").as_deref(),
            Some(r#"-c search_path="public""#)
        );
        assert_eq!(env(&login, "PGSSLMODE").as_deref(), Some("prefer"));
    }

    #[test]
    fn psql_par_la_chaine() {
        let text = "postgresql://db.local:5432/ventes?sslmode=verify-full";
        let login = connected(
            Tool::Psql,
            Flavor::Standard,
            &config("postgres", serde_json::json!({ "connectionString": text })),
            true,
        )
        .unwrap();
        assert_eq!(login.args, ["-d", text]);
        assert_eq!(env(&login, "PGUSER").as_deref(), Some("app"));
        assert_eq!(env(&login, "PGSSLROOTCERT").as_deref(), Some("system"));
        assert_eq!(env(&login, "PGSSLMODE"), None);
        let e = connected(
            Tool::Psql,
            Flavor::Standard,
            &config(
                "postgres",
                serde_json::json!({ "connectionString": "postgresql://" }),
            ),
            true,
        )
        .unwrap_err();
        assert_eq!(e.code, crate::ErrorCode::MissingParameter);
    }

    #[test]
    fn sqlcmd_par_les_champs() {
        let login = connected(
            Tool::Sqlcmd,
            Flavor::Standard,
            &config("sql-server", serde_json::json!({ "ssl": "require" })),
            true,
        )
        .unwrap();
        assert_eq!(
            login.args,
            [
                "-S",
                "tcp:db.local,1433",
                "-d",
                "ventes",
                "-U",
                "app",
                "-Nm",
                "-C",
                "-I"
            ]
        );
        assert_eq!(login.secret, Some(SecretSlot::Env("SQLCMDPASSWORD")));
        // sqlcmd 17 : `-N` seul ; instance nommée ; authentification Windows.
        let login = connected(
            Tool::Sqlcmd,
            Flavor::LegacySqlcmd,
            &config(
                "sql-server",
                serde_json::json!({ "host": "srv\\SQL2019", "integrated": true, "ssl": "verify-full" }),
            ),
            false,
        )
        .unwrap();
        assert_eq!(
            login.args,
            ["-S", "srv\\SQL2019", "-d", "ventes", "-E", "-N", "-I"]
        );
        assert_eq!(login.secret, None);
        let login = connected(
            Tool::Sqlcmd,
            Flavor::Standard,
            &config(
                "sql-server",
                serde_json::json!({ "ssl": "prefer", "database": "" }),
            ),
            true,
        )
        .unwrap();
        assert_eq!(
            login.args,
            ["-S", "tcp:db.local,1433", "-U", "app", "-No", "-C", "-I"]
        );
    }

    #[test]
    fn sqlcmd_par_la_chaine() {
        let ado = "Server=tcp:sql.example.net,1444;Initial Catalog=Compta;User ID=lecteur;\
                   Encrypt=True;TrustServerCertificate=True";
        let login = connected(
            Tool::Sqlcmd,
            Flavor::Standard,
            &config("sql-server", serde_json::json!({ "connectionString": ado })),
            true,
        )
        .unwrap();
        assert_eq!(
            login.args,
            [
                "-S",
                "tcp:sql.example.net,1444",
                "-d",
                "Compta",
                "-U",
                "lecteur",
                "-Nm",
                "-C",
                "-I"
            ]
        );
        let jdbc = "jdbc:sqlserver://srv\\INST:1500;databaseName=Rh;integratedSecurity=true;encrypt=strict";
        let login = connected(
            Tool::Sqlcmd,
            Flavor::Standard,
            &config(
                "sql-server",
                serde_json::json!({ "connectionString": jdbc }),
            ),
            false,
        )
        .unwrap();
        assert_eq!(
            login.args,
            ["-S", "tcp:srv\\INST,1500", "-d", "Rh", "-E", "-Ns", "-I"]
        );
        // Compte absent de la chaîne : celui des champs.
        let login = connected(
            Tool::Sqlcmd,
            Flavor::Standard,
            &config(
                "sql-server",
                serde_json::json!({ "connectionString": "Data Source=srv;Encrypt=no" }),
            ),
            true,
        )
        .unwrap();
        assert_eq!(login.args, ["-S", "srv", "-U", "app", "-No", "-I"]);
    }

    #[test]
    fn sqlcmd_refus() {
        let code = |extra| {
            connected(
                Tool::Sqlcmd,
                Flavor::Standard,
                &config("sql-server", extra),
                true,
            )
            .unwrap_err()
            .code
        };
        assert_eq!(
            code(serde_json::json!({ "entra": { "method": "azure-cli" } })),
            crate::ErrorCode::TerminalAuth
        );
        assert_eq!(
            code(serde_json::json!({
                "connectionString": "Server=srv;Authentication=Active Directory Default"
            })),
            crate::ErrorCode::TerminalAuth
        );
        assert_eq!(
            code(serde_json::json!({ "username": "" })),
            crate::ErrorCode::MissingParameter
        );
    }

    #[test]
    fn mysql_et_mariadb() {
        let login = connected(
            Tool::Mysql,
            Flavor::Standard,
            &config("mysql", serde_json::json!({ "ssl": "require" })),
            true,
        )
        .unwrap();
        assert_eq!(
            login.args,
            [
                "--protocol=TCP",
                "--host=db.local",
                "--port=3306",
                "--user=app",
                "--database=ventes",
                "--default-character-set=utf8mb4",
                "--ssl-mode=REQUIRED",
                "--password",
            ]
        );
        assert_eq!(login.secret, Some(SecretSlot::Prompt(MYSQL_PROMPT)));
        // Client de MariaDB, sans mot de passe : ni `--password` ni invite.
        let login = connected(
            Tool::Mysql,
            Flavor::MariaDb,
            &config(
                "mariadb",
                serde_json::json!({ "ssl": "prefer", "database": "" }),
            ),
            false,
        )
        .unwrap();
        assert_eq!(
            login.args[3..],
            [
                "--user=app",
                "--default-character-set=utf8mb4",
                "--skip-ssl-verify-server-cert"
            ]
        );
        assert_eq!(login.secret, None);
        let login = connected(
            Tool::Mysql,
            Flavor::MariaDb,
            &config("mariadb", serde_json::json!({ "ssl": "verify-full" })),
            true,
        )
        .unwrap();
        assert!(login.args.ends_with(&[
            "--ssl".to_string(),
            "--ssl-verify-server-cert".to_string(),
            "--password".to_string()
        ]));
    }

    #[test]
    fn mysql_par_la_chaine() {
        let login = connected(
            Tool::Mysql,
            Flavor::Standard,
            &config(
                "mysql",
                serde_json::json!({ "connectionString": "mysql://lecteur@10.0.0.5:3307/stock" }),
            ),
            true,
        )
        .unwrap();
        assert_eq!(
            login.args[..5],
            [
                "--protocol=TCP",
                "--host=10.0.0.5",
                "--port=3307",
                "--user=lecteur",
                "--database=stock"
            ]
        );
        assert!(login.args.contains(&"--ssl-mode=DISABLED".to_string()));
        let login = connected(
            Tool::Mysql,
            Flavor::Standard,
            &config(
                "mysql",
                serde_json::json!({ "connectionString": "mysql://10.0.0.5/stock?require_ssl=true" }),
            ),
            true,
        )
        .unwrap();
        assert!(login.args.contains(&"--user=app".to_string()));
        assert!(login
            .args
            .contains(&"--ssl-mode=VERIFY_IDENTITY".to_string()));
    }

    #[test]
    fn sqlite_par_le_fichier() {
        let login = connected(
            Tool::Sqlite,
            Flavor::Standard,
            &config(
                "sqlite",
                serde_json::json!({ "file": "/données/ventes.db" }),
            ),
            false,
        )
        .unwrap();
        assert_eq!(login.args, ["/données/ventes.db"]);
        assert_eq!(login.secret, None);
        let e = connected(
            Tool::Sqlite,
            Flavor::Standard,
            &config("sqlite", serde_json::json!({})),
            false,
        )
        .unwrap_err();
        assert_eq!(e.code, crate::ErrorCode::MissingParameter);
    }
}
