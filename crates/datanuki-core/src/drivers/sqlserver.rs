//! SQL Server (tiberius, Rust pur, TLS par rustls). Instances nommées (`serveur\instance`)
//! résolues par SQL Browser ; authentification SQL, ou Windows sous Windows ; redirection
//! d'Azure SQL suivie.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::{Duration, Instant};

use async_trait::async_trait;
use futures_util::{FutureExt, TryStreamExt};
use std::sync::atomic::AtomicBool;
use tiberius::{
    AuthMethod, Client, ColumnData, ColumnType, Config, EncryptionLevel, FromSql, QueryItem,
    SqlBrowser,
};
use tokio::net::TcpStream;
use tokio::sync::mpsc::{channel, Receiver, Sender, UnboundedSender};
use tokio::sync::Notify;
use tokio::task::JoinHandle;
use tokio_util::compat::{Compat, TokioAsyncWriteCompatExt};

use super::tls;
use crate::driver::{
    first_keyword, missing, next_cursor, opens_transaction, pageable, transaction_keyword,
    Canceller, Driver, ScanItem, SCAN_BATCH,
};
use crate::entra::{EntraAuth, TokenSource};
use crate::notifications::{
    self, hex, sqlserver_object, ListenKind, ListenRequest, Notification, NotificationField,
};
use crate::plan::{self, Plan};
use crate::types::*;
use crate::{err, Error, ErrorCode, Result};

type SqlClient = Client<Compat<TcpStream>>;

/// Inactivité au-delà de laquelle la connexion est vérifiée (`SELECT 1`) avant une
/// instruction : Azure SQL ferme les connexions restées inactives (« An existing connection
/// was forcibly closed by the remote host »), une bascule de serveur aussi.
const IDLE_CHECK: Duration = Duration::from_secs(60);

/// Délai de la vérification d'une session inactive (`check_alive`).
const PING_TIMEOUT: Duration = Duration::from_secs(5);
/// Sondes TCP sur une connexion inactive : gardent ouverte la passerelle d'Azure et des
/// pare-feu, et signalent plus tôt une connexion coupée.
const KEEPALIVE: Duration = Duration::from_secs(30);
/// Délai laissé au serveur pour accuser réception d'une annulation (Attention TDS).
const CANCEL_TIMEOUT: Duration = Duration::from_secs(15);

pub struct SqlServerDriver {
    /// Absente seulement pendant qu'un curseur l'emploie (`make_way` la récupère), ou perdue avec
    /// lui (`broken`).
    client: Option<SqlClient>,
    /// Lecture limitée dont la suite n'a pas encore été lue.
    cursor: Option<SqlCursor>,
    /// Validation manuelle : une modification ouvre une transaction (`opens_transaction`).
    /// Pas IMPLICIT_TRANSACTIONS : il en ouvrirait une à chaque lecture du catalogue.
    manual: bool,
    /// De quoi rouvrir la connexion : configuration de départ (avant la redirection
    /// d'Azure SQL, qui peut changer après une bascule) et instance nommée.
    config: Config,
    named: bool,
    /// Microsoft Entra ID : de quoi redemander un jeton à la réouverture.
    entra: Option<TokenSource>,
    last_used: Instant,
    /// Connexion coupée (erreur réseau ou de protocole) : rouverte avant l'instruction
    /// suivante.
    broken: bool,
    /// Transaction ouverte par la feuille : perdue si la connexion est coupée.
    in_tx: bool,
    /// Base choisie par `USE`, reprise à la reconnexion.
    database: Option<String>,
    /// Annulation demandée par `SqlServerCanceller` (attendue pendant `execute`).
    cancel: Arc<Notify>,
}

/// Flux d'une requête lu à la demande. Il emprunte la connexion, prêtée le temps de la lecture à
/// une tâche (`serve`) : chaque commande (un nombre de lignes) lui fait envoyer un lot ; fermer
/// `orders` arrête la requête et rend la connexion.
struct SqlCursor {
    id: CursorId,
    orders: Sender<usize>,
    chunks: Receiver<tiberius::Result<Chunk>>,
    task: JoinHandle<Option<SqlClient>>,
}

struct Chunk {
    /// Avec le premier lot.
    columns: Vec<ColumnMeta>,
    page: CursorRows,
}

fn metas(columns: &[tiberius::Column]) -> Vec<ColumnMeta> {
    columns
        .iter()
        .map(|c| {
            ColumnMeta::new(
                c.name(),
                type_name(c.column_type()),
                kind_of(c.column_type()),
            )
        })
        .collect()
}

/// Tâche d'un curseur ; rend la connexion, ou rien si le serveur n'a pas confirmé l'arrêt.
async fn serve(
    mut client: SqlClient,
    sql: String,
    mut orders: Receiver<usize>,
    chunks: Sender<tiberius::Result<Chunk>>,
) -> Option<SqlClient> {
    let Some(mut wanted) = orders.recv().await else {
        return Some(client);
    };
    // Vrai : flux lu jusqu'au bout (ou en erreur) ; faux : arrêté, le serveur l'envoie encore.
    let finished = 'read: {
        let opened = tokio::select! {
            biased;
            stream = client.simple_query(sql) => stream,
            _ = orders.recv() => break 'read false,
        };
        let mut stream = match opened {
            Ok(stream) => stream,
            Err(e) => {
                let _ = chunks.send(Err(e)).await;
                break 'read true;
            }
        };
        let mut columns = Vec::new();
        let mut pending: Option<Row> = None;
        loop {
            let mut rows: Vec<Row> = pending.take().into_iter().collect();
            let more = loop {
                let item = tokio::select! {
                    biased;
                    item = stream.try_next() => item,
                    _ = orders.recv() => break 'read false,
                };
                match item {
                    Ok(Some(QueryItem::Metadata(meta))) => columns = metas(meta.columns()),
                    Ok(Some(QueryItem::Row(row))) => {
                        let row = row.cells().map(|(_, data)| value(data)).collect();
                        if rows.len() >= wanted {
                            pending = Some(row);
                            break true;
                        }
                        rows.push(row);
                    }
                    Ok(None) => break false,
                    Err(e) => {
                        let _ = chunks.send(Err(e)).await;
                        break 'read true;
                    }
                }
            };
            let chunk = Chunk {
                columns: std::mem::take(&mut columns),
                page: CursorRows { rows, more },
            };
            let _ = chunks.send(Ok(chunk)).await;
            if !more {
                break 'read true;
            }
            match orders.recv().await {
                Some(next) => wanted = next,
                None => break 'read false,
            }
        }
    };
    if !finished {
        let stopped = tokio::time::timeout(CANCEL_TIMEOUT, client.cancel_query()).await;
        if !matches!(stopped, Ok(Ok(()))) {
            return None;
        }
    }
    Some(client)
}

/// Connexion coupée, ou inutilisable sans être rouverte : erreur réseau, protocole
/// désynchronisé, erreur fatale du serveur (gravité 20 et plus : la session est fermée).
fn is_broken(e: &tiberius::error::Error) -> bool {
    use tiberius::error::Error::*;
    match e {
        Io { .. } | Protocol(_) => true,
        Server(token) => token.class() >= 20,
        _ => false,
    }
}

/// Configuration d'après une chaîne ADO.NET (`Server=…;Database=…`) ou JDBC
/// (`jdbc:sqlserver://…`) gardée telle quelle. Le mot de passe du trousseau n'est pas écrit
/// dans la chaîne (aucun échappement à risquer) : le compte qu'elle nomme est repris avec lui,
/// sauf en authentification Windows.
pub(crate) fn config_from_string(text: &str, password: &str, username: &str) -> Result<Config> {
    use connection_string::{AdoNetString, JdbcString};
    let invalid = |e: &dyn std::fmt::Display| err!(InvalidConnectionString).detail(e);
    let jdbc = text.trim_start().to_ascii_lowercase().starts_with("jdbc:");
    let (mut ms, pairs): (Config, Vec<(String, String)>) = if jdbc {
        let parsed: JdbcString = text.parse().map_err(|e| invalid(&e))?;
        (
            Config::from_jdbc_string(text).map_err(|e| invalid(&e))?,
            parsed.properties().clone().into_iter().collect(),
        )
    } else {
        let parsed: AdoNetString = text.parse().map_err(|e| invalid(&e))?;
        (
            Config::from_ado_string(text).map_err(|e| invalid(&e))?,
            parsed.iter().map(|(k, v)| (k.clone(), v.clone())).collect(),
        )
    };
    let value = |keys: &[&str]| {
        pairs
            .iter()
            .find(|(k, _)| keys.contains(&k.to_ascii_lowercase().as_str()))
            .map(|(_, v)| v.trim().to_string())
    };
    let integrated = value(&[
        "integrated security",
        "trusted_connection",
        "integratedsecurity",
    ])
    .is_some_and(|v| matches!(v.to_ascii_lowercase().as_str(), "true" | "yes" | "sspi"));
    // Microsoft Entra ID (`Authentication=Active Directory …`) : jeton donné par le pilote.
    let entra = value(&["authentication"]).and_then(|v| crate::entra::method_from_string(&v));
    if !integrated && entra.is_none() && !password.is_empty() {
        // Compte de la chaîne, sinon celui des champs.
        let user = value(&["user id", "uid", "user", "username"])
            .filter(|u| !u.is_empty())
            .unwrap_or_else(|| username.trim().to_string());
        ms.authentication(AuthMethod::sql_server(user, password));
    }
    Ok(ms)
}

/// Méthode Microsoft Entra ID (`Authentication=`) et compte (`User Id`) d'une chaîne de
/// connexion, si elle en nomme une.
pub(crate) fn string_entra(text: &str) -> Option<(crate::entra::EntraMethod, Option<String>)> {
    use connection_string::{AdoNetString, JdbcString};
    let pairs: Vec<(String, String)> =
        if text.trim_start().to_ascii_lowercase().starts_with("jdbc:") {
            let parsed: JdbcString = text.parse().ok()?;
            parsed.properties().clone().into_iter().collect()
        } else {
            let parsed: AdoNetString = text.parse().ok()?;
            parsed.iter().map(|(k, v)| (k.clone(), v.clone())).collect()
        };
    let value = |keys: &[&str]| {
        pairs
            .iter()
            .find(|(k, _)| keys.contains(&k.to_ascii_lowercase().as_str()))
            .map(|(_, v)| v.trim().to_string())
    };
    let method = crate::entra::method_from_string(&value(&["authentication"])?)?;
    let user = value(&["user id", "uid", "user", "username"]).filter(|u| !u.is_empty());
    Some((method, user))
}

/// Base nommée par une chaîne de connexion.
pub(crate) fn string_database(text: &str) -> Option<String> {
    use connection_string::{AdoNetString, JdbcString};
    let pairs: Vec<(String, String)> =
        if text.trim_start().to_ascii_lowercase().starts_with("jdbc:") {
            let parsed: JdbcString = text.parse().ok()?;
            parsed.properties().clone().into_iter().collect()
        } else {
            let parsed: AdoNetString = text.parse().ok()?;
            parsed.iter().map(|(k, v)| (k.clone(), v.clone())).collect()
        };
    let mut named = pairs.into_iter().filter(|(k, _)| {
        matches!(
            k.to_ascii_lowercase().as_str(),
            "database" | "initial catalog" | "databasename"
        )
    });
    let (_, name) = named.next()?;
    // Deux clés pour la base : laquelle compterait n'est pas sûr.
    named.next().is_none().then(|| name.trim().to_string())
}

impl SqlServerDriver {
    /// Index, clés étrangères et contraintes CHECK d'une table, seulement les parties
    /// demandées (le concepteur les lit en parallèle, chacune sur sa connexion).
    async fn design(
        &mut self,
        schema: &str,
        table: &str,
        parts: &[DesignPart],
    ) -> Result<TableDesign> {
        let text = |r: &tiberius::Row, i: usize| {
            r.try_get::<&str, _>(i)
                .ok()
                .flatten()
                .unwrap_or_default()
                .to_string()
        };
        let sql = format!(
            "SELECT i.name, c.name, i.is_unique, i.is_unique_constraint, ic.is_descending_key
             FROM sys.indexes i
             JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
             JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
             WHERE i.object_id = {OBJECT_ID} AND i.name IS NOT NULL AND i.is_primary_key = 0
               AND ic.is_included_column = 0
             ORDER BY i.name, ic.key_ordinal"
        );
        let indexes = if parts.contains(&DesignPart::Indexes) {
            let rows = self.rows(&sql, &[&schema, &table]).await?;
            super::group_indexes(rows.iter().map(|r| {
                let flag = |i| r.try_get::<bool, _>(i).ok().flatten().unwrap_or_default();
                let column = if flag(4) {
                    format!("{} DESC", text(r, 1))
                } else {
                    text(r, 1)
                };
                (text(r, 0), column, flag(2), flag(3))
            }))
        } else {
            Vec::new()
        };
        let sql = format!(
            "SELECT f.name, c.name, OBJECT_SCHEMA_NAME(f.referenced_object_id),
                    OBJECT_NAME(f.referenced_object_id), rc.name,
                    f.delete_referential_action_desc, f.update_referential_action_desc
             FROM sys.foreign_keys f
             JOIN sys.foreign_key_columns fc ON fc.constraint_object_id = f.object_id
             JOIN sys.columns c ON c.object_id = fc.parent_object_id
               AND c.column_id = fc.parent_column_id
             JOIN sys.columns rc ON rc.object_id = fc.referenced_object_id
               AND rc.column_id = fc.referenced_column_id
             WHERE f.parent_object_id = {OBJECT_ID}
             ORDER BY f.name, fc.constraint_column_id"
        );
        let foreign_keys = if parts.contains(&DesignPart::ForeignKeys) {
            let rows = self.rows(&sql, &[&schema, &table]).await?;
            super::group_foreign_keys(rows.iter().map(|r| std::array::from_fn(|i| text(r, i))))
        } else {
            Vec::new()
        };
        let sql = format!(
            "SELECT k.name, k.definition FROM sys.check_constraints k
             WHERE k.parent_object_id = {OBJECT_ID} ORDER BY k.name"
        );
        let checks = if parts.contains(&DesignPart::Checks) {
            let rows = self.rows(&sql, &[&schema, &table]).await?;
            rows.iter()
                .map(|r| CheckInfo {
                    name: text(r, 0),
                    expression: text(r, 1),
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
        tls::ensure_provider();
        if let Some(text) = config.raw_connection_string() {
            let mut ms = config_from_string(text, password, &config.username)?;
            if !text.to_ascii_lowercase().contains("application name") {
                ms.application_name("Datanuki");
            }
            // Entra ID : choisi dans la fenêtre (locataire compris), ou nommé par la chaîne.
            let from_string = string_entra(text);
            let entra = match (&config.entra, from_string) {
                (Some(auth), found) => Some(TokenSource::new(
                    auth,
                    found
                        .and_then(|(_, user)| user)
                        .as_deref()
                        .unwrap_or(&config.username),
                    password,
                )),
                (None, Some((method, user))) => Some(TokenSource::new(
                    &EntraAuth {
                        method,
                        tenant: None,
                    },
                    user.as_deref().unwrap_or(&config.username),
                    password,
                )),
                (None, None) => None,
            };
            if let Some(source) = &entra {
                ms.authentication(AuthMethod::aad_token(source.token().await?));
            }
            // Instance nommée ou non : `connect_named` passe par SQL Browser seulement si la
            // chaîne en désigne une.
            return Self::start(ms, true, entra).await;
        }
        let host = config.host.trim();
        if host.is_empty() {
            return Err(missing("host"));
        }
        let mut ms = Config::new();
        let (server, instance) = match host.split_once('\\') {
            Some((server, instance)) => (server, Some(instance)),
            None => (host, None),
        };
        ms.host(server);
        match instance {
            // Port de l'instance demandé au service SQL Browser (UDP 1434).
            Some(instance) => ms.instance_name(instance),
            None => ms.port(config.port.unwrap_or(1433)),
        }
        if !config.database.trim().is_empty() {
            ms.database(config.database.trim());
        }
        ms.application_name("Datanuki");
        let mut entra = None;
        if let Some(auth) = &config.entra {
            // Jeton d'Azure SQL (session d'Azure CLI, ou principal de service : application
            // dans le champ Utilisateur, secret client à la place du mot de passe).
            let source = TokenSource::new(auth, &config.username, password);
            ms.authentication(AuthMethod::aad_token(source.token().await?));
            entra = Some(source);
        } else if config.integrated {
            #[cfg(windows)]
            ms.authentication(AuthMethod::Integrated);
            #[cfg(not(windows))]
            return Err(err!(Unsupported).subject("integrated"));
        } else {
            ms.authentication(AuthMethod::sql_server(config.username.trim(), password));
        }
        match config.ssl {
            SslMode::Disable => ms.encryption(EncryptionLevel::NotSupported),
            SslMode::Prefer => {
                ms.encryption(EncryptionLevel::On);
                ms.trust_cert();
            }
            SslMode::Require => {
                ms.encryption(EncryptionLevel::Required);
                ms.trust_cert();
            }
            SslMode::VerifyFull => {
                ms.encryption(EncryptionLevel::Required);
                #[cfg(target_os = "android")]
                super::tls::trust_android(&mut ms);
            }
        }
        Self::start(ms, instance.is_some(), entra).await
    }

    async fn start(config: Config, named: bool, entra: Option<TokenSource>) -> Result<Self> {
        let client = Self::open(&config, named).await?;
        Ok(Self {
            client: Some(client),
            cursor: None,
            manual: false,
            config,
            named,
            entra,
            last_used: Instant::now(),
            broken: false,
            in_tx: false,
            database: None,
            cancel: Arc::new(Notify::new()),
        })
    }

    /// Ouvre une connexion, en suivant la redirection d'Azure SQL (la passerelle indique
    /// le serveur à joindre).
    async fn open(config: &Config, named: bool) -> Result<SqlClient> {
        match Self::open_at(config, named).await {
            Err(tiberius::error::Error::Routing { host, port }) => {
                let mut routed = config.clone();
                routed.host(&host);
                routed.port(port);
                Self::open_at(&routed, false).await
            }
            other => other,
        }
        .map_err(connect_error)
    }

    async fn open_at(config: &Config, named: bool) -> tiberius::Result<SqlClient> {
        let tcp = if named {
            TcpStream::connect_named(config).await?
        } else {
            TcpStream::connect(config.get_addr()).await?
        };
        tcp.set_nodelay(true)?;
        // Sondes TCP : sans elles, une connexion inactive coupée par un intermédiaire ne se
        // voit qu'à l'instruction suivante. Réglage facultatif (refusé par certains systèmes).
        let keepalive = socket2::TcpKeepalive::new()
            .with_time(KEEPALIVE)
            .with_interval(KEEPALIVE);
        let _ = socket2::SockRef::from(&tcp).set_tcp_keepalive(&keepalive);
        Client::connect(config.clone(), tcp.compat_write()).await
    }

    /// Rouvre la connexion (même base, même mode de validation).
    async fn reconnect(&mut self) -> Result<()> {
        // Entra ID : le jeton de départ a pu expirer (une heure) ; un jeton en état.
        if let Some(source) = &self.entra {
            let token = source.token().await?;
            self.config.authentication(AuthMethod::aad_token(token));
        }
        self.client = Some(Self::open(&self.config, self.named).await?);
        self.broken = false;
        self.last_used = Instant::now();
        if let Some(database) = self.database.clone() {
            let sql = format!("USE [{}]", database.replace(']', "]]"));
            let outcome =
                async { self.client().simple_query(sql).await?.into_results().await }.await;
            outcome.map_err(|e| self.fail(e))?;
        }
        Ok(())
    }

    /// Connexion ; après `ready`, qui la récupère ou la rouvre.
    fn client(&mut self) -> &mut SqlClient {
        self.client.as_mut().expect("rendue par `ready`")
    }

    /// Lot suivant du curseur ouvert, ou `None` s'il est annulé entre-temps. Curseur fermé quand
    /// il n'a plus rien à lire.
    async fn read_cursor(
        &mut self,
        max_rows: usize,
        cancelled: impl std::future::Future<Output = ()>,
    ) -> Option<tiberius::Result<Chunk>> {
        let cursor = self.cursor.as_mut()?;
        let read = async {
            let _ = cursor.orders.send(max_rows).await;
            cursor.chunks.recv().await.unwrap_or_else(|| {
                Err(tiberius::error::Error::Io {
                    kind: std::io::ErrorKind::BrokenPipe,
                    message: "cursor".into(),
                })
            })
        };
        let chunk = tokio::select! {
            biased;
            chunk = read => Some(chunk),
            () = cancelled => None,
        };
        if !matches!(&chunk, Some(Ok(chunk)) if chunk.page.more) {
            self.make_way().await;
        }
        self.last_used = Instant::now();
        chunk
    }

    /// La suite d'une lecture peut-elle attendre sur cette connexion ? Pas dans une transaction ni
    /// avec XACT_ABORT : arrêter la lecture annulerait la transaction (et une lecture en ouvre
    /// une avec IMPLICIT_TRANSACTIONS).
    async fn can_page(&mut self) -> Result<bool> {
        const XACT_ABORT: i32 = 16384;
        const IMPLICIT_TRANSACTIONS: i32 = 2;
        let mask = XACT_ABORT | IMPLICIT_TRANSACTIONS;
        let rows = self
            .rows(&format!("SELECT @@TRANCOUNT, @@OPTIONS & {mask}"), &[])
            .await?;
        let number = |i: usize| {
            rows.first()
                .and_then(|r| r.try_get::<i32, _>(i).ok().flatten())
        };
        Ok(number(0) == Some(0) && number(1) == Some(0))
    }

    /// Erreur du pilote, en notant une connexion coupée (rouverte avant l'instruction
    /// suivante).
    fn fail(&mut self, e: tiberius::error::Error) -> Error {
        if is_broken(&e) {
            self.broken = true;
            return err!(ConnectionLost).detail(e);
        }
        sql_error(e)
    }

    /// Avant une instruction : connexion vérifiée après une inactivité, rouverte si elle a
    /// été coupée. Une transaction ouverte est alors perdue (annulée par le serveur) : dit
    /// plutôt que d'exécuter la suite hors de la transaction.
    async fn ready(&mut self) -> Result<()> {
        self.make_way().await;
        if !self.broken && self.last_used.elapsed() >= IDLE_CHECK {
            let ping = async {
                self.client()
                    .simple_query("SELECT 1")
                    .await?
                    .into_results()
                    .await
            }
            .await;
            if let Err(e) = ping {
                if !is_broken(&e) {
                    return Err(sql_error(e));
                }
                self.broken = true;
            }
        }
        if self.broken {
            self.reconnect().await?;
            if std::mem::take(&mut self.in_tx) {
                return Err(err!(TransactionLost));
            }
        }
        self.last_used = Instant::now();
        Ok(())
    }

    /// Après une annulation : Attention TDS (le serveur arrête le lot, la connexion reste
    /// utilisable), sinon connexion rouverte.
    async fn after_cancel(&mut self) {
        let acknowledged = tokio::time::timeout(CANCEL_TIMEOUT, self.client().cancel_query()).await;
        if !matches!(acknowledged, Ok(Ok(()))) {
            self.broken = true;
        }
        self.last_used = Instant::now();
    }

    /// Lignes d'une requête de métadonnées (paramètres @P1, @P2…).
    async fn rows(
        &mut self,
        sql: &str,
        params: &[&dyn tiberius::ToSql],
    ) -> Result<Vec<tiberius::Row>> {
        self.ready().await?;
        let first = async {
            self.client()
                .query(sql, params)
                .await?
                .into_first_result()
                .await
        }
        .await;
        match first {
            // Lecture du catalogue coupée en route : relue une fois sur une connexion rouverte
            // (sauf transaction ouverte, perdue avec elle).
            Err(e) if is_broken(&e) && !self.in_tx => self.reconnect().await?,
            other => return other.map_err(|e| self.fail(e)),
        }
        let retry = async {
            self.client()
                .query(sql, params)
                .await?
                .into_first_result()
                .await
        }
        .await;
        retry.map_err(|e| self.fail(e))
    }

    /// `execute`, avec un curseur gardé ouvert si `paged` et si la session s'y prête.
    async fn execute_with(
        &mut self,
        sql: &str,
        max_rows: usize,
        paged: bool,
    ) -> Result<StatementResult> {
        // Annulation (`SqlServerCanceller`) attendue dès maintenant : demandée pendant la
        // vérification de la connexion, elle compte aussi (`enable`).
        let signal = self.cancel.clone();
        let cancelled = signal.notified();
        tokio::pin!(cancelled);
        cancelled.as_mut().enable();
        self.ready().await?;
        if self.manual && opens_transaction(sql) && self.trancount().await? == 0 {
            self.batch("BEGIN TRANSACTION").await?;
            self.in_tx = true;
        }
        if cancelled.as_mut().now_or_never().is_some() {
            return Err(err!(Cancelled));
        }
        let outcome = if paged && self.can_page().await? {
            let client = self.client.take().expect("rendue par `ready`");
            let (orders, received) = channel(1);
            let (sent, chunks) = channel(1);
            let id = next_cursor();
            self.cursor = Some(SqlCursor {
                id,
                orders,
                chunks,
                task: tokio::spawn(serve(client, sql.to_string(), received, sent)),
            });
            let read = self.read_cursor(max_rows, &mut cancelled).await;
            let Some(read) = read else {
                return Err(err!(Cancelled));
            };
            read.map(|chunk| StatementResult {
                columns: chunk.columns,
                rows: chunk.page.rows,
                truncated: chunk.page.more,
                cursor: chunk.page.more.then_some(id),
                ..StatementResult::default()
            })
        } else {
            let outcome = tokio::select! {
                biased;
                outcome = run(self.client(), sql, max_rows) => Some(outcome),
                () = &mut cancelled => None,
            };
            let Some(outcome) = outcome else {
                self.after_cancel().await;
                return Err(err!(Cancelled));
            };
            outcome
        };
        self.last_used = Instant::now();
        let result = match outcome {
            // Connexion coupée sous une lecture, hors transaction : relue une fois sur une
            // connexion rouverte (une modification n'est jamais relancée : elle a pu passer).
            Err(e) if is_broken(&e) && !self.in_tx && crate::session::read_only(sql) => {
                self.reconnect().await?;
                let mut result = run(self.client(), sql, max_rows)
                    .await
                    .map_err(|e| self.fail(e))?;
                result.reconnected = true;
                result
            }
            other => other.map_err(|e| self.fail(e))?,
        };
        // Base changée par la feuille : reprise si la connexion doit être rouverte.
        if first_keyword(sql) == "use" {
            self.database = self
                .rows("SELECT DB_NAME()", &[])
                .await?
                .first()
                .and_then(|r| r.try_get::<&str, _>(0).ok().flatten().map(str::to_string));
        }
        if transaction_keyword(sql).is_some() {
            self.in_tx = self.trancount().await? > 0;
        }
        Ok(result)
    }

    /// Transactions ouvertes (`@@TRANCOUNT`).
    async fn trancount(&mut self) -> Result<i32> {
        Ok(self
            .rows("SELECT @@TRANCOUNT", &[])
            .await?
            .first()
            .and_then(|r| r.try_get::<i32, _>(0).ok().flatten())
            .unwrap_or(0))
    }

    async fn batch(&mut self, sql: &str) -> Result<()> {
        self.ready().await?;
        let outcome = async { self.client().simple_query(sql).await?.into_results().await }.await;
        outcome.map(drop).map_err(|e| self.fail(e))
    }
}

fn connect_error(e: tiberius::error::Error) -> Error {
    match &e {
        tiberius::error::Error::Server(token) => {
            let code = match token.code() {
                18456 | 18452 => ErrorCode::AuthFailed,
                4060 => ErrorCode::DatabaseNotFound,
                _ => ErrorCode::Sql,
            };
            Error::new(code).detail(token.message())
        }
        tiberius::error::Error::Tls(_) => err!(Tls).detail(e),
        _ => err!(Unreachable).detail(e),
    }
}

fn sql_error(e: tiberius::error::Error) -> Error {
    match &e {
        tiberius::error::Error::Server(token) => err!(Sql).detail(format!(
            "Msg {}, Level {}, State {}, Line {}\n{}",
            token.code(),
            token.class(),
            token.state(),
            token.line(),
            token.message()
        )),
        _ => err!(Sql).detail(e),
    }
}

fn kind_of(ty: ColumnType) -> ValueKind {
    use ColumnType::*;
    match ty {
        Bit | Bitn => ValueKind::Bool,
        Int1 | Int2 | Int4 | Int8 | Intn | Float4 | Float8 | Floatn | Money | Money4 | Decimaln
        | Numericn => ValueKind::Number,
        Datetime4 | Datetime | Datetimen | Daten | Timen | Datetime2 | DatetimeOffsetn => {
            ValueKind::Date
        }
        BigVarBin | BigBinary | Image => ValueKind::Binary,
        BigVarChar | BigChar | NVarchar | NChar | Text | NText | Guid => ValueKind::Text,
        _ => ValueKind::Other,
    }
}

fn type_name(ty: ColumnType) -> String {
    format!("{ty:?}").to_lowercase()
}

fn value(data: &ColumnData<'static>) -> Value {
    fn date<T: for<'a> FromSql<'a>>(
        data: &ColumnData<'static>,
        format: impl Fn(T) -> String,
    ) -> Value {
        match T::from_sql(data) {
            Ok(Some(v)) => Value::Text(format(v)),
            Ok(None) => Value::Null,
            Err(e) => Value::Text(format!("<{e}>")),
        }
    }
    let opt = |v: Option<Value>| v.unwrap_or(Value::Null);
    match data {
        ColumnData::U8(v) => opt(v.map(|v| Value::Int(v as i64))),
        ColumnData::I16(v) => opt(v.map(|v| Value::Int(v as i64))),
        ColumnData::I32(v) => opt(v.map(|v| Value::Int(v as i64))),
        ColumnData::I64(v) => opt(v.map(Value::Int)),
        ColumnData::F32(v) => opt(v.map(|v| Value::Float(v as f64))),
        ColumnData::F64(v) => opt(v.map(Value::Float)),
        ColumnData::Bit(v) => opt(v.map(Value::Bool)),
        ColumnData::String(v) => opt(v.as_ref().map(|s| Value::Text(s.to_string()))),
        ColumnData::Guid(v) => {
            opt(v.map(|g| Value::Text(g.hyphenated().to_string().to_uppercase())))
        }
        ColumnData::Binary(v) => opt(v.as_ref().map(|b| Value::Bytes(b.to_vec()))),
        ColumnData::Numeric(v) => opt(v.map(|n| Value::Text(n.to_string()))),
        ColumnData::Xml(v) => opt(v.as_ref().map(|x| Value::Text(x.to_string()))),
        ColumnData::DateTime(_) | ColumnData::SmallDateTime(_) | ColumnData::DateTime2(_) => {
            date::<chrono::NaiveDateTime>(data, |d| d.format("%Y-%m-%d %H:%M:%S%.f").to_string())
        }
        ColumnData::Date(_) => {
            date::<chrono::NaiveDate>(data, |d| d.format("%Y-%m-%d").to_string())
        }
        ColumnData::Time(_) => {
            date::<chrono::NaiveTime>(data, |t| t.format("%H:%M:%S%.f").to_string())
        }
        ColumnData::DateTimeOffset(_) => date::<chrono::DateTime<chrono::FixedOffset>>(data, |d| {
            d.format("%Y-%m-%d %H:%M:%S%.f %:z").to_string()
        }),
    }
}

/// Lit le flux d'une requête : jeux de résultats successifs (au plus `max_rows` lignes
/// chacun), le premier dans le résultat, les suivants dans `more`.
async fn read_stream(
    stream: tiberius::QueryStream<'_>,
    max_rows: usize,
) -> tiberius::Result<StatementResult> {
    let mut sets: Vec<StatementResult> = Vec::new();
    let mut stream = stream;
    while let Some(item) = stream.try_next().await? {
        match item {
            QueryItem::Metadata(meta) => sets.push(StatementResult {
                columns: metas(meta.columns()),
                ..StatementResult::default()
            }),
            QueryItem::Row(row) => {
                let Some(set) = sets.last_mut() else { continue };
                if set.rows.len() >= max_rows {
                    set.truncated = true;
                    continue;
                }
                set.rows
                    .push(row.cells().map(|(_, data)| value(data)).collect());
            }
        }
    }
    let mut sets = sets.into_iter();
    let mut result = sets.next().unwrap_or_default();
    result.more = sets.collect();
    Ok(result)
}

/// Instruction de la feuille : lignes (au plus `max_rows` par jeu de résultats) ou nombre
/// de lignes modifiées. Un lot ordinaire, comme SSMS, sauf pour une modification.
async fn run(
    client: &mut SqlClient,
    sql: &str,
    max_rows: usize,
) -> tiberius::Result<StatementResult> {
    if !counted_batch(sql) {
        let stream = client.simple_query(sql).await?;
        return read_stream(stream, max_rows).await;
    }
    let done = client.execute(sql, &[]).await?;
    Ok(StatementResult {
        affected: Some(done.total()),
        ..StatementResult::default()
    })
}

/// Modification exécutée par `sp_executesql` (`Client::execute`), seul moyen d'avoir le nombre
/// de lignes modifiées. Rien d'autre n'y passe : CREATE VIEW, PROCEDURE, SCHEMA… y sont refusés
/// (ils doivent commencer leur lot), une table temporaire y disparaît aussitôt créée et COMMIT
/// ou ROLLBACK y sont des erreurs (transactions en nombre différent avant et après).
fn counted_batch(sql: &str) -> bool {
    matches!(
        first_keyword(sql).as_str(),
        "insert" | "update" | "delete" | "merge"
    )
}

/// Annule l'instruction en cours : `execute` envoie alors une Attention TDS au serveur.
struct SqlServerCanceller(Arc<Notify>);

#[async_trait]
impl Canceller for SqlServerCanceller {
    async fn cancel(&self) -> Result<()> {
        // Seulement l'instruction en cours (pas de jeton gardé pour la suivante).
        self.0.notify_waiters();
        Ok(())
    }
}

/// CREATE SEQUENCE d'une séquence (@P1 : schéma, @P2 : nom ; @P3 inutilisé).
const SEQUENCE_DDL: &str = "SELECT CONCAT('CREATE SEQUENCE ', QUOTENAME(@P1), '.', QUOTENAME(s.name),
      CHAR(10), '    AS ', TYPE_NAME(s.user_type_id),
      CASE WHEN TYPE_NAME(s.user_type_id) IN ('decimal', 'numeric') THEN CONCAT('(', s.precision, ', 0)') ELSE '' END,
      CHAR(10), '    START WITH ', CAST(s.start_value AS nvarchar(50)),
      CHAR(10), '    INCREMENT BY ', CAST(s.increment AS nvarchar(50)),
      CHAR(10), '    MINVALUE ', CAST(s.minimum_value AS nvarchar(50)),
      CHAR(10), '    MAXVALUE ', CAST(s.maximum_value AS nvarchar(50)),
      CHAR(10), CASE WHEN s.is_cycling = 1 THEN '    CYCLE' ELSE '    NO CYCLE' END,
      CHAR(10), CASE WHEN s.is_cached = 0 THEN '    NO CACHE'
        WHEN s.cache_size IS NULL THEN '    CACHE' ELSE CONCAT('    CACHE ', s.cache_size) END)
    FROM sys.sequences s
    WHERE s.schema_id = SCHEMA_ID(@P1) AND s.name = @P2 AND @P3 IS NOT NULL";

/// CREATE SYNONYM d'un synonyme (mêmes paramètres).
const SYNONYM_DDL: &str =
    "SELECT CONCAT('CREATE SYNONYM ', QUOTENAME(@P1), '.', QUOTENAME(s.name), ' FOR ', s.base_object_name)
     FROM sys.synonyms s WHERE s.schema_id = SCHEMA_ID(@P1) AND s.name = @P2 AND @P3 IS NOT NULL";

/// Type d'une colonne ou d'un alias tel qu'on l'écrit (`t` : sys.types, `c` : ses tailles).
const TYPE_TEXT: &str = "t.name + CASE
      WHEN t.name IN ('varchar', 'char', 'varbinary', 'binary') THEN '(' +
        CASE WHEN c.max_length = -1 THEN 'max' ELSE CAST(c.max_length AS varchar(10)) END + ')'
      WHEN t.name IN ('nvarchar', 'nchar') THEN '(' +
        CASE WHEN c.max_length = -1 THEN 'max' ELSE CAST(c.max_length / 2 AS varchar(10)) END + ')'
      WHEN t.name IN ('decimal', 'numeric') THEN
        '(' + CAST(c.precision AS varchar(5)) + ', ' + CAST(c.scale AS varchar(5)) + ')'
      WHEN t.name IN ('datetime2', 'time', 'datetimeoffset') THEN
        '(' + CAST(c.scale AS varchar(5)) + ')'
      ELSE '' END";

/// CREATE TYPE d'un alias ou d'un type table (colonnes et clé primaire ; mêmes paramètres).
fn type_ddl() -> String {
    format!(
        "SELECT CONCAT('CREATE TYPE ', QUOTENAME(@P1), '.', QUOTENAME(c.name),
           CASE WHEN c.is_table_type = 1 THEN CONCAT(' AS TABLE (', CHAR(10),
             STUFF((SELECT ',' + CHAR(10) + '    ' + QUOTENAME(c.name) + ' ' + {TYPE_TEXT}
                 + CASE WHEN c.is_identity = 1 THEN ' IDENTITY' ELSE '' END
                 + CASE WHEN c.is_nullable = 1 THEN '' ELSE ' NOT NULL' END
                 + ISNULL(' DEFAULT ' + OBJECT_DEFINITION(c.default_object_id), '')
               FROM sys.columns c JOIN sys.types t ON t.user_type_id = c.user_type_id
               WHERE c.object_id = tt.type_table_object_id ORDER BY c.column_id
               FOR XML PATH(''), TYPE).value('.', 'nvarchar(max)'), 1, 2, ''),
             ISNULL(',' + CHAR(10) + '    PRIMARY KEY (' + STUFF((SELECT ', ' + QUOTENAME(k.name)
               FROM sys.indexes i JOIN sys.index_columns ic
                 ON ic.object_id = i.object_id AND ic.index_id = i.index_id
               JOIN sys.columns k ON k.object_id = ic.object_id AND k.column_id = ic.column_id
               WHERE i.object_id = tt.type_table_object_id AND i.is_primary_key = 1
               ORDER BY ic.key_ordinal
               FOR XML PATH(''), TYPE).value('.', 'nvarchar(max)'), 1, 2, '') + ')', ''),
             CHAR(10), ')')
           ELSE CONCAT(' FROM ', {TYPE_TEXT}, CASE WHEN c.is_nullable = 1 THEN '' ELSE ' NOT NULL' END)
           END)
         FROM sys.types c
         LEFT JOIN sys.types t ON t.user_type_id = c.system_type_id
         LEFT JOIN sys.table_types tt ON tt.user_type_id = c.user_type_id
         WHERE c.schema_id = SCHEMA_ID(@P1) AND c.name = @P2 AND c.is_user_defined = 1
           AND @P3 IS NOT NULL"
    )
}

/// CREATE INDEX, ou ALTER TABLE … ADD CONSTRAINT d'une clé primaire ou UNIQUE (@P2 : table,
/// @P3 : index), avec ses colonnes incluses et son filtre.
fn index_ddl() -> String {
    let columns = |included: u8| {
        format!(
            "STUFF((SELECT ', ' + QUOTENAME(c.name)
                 + CASE WHEN ic.is_descending_key = 1 THEN ' DESC' ELSE '' END
               FROM sys.index_columns ic
               JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
               WHERE ic.object_id = i.object_id AND ic.index_id = i.index_id
                 AND ic.is_included_column = {included}
               ORDER BY ic.key_ordinal, ic.index_column_id
               FOR XML PATH(''), TYPE).value('.', 'nvarchar(max)'), 1, 2, '')"
        )
    };
    let table = "QUOTENAME(@P1), '.', QUOTENAME(@P2)";
    format!(
        "SELECT CASE WHEN i.is_primary_key = 1 OR i.is_unique_constraint = 1
           THEN CONCAT('ALTER TABLE ', {table}, CHAR(10), '    ADD CONSTRAINT ', QUOTENAME(i.name),
             CASE WHEN i.is_primary_key = 1 THEN ' PRIMARY KEY ' ELSE ' UNIQUE ' END,
             i.type_desc COLLATE DATABASE_DEFAULT, ' (', {keys}, ')')
           ELSE CONCAT('CREATE ', CASE WHEN i.is_unique = 1 THEN 'UNIQUE ' ELSE '' END,
             i.type_desc COLLATE DATABASE_DEFAULT, ' INDEX ', QUOTENAME(i.name), CHAR(10),
             '    ON ', {table}, ISNULL(' (' + {keys} + ')', ''),
             ISNULL(CHAR(10) + '    INCLUDE (' + {included} + ')', ''),
             ISNULL(CHAR(10) + '    WHERE ' + i.filter_definition, ''))
           END
         FROM sys.indexes i WHERE i.object_id = {OBJECT_ID} AND i.name = @P3",
        keys = columns(0),
        included = columns(1),
    )
}

const OBJECT_ID: &str = "OBJECT_ID(QUOTENAME(@P1) + '.' + QUOTENAME(@P2))";

/// État d'une clé étrangère ou d'une contrainte CHECK (alias `k`) : une contrainte désactivée
/// n'est jamais fiable, l'inverse arrive après une réactivation sans WITH CHECK.
fn constraint_state(k: &str) -> String {
    format!(
        "CASE WHEN {k}.is_disabled = 1 THEN 'disabled' \
         WHEN {k}.is_not_trusted = 1 THEN 'not-validated' END"
    )
}

#[async_trait]
impl Driver for SqlServerDriver {
    fn provider(&self) -> Provider {
        Provider::SqlServer
    }

    async fn server_info(&mut self) -> Result<ServerInfo> {
        let rows = self
            .rows(
                "SELECT CAST(SERVERPROPERTY('ProductVersion') AS nvarchar(64)),
                        CAST(SERVERPROPERTY('Edition') AS nvarchar(128)), SCHEMA_NAME(), DB_NAME()",
                &[],
            )
            .await?;
        let row = rows.first().ok_or_else(|| err!(Sql))?;
        let text = |i: usize| {
            row.try_get::<&str, _>(i)
                .ok()
                .flatten()
                .unwrap_or_default()
                .to_string()
        };
        Ok(ServerInfo {
            version: format!("SQL Server {} ({})", text(0), text(1)),
            default_schema: text(2),
            database: text(3),
        })
    }

    async fn execute(&mut self, sql: &str, max_rows: usize) -> Result<StatementResult> {
        self.execute_with(sql, max_rows, false).await
    }

    async fn execute_paged(&mut self, sql: &str, max_rows: usize) -> Result<StatementResult> {
        self.execute_with(sql, max_rows, pageable(sql)).await
    }

    fn has_cursor(&self, id: CursorId) -> bool {
        self.cursor.as_ref().is_some_and(|c| c.id == id)
    }

    async fn fetch_cursor(&mut self, id: CursorId, max_rows: usize) -> Result<Option<CursorRows>> {
        if !self.has_cursor(id) {
            return Ok(None);
        }
        let signal = self.cancel.clone();
        match self.read_cursor(max_rows, signal.notified()).await {
            None => Err(err!(Cancelled)),
            Some(Ok(chunk)) => Ok(Some(chunk.page)),
            // Connexion coupée : la requête est relancée sur une nouvelle.
            Some(Err(e)) if is_broken(&e) => {
                self.broken = true;
                Ok(None)
            }
            Some(Err(e)) => Err(self.fail(e)),
        }
    }

    async fn close_cursor(&mut self, id: CursorId) {
        if self.has_cursor(id) {
            self.make_way().await;
        }
    }

    async fn make_way(&mut self) {
        let Some(SqlCursor { orders, task, .. }) = self.cursor.take() else {
            return;
        };
        drop(orders);
        self.client = task.await.ok().flatten();
        if self.client.is_none() {
            self.broken = true;
        }
    }

    /// Plus court qu'ailleurs : hors isolation par versions, la lecture suspendue garde un verrou
    /// partagé sur la page où elle s'est arrêtée, qui fait attendre les modifications.
    fn cursor_idle(&self) -> Duration {
        Duration::from_secs(30)
    }

    async fn scan(&mut self, sql: &str, tx: Sender<ScanItem>) -> Result<()> {
        self.ready().await?;
        // Premier jeu de résultats seulement ; le reste du flux est lu et ignoré.
        let mut stream = self.client().simple_query(sql).await.map_err(sql_error)?;
        let mut sets = 0;
        let mut batch = Vec::with_capacity(SCAN_BATCH);
        let mut open = true;
        while let Some(item) = stream.try_next().await.map_err(sql_error)? {
            match item {
                QueryItem::Metadata(meta) => {
                    sets += 1;
                    if sets == 1 && open {
                        let columns = metas(meta.columns());
                        open = tx.send(ScanItem::Columns(columns)).await.is_ok();
                    }
                }
                QueryItem::Row(row) if sets == 1 && open => {
                    batch.push(row.cells().map(|(_, data)| value(data)).collect());
                    if batch.len() == SCAN_BATCH {
                        open = tx
                            .send(ScanItem::Rows(std::mem::take(&mut batch)))
                            .await
                            .is_ok();
                    }
                }
                QueryItem::Row(_) => {}
            }
        }
        if open && !batch.is_empty() {
            let _ = tx.send(ScanItem::Rows(batch)).await;
        }
        Ok(())
    }

    async fn listen(
        &mut self,
        request: &ListenRequest,
        tx: UnboundedSender<Notification>,
        stop: Arc<AtomicBool>,
    ) -> Result<()> {
        let Some(name) = request.sources().into_iter().next() else {
            return Err(err!(MissingParameter).subject("sources"));
        };
        let queue = sqlserver_object(&name);
        // RECEIVE retire les messages de la file (lecture d'un consommateur) ; l'attente
        // rend la main régulièrement pour voir l'arrêt.
        let sql = format!(
            "WAITFOR (RECEIVE TOP (100) CAST(conversation_handle AS nvarchar(36)), \
             message_type_name, message_body FROM {queue}), TIMEOUT {}",
            notifications::POLL.as_millis()
        );
        while !notifications::stopped(&stop) {
            let rows = self.rows(&sql, &[]).await?;
            for row in rows {
                let conversation: Option<&str> = row.try_get(0).ok().flatten();
                let message_type: Option<&str> = row.try_get(1).ok().flatten();
                let body: Option<&[u8]> = row.try_get(2).ok().flatten();
                let payload = body.map(|b| notifications::body_text(b).unwrap_or_else(|| hex(b)));
                let ended = message_type.is_some_and(|t| {
                    t.ends_with("/ServiceBroker/EndDialog") || t.ends_with("/ServiceBroker/Error")
                });
                let _ = tx.send(
                    Notification::new(ListenKind::SqlServerQueue, &name, payload)
                        .with(
                            NotificationField::MessageType,
                            message_type.unwrap_or_default(),
                        )
                        .with(
                            NotificationField::Conversation,
                            conversation.unwrap_or_default(),
                        ),
                );
                // Fin ou erreur de l'autre côté : la conversation est fermée de ce côté aussi,
                // comme le ferait le service destinataire.
                if let (true, Some(handle)) = (ended, conversation) {
                    let _ = self
                        .rows(
                            "DECLARE @h uniqueidentifier = CAST(@P1 AS uniqueidentifier); \
                             END CONVERSATION @h;",
                            &[&handle.to_string()],
                        )
                        .await;
                }
            }
        }
        Ok(())
    }

    async fn activity(&mut self) -> Result<Activity> {
        // Sans VIEW SERVER STATE, seule la session du compte est visible. Une session en train
        // de s'ouvrir porte la date 1900-01-01 : l'écart en secondes déborderait d'un `int`, comme
        // les millisecondes d'une session inactive depuis 25 jours (d'où `bigint`).
        let rows = self
            .rows(
                "SELECT CAST(s.session_id AS nvarchar(10)), CAST(NULL AS nvarchar(1)),
                   s.login_name, s.program_name, s.host_name,
                   DB_NAME(COALESCE(r.database_id, s.database_id)),
                   CAST(COALESCE(r.status, s.status) AS nvarchar(30)), t.text,
                   CAST(COALESCE(r.total_elapsed_time,
                     CAST(DATEDIFF(SECOND, CASE WHEN s.last_request_start_time > '20000101'
                       THEN s.last_request_start_time END, SYSDATETIME()) AS bigint) * 1000)
                     AS nvarchar(20)),
                   r.wait_type,
                   CAST(NULLIF(r.blocking_session_id, 0) AS nvarchar(10)),
                   CASE WHEN s.session_id = @@SPID THEN N'1' ELSE N'0' END
                 FROM sys.dm_exec_sessions s
                 LEFT JOIN sys.dm_exec_requests r ON r.session_id = s.session_id
                 OUTER APPLY sys.dm_exec_sql_text(r.sql_handle) t
                 WHERE s.is_user_process = 1
                 ORDER BY CASE WHEN r.session_id IS NULL THEN 1 ELSE 0 END, s.session_id",
                &[],
            )
            .await?;
        let rows = rows
            .iter()
            .map(|r| {
                (0..12)
                    .map(|i| r.try_get::<&str, _>(i).ok().flatten().map(str::to_string))
                    .collect()
            })
            .collect();
        Ok(Activity {
            sessions: super::activity_rows(rows, |state| state != "sleeping"),
            limited: false,
        })
    }

    async fn end_session(&mut self, kill_id: &str, query_only: bool) -> Result<()> {
        // KILL : la session entière (SQL Server n'annule pas la requête d'une autre session).
        if query_only {
            return Err(err!(Unsupported).subject("cancel"));
        }
        let spid: i32 = kill_id
            .parse()
            .map_err(|_| err!(Unsupported).subject(kill_id))?;
        self.batch(&format!("KILL {spid}")).await
    }

    async fn set_auto_commit(&mut self, on: bool) -> Result<()> {
        self.manual = !on;
        Ok(())
    }

    async fn in_transaction(&mut self) -> Result<bool> {
        // Un curseur n'est ouvert que hors transaction : le demander au serveur le fermerait.
        if self.cursor.is_some() {
            return Ok(false);
        }
        Ok(self.trancount().await? > 0)
    }

    async fn check_alive(&mut self) -> Result<SessionHealth> {
        // Lecture en attente : la vérification la fermerait, et elle vient de servir.
        if self.cursor.is_some() {
            return Ok(SessionHealth::default());
        }
        if !self.broken {
            let ping = tokio::time::timeout(PING_TIMEOUT, async {
                self.client()
                    .simple_query("SELECT 1")
                    .await?
                    .into_results()
                    .await
            })
            .await;
            match ping {
                Ok(Ok(_)) => {}
                Ok(Err(e)) if !is_broken(&e) => return Err(sql_error(e)),
                // Sans réponse ou coupée : rouverte.
                _ => self.broken = true,
            }
        }
        let reopened = self.broken;
        if reopened {
            self.reconnect().await?;
        }
        self.last_used = Instant::now();
        Ok(SessionHealth {
            reopened,
            transaction_lost: reopened && std::mem::take(&mut self.in_tx),
        })
    }

    async fn commit(&mut self) -> Result<()> {
        self.batch("IF @@TRANCOUNT > 0 COMMIT TRANSACTION").await?;
        self.in_tx = false;
        Ok(())
    }

    async fn rollback(&mut self) -> Result<()> {
        self.batch("IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION")
            .await?;
        self.in_tx = false;
        Ok(())
    }

    fn canceller(&self) -> Option<Arc<dyn Canceller>> {
        Some(Arc::new(SqlServerCanceller(self.cancel.clone())))
    }

    async fn explain(&mut self, sql: &str, analyze: bool) -> Result<Plan> {
        if !analyze {
            self.batch("SET SHOWPLAN_XML ON").await?;
            let outcome = async {
                let stream = self.client().simple_query(sql).await.map_err(sql_error)?;
                read_stream(stream, 1).await.map_err(sql_error)
            }
            .await;
            self.batch("SET SHOWPLAN_XML OFF").await?;
            let raw = outcome?
                .rows
                .first()
                .and_then(|r| r.first())
                .and_then(Value::as_text)
                .ok_or_else(|| err!(PlanParse))?;
            return plan::parse_sqlserver(&raw);
        }
        // Plan réel : la requête est exécutée puis annulée (point de sauvegarde si une
        // transaction est déjà ouverte).
        let in_transaction = self.trancount().await? > 0;
        let (begin, undo) = if in_transaction {
            (
                "SAVE TRANSACTION datanuki_explain",
                "ROLLBACK TRANSACTION datanuki_explain",
            )
        } else {
            ("BEGIN TRANSACTION", "ROLLBACK TRANSACTION")
        };
        self.batch(begin).await?;
        self.batch("SET STATISTICS XML ON").await?;
        let outcome = async {
            let results = self
                .client()
                .simple_query(sql)
                .await
                .map_err(sql_error)?
                .into_results()
                .await
                .map_err(sql_error)?;
            // Le plan est le dernier jeu de résultats (une colonne XML).
            Ok::<_, Error>(
                results
                    .last()
                    .and_then(|rows| rows.first())
                    .and_then(|row| row.cells().next().map(|(_, data)| value(data)))
                    .and_then(|v| v.as_text()),
            )
        }
        .await;
        let _ = self.batch("SET STATISTICS XML OFF").await;
        self.batch(undo).await?;
        let raw = outcome?.ok_or_else(|| err!(PlanParse))?;
        plan::parse_sqlserver(&raw)
    }

    async fn schemas(&mut self) -> Result<Vec<SchemaInfo>> {
        let rows = self
            .rows(
                "SELECT s.name, CASE WHEN s.name = SCHEMA_NAME() THEN 1 ELSE 0 END
                 FROM sys.schemas s ORDER BY s.name",
                &[],
            )
            .await?;
        Ok(rows
            .iter()
            .map(|r| {
                let name = r
                    .try_get::<&str, _>(0)
                    .ok()
                    .flatten()
                    .unwrap_or_default()
                    .to_string();
                SchemaInfo {
                    is_default: r.try_get::<i32, _>(1).ok().flatten() == Some(1),
                    is_system: matches!(name.as_str(), "sys" | "INFORMATION_SCHEMA" | "guest")
                        || name.starts_with("db_"),
                    name,
                }
            })
            .collect())
    }

    async fn objects(&mut self, schema: &str, kind: ObjectKind) -> Result<Vec<DbObject>> {
        let sql = match kind {
            // Tables et vues : avec leur commentaire (MS_Description).
            ObjectKind::Table => {
                "SELECT o.name, CAST(ep.value AS nvarchar(4000)) FROM sys.tables o
                 LEFT JOIN sys.extended_properties ep ON ep.class = 1 AND ep.major_id = o.object_id
                   AND ep.minor_id = 0 AND ep.name = 'MS_Description' WHERE 1 = 1"
            }
            ObjectKind::View => {
                "SELECT o.name, CAST(ep.value AS nvarchar(4000)) FROM sys.views o
                 LEFT JOIN sys.extended_properties ep ON ep.class = 1 AND ep.major_id = o.object_id
                   AND ep.minor_id = 0 AND ep.name = 'MS_Description' WHERE 1 = 1"
            }
            ObjectKind::Procedure => "SELECT o.name, CAST(NULL AS nvarchar(1)) FROM sys.procedures o",
            ObjectKind::Function => {
                "SELECT o.name, CASE o.type WHEN 'FN' THEN 'scalar' WHEN 'IF' THEN 'inline'
                 WHEN 'TF' THEN 'table' ELSE 'clr' END
                 FROM sys.objects o WHERE o.type IN ('FN', 'IF', 'TF', 'FS', 'FT') AND 1 = 1"
            }
            ObjectKind::Trigger => {
                "SELECT o.name, p.name, CASE WHEN o.is_disabled = 1 THEN 'disabled' END FROM sys.triggers o
                 JOIN sys.objects p ON p.object_id = o.parent_id"
            }
            ObjectKind::Sequence => "SELECT o.name, CAST(NULL AS nvarchar(1)) FROM sys.sequences o",
            ObjectKind::Synonym => "SELECT o.name, o.base_object_name FROM sys.synonyms o",
            ObjectKind::Type => {
                "SELECT o.name, CASE WHEN o.is_table_type = 1 THEN 'table' ELSE TYPE_NAME(o.system_type_id) END
                 FROM sys.types o WHERE o.is_user_defined = 1 AND 1 = 1"
            }
            _ => return Ok(Vec::new()),
        };
        // Triggers : le schéma est celui de la table parente.
        let schema_column = if kind == ObjectKind::Trigger {
            "p.schema_id"
        } else {
            "o.schema_id"
        };
        let glue = if sql.contains("WHERE") {
            "AND"
        } else {
            "WHERE"
        };
        let sql = format!("{sql} {glue} {schema_column} = SCHEMA_ID(@P1) ORDER BY o.name");
        let rows = self.rows(&sql, &[&schema]).await?;
        Ok(rows
            .iter()
            .map(|r| {
                let name = r.try_get::<&str, _>(0).ok().flatten().unwrap_or_default();
                let extra = r.try_get::<&str, _>(1).ok().flatten().unwrap_or_default();
                let object = DbObject::new(schema, name, kind);
                match kind {
                    // Seule requête à trois colonnes : les autres objets n'ont pas d'état.
                    ObjectKind::Trigger => object
                        .parent(extra)
                        .state(r.try_get::<&str, _>(2).ok().flatten()),
                    ObjectKind::Table | ObjectKind::View => object.comment(Some(extra.into())),
                    _ => object.detail(extra),
                }
            })
            .collect())
    }

    async fn columns(&mut self, schema: &str, table: &str) -> Result<Vec<ColumnInfo>> {
        let sql = format!(
            "SELECT c.name,
               t.name + CASE
                 WHEN t.name IN ('varchar', 'char', 'varbinary', 'binary') THEN '(' +
                   CASE WHEN c.max_length = -1 THEN 'max' ELSE CAST(c.max_length AS varchar(10)) END + ')'
                 WHEN t.name IN ('nvarchar', 'nchar') THEN '(' +
                   CASE WHEN c.max_length = -1 THEN 'max' ELSE CAST(c.max_length / 2 AS varchar(10)) END + ')'
                 WHEN t.name IN ('decimal', 'numeric') THEN
                   '(' + CAST(c.precision AS varchar(5)) + ',' + CAST(c.scale AS varchar(5)) + ')'
                 WHEN t.name IN ('datetime2', 'time', 'datetimeoffset') THEN
                   '(' + CAST(c.scale AS varchar(5)) + ')'
                 ELSE '' END,
               c.is_nullable,
               OBJECT_DEFINITION(c.default_object_id),
               CASE WHEN EXISTS (SELECT 1 FROM sys.index_columns ic
                 JOIN sys.indexes i ON i.object_id = ic.object_id AND i.index_id = ic.index_id
                 WHERE i.is_primary_key = 1 AND ic.object_id = c.object_id
                   AND ic.column_id = c.column_id) THEN 1 ELSE 0 END,
               c.is_identity,
               CAST(ep.value AS nvarchar(4000))
             FROM sys.columns c JOIN sys.types t ON t.user_type_id = c.user_type_id
             LEFT JOIN sys.extended_properties ep ON ep.class = 1 AND ep.name = 'MS_Description'
               AND ep.major_id = c.object_id AND ep.minor_id = c.column_id
             WHERE c.object_id = {OBJECT_ID} ORDER BY c.column_id"
        );
        let rows = self.rows(&sql, &[&schema, &table]).await?;
        Ok(rows
            .iter()
            .map(|r| ColumnInfo {
                on_update: None,
                name: r
                    .try_get::<&str, _>(0)
                    .ok()
                    .flatten()
                    .unwrap_or_default()
                    .into(),
                data_type: r
                    .try_get::<&str, _>(1)
                    .ok()
                    .flatten()
                    .unwrap_or_default()
                    .into(),
                nullable: r.try_get::<bool, _>(2).ok().flatten().unwrap_or(true),
                default: r
                    .try_get::<&str, _>(3)
                    .ok()
                    .flatten()
                    .map(|d| super::unwrap_parens(d).to_string()),
                primary_key: r.try_get::<i32, _>(4).ok().flatten() == Some(1),
                auto_increment: r.try_get::<bool, _>(5).ok().flatten().unwrap_or(false),
                comment: super::comment(r.try_get::<&str, _>(6).ok().flatten().map(Into::into)),
            })
            .collect())
    }

    async fn schema_columns(&mut self, schema: &str) -> Result<Vec<TableColumnInfo>> {
        let sql = "SELECT o.name, c.name,
               t.name + CASE
                 WHEN t.name IN ('varchar', 'char', 'varbinary', 'binary') THEN '(' +
                   CASE WHEN c.max_length = -1 THEN 'max' ELSE CAST(c.max_length AS varchar(10)) END + ')'
                 WHEN t.name IN ('nvarchar', 'nchar') THEN '(' +
                   CASE WHEN c.max_length = -1 THEN 'max' ELSE CAST(c.max_length / 2 AS varchar(10)) END + ')'
                 WHEN t.name IN ('decimal', 'numeric') THEN
                   '(' + CAST(c.precision AS varchar(5)) + ',' + CAST(c.scale AS varchar(5)) + ')'
                 WHEN t.name IN ('datetime2', 'time', 'datetimeoffset') THEN
                   '(' + CAST(c.scale AS varchar(5)) + ')'
                 ELSE '' END,
               c.is_nullable,
               OBJECT_DEFINITION(c.default_object_id),
               CASE WHEN EXISTS (SELECT 1 FROM sys.index_columns ic
                 JOIN sys.indexes i ON i.object_id = ic.object_id AND i.index_id = ic.index_id
                 WHERE i.is_primary_key = 1 AND ic.object_id = c.object_id
                   AND ic.column_id = c.column_id) THEN 1 ELSE 0 END,
               c.is_identity,
               CAST(ep.value AS nvarchar(4000)),
               CAST(tp.value AS nvarchar(4000))
             FROM sys.columns c
             JOIN sys.types t ON t.user_type_id = c.user_type_id
             JOIN sys.objects o ON o.object_id = c.object_id
             LEFT JOIN sys.extended_properties ep ON ep.class = 1 AND ep.name = 'MS_Description'
               AND ep.major_id = c.object_id AND ep.minor_id = c.column_id
             LEFT JOIN sys.extended_properties tp ON tp.class = 1 AND tp.name = 'MS_Description'
               AND tp.major_id = o.object_id AND tp.minor_id = 0
             WHERE o.schema_id = SCHEMA_ID(@P1) AND o.type IN ('U', 'V')
             ORDER BY o.name, c.column_id";
        let rows = self.rows(sql, &[&schema]).await?;
        Ok(super::group_table_columns(rows.iter().map(|r| {
            (
                r.try_get::<&str, _>(0)
                    .ok()
                    .flatten()
                    .unwrap_or_default()
                    .to_string(),
                super::comment(r.try_get::<&str, _>(8).ok().flatten().map(Into::into)),
                ColumnInfo {
                    on_update: None,
                    name: r
                        .try_get::<&str, _>(1)
                        .ok()
                        .flatten()
                        .unwrap_or_default()
                        .into(),
                    data_type: r
                        .try_get::<&str, _>(2)
                        .ok()
                        .flatten()
                        .unwrap_or_default()
                        .into(),
                    nullable: r.try_get::<bool, _>(3).ok().flatten().unwrap_or(true),
                    default: r
                        .try_get::<&str, _>(4)
                        .ok()
                        .flatten()
                        .map(|d| super::unwrap_parens(d).to_string()),
                    primary_key: r.try_get::<i32, _>(5).ok().flatten() == Some(1),
                    auto_increment: r.try_get::<bool, _>(6).ok().flatten().unwrap_or(false),
                    comment: super::comment(r.try_get::<&str, _>(7).ok().flatten().map(Into::into)),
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
        let sql = match kind {
            ObjectKind::Index => format!(
                "SELECT i.name, i.is_primary_key, i.is_unique,
                   STUFF((SELECT ', ' + c.name FROM sys.index_columns ic
                     JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
                     WHERE ic.object_id = i.object_id AND ic.index_id = i.index_id
                       AND ic.is_included_column = 0
                     ORDER BY ic.key_ordinal FOR XML PATH('')), 1, 2, ''),
                   CASE WHEN i.is_disabled = 1 THEN 'disabled' END
                 FROM sys.indexes i WHERE i.object_id = {OBJECT_ID} AND i.name IS NOT NULL
                 ORDER BY i.is_primary_key DESC, i.name"
            ),
            ObjectKind::ForeignKey => format!(
                "SELECT f.name, CAST(0 AS bit), CAST(0 AS bit),
                   OBJECT_SCHEMA_NAME(f.referenced_object_id) + '.' + OBJECT_NAME(f.referenced_object_id),
                   {}
                 FROM sys.foreign_keys f WHERE f.parent_object_id = {OBJECT_ID} ORDER BY f.name",
                constraint_state("f")
            ),
            ObjectKind::Constraint => format!(
                "SELECT k.name, CAST(0 AS bit), CAST(0 AS bit), k.definition, {}
                 FROM sys.check_constraints k WHERE k.parent_object_id = {OBJECT_ID}
                 UNION ALL
                 SELECT k.name, CAST(0 AS bit), CAST(1 AS bit), 'UNIQUE', NULL
                 FROM sys.key_constraints k WHERE k.parent_object_id = {OBJECT_ID} AND k.type = 'UQ'
                 ORDER BY 1",
                constraint_state("k")
            ),
            ObjectKind::Trigger => format!(
                "SELECT t.name, CAST(0 AS bit), CAST(0 AS bit), CAST(NULL AS nvarchar(1)),
                   CASE WHEN t.is_disabled = 1 THEN 'disabled' END
                 FROM sys.triggers t WHERE t.parent_id = {OBJECT_ID} ORDER BY t.name"
            ),
            _ => return Ok(Vec::new()),
        };
        let rows = self.rows(&sql, &[&schema, &table]).await?;
        Ok(rows
            .iter()
            .map(|r| {
                let name = r.try_get::<&str, _>(0).ok().flatten().unwrap_or_default();
                let primary = r.try_get::<bool, _>(1).ok().flatten().unwrap_or(false);
                let unique = r.try_get::<bool, _>(2).ok().flatten().unwrap_or(false);
                let extra = r.try_get::<&str, _>(3).ok().flatten().unwrap_or_default();
                let object_kind = if primary {
                    ObjectKind::PrimaryKey
                } else {
                    kind
                };
                let detail = match kind {
                    ObjectKind::Index if unique && !primary => format!("UNIQUE ({extra})"),
                    ObjectKind::Index => format!("({extra})"),
                    ObjectKind::ForeignKey => format!("→ {extra}"),
                    _ => extra.to_string(),
                };
                DbObject::new(schema, name, object_kind)
                    .parent(table)
                    .detail(detail)
                    .state(r.try_get::<&str, _>(4).ok().flatten())
            })
            .collect())
    }

    async fn table_states(&mut self, schema: &str) -> Result<Vec<DbObject>> {
        let sql = format!(
            "SELECT s.kind, s.name, t.name, s.detail, s.state FROM sys.tables t JOIN (
               SELECT 'foreign-key' AS kind, f.name, f.parent_object_id AS table_id,
                 N'→ ' + OBJECT_SCHEMA_NAME(f.referenced_object_id) + '.' + OBJECT_NAME(f.referenced_object_id) AS detail,
                 {} AS state FROM sys.foreign_keys f
               UNION ALL
               SELECT 'constraint', k.name, k.parent_object_id, k.definition, {} FROM sys.check_constraints k
               UNION ALL
               SELECT 'index', i.name, i.object_id, NULL, 'disabled'
               FROM sys.indexes i WHERE i.is_disabled = 1 AND i.name IS NOT NULL
             ) s ON s.table_id = t.object_id
             WHERE t.schema_id = SCHEMA_ID(@P1) AND s.state IS NOT NULL ORDER BY t.name, s.name",
            constraint_state("f"),
            constraint_state("k"),
        );
        let rows = self.rows(&sql, &[&schema]).await?;
        Ok(rows
            .iter()
            .map(|r| {
                let text = |i: usize| r.try_get::<&str, _>(i).ok().flatten();
                let kind = match text(0) {
                    Some("foreign-key") => ObjectKind::ForeignKey,
                    Some("index") => ObjectKind::Index,
                    _ => ObjectKind::Constraint,
                };
                DbObject::new(schema, text(1).unwrap_or_default(), kind)
                    .parent(text(2).unwrap_or_default())
                    .detail(text(3).unwrap_or_default())
                    .state(text(4))
            })
            .collect())
    }

    async fn completion(&mut self, schema: &str) -> Result<Vec<TableColumns>> {
        let rows = self
            .rows(
                "SELECT o.name, o.type, c.name FROM sys.objects o
                 JOIN sys.columns c ON c.object_id = o.object_id
                 WHERE o.schema_id = SCHEMA_ID(@P1) AND o.type IN ('U', 'V')
                 ORDER BY o.name, c.column_id",
                &[&schema],
            )
            .await?;
        Ok(super::group_columns(rows.iter().map(|r| {
            let kind = if r
                .try_get::<&str, _>(1)
                .ok()
                .flatten()
                .unwrap_or_default()
                .trim()
                == "V"
            {
                ObjectKind::View
            } else {
                ObjectKind::Table
            };
            (
                r.try_get::<&str, _>(0)
                    .ok()
                    .flatten()
                    .unwrap_or_default()
                    .to_string(),
                kind,
                r.try_get::<&str, _>(2)
                    .ok()
                    .flatten()
                    .unwrap_or_default()
                    .to_string(),
            )
        })))
    }

    async fn dependencies(&mut self, object: &DbObject) -> Result<Dependencies> {
        if !matches!(
            object.kind,
            ObjectKind::Table
                | ObjectKind::View
                | ObjectKind::Function
                | ObjectKind::Procedure
                | ObjectKind::Trigger
                | ObjectKind::Synonym
                | ObjectKind::Sequence
        ) {
            return Ok(Dependencies::default());
        }
        // Valeurs par défaut et contraintes CHECK ramenées à leur table.
        let sql = format!(
            "SELECT DISTINCT N'used-by',
               OBJECT_SCHEMA_NAME(CASE WHEN o.type IN ('D', 'C') THEN o.parent_object_id
                 ELSE o.object_id END),
               OBJECT_NAME(CASE WHEN o.type IN ('D', 'C') THEN o.parent_object_id
                 ELSE o.object_id END),
               CAST(CASE WHEN o.type IN ('D', 'C') THEN 'U' ELSE o.type END AS nvarchar(2)),
               CASE o.type WHEN 'TR' THEN N'trigger' WHEN 'D' THEN N'default'
                 WHEN 'C' THEN N'constraint' ELSE N'code' END,
               CAST(NULL AS nvarchar(128)),
               CASE WHEN o.type = 'TR' THEN OBJECT_NAME(o.parent_object_id) END
             FROM sys.sql_expression_dependencies d
             JOIN sys.objects o ON o.object_id = d.referencing_id
             WHERE d.referenced_id = {OBJECT_ID} AND d.referencing_id <> {OBJECT_ID}
               AND NOT (o.type IN ('D', 'C') AND o.parent_object_id = {OBJECT_ID})
             UNION
             SELECT N'uses', COALESCE(d.referenced_schema_name, OBJECT_SCHEMA_NAME(d.referenced_id)),
               d.referenced_entity_name, CAST(ro.type AS nvarchar(2)),
               CASE o.type WHEN 'D' THEN N'default' WHEN 'C' THEN N'constraint'
                 ELSE N'code' END,
               NULL, CASE WHEN ro.type = 'TR' THEN OBJECT_NAME(ro.parent_object_id) END
             FROM sys.sql_expression_dependencies d
             JOIN sys.objects o ON o.object_id = d.referencing_id
             JOIN sys.objects ro ON ro.object_id = d.referenced_id
             WHERE (d.referencing_id = {OBJECT_ID}
                    OR (o.parent_object_id = {OBJECT_ID} AND o.type IN ('D', 'C')))
               AND d.referenced_database_name IS NULL AND d.referenced_server_name IS NULL
               AND d.referenced_id <> {OBJECT_ID}
             UNION
             SELECT N'used-by', OBJECT_SCHEMA_NAME(fk.parent_object_id),
               OBJECT_NAME(fk.parent_object_id), N'U', N'foreign-key', fk.name, NULL
             FROM sys.foreign_keys fk
             WHERE fk.referenced_object_id = {OBJECT_ID} AND fk.parent_object_id <> {OBJECT_ID}
             UNION
             SELECT N'uses', OBJECT_SCHEMA_NAME(fk.referenced_object_id),
               OBJECT_NAME(fk.referenced_object_id), N'U', N'foreign-key', fk.name, NULL
             FROM sys.foreign_keys fk
             WHERE fk.parent_object_id = {OBJECT_ID} AND fk.referenced_object_id <> {OBJECT_ID}
             UNION
             SELECT N'used-by', OBJECT_SCHEMA_NAME(tr.object_id), tr.name, N'TR', N'trigger',
               NULL, OBJECT_NAME(tr.parent_id)
             FROM sys.triggers tr WHERE tr.parent_class = 1 AND tr.parent_id = {OBJECT_ID}
             UNION
             SELECT N'uses', OBJECT_SCHEMA_NAME(tr.parent_id), OBJECT_NAME(tr.parent_id),
               CAST(po.type AS nvarchar(2)), N'trigger', NULL, NULL
             FROM sys.triggers tr JOIN sys.objects po ON po.object_id = tr.parent_id
             WHERE tr.object_id = {OBJECT_ID}
             UNION
             SELECT N'used-by', SCHEMA_NAME(sn.schema_id), sn.name, N'SN', N'synonym', NULL, NULL
             FROM sys.synonyms sn WHERE OBJECT_ID(sn.base_object_name) = {OBJECT_ID}"
        );
        let rows = self.rows(&sql, &[&object.schema, &object.name]).await?;
        let rows = rows
            .iter()
            .map(|r| {
                (0..7)
                    .map(|i| r.try_get::<&str, _>(i).ok().flatten().map(str::to_string))
                    .collect()
            })
            .collect();
        Ok(crate::dependencies::dependency_rows(rows, |kind| {
            Some(match kind {
                "U" => ObjectKind::Table,
                "V" => ObjectKind::View,
                "P" | "PC" | "X" => ObjectKind::Procedure,
                "FN" | "IF" | "TF" | "FS" | "FT" | "AF" => ObjectKind::Function,
                "TR" | "TA" => ObjectKind::Trigger,
                "SN" => ObjectKind::Synonym,
                "SO" => ObjectKind::Sequence,
                _ => return None,
            })
        }))
    }

    async fn comment(&mut self, object: &DbObject) -> Result<Option<String>> {
        if !matches!(object.kind, ObjectKind::Table | ObjectKind::View) {
            return Ok(None);
        }
        let sql = format!(
            "SELECT CAST(value AS nvarchar(4000)) FROM sys.extended_properties
             WHERE class = 1 AND name = 'MS_Description' AND minor_id = 0
               AND major_id = {OBJECT_ID}"
        );
        let rows = self.rows(&sql, &[&object.schema, &object.name]).await?;
        Ok(super::comment(
            rows.first()
                .and_then(|r| r.try_get::<&str, _>(0).ok().flatten())
                .map(Into::into),
        ))
    }

    async fn table_design(&mut self, schema: &str, table: &str) -> Result<TableDesign> {
        self.design(schema, table, &DesignPart::ALL).await
    }

    async fn table_stats(&mut self, schema: &str, table: &str) -> Result<Option<TableStats>> {
        // STATS_DATE de chaque statistique de la table (index et colonnes) : la plus récente ;
        // lignes lues dans sys.partitions (tas ou index cluster), sans droit particulier.
        let sql = format!(
            "SELECT CONVERT(varchar(19), MAX(STATS_DATE(s.object_id, s.stats_id)), 120),
                    (SELECT CAST(SUM(p.rows) AS varchar(20)) FROM sys.partitions p
                      WHERE p.object_id = {OBJECT_ID} AND p.index_id IN (0, 1))
             FROM sys.stats s WHERE s.object_id = {OBJECT_ID}"
        );
        let rows = self.rows(&sql, &[&schema, &table]).await?;
        Ok(rows.first().map(|r| {
            let at = |i: usize| r.try_get::<&str, _>(i).ok().flatten().map(String::from);
            TableStats {
                analyzed: at(0),
                rows: at(1).and_then(|v| v.parse().ok()),
                ..TableStats::default()
            }
        }))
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
        // Opérations par FOR XML PATH (STRING_AGG n'existe qu'à partir de SQL Server 2017).
        let sql = format!(
            "SELECT t.name, t.is_disabled, t.is_instead_of_trigger, OBJECT_DEFINITION(t.object_id),
                    CAST(STUFF((SELECT ',' + e.type_desc FROM sys.trigger_events e
                                WHERE e.object_id = t.object_id FOR XML PATH('')), 1, 1, '')
                         AS nvarchar(200))
             FROM sys.triggers t WHERE t.parent_id = {OBJECT_ID} ORDER BY t.name"
        );
        let rows = self.rows(&sql, &[&schema, &table]).await?;
        Ok(rows
            .iter()
            .map(|r| {
                let text = |i: usize| r.try_get::<&str, _>(i).ok().flatten().map(str::to_string);
                let flag = |i: usize| r.try_get::<bool, _>(i).ok().flatten().unwrap_or(false);
                TriggerInfo {
                    name: text(0).unwrap_or_default(),
                    timing: Some(if flag(2) {
                        TriggerTiming::InsteadOf
                    } else {
                        TriggerTiming::After
                    }),
                    events: super::trigger_events(&text(4).unwrap_or_default()),
                    for_each_row: false,
                    enabled: !flag(1),
                    definition: text(3).map(|d| format!("{}\nGO\n", d.trim_end())),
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
        const IN_SCHEMA: &str =
            "IN (SELECT t.object_id FROM sys.tables t WHERE t.schema_id = SCHEMA_ID(@P1))";
        let text = |r: &tiberius::Row, i: usize| {
            r.try_get::<&str, _>(i)
                .ok()
                .flatten()
                .unwrap_or_default()
                .to_string()
        };
        let sql = format!(
            "SELECT OBJECT_NAME(i.object_id), i.name, c.name, i.is_unique,
                    i.is_unique_constraint, ic.is_descending_key
             FROM sys.indexes i
             JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
             JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
             WHERE i.object_id {IN_SCHEMA} AND i.name IS NOT NULL AND i.is_primary_key = 0
               AND ic.is_included_column = 0
             ORDER BY OBJECT_NAME(i.object_id), i.name, ic.key_ordinal"
        );
        let rows = self.rows(&sql, &[&schema]).await?;
        let indexes = super::by_table(rows.iter().map(|r| {
            let flag = |i| r.try_get::<bool, _>(i).ok().flatten().unwrap_or_default();
            let column = if flag(5) {
                format!("{} DESC", text(r, 2))
            } else {
                text(r, 2)
            };
            (text(r, 0), (text(r, 1), column, flag(3), flag(4)))
        }));
        let sql = format!(
            "SELECT OBJECT_NAME(f.parent_object_id), f.name, c.name,
                    OBJECT_SCHEMA_NAME(f.referenced_object_id),
                    OBJECT_NAME(f.referenced_object_id), rc.name,
                    f.delete_referential_action_desc, f.update_referential_action_desc
             FROM sys.foreign_keys f
             JOIN sys.foreign_key_columns fc ON fc.constraint_object_id = f.object_id
             JOIN sys.columns c ON c.object_id = fc.parent_object_id
               AND c.column_id = fc.parent_column_id
             JOIN sys.columns rc ON rc.object_id = fc.referenced_object_id
               AND rc.column_id = fc.referenced_column_id
             WHERE f.parent_object_id {IN_SCHEMA}
             ORDER BY OBJECT_NAME(f.parent_object_id), f.name, fc.constraint_column_id"
        );
        let rows = self.rows(&sql, &[&schema]).await?;
        let keys = super::by_table(
            rows.iter()
                .map(|r| (text(r, 0), std::array::from_fn(|i| text(r, i + 1)))),
        );
        let sql = format!(
            "SELECT OBJECT_NAME(k.parent_object_id), k.name, k.definition
             FROM sys.check_constraints k
             WHERE k.parent_object_id {IN_SCHEMA}
             ORDER BY OBJECT_NAME(k.parent_object_id), k.name"
        );
        let rows = self.rows(&sql, &[&schema]).await?;
        let checks = super::by_table(rows.iter().map(|r| {
            (
                text(r, 0),
                CheckInfo {
                    name: text(r, 1),
                    expression: text(r, 2),
                },
            )
        }));
        Ok(super::designs(tables, indexes, keys, checks))
    }

    async fn schema_sources(&mut self, objects: &[DbObject]) -> Result<Vec<Option<String>>> {
        // Modules (vues, procédures, fonctions, déclencheurs) d'un schéma en une requête, au
        // même format que `source` ; le reste (tables…) objet par objet.
        let mut texts: HashMap<(String, String), String> = HashMap::new();
        let schemas: HashSet<&str> = objects
            .iter()
            .filter(|o| o.kind != ObjectKind::Table)
            .map(|o| o.schema.as_str())
            .collect();
        for schema in schemas {
            let rows = self
                .rows(
                    "SELECT o.name, m.definition FROM sys.sql_modules m
                     JOIN sys.objects o ON o.object_id = m.object_id
                     WHERE o.schema_id = SCHEMA_ID(@P1)",
                    &[&schema],
                )
                .await?;
            for r in rows {
                if let (Some(name), Some(text)) = (
                    r.try_get::<&str, _>(0).ok().flatten(),
                    r.try_get::<&str, _>(1).ok().flatten(),
                ) {
                    texts.insert(
                        (schema.to_string(), name.to_string()),
                        format!("{}\nGO\n", text.trim_end()),
                    );
                }
            }
        }
        let mut out = Vec::with_capacity(objects.len());
        for object in objects {
            // Hors modules, seule une table a une définition (reconstituée par `source`).
            match texts.remove(&(object.schema.clone(), object.name.clone())) {
                Some(text) => out.push(Some(text)),
                None if object.kind == ObjectKind::Table => {
                    out.push(self.source(object).await.ok())
                }
                None => out.push(None),
            }
        }
        Ok(out)
    }

    async fn relations(&mut self, schema: &str) -> Result<Vec<Relation>> {
        let rows = self
            .rows(
                "SELECT fk.name, s.name, t.name, c.name, rs.name, rt.name, rc.name
                 FROM sys.foreign_keys fk
                 JOIN sys.foreign_key_columns fkc ON fkc.constraint_object_id = fk.object_id
                 JOIN sys.tables t ON t.object_id = fk.parent_object_id
                 JOIN sys.schemas s ON s.schema_id = t.schema_id
                 JOIN sys.columns c ON c.object_id = fkc.parent_object_id
                   AND c.column_id = fkc.parent_column_id
                 JOIN sys.tables rt ON rt.object_id = fk.referenced_object_id
                 JOIN sys.schemas rs ON rs.schema_id = rt.schema_id
                 JOIN sys.columns rc ON rc.object_id = fkc.referenced_object_id
                   AND rc.column_id = fkc.referenced_column_id
                 WHERE s.name = @P1
                 ORDER BY t.name, fk.name, fkc.constraint_column_id",
                &[&schema],
            )
            .await?;
        Ok(super::group_relations(rows.iter().map(|r| {
            std::array::from_fn(|i| {
                r.try_get::<&str, _>(i)
                    .ok()
                    .flatten()
                    .unwrap_or_default()
                    .to_string()
            })
        })))
    }

    async fn routine_columns(&mut self, object: &DbObject) -> Result<Vec<ColumnInfo>> {
        // Fonction table : ses colonnes sont dans sys.columns ; procédure : premier jeu de
        // résultats décrit par le serveur (vide si la procédure n'en renvoie pas, ou si le
        // serveur ne sait pas le décrire, table temporaire par exemple).
        if object.kind == ObjectKind::Function {
            return self.columns(&object.schema, &object.name).await;
        }
        let rows = self
            .rows(
                "SELECT name, system_type_name, is_nullable
                 FROM sys.dm_exec_describe_first_result_set_for_object(
                   OBJECT_ID(QUOTENAME(@P1) + '.' + QUOTENAME(@P2)), 0)
                 WHERE error_number IS NULL AND name IS NOT NULL AND is_hidden = 0
                 ORDER BY column_ordinal",
                &[&object.schema.as_str(), &object.name.as_str()],
            )
            .await
            .unwrap_or_default();
        Ok(rows
            .iter()
            .map(|r| ColumnInfo {
                name: r
                    .try_get::<&str, _>(0)
                    .ok()
                    .flatten()
                    .unwrap_or_default()
                    .into(),
                data_type: r
                    .try_get::<&str, _>(1)
                    .ok()
                    .flatten()
                    .unwrap_or_default()
                    .into(),
                nullable: r.try_get::<bool, _>(2).ok().flatten().unwrap_or(true),
                ..Default::default()
            })
            .collect())
    }

    async fn parameters(&mut self, object: &DbObject) -> Result<Vec<RoutineParameter>> {
        let rows = self
            .rows(
                "SELECT p.name, TYPE_NAME(p.user_type_id) + CASE
                   WHEN TYPE_NAME(p.user_type_id) IN ('varchar', 'char', 'varbinary', 'binary') THEN
                     '(' + CASE WHEN p.max_length = -1 THEN 'max'
                                ELSE CAST(p.max_length AS varchar(10)) END + ')'
                   WHEN TYPE_NAME(p.user_type_id) IN ('nvarchar', 'nchar') THEN
                     '(' + CASE WHEN p.max_length = -1 THEN 'max'
                                ELSE CAST(p.max_length / 2 AS varchar(10)) END + ')'
                   WHEN TYPE_NAME(p.user_type_id) IN ('decimal', 'numeric') THEN
                     '(' + CAST(p.precision AS varchar(5)) + ',' + CAST(p.scale AS varchar(5)) + ')'
                   ELSE '' END,
                   CAST(p.is_output AS int), p.parameter_id
                 FROM sys.parameters p
                 WHERE p.object_id = OBJECT_ID(QUOTENAME(@P1) + '.' + QUOTENAME(@P2))
                 ORDER BY p.parameter_id",
                &[&object.schema.as_str(), &object.name.as_str()],
            )
            .await?;
        Ok(rows
            .iter()
            .map(|r| {
                let id = r.try_get::<i32, _>(3).ok().flatten().unwrap_or_default();
                RoutineParameter {
                    name: r
                        .try_get::<&str, _>(0)
                        .ok()
                        .flatten()
                        .unwrap_or_default()
                        .to_string(),
                    data_type: r
                        .try_get::<&str, _>(1)
                        .ok()
                        .flatten()
                        .unwrap_or_default()
                        .to_string(),
                    mode: if id == 0 {
                        ParameterMode::Return
                    } else if r.try_get::<i32, _>(2).ok().flatten() == Some(1) {
                        // OUTPUT : en entrée et en sortie.
                        ParameterMode::InOut
                    } else {
                        ParameterMode::In
                    },
                }
            })
            .collect())
    }

    async fn source(&mut self, object: &DbObject) -> Result<String> {
        let (schema, name) = (object.schema.as_str(), object.name.as_str());
        if object.kind == ObjectKind::Table {
            let columns = self.columns(schema, name).await?;
            if columns.is_empty() {
                return Err(err!(ObjectNotFound).subject(name));
            }
            return Ok(super::table_ddl(&format!("[{schema}].[{name}]"), &columns));
        }
        // Objets sans module SQL : définition reconstruite d'après le catalogue.
        let catalog = match object.kind {
            ObjectKind::Sequence => Some((SEQUENCE_DDL.to_string(), name)),
            ObjectKind::Synonym => Some((SYNONYM_DDL.to_string(), name)),
            ObjectKind::Type => Some((type_ddl(), name)),
            // Index : son nom n'est unique que dans sa table.
            ObjectKind::Index | ObjectKind::PrimaryKey => {
                let table = object
                    .parent
                    .as_deref()
                    .ok_or_else(|| err!(ObjectNotFound).subject(name))?;
                Some((index_ddl(), table))
            }
            _ => None,
        };
        if let Some((sql, target)) = catalog {
            let rows = self.rows(&sql, &[&schema, &target, &name]).await?;
            return rows
                .first()
                .and_then(|r| r.try_get::<&str, _>(0).ok().flatten())
                .map(|s| format!("{};\nGO\n", s.trim_end()))
                .ok_or_else(|| err!(ObjectNotFound).subject(name));
        }
        let sql = format!("SELECT OBJECT_DEFINITION({OBJECT_ID})");
        let rows = self.rows(&sql, &[&schema, &name]).await?;
        rows.first()
            .and_then(|r| r.try_get::<&str, _>(0).ok().flatten())
            .map(|s| format!("{}\nGO\n", s.trim_end()))
            .ok_or_else(|| err!(ObjectNotFound).subject(name))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lots_comptes() {
        assert!(counted_batch("UPDATE t SET a = 1"));
        assert!(counted_batch("/* a */ insert into #t values (1)"));
        for sql in [
            "SELECT 1",
            "EXEC dbo.p @a = 1",
            "DECLARE @n int; SELECT @n AS n;",
            "CREATE VIEW v AS SELECT 1 AS a",
            "CREATE TABLE #t (a int)",
            "ROLLBACK",
        ] {
            assert!(!counted_batch(sql), "{sql}");
        }
    }
}
