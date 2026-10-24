//! PostgreSQL (tokio-postgres, Rust pur). Les valeurs arrivent au format binaire du
//! protocole et sont décodées ici pour tous les types courants (décimaux exacts, dates,
//! intervalles, UUID, JSON, tableaux…) ; un type inconnu est affiché en texte s'il est
//! lisible, sinon en hexadécimal. Les messages NOTICE (RAISE NOTICE) sont recueillis.

use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use chrono::{Duration, NaiveDate, NaiveDateTime, NaiveTime};
use futures_util::{pin_mut, StreamExt, TryStreamExt};
use tokio_postgres::types::{FromSql, Kind, ToSql, Type};
use tokio_postgres::{AsyncMessage, CancelToken, Client, Config, SimpleQueryMessage};
use tokio_postgres_rustls::MakeRustlsConnect;

use super::tls;
use crate::driver::{missing, opens_transaction, transaction_keyword, Canceller, Driver};
use crate::plan::{self, Plan};
use crate::types::*;
use crate::{err, Error, ErrorCode, Result};

pub struct PostgresDriver {
    client: Client,
    tls: MakeRustlsConnect,
    notices: Arc<Mutex<Vec<String>>>,
    /// Validation manuelle : une modification ouvre une transaction (`opens_transaction`).
    manual: bool,
    /// Transaction ouverte, suivie d'après les instructions exécutées (tokio-postgres ne
    /// donne pas l'état de la session).
    open: bool,
}

impl PostgresDriver {
    pub async fn connect(config: &ConnectionConfig, password: &str) -> Result<Self> {
        if config.host.trim().is_empty() {
            return Err(missing("host"));
        }
        let mut pg = Config::new();
        pg.host(config.host.trim())
            .port(config.port.unwrap_or(5432))
            .user(config.username.trim())
            .dbname(if config.database.trim().is_empty() {
                "postgres"
            } else {
                config.database.trim()
            })
            .application_name("Datanuki")
            .connect_timeout(std::time::Duration::from_secs(15));
        if !password.is_empty() {
            pg.password(password);
        }
        pg.ssl_mode(match config.ssl {
            SslMode::Disable => tokio_postgres::config::SslMode::Disable,
            SslMode::Prefer => tokio_postgres::config::SslMode::Prefer,
            SslMode::Require | SslMode::VerifyFull => tokio_postgres::config::SslMode::Require,
        });
        let tls = MakeRustlsConnect::new(tls::client_config(config.ssl == SslMode::VerifyFull));
        let (client, mut connection) = pg.connect(tls.clone()).await.map_err(connect_error)?;

        // La connexion tourne à part ; ses messages asynchrones (NOTICE) sont gardés pour
        // le résultat de l'instruction en cours.
        let notices = Arc::new(Mutex::new(Vec::new()));
        let sink = notices.clone();
        tokio::spawn(async move {
            let messages = futures_util::stream::poll_fn(move |cx| connection.poll_message(cx));
            pin_mut!(messages);
            while let Some(message) = messages.next().await {
                match message {
                    Ok(AsyncMessage::Notice(notice)) => {
                        if let Ok(mut list) = sink.lock() {
                            list.push(format!("{}: {}", notice.severity(), notice.message()));
                        }
                    }
                    Ok(_) => {}
                    Err(_) => break,
                }
            }
        });
        Ok(Self {
            client,
            tls,
            notices,
            manual: false,
            open: false,
        })
    }

    /// Suit l'ouverture et la fermeture des transactions par les instructions de `sql`
    /// (plusieurs commandes : chacune dans l'ordre ; `begin` : la première a réussi).
    fn track_transaction(&mut self, sql: &str, multiple: bool, ok: bool) {
        let effects: Vec<Option<bool>> = if multiple {
            sql.split(';').map(transaction_keyword).collect()
        } else {
            vec![transaction_keyword(sql)]
        };
        for effect in effects.into_iter().flatten() {
            if !effect || ok {
                self.open = effect;
            }
        }
    }

    async fn end_transaction(&mut self, sql: &str) -> Result<()> {
        if self.open {
            let done = self.client.batch_execute(sql).await.map_err(sql_error);
            self.open = false;
            done?;
        }
        self.take_notices();
        Ok(())
    }

    /// Instruction préparée (protocole étendu) : lignes décodées selon leur type.
    async fn run_prepared(
        &self,
        statement: &tokio_postgres::Statement,
        max_rows: usize,
    ) -> Result<StatementResult> {
        let mut result = StatementResult::default();
        if statement.columns().is_empty() {
            let affected = self
                .client
                .execute(statement, &[])
                .await
                .map_err(sql_error)?;
            result.affected = Some(affected);
        } else {
            result.columns = statement
                .columns()
                .iter()
                .map(|c| ColumnMeta::new(c.name(), c.type_().name(), kind_of(c.type_())))
                .collect();
            let types: Vec<Type> = statement
                .columns()
                .iter()
                .map(|c| c.type_().clone())
                .collect();
            let stream = self
                .client
                .query_raw(statement, std::iter::empty::<&(dyn ToSql + Sync)>())
                .await
                .map_err(sql_error)?;
            pin_mut!(stream);
            while let Some(row) = stream.try_next().await.map_err(sql_error)? {
                if result.rows.len() >= max_rows {
                    result.truncated = true;
                    break;
                }
                let mut values = Vec::with_capacity(types.len());
                for (i, ty) in types.iter().enumerate() {
                    let raw: Raw = row.try_get(i).map_err(sql_error)?;
                    values.push(raw.0.map_or(Value::Null, |bytes| decode(ty, bytes)));
                }
                result.rows.push(values);
            }
        }
        Ok(result)
    }

    fn take_notices(&self) -> Vec<String> {
        self.notices
            .lock()
            .map(|mut n| std::mem::take(&mut *n))
            .unwrap_or_default()
    }

    /// Première colonne de la première ligne, en texte (protocole simple).
    async fn scalar(&self, sql: &str) -> Result<Option<String>> {
        let messages = self.client.simple_query(sql).await.map_err(sql_error)?;
        Ok(messages.into_iter().find_map(|m| match m {
            SimpleQueryMessage::Row(row) => row.get(0).map(str::to_string),
            _ => None,
        }))
    }

    async fn rows(
        &self,
        sql: &str,
        params: &[&(dyn ToSql + Sync)],
    ) -> Result<Vec<tokio_postgres::Row>> {
        self.client.query(sql, params).await.map_err(sql_error)
    }

    /// Instructions que le protocole étendu refuse (plusieurs commandes, COPY…) : protocole
    /// simple, valeurs en texte.
    async fn execute_simple(&self, sql: &str, max_rows: usize) -> Result<StatementResult> {
        let messages = self.client.simple_query(sql).await.map_err(sql_error)?;
        let mut result = StatementResult::default();
        for message in messages {
            match message {
                SimpleQueryMessage::RowDescription(columns) if result.columns.is_empty() => {
                    result.columns = columns
                        .iter()
                        .map(|c| ColumnMeta::new(c.name(), "", ValueKind::Text))
                        .collect();
                }
                SimpleQueryMessage::Row(row) => {
                    if result.columns.is_empty() {
                        result.columns = row
                            .columns()
                            .iter()
                            .map(|c| ColumnMeta::new(c.name(), "", ValueKind::Text))
                            .collect();
                    }
                    if result.rows.len() >= max_rows {
                        result.truncated = true;
                        continue;
                    }
                    result.rows.push(
                        (0..row.len())
                            .map(|i| row.get(i).map_or(Value::Null, |v| Value::Text(v.into())))
                            .collect(),
                    );
                }
                SimpleQueryMessage::CommandComplete(count) if result.columns.is_empty() => {
                    result.affected = Some(result.affected.unwrap_or(0) + count);
                }
                _ => {}
            }
        }
        Ok(result)
    }
}

fn connect_error(e: tokio_postgres::Error) -> Error {
    if let Some(db) = e.as_db_error() {
        let code = match db.code().code() {
            "28P01" | "28000" => ErrorCode::AuthFailed,
            "3D000" => ErrorCode::DatabaseNotFound,
            _ => ErrorCode::Sql,
        };
        return Error::new(code).detail(db.message());
    }
    let text = full_message(&e);
    let code = if text.contains("tls") || text.contains("TLS") || text.contains("certificate") {
        ErrorCode::Tls
    } else {
        ErrorCode::Unreachable
    };
    Error::new(code).detail(text)
}

/// Message d'erreur du serveur, avec le détail, l'indice et la position quand il y en a.
fn sql_error(e: tokio_postgres::Error) -> Error {
    let Some(db) = e.as_db_error() else {
        return err!(Sql).detail(full_message(&e));
    };
    if db.code().code() == "57014" {
        return err!(Cancelled);
    }
    let mut text = format!("{}: {} [{}]", db.severity(), db.message(), db.code().code());
    if let Some(detail) = db.detail() {
        text.push_str(&format!("\nDETAIL: {detail}"));
    }
    if let Some(hint) = db.hint() {
        text.push_str(&format!("\nHINT: {hint}"));
    }
    if let Some(tokio_postgres::error::ErrorPosition::Original(position)) = db.position() {
        text.push_str(&format!("\nPOSITION: {position}"));
    }
    err!(Sql).detail(text)
}

fn full_message(e: &dyn std::error::Error) -> String {
    let mut text = e.to_string();
    let mut source = e.source();
    while let Some(s) = source {
        text.push_str(&format!(": {s}"));
        source = s.source();
    }
    text
}

/* ── Décodage des valeurs ────────────────────────────────────────────────── */

/// Valeur brute d'une colonne, quel que soit son type.
struct Raw<'a>(Option<&'a [u8]>);

impl<'a> FromSql<'a> for Raw<'a> {
    fn from_sql(
        _ty: &Type,
        raw: &'a [u8],
    ) -> std::result::Result<Self, Box<dyn std::error::Error + Sync + Send>> {
        Ok(Raw(Some(raw)))
    }

    fn from_sql_null(
        _ty: &Type,
    ) -> std::result::Result<Self, Box<dyn std::error::Error + Sync + Send>> {
        Ok(Raw(None))
    }

    fn accepts(_ty: &Type) -> bool {
        true
    }
}

pub(crate) fn kind_of(ty: &Type) -> ValueKind {
    match *ty {
        Type::BOOL => ValueKind::Bool,
        Type::INT2 | Type::INT4 | Type::INT8 | Type::OID | Type::FLOAT4 | Type::FLOAT8 => {
            ValueKind::Number
        }
        Type::NUMERIC | Type::MONEY => ValueKind::Number,
        Type::DATE
        | Type::TIME
        | Type::TIMETZ
        | Type::TIMESTAMP
        | Type::TIMESTAMPTZ
        | Type::INTERVAL => ValueKind::Date,
        Type::JSON | Type::JSONB => ValueKind::Json,
        Type::BYTEA => ValueKind::Binary,
        Type::TEXT | Type::VARCHAR | Type::BPCHAR | Type::NAME | Type::CHAR | Type::UUID => {
            ValueKind::Text
        }
        _ => match ty.kind() {
            Kind::Enum(_) | Kind::Domain(_) => ValueKind::Text,
            _ => ValueKind::Other,
        },
    }
}

fn be<const N: usize>(raw: &[u8], at: usize) -> Option<[u8; N]> {
    raw.get(at..at + N)?.try_into().ok()
}

fn i16_at(raw: &[u8], at: usize) -> Option<i16> {
    be(raw, at).map(i16::from_be_bytes)
}

fn i32_at(raw: &[u8], at: usize) -> Option<i32> {
    be(raw, at).map(i32::from_be_bytes)
}

fn i64_at(raw: &[u8], at: usize) -> Option<i64> {
    be(raw, at).map(i64::from_be_bytes)
}

/// Décode une valeur binaire ; `None` si le format est inattendu (repli en texte brut).
pub(crate) fn decode(ty: &Type, raw: &[u8]) -> Value {
    decode_typed(ty, raw).unwrap_or_else(|| fallback(raw))
}

fn fallback(raw: &[u8]) -> Value {
    match std::str::from_utf8(raw) {
        Ok(text) if !text.contains('\0') => Value::Text(text.to_string()),
        _ => Value::Text(super::hex_preview(raw)),
    }
}

fn decode_typed(ty: &Type, raw: &[u8]) -> Option<Value> {
    Some(match *ty {
        Type::BOOL => Value::Bool(*raw.first()? != 0),
        Type::INT2 => Value::Int(i16_at(raw, 0)? as i64),
        Type::INT4 => Value::Int(i32_at(raw, 0)? as i64),
        Type::OID => Value::Int(u32::from_be_bytes(be(raw, 0)?) as i64),
        Type::INT8 => Value::Int(i64_at(raw, 0)?),
        Type::FLOAT4 => Value::Float(f32::from_be_bytes(be(raw, 0)?) as f64),
        Type::FLOAT8 => Value::Float(f64::from_be_bytes(be(raw, 0)?)),
        Type::NUMERIC => Value::Text(numeric(raw)?),
        Type::MONEY => Value::Text(format_cents(i64_at(raw, 0)?)),
        Type::CHAR => Value::Text((*raw.first()? as char).to_string()),
        Type::UUID => Value::Text(uuid(raw)?),
        Type::JSONB => Value::Text(std::str::from_utf8(raw.get(1..)?).ok()?.to_string()),
        Type::BYTEA => Value::Text(super::hex_preview(raw)),
        Type::DATE => Value::Text(date(i32_at(raw, 0)?)),
        Type::TIME => Value::Text(time(i64_at(raw, 0)?)?),
        Type::TIMETZ => {
            // Décalage en secondes à l'ouest de UTC.
            let offset = -i32_at(raw, 8)?;
            Value::Text(format!("{}{}", time(i64_at(raw, 0)?)?, utc_offset(offset)))
        }
        Type::TIMESTAMP => Value::Text(timestamp(i64_at(raw, 0)?)?),
        Type::TIMESTAMPTZ => Value::Text(format!("{}+00", timestamp(i64_at(raw, 0)?)?)),
        Type::INTERVAL => Value::Text(interval(i64_at(raw, 0)?, i32_at(raw, 8)?, i32_at(raw, 12)?)),
        Type::INET | Type::CIDR => Value::Text(inet(raw)?),
        _ => match ty.kind() {
            Kind::Array(element) => Value::Text(array(element, raw)?),
            _ => return None,
        },
    })
}

/// NUMERIC : chiffres en base 10 000, poids du premier groupe, signe et échelle.
fn numeric(raw: &[u8]) -> Option<String> {
    let ndigits = i16_at(raw, 0)? as usize;
    let weight = i16_at(raw, 2)? as i32;
    let sign = u16::from_be_bytes(be(raw, 4)?);
    let scale = u16::from_be_bytes(be(raw, 6)?) as usize;
    match sign {
        0xC000 => return Some("NaN".into()),
        0xD000 => return Some("Infinity".into()),
        0xF000 => return Some("-Infinity".into()),
        _ => {}
    }
    let digits: Vec<i16> = (0..ndigits)
        .map(|i| i16_at(raw, 8 + i * 2))
        .collect::<Option<_>>()?;
    let group = |i: i32| -> i16 {
        if i >= 0 && (i as usize) < digits.len() {
            digits[i as usize]
        } else {
            0
        }
    };
    let mut text = String::new();
    if sign == 0x4000 {
        text.push('-');
    }
    if weight < 0 {
        text.push('0');
    } else {
        for i in 0..=weight {
            if i == 0 {
                text.push_str(&group(i).to_string());
            } else {
                text.push_str(&format!("{:04}", group(i)));
            }
        }
    }
    if scale > 0 {
        let mut fraction = String::new();
        let mut i = weight + 1;
        while fraction.len() < scale {
            fraction.push_str(&format!("{:04}", group(i)));
            i += 1;
        }
        fraction.truncate(scale);
        text.push('.');
        text.push_str(&fraction);
    }
    if text == "-0" || (text.starts_with("-0.") && text[3..].chars().all(|c| c == '0')) {
        text.remove(0);
    }
    Some(text)
}

fn format_cents(cents: i64) -> String {
    let sign = if cents < 0 { "-" } else { "" };
    let abs = cents.unsigned_abs();
    format!("{sign}{}.{:02}", abs / 100, abs % 100)
}

fn uuid(raw: &[u8]) -> Option<String> {
    let b: [u8; 16] = raw.try_into().ok()?;
    Some(uuid::Uuid::from_bytes(b).hyphenated().to_string())
}

fn epoch() -> NaiveDateTime {
    NaiveDate::from_ymd_opt(2000, 1, 1)
        .and_then(|d| d.and_hms_opt(0, 0, 0))
        .expect("date valide")
}

fn date(days: i32) -> String {
    match days {
        i32::MAX => "infinity".into(),
        i32::MIN => "-infinity".into(),
        _ => (epoch().date() + Duration::days(days as i64))
            .format("%Y-%m-%d")
            .to_string(),
    }
}

/// Fraction de seconde sans zéros inutiles (« .5 », « .000123 »).
fn with_fraction(base: String, micros: u32) -> String {
    if micros == 0 {
        return base;
    }
    let fraction = format!("{micros:06}");
    format!("{base}.{}", fraction.trim_end_matches('0'))
}

fn time(micros: i64) -> Option<String> {
    let seconds = micros.div_euclid(1_000_000);
    let rest = micros.rem_euclid(1_000_000) as u32;
    let t = NaiveTime::from_num_seconds_from_midnight_opt(seconds as u32, 0)?;
    Some(with_fraction(t.format("%H:%M:%S").to_string(), rest))
}

fn timestamp(micros: i64) -> Option<String> {
    match micros {
        i64::MAX => return Some("infinity".into()),
        i64::MIN => return Some("-infinity".into()),
        _ => {}
    }
    let at = epoch().checked_add_signed(Duration::microseconds(micros))?;
    let rest = micros.rem_euclid(1_000_000) as u32;
    Some(with_fraction(
        at.format("%Y-%m-%d %H:%M:%S").to_string(),
        rest,
    ))
}

fn utc_offset(seconds: i32) -> String {
    let sign = if seconds < 0 { '-' } else { '+' };
    let abs = seconds.unsigned_abs();
    let (h, m) = (abs / 3600, (abs % 3600) / 60);
    if m == 0 {
        format!("{sign}{h:02}")
    } else {
        format!("{sign}{h:02}:{m:02}")
    }
}

/// Intervalle au format de PostgreSQL (« 1 year 2 mons 3 days 04:05:06 »).
fn interval(micros: i64, days: i32, months: i32) -> String {
    let mut parts = Vec::new();
    let (years, months) = (months / 12, months % 12);
    let unit =
        |n: i32, one: &str, many: &str| format!("{n} {}", if n.abs() == 1 { one } else { many });
    if years != 0 {
        parts.push(unit(years, "year", "years"));
    }
    if months != 0 {
        parts.push(unit(months, "mon", "mons"));
    }
    if days != 0 {
        parts.push(unit(days, "day", "days"));
    }
    if micros != 0 || parts.is_empty() {
        let sign = if micros < 0 { "-" } else { "" };
        let abs = micros.unsigned_abs();
        let secs = abs / 1_000_000;
        let base = format!(
            "{sign}{:02}:{:02}:{:02}",
            secs / 3600,
            (secs % 3600) / 60,
            secs % 60
        );
        parts.push(with_fraction(base, (abs % 1_000_000) as u32));
    }
    parts.join(" ")
}

fn inet(raw: &[u8]) -> Option<String> {
    let family = *raw.first()?;
    let bits = *raw.get(1)?;
    let len = *raw.get(3)? as usize;
    let addr = raw.get(4..4 + len)?;
    let text = match family {
        2 => std::net::Ipv4Addr::from(<[u8; 4]>::try_from(addr).ok()?).to_string(),
        _ => std::net::Ipv6Addr::from(<[u8; 16]>::try_from(addr).ok()?).to_string(),
    };
    let full = if family == 2 { 32 } else { 128 };
    Some(if bits == full {
        text
    } else {
        format!("{text}/{bits}")
    })
}

/// Tableau (une ou plusieurs dimensions) au format texte de PostgreSQL : {1,2,NULL}.
fn array(element: &Type, raw: &[u8]) -> Option<String> {
    let dims = i32_at(raw, 0)? as usize;
    if dims == 0 {
        return Some("{}".into());
    }
    let lengths: Vec<usize> = (0..dims)
        .map(|d| i32_at(raw, 12 + d * 8).map(|l| l as usize))
        .collect::<Option<_>>()?;
    let mut at = 12 + dims * 8;
    let mut values = Vec::new();
    for _ in 0..lengths.iter().product::<usize>() {
        let len = i32_at(raw, at)?;
        at += 4;
        if len < 0 {
            values.push("NULL".to_string());
            continue;
        }
        let bytes = raw.get(at..at + len as usize)?;
        at += len as usize;
        let text = decode(element, bytes).as_text().unwrap_or_default();
        let needs_quotes = text.is_empty()
            || text.eq_ignore_ascii_case("null")
            || text.contains([',', '{', '}', '"', '\\', ' ']);
        values.push(if needs_quotes {
            format!("\"{}\"", text.replace('\\', "\\\\").replace('"', "\\\""))
        } else {
            text
        });
    }
    // Regroupe par dimension, de la plus interne à la plus externe.
    for length in lengths.iter().rev() {
        values = values
            .chunks(*length.max(&1))
            .map(|chunk| format!("{{{}}}", chunk.join(",")))
            .collect();
    }
    values.into_iter().next()
}

/* ── Pilote ──────────────────────────────────────────────────────────────── */

const SCHEMA_RELKIND: &str = "
    SELECT c.relname, obj_description(c.oid, 'pg_class')
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = $1 AND c.relkind::text = ANY($2) ORDER BY c.relname";

#[async_trait]
impl Driver for PostgresDriver {
    fn provider(&self) -> Provider {
        Provider::Postgres
    }

    async fn server_info(&mut self) -> Result<ServerInfo> {
        let row = self
            .client
            .query_one(
                "SELECT version(), coalesce(current_schema(), 'public'), current_database()",
                &[],
            )
            .await
            .map_err(sql_error)?;
        let version: String = row.get(0);
        Ok(ServerInfo {
            version: version
                .split_once(" on ")
                .map_or(version.clone(), |(v, _)| v.to_string()),
            default_schema: row.get(1),
            database: row.get(2),
        })
    }

    async fn execute(&mut self, sql: &str, max_rows: usize) -> Result<StatementResult> {
        self.take_notices();
        if self.manual && !self.open && opens_transaction(sql) {
            self.client
                .batch_execute("BEGIN")
                .await
                .map_err(sql_error)?;
            self.open = true;
        }
        let statement = match self.client.prepare(sql).await {
            Ok(statement) => statement,
            Err(e)
                if e.as_db_error().is_some_and(|db| {
                    db.code().code() == "42601" && db.message().contains("multiple commands")
                }) =>
            {
                let result = self.execute_simple(sql, max_rows).await;
                self.track_transaction(sql, true, result.is_ok());
                let mut result = result?;
                result.messages = self.take_notices();
                return Ok(result);
            }
            Err(e) => return Err(sql_error(e)),
        };
        let result = self.run_prepared(&statement, max_rows).await;
        self.track_transaction(sql, false, result.is_ok());
        let mut result = result?;
        // Laisse le temps aux NOTICE émis juste avant la fin d'arriver.
        tokio::task::yield_now().await;
        result.messages = self.take_notices();
        Ok(result)
    }

    async fn explain(&mut self, sql: &str, analyze: bool) -> Result<Plan> {
        let options = if analyze {
            "ANALYZE, BUFFERS, FORMAT JSON"
        } else {
            "FORMAT JSON"
        };
        let query = format!("EXPLAIN ({options}) {sql}");
        if !analyze {
            let raw = self.scalar(&query).await?.ok_or_else(|| err!(PlanParse))?;
            return plan::parse_postgres(&raw);
        }
        // ANALYZE exécute la requête : ses effets (INSERT, UPDATE…) sont annulés. Dans une
        // transaction ouverte par l'utilisateur, par un point de sauvegarde ; sinon par une
        // transaction dédiée.
        let in_transaction = self
            .client
            .batch_execute("SAVEPOINT datanuki_explain")
            .await
            .is_ok();
        if !in_transaction {
            self.client
                .batch_execute("BEGIN")
                .await
                .map_err(sql_error)?;
        }
        let raw = self.scalar(&query).await;
        let undo = if in_transaction {
            "ROLLBACK TO SAVEPOINT datanuki_explain; RELEASE SAVEPOINT datanuki_explain"
        } else {
            "ROLLBACK"
        };
        self.client.batch_execute(undo).await.map_err(sql_error)?;
        self.take_notices();
        let raw = raw?.ok_or_else(|| err!(PlanParse))?;
        plan::parse_postgres(&raw)
    }

    async fn schemas(&mut self) -> Result<Vec<SchemaInfo>> {
        let current = self
            .scalar("SELECT current_schema()")
            .await?
            .unwrap_or_else(|| "public".into());
        let rows = self
            .rows("SELECT nspname FROM pg_namespace ORDER BY nspname", &[])
            .await?;
        Ok(rows
            .iter()
            .map(|r| {
                let name: String = r.get(0);
                SchemaInfo {
                    is_default: name == current,
                    is_system: name == "information_schema" || name.starts_with("pg_"),
                    name,
                }
            })
            .collect())
    }

    async fn objects(&mut self, schema: &str, kind: ObjectKind) -> Result<Vec<DbObject>> {
        let relkinds: &[&str] = match kind {
            ObjectKind::Table => &["r", "p", "f"],
            ObjectKind::View => &["v"],
            ObjectKind::MaterializedView => &["m"],
            ObjectKind::Sequence => &["S"],
            _ => &[],
        };
        if !relkinds.is_empty() {
            let relkinds: Vec<String> = relkinds.iter().map(|k| k.to_string()).collect();
            let rows = self.rows(SCHEMA_RELKIND, &[&schema, &relkinds]).await?;
            return Ok(rows
                .iter()
                .map(|r| {
                    let comment: Option<String> = r.get(1);
                    DbObject::new(schema, r.get::<_, String>(0), kind)
                        .detail(comment.unwrap_or_default())
                })
                .collect());
        }
        match kind {
            ObjectKind::Function | ObjectKind::Procedure => {
                let prokinds: Vec<String> = if kind == ObjectKind::Procedure {
                    vec!["p".into()]
                } else {
                    vec!["f".into(), "a".into(), "w".into()]
                };
                let rows = self
                    .rows(
                        "SELECT p.proname, pg_get_function_identity_arguments(p.oid)
                         FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                         WHERE n.nspname = $1 AND p.prokind::text = ANY($2)
                         ORDER BY p.proname, 2",
                        &[&schema, &prokinds],
                    )
                    .await?;
                Ok(rows
                    .iter()
                    .map(|r| {
                        DbObject::new(schema, r.get::<_, String>(0), kind)
                            .detail(format!("({})", r.get::<_, String>(1)))
                    })
                    .collect())
            }
            ObjectKind::Type => {
                let rows = self
                    .rows(
                        "SELECT t.typname, CASE t.typtype WHEN 'e' THEN 'enum' WHEN 'd' THEN 'domain'
                                 WHEN 'r' THEN 'range' WHEN 'm' THEN 'multirange' ELSE 'composite' END
                         FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
                         LEFT JOIN pg_class c ON c.oid = t.typrelid
                         WHERE n.nspname = $1 AND t.typtype IN ('c', 'e', 'd', 'r', 'm')
                           AND (t.typrelid = 0 OR c.relkind = 'c')
                         ORDER BY t.typname",
                        &[&schema],
                    )
                    .await?;
                Ok(rows
                    .iter()
                    .map(|r| {
                        DbObject::new(schema, r.get::<_, String>(0), kind)
                            .detail(r.get::<_, String>(1))
                    })
                    .collect())
            }
            ObjectKind::Trigger => {
                let rows = self
                    .rows(
                        "SELECT t.tgname, c.relname FROM pg_trigger t
                         JOIN pg_class c ON c.oid = t.tgrelid
                         JOIN pg_namespace n ON n.oid = c.relnamespace
                         WHERE n.nspname = $1 AND NOT t.tgisinternal ORDER BY t.tgname",
                        &[&schema],
                    )
                    .await?;
                Ok(rows
                    .iter()
                    .map(|r| {
                        DbObject::new(schema, r.get::<_, String>(0), kind)
                            .parent(r.get::<_, String>(1))
                    })
                    .collect())
            }
            _ => Ok(Vec::new()),
        }
    }

    async fn columns(&mut self, schema: &str, table: &str) -> Result<Vec<ColumnInfo>> {
        let rows = self
            .rows(
                "SELECT a.attname, format_type(a.atttypid, a.atttypmod), NOT a.attnotnull,
                        pg_get_expr(d.adbin, d.adrelid),
                        EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = c.oid
                                AND i.indisprimary AND a.attnum = ANY(i.indkey)),
                        a.attidentity <> ''
                 FROM pg_attribute a
                 JOIN pg_class c ON c.oid = a.attrelid
                 JOIN pg_namespace n ON n.oid = c.relnamespace
                 LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
                 WHERE n.nspname = $1 AND c.relname = $2 AND a.attnum > 0 AND NOT a.attisdropped
                 ORDER BY a.attnum",
                &[&schema, &table],
            )
            .await?;
        Ok(rows
            .iter()
            .map(|r| {
                let default: Option<String> = r.get(3);
                ColumnInfo {
                    name: r.get(0),
                    data_type: r.get(1),
                    nullable: r.get(2),
                    // Colonne d'identité, ou serial (valeur par défaut tirée d'une séquence).
                    auto_increment: r.get::<_, bool>(5)
                        || super::sequence_default(default.as_deref()),
                    default,
                    primary_key: r.get(4),
                }
            })
            .collect())
    }

    async fn schema_columns(&mut self, schema: &str) -> Result<Vec<TableColumnInfo>> {
        let rows = self
            .rows(
                "SELECT c.relname, a.attname, format_type(a.atttypid, a.atttypmod), NOT a.attnotnull,
                        pg_get_expr(d.adbin, d.adrelid),
                        EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = c.oid
                                AND i.indisprimary AND a.attnum = ANY(i.indkey)),
                        a.attidentity <> ''
                 FROM pg_attribute a
                 JOIN pg_class c ON c.oid = a.attrelid
                 JOIN pg_namespace n ON n.oid = c.relnamespace
                 LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
                 WHERE n.nspname = $1 AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
                   AND a.attnum > 0 AND NOT a.attisdropped
                 ORDER BY c.relname, a.attnum",
                &[&schema],
            )
            .await?;
        Ok(super::group_table_columns(rows.iter().map(|r| {
            (r.get(0), {
                let default: Option<String> = r.get(4);
                ColumnInfo {
                    name: r.get(1),
                    data_type: r.get(2),
                    nullable: r.get(3),
                    auto_increment: r.get::<_, bool>(6)
                        || super::sequence_default(default.as_deref()),
                    default,
                    primary_key: r.get(5),
                }
            })
        })))
    }

    async fn table_objects(
        &mut self,
        schema: &str,
        table: &str,
        kind: ObjectKind,
    ) -> Result<Vec<DbObject>> {
        const RELATION: &str = "(SELECT c.oid FROM pg_class c JOIN pg_namespace n
            ON n.oid = c.relnamespace WHERE n.nspname = $1 AND c.relname = $2)";
        match kind {
            ObjectKind::Index => {
                let sql = format!(
                    "SELECT i.relname, ix.indisprimary, ix.indisunique,
                            array_to_string(array(SELECT pg_get_indexdef(ix.indexrelid, k + 1, true)
                              FROM generate_subscripts(ix.indkey, 1) k ORDER BY k), ', ')
                     FROM pg_index ix JOIN pg_class i ON i.oid = ix.indexrelid
                     WHERE ix.indrelid = {RELATION} ORDER BY ix.indisprimary DESC, i.relname"
                );
                let rows = self.rows(&sql, &[&schema, &table]).await?;
                Ok(rows
                    .iter()
                    .map(|r| {
                        let (primary, unique): (bool, bool) = (r.get(1), r.get(2));
                        let cols: String = r.get(3);
                        let kind = if primary {
                            ObjectKind::PrimaryKey
                        } else {
                            ObjectKind::Index
                        };
                        let detail = if unique && !primary {
                            format!("UNIQUE ({cols})")
                        } else {
                            format!("({cols})")
                        };
                        DbObject::new(schema, r.get::<_, String>(0), kind)
                            .parent(table)
                            .detail(detail)
                    })
                    .collect())
            }
            ObjectKind::ForeignKey | ObjectKind::Constraint => {
                let types: Vec<String> = if kind == ObjectKind::ForeignKey {
                    vec!["f".into()]
                } else {
                    vec!["c".into(), "u".into(), "x".into()]
                };
                let sql = format!(
                    "SELECT conname, pg_get_constraintdef(oid, true) FROM pg_constraint
                     WHERE conrelid = {RELATION} AND contype::text = ANY($3) ORDER BY conname"
                );
                let rows = self.rows(&sql, &[&schema, &table, &types]).await?;
                Ok(rows
                    .iter()
                    .map(|r| {
                        DbObject::new(schema, r.get::<_, String>(0), kind)
                            .parent(table)
                            .detail(r.get::<_, String>(1))
                    })
                    .collect())
            }
            ObjectKind::Trigger => {
                let sql = format!(
                    "SELECT tgname FROM pg_trigger WHERE tgrelid = {RELATION}
                     AND NOT tgisinternal ORDER BY tgname"
                );
                let rows = self.rows(&sql, &[&schema, &table]).await?;
                Ok(rows
                    .iter()
                    .map(|r| DbObject::new(schema, r.get::<_, String>(0), kind).parent(table))
                    .collect())
            }
            _ => Ok(Vec::new()),
        }
    }

    async fn completion(&mut self, schema: &str) -> Result<Vec<TableColumns>> {
        let rows = self
            .rows(
                "SELECT c.relname, c.relkind::text, a.attname FROM pg_class c
                 JOIN pg_namespace n ON n.oid = c.relnamespace
                 JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
                 WHERE n.nspname = $1 AND c.relkind IN ('r', 'p', 'f', 'v', 'm')
                 ORDER BY c.relname, a.attnum",
                &[&schema],
            )
            .await?;
        Ok(super::group_columns(rows.iter().map(|r| {
            let relkind: String = r.get(1);
            let kind = match relkind.as_str() {
                "v" => ObjectKind::View,
                "m" => ObjectKind::MaterializedView,
                _ => ObjectKind::Table,
            };
            (r.get(0), kind, r.get(2))
        })))
    }

    async fn table_design(&mut self, schema: &str, table: &str) -> Result<TableDesign> {
        const RELATION: &str = "(SELECT c.oid FROM pg_class c JOIN pg_namespace n
            ON n.oid = c.relnamespace WHERE n.nspname = $1 AND c.relname = $2)";
        let sql = format!(
            "SELECT i.relname::text, pg_get_indexdef(ix.indexrelid, k + 1, true)
                      || CASE WHEN ix.indoption[k] & 1 = 1 THEN ' DESC' ELSE '' END,
                    ix.indisunique,
                    EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conindid = ix.indexrelid
                            AND c.conrelid = ix.indrelid AND c.contype IN ('u', 'x'))
             FROM pg_index ix JOIN pg_class i ON i.oid = ix.indexrelid,
                  generate_series(0, ix.indnkeyatts - 1) k
             WHERE ix.indrelid = {RELATION} AND NOT ix.indisprimary
             ORDER BY i.relname, k"
        );
        let rows = self.rows(&sql, &[&schema, &table]).await?;
        let indexes = super::group_indexes(rows.iter().map(|r| {
            let (unique, constraint): (bool, bool) = (r.get(2), r.get(3));
            (r.get(0), r.get(1), unique, constraint)
        }));
        let sql = format!(
            "SELECT c.conname::text, a.attname::text, rn.nspname::text, r.relname::text,
                    ra.attname::text, c.confdeltype::text, c.confupdtype::text
             FROM pg_constraint c
             CROSS JOIN LATERAL unnest(c.conkey, c.confkey) WITH ORDINALITY k(col, ref, i)
             JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.col
             JOIN pg_class r ON r.oid = c.confrelid
             JOIN pg_namespace rn ON rn.oid = r.relnamespace
             JOIN pg_attribute ra ON ra.attrelid = c.confrelid AND ra.attnum = k.ref
             WHERE c.conrelid = {RELATION} AND c.contype = 'f'
             ORDER BY c.conname, k.i"
        );
        let rows = self.rows(&sql, &[&schema, &table]).await?;
        let foreign_keys = super::group_foreign_keys(
            rows.iter()
                .map(|r| std::array::from_fn(|i| r.get::<_, String>(i))),
        );
        let sql = format!(
            "SELECT conname::text, pg_get_constraintdef(oid, true) FROM pg_constraint
             WHERE conrelid = {RELATION} AND contype = 'c' ORDER BY conname"
        );
        let rows = self.rows(&sql, &[&schema, &table]).await?;
        let checks = rows
            .iter()
            .map(|r| {
                // « CHECK (prix > 0) NOT VALID » → « prix > 0 ».
                let definition: String = r.get(1);
                let expression = definition
                    .trim()
                    .trim_end_matches("NOT VALID")
                    .trim()
                    .strip_prefix("CHECK")
                    .unwrap_or(&definition)
                    .trim()
                    .to_string();
                CheckInfo {
                    name: r.get(0),
                    expression,
                }
            })
            .collect();
        Ok(TableDesign {
            indexes,
            foreign_keys,
            checks,
        })
    }

    async fn relations(&mut self, schema: &str) -> Result<Vec<Relation>> {
        let rows = self
            .rows(
                "SELECT c.conname::text, tn.nspname::text, t.relname::text,
                   array(SELECT a.attname::text FROM unnest(c.conkey) WITH ORDINALITY k(n, i)
                         JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.n
                         ORDER BY k.i),
                   rn.nspname::text, r.relname::text,
                   array(SELECT a.attname::text FROM unnest(c.confkey) WITH ORDINALITY k(n, i)
                         JOIN pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = k.n
                         ORDER BY k.i)
                 FROM pg_constraint c
                 JOIN pg_class t ON t.oid = c.conrelid
                 JOIN pg_namespace tn ON tn.oid = t.relnamespace
                 JOIN pg_class r ON r.oid = c.confrelid
                 JOIN pg_namespace rn ON rn.oid = r.relnamespace
                 WHERE c.contype = 'f' AND tn.nspname = $1
                 ORDER BY t.relname, c.conname",
                &[&schema],
            )
            .await?;
        Ok(rows
            .iter()
            .map(|r| Relation {
                name: r.get(0),
                schema: r.get(1),
                table: r.get(2),
                columns: r.get(3),
                ref_schema: r.get(4),
                ref_table: r.get(5),
                ref_columns: r.get(6),
            })
            .collect())
    }

    async fn routine_columns(&mut self, object: &DbObject) -> Result<Vec<ColumnInfo>> {
        // RETURNS TABLE (…) ou OUT d'une fonction ensembliste ; RETURNS SETOF table : les
        // colonnes de la table. Surcharges : celle affichée dans l'arborescence.
        let rows = self
            .rows(
                "SELECT '(' || pg_get_function_identity_arguments(p.oid) || ')',
                   coalesce(p.proargnames, '{}')::text[],
                   coalesce(p.proargmodes::text[], '{}'),
                   array(SELECT format_type(t.typ, NULL)
                         FROM unnest(coalesce(p.proallargtypes, p.proargtypes::oid[]))
                              WITH ORDINALITY AS t(typ, i) ORDER BY t.i),
                   p.proretset,
                   array(SELECT a.attname::text FROM pg_attribute a
                         WHERE a.attrelid = t.typrelid AND a.attnum > 0 AND NOT a.attisdropped
                         ORDER BY a.attnum),
                   array(SELECT format_type(a.atttypid, a.atttypmod) FROM pg_attribute a
                         WHERE a.attrelid = t.typrelid AND a.attnum > 0 AND NOT a.attisdropped
                         ORDER BY a.attnum)
                 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                 JOIN pg_type t ON t.oid = p.prorettype
                 WHERE n.nspname = $1 AND p.proname = $2 ORDER BY p.oid",
                &[&object.schema, &object.name],
            )
            .await?;
        let Some(row) = rows
            .iter()
            .find(|r| object.detail.as_deref() == Some(r.get::<_, String>(0).as_str()))
            .or(rows.first())
        else {
            return Ok(Vec::new());
        };
        let (names, modes, types): (Vec<String>, Vec<String>, Vec<String>) =
            (row.get(1), row.get(2), row.get(3));
        let set: bool = row.get(4);
        let column = |name: &str, data_type: &str| ColumnInfo {
            name: name.to_string(),
            data_type: data_type.to_string(),
            nullable: true,
            ..Default::default()
        };
        let table: Vec<ColumnInfo> = modes
            .iter()
            .enumerate()
            .filter(|(_, m)| m.as_str() == "t" || (set && m.as_str() == "o"))
            .map(|(i, _)| {
                column(
                    names.get(i).map(String::as_str).unwrap_or_default(),
                    types.get(i).map(String::as_str).unwrap_or_default(),
                )
            })
            .collect();
        if !table.is_empty() || !set {
            return Ok(table);
        }
        let (attributes, attribute_types): (Vec<String>, Vec<String>) = (row.get(5), row.get(6));
        Ok(attributes
            .iter()
            .zip(&attribute_types)
            .map(|(n, t)| column(n, t))
            .collect())
    }

    async fn parameters(&mut self, object: &DbObject) -> Result<Vec<RoutineParameter>> {
        let rows = self
            .rows(
                "SELECT '(' || pg_get_function_identity_arguments(p.oid) || ')',
                   coalesce(p.proargnames, '{}')::text[],
                   coalesce(p.proargmodes::text[], '{}'),
                   array(SELECT format_type(t.typ, NULL)
                         FROM unnest(coalesce(p.proallargtypes, p.proargtypes::oid[]))
                              WITH ORDINALITY AS t(typ, i) ORDER BY t.i),
                   CASE WHEN p.prokind = 'p' THEN '' ELSE format_type(p.prorettype, NULL) END,
                   p.proretset
                 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                 WHERE n.nspname = $1 AND p.proname = $2 ORDER BY p.oid",
                &[&object.schema, &object.name],
            )
            .await?;
        // Fonction surchargée : celle dont la signature est affichée dans l'arborescence.
        let row = rows
            .iter()
            .find(|r| object.detail.as_deref() == Some(r.get::<_, String>(0).as_str()))
            .or(rows.first())
            .ok_or_else(|| err!(ObjectNotFound).subject(&object.name))?;
        let names: Vec<String> = row.get(1);
        let modes: Vec<String> = row.get(2);
        let types: Vec<String> = row.get(3);
        let returns: String = row.get(4);
        let set: bool = row.get(5);
        let mut parameters: Vec<RoutineParameter> = types
            .into_iter()
            .enumerate()
            .map(|(i, data_type)| RoutineParameter {
                name: names.get(i).cloned().unwrap_or_default(),
                data_type,
                mode: match modes.get(i).map(String::as_str) {
                    Some("o") | Some("t") => ParameterMode::Out,
                    Some("b") => ParameterMode::InOut,
                    _ => ParameterMode::In,
                },
            })
            .collect();
        let has_out = parameters.iter().any(|p| p.mode != ParameterMode::In);
        if !returns.is_empty() && returns != "void" && !has_out {
            parameters.push(RoutineParameter {
                name: String::new(),
                data_type: if set {
                    format!("SETOF {returns}")
                } else {
                    returns
                },
                mode: ParameterMode::Return,
            });
        }
        Ok(parameters)
    }

    async fn source(&mut self, object: &DbObject) -> Result<String> {
        let (schema, name) = (object.schema.as_str(), object.name.as_str());
        let one = |rows: Vec<tokio_postgres::Row>| {
            rows.first()
                .and_then(|r| r.get::<_, Option<String>>(0))
                .ok_or_else(|| err!(ObjectNotFound).subject(name))
        };
        match object.kind {
            ObjectKind::View | ObjectKind::MaterializedView => {
                let create = if object.kind == ObjectKind::View {
                    "CREATE OR REPLACE VIEW"
                } else {
                    "CREATE MATERIALIZED VIEW"
                };
                let rows = self
                    .rows(
                        "SELECT format('%s %I.%I AS%s', $3::text, n.nspname, c.relname,
                                E'\\n' || pg_get_viewdef(c.oid, true))
                         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                         WHERE n.nspname = $1 AND c.relname = $2",
                        &[&schema, &name, &create],
                    )
                    .await?;
                one(rows)
            }
            ObjectKind::Function | ObjectKind::Procedure => {
                let args = object
                    .detail
                    .as_deref()
                    .unwrap_or("()")
                    .trim_start_matches('(')
                    .trim_end_matches(')')
                    .to_string();
                let rows = self
                    .rows(
                        "SELECT pg_get_functiondef(p.oid) FROM pg_proc p
                         JOIN pg_namespace n ON n.oid = p.pronamespace
                         WHERE n.nspname = $1 AND p.proname = $2
                           AND pg_get_function_identity_arguments(p.oid) = $3",
                        &[&schema, &name, &args],
                    )
                    .await?;
                one(rows).map(|s| format!("{}\n", s.trim_end()))
            }
            ObjectKind::Trigger => {
                let rows = self
                    .rows(
                        "SELECT pg_get_triggerdef(t.oid, true) || ';' FROM pg_trigger t
                         JOIN pg_class c ON c.oid = t.tgrelid
                         JOIN pg_namespace n ON n.oid = c.relnamespace
                         WHERE n.nspname = $1 AND t.tgname = $2",
                        &[&schema, &name],
                    )
                    .await?;
                one(rows)
            }
            ObjectKind::Index | ObjectKind::PrimaryKey => {
                let rows = self
                    .rows(
                        "SELECT pg_get_indexdef(c.oid) || ';' FROM pg_class c
                         JOIN pg_namespace n ON n.oid = c.relnamespace
                         WHERE n.nspname = $1 AND c.relname = $2",
                        &[&schema, &name],
                    )
                    .await?;
                one(rows)
            }
            ObjectKind::Table => {
                let columns = self.columns(schema, name).await?;
                if columns.is_empty() {
                    return Err(err!(ObjectNotFound).subject(name));
                }
                Ok(super::table_ddl(&format!("{schema}.{name}"), &columns))
            }
            _ => Err(err!(Unsupported).subject(name)),
        }
    }

    async fn set_auto_commit(&mut self, on: bool) -> Result<()> {
        self.manual = !on;
        Ok(())
    }

    async fn in_transaction(&mut self) -> Result<bool> {
        Ok(self.open)
    }

    async fn commit(&mut self) -> Result<()> {
        self.end_transaction("COMMIT").await
    }

    async fn rollback(&mut self) -> Result<()> {
        self.end_transaction("ROLLBACK").await
    }

    fn canceller(&self) -> Option<Arc<dyn Canceller>> {
        Some(Arc::new(PostgresCanceller {
            token: self.client.cancel_token(),
            tls: self.tls.clone(),
        }))
    }
}

struct PostgresCanceller {
    token: CancelToken,
    tls: MakeRustlsConnect,
}

#[async_trait]
impl Canceller for PostgresCanceller {
    async fn cancel(&self) -> Result<()> {
        self.token
            .cancel_query(self.tls.clone())
            .await
            .map_err(|e| err!(Unreachable).detail(e))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn numeric_bytes(ndigits: i16, weight: i16, sign: u16, scale: u16, digits: &[i16]) -> Vec<u8> {
        let mut raw = Vec::new();
        raw.extend(ndigits.to_be_bytes());
        raw.extend(weight.to_be_bytes());
        raw.extend(sign.to_be_bytes());
        raw.extend(scale.to_be_bytes());
        for d in digits {
            raw.extend(d.to_be_bytes());
        }
        raw
    }

    #[test]
    fn numerics() {
        // 12345.678 : groupes 1 | 2345 | 6780, poids 1, échelle 3.
        assert_eq!(
            numeric(&numeric_bytes(3, 1, 0, 3, &[1, 2345, 6780])).unwrap(),
            "12345.678"
        );
        // -0.0042 : groupe 42 au poids -1 (0,0042), échelle 4.
        assert_eq!(
            numeric(&numeric_bytes(1, -1, 0x4000, 4, &[42])).unwrap(),
            "-0.0042"
        );
        // 10000 : un groupe au poids 1, zéros finaux absents.
        assert_eq!(numeric(&numeric_bytes(1, 1, 0, 0, &[1])).unwrap(), "10000");
        assert_eq!(numeric(&numeric_bytes(0, 0, 0, 2, &[])).unwrap(), "0.00");
        assert_eq!(
            numeric(&numeric_bytes(0, 0, 0xC000, 0, &[])).unwrap(),
            "NaN"
        );
    }

    #[test]
    fn dates_and_times() {
        assert_eq!(date(0), "2000-01-01");
        assert_eq!(date(-1), "1999-12-31");
        assert_eq!(timestamp(1_500_000).unwrap(), "2000-01-01 00:00:01.5");
        assert_eq!(time(3_600_000_000 + 123).unwrap(), "01:00:00.000123");
        assert_eq!(interval(90_000_000, 3, 14), "1 year 2 mons 3 days 00:01:30");
        assert_eq!(interval(0, 0, 0), "00:00:00");
        assert_eq!(utc_offset(-5 * 3600 - 1800), "-05:30");
    }

    #[test]
    fn arrays_and_misc() {
        // int4[] {1,NULL,3}
        let mut raw = Vec::new();
        raw.extend(1i32.to_be_bytes()); // dimensions
        raw.extend(1i32.to_be_bytes()); // contient des NULL
        raw.extend(23u32.to_be_bytes()); // int4
        raw.extend(3i32.to_be_bytes()); // longueur
        raw.extend(1i32.to_be_bytes()); // borne inférieure
        for v in [Some(1i32), None, Some(3)] {
            match v {
                Some(v) => {
                    raw.extend(4i32.to_be_bytes());
                    raw.extend(v.to_be_bytes());
                }
                None => raw.extend((-1i32).to_be_bytes()),
            }
        }
        assert_eq!(array(&Type::INT4, &raw).unwrap(), "{1,NULL,3}");
        assert_eq!(
            decode(&Type::INET, &[2, 24, 1, 4, 192, 168, 1, 0]),
            Value::Text("192.168.1.0/24".into())
        );
        assert_eq!(
            decode(&Type::MONEY, &(-1234i64).to_be_bytes()),
            Value::Text("-12.34".into())
        );
        assert_eq!(
            decode(&Type::JSONB, b"\x01{\"a\":1}"),
            Value::Text("{\"a\":1}".into())
        );
        assert_eq!(kind_of(&Type::NUMERIC), ValueKind::Number);
    }
}
