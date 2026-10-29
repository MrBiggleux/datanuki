//! Sessions ouvertes et jeux de résultats. Une session est une connexion à une base ; elle
//! exécute une instruction à la fois (verrou), mais peut être annulée pendant ce temps. Le
//! catalogue (arborescence, auto-complétion, structure pour l'IA) est lu sur des connexions à
//! part, jusqu'à `CATALOG_CONNECTIONS` en parallèle, ouvertes à la demande : il n'attend ni
//! les requêtes de la feuille, ni les autres lectures. Les résultats restent dans le moteur :
//! l'interface en lit des pages et les exporte.

use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;

use crate::compare::{self, DataDiff, DataRequest, SchemaSnapshot, SnapshotOptions, SnapshotStep};
use crate::driver::{self, Canceller, Driver};
use crate::export;
use crate::import;
use crate::plan::Plan;
use crate::types::*;
use crate::{err, Result};

/// Attente au plus de la réponse à « transaction ouverte ? » (`Sessions::in_transaction`).
pub const TRANSACTION_CHECK: std::time::Duration = std::time::Duration::from_secs(4);

/// Lignes envoyées avec le résultat : la suite est lue page par page.
pub const FIRST_PAGE: usize = 200;

/// Connexions de lecture du catalogue au plus par session, en plus de celle de la feuille.
const CATALOG_CONNECTIONS: usize = 3;

struct Session {
    provider: Provider,
    driver: tokio::sync::Mutex<Box<dyn Driver>>,
    canceller: Option<Arc<dyn Canceller>>,
    /// Lecture du catalogue sur des connexions à part (bases réseau ; `None` : SQLite et
    /// DuckDB, locales et rapides, lues par la connexion de la feuille).
    catalog: Option<Catalog>,
    /// Validation manuelle : une table créée et pas encore validée ne se voit que de la
    /// connexion de la feuille (PostgreSQL, SQL Server : DDL dans la transaction).
    manual: AtomicBool,
    /// Schéma courant choisi pour la connexion (marqué « par défaut » dans la liste).
    default_schema: Option<String>,
    /// Schéma choisi depuis la feuille (USE, SET search_path…) : les connexions de lecture
    /// ne le voient pas, il est relu sur celle de la feuille.
    switched: Mutex<Option<String>>,
}

/// L'instruction change-t-elle le schéma courant de la session ?
fn switches_schema(sql: &str) -> bool {
    let words = driver::leading_words(sql, 4);
    let words: Vec<&str> = words.iter().map(String::as_str).collect();
    match words[..] {
        ["use", ..] | ["set", "search_path" | "schema", ..] => true,
        ["alter", "session", "set", word, ..] => word.starts_with("current_schema"),
        _ => false,
    }
}

/// Connexions de lecture du catalogue d'une session.
struct Catalog {
    /// De quoi en ouvrir une de plus (mot de passe gardé en mémoire le temps de la session,
    /// comme par le pilote de la connexion principale).
    config: ConnectionConfig,
    password: Option<String>,
    idle: Mutex<Vec<Box<dyn Driver>>>,
    slots: tokio::sync::Semaphore,
    /// Connexion de plus refusée (nombre de sessions limité par le serveur…) : catalogue lu
    /// par la connexion de la feuille.
    refused: AtomicBool,
}

/// Connexion prêtée pour lire le catalogue, rendue à la fin (sauf si elle a échoué).
enum Reader<'s> {
    Main(tokio::sync::MutexGuard<'s, Box<dyn Driver>>),
    Pooled {
        driver: Option<Box<dyn Driver>>,
        catalog: &'s Catalog,
        _slot: tokio::sync::SemaphorePermit<'s>,
        broken: bool,
    },
}

impl Reader<'_> {
    fn driver(&mut self) -> &mut dyn Driver {
        match self {
            Reader::Main(guard) => guard.as_mut(),
            Reader::Pooled { driver, .. } => driver.as_mut().expect("rendue à la fin").as_mut(),
        }
    }

    /// Résultat d'une lecture : une connexion de lecture en échec n'est pas réutilisée (une
    /// nouvelle est ouverte à la lecture suivante).
    fn done<T>(mut self, result: Result<T>) -> Result<T> {
        if result.is_err() {
            if let Reader::Pooled { broken, .. } = &mut self {
                *broken = true;
            }
        }
        result
    }
}

impl Drop for Reader<'_> {
    fn drop(&mut self) {
        if let Reader::Pooled {
            driver,
            catalog,
            broken: false,
            ..
        } = self
        {
            if let Some(driver) = driver.take() {
                lock(&catalog.idle).push(driver);
            }
        }
    }
}

impl Catalog {
    async fn connect(&self) -> Result<Box<dyn Driver>> {
        driver::connect(&self.config, self.password.as_deref()).await
    }
}

impl Session {
    /// Connexion pour lire le catalogue : une connexion de lecture libre, ouverte au besoin ;
    /// celle de la feuille pour une base locale, ou si le serveur en refuse une de plus.
    async fn reader(&self) -> Reader<'_> {
        let Some(catalog) = &self.catalog else {
            return Reader::Main(self.driver.lock().await);
        };
        // Oracle, MySQL et MariaDB valident d'eux-mêmes le DDL : rien d'invisible ailleurs.
        let transactional_ddl = matches!(self.provider, Provider::Postgres | Provider::SqlServer);
        if transactional_ddl && self.manual.load(Ordering::Relaxed) {
            return Reader::Main(self.driver.lock().await);
        }
        if !catalog.refused.load(Ordering::Relaxed) {
            let slot = catalog.slots.acquire().await.expect("jamais fermé");
            let idle = lock(&catalog.idle).pop();
            let driver = match idle {
                Some(driver) => Some(driver),
                None => match catalog.connect().await {
                    Ok(driver) => Some(driver),
                    Err(_) => {
                        catalog.refused.store(true, Ordering::Relaxed);
                        None
                    }
                },
            };
            if let Some(driver) = driver {
                return Reader::Pooled {
                    driver: Some(driver),
                    catalog,
                    _slot: slot,
                    broken: false,
                };
            }
        }
        Reader::Main(self.driver.lock().await)
    }
}

struct StoredResult {
    session_id: String,
    columns: Vec<ColumnMeta>,
    rows: Vec<Row>,
}

#[derive(Default)]
pub struct Sessions {
    sessions: Mutex<HashMap<String, Arc<Session>>>,
    results: Mutex<HashMap<String, Arc<StoredResult>>>,
}

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    // Un fil qui a paniqué en tenant le verrou ne doit pas bloquer les autres sessions.
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

impl Sessions {
    pub fn new() -> Self {
        Self::default()
    }

    fn session(&self, id: &str) -> Result<Arc<Session>> {
        lock(&self.sessions)
            .get(id)
            .cloned()
            .ok_or_else(|| err!(SessionNotFound).subject(id))
    }

    fn result(&self, id: &str) -> Result<Arc<StoredResult>> {
        lock(&self.results)
            .get(id)
            .cloned()
            .ok_or_else(|| err!(ResultNotFound).subject(id))
    }

    pub async fn open(
        &self,
        config: &ConnectionConfig,
        password: Option<&str>,
    ) -> Result<SessionInfo> {
        let mut driver = driver::connect(config, password).await?;
        let mut server = driver.server_info().await?;
        // Schéma choisi pour la connexion : courant pour l'onglet, même là où la base n'a pas
        // de schéma de session (SQL Server).
        let default_schema = config.default_schema().map(str::to_string);
        if let Some(schema) = &default_schema {
            // Oracle, PostgreSQL : déjà le schéma de la session ; ailleurs, son nom exact.
            if !server.default_schema.eq_ignore_ascii_case(schema) {
                server.default_schema = matching_schema(driver.schemas().await?, schema);
            }
        }
        let session_id = uuid::Uuid::new_v4().to_string();
        let local = matches!(config.provider, Provider::Sqlite | Provider::Duckdb);
        let session = Arc::new(Session {
            provider: config.provider,
            canceller: driver.canceller(),
            driver: tokio::sync::Mutex::new(driver),
            catalog: (!local).then(|| Catalog {
                config: config.clone(),
                password: password.map(str::to_string),
                idle: Mutex::new(Vec::new()),
                slots: tokio::sync::Semaphore::new(CATALOG_CONNECTIONS),
                refused: AtomicBool::new(false),
            }),
            manual: AtomicBool::new(false),
            default_schema: default_schema.map(|_| server.default_schema.clone()),
            switched: Mutex::new(None),
        });
        lock(&self.sessions).insert(session_id.clone(), session.clone());
        // Première connexion de lecture ouverte tout de suite, en arrière-plan : l'arborescence
        // et l'auto-complétion qui suivent la trouvent prête.
        if session.catalog.is_some() {
            tokio::spawn(async move {
                drop(session.reader().await);
            });
        }
        Ok(SessionInfo {
            session_id,
            provider: config.provider,
            server,
        })
    }

    /// Ferme la session et libère ses résultats.
    pub fn close(&self, session_id: &str) {
        lock(&self.sessions).remove(session_id);
        lock(&self.results).retain(|_, r| r.session_id != session_id);
    }

    pub fn provider(&self, session_id: &str) -> Result<Provider> {
        Ok(self.session(session_id)?.provider)
    }

    pub async fn execute(
        &self,
        session_id: &str,
        sql: &str,
        max_rows: usize,
    ) -> Result<ExecOutcome> {
        self.execute_binds(session_id, sql, max_rows, &[]).await
    }

    /// `execute` avec des variables de liaison (VARIABLE de SQL*Plus, Oracle) : leurs
    /// valeurs après l'instruction, et le jeu de résultats d'un curseur ouvert, gardé comme
    /// les autres.
    pub async fn execute_binds(
        &self,
        session_id: &str,
        sql: &str,
        max_rows: usize,
        binds: &[BindVariable],
    ) -> Result<ExecOutcome> {
        let session = self.session(session_id)?;
        let started = Instant::now();
        let result = {
            let mut driver = session.driver.lock().await;
            let result = driver.execute_binds(sql, max_rows.max(1), binds).await?;
            if session.catalog.is_some() && switches_schema(sql) {
                if let Ok(server) = driver.server_info().await {
                    *lock(&session.switched) = Some(server.default_schema);
                }
            }
            result
        };
        let elapsed_ms = started.elapsed().as_secs_f64() * 1000.0;
        let binds = result
            .binds
            .into_iter()
            .map(|bound| BindOutcome {
                name: bound.name,
                value: bound.value,
                cursor: bound.cursor.map(|set| {
                    Box::new(self.outcome(session_id, set.columns, set.rows, set.truncated, 0.0))
                }),
            })
            .collect();
        let more = result
            .more
            .into_iter()
            .map(|set| ExecOutcome {
                messages: Vec::new(),
                affected: None,
                ..self.outcome(session_id, set.columns, set.rows, set.truncated, elapsed_ms)
            })
            .collect();
        Ok(ExecOutcome {
            affected: result.affected,
            messages: result.messages,
            more,
            binds,
            ..self.outcome(
                session_id,
                result.columns,
                result.rows,
                result.truncated,
                elapsed_ms,
            )
        })
    }

    /// Jeu de résultats gardé par le moteur (s'il a des colonnes) et sa première page.
    fn outcome(
        &self,
        session_id: &str,
        columns: Vec<ColumnMeta>,
        rows: Vec<Row>,
        truncated: bool,
        elapsed_ms: f64,
    ) -> ExecOutcome {
        let row_count = rows.len();
        let first_rows = rows.iter().take(FIRST_PAGE).cloned().collect();
        let result_id = (!columns.is_empty()).then(|| {
            let id = uuid::Uuid::new_v4().to_string();
            let stored = StoredResult {
                session_id: session_id.to_string(),
                columns: columns.clone(),
                rows,
            };
            lock(&self.results).insert(id.clone(), Arc::new(stored));
            id
        });
        ExecOutcome {
            result_id,
            columns,
            first_rows,
            row_count,
            truncated,
            affected: None,
            messages: Vec::new(),
            elapsed_ms,
            more: Vec::new(),
            binds: Vec::new(),
        }
    }

    /// Lignes `offset..offset + limit` d'un résultat.
    pub fn page(&self, result_id: &str, offset: usize, limit: usize) -> Result<Vec<Row>> {
        let result = self.result(result_id)?;
        Ok(result
            .rows
            .iter()
            .skip(offset)
            .take(limit)
            .cloned()
            .collect())
    }

    /// Garde un résultat sous un autre identifiant (comparaison « avant / après ») : il
    /// survit à la réexécution de sa requête, qui libère l'original.
    pub fn retain_result(&self, result_id: &str) -> Result<String> {
        let result = self.result(result_id)?;
        let id = uuid::Uuid::new_v4().to_string();
        lock(&self.results).insert(id.clone(), result);
        Ok(id)
    }

    /// Compare deux résultats déjà lus (lignes rapprochées par `key`), hors du fil appelant.
    pub async fn compare_results(
        &self,
        result_a: &str,
        result_b: &str,
        key: Vec<String>,
        max_differences: usize,
    ) -> Result<compare::ResultDiff> {
        let a = self.result(result_a)?;
        let b = self.result(result_b)?;
        tokio::task::spawn_blocking(move || {
            compare::compare_result_rows(
                (&a.columns, &a.rows),
                (&b.columns, &b.rows),
                &key,
                max_differences,
            )
        })
        .await
        .map_err(|e| err!(Task).detail(e))
    }

    pub fn release(&self, result_id: &str) {
        lock(&self.results).remove(result_id);
    }

    pub fn export(&self, result_id: &str, path: &Path, options: &ExportOptions) -> Result<usize> {
        let result = self.result(result_id)?;
        export::write(path, &result.columns, &result.rows, options)?;
        Ok(result.rows.len())
    }

    pub async fn cancel(&self, session_id: &str) -> Result<()> {
        let session = self.session(session_id)?;
        match &session.canceller {
            Some(canceller) => canceller.cancel().await,
            None => Err(err!(CancelUnsupported)),
        }
    }

    pub async fn explain(&self, session_id: &str, sql: &str, analyze: bool) -> Result<Plan> {
        let session = self.session(session_id)?;
        let mut driver = session.driver.lock().await;
        driver.explain(sql, analyze).await
    }

    /// Validation automatique (par défaut) ou manuelle des instructions de la session.
    pub async fn set_auto_commit(&self, session_id: &str, on: bool) -> Result<()> {
        let session = self.session(session_id)?;
        let mut driver = session.driver.lock().await;
        driver.set_auto_commit(on).await?;
        session.manual.store(!on, Ordering::Relaxed);
        Ok(())
    }

    /// Transaction ouverte dans la session (modifications à valider ou annuler).
    /// Transaction ouverte ? Réponse attendue au plus `TRANSACTION_CHECK` : une connexion
    /// morte sans avoir été fermée (pare-feu qui coupe une connexion inactive) ferait
    /// attendre la fin du délai TCP, ou une requête en cours garderait la connexion ; la
    /// fermeture de l'application en dépend, elle ne doit jamais rester bloquée.
    pub async fn in_transaction(&self, session_id: &str) -> Result<bool> {
        let session = self.session(session_id)?;
        let check = async {
            let mut driver = session.driver.lock().await;
            driver.in_transaction().await
        };
        tokio::time::timeout(TRANSACTION_CHECK, check)
            .await
            .map_err(|_| err!(ConnectionLost).subject(session_id))?
    }

    pub async fn commit(&self, session_id: &str) -> Result<()> {
        let session = self.session(session_id)?;
        let mut driver = session.driver.lock().await;
        driver.commit().await
    }

    pub async fn rollback(&self, session_id: &str) -> Result<()> {
        let session = self.session(session_id)?;
        let mut driver = session.driver.lock().await;
        driver.rollback().await
    }

    pub async fn schemas(&self, session_id: &str) -> Result<Vec<SchemaInfo>> {
        let session = self.session(session_id)?;
        let mut reader = session.reader().await;
        let result = reader.driver().schemas().await;
        let mut schemas = reader.done(result)?;
        let switched = lock(&session.switched).clone();
        if let Some(current) = switched.as_ref().or(session.default_schema.as_ref()) {
            for schema in &mut schemas {
                schema.is_default = &schema.name == current;
            }
        }
        Ok(schemas)
    }

    pub async fn objects(
        &self,
        session_id: &str,
        schema: &str,
        kind: ObjectKind,
    ) -> Result<Vec<DbObject>> {
        let session = self.session(session_id)?;
        let mut reader = session.reader().await;
        let result = reader.driver().objects(schema, kind).await;
        reader.done(result)
    }

    pub async fn columns(
        &self,
        session_id: &str,
        schema: &str,
        table: &str,
    ) -> Result<Vec<ColumnInfo>> {
        let session = self.session(session_id)?;
        let mut reader = session.reader().await;
        let result = reader.driver().columns(schema, table).await;
        reader.done(result)
    }

    pub async fn table_objects(
        &self,
        session_id: &str,
        schema: &str,
        table: &str,
        kind: ObjectKind,
    ) -> Result<Vec<DbObject>> {
        let session = self.session(session_id)?;
        let mut reader = session.reader().await;
        let result = reader.driver().table_objects(schema, table, kind).await;
        reader.done(result)
    }

    pub async fn completion(&self, session_id: &str, schema: &str) -> Result<Vec<TableColumns>> {
        let session = self.session(session_id)?;
        let mut reader = session.reader().await;
        let result = reader.driver().completion(schema).await;
        reader.done(result)
    }

    pub async fn routines(&self, session_id: &str, schema: &str) -> Result<Vec<RoutineName>> {
        let session = self.session(session_id)?;
        let mut reader = session.reader().await;
        let result = reader.driver().routines(schema).await;
        reader.done(result)
    }

    pub async fn source(&self, session_id: &str, object: &DbObject) -> Result<String> {
        let session = self.session(session_id)?;
        let mut reader = session.reader().await;
        let result = reader.driver().source(object).await;
        reader.done(result)
    }

    pub async fn schema_columns(
        &self,
        session_id: &str,
        schema: &str,
    ) -> Result<Vec<TableColumnInfo>> {
        let session = self.session(session_id)?;
        let mut reader = session.reader().await;
        let result = reader.driver().schema_columns(schema).await;
        reader.done(result)
    }

    pub async fn relations(&self, session_id: &str, schema: &str) -> Result<Vec<Relation>> {
        let session = self.session(session_id)?;
        let mut reader = session.reader().await;
        let result = reader.driver().relations(schema).await;
        reader.done(result)
    }

    pub async fn table_design(
        &self,
        session_id: &str,
        schema: &str,
        table: &str,
    ) -> Result<TableDesign> {
        let session = self.session(session_id)?;
        let mut reader = session.reader().await;
        let result = reader.driver().table_design(schema, table).await;
        reader.done(result)
    }

    /// Commentaire d'une table, d'une vue ou d'une vue matérialisée.
    pub async fn comment(&self, session_id: &str, object: &DbObject) -> Result<Option<String>> {
        let session = self.session(session_id)?;
        let mut reader = session.reader().await;
        let result = reader.driver().comment(object).await;
        reader.done(result)
    }

    /// Dépendances d'un objet (connexion de catalogue).
    pub async fn dependencies(&self, session_id: &str, object: &DbObject) -> Result<Dependencies> {
        let session = self.session(session_id)?;
        let mut reader = session.reader().await;
        let result = reader.driver().dependencies(object).await;
        reader.done(result)
    }

    pub async fn routine_columns(
        &self,
        session_id: &str,
        object: &DbObject,
    ) -> Result<Vec<ColumnInfo>> {
        let session = self.session(session_id)?;
        let mut reader = session.reader().await;
        let result = reader.driver().routine_columns(object).await;
        reader.done(result)
    }

    /// Instantané d'un schéma (comparaison de schémas).
    pub async fn snapshot(
        &self,
        session_id: &str,
        schema: &str,
        options: &SnapshotOptions,
        cancel: &AtomicBool,
        step: &mut (dyn FnMut(SnapshotStep) + Send),
    ) -> Result<SchemaSnapshot> {
        let session = self.session(session_id)?;
        let mut reader = session.reader().await;
        let result = guarded(compare::snapshot(
            reader.driver(),
            schema,
            options,
            cancel,
            step,
        ))
        .await;
        reader.done(result)
    }

    /// Lignes d'une table rapprochées de celles d'une autre (deux sessions distinctes).
    pub async fn compare_data(
        &self,
        request: &DataRequest,
        cancel: &AtomicBool,
        progress: &mut (dyn FnMut(u64, u64) + Send),
    ) -> Result<DataDiff> {
        let a = self.session(&request.session_a)?;
        let b = self.session(&request.session_b)?;
        if Arc::ptr_eq(&a, &b) {
            return Err(err!(Unsupported).subject(&request.session_b));
        }
        let mut driver_a = a.driver.lock().await;
        let mut driver_b = b.driver.lock().await;
        guarded(compare::compare_rows(
            driver_a.as_mut(),
            driver_b.as_mut(),
            request,
            cancel,
            progress,
        ))
        .await
    }

    /// Sessions du serveur (panneau « Activité »), lues sur une connexion de catalogue.
    pub async fn activity(&self, session_id: &str) -> Result<Activity> {
        let session = self.session(session_id)?;
        let mut reader = session.reader().await;
        let result = reader.driver().activity().await;
        reader.done(result)
    }

    /// Arrête une session du serveur, ou seulement sa requête en cours.
    pub async fn end_session(
        &self,
        session_id: &str,
        kill_id: &str,
        query_only: bool,
    ) -> Result<()> {
        // Identifiant numérique (`sid,serial#` pour Oracle) : rien d'autre dans l'instruction.
        if kill_id.is_empty() || !kill_id.bytes().all(|b| b.is_ascii_digit() || b == b',') {
            return Err(err!(Unsupported).subject(kill_id));
        }
        let session = self.session(session_id)?;
        let mut reader = session.reader().await;
        let result = reader.driver().end_session(kill_id, query_only).await;
        reader.done(result)
    }

    /// Importe un fichier (CSV, classeur) dans une table, par lots, sur la connexion de la
    /// feuille : tout ou rien en validation automatique.
    pub async fn import_data(
        &self,
        request: &import::ImportRequest,
        cancel: &AtomicBool,
        progress: &mut (dyn FnMut(usize) + Send),
    ) -> Result<import::ImportResult> {
        let session = self.session(&request.session_id)?;
        let manual = session.manual.load(Ordering::Relaxed);
        let mut driver = session.driver.lock().await;
        guarded(import::import(
            driver.as_mut(),
            session.provider,
            manual,
            request,
            cancel,
            progress,
        ))
        .await
    }

    pub async fn parameters(
        &self,
        session_id: &str,
        object: &DbObject,
    ) -> Result<Vec<RoutineParameter>> {
        let session = self.session(session_id)?;
        let mut reader = session.reader().await;
        let result = reader.driver().parameters(object).await;
        reader.done(result)
    }
}

/// Une panique d'un pilote (valeur inattendue, bogue) pendant une longue lecture devient une
/// erreur : l'interface reçoit une réponse au lieu d'attendre indéfiniment (le journal garde
/// la panique).
async fn guarded<T>(work: impl std::future::Future<Output = Result<T>>) -> Result<T> {
    use futures_util::FutureExt;
    std::panic::AssertUnwindSafe(work)
        .catch_unwind()
        .await
        .unwrap_or_else(|panic| {
            let text = panic
                .downcast_ref::<&str>()
                .map(|s| s.to_string())
                .or_else(|| panic.downcast_ref::<String>().cloned())
                .unwrap_or_default();
            Err(err!(Task).detail(text))
        })
}

/// Nom exact du schéma choisi : `hr` saisi désigne `HR` s'il n'existe qu'en majuscules.
fn matching_schema(schemas: Vec<SchemaInfo>, wanted: &str) -> String {
    schemas
        .iter()
        .find(|s| s.name == wanted)
        .or_else(|| schemas.iter().find(|s| s.name.eq_ignore_ascii_case(wanted)))
        .map_or_else(|| wanted.to_string(), |s| s.name.clone())
}

/// Schémas d'une connexion pas encore enregistrée (fenêtre de connexion : choix du schéma
/// courant), lus sans appliquer celui déjà saisi.
pub async fn connection_schemas(
    config: &ConnectionConfig,
    password: Option<&str>,
) -> Result<Vec<SchemaInfo>> {
    let config = ConnectionConfig {
        schema: None,
        ..config.clone()
    };
    let mut driver = driver::connect(&config, password).await?;
    driver.schemas().await
}

/// Teste une connexion sans l'enregistrer : version du serveur.
pub async fn test_connection(
    config: &ConnectionConfig,
    password: Option<&str>,
) -> Result<ServerInfo> {
    let mut driver = driver::connect(config, password).await?;
    driver.server_info().await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn panique_rendue_en_erreur() {
        let error = guarded(async {
            if true {
                panic!("valeur inattendue");
            }
            Ok(())
        })
        .await
        .unwrap_err();
        assert_eq!(error.code, crate::ErrorCode::Task);
        assert_eq!(error.detail.as_deref(), Some("valeur inattendue"));
        assert_eq!(guarded(async { Ok(1) }).await.unwrap(), 1);
    }
}
