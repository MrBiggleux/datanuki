//! PostgreSQL (tokio-postgres, Rust pur). Les valeurs arrivent au format binaire du
//! protocole et sont décodées ici pour tous les types courants (décimaux exacts, dates,
//! intervalles, UUID, JSON, tableaux…) ; un type inconnu est affiché en texte s'il est
//! lisible, sinon en hexadécimal. Les messages NOTICE (RAISE NOTICE) sont recueillis.

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use chrono::{Duration, NaiveDate, NaiveDateTime, NaiveTime};
use futures_util::{pin_mut, StreamExt, TryStreamExt};
use tokio::sync::mpsc::{Sender, UnboundedSender};
use tokio_postgres::types::{FromSql, Kind, ToSql, Type};
use tokio_postgres::{AsyncMessage, CancelToken, Client, Config, SimpleQueryMessage};
use tokio_postgres_rustls::MakeRustlsConnect;

use super::tls;
use crate::driver::{
    called_names, missing, next_cursor, opens_transaction, pageable, transaction_keyword,
    Canceller, Driver, ScanItem, SCAN_BATCH,
};
use crate::notifications::{
    self, pg_identifier, ListenKind, ListenRequest, Notification, NotificationField, NotifyMessage,
};
use crate::plan::{self, Plan};
use crate::types::*;
use crate::{err, Error, ErrorCode, Result};

pub struct PostgresDriver {
    client: Client,
    tls: MakeRustlsConnect,
    notices: Arc<Mutex<Vec<String>>>,
    /// Écoute en cours (`listen`) : les notifications NOTIFY reçues partent ici.
    listener: Arc<Mutex<Option<UnboundedSender<Notification>>>>,
    /// Validation manuelle : une modification ouvre une transaction (`opens_transaction`).
    manual: bool,
    /// Transaction ouverte, suivie d'après les instructions exécutées (tokio-postgres ne
    /// donne pas l'état de la session).
    open: bool,
    /// Curseurs gardés ouverts pour la suite d'une lecture limitée.
    cursors: Vec<PgCursor>,
    progress: Arc<Progress>,
}

/// Instruction de la feuille en cours, vue par son annulation. PostgreSQL ignore une demande reçue
/// entre deux échanges (préparation, plan, curseur, lecture) : elle est retenue ici, relue avant
/// chaque étape, et renvoyée tant que l'instruction n'est pas finie.
#[derive(Default)]
struct Progress {
    /// Numéro de l'instruction en cours ; 0 : aucune.
    current: AtomicU64,
    /// Dernière instruction annulée.
    cancelled: AtomicU64,
    count: AtomicU64,
}

/// Instruction en cours jusqu'à la fin de sa portée.
struct Running(Arc<Progress>, u64);

impl Running {
    fn start(progress: &Arc<Progress>) -> Self {
        let number = progress.count.fetch_add(1, Ordering::SeqCst) + 1;
        progress.current.store(number, Ordering::SeqCst);
        Self(progress.clone(), number)
    }

    /// Avant une étape : erreur si l'instruction a été annulée.
    fn check(&self) -> Result<()> {
        if self.0.cancelled.load(Ordering::SeqCst) == self.1 {
            return Err(err!(Cancelled));
        }
        Ok(())
    }
}

impl Drop for Running {
    fn drop(&mut self) {
        self.0.current.store(0, Ordering::SeqCst);
    }
}

/// Curseur SQL (`DECLARE`, puis `FETCH`), plutôt qu'un portail du protocole : tokio-postgres
/// lierait un portail à une transaction qui emprunte la connexion.
struct PgCursor {
    id: CursorId,
    types: Vec<Type>,
    /// Ligne lue en trop pour savoir s'il en restait.
    pending: Option<Row>,
    /// Transaction en lecture seule ouverte pour ce curseur, à fermer avant toute autre
    /// instruction ; sinon il vit dans celle de l'utilisateur, à côté des instructions suivantes.
    own: bool,
}

impl PgCursor {
    fn name(&self) -> String {
        format!("datanuki_{}", self.id)
    }
}

/// La base refuse une modification : transaction du curseur en lecture seule.
fn writes(e: &tokio_postgres::Error) -> bool {
    e.code() == Some(&tokio_postgres::error::SqlState::READ_ONLY_SQL_TRANSACTION)
}

/// Le plan (`EXPLAIN (FORMAT JSON)`) vaut-il un curseur ? Assez de lignes pour dépasser la limite,
/// et pas un long travail parallèle avant la première (tri, agrégat) : un curseur ne lit jamais
/// en parallèle, il la ferait attendre plus longtemps.
fn worth_cursor(raw: &str, max_rows: usize) -> bool {
    let Ok(json) = serde_json::from_str::<serde_json::Value>(raw) else {
        return false;
    };
    let plan = &json[0]["Plan"];
    let number = |key: &str| plan[key].as_f64().unwrap_or(0.0);
    let parallel = raw.contains("\"Gather");
    number("Plan Rows") > max_rows as f64
        && !(parallel && number("Startup Cost") > number("Total Cost") / 10.0)
}

/// Configuration d'après les champs de la connexion.
fn config_from_fields(config: &ConnectionConfig) -> Result<Config> {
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
        .connect_timeout(std::time::Duration::from_secs(15))
        .ssl_mode(match config.ssl {
            SslMode::Disable => tokio_postgres::config::SslMode::Disable,
            SslMode::Prefer => tokio_postgres::config::SslMode::Prefer,
            SslMode::Require | SslMode::VerifyFull => tokio_postgres::config::SslMode::Require,
        });
    Ok(pg)
}

/// Configuration d'après une chaîne gardée telle quelle : URL `postgresql://` ou
/// clé=valeur de libpq. `sslmode=verify-ca` / `verify-full`, que tokio-postgres ne connaît
/// pas, deviennent `require` avec vérification du certificat (second élément).
pub(crate) fn config_from_string(text: &str) -> Result<(Config, bool)> {
    let lower = text.to_ascii_lowercase();
    let mut text = text.to_string();
    let mut verify = false;
    for mode in ["verify-full", "verify-ca"] {
        let key = format!("sslmode={mode}");
        if let Some(at) = lower.find(&key) {
            text.replace_range(at + 8..at + key.len(), "require");
            verify = true;
            break;
        }
    }
    let mut pg: Config = text
        .parse()
        .map_err(|e: tokio_postgres::Error| err!(InvalidConnectionString).detail(e))?;
    if pg.get_hosts().is_empty() {
        return Err(missing("host"));
    }
    if pg.get_application_name().is_none() {
        pg.application_name("Datanuki");
    }
    if pg.get_connect_timeout().is_none() {
        pg.connect_timeout(std::time::Duration::from_secs(15));
    }
    Ok((pg, verify))
}

impl PostgresDriver {
    /// Index, clés étrangères et contraintes CHECK d'une table, seulement les parties
    /// demandées (le concepteur les lit en parallèle, chacune sur sa connexion).
    async fn design(
        &mut self,
        schema: &str,
        table: &str,
        parts: &[DesignPart],
    ) -> Result<TableDesign> {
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
        let indexes = if parts.contains(&DesignPart::Indexes) {
            let rows = self.rows(&sql, &[&schema, &table]).await?;
            super::group_indexes(rows.iter().map(|r| {
                let (unique, constraint): (bool, bool) = (r.get(2), r.get(3));
                (r.get(0), r.get(1), unique, constraint)
            }))
        } else {
            Vec::new()
        };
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
        let foreign_keys = if parts.contains(&DesignPart::ForeignKeys) {
            let rows = self.rows(&sql, &[&schema, &table]).await?;
            super::group_foreign_keys(
                rows.iter()
                    .map(|r| std::array::from_fn(|i| r.get::<_, String>(i))),
            )
        } else {
            Vec::new()
        };
        let sql = format!(
            "SELECT conname::text, pg_get_constraintdef(oid, true) FROM pg_constraint
             WHERE conrelid = {RELATION} AND contype = 'c' ORDER BY conname"
        );
        let checks = if parts.contains(&DesignPart::Checks) {
            let rows = self.rows(&sql, &[&schema, &table]).await?;
            rows.iter()
                .map(|r| CheckInfo {
                    name: r.get(0),
                    expression: check_expression(&r.get::<_, String>(1)),
                })
                .collect()
        } else {
            Vec::new()
        };
        Ok(TableDesign {
            indexes,
            foreign_keys,
            checks,
            triggers: Vec::new(),
        })
    }

    pub async fn connect(config: &ConnectionConfig, password: &str) -> Result<Self> {
        let (mut pg, verify) = match config.raw_connection_string() {
            Some(text) => {
                let (mut pg, verify) = config_from_string(text)?;
                // Compte absent de la chaîne : celui des champs.
                if pg.get_user().is_none() && !config.username.trim().is_empty() {
                    pg.user(config.username.trim());
                }
                (pg, verify)
            }
            None => (
                config_from_fields(config)?,
                config.ssl == SslMode::VerifyFull,
            ),
        };
        if !password.is_empty() {
            pg.password(password);
        }
        let tls = MakeRustlsConnect::new(tls::client_config(verify));
        let (client, mut connection) = pg.connect(tls.clone()).await.map_err(connect_error)?;

        // La connexion tourne à part ; ses messages asynchrones (NOTICE) sont gardés pour
        // le résultat de l'instruction en cours.
        let notices = Arc::new(Mutex::new(Vec::new()));
        let sink = notices.clone();
        let listener: Arc<Mutex<Option<UnboundedSender<Notification>>>> = Arc::default();
        let notified = listener.clone();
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
                    // NOTIFY : vers l'écoute en cours, s'il y en a une.
                    Ok(AsyncMessage::Notification(n)) => {
                        if let Some(tx) = notified.lock().ok().and_then(|l| l.clone()) {
                            let payload = (!n.payload().is_empty()).then(|| n.payload().into());
                            let _ = tx.send(
                                Notification::new(ListenKind::PgNotify, n.channel(), payload)
                                    .with(NotificationField::Sender, n.process_id().to_string()),
                            );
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
            listener,
            manual: false,
            open: false,
            cursors: Vec::new(),
            progress: Arc::default(),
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
        self.forget_closed();
    }

    /// Les curseurs de la transaction de l'utilisateur disparaissent avec elle.
    fn forget_closed(&mut self) {
        if !self.open {
            self.cursors.retain(|c| c.own);
        }
    }

    /// Requête lue par un curseur, dans la transaction ouverte ou dans une transaction en lecture
    /// seule ouverte pour lui ; `None` : elle appelle une fonction qui modifie (ou qui le peut),
    /// à exécuter en entier comme sans curseur.
    async fn open_cursor(
        &mut self,
        sql: &str,
        statement: &tokio_postgres::Statement,
        max_rows: usize,
        running: &Running,
    ) -> Result<Option<StatementResult>> {
        let own = !self.open;
        if !own {
            // Dans la transaction de l'utilisateur, impossible d'interdire les modifications :
            // une fonction volatile suffit à renoncer.
            let volatile = self
                .rows(
                    "SELECT 1 FROM pg_catalog.pg_proc
                     WHERE provolatile = 'v' AND proname::text = ANY($1) LIMIT 1",
                    &[&called_names(sql)],
                )
                .await?;
            if !volatile.is_empty() {
                return Ok(None);
            }
        }
        let mut cursor = PgCursor {
            id: next_cursor(),
            types: statement
                .columns()
                .iter()
                .map(|c| c.type_().clone())
                .collect(),
            pending: None,
            own,
        };
        let name = cursor.name();
        // Plan de la requête entière (`cursor_tuple_fraction`), celui qu'elle a sans curseur ;
        // délais de transaction du serveur coupés : ils fermeraient la connexion de la feuille
        // (`cursor_idle` ferme le curseur bien avant).
        let declare = if own {
            format!(
                "BEGIN READ ONLY;
                 SELECT set_config(name, CASE name WHEN 'cursor_tuple_fraction' THEN '1' ELSE '0' END, true)
                 FROM pg_catalog.pg_settings WHERE name IN ('cursor_tuple_fraction',
                   'idle_in_transaction_session_timeout', 'transaction_timeout');
                 DECLARE {name} NO SCROLL CURSOR FOR {sql}\n;"
            )
        } else {
            format!(
                "SET LOCAL cursor_tuple_fraction = 1;
                 DECLARE {name} NO SCROLL CURSOR FOR {sql}\n;
                 SET LOCAL cursor_tuple_fraction TO DEFAULT;"
            )
        };
        let declared = self.client.batch_execute(&declare).await;
        let cancelled = running.check();
        if declared.is_ok() && cancelled.is_err() {
            self.settle(cursor, false).await;
            return Err(err!(Cancelled));
        }
        let read = match declared {
            Ok(()) => self.read_cursor(&mut cursor, max_rows).await,
            Err(e) => Err(e),
        };
        let page = match read {
            Ok(page) => page,
            Err(e) => {
                if own {
                    let _ = self.client.batch_execute("ROLLBACK").await;
                    if writes(&e) {
                        self.take_notices();
                        return Ok(None);
                    }
                }
                return Err(sql_error(e));
            }
        };
        let mut result = StatementResult {
            columns: statement
                .columns()
                .iter()
                .map(|c| ColumnMeta::new(c.name(), c.type_().name(), kind_of(c.type_())))
                .collect(),
            rows: page.rows,
            truncated: page.more,
            cursor: page.more.then_some(cursor.id),
            ..StatementResult::default()
        };
        self.settle(cursor, page.more).await;
        tokio::task::yield_now().await;
        result.messages = self.take_notices();
        Ok(Some(result))
    }

    /// Au plus `max_rows` lignes de plus, et une d'avance pour savoir s'il en reste.
    async fn read_cursor(
        &self,
        cursor: &mut PgCursor,
        max_rows: usize,
    ) -> std::result::Result<CursorRows, tokio_postgres::Error> {
        let mut rows: Vec<Row> = cursor.pending.take().into_iter().collect();
        let wanted = max_rows.saturating_add(1) - rows.len();
        let count = i32::try_from(wanted).map_or_else(|_| "ALL".to_string(), |n| n.to_string());
        let stream = self
            .client
            .query_raw(
                &format!("FETCH FORWARD {count} FROM {}", cursor.name()),
                std::iter::empty::<&(dyn ToSql + Sync)>(),
            )
            .await?;
        pin_mut!(stream);
        while let Some(row) = stream.try_next().await? {
            rows.push(decode_values(&row, &cursor.types)?);
        }
        let more = rows.len() > max_rows;
        if more {
            cursor.pending = rows.pop();
        }
        Ok(CursorRows { rows, more })
    }

    /// Après une lecture : curseur gardé s'il reste des lignes, fermé sinon.
    async fn settle(&mut self, cursor: PgCursor, more: bool) {
        if more {
            self.cursors.push(cursor);
        } else if cursor.own {
            let _ = self.client.batch_execute("COMMIT").await;
        } else {
            let _ = self
                .client
                .batch_execute(&format!("CLOSE {}", cursor.name()))
                .await;
        }
    }

    /// `execute`, avec un curseur gardé ouvert si `paged` et si la requête s'y prête.
    async fn execute_with(
        &mut self,
        sql: &str,
        max_rows: usize,
        paged: bool,
    ) -> Result<StatementResult> {
        let running = Running::start(&self.progress);
        self.make_way().await;
        self.take_notices();
        if self.manual && !self.open && opens_transaction(sql) {
            self.client
                .batch_execute("BEGIN")
                .await
                .map_err(sql_error)?;
            self.open = true;
        }
        let (prepared, plan) = if paged && pageable(sql) {
            // Plan demandé dans le même aller-retour que la préparation.
            let explain = format!("EXPLAIN (FORMAT JSON) {sql}");
            let (prepared, plan) = tokio::join!(self.client.prepare(sql), self.scalar(&explain));
            // Une erreur du plan est aussi celle de la préparation, rapportée plus bas.
            (prepared, plan.ok().flatten())
        } else {
            (self.client.prepare(sql).await, None)
        };
        running.check()?;
        let statement = match prepared {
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
        if plan.is_some_and(|plan| worth_cursor(&plan, max_rows)) {
            if let Some(result) = self
                .open_cursor(sql, &statement, max_rows, &running)
                .await?
            {
                return Ok(result);
            }
            running.check()?;
        }
        let result = self.run_prepared(&statement, max_rows).await;
        self.track_transaction(sql, false, result.is_ok());
        let mut result = result?;
        // Laisse le temps aux NOTICE émis juste avant la fin d'arriver.
        tokio::task::yield_now().await;
        result.messages = self.take_notices();
        Ok(result)
    }

    async fn end_transaction(&mut self, sql: &str) -> Result<()> {
        if self.open {
            let done = self.client.batch_execute(sql).await.map_err(sql_error);
            self.open = false;
            self.forget_closed();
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
                result.rows.push(decode_row(&row, &types)?);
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

    /// EXPLAIN (WAL) : PostgreSQL 13 et suivants.
    async fn has_wal_option(&self) -> bool {
        let version = self.scalar("SHOW server_version_num").await;
        matches!(version, Ok(Some(v)) if v.parse::<u32>().is_ok_and(|v| v >= 130_000))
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
        Type::BYTEA => Value::Bytes(raw.to_vec()),
        Type::DATE => Value::Text(date(i32_at(raw, 0)?)),
        Type::TIME => Value::Text(time(i64_at(raw, 0)?)?),
        Type::TIMETZ => {
            // Décalage en secondes à l'ouest de UTC.
            let offset = -i32_at(raw, 8)?;
            Value::Text(format!("{}{}", time(i64_at(raw, 0)?)?, utc_offset(offset)))
        }
        Type::TIMESTAMP => Value::Text(timestamp(i64_at(raw, 0)?)?),
        // Instant en UTC, décalage explicite : affiché dans le fuseau du poste par l'interface.
        Type::TIMESTAMPTZ => Value::Text(format!("{}+00:00", timestamp(i64_at(raw, 0)?)?)),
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
    SELECT c.relname, obj_description(c.oid, 'pg_class'),
      CASE WHEN c.relkind = 'm' AND NOT c.relispopulated THEN 'unusable' END
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = $1 AND c.relkind::text = ANY($2) ORDER BY c.relname";

/// État d'une contrainte `con` de `pg_constraint`. NOT ENFORCED : colonne de PostgreSQL 18
/// seulement, lue par JSON pour que la requête passe aussi sur les versions d'avant.
const CONSTRAINT_STATE: &str = "CASE WHEN con.convalidated THEN NULL
    WHEN to_jsonb(con)->>'conenforced' = 'false' THEN 'disabled' ELSE 'not-validated' END";

/// Dépendances d'un objet par `pg_depend` : la cible (`$3` : relation, routine, déclencheur
/// ou type ; `$4` table d'un déclencheur, `$5` signature d'une routine), les parties qui
/// portent ses dépendances (règle d'une vue, contraintes, valeurs par défaut), puis chaque
/// lien ramené à un objet visible (une règle à sa vue, une contrainte à sa table). Les objets
/// qui disparaissent avec la cible (index, séquence d'une colonne) ne comptent pas.
const PG_DEPENDENCIES: &str = "
WITH target AS (
  SELECT 'pg_class'::regclass::oid AS classid, c.oid AS objid
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE $3 = 'rel' AND n.nspname = $1 AND c.relname = $2
  UNION ALL
  SELECT 'pg_proc'::regclass::oid, p.oid
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE $3 = 'proc' AND n.nspname = $1 AND p.proname = $2
     AND ($5 = '' OR '(' || pg_get_function_identity_arguments(p.oid) || ')' = $5)
  UNION ALL
  SELECT 'pg_trigger'::regclass::oid, t.oid
    FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE $3 = 'trigger' AND n.nspname = $1 AND t.tgname = $2 AND ($4 = '' OR c.relname = $4)
  UNION ALL
  SELECT 'pg_type'::regclass::oid, t.oid
    FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
   WHERE $3 = 'type' AND n.nspname = $1 AND t.typname = $2
),
parts AS (
  SELECT classid, objid FROM target
  UNION ALL
  SELECT 'pg_rewrite'::regclass::oid, r.oid FROM pg_rewrite r
    JOIN target t ON t.classid = 'pg_class'::regclass::oid AND r.ev_class = t.objid
  UNION ALL
  SELECT 'pg_constraint'::regclass::oid, k.oid FROM pg_constraint k
    JOIN target t ON t.classid = 'pg_class'::regclass::oid AND k.conrelid = t.objid
  UNION ALL
  SELECT 'pg_attrdef'::regclass::oid, a.oid FROM pg_attrdef a
    JOIN target t ON t.classid = 'pg_class'::regclass::oid AND a.adrelid = t.objid
),
links AS (
  SELECT 'uses'::text AS direction, d.refclassid AS cls, d.refobjid AS obj,
         d.classid AS via, d.objid AS via_obj
    FROM pg_depend d JOIN parts p ON p.classid = d.classid AND p.objid = d.objid
   WHERE d.deptype IN ('n', 'a')
  UNION ALL
  SELECT 'used-by'::text,
         CASE WHEN d.classid IN ('pg_rewrite'::regclass::oid, 'pg_constraint'::regclass::oid,
                                 'pg_attrdef'::regclass::oid)
              THEN 'pg_class'::regclass::oid ELSE d.classid END,
         CASE d.classid
           WHEN 'pg_rewrite'::regclass::oid THEN (SELECT ev_class FROM pg_rewrite WHERE oid = d.objid)
           WHEN 'pg_constraint'::regclass::oid THEN (SELECT conrelid FROM pg_constraint WHERE oid = d.objid)
           WHEN 'pg_attrdef'::regclass::oid THEN (SELECT adrelid FROM pg_attrdef WHERE oid = d.objid)
           ELSE d.objid END,
         d.classid, d.objid
    FROM pg_depend d JOIN target t ON t.classid = d.refclassid AND t.objid = d.refobjid
   WHERE d.deptype = 'n' OR (d.deptype = 'a' AND d.classid <> 'pg_class'::regclass::oid)
)
SELECT DISTINCT l.direction,
  COALESCE(cn.nspname, pn.nspname, tn.nspname, yn.nspname)::text,
  COALESCE(c.relname, p.proname, tg.tgname, y.typname)::text,
  CASE WHEN c.oid IS NOT NULL THEN c.relkind::text
       WHEN p.oid IS NOT NULL THEN 'p' || p.prokind::text
       WHEN tg.oid IS NOT NULL THEN 'trigger'
       WHEN y.oid IS NOT NULL THEN 'type' END,
  CASE WHEN l.via = 'pg_constraint'::regclass::oid
         THEN CASE WHEN k.contype = 'f' THEN 'foreign-key' ELSE 'constraint' END
       WHEN l.via IN ('pg_rewrite'::regclass::oid, 'pg_proc'::regclass::oid) THEN 'code'
       WHEN l.via = 'pg_trigger'::regclass::oid THEN 'trigger'
       WHEN l.via = 'pg_attrdef'::regclass::oid THEN 'default'
       ELSE 'other' END,
  CASE WHEN k.contype = 'f' THEN k.conname::text
       WHEN p.oid IS NOT NULL THEN '(' || pg_get_function_identity_arguments(p.oid) || ')' END,
  tc.relname::text
FROM links l
LEFT JOIN pg_class c ON l.cls = 'pg_class'::regclass::oid AND c.oid = l.obj
  AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')
LEFT JOIN pg_namespace cn ON cn.oid = c.relnamespace
LEFT JOIN pg_proc p ON l.cls = 'pg_proc'::regclass::oid AND p.oid = l.obj
LEFT JOIN pg_namespace pn ON pn.oid = p.pronamespace
LEFT JOIN pg_trigger tg ON l.cls = 'pg_trigger'::regclass::oid AND tg.oid = l.obj
  AND NOT tg.tgisinternal
LEFT JOIN pg_class tc ON tc.oid = tg.tgrelid
LEFT JOIN pg_namespace tn ON tn.oid = tc.relnamespace
LEFT JOIN pg_type y ON l.cls = 'pg_type'::regclass::oid AND y.oid = l.obj
  AND (y.typtype IN ('d', 'e', 'r', 'm')
       OR (y.typtype = 'c' AND (SELECT relkind FROM pg_class WHERE oid = y.typrelid) = 'c'))
LEFT JOIN pg_namespace yn ON yn.oid = y.typnamespace
LEFT JOIN pg_constraint k ON l.via = 'pg_constraint'::regclass::oid AND k.oid = l.via_obj
WHERE NOT EXISTS (SELECT 1 FROM target t WHERE t.classid = l.cls AND t.objid = l.obj)
  AND COALESCE(cn.nspname, pn.nspname, tn.nspname, yn.nspname)
      NOT IN ('pg_catalog', 'information_schema')";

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
        self.execute_with(sql, max_rows, false).await
    }

    async fn execute_paged(&mut self, sql: &str, max_rows: usize) -> Result<StatementResult> {
        self.execute_with(sql, max_rows, true).await
    }

    fn has_cursor(&self, id: CursorId) -> bool {
        self.cursors.iter().any(|c| c.id == id)
    }

    async fn fetch_cursor(&mut self, id: CursorId, max_rows: usize) -> Result<Option<CursorRows>> {
        let Some(at) = self.cursors.iter().position(|c| c.id == id) else {
            return Ok(None);
        };
        let _running = Running::start(&self.progress);
        let mut cursor = self.cursors.remove(at);
        if !cursor.own {
            // Fermé entre-temps (ROLLBACK TO SAVEPOINT, CLOSE ALL) : le lire serait une erreur, qui
            // annulerait la transaction de l'utilisateur.
            let open = self
                .rows(
                    "SELECT 1 FROM pg_catalog.pg_cursors WHERE name = $1",
                    &[&cursor.name()],
                )
                .await?;
            if open.is_empty() {
                return Ok(None);
            }
        }
        match self.read_cursor(&mut cursor, max_rows).await {
            Ok(page) => {
                self.settle(cursor, page.more).await;
                Ok(Some(page))
            }
            Err(e) => {
                if cursor.own {
                    let _ = self.client.batch_execute("ROLLBACK").await;
                }
                if writes(&e) {
                    return Ok(None);
                }
                Err(sql_error(e))
            }
        }
    }

    async fn close_cursor(&mut self, id: CursorId) {
        if self.cursors.iter().any(|c| c.id == id && c.own) {
            self.make_way().await;
        }
        // Dans la transaction de l'utilisateur : fermé avec elle (CLOSE sur un curseur déjà fermé
        // l'annulerait).
        self.cursors.retain(|c| c.id != id);
    }

    async fn make_way(&mut self) {
        if self.cursors.iter().any(|c| c.own) {
            self.cursors.retain(|c| !c.own);
            let _ = self.client.batch_execute("COMMIT").await;
        }
    }

    async fn scan(&mut self, sql: &str, tx: Sender<ScanItem>) -> Result<()> {
        let statement = self.client.prepare(sql).await.map_err(sql_error)?;
        let columns = statement
            .columns()
            .iter()
            .map(|c| ColumnMeta::new(c.name(), c.type_().name(), kind_of(c.type_())))
            .collect();
        if tx.send(ScanItem::Columns(columns)).await.is_err() {
            return Ok(());
        }
        let types: Vec<Type> = statement
            .columns()
            .iter()
            .map(|c| c.type_().clone())
            .collect();
        let stream = self
            .client
            .query_raw(&statement, std::iter::empty::<&(dyn ToSql + Sync)>())
            .await
            .map_err(sql_error)?;
        pin_mut!(stream);
        let mut batch = Vec::with_capacity(SCAN_BATCH);
        while let Some(row) = stream.try_next().await.map_err(sql_error)? {
            batch.push(decode_row(&row, &types)?);
            if batch.len() == SCAN_BATCH
                && tx
                    .send(ScanItem::Rows(std::mem::take(&mut batch)))
                    .await
                    .is_err()
            {
                return Ok(());
            }
        }
        if !batch.is_empty() {
            let _ = tx.send(ScanItem::Rows(batch)).await;
        }
        Ok(())
    }

    async fn explain(&mut self, sql: &str, analyze: bool) -> Result<Plan> {
        let options = if !analyze {
            "FORMAT JSON"
        } else if self.has_wal_option().await {
            "ANALYZE, BUFFERS, WAL, FORMAT JSON"
        } else {
            "ANALYZE, BUFFERS, FORMAT JSON"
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
            // Schémas où le compte a l'usage (pas ceux qu'il ne peut pas lire).
            .rows(
                "SELECT nspname FROM pg_namespace
                 WHERE has_schema_privilege(oid, 'USAGE') ORDER BY nspname",
                &[],
            )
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

    async fn activity(&mut self) -> Result<Activity> {
        let messages = self
            .client
            .simple_query(
                "SELECT pid::text, NULL, usename, application_name, client_addr::text, datname,
                   state, query,
                   (EXTRACT(EPOCH FROM (now() - COALESCE(query_start, backend_start))) * 1000)::bigint::text,
                   NULLIF(concat_ws(':', wait_event_type, wait_event), ''),
                   array_to_string(pg_blocking_pids(pid), ','),
                   CASE WHEN pid = pg_backend_pid() THEN '1' ELSE '0' END
                 FROM pg_stat_activity WHERE backend_type = 'client backend'
                 ORDER BY state = 'active' DESC, query_start",
            )
            .await
            .map_err(sql_error)?;
        let rows = messages
            .into_iter()
            .filter_map(|m| match m {
                SimpleQueryMessage::Row(row) => Some(
                    (0..row.len())
                        .map(|i| row.get(i).map(str::to_string))
                        .collect(),
                ),
                _ => None,
            })
            .collect();
        Ok(Activity {
            sessions: super::activity_rows(rows, |state| state != "idle"),
            limited: false,
        })
    }

    async fn end_session(&mut self, kill_id: &str, query_only: bool) -> Result<()> {
        let pid: i32 = kill_id
            .parse()
            .map_err(|_| err!(Unsupported).subject(kill_id))?;
        let function = if query_only {
            "pg_cancel_backend"
        } else {
            "pg_terminate_backend"
        };
        self.client
            .query(&format!("SELECT {function}($1)"), &[&pid])
            .await
            .map_err(sql_error)?;
        Ok(())
    }

    async fn listen(
        &mut self,
        request: &ListenRequest,
        tx: UnboundedSender<Notification>,
        stop: Arc<AtomicBool>,
    ) -> Result<()> {
        if let Ok(mut listener) = self.listener.lock() {
            *listener = Some(tx);
        }
        let mut result = Ok(());
        for channel in request.sources() {
            let sql = format!("LISTEN {}", pg_identifier(&channel));
            result = self.client.batch_execute(&sql).await.map_err(sql_error);
            if result.is_err() {
                break;
            }
        }
        // Les notifications arrivent par la tâche de la connexion ; ici, l'attente de l'arrêt.
        while result.is_ok() && !notifications::stopped(&stop) {
            tokio::time::sleep(notifications::POLL).await;
            if self.client.is_closed() {
                result = Err(err!(ConnectionLost));
            }
        }
        if !self.client.is_closed() {
            let _ = self.client.batch_execute("UNLISTEN *").await;
        }
        if let Ok(mut listener) = self.listener.lock() {
            *listener = None;
        }
        result
    }

    async fn notify(&mut self, message: &NotifyMessage) -> Result<()> {
        self.client
            .execute(
                "SELECT pg_notify($1, $2)",
                &[&message.target.trim(), &message.payload],
            )
            .await
            .map_err(sql_error)?;
        Ok(())
    }

    async fn set_read_only(&mut self, on: bool) -> Result<()> {
        // Vaut pour les transactions suivantes, validation automatique comprise (DDL aussi).
        let value = if on { "on" } else { "off" };
        self.client
            .batch_execute(&format!("SET default_transaction_read_only = {value}"))
            .await
            .map_err(sql_error)
    }

    async fn use_schema(&mut self, schema: &str) -> Result<()> {
        // Le schéma choisi d'abord, `public` ensuite (extensions, fonctions communes).
        let quoted = format!("\"{}\"", schema.replace('"', "\"\""));
        let path = if schema == "public" {
            quoted
        } else {
            format!("{quoted}, public")
        };
        self.client
            .batch_execute(&format!("SET search_path TO {path}"))
            .await
            .map_err(sql_error)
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
                    DbObject::new(schema, r.get::<_, String>(0), kind)
                        .comment(r.get(1))
                        .state(r.get(2))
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
                        "SELECT t.tgname, c.relname,
                           CASE WHEN t.tgenabled = 'D' THEN 'disabled' END FROM pg_trigger t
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
                            .state(r.get(2))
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
                        a.attidentity <> '',
                        col_description(c.oid, a.attnum)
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
                    on_update: None,
                    name: r.get(0),
                    data_type: r.get(1),
                    nullable: r.get(2),
                    // Colonne d'identité, ou serial (valeur par défaut tirée d'une séquence).
                    auto_increment: r.get::<_, bool>(5)
                        || super::sequence_default(default.as_deref()),
                    default,
                    primary_key: r.get(4),
                    comment: super::comment(r.get(6)),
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
                        a.attidentity <> '',
                        col_description(c.oid, a.attnum),
                        obj_description(c.oid, 'pg_class')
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
            (r.get(0), super::comment(r.get(8)), {
                let default: Option<String> = r.get(4);
                ColumnInfo {
                    on_update: None,
                    name: r.get(1),
                    data_type: r.get(2),
                    nullable: r.get(3),
                    auto_increment: r.get::<_, bool>(6)
                        || super::sequence_default(default.as_deref()),
                    default,
                    primary_key: r.get(5),
                    comment: super::comment(r.get(7)),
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
                              FROM generate_subscripts(ix.indkey, 1) k ORDER BY k), ', '),
                            CASE WHEN NOT ix.indisvalid THEN 'invalid' END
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
                            .state(r.get(4))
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
                    "SELECT conname, pg_get_constraintdef(oid, true), {CONSTRAINT_STATE}
                     FROM pg_constraint con WHERE conrelid = {RELATION} AND contype::text = ANY($3) ORDER BY conname"
                );
                let rows = self.rows(&sql, &[&schema, &table, &types]).await?;
                Ok(rows
                    .iter()
                    .map(|r| {
                        DbObject::new(schema, r.get::<_, String>(0), kind)
                            .parent(table)
                            .detail(r.get::<_, String>(1))
                            .state(r.get(2))
                    })
                    .collect())
            }
            ObjectKind::Trigger => {
                let sql = format!(
                    "SELECT tgname, CASE WHEN tgenabled = 'D' THEN 'disabled' END
                     FROM pg_trigger WHERE tgrelid = {RELATION}
                     AND NOT tgisinternal ORDER BY tgname"
                );
                let rows = self.rows(&sql, &[&schema, &table]).await?;
                Ok(rows
                    .iter()
                    .map(|r| {
                        DbObject::new(schema, r.get::<_, String>(0), kind)
                            .parent(table)
                            .state(r.get(1))
                    })
                    .collect())
            }
            _ => Ok(Vec::new()),
        }
    }

    async fn table_states(&mut self, schema: &str) -> Result<Vec<DbObject>> {
        let sql = format!(
            "SELECT c.relname, con.conname, con.contype::text, pg_get_constraintdef(con.oid, true),
                    {CONSTRAINT_STATE}
             FROM pg_constraint con JOIN pg_class c ON c.oid = con.conrelid
             JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = $1 AND NOT con.convalidated AND con.contype IN ('f', 'c')
             UNION ALL
             SELECT c.relname, i.relname, 'index', NULL, 'invalid'
             FROM pg_index ix JOIN pg_class i ON i.oid = ix.indexrelid
             JOIN pg_class c ON c.oid = ix.indrelid JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = $1 AND NOT ix.indisvalid
             ORDER BY 1, 2"
        );
        let rows = self.rows(&sql, &[&schema]).await?;
        Ok(rows
            .iter()
            .map(|r| {
                let kind = match r.get::<_, &str>(2) {
                    "f" => ObjectKind::ForeignKey,
                    "index" => ObjectKind::Index,
                    _ => ObjectKind::Constraint,
                };
                DbObject::new(schema, r.get::<_, String>(1), kind)
                    .parent(r.get::<_, String>(0))
                    .detail(r.get::<_, Option<String>>(3).unwrap_or_default())
                    .state(r.get(4))
            })
            .collect())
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

    async fn comment(&mut self, object: &DbObject) -> Result<Option<String>> {
        if !matches!(
            object.kind,
            ObjectKind::Table | ObjectKind::View | ObjectKind::MaterializedView
        ) {
            return Ok(None);
        }
        let rows = self
            .rows(
                "SELECT obj_description(c.oid, 'pg_class') FROM pg_class c
                 JOIN pg_namespace n ON n.oid = c.relnamespace
                 WHERE n.nspname = $1 AND c.relname = $2",
                &[&object.schema, &object.name],
            )
            .await?;
        Ok(super::comment(rows.first().and_then(|r| r.get(0))))
    }

    async fn table_stats(&mut self, schema: &str, table: &str) -> Result<Option<TableStats>> {
        // reltuples vaut -1 pour une table jamais analysée (PostgreSQL 14 et plus).
        let rows = self
            .rows(
                "SELECT to_char(s.last_analyze, 'YYYY-MM-DD HH24:MI:SS'),
                        to_char(s.last_autoanalyze, 'YYYY-MM-DD HH24:MI:SS'),
                        c.reltuples::bigint::text, s.n_mod_since_analyze::text
                 FROM pg_class c
                 JOIN pg_namespace n ON n.oid = c.relnamespace
                 LEFT JOIN pg_stat_all_tables s ON s.relid = c.oid
                 WHERE n.nspname = $1 AND c.relname = $2",
                &[&schema, &table],
            )
            .await?;
        Ok(rows.first().map(|r| {
            let at = |i: usize| r.get::<_, Option<String>>(i);
            let analyzed = at(0);
            let auto_analyzed = at(1);
            let never = analyzed.is_none() && auto_analyzed.is_none();
            TableStats {
                analyzed,
                auto_analyzed,
                rows: at(2)
                    .and_then(|v| v.parse::<i64>().ok())
                    .filter(|&n| n >= 0 && !(never && n == 0)),
                modified: at(3).and_then(|v| v.parse().ok()),
                stale: None,
                locked: None,
            }
        }))
    }

    async fn dependencies(&mut self, object: &DbObject) -> Result<Dependencies> {
        let target = match object.kind {
            ObjectKind::Table
            | ObjectKind::View
            | ObjectKind::MaterializedView
            | ObjectKind::Sequence => "rel",
            ObjectKind::Function | ObjectKind::Procedure => "proc",
            ObjectKind::Trigger => "trigger",
            ObjectKind::Type => "type",
            _ => return Ok(Dependencies::default()),
        };
        let parent = object.parent.clone().unwrap_or_default();
        let detail = object.detail.clone().unwrap_or_default();
        let rows = self
            .rows(
                PG_DEPENDENCIES,
                &[&object.schema, &object.name, &target, &parent, &detail],
            )
            .await?;
        let rows = rows
            .iter()
            .map(|r| {
                (0..r.len())
                    .map(|i| r.get::<_, Option<String>>(i))
                    .collect()
            })
            .collect();
        Ok(crate::dependencies::dependency_rows(rows, |kind| {
            Some(match kind {
                "r" | "p" | "f" => ObjectKind::Table,
                "v" => ObjectKind::View,
                "m" => ObjectKind::MaterializedView,
                "S" => ObjectKind::Sequence,
                "pf" | "pa" | "pw" => ObjectKind::Function,
                "pp" => ObjectKind::Procedure,
                "trigger" => ObjectKind::Trigger,
                "type" => ObjectKind::Type,
                _ => return None,
            })
        }))
    }

    async fn table_design(&mut self, schema: &str, table: &str) -> Result<TableDesign> {
        self.design(schema, table, &DesignPart::ALL).await
    }

    async fn table_design_part(
        &mut self,
        schema: &str,
        table: &str,
        part: DesignPart,
    ) -> Result<TableDesign> {
        if part == DesignPart::Triggers {
            return Ok(TableDesign {
                triggers: self.table_triggers(schema, table).await?,
                ..TableDesign::default()
            });
        }
        self.design(schema, table, &[part]).await
    }

    async fn table_triggers(&mut self, schema: &str, table: &str) -> Result<Vec<TriggerInfo>> {
        // Script : la fonction appelée d'abord (elle doit exister), puis le CREATE TRIGGER.
        let rows = self
            .rows(
                "SELECT t.tgname::text, t.tgtype::int4, t.tgenabled::text,
                        COALESCE(pg_get_functiondef(t.tgfoid) || E';\n\n', '')
                          || pg_get_triggerdef(t.oid, true) || ';'
                 FROM pg_trigger t
                 JOIN pg_class c ON c.oid = t.tgrelid
                 JOIN pg_namespace n ON n.oid = c.relnamespace
                 WHERE n.nspname = $1 AND c.relname = $2 AND NOT t.tgisinternal
                 ORDER BY t.tgname",
                &[&schema, &table],
            )
            .await?;
        Ok(rows
            .iter()
            .map(|r| {
                let (timing, events, for_each_row) = trigger_type(r.get(1));
                TriggerInfo {
                    name: r.get(0),
                    timing: Some(timing),
                    events,
                    for_each_row,
                    enabled: r.get::<_, String>(2) != "D",
                    definition: r.get(3),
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
        const TABLES: &str = "JOIN pg_class t ON t.oid = {rel}
            JOIN pg_namespace n ON n.oid = t.relnamespace AND n.nspname = $1";
        let rows = self
            .rows(
                &format!(
                    "SELECT t.relname::text, i.relname::text,
                            pg_get_indexdef(ix.indexrelid, k + 1, true)
                              || CASE WHEN ix.indoption[k] & 1 = 1 THEN ' DESC' ELSE '' END,
                            ix.indisunique,
                            EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conindid = ix.indexrelid
                                    AND c.conrelid = ix.indrelid AND c.contype IN ('u', 'x'))
                     FROM pg_index ix JOIN pg_class i ON i.oid = ix.indexrelid
                     {},
                          generate_series(0, ix.indnkeyatts - 1) k
                     WHERE NOT ix.indisprimary
                     ORDER BY t.relname, i.relname, k",
                    TABLES.replace("{rel}", "ix.indrelid")
                ),
                &[&schema],
            )
            .await?;
        let indexes = super::by_table(rows.iter().map(|r| {
            let (unique, constraint): (bool, bool) = (r.get(3), r.get(4));
            (r.get(0), (r.get(1), r.get(2), unique, constraint))
        }));
        let rows = self
            .rows(
                &format!(
                    "SELECT t.relname::text, c.conname::text, a.attname::text, rn.nspname::text,
                            r.relname::text, ra.attname::text, c.confdeltype::text,
                            c.confupdtype::text
                     FROM pg_constraint c
                     {}
                     CROSS JOIN LATERAL unnest(c.conkey, c.confkey) WITH ORDINALITY k(col, ref, i)
                     JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.col
                     JOIN pg_class r ON r.oid = c.confrelid
                     JOIN pg_namespace rn ON rn.oid = r.relnamespace
                     JOIN pg_attribute ra ON ra.attrelid = c.confrelid AND ra.attnum = k.ref
                     WHERE c.contype = 'f'
                     ORDER BY t.relname, c.conname, k.i",
                    TABLES.replace("{rel}", "c.conrelid")
                ),
                &[&schema],
            )
            .await?;
        let keys = super::by_table(
            rows.iter()
                .map(|r| (r.get(0), std::array::from_fn(|i| r.get::<_, String>(i + 1)))),
        );
        let rows = self
            .rows(
                &format!(
                    "SELECT t.relname::text, c.conname::text, pg_get_constraintdef(c.oid, true)
                     FROM pg_constraint c
                     {}
                     WHERE c.contype = 'c'
                     ORDER BY t.relname, c.conname",
                    TABLES.replace("{rel}", "c.conrelid")
                ),
                &[&schema],
            )
            .await?;
        let checks = super::by_table(rows.iter().map(|r| {
            (
                r.get(0),
                CheckInfo {
                    name: r.get(1),
                    expression: check_expression(&r.get::<_, String>(2)),
                },
            )
        }));
        Ok(super::designs(tables, indexes, keys, checks))
    }

    async fn schema_sources(&mut self, objects: &[DbObject]) -> Result<Vec<Option<String>>> {
        // Vues, routines et déclencheurs d'un schéma : une requête par sorte, au même format
        // que `source` ; le reste objet par objet.
        let mut texts: HashMap<(ObjectKind, String, String), String> = HashMap::new();
        let schemas: HashSet<&str> = objects.iter().map(|o| o.schema.as_str()).collect();
        for schema in schemas {
            let has = |kinds: &[ObjectKind]| {
                objects
                    .iter()
                    .any(|o| o.schema == schema && kinds.contains(&o.kind))
            };
            if has(&[ObjectKind::View, ObjectKind::MaterializedView]) {
                let rows = self
                    .rows(
                        "SELECT c.relname::text, c.relkind = 'm',
                                format('%s %I.%I AS%s',
                                  CASE c.relkind WHEN 'm' THEN 'CREATE MATERIALIZED VIEW'
                                    ELSE 'CREATE OR REPLACE VIEW' END,
                                  n.nspname, c.relname, E'\\n' || pg_get_viewdef(c.oid, true))
                         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                         WHERE n.nspname = $1 AND c.relkind IN ('v', 'm')",
                        &[&schema],
                    )
                    .await?;
                for r in rows {
                    let kind = if r.get(1) {
                        ObjectKind::MaterializedView
                    } else {
                        ObjectKind::View
                    };
                    if let Some(text) = r.get::<_, Option<String>>(2) {
                        texts.insert((kind, r.get(0), String::new()), text);
                    }
                }
            }
            if has(&[ObjectKind::Function, ObjectKind::Procedure]) {
                let rows = self
                    .rows(
                        "SELECT p.proname::text, pg_get_function_identity_arguments(p.oid),
                                p.prokind = 'p', pg_get_functiondef(p.oid)
                         FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                         WHERE n.nspname = $1 AND p.prokind IN ('f', 'p')",
                        &[&schema],
                    )
                    .await?;
                for r in rows {
                    let kind = if r.get(2) {
                        ObjectKind::Procedure
                    } else {
                        ObjectKind::Function
                    };
                    if let Some(text) = r.get::<_, Option<String>>(3) {
                        texts.insert((kind, r.get(0), r.get(1)), format!("{}\n", text.trim_end()));
                    }
                }
            }
            if has(&[ObjectKind::Trigger]) {
                let rows = self
                    .rows(
                        "SELECT t.tgname::text, pg_get_triggerdef(t.oid, true) || ';'
                         FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
                         JOIN pg_namespace n ON n.oid = c.relnamespace
                         WHERE n.nspname = $1 AND NOT t.tgisinternal",
                        &[&schema],
                    )
                    .await?;
                for r in rows {
                    texts.insert((ObjectKind::Trigger, r.get(0), String::new()), r.get(1));
                }
            }
        }
        let mut out = Vec::with_capacity(objects.len());
        for object in objects {
            let args = match object.kind {
                ObjectKind::Function | ObjectKind::Procedure => object
                    .detail
                    .as_deref()
                    .unwrap_or("()")
                    .trim_start_matches('(')
                    .trim_end_matches(')')
                    .to_string(),
                _ => String::new(),
            };
            let bulk = matches!(
                object.kind,
                ObjectKind::View
                    | ObjectKind::MaterializedView
                    | ObjectKind::Function
                    | ObjectKind::Procedure
                    | ObjectKind::Trigger
            );
            let text = texts.remove(&(object.kind, object.name.clone(), args));
            out.push(match text {
                Some(text) => Some(text),
                None if bulk => None,
                None => self.source(object).await.ok(),
            });
        }
        Ok(out)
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
            ObjectKind::Sequence => {
                let rows = self
                    .rows(
                        "SELECT format(E'CREATE SEQUENCE %I.%I\n    AS %s\n    INCREMENT BY %s\n    MINVALUE %s\n    MAXVALUE %s\n    START WITH %s\n    CACHE %s%s;\n',
                                schemaname, sequencename, data_type::text, increment_by, min_value,
                                max_value, start_value, cache_size,
                                CASE WHEN cycle THEN E'\n    CYCLE' ELSE '' END)
                         FROM pg_sequences WHERE schemaname = $1 AND sequencename = $2",
                        &[&schema, &name],
                    )
                    .await?;
                one(rows)
            }
            ObjectKind::Type => {
                // Énumération, domaine, type composite ou intervalle : écrit d'après le
                // catalogue (PostgreSQL n'a pas de pg_get_typedef).
                let rows = self
                    .rows(
                        "SELECT format('CREATE %s %I.%I%s;', CASE t.typtype WHEN 'd' THEN 'DOMAIN' ELSE 'TYPE' END,
                                n.nspname, t.typname, CASE t.typtype
                           WHEN 'e' THEN (SELECT E' AS ENUM (\n    ' || string_agg(quote_literal(e.enumlabel), E',\n    ' ORDER BY e.enumsortorder) || E'\n)'
                                          FROM pg_enum e WHERE e.enumtypid = t.oid)
                           WHEN 'd' THEN ' AS ' || format_type(t.typbasetype, t.typtypmod)
                                || COALESCE(E'\n    DEFAULT ' || t.typdefault, '')
                                || CASE WHEN t.typnotnull THEN E'\n    NOT NULL' ELSE '' END
                                || COALESCE((SELECT string_agg(format(E'\n    CONSTRAINT %I %s', k.conname, pg_get_constraintdef(k.oid, true)), '' ORDER BY k.conname)
                                             FROM pg_constraint k WHERE k.contypid = t.oid AND k.contype = 'c'), '')
                           WHEN 'c' THEN E' AS (\n    ' || COALESCE((SELECT string_agg(format('%I %s', a.attname, format_type(a.atttypid, a.atttypmod)), E',\n    ' ORDER BY a.attnum)
                                             FROM pg_attribute a WHERE a.attrelid = t.typrelid AND a.attnum > 0 AND NOT a.attisdropped), '') || E'\n)'
                           WHEN 'r' THEN (SELECT format(E' AS RANGE (\n    SUBTYPE = %s\n)', format_type(r.rngsubtype, NULL))
                                          FROM pg_range r WHERE r.rngtypid = t.oid)
                         END) || E'\n'
                         FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
                         WHERE n.nspname = $1 AND t.typname = $2 AND t.typtype IN ('e', 'd', 'c', 'r')",
                        &[&schema, &name],
                    )
                    .await?;
                one(rows)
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
            progress: self.progress.clone(),
        }))
    }
}

/// Valeurs d'une ligne, décodées d'après les types des colonnes.
fn decode_row(row: &tokio_postgres::Row, types: &[Type]) -> Result<Row> {
    decode_values(row, types).map_err(sql_error)
}

fn decode_values(
    row: &tokio_postgres::Row,
    types: &[Type],
) -> std::result::Result<Row, tokio_postgres::Error> {
    let mut values = Vec::with_capacity(types.len());
    for (i, ty) in types.iter().enumerate() {
        let raw: Raw = row.try_get(i)?;
        values.push(raw.0.map_or(Value::Null, |bytes| decode(ty, bytes)));
    }
    Ok(values)
}

/// « CHECK (prix > 0) NOT VALID » → « prix > 0 ».
fn check_expression(definition: &str) -> String {
    definition
        .trim()
        .trim_end_matches("NOT VALID")
        .trim()
        .strip_prefix("CHECK")
        .unwrap_or(definition)
        .trim()
        .to_string()
}

#[derive(Clone)]
struct PostgresCanceller {
    token: CancelToken,
    tls: MakeRustlsConnect,
    progress: Arc<Progress>,
}

impl PostgresCanceller {
    async fn send(&self) -> Result<()> {
        self.token
            .cancel_query(self.tls.clone())
            .await
            .map_err(|e| err!(Unreachable).detail(e))
    }
}

/// Attente entre deux demandes d'annulation de la même instruction, et leur nombre.
const CANCEL_AGAIN: std::time::Duration = std::time::Duration::from_millis(300);
const CANCEL_TRIES: usize = 10;

#[async_trait]
impl Canceller for PostgresCanceller {
    async fn cancel(&self) -> Result<()> {
        let number = self.progress.current.load(Ordering::SeqCst);
        if number == 0 {
            return self.send().await;
        }
        self.progress.cancelled.store(number, Ordering::SeqCst);
        self.send().await?;
        let again = self.clone();
        tokio::spawn(async move {
            for _ in 0..CANCEL_TRIES {
                tokio::time::sleep(CANCEL_AGAIN).await;
                if again.progress.current.load(Ordering::SeqCst) != number {
                    return;
                }
                let _ = again.send().await;
            }
        });
        Ok(())
    }
}

/// `pg_trigger.tgtype` : moment, opérations et niveau (bits de `pg_trigger.h`).
fn trigger_type(tgtype: i32) -> (TriggerTiming, Vec<TriggerEvent>, bool) {
    let timing = if tgtype & 64 != 0 {
        TriggerTiming::InsteadOf
    } else if tgtype & 2 != 0 {
        TriggerTiming::Before
    } else {
        TriggerTiming::After
    };
    let events = [
        (4, TriggerEvent::Insert),
        (16, TriggerEvent::Update),
        (8, TriggerEvent::Delete),
        (32, TriggerEvent::Truncate),
    ]
    .into_iter()
    .filter(|(bit, _)| tgtype & bit != 0)
    .map(|(_, event)| event)
    .collect();
    (timing, events, tgtype & 1 != 0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plans_a_curseur() {
        let plan = |rows: u32, startup: f64, node: &str| {
            format!(
                r#"[{{"Plan": {{"Node Type": "{node}", "Startup Cost": {startup}, "Total Cost": 1000.0, "Plan Rows": {rows}}}}}]"#
            )
        };
        assert!(worth_cursor(&plan(5000, 0.0, "Seq Scan"), 1000));
        assert!(worth_cursor(&plan(5000, 990.0, "Sort"), 1000));
        assert!(worth_cursor(&plan(5000, 50.0, "Gather"), 1000));
        assert!(!worth_cursor(&plan(5000, 990.0, "Gather Merge"), 1000));
        assert!(!worth_cursor(&plan(1000, 0.0, "Seq Scan"), 1000));
        assert!(!worth_cursor("", 1000));
    }

    #[test]
    fn trigger_type_bits() {
        // BEFORE INSERT OR UPDATE FOR EACH ROW : 1 + 2 + 4 + 16.
        assert_eq!(
            trigger_type(23),
            (
                TriggerTiming::Before,
                vec![TriggerEvent::Insert, TriggerEvent::Update],
                true
            )
        );
        // AFTER TRUNCATE (par instruction).
        assert_eq!(
            trigger_type(32),
            (TriggerTiming::After, vec![TriggerEvent::Truncate], false)
        );
        // INSTEAD OF DELETE ON vue : 1 + 8 + 64.
        assert_eq!(
            trigger_type(73),
            (TriggerTiming::InsteadOf, vec![TriggerEvent::Delete], true)
        );
    }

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
