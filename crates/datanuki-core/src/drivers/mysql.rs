//! MySQL et MariaDB (mysql_async, Rust pur, même protocole). Les instructions passent par le
//! protocole texte (comme le client `mysql` : CALL, SHOW, plusieurs résultats…) et les
//! valeurs sont typées d'après les colonnes ; les avertissements du serveur (SHOW WARNINGS)
//! sont recueillis comme messages. Les « schémas » sont les bases du serveur.

use std::collections::HashMap;
use std::sync::Arc;

use async_trait::async_trait;
use mysql_async::consts::{ColumnFlags, ColumnType};
use mysql_async::prelude::*;
use mysql_async::{Column, Conn, Opts, OptsBuilder, SslOpts};
use tokio::sync::mpsc::Sender;

use super::tls;
use crate::driver::{
    first_keyword, missing, opens_transaction, returns_rows, Canceller, Driver, ScanItem,
    SCAN_BATCH,
};
use crate::plan::{self, Plan};
use crate::types::*;
use crate::{err, Error, ErrorCode, Result};

/// Base inconnue (ER_BAD_DB_ERROR).
const UNKNOWN_DATABASE: u16 = 1049;

/// Bases système, rangées à part dans l'arborescence.
const SYSTEM_SCHEMAS: [&str; 4] = ["information_schema", "mysql", "performance_schema", "sys"];

/// Jeu de caractères « binary » : colonnes BLOB, BINARY, VARBINARY.
const BINARY_CHARSET: u16 = 63;

pub struct MySqlDriver {
    conn: Conn,
    opts: Opts,
    provider: Provider,
    /// Serveur MariaDB (plans en JSON, ANALYZE) plutôt que MySQL (plans en arbre).
    mariadb: bool,
    /// Transaction ouverte par l'utilisateur (BEGIN, START TRANSACTION) : un plan réel
    /// l'encadre d'un point de sauvegarde plutôt que d'une transaction à lui.
    in_transaction: bool,
    /// Validation manuelle (`autocommit = 0`).
    manual: bool,
}

/// Instruction qui valide implicitement la transaction en cours (DDL, droits, verrous).
fn commits_implicitly(sql: &str) -> bool {
    matches!(
        first_keyword(sql).as_str(),
        "create"
            | "alter"
            | "drop"
            | "truncate"
            | "rename"
            | "grant"
            | "revoke"
            | "lock"
            | "unlock"
    )
}

/// Lecture seule d'une URL gardée telle quelle (`mysql://compte@hôte:port/base?…`,
/// `mariadb://` accepté) : hôte, port, compte, base et TLS, sans mot de passe à fournir.
pub(crate) fn url_opts(text: &str) -> Result<Opts> {
    let url = match text.split_once("://") {
        Some((scheme, rest)) if scheme.eq_ignore_ascii_case("mariadb") => format!("mysql://{rest}"),
        _ => text.to_string(),
    };
    Opts::from_url(&url).map_err(|e| err!(InvalidConnectionString).detail(e))
}

/// Options de connexion d'après l'URL ; le mot de passe du trousseau remplace celui de l'URL.
pub(crate) fn opts_from_string(text: &str, password: &str) -> Result<Opts> {
    let mut builder = OptsBuilder::from_opts(url_opts(text)?)
        .prefer_socket(false)
        .stmt_cache_size(0)
        .init(vec!["SET NAMES utf8mb4"]);
    if !password.is_empty() {
        builder = builder.pass(Some(password));
    }
    Ok(builder.into())
}

impl MySqlDriver {
    pub async fn connect(config: &ConnectionConfig, password: &str) -> Result<Self> {
        tls::ensure_provider();
        let (mut conn, opts) = match config.raw_connection_string() {
            Some(text) => {
                let mut opts = opts_from_string(text, password)?;
                // Compte absent de l'URL : celui des champs.
                if opts.user().is_none() && !config.username.trim().is_empty() {
                    opts = OptsBuilder::from_opts(opts)
                        .user(Some(config.username.trim()))
                        .into();
                }
                (Conn::new(opts.clone()).await.map_err(connect_error)?, opts)
            }
            None => Self::connect_fields(config, password).await?,
        };
        let version: Option<String> = conn
            .query_first("SELECT VERSION()")
            .await
            .map_err(sql_error)?;
        Ok(Self {
            conn,
            opts,
            provider: config.provider,
            mariadb: version.is_some_and(|v| v.to_ascii_lowercase().contains("mariadb")),
            in_transaction: false,
            manual: false,
        })
    }

    /// Connexion d'après les champs (hôte, port, base, compte, TLS).
    async fn connect_fields(config: &ConnectionConfig, password: &str) -> Result<(Conn, Opts)> {
        let host = config.host.trim();
        if host.is_empty() {
            return Err(missing("host"));
        }
        let database = config.database.trim();
        let builder = || {
            OptsBuilder::default()
                .ip_or_hostname(host)
                .tcp_port(config.port.unwrap_or(3306))
                .user(Some(config.username.trim()))
                .pass((!password.is_empty()).then_some(password))
                .db_name((!database.is_empty()).then_some(database))
                .prefer_socket(false)
                // Sessions longues : pas de cache de requêtes préparées à garder en vie.
                .stmt_cache_size(0)
                .init(vec!["SET NAMES utf8mb4"])
        };
        let encrypted = |verify: bool| {
            builder().ssl_opts(
                SslOpts::default()
                    .with_danger_accept_invalid_certs(!verify)
                    .with_danger_skip_domain_validation(!verify),
            )
        };
        let opts: Opts = match config.ssl {
            SslMode::Disable => builder().into(),
            SslMode::Require => encrypted(false).into(),
            SslMode::VerifyFull => encrypted(true).into(),
            SslMode::Prefer => encrypted(false).into(),
        };
        let conn = match Conn::new(opts.clone()).await {
            Ok(conn) => (conn, opts),
            // « prefer » : TLS si le serveur le propose, sinon en clair (comme le client mysql).
            Err(e) if config.ssl == SslMode::Prefer && is_tls_refused(&e) => {
                let plain: Opts = builder().into();
                (
                    Conn::new(plain.clone()).await.map_err(connect_error)?,
                    plain,
                )
            }
            Err(e) => return Err(connect_error(e)),
        };
        Ok(conn)
    }

    /// Prend pour base courante la première de la liste, rendue (vide si aucune). Une base
    /// supprimée depuis la lecture de la liste est passée : elle ne doit pas empêcher la connexion.
    pub(crate) async fn use_first(&mut self, names: Vec<String>) -> Result<String> {
        for name in names {
            match self.conn.query_drop(format!("USE {}", quote(&name))).await {
                Ok(()) => return Ok(name),
                Err(mysql_async::Error::Server(e)) if e.code == UNKNOWN_DATABASE => {}
                Err(e) => return Err(sql_error(e)),
            }
        }
        Ok(String::new())
    }

    /// Avertissements de la dernière instruction (SHOW WARNINGS), en messages.
    async fn warnings(&mut self) -> Vec<String> {
        let rows: Vec<(String, u32, String)> =
            self.conn.query("SHOW WARNINGS").await.unwrap_or_default();
        rows.into_iter()
            .map(|(level, code, message)| format!("{level} {code}: {message}"))
            .collect()
    }

    /// Suit les transactions ouvertes et fermées par l'utilisateur (voir `in_transaction`) ;
    /// en validation manuelle (`autocommit = 0`), une modification en ouvre une.
    fn track_transaction(&mut self, sql: &str) {
        let keyword = first_keyword(sql);
        let lower = sql.trim_start().to_ascii_lowercase();
        match keyword.as_str() {
            "begin" | "start" => self.in_transaction = true,
            "commit" => self.in_transaction = false,
            "rollback" if !lower.contains(" to ") => self.in_transaction = false,
            _ if commits_implicitly(sql) => self.in_transaction = false,
            _ => {}
        }
    }

    async fn strings(&mut self, sql: &str, params: Vec<String>) -> Result<Vec<Vec<String>>> {
        let rows: Vec<mysql_async::Row> = self.conn.exec(sql, params).await.map_err(sql_error)?;
        Ok(rows
            .into_iter()
            .map(|row| {
                row.unwrap()
                    .into_iter()
                    .map(|v| match v {
                        mysql_async::Value::NULL => String::new(),
                        mysql_async::Value::Bytes(b) => String::from_utf8_lossy(&b).into_owned(),
                        other => other.as_sql(true).trim_matches('\'').to_string(),
                    })
                    .collect()
            })
            .collect())
    }

    /// Compteurs de la session cités par `plan::MYSQL_COUNTERS` ; les lire ne les change pas.
    async fn counters(&mut self) -> HashMap<String, f64> {
        let names: Vec<String> = plan::MYSQL_COUNTERS
            .iter()
            .map(|(name, _)| format!("'{name}'"))
            .collect();
        let rows: Vec<(String, String)> = self
            .conn
            .query(format!(
                "SHOW SESSION STATUS WHERE Variable_name IN ({})",
                names.join(", ")
            ))
            .await
            .unwrap_or_default();
        rows.into_iter()
            .filter_map(|(name, value)| Some((name, value.parse().ok()?)))
            .collect()
    }

    /// Plan réel : la requête est exécutée puis ses effets annulés.
    async fn analyzed(&mut self, query: &str, read_only: bool) -> Result<Option<String>> {
        if read_only {
            return self.conn.query_first(query).await.map_err(sql_error);
        }
        let autocommit: Option<i64> = self
            .conn
            .query_first("SELECT @@autocommit")
            .await
            .map_err(sql_error)?;
        let savepoint = self.in_transaction || autocommit == Some(0);
        let (start, undo) = if savepoint {
            (
                "SAVEPOINT datanuki_explain",
                "ROLLBACK TO SAVEPOINT datanuki_explain",
            )
        } else {
            ("START TRANSACTION", "ROLLBACK")
        };
        self.conn.query_drop(start).await.map_err(sql_error)?;
        let raw: std::result::Result<Option<String>, _> = self.conn.query_first(query).await;
        self.conn.query_drop(undo).await.map_err(sql_error)?;
        raw.map_err(sql_error)
    }
}

fn is_tls_refused(e: &mysql_async::Error) -> bool {
    matches!(
        e,
        mysql_async::Error::Driver(mysql_async::DriverError::NoClientSslFlagFromServer)
    )
}

fn connect_error(e: mysql_async::Error) -> Error {
    match &e {
        mysql_async::Error::Server(server) => {
            let code = match server.code {
                1045 | 1044 | 1698 => ErrorCode::AuthFailed,
                1049 => ErrorCode::DatabaseNotFound,
                _ => ErrorCode::Sql,
            };
            Error::new(code).detail(&server.message)
        }
        mysql_async::Error::Io(mysql_async::IoError::Tls(tls)) => err!(Tls).detail(tls),
        mysql_async::Error::Driver(mysql_async::DriverError::NoClientSslFlagFromServer) => {
            err!(Tls).detail(e)
        }
        _ => err!(Unreachable).detail(e),
    }
}

/// Message du serveur avec son code et son état SQL ; requête interrompue → annulation.
fn sql_error(e: mysql_async::Error) -> Error {
    match &e {
        // ER_QUERY_INTERRUPTED (KILL QUERY), ER_STATEMENT_TIMEOUT.
        mysql_async::Error::Server(server) if matches!(server.code, 1317 | 3024 | 1969) => {
            err!(Cancelled)
        }
        mysql_async::Error::Server(server) => err!(Sql).detail(format!(
            "ERROR {} ({}): {}",
            server.code, server.state, server.message
        )),
        _ => err!(Sql).detail(e),
    }
}

fn kind_of(column: &Column) -> ValueKind {
    use ColumnType::*;
    let binary = column.character_set() == BINARY_CHARSET;
    match column.column_type() {
        MYSQL_TYPE_TINY if column.column_length() == 1 => ValueKind::Bool,
        MYSQL_TYPE_TINY
        | MYSQL_TYPE_SHORT
        | MYSQL_TYPE_LONG
        | MYSQL_TYPE_LONGLONG
        | MYSQL_TYPE_INT24
        | MYSQL_TYPE_YEAR
        | MYSQL_TYPE_FLOAT
        | MYSQL_TYPE_DOUBLE
        | MYSQL_TYPE_DECIMAL
        | MYSQL_TYPE_NEWDECIMAL => ValueKind::Number,
        MYSQL_TYPE_DATE
        | MYSQL_TYPE_NEWDATE
        | MYSQL_TYPE_DATETIME
        | MYSQL_TYPE_DATETIME2
        | MYSQL_TYPE_TIMESTAMP
        | MYSQL_TYPE_TIMESTAMP2
        | MYSQL_TYPE_TIME
        | MYSQL_TYPE_TIME2 => ValueKind::Date,
        MYSQL_TYPE_JSON => ValueKind::Json,
        MYSQL_TYPE_BIT | MYSQL_TYPE_GEOMETRY | MYSQL_TYPE_VECTOR => ValueKind::Binary,
        MYSQL_TYPE_TINY_BLOB
        | MYSQL_TYPE_MEDIUM_BLOB
        | MYSQL_TYPE_LONG_BLOB
        | MYSQL_TYPE_BLOB
        | MYSQL_TYPE_VAR_STRING
        | MYSQL_TYPE_STRING
        | MYSQL_TYPE_VARCHAR
            if binary =>
        {
            ValueKind::Binary
        }
        _ => ValueKind::Text,
    }
}

/// Nom du type d'une colonne de résultat (« int unsigned », « varchar »…).
fn type_name(column: &Column) -> String {
    use ColumnType::*;
    let unsigned = column.flags().contains(ColumnFlags::UNSIGNED_FLAG);
    let name = match column.column_type() {
        MYSQL_TYPE_TINY => "tinyint",
        MYSQL_TYPE_SHORT => "smallint",
        MYSQL_TYPE_INT24 => "mediumint",
        MYSQL_TYPE_LONG => "int",
        MYSQL_TYPE_LONGLONG => "bigint",
        MYSQL_TYPE_FLOAT => "float",
        MYSQL_TYPE_DOUBLE => "double",
        MYSQL_TYPE_DECIMAL | MYSQL_TYPE_NEWDECIMAL => "decimal",
        MYSQL_TYPE_YEAR => "year",
        MYSQL_TYPE_DATE | MYSQL_TYPE_NEWDATE => "date",
        MYSQL_TYPE_TIME | MYSQL_TYPE_TIME2 => "time",
        MYSQL_TYPE_DATETIME | MYSQL_TYPE_DATETIME2 => "datetime",
        MYSQL_TYPE_TIMESTAMP | MYSQL_TYPE_TIMESTAMP2 => "timestamp",
        MYSQL_TYPE_JSON => "json",
        MYSQL_TYPE_BIT => "bit",
        MYSQL_TYPE_GEOMETRY => "geometry",
        MYSQL_TYPE_VECTOR => "vector",
        MYSQL_TYPE_ENUM => "enum",
        MYSQL_TYPE_SET => "set",
        MYSQL_TYPE_TINY_BLOB | MYSQL_TYPE_MEDIUM_BLOB | MYSQL_TYPE_LONG_BLOB | MYSQL_TYPE_BLOB => {
            if column.character_set() == BINARY_CHARSET {
                "blob"
            } else {
                "text"
            }
        }
        MYSQL_TYPE_VAR_STRING | MYSQL_TYPE_VARCHAR => {
            if column.character_set() == BINARY_CHARSET {
                "varbinary"
            } else {
                "varchar"
            }
        }
        MYSQL_TYPE_STRING => {
            if column.character_set() == BINARY_CHARSET {
                "binary"
            } else {
                "char"
            }
        }
        _ => "",
    };
    if unsigned && column.column_type().is_numeric_type() {
        format!("{name} unsigned")
    } else {
        name.to_string()
    }
}

/// Valeur d'une cellule (protocole texte : octets à interpréter selon la colonne).
fn value(column: &Column, kind: ValueKind, raw: mysql_async::Value) -> Value {
    let bytes = match raw {
        mysql_async::Value::NULL => return Value::Null,
        mysql_async::Value::Bytes(bytes) => bytes,
        mysql_async::Value::Int(i) => return Value::Int(i),
        mysql_async::Value::UInt(u) => {
            return i64::try_from(u).map_or_else(|_| Value::Text(u.to_string()), Value::Int)
        }
        mysql_async::Value::Float(f) => return Value::Float(f.into()),
        mysql_async::Value::Double(f) => return Value::Float(f),
        other => return Value::Text(other.as_sql(true).trim_matches('\'').to_string()),
    };
    use ColumnType::*;
    let text = || String::from_utf8_lossy(&bytes).into_owned();
    match (kind, column.column_type()) {
        (ValueKind::Bool, _) => match text().as_str() {
            "0" => Value::Bool(false),
            "1" => Value::Bool(true),
            other => Value::Text(other.into()),
        },
        (
            ValueKind::Number,
            MYSQL_TYPE_TINY | MYSQL_TYPE_SHORT | MYSQL_TYPE_LONG | MYSQL_TYPE_LONGLONG
            | MYSQL_TYPE_INT24 | MYSQL_TYPE_YEAR,
        ) => {
            let text = text();
            text.parse().map_or(Value::Text(text), Value::Int)
        }
        (ValueKind::Number, MYSQL_TYPE_FLOAT | MYSQL_TYPE_DOUBLE) => {
            let text = text();
            text.parse().map_or(Value::Text(text), Value::Float)
        }
        // BIT(n) : entier non signé, octets de poids fort en premier.
        (_, MYSQL_TYPE_BIT) if bytes.len() <= 8 => {
            Value::Int(bytes.iter().fold(0i64, |n, b| (n << 8) | i64::from(*b)))
        }
        (ValueKind::Binary, _) => Value::Bytes(bytes),
        // Décimaux exacts, dates et textes : tels que le serveur les écrit.
        _ => Value::Text(text()),
    }
}

/// Nom entre accents graves.
fn quote(name: &str) -> String {
    format!("`{}`", name.replace('`', "``"))
}

/// Ligne d'un index ou de la clé primaire dans le SHOW CREATE TABLE de sa table.
fn key_definition<'a>(ddl: &'a str, object: &DbObject) -> Option<&'a str> {
    let key = format!("KEY {} ", quote(&object.name));
    ddl.lines()
        .map(|line| line.trim().trim_end_matches(','))
        .find(|line| {
            if object.kind == ObjectKind::PrimaryKey {
                line.starts_with("PRIMARY KEY ")
            } else {
                // KEY, UNIQUE KEY, FULLTEXT KEY, SPATIAL KEY ; jamais une clé étrangère.
                line.strip_prefix(&key).is_some()
                    || ["UNIQUE ", "FULLTEXT ", "SPATIAL "]
                        .iter()
                        .any(|p| line.strip_prefix(p).is_some_and(|l| l.starts_with(&key)))
            }
        })
}

/// Nature d'un objet telle qu'écrite dans les lignes de dépendances.
fn mysql_kind(kind: ObjectKind) -> &'static str {
    match kind {
        ObjectKind::View => "view",
        ObjectKind::Function => "function",
        ObjectKind::Procedure => "procedure",
        ObjectKind::Trigger => "trigger",
        ObjectKind::Event => "event",
        _ => "table",
    }
}

#[async_trait]
impl Driver for MySqlDriver {
    fn provider(&self) -> Provider {
        self.provider
    }

    async fn activity(&mut self) -> Result<Activity> {
        // Sessions bloquées par des verrous InnoDB (schéma sys de MySQL ; sinon rien).
        let waits = self
            .strings(
                "SELECT CAST(waiting_pid AS CHAR), CAST(blocking_pid AS CHAR)
                 FROM sys.innodb_lock_waits",
                vec![],
            )
            .await
            .unwrap_or_default();
        let rows = self
            .strings(
                "SELECT CAST(ID AS CHAR), '', USER, '', HOST, DB, COMMAND, INFO,
                   CAST(TIME * 1000 AS CHAR), STATE, '',
                   IF(ID = CONNECTION_ID(), '1', '0')
                 FROM information_schema.PROCESSLIST WHERE COMMAND <> 'Daemon'
                 ORDER BY COMMAND = 'Sleep', TIME DESC",
                vec![],
            )
            .await?;
        let rows = rows
            .into_iter()
            .map(|row| {
                let mut row: Vec<Option<String>> = row
                    .into_iter()
                    .map(|v| (!v.is_empty()).then_some(v))
                    .collect();
                let id = row[0].clone().unwrap_or_default();
                let blockers: Vec<&str> = waits
                    .iter()
                    .filter(|w| w[0] == id)
                    .map(|w| w[1].as_str())
                    .collect();
                row[10] = (!blockers.is_empty()).then(|| blockers.join(","));
                row
            })
            .collect();
        Ok(Activity {
            sessions: super::activity_rows(rows, |command| command != "Sleep"),
            limited: false,
        })
    }

    async fn end_session(&mut self, kill_id: &str, query_only: bool) -> Result<()> {
        let id: u64 = kill_id
            .parse()
            .map_err(|_| err!(Unsupported).subject(kill_id))?;
        let what = if query_only { "QUERY" } else { "CONNECTION" };
        self.conn
            .query_drop(format!("KILL {what} {id}"))
            .await
            .map_err(sql_error)
    }

    async fn server_info(&mut self) -> Result<ServerInfo> {
        let row: Option<(String, Option<String>)> = self
            .conn
            .query_first("SELECT VERSION(), DATABASE()")
            .await
            .map_err(sql_error)?;
        let (version, database) = row.unwrap_or_default();
        // « 10.11.14-MariaDB-0ubuntu0.24.04.1 » → « MariaDB 10.11.14 » ; « 8.4.2 » → « MySQL 8.4.2 ».
        let number = version.split('-').next().unwrap_or_default().to_string();
        let product = if self.mariadb { "MariaDB" } else { "MySQL" };
        let database = database.unwrap_or_default();
        // Sans base choisie à la connexion : la première base de l'utilisateur, qui devient
        // la base courante (requêtes sans préfixe, comme dans la barre d'outils).
        let default_schema = if database.is_empty() {
            let schemas = self.schemas().await?.into_iter();
            let names = schemas.filter(|s| !s.is_system).map(|s| s.name).collect();
            self.use_first(names).await?
        } else {
            database.clone()
        };
        Ok(ServerInfo {
            version: format!("{product} {number}"),
            default_schema,
            database,
        })
    }

    async fn execute(&mut self, sql: &str, max_rows: usize) -> Result<StatementResult> {
        self.track_transaction(sql);
        let mut sets: Vec<StatementResult> = Vec::new();
        let affected;
        let warnings;
        {
            let mut query = self.conn.query_iter(sql).await.map_err(sql_error)?;
            // Jeux de résultats successifs (CALL d'une procédure, plusieurs instructions) :
            // `next` lit les lignes du jeu courant puis passe au suivant.
            while !query.is_empty() {
                let columns = query.columns().unwrap_or_else(|| Arc::from(Vec::new()));
                let kinds: Vec<ValueKind> = columns.iter().map(kind_of).collect();
                let mut set = StatementResult {
                    columns: columns
                        .iter()
                        .zip(&kinds)
                        .map(|(c, kind)| ColumnMeta::new(c.name_str(), type_name(c), *kind))
                        .collect(),
                    ..StatementResult::default()
                };
                while let Some(row) = query.next().await.map_err(sql_error)? {
                    // Lignes au-delà de la limite : lues et ignorées.
                    if set.rows.len() >= max_rows {
                        set.truncated = true;
                        continue;
                    }
                    set.rows.push(
                        row.unwrap()
                            .into_iter()
                            .zip(columns.iter().zip(&kinds))
                            .map(|(raw, (column, kind))| value(column, *kind, raw))
                            .collect(),
                    );
                }
                if !set.columns.is_empty() {
                    sets.push(set);
                }
            }
            affected = query.affected_rows();
            warnings = query.warnings();
            query.drop_result().await.map_err(sql_error)?;
        }
        let mut sets = sets.into_iter();
        let mut result = match sets.next() {
            Some(first) => first,
            None => StatementResult {
                affected: Some(affected),
                ..StatementResult::default()
            },
        };
        result.more = sets.collect();
        if warnings > 0 {
            result.messages = self.warnings().await;
        }
        if self.manual && opens_transaction(sql) && !commits_implicitly(sql) {
            self.in_transaction = true;
        }
        Ok(result)
    }

    async fn scan(&mut self, sql: &str, tx: Sender<ScanItem>) -> Result<()> {
        let mut query = self.conn.query_iter(sql).await.map_err(sql_error)?;
        let columns = query.columns().unwrap_or_else(|| Arc::from(Vec::new()));
        let kinds: Vec<ValueKind> = columns.iter().map(kind_of).collect();
        let meta = columns
            .iter()
            .zip(&kinds)
            .map(|(c, kind)| ColumnMeta::new(c.name_str(), type_name(c), *kind))
            .collect();
        let mut open = tx.send(ScanItem::Columns(meta)).await.is_ok();
        let mut batch = Vec::with_capacity(SCAN_BATCH);
        // Lignes lues jusqu'au bout même après une annulation : la connexion reste utilisable.
        while let Some(row) = query.next().await.map_err(sql_error)? {
            if !open {
                continue;
            }
            batch.push(
                row.unwrap()
                    .into_iter()
                    .zip(columns.iter().zip(&kinds))
                    .map(|(raw, (column, kind))| value(column, *kind, raw))
                    .collect(),
            );
            if batch.len() == SCAN_BATCH {
                open = tx
                    .send(ScanItem::Rows(std::mem::take(&mut batch)))
                    .await
                    .is_ok();
            }
        }
        query.drop_result().await.map_err(sql_error)?;
        if open && !batch.is_empty() {
            let _ = tx.send(ScanItem::Rows(batch)).await;
        }
        Ok(())
    }

    async fn explain(&mut self, sql: &str, analyze: bool) -> Result<Plan> {
        let read_only = returns_rows(sql);
        let before = if analyze {
            self.counters().await
        } else {
            HashMap::new()
        };
        if self.mariadb {
            // MariaDB : EXPLAIN / ANALYZE au format JSON (ANALYZE exécute la requête).
            let query = if analyze {
                format!("ANALYZE FORMAT=JSON {sql}")
            } else {
                format!("EXPLAIN FORMAT=JSON {sql}")
            };
            let raw = if analyze {
                self.analyzed(&query, read_only).await?
            } else {
                self.conn.query_first(&query).await.map_err(sql_error)?
            };
            let mut plan = plan::parse_mysql_json(&raw.ok_or_else(|| err!(PlanParse))?, analyze)?;
            if analyze {
                plan.statistics = plan::mysql_statistics(&before, &self.counters().await);
            }
            return Ok(plan);
        }
        if analyze {
            // MySQL 8.0.18+ : arbre avec temps et lignes réels.
            let raw = self
                .analyzed(&format!("EXPLAIN ANALYZE {sql}"), read_only)
                .await?
                .ok_or_else(|| err!(PlanParse))?;
            let mut plan = plan::parse_mysql_tree(&raw, true)?;
            plan.statistics = plan::mysql_statistics(&before, &self.counters().await);
            return Ok(plan);
        }
        // MySQL 8.0.16+ : arbre ; plus ancien : JSON.
        match self
            .conn
            .query_first::<String, _>(format!("EXPLAIN FORMAT=TREE {sql}"))
            .await
        {
            Ok(Some(raw)) => plan::parse_mysql_tree(&raw, false),
            _ => {
                let raw: Option<String> = self
                    .conn
                    .query_first(format!("EXPLAIN FORMAT=JSON {sql}"))
                    .await
                    .map_err(sql_error)?;
                plan::parse_mysql_json(&raw.ok_or_else(|| err!(PlanParse))?, false)
            }
        }
    }

    async fn schemas(&mut self) -> Result<Vec<SchemaInfo>> {
        let current: Option<Option<String>> = self
            .conn
            .query_first("SELECT DATABASE()")
            .await
            .map_err(sql_error)?;
        let current = current.flatten().unwrap_or_default();
        let names: Vec<String> = self
            .conn
            .query("SELECT SCHEMA_NAME FROM information_schema.SCHEMATA ORDER BY SCHEMA_NAME")
            .await
            .map_err(sql_error)?;
        Ok(names
            .into_iter()
            .map(|name| SchemaInfo {
                is_default: name == current,
                is_system: SYSTEM_SCHEMAS.contains(&name.to_ascii_lowercase().as_str()),
                name,
            })
            .collect())
    }

    async fn objects(&mut self, schema: &str, kind: ObjectKind) -> Result<Vec<DbObject>> {
        let (sql, child) = match kind {
            ObjectKind::Table => (
                "SELECT TABLE_NAME, NULL, TABLE_COMMENT FROM information_schema.TABLES \
                 WHERE TABLE_SCHEMA = ? AND TABLE_TYPE IN ('BASE TABLE', 'SYSTEM VERSIONED') \
                 ORDER BY TABLE_NAME",
                false,
            ),
            ObjectKind::View => (
                "SELECT TABLE_NAME, NULL, NULL FROM information_schema.TABLES \
                 WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'VIEW' ORDER BY TABLE_NAME",
                false,
            ),
            ObjectKind::Sequence => (
                "SELECT TABLE_NAME, NULL, NULL FROM information_schema.TABLES \
                 WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'SEQUENCE' ORDER BY TABLE_NAME",
                false,
            ),
            ObjectKind::Procedure | ObjectKind::Function => (
                if kind == ObjectKind::Procedure {
                    "SELECT ROUTINE_NAME, NULL, NULL FROM information_schema.ROUTINES \
                     WHERE ROUTINE_SCHEMA = ? AND ROUTINE_TYPE = 'PROCEDURE' ORDER BY ROUTINE_NAME"
                } else {
                    "SELECT ROUTINE_NAME, NULL, DTD_IDENTIFIER FROM information_schema.ROUTINES \
                     WHERE ROUTINE_SCHEMA = ? AND ROUTINE_TYPE = 'FUNCTION' ORDER BY ROUTINE_NAME"
                },
                false,
            ),
            ObjectKind::Event => (
                "SELECT EVENT_NAME, NULL, \
                 CONCAT(IF(EVENT_TYPE = 'RECURRING', \
                   CONCAT('EVERY ', INTERVAL_VALUE, ' ', INTERVAL_FIELD), \
                   CONCAT('AT ', EXECUTE_AT)), \
                   IF(STATUS IN ('ENABLED', 'DISABLED'), '', CONCAT(' · ', STATUS))), \
                 IF(STATUS = 'ENABLED', NULL, 'disabled') \
                 FROM information_schema.EVENTS WHERE EVENT_SCHEMA = ? ORDER BY EVENT_NAME",
                false,
            ),
            ObjectKind::Trigger => (
                "SELECT TRIGGER_NAME, EVENT_OBJECT_TABLE, \
                 CONCAT(ACTION_TIMING, ' ', EVENT_MANIPULATION) \
                 FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = ? ORDER BY TRIGGER_NAME",
                true,
            ),
            _ => return Ok(Vec::new()),
        };
        let rows = self.strings(sql, vec![schema.to_string()]).await?;
        Ok(rows
            .into_iter()
            .map(|r| {
                let mut object = DbObject::new(schema, &r[0], kind);
                if child && !r[1].is_empty() {
                    object = object.parent(&r[1]);
                }
                // Tables : la troisième colonne est leur commentaire.
                if kind == ObjectKind::Table {
                    object = object.comment(Some(r[2].clone()));
                } else if !r[2].is_empty() {
                    object = object.detail(&r[2]);
                }
                // Évènements seulement : la seule requête à quatre colonnes.
                object.state(r.get(3).map(String::as_str))
            })
            .collect())
    }

    async fn columns(&mut self, schema: &str, table: &str) -> Result<Vec<ColumnInfo>> {
        let rows = self
            .strings(
                "SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_KEY, \
                 COALESCE(COLUMN_DEFAULT, ''), ISNULL(COLUMN_DEFAULT), EXTRA, COLUMN_COMMENT \
                 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? \
                 ORDER BY ORDINAL_POSITION",
                vec![schema.to_string(), table.to_string()],
            )
            .await?;
        Ok(rows
            .into_iter()
            .map(|r| ColumnInfo {
                on_update: super::mysql_on_update(&r[6]),
                name: r[0].clone(),
                data_type: r[1].clone(),
                nullable: r[2] == "YES",
                primary_key: r[3] == "PRI",
                default: super::mysql_default(
                    (r[5] != "1").then_some(r[4].as_str()),
                    &r[6],
                    &r[1],
                    self.mariadb,
                ),
                auto_increment: r[6].to_ascii_lowercase().contains("auto_increment"),
                comment: super::comment(Some(r[7].clone())),
            })
            .collect())
    }

    async fn schema_columns(&mut self, schema: &str) -> Result<Vec<TableColumnInfo>> {
        let rows = self
            .strings(
                "SELECT c.TABLE_NAME, c.COLUMN_NAME, c.COLUMN_TYPE, c.IS_NULLABLE, c.COLUMN_KEY, \
                 COALESCE(c.COLUMN_DEFAULT, ''), ISNULL(c.COLUMN_DEFAULT), c.EXTRA, \
                 c.COLUMN_COMMENT, \
                 CASE WHEN t.TABLE_TYPE = 'VIEW' THEN '' ELSE COALESCE(t.TABLE_COMMENT, '') END \
                 FROM information_schema.COLUMNS c \
                 LEFT JOIN information_schema.TABLES t \
                   ON t.TABLE_SCHEMA = c.TABLE_SCHEMA AND t.TABLE_NAME = c.TABLE_NAME \
                 WHERE c.TABLE_SCHEMA = ? \
                 ORDER BY c.TABLE_NAME, c.ORDINAL_POSITION",
                vec![schema.to_string()],
            )
            .await?;
        Ok(super::group_table_columns(rows.into_iter().map(|r| {
            (
                r[0].clone(),
                super::comment(Some(r[9].clone())),
                ColumnInfo {
                    on_update: super::mysql_on_update(&r[7]),
                    name: r[1].clone(),
                    data_type: r[2].clone(),
                    nullable: r[3] == "YES",
                    primary_key: r[4] == "PRI",
                    default: super::mysql_default(
                        (r[6] != "1").then_some(r[5].as_str()),
                        &r[7],
                        &r[2],
                        self.mariadb,
                    ),
                    auto_increment: r[7].to_ascii_lowercase().contains("auto_increment"),
                    comment: super::comment(Some(r[8].clone())),
                },
            )
        })))
    }

    async fn table_objects(
        &mut self,
        schema: &str,
        table: &str,
        kind: ObjectKind,
    ) -> Result<Vec<DbObject>> {
        let params = vec![schema.to_string(), table.to_string()];
        let mut objects = Vec::new();
        match kind {
            ObjectKind::Index => {
                let rows = self
                    .strings(
                        "SELECT INDEX_NAME, MIN(NON_UNIQUE), \
                         GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX SEPARATOR ', ') \
                         FROM information_schema.STATISTICS \
                         WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? \
                         GROUP BY INDEX_NAME ORDER BY INDEX_NAME = 'PRIMARY' DESC, INDEX_NAME",
                        params,
                    )
                    .await?;
                for r in rows {
                    let primary = r[0] == "PRIMARY";
                    let detail = if !primary && r[1] == "0" {
                        format!("UNIQUE ({})", r[2])
                    } else {
                        format!("({})", r[2])
                    };
                    let kind = if primary {
                        ObjectKind::PrimaryKey
                    } else {
                        ObjectKind::Index
                    };
                    objects.push(
                        DbObject::new(schema, &r[0], kind)
                            .parent(table)
                            .detail(detail),
                    );
                }
            }
            ObjectKind::ForeignKey => {
                let rows = self
                    .strings(
                        "SELECT CONSTRAINT_NAME, \
                         GROUP_CONCAT(COLUMN_NAME ORDER BY ORDINAL_POSITION SEPARATOR ', '), \
                         MIN(REFERENCED_TABLE_NAME), \
                         GROUP_CONCAT(REFERENCED_COLUMN_NAME ORDER BY ORDINAL_POSITION SEPARATOR ', ') \
                         FROM information_schema.KEY_COLUMN_USAGE \
                         WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? \
                         AND REFERENCED_TABLE_NAME IS NOT NULL \
                         GROUP BY CONSTRAINT_NAME ORDER BY CONSTRAINT_NAME",
                        params,
                    )
                    .await?;
                for r in rows {
                    objects.push(
                        DbObject::new(schema, &r[0], ObjectKind::ForeignKey)
                            .parent(table)
                            .detail(format!("({}) → {}({})", r[1], r[2], r[3])),
                    );
                }
            }
            ObjectKind::Constraint => {
                let rows = self
                    .strings(
                        "SELECT CONSTRAINT_NAME, CONSTRAINT_TYPE \
                         FROM information_schema.TABLE_CONSTRAINTS \
                         WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? \
                         AND CONSTRAINT_TYPE IN ('UNIQUE', 'CHECK') ORDER BY CONSTRAINT_NAME",
                        params,
                    )
                    .await?;
                for r in rows {
                    objects.push(
                        DbObject::new(schema, &r[0], ObjectKind::Constraint)
                            .parent(table)
                            .detail(&r[1]),
                    );
                }
            }
            ObjectKind::Trigger => {
                let rows = self
                    .strings(
                        "SELECT TRIGGER_NAME, CONCAT(ACTION_TIMING, ' ', EVENT_MANIPULATION) \
                         FROM information_schema.TRIGGERS \
                         WHERE TRIGGER_SCHEMA = ? AND EVENT_OBJECT_TABLE = ? ORDER BY TRIGGER_NAME",
                        params,
                    )
                    .await?;
                for r in rows {
                    objects.push(
                        DbObject::new(schema, &r[0], ObjectKind::Trigger)
                            .parent(table)
                            .detail(&r[1]),
                    );
                }
            }
            _ => {}
        }
        Ok(objects)
    }

    async fn completion(&mut self, schema: &str) -> Result<Vec<TableColumns>> {
        let rows = self
            .strings(
                "SELECT c.TABLE_NAME, t.TABLE_TYPE, c.COLUMN_NAME \
                 FROM information_schema.COLUMNS c \
                 JOIN information_schema.TABLES t \
                   ON t.TABLE_SCHEMA = c.TABLE_SCHEMA AND t.TABLE_NAME = c.TABLE_NAME \
                 WHERE c.TABLE_SCHEMA = ? ORDER BY c.TABLE_NAME, c.ORDINAL_POSITION",
                vec![schema.to_string()],
            )
            .await?;
        Ok(super::group_columns(rows.into_iter().map(|r| {
            let kind = if r[1] == "VIEW" {
                ObjectKind::View
            } else {
                ObjectKind::Table
            };
            (r[0].clone(), kind, r[2].clone())
        })))
    }

    async fn dependencies(&mut self, object: &DbObject) -> Result<Dependencies> {
        use crate::dependencies::mentions;
        let (schema, name) = (object.schema.clone(), object.name.clone());
        let pair = || vec![schema.clone(), name.clone()];
        let mut rows: Vec<Vec<Option<String>>> = Vec::new();
        let mut push = |row: Vec<String>| {
            rows.push(
                row.into_iter()
                    .map(|v| (!v.is_empty()).then_some(v))
                    .collect(),
            );
        };
        // Clés étrangères et déclencheurs : dans le catalogue.
        if object.kind == ObjectKind::Table {
            for row in self
                .strings(
                    "SELECT DISTINCT 'used-by', TABLE_SCHEMA, TABLE_NAME, 'table', 'foreign-key',
                       CONSTRAINT_NAME, '' FROM information_schema.KEY_COLUMN_USAGE
                     WHERE REFERENCED_TABLE_SCHEMA = ? AND REFERENCED_TABLE_NAME = ?
                       AND NOT (TABLE_SCHEMA = REFERENCED_TABLE_SCHEMA
                                AND TABLE_NAME = REFERENCED_TABLE_NAME)
                     UNION
                     SELECT DISTINCT 'uses', REFERENCED_TABLE_SCHEMA, REFERENCED_TABLE_NAME,
                       'table', 'foreign-key', CONSTRAINT_NAME, ''
                     FROM information_schema.KEY_COLUMN_USAGE
                     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND REFERENCED_TABLE_NAME IS NOT NULL
                       AND NOT (TABLE_SCHEMA = REFERENCED_TABLE_SCHEMA
                                AND TABLE_NAME = REFERENCED_TABLE_NAME)
                     UNION
                     SELECT 'used-by', TRIGGER_SCHEMA, TRIGGER_NAME, 'trigger', 'trigger', '',
                       EVENT_OBJECT_TABLE FROM information_schema.TRIGGERS
                     WHERE EVENT_OBJECT_SCHEMA = ? AND EVENT_OBJECT_TABLE = ?",
                    [pair(), pair(), pair()].concat(),
                )
                .await?
            {
                push(row);
            }
        }
        // Code qui nomme l'objet : vues (texte normalisé, `base`.`nom`), routines,
        // déclencheurs, évènements ; nom seul accepté dans le même schéma.
        let code = self
            .strings(
                "SELECT 'view', TABLE_SCHEMA, TABLE_NAME, VIEW_DEFINITION, ''
                 FROM information_schema.VIEWS WHERE VIEW_DEFINITION LIKE CONCAT('%', ?, '%')
                 UNION ALL
                 SELECT LOWER(ROUTINE_TYPE), ROUTINE_SCHEMA, ROUTINE_NAME, ROUTINE_DEFINITION, ''
                 FROM information_schema.ROUTINES WHERE ROUTINE_DEFINITION LIKE CONCAT('%', ?, '%')
                 UNION ALL
                 SELECT 'trigger', TRIGGER_SCHEMA, TRIGGER_NAME, ACTION_STATEMENT, EVENT_OBJECT_TABLE
                 FROM information_schema.TRIGGERS WHERE ACTION_STATEMENT LIKE CONCAT('%', ?, '%')
                 UNION ALL
                 SELECT 'event', EVENT_SCHEMA, EVENT_NAME, EVENT_DEFINITION, ''
                 FROM information_schema.EVENTS WHERE EVENT_DEFINITION LIKE CONCAT('%', ?, '%')",
                vec![name.clone(), name.clone(), name.clone(), name.clone()],
            )
            .await?;
        let named = |text: &str, in_schema: &str| {
            mentions(text, &format!("`{schema}`.`{name}`"))
                || mentions(text, &format!("{schema}.{name}"))
                || (in_schema.eq_ignore_ascii_case(&schema) && mentions(text, &name))
        };
        let kind_text = mysql_kind(object.kind);
        for row in code {
            let [kind, owner, other, text, parent] = &row[..] else {
                continue;
            };
            if kind == kind_text && owner == &schema && other == &name {
                continue;
            }
            if named(text, owner) {
                let via = if kind == "trigger" { "trigger" } else { "code" };
                let already = kind == "trigger" && parent.eq_ignore_ascii_case(&name);
                if !already {
                    push(vec![
                        "used-by".into(),
                        owner.clone(),
                        other.clone(),
                        kind.clone(),
                        via.into(),
                        String::new(),
                        parent.clone(),
                    ]);
                }
            }
        }
        // Ce qu'emploie le code de l'objet : tables, vues et routines du schéma nommées.
        let own = match object.kind {
            ObjectKind::View => Some(
                "SELECT VIEW_DEFINITION FROM information_schema.VIEWS
                 WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?",
            ),
            ObjectKind::Function | ObjectKind::Procedure => Some(
                "SELECT ROUTINE_DEFINITION FROM information_schema.ROUTINES
                 WHERE ROUTINE_SCHEMA = ? AND ROUTINE_NAME = ?",
            ),
            ObjectKind::Trigger => Some(
                "SELECT ACTION_STATEMENT FROM information_schema.TRIGGERS
                 WHERE TRIGGER_SCHEMA = ? AND TRIGGER_NAME = ?",
            ),
            ObjectKind::Event => Some(
                "SELECT EVENT_DEFINITION FROM information_schema.EVENTS
                 WHERE EVENT_SCHEMA = ? AND EVENT_NAME = ?",
            ),
            _ => None,
        };
        if let Some(sql) = own {
            let source = self.strings(sql, pair()).await?;
            if let Some(text) = source.first().and_then(|r| r.first()) {
                if let Some(parent) = object
                    .parent
                    .as_ref()
                    .filter(|_| object.kind == ObjectKind::Trigger)
                {
                    push(vec![
                        "uses".into(),
                        schema.clone(),
                        parent.clone(),
                        "table".into(),
                        "trigger".into(),
                        String::new(),
                        String::new(),
                    ]);
                }
                for row in self
                    .strings(
                        "SELECT IF(TABLE_TYPE = 'VIEW', 'view', 'table'), TABLE_NAME
                         FROM information_schema.TABLES WHERE TABLE_SCHEMA = ?
                         UNION ALL
                         SELECT LOWER(ROUTINE_TYPE), ROUTINE_NAME
                         FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = ?",
                        vec![schema.clone(), schema.clone()],
                    )
                    .await?
                {
                    let [kind, other] = &row[..] else { continue };
                    if (kind == kind_text && other == &name) || !mentions(text, other) {
                        continue;
                    }
                    push(vec![
                        "uses".into(),
                        schema.clone(),
                        other.clone(),
                        kind.clone(),
                        "code".into(),
                        String::new(),
                        String::new(),
                    ]);
                }
            }
        }
        Ok(crate::dependencies::dependency_rows(rows, |kind| {
            Some(match kind {
                "table" => ObjectKind::Table,
                "view" => ObjectKind::View,
                "function" => ObjectKind::Function,
                "procedure" => ObjectKind::Procedure,
                "trigger" => ObjectKind::Trigger,
                "event" => ObjectKind::Event,
                _ => return None,
            })
        }))
    }

    async fn comment(&mut self, object: &DbObject) -> Result<Option<String>> {
        // Les vues n'ont pas de commentaire (TABLE_COMMENT vaut « VIEW »).
        if object.kind != ObjectKind::Table {
            return Ok(None);
        }
        let rows = self
            .strings(
                "SELECT TABLE_COMMENT FROM information_schema.TABLES \
                 WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND TABLE_TYPE <> 'VIEW'",
                vec![object.schema.clone(), object.name.clone()],
            )
            .await?;
        Ok(super::comment(
            rows.into_iter().next().and_then(|r| r.into_iter().next()),
        ))
    }

    async fn table_stats(&mut self, schema: &str, table: &str) -> Result<Option<TableStats>> {
        let params = vec![schema.to_string(), table.to_string()];
        // Statistiques persistantes d'InnoDB (date du dernier calcul) : lisibles avec le droit
        // SELECT sur le schéma `mysql` ; sinon, les lignes estimées d'information_schema.
        let innodb = self
            .strings(
                "SELECT DATE_FORMAT(last_update, '%Y-%m-%d %H:%i:%s'), n_rows \
                 FROM mysql.innodb_table_stats WHERE database_name = ? AND table_name = ?",
                params.clone(),
            )
            .await;
        let rows = match innodb {
            Ok(rows) if !rows.is_empty() => rows,
            _ => {
                self.strings(
                    "SELECT '', TABLE_ROWS FROM information_schema.TABLES \
                     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND TABLE_TYPE <> 'VIEW'",
                    params,
                )
                .await?
            }
        };
        Ok(rows.into_iter().next().map(|r| {
            let at = |i: usize| r.get(i).filter(|v| !v.is_empty()).cloned();
            TableStats {
                analyzed: at(0),
                rows: at(1).and_then(|v| v.parse().ok()),
                ..TableStats::default()
            }
        }))
    }

    async fn table_design(&mut self, schema: &str, table: &str) -> Result<TableDesign> {
        let params = vec![schema.to_string(), table.to_string()];
        // Les index des clés étrangères (créés par MySQL) restent visibles : ils sont modifiables.
        let rows = self
            .strings(
                "SELECT INDEX_NAME, COLUMN_NAME, NON_UNIQUE, COLLATION \
                 FROM information_schema.STATISTICS \
                 WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND INDEX_NAME <> 'PRIMARY' \
                 AND COLUMN_NAME IS NOT NULL ORDER BY INDEX_NAME, SEQ_IN_INDEX",
                params.clone(),
            )
            .await?;
        let indexes = super::group_indexes(rows.into_iter().map(|r| {
            let column = if r[3] == "D" {
                format!("{} DESC", r[1])
            } else {
                r[1].clone()
            };
            (r[0].clone(), column, r[2] == "0", false)
        }));
        let rows = self
            .strings(
                "SELECT k.CONSTRAINT_NAME, k.COLUMN_NAME, k.REFERENCED_TABLE_SCHEMA, \
                 k.REFERENCED_TABLE_NAME, k.REFERENCED_COLUMN_NAME, r.DELETE_RULE, r.UPDATE_RULE \
                 FROM information_schema.KEY_COLUMN_USAGE k \
                 JOIN information_schema.REFERENTIAL_CONSTRAINTS r \
                   ON r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA \
                   AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME AND r.TABLE_NAME = k.TABLE_NAME \
                 WHERE k.TABLE_SCHEMA = ? AND k.TABLE_NAME = ? \
                 ORDER BY k.CONSTRAINT_NAME, k.ORDINAL_POSITION",
                params.clone(),
            )
            .await?;
        let foreign_keys = super::group_foreign_keys(
            rows.into_iter()
                .map(|r| std::array::from_fn(|i| r.get(i).cloned().unwrap_or_default())),
        );
        // CHECK : MySQL 8.0.16 et MariaDB 10.2 (avant : aucune, la table n'existe pas).
        let sql = if self.mariadb {
            "SELECT CONSTRAINT_NAME, CHECK_CLAUSE FROM information_schema.CHECK_CONSTRAINTS \
             WHERE CONSTRAINT_SCHEMA = ? AND TABLE_NAME = ? ORDER BY CONSTRAINT_NAME"
        } else {
            "SELECT c.CONSTRAINT_NAME, c.CHECK_CLAUSE \
             FROM information_schema.CHECK_CONSTRAINTS c \
             JOIN information_schema.TABLE_CONSTRAINTS t \
               ON t.CONSTRAINT_SCHEMA = c.CONSTRAINT_SCHEMA \
               AND t.CONSTRAINT_NAME = c.CONSTRAINT_NAME AND t.CONSTRAINT_TYPE = 'CHECK' \
             WHERE t.TABLE_SCHEMA = ? AND t.TABLE_NAME = ? ORDER BY c.CONSTRAINT_NAME"
        };
        let checks = self
            .strings(sql, params)
            .await
            .unwrap_or_default()
            .into_iter()
            .map(|r| CheckInfo {
                name: r[0].clone(),
                expression: r[1].clone(),
            })
            .collect();
        Ok(TableDesign {
            indexes,
            foreign_keys,
            checks,
            triggers: Vec::new(),
        })
    }

    async fn table_triggers(&mut self, schema: &str, table: &str) -> Result<Vec<TriggerInfo>> {
        // Toujours actifs, une opération chacun, une fois par ligne.
        let rows = self
            .strings(
                "SELECT TRIGGER_NAME, ACTION_TIMING, EVENT_MANIPULATION, ACTION_STATEMENT \
                 FROM information_schema.TRIGGERS \
                 WHERE EVENT_OBJECT_SCHEMA = ? AND EVENT_OBJECT_TABLE = ? ORDER BY TRIGGER_NAME",
                vec![schema.to_string(), table.to_string()],
            )
            .await?;
        Ok(rows
            .into_iter()
            .map(|r| {
                let (timing, event) = (r[1].to_ascii_uppercase(), r[2].to_ascii_uppercase());
                let definition = format!(
                    "CREATE TRIGGER {} {timing} {event} ON {} FOR EACH ROW\n{};\n",
                    quote(&r[0]),
                    quote(table),
                    r[3].trim_end().trim_end_matches(';')
                );
                TriggerInfo {
                    name: r[0].clone(),
                    timing: match timing.as_str() {
                        "BEFORE" => Some(TriggerTiming::Before),
                        "AFTER" => Some(TriggerTiming::After),
                        _ => None,
                    },
                    events: super::trigger_events(&event),
                    for_each_row: true,
                    enabled: true,
                    definition: Some(definition),
                }
            })
            .collect())
    }

    async fn schema_design(
        &mut self,
        schema: &str,
        tables: &[String],
    ) -> Result<Vec<Option<TableDesign>>> {
        // Mêmes requêtes que `table_design`, pour toutes les tables du schéma à la fois.
        let params = vec![schema.to_string()];
        let rows = self
            .strings(
                "SELECT TABLE_NAME, INDEX_NAME, COLUMN_NAME, NON_UNIQUE, COLLATION \
                 FROM information_schema.STATISTICS \
                 WHERE TABLE_SCHEMA = ? AND INDEX_NAME <> 'PRIMARY' \
                 AND COLUMN_NAME IS NOT NULL ORDER BY TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX",
                params.clone(),
            )
            .await?;
        let indexes = super::by_table(rows.into_iter().map(|r| {
            let column = if r[4] == "D" {
                format!("{} DESC", r[2])
            } else {
                r[2].clone()
            };
            (r[0].clone(), (r[1].clone(), column, r[3] == "0", false))
        }));
        let rows = self
            .strings(
                "SELECT k.TABLE_NAME, k.CONSTRAINT_NAME, k.COLUMN_NAME, \
                 k.REFERENCED_TABLE_SCHEMA, k.REFERENCED_TABLE_NAME, k.REFERENCED_COLUMN_NAME, \
                 r.DELETE_RULE, r.UPDATE_RULE \
                 FROM information_schema.KEY_COLUMN_USAGE k \
                 JOIN information_schema.REFERENTIAL_CONSTRAINTS r \
                   ON r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA \
                   AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME AND r.TABLE_NAME = k.TABLE_NAME \
                 WHERE k.TABLE_SCHEMA = ? \
                 ORDER BY k.TABLE_NAME, k.CONSTRAINT_NAME, k.ORDINAL_POSITION",
                params.clone(),
            )
            .await?;
        let keys = super::by_table(rows.into_iter().map(|r| {
            (
                r.first().cloned().unwrap_or_default(),
                std::array::from_fn(|i| r.get(i + 1).cloned().unwrap_or_default()),
            )
        }));
        // CHECK : MySQL 8.0.16 et MariaDB 10.2 (avant : aucune, la table n'existe pas).
        let sql = if self.mariadb {
            "SELECT TABLE_NAME, CONSTRAINT_NAME, CHECK_CLAUSE \
             FROM information_schema.CHECK_CONSTRAINTS \
             WHERE CONSTRAINT_SCHEMA = ? ORDER BY TABLE_NAME, CONSTRAINT_NAME"
        } else {
            "SELECT t.TABLE_NAME, c.CONSTRAINT_NAME, c.CHECK_CLAUSE \
             FROM information_schema.CHECK_CONSTRAINTS c \
             JOIN information_schema.TABLE_CONSTRAINTS t \
               ON t.CONSTRAINT_SCHEMA = c.CONSTRAINT_SCHEMA \
               AND t.CONSTRAINT_NAME = c.CONSTRAINT_NAME AND t.CONSTRAINT_TYPE = 'CHECK' \
             WHERE t.TABLE_SCHEMA = ? ORDER BY t.TABLE_NAME, c.CONSTRAINT_NAME"
        };
        let checks = super::by_table(
            self.strings(sql, params)
                .await
                .unwrap_or_default()
                .into_iter()
                .map(|r| {
                    (
                        r[0].clone(),
                        CheckInfo {
                            name: r[1].clone(),
                            expression: r[2].clone(),
                        },
                    )
                }),
        );
        Ok(super::designs(tables, indexes, keys, checks))
    }

    async fn relations(&mut self, schema: &str) -> Result<Vec<Relation>> {
        let rows = self
            .strings(
                "SELECT CONSTRAINT_NAME, TABLE_SCHEMA, TABLE_NAME, COLUMN_NAME, \
                 REFERENCED_TABLE_SCHEMA, REFERENCED_TABLE_NAME, REFERENCED_COLUMN_NAME \
                 FROM information_schema.KEY_COLUMN_USAGE \
                 WHERE TABLE_SCHEMA = ? AND REFERENCED_TABLE_NAME IS NOT NULL \
                 ORDER BY TABLE_NAME, CONSTRAINT_NAME, ORDINAL_POSITION",
                vec![schema.to_string()],
            )
            .await?;
        Ok(super::group_relations(rows.into_iter().map(|r| {
            std::array::from_fn(|i| r.get(i).cloned().unwrap_or_default())
        })))
    }

    async fn parameters(&mut self, object: &DbObject) -> Result<Vec<RoutineParameter>> {
        let routine = if object.kind == ObjectKind::Procedure {
            "PROCEDURE"
        } else {
            "FUNCTION"
        };
        let rows = self
            .strings(
                "SELECT COALESCE(PARAMETER_NAME, ''), DTD_IDENTIFIER, COALESCE(PARAMETER_MODE, '') \
                 FROM information_schema.PARAMETERS \
                 WHERE SPECIFIC_SCHEMA = ? AND SPECIFIC_NAME = ? AND ROUTINE_TYPE = ? \
                 ORDER BY ORDINAL_POSITION",
                vec![
                    object.schema.clone(),
                    object.name.clone(),
                    routine.to_string(),
                ],
            )
            .await?;
        Ok(rows
            .into_iter()
            .map(|r| RoutineParameter {
                name: r[0].clone(),
                data_type: r[1].clone(),
                mode: match r[2].as_str() {
                    // Pas de sens : valeur renvoyée par une fonction.
                    "" => ParameterMode::Return,
                    "OUT" => ParameterMode::Out,
                    "INOUT" => ParameterMode::InOut,
                    _ => ParameterMode::In,
                },
            })
            .collect())
    }

    async fn source(&mut self, object: &DbObject) -> Result<String> {
        // Index et clé primaire : pas de SHOW CREATE à eux, leur ligne de celui de la table.
        if let (ObjectKind::Index | ObjectKind::PrimaryKey, Some(parent)) =
            (object.kind, &object.parent)
        {
            let table = DbObject::new(&object.schema, parent, ObjectKind::Table);
            let ddl = self.source(&table).await?;
            return key_definition(&ddl, object)
                .map(|key| {
                    let table = format!("{}.{}", quote(&object.schema), quote(parent));
                    format!("ALTER TABLE {table}\n    ADD {key};\n")
                })
                .ok_or_else(|| err!(ObjectNotFound).subject(&object.name));
        }
        let name = format!("{}.{}", quote(&object.schema), quote(&object.name));
        // SHOW CREATE … : colonne du texte selon le type d'objet.
        let (sql, column) = match object.kind {
            ObjectKind::Table => (format!("SHOW CREATE TABLE {name}"), 1),
            ObjectKind::View => (format!("SHOW CREATE VIEW {name}"), 1),
            ObjectKind::Sequence => (format!("SHOW CREATE SEQUENCE {name}"), 1),
            ObjectKind::Procedure => (format!("SHOW CREATE PROCEDURE {name}"), 2),
            ObjectKind::Function => (format!("SHOW CREATE FUNCTION {name}"), 2),
            ObjectKind::Trigger => (format!("SHOW CREATE TRIGGER {name}"), 2),
            ObjectKind::Event => (format!("SHOW CREATE EVENT {name}"), 3),
            _ => return Err(err!(Unsupported).subject(&object.name)),
        };
        let row: Option<mysql_async::Row> =
            self.conn.query_first(sql).await.map_err(|e| match e {
                mysql_async::Error::Server(_) => err!(ObjectNotFound).subject(&object.name),
                e => sql_error(e),
            })?;
        let text = row
            .and_then(|r| r.get_opt::<Option<String>, _>(column).and_then(|v| v.ok()))
            .flatten()
            .ok_or_else(|| err!(ObjectNotFound).subject(&object.name))?;
        Ok(format!("{};", text.trim_end().trim_end_matches(';')))
    }

    async fn set_read_only(&mut self, on: bool) -> Result<()> {
        // Caractéristique des transactions suivantes de la session, validation automatique
        // comprise (MySQL 5.6.5 et plus, MariaDB 10.0 et plus).
        let sql = if on {
            "SET SESSION TRANSACTION READ ONLY"
        } else {
            "SET SESSION TRANSACTION READ WRITE"
        };
        self.conn.query_drop(sql).await.map_err(sql_error)
    }

    async fn set_auto_commit(&mut self, on: bool) -> Result<()> {
        let sql = if on {
            "SET autocommit = 1"
        } else {
            "SET autocommit = 0"
        };
        self.conn.query_drop(sql).await.map_err(sql_error)?;
        self.manual = !on;
        // Repasser à 1 valide la transaction ouverte.
        if on {
            self.in_transaction = false;
        }
        Ok(())
    }

    async fn in_transaction(&mut self) -> Result<bool> {
        Ok(self.in_transaction)
    }

    async fn commit(&mut self) -> Result<()> {
        self.conn.query_drop("COMMIT").await.map_err(sql_error)?;
        self.in_transaction = false;
        Ok(())
    }

    async fn rollback(&mut self) -> Result<()> {
        self.conn.query_drop("ROLLBACK").await.map_err(sql_error)?;
        self.in_transaction = false;
        Ok(())
    }

    fn canceller(&self) -> Option<Arc<dyn Canceller>> {
        Some(Arc::new(MySqlCanceller {
            opts: self.opts.clone(),
            id: self.conn.id(),
        }))
    }
}

/// Annulation par KILL QUERY, depuis une connexion à part.
struct MySqlCanceller {
    opts: Opts,
    id: u32,
}

#[async_trait]
impl Canceller for MySqlCanceller {
    async fn cancel(&self) -> Result<()> {
        let mut conn = Conn::new(self.opts.clone())
            .await
            .map_err(|e| err!(Unreachable).detail(e))?;
        conn.query_drop(format!("KILL QUERY {}", self.id))
            .await
            .map_err(sql_error)?;
        let _ = conn.disconnect().await;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quoting() {
        assert_eq!(quote("ventes"), "`ventes`");
        assert_eq!(quote("a`b"), "`a``b`");
    }

    /// Index et clé primaire : lus dans le SHOW CREATE TABLE de leur table.
    #[test]
    fn keys_of_a_table() {
        let ddl = "CREATE TABLE `t` (\n  `id` int NOT NULL,\n  `nom` varchar(9) DEFAULT 'KEY `nom` ',\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `nom` (`nom`),\n  KEY `nom_2` (`nom`,`id`),\n  FULLTEXT KEY `texte` (`nom`),\n  CONSTRAINT `fk` FOREIGN KEY (`id`) REFERENCES `u` (`id`)\n) ENGINE=InnoDB";
        let key = |name: &str, kind| key_definition(ddl, &DbObject::new("s", name, kind));
        assert_eq!(
            key("PRIMARY", ObjectKind::PrimaryKey),
            Some("PRIMARY KEY (`id`)")
        );
        assert_eq!(
            key("nom", ObjectKind::Index),
            Some("UNIQUE KEY `nom` (`nom`)")
        );
        assert_eq!(
            key("nom_2", ObjectKind::Index),
            Some("KEY `nom_2` (`nom`,`id`)")
        );
        assert_eq!(
            key("texte", ObjectKind::Index),
            Some("FULLTEXT KEY `texte` (`nom`)")
        );
        assert_eq!(key("fk", ObjectKind::Index), None);
    }
}
