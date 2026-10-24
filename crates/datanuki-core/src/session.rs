//! Sessions ouvertes et jeux de résultats. Une session est une connexion à une base ; elle
//! exécute une instruction à la fois (verrou), mais peut être annulée pendant ce temps. Les
//! résultats restent dans le moteur : l'interface en lit des pages et les exporte.

use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Instant;

use crate::driver::{self, Canceller, Driver};
use crate::export;
use crate::plan::Plan;
use crate::types::*;
use crate::{err, Result};

/// Lignes envoyées avec le résultat : la suite est lue page par page.
pub const FIRST_PAGE: usize = 200;

struct Session {
    provider: Provider,
    driver: tokio::sync::Mutex<Box<dyn Driver>>,
    canceller: Option<Arc<dyn Canceller>>,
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
        let server = driver.server_info().await?;
        let session_id = uuid::Uuid::new_v4().to_string();
        let session = Session {
            provider: config.provider,
            canceller: driver.canceller(),
            driver: tokio::sync::Mutex::new(driver),
        };
        lock(&self.sessions).insert(session_id.clone(), Arc::new(session));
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
        let result = session
            .driver
            .lock()
            .await
            .execute_binds(sql, max_rows.max(1), binds)
            .await?;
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
        driver.set_auto_commit(on).await
    }

    /// Transaction ouverte dans la session (modifications à valider ou annuler).
    pub async fn in_transaction(&self, session_id: &str) -> Result<bool> {
        let session = self.session(session_id)?;
        let mut driver = session.driver.lock().await;
        driver.in_transaction().await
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
        let mut driver = session.driver.lock().await;
        driver.schemas().await
    }

    pub async fn objects(
        &self,
        session_id: &str,
        schema: &str,
        kind: ObjectKind,
    ) -> Result<Vec<DbObject>> {
        let session = self.session(session_id)?;
        let mut driver = session.driver.lock().await;
        driver.objects(schema, kind).await
    }

    pub async fn columns(
        &self,
        session_id: &str,
        schema: &str,
        table: &str,
    ) -> Result<Vec<ColumnInfo>> {
        let session = self.session(session_id)?;
        let mut driver = session.driver.lock().await;
        driver.columns(schema, table).await
    }

    pub async fn table_objects(
        &self,
        session_id: &str,
        schema: &str,
        table: &str,
        kind: ObjectKind,
    ) -> Result<Vec<DbObject>> {
        let session = self.session(session_id)?;
        let mut driver = session.driver.lock().await;
        driver.table_objects(schema, table, kind).await
    }

    pub async fn completion(&self, session_id: &str, schema: &str) -> Result<Vec<TableColumns>> {
        let session = self.session(session_id)?;
        let mut driver = session.driver.lock().await;
        driver.completion(schema).await
    }

    pub async fn source(&self, session_id: &str, object: &DbObject) -> Result<String> {
        let session = self.session(session_id)?;
        let mut driver = session.driver.lock().await;
        driver.source(object).await
    }

    pub async fn schema_columns(
        &self,
        session_id: &str,
        schema: &str,
    ) -> Result<Vec<TableColumnInfo>> {
        let session = self.session(session_id)?;
        let mut driver = session.driver.lock().await;
        driver.schema_columns(schema).await
    }

    pub async fn relations(&self, session_id: &str, schema: &str) -> Result<Vec<Relation>> {
        let session = self.session(session_id)?;
        let mut driver = session.driver.lock().await;
        driver.relations(schema).await
    }

    pub async fn table_design(
        &self,
        session_id: &str,
        schema: &str,
        table: &str,
    ) -> Result<TableDesign> {
        let session = self.session(session_id)?;
        let mut driver = session.driver.lock().await;
        driver.table_design(schema, table).await
    }

    pub async fn routine_columns(
        &self,
        session_id: &str,
        object: &DbObject,
    ) -> Result<Vec<ColumnInfo>> {
        let session = self.session(session_id)?;
        let mut driver = session.driver.lock().await;
        driver.routine_columns(object).await
    }

    pub async fn parameters(
        &self,
        session_id: &str,
        object: &DbObject,
    ) -> Result<Vec<RoutineParameter>> {
        let session = self.session(session_id)?;
        let mut driver = session.driver.lock().await;
        driver.parameters(object).await
    }
}

/// Teste une connexion sans l'enregistrer : version du serveur.
pub async fn test_connection(
    config: &ConnectionConfig,
    password: Option<&str>,
) -> Result<ServerInfo> {
    let mut driver = driver::connect(config, password).await?;
    driver.server_info().await
}
