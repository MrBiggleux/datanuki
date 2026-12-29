//! Sessions ouvertes et jeux de résultats. Une session est une connexion à une base ; elle
//! exécute une instruction à la fois (verrou), mais peut être annulée pendant ce temps. Une
//! instruction lancée pendant qu'une autre occupe la connexion (deux feuilles du même
//! onglet) part sur une connexion de plus (`EXTRA_CONNECTIONS`), sauf en validation
//! manuelle où elle attend son tour ; chaque exécution nommée (`execute_run`) s'annule seule
//! (`cancel_run`), sans toucher aux autres. Le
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
use crate::copy;
use crate::documents::{self, Deferred, DocumentQuery};
use crate::driver::{self, Canceller, Driver};
use crate::export;
use crate::import;
use crate::masking::MaskMethod;
use crate::notifications::{ListenKind, ListenRequest, Notification, NotifyMessage};
use crate::plan::Plan;
use crate::subset;
use crate::types::*;
use crate::{drivers, err, Result};

/// Attente au plus de la réponse à « transaction ouverte ? » (`Sessions::in_transaction`).
pub const TRANSACTION_CHECK: std::time::Duration = std::time::Duration::from_secs(4);

/// Lignes envoyées avec le résultat : la suite est lue page par page.
pub const FIRST_PAGE: usize = 200;

/// Contenu binaire gardé au plus par résultat (visionneuse) ; au-delà, les valeurs suivantes
/// ne gardent que leur aperçu hexadécimal.
const BLOB_BUDGET: usize = 256 * 1024 * 1024;

/// Garde le contenu binaire des premières valeurs dans la limite de `BLOB_BUDGET`, l'aperçu
/// seul pour les autres ; `kept` : octets déjà gardés par le résultat.
fn retain_blobs(rows: &mut [Row], kept: &mut usize) {
    for value in rows.iter_mut().flatten() {
        if let Value::Bytes(bytes) = value {
            *kept += bytes.len();
            if *kept > BLOB_BUDGET {
                *value = Value::Text(crate::blob::blob_preview(bytes));
            }
        }
    }
}

/// Durée pendant laquelle une table reste connue de la lecture différée des documents.
const DOCUMENTS_KNOWN: std::time::Duration = std::time::Duration::from_secs(300);

/// Connexions de lecture du catalogue au plus par session, en plus de celle de la feuille et
/// de celle réservée à l'éditeur (`Catalog::editor`).
const CATALOG_CONNECTIONS: usize = 3;

/// Connexions de plus au plus par session pour exécuter pendant qu'une requête occupe celle
/// de la feuille ; au-delà, l'instruction attend son tour.
const EXTRA_CONNECTIONS: usize = 4;

/// Inactivité au-delà de laquelle une connexion de plus est fermée plutôt que réutilisée (un
/// pare-feu peut l'avoir coupée sans prévenir).
const EXTRA_IDLE: std::time::Duration = std::time::Duration::from_secs(300);

/// Exécution nommée par l'interface : en attente d'une connexion, commencée (de quoi
/// l'annuler), ou annulée avant d'avoir commencé.
enum RunState {
    Waiting,
    Started(Option<Arc<dyn Canceller>>),
    Cancelled,
}

struct Execution {
    state: Mutex<RunState>,
    /// Réveille l'exécution qui attend une connexion quand elle est annulée.
    abort: tokio::sync::Notify,
}

/// Table vue par la lecture différée des documents : quand, et sa clé primaire si elle sert.
type KnownTable = (Instant, Option<Vec<String>>);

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
    /// Exécutions nommées en cours ou en attente (`execute_run`).
    running: Mutex<HashMap<String, Arc<Execution>>>,
    /// Validation manuelle : la feuille a peut-être des modifications à valider (une
    /// instruction autre qu'une lecture depuis le dernier COMMIT / ROLLBACK). Sans elles, une
    /// lecture lancée pendant qu'une autre feuille occupe la connexion part sur une de plus.
    pending_changes: AtomicBool,
    /// Connexion en lecture seule (`ConnectionConfig::read_only`).
    read_only: bool,
    /// Masquage des données de la connexion (`masking.rs`) : appliqué à tout résultat.
    masker: Option<crate::masking::Masker>,
    /// Tables déjà lues par la lecture différée des documents, par leur écriture : clé primaire,
    /// ou `None` si la table n'a rien à différer. Oubliées après `DOCUMENTS_KNOWN`, et à chaque
    /// instruction qui n'est pas une lecture.
    documents: Mutex<HashMap<String, KnownTable>>,
    /// Lecture seule levée pour cette session (`Sessions::set_writable`) : la connexion de la
    /// feuille et les connexions de plus ouvertes ensuite acceptent les modifications.
    writable: AtomicBool,
    /// Curseurs ouverts pour lire la suite d'un résultat limité, par identifiant de résultat.
    cursors: Mutex<HashMap<String, OpenCursor>>,
}

/// Curseur gardé ouvert (`Driver::execute_paged`).
#[derive(Clone, Copy)]
struct OpenCursor {
    id: CursorId,
    /// Sur la connexion de la feuille, sinon sur une de plus.
    main: bool,
    used: Instant,
}

/// L'instruction ne fait-elle que lire ? (SELECT sans FOR UPDATE, WITH sans modification,
/// SHOW, DESCRIBE.) Une lecture peut partir sur une connexion de plus en validation manuelle.
pub(crate) fn read_only(sql: &str) -> bool {
    let lower = sql.to_ascii_lowercase();
    let writes = |text: &str| {
        text.split(|c: char| !(c.is_alphanumeric() || c == '_'))
            .any(|w| matches!(w, "insert" | "update" | "delete" | "merge"))
    };
    match driver::leading_words(sql, 1).first().map(String::as_str) {
        Some("select") => !lower.contains(" for update"),
        Some("with") => !writes(&lower),
        Some("show" | "describe" | "desc") => true,
        _ => false,
    }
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
    /// Une connexion de plus réservée à l'éditeur (auto-complétion, clés étrangères,
    /// routines) : une arborescence longue à lire ou la structure pour l'IA ne la fait pas
    /// attendre.
    editor: tokio::sync::Semaphore,
    /// Connexion de plus refusée (nombre de sessions limité par le serveur…) : catalogue lu
    /// par la connexion de la feuille.
    refused: AtomicBool,
    /// Connexions de plus pour exécuter en parallèle, libres (avec leur dernier usage et le
    /// schéma choisi depuis la feuille quand elles ont été ouvertes).
    extra: Mutex<Vec<IdleExtra>>,
    extra_slots: tokio::sync::Semaphore,
}

/// Connexion de plus libre : dernier usage, schéma choisi depuis la feuille, lecture seule
/// levée quand elle a été ouverte, connexion.
type IdleExtra = (Instant, Option<String>, bool, Box<dyn Driver>);

/// Connexion prêtée pour une instruction : celle de la feuille, ou une de plus quand elle
/// est occupée (rendue à la fin, sauf si elle a échoué).
enum Worker<'s> {
    Main(tokio::sync::MutexGuard<'s, Box<dyn Driver>>),
    Extra {
        driver: Option<Box<dyn Driver>>,
        schema: Option<String>,
        writable: bool,
        catalog: &'s Catalog,
        _slot: tokio::sync::SemaphorePermit<'s>,
        broken: bool,
    },
}

impl Worker<'_> {
    fn driver(&mut self) -> &mut dyn Driver {
        match self {
            Worker::Main(guard) => guard.as_mut(),
            Worker::Extra { driver, .. } => driver.as_mut().expect("rendue à la fin").as_mut(),
        }
    }
}

impl Drop for Worker<'_> {
    fn drop(&mut self) {
        if let Worker::Extra {
            driver,
            schema,
            writable,
            catalog,
            broken: false,
            ..
        } = self
        {
            if let Some(driver) = driver.take() {
                lock(&catalog.extra).push((Instant::now(), schema.take(), *writable, driver));
            }
        }
    }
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

/// Exécution nommée, inscrite dans la session tant qu'elle dure.
struct Named<'s> {
    session: &'s Session,
    run: Option<(&'s str, Arc<Execution>)>,
}

impl Named<'_> {
    fn execution(&self) -> Option<&Execution> {
        self.run.as_ref().map(|(_, execution)| execution.as_ref())
    }
}

impl Drop for Named<'_> {
    fn drop(&mut self) {
        let Some((run, execution)) = &self.run else {
            return;
        };
        let mut running = lock(&self.session.running);
        // Le même nom repris par une exécution plus récente : la sienne reste.
        if running.get(*run).is_some_and(|e| Arc::ptr_eq(e, execution)) {
            running.remove(*run);
        }
    }
}

/// Exécution commencée sur `canceller`, sauf si elle a été annulée pendant l'attente.
fn begin(execution: Option<&Execution>, canceller: Option<Arc<dyn Canceller>>) -> Result<()> {
    if let Some(execution) = execution {
        let mut state = lock(&execution.state);
        if matches!(*state, RunState::Cancelled) {
            return Err(err!(Cancelled));
        }
        *state = RunState::Started(canceller);
    }
    Ok(())
}

impl Session {
    fn named<'s>(&'s self, run: Option<&'s str>) -> Named<'s> {
        let run = run.map(|run| {
            let execution = Arc::new(Execution {
                state: Mutex::new(RunState::Waiting),
                abort: tokio::sync::Notify::new(),
            });
            lock(&self.running).insert(run.to_string(), execution.clone());
            (run, execution)
        });
        Named { session: self, run }
    }

    /// Connexion de la feuille pour autre chose qu'une exécution : un curseur qui la gêne est
    /// fermé (`Driver::make_way`).
    async fn main(&self) -> tokio::sync::MutexGuard<'_, Box<dyn Driver>> {
        let mut driver = self.driver.lock().await;
        driver.make_way().await;
        driver
    }

    /// Connexion libre qui porte ce curseur, prêtée ; `None` : curseur fermé, ou connexion
    /// employée par une autre instruction.
    fn cursor_worker(&self, cursor: OpenCursor) -> Option<Worker<'_>> {
        if cursor.main {
            let guard = self.driver.try_lock().ok()?;
            return guard.has_cursor(cursor.id).then_some(Worker::Main(guard));
        }
        let catalog = self.catalog.as_ref()?;
        let slot = catalog.extra_slots.try_acquire().ok()?;
        let (_, schema, writable, driver) = {
            let mut idle = lock(&catalog.extra);
            let at = idle
                .iter()
                .position(|(.., driver)| driver.has_cursor(cursor.id))?;
            idle.remove(at)
        };
        Some(Worker::Extra {
            driver: Some(driver),
            schema,
            writable,
            catalog,
            _slot: slot,
            broken: false,
        })
    }

    /// Ferme les curseurs qui gardent des verrous dans la base (connexions occupées à part : leur
    /// instruction en cours l'a déjà fait).
    async fn release_locks(&self) {
        if lock(&self.cursors).is_empty() {
            return;
        }
        if let Ok(mut driver) = self.driver.try_lock() {
            driver.make_way().await;
        }
        if let Some(catalog) = &self.catalog {
            let mut idle = std::mem::take(&mut *lock(&catalog.extra));
            for (.., driver) in &mut idle {
                driver.make_way().await;
            }
            lock(&catalog.extra).append(&mut idle);
        }
    }

    /// Retient le curseur d'un résultat, fermé s'il ne sert plus (`Driver::cursor_idle`).
    fn keep_cursor(
        self: &Arc<Self>,
        result_id: &str,
        id: CursorId,
        main: bool,
        idle: std::time::Duration,
    ) {
        let used = Instant::now();
        lock(&self.cursors).insert(result_id.to_string(), OpenCursor { id, main, used });
        let (session, result_id) = (Arc::downgrade(self), result_id.to_string());
        tokio::spawn(async move {
            tokio::time::sleep(idle).await;
            let Some(session) = session.upgrade() else {
                return;
            };
            // Servi depuis : un autre délai court.
            let unused = lock(&session.cursors)
                .get(&result_id)
                .is_some_and(|c| c.used == used);
            if unused {
                session.close_cursor(&result_id).await;
            }
        });
    }

    async fn close_cursor(&self, result_id: &str) {
        let Some(cursor) = lock(&self.cursors).remove(result_id) else {
            return;
        };
        // Connexion occupée : elle en ferme un gênant d'elle-même, un autre part avec elle.
        if let Some(mut worker) = self.cursor_worker(cursor) {
            worker.driver().close_cursor(cursor.id).await;
        }
    }

    /// Connexion pour exécuter `sql` : celle de la feuille si elle est libre ; sinon une de
    /// plus (base réseau, validation automatique, instruction qui ne change pas le schéma de
    /// la session), ou celle de la feuille quand elle se libère.
    async fn worker(&self, sql: &str) -> Worker<'_> {
        if let Ok(guard) = self.driver.try_lock() {
            return Worker::Main(guard);
        }
        if let Some(worker) = self.extra_worker(sql).await {
            return worker;
        }
        Worker::Main(self.driver.lock().await)
    }

    async fn extra_worker(&self, sql: &str) -> Option<Worker<'_>> {
        let catalog = self.catalog.as_ref()?;
        // Validation manuelle : l'instruction appartient à la transaction de la feuille, sauf
        // une lecture quand rien n'attend d'être validé (elle verrait la même chose).
        let manual = self.manual.load(Ordering::Relaxed);
        let reason = if switches_schema(sql) {
            Some("instruction qui change le schéma de la session")
        } else if manual && self.pending_changes.load(Ordering::Relaxed) {
            Some("validation manuelle, modifications à valider")
        } else if manual && !read_only(sql) {
            Some("validation manuelle, instruction qui modifie")
        } else {
            None
        };
        if let Some(reason) = reason {
            log::info!("instruction en attente de la connexion de la feuille : {reason}");
            return None;
        }
        let Ok(slot) = catalog.extra_slots.try_acquire() else {
            log::info!(
                "instruction en attente : {EXTRA_CONNECTIONS} connexions de plus déjà occupées"
            );
            return None;
        };
        let schema = lock(&self.switched).clone();
        let writable = self.writable.load(Ordering::Relaxed);
        let reused = {
            let mut idle = lock(&catalog.extra);
            idle.retain(|(at, kept, open, _)| {
                at.elapsed() < EXTRA_IDLE && *kept == schema && *open == writable
            });
            idle.pop()
        };
        let driver = match reused {
            Some((_, _, _, driver)) => driver,
            None => {
                let opened = async {
                    let mut driver = catalog.connect().await?;
                    if let Some(schema) = &schema {
                        driver.use_schema(schema).await?;
                    }
                    // Lecture seule de la connexion levée pour la session : comme la feuille.
                    if self.read_only && writable {
                        driver.set_read_only(false).await?;
                    }
                    Ok::<_, crate::Error>(driver)
                };
                match opened.await {
                    Ok(driver) => driver,
                    Err(error) => {
                        // Le serveur refuse une session de plus (limite du compte…) :
                        // l'instruction attend la connexion de la feuille.
                        log::warn!(
                            "connexion de plus refusée, instruction en attente de celle de la feuille : {:?} {}",
                            error.code,
                            error.detail.as_deref().unwrap_or_default()
                        );
                        return None;
                    }
                }
            }
        };
        Some(Worker::Extra {
            driver: Some(driver),
            schema,
            writable,
            catalog,
            _slot: slot,
            broken: false,
        })
    }

    /// Exécute une instruction sur la connexion prêtée par `worker` ; durée mesurée à partir
    /// du moment où elle a commencé (attente d'une connexion non comptée).
    async fn run(
        &self,
        sql: &str,
        max_rows: usize,
        binds: &[BindVariable],
        execution: Option<&Execution>,
        paged: Option<Paged<'_>>,
    ) -> Result<Ran> {
        // Sur le tas : l'ouverture d'une connexion (tous les pilotes) ferait déborder la pile.
        let worker = Box::pin(self.worker(sql));
        let mut worker = match execution {
            Some(execution) => tokio::select! {
                worker = worker => worker,
                _ = execution.abort.notified() => return Err(err!(Cancelled)),
            },
            None => worker.await,
        };
        let main = matches!(worker, Worker::Main(_));
        let canceller = if main {
            self.canceller.clone()
        } else {
            worker.driver().canceller()
        };
        begin(execution, canceller)?;
        let started = Instant::now();
        let max_rows = max_rows.max(1);
        let driver = worker.driver();
        let result = match paged.filter(|_| binds.is_empty()) {
            Some(Paged {
                documents: Some(query),
            }) => Box::pin(self.run_documents(driver, sql, max_rows, query)).await,
            Some(_) => driver.execute_paged(sql, max_rows).await.map(whole),
            None => driver.execute_binds(sql, max_rows, binds).await.map(whole),
        };
        let cursor_idle = driver.cursor_idle();
        if !read_only(sql) {
            lock(&self.documents).clear();
        }
        let elapsed_ms = started.elapsed().as_secs_f64() * 1000.0;
        if main && self.manual.load(Ordering::Relaxed) && !read_only(sql) {
            self.pending_changes.store(true, Ordering::Relaxed);
        }
        if main && self.catalog.is_some() && switches_schema(sql) && result.is_ok() {
            if let Ok(server) = worker.driver().server_info().await {
                *lock(&self.switched) = Some(server.default_schema);
            }
        }
        // Connexion de plus perdue : fermée plutôt que rendue.
        if let (Worker::Extra { broken, .. }, Err(error)) = (&mut worker, &result) {
            *broken = error.code == crate::ErrorCode::ConnectionLost;
        }
        let (result, deferred) = result?;
        Ok(Ran {
            result,
            deferred,
            elapsed_ms,
            main,
            cursor_idle,
        })
    }

    /// Exécute une requête sans lire le contenu de ses documents quand c'est possible
    /// (`documents.rs`), telle quelle sinon. Une réécriture refusée ne se voit pas : la requête
    /// d'origine est exécutée à sa place, avec ses propres erreurs.
    async fn run_documents(
        &self,
        driver: &mut dyn Driver,
        sql: &str,
        max_rows: usize,
        query: &DocumentQuery,
    ) -> Result<(StatementResult, Option<Deferred>)> {
        let name = format!("{}\n{}", query.schema, query.source);
        let known = lock(&self.documents)
            .get(&name)
            .filter(|(at, _)| at.elapsed() < DOCUMENTS_KNOWN)
            .map(|(_, key)| key.clone());
        if !matches!(known, Some(None)) {
            // PostgreSQL : une erreur condamnerait la transaction ouverte.
            let savepoint = self.provider == Provider::Postgres
                && driver.in_transaction().await.unwrap_or(false)
                && driver
                    .execute("SAVEPOINT datanuki_documents", 1)
                    .await
                    .is_ok();
            let known = known.flatten();
            let read = self.deferred(driver, max_rows, query, &name, known).await;
            if savepoint {
                if !matches!(read, Ok(Some(_))) {
                    let back = "ROLLBACK TO SAVEPOINT datanuki_documents";
                    let _ = driver.execute(back, 1).await;
                }
                let release = "RELEASE SAVEPOINT datanuki_documents";
                let _ = driver.execute(release, 1).await;
            }
            match read {
                Ok(Some((result, deferred))) => return Ok((result, Some(deferred))),
                Err(error)
                    if matches!(
                        error.code,
                        crate::ErrorCode::Cancelled | crate::ErrorCode::ConnectionLost
                    ) =>
                {
                    return Err(error);
                }
                Ok(None) | Err(_) => {}
            }
        }
        Ok((driver.execute_paged(sql, max_rows).await?, None))
    }

    /// Lecture différée proprement dite ; `None` si la requête n'a rien à différer.
    async fn deferred(
        &self,
        driver: &mut dyn Driver,
        max_rows: usize,
        query: &DocumentQuery,
        name: &str,
        known: Option<Vec<String>>,
    ) -> Result<Option<(StatementResult, Deferred)>> {
        let remember = |key: Option<Vec<String>>| {
            lock(&self.documents).insert(name.to_string(), (Instant::now(), key));
        };
        let table = driver.execute(&documents::probe(query), 1).await?.columns;
        if !table
            .iter()
            .any(|c| documents::is_document(self.provider, c))
        {
            remember(None);
            return Ok(None);
        }
        let key = match known {
            Some(key) => key,
            None => {
                let key: Vec<String> = driver
                    .columns(&query.schema, &query.table)
                    .await?
                    .into_iter()
                    .filter(|c| c.primary_key)
                    .map(|c| c.name)
                    .collect();
                remember((!key.is_empty()).then(|| key.clone()));
                key
            }
        };
        let Some(plan) = documents::plan(self.provider, query, &table, &key) else {
            return Ok(None);
        };
        // Le curseur de la requête réécrite sert la suite (`fetch_more`), documents compris.
        let result = driver.execute_paged(&plan.sql, max_rows).await?;
        Ok(plan.split(self.provider, &query.source, result))
    }

    /// Connexion pour lire le catalogue : une connexion de lecture libre, ouverte au besoin ;
    /// celle de la feuille pour une base locale, ou si le serveur en refuse une de plus.
    async fn reader(&self) -> Reader<'_> {
        self.reader_for(false).await
    }

    /// Connexion de lecture pour l'éditeur : la réservée si elle est libre, sinon la
    /// première des autres qui se libère.
    async fn editor_reader(&self) -> Reader<'_> {
        self.reader_for(true).await
    }

    async fn reader_for(&self, editor: bool) -> Reader<'_> {
        let Some(catalog) = &self.catalog else {
            return Reader::Main(self.main().await);
        };
        // Oracle, MySQL et MariaDB valident d'eux-mêmes le DDL : rien d'invisible ailleurs.
        let transactional_ddl = matches!(self.provider, Provider::Postgres | Provider::SqlServer);
        if transactional_ddl
            && self.manual.load(Ordering::Relaxed)
            && self.pending_changes.load(Ordering::Relaxed)
        {
            return Reader::Main(self.main().await);
        }
        if !catalog.refused.load(Ordering::Relaxed) {
            let slot = if editor {
                tokio::select! {
                    biased;
                    slot = catalog.editor.acquire() => slot,
                    slot = catalog.slots.acquire() => slot,
                }
            } else {
                catalog.slots.acquire().await
            }
            .expect("jamais fermé");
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
        Reader::Main(self.main().await)
    }
}

/// Façon de lire un résultat limité dont la suite pourra être demandée (`Sessions::fetch_more`).
#[derive(Clone, Copy)]
struct Paged<'a> {
    documents: Option<&'a DocumentQuery>,
}

/// Résultat dont rien n'est différé.
fn whole(result: StatementResult) -> (StatementResult, Option<Deferred>) {
    (result, None)
}

/// Instruction exécutée par `Session::run`.
struct Ran {
    result: StatementResult,
    /// Documents lus en partie.
    deferred: Option<Deferred>,
    elapsed_ms: f64,
    /// Sur la connexion de la feuille.
    main: bool,
    cursor_idle: std::time::Duration,
}

#[derive(Clone)]
struct StoredResult {
    session_id: String,
    columns: Vec<ColumnMeta>,
    rows: Vec<Row>,
    /// Documents lus en partie : de quoi lire leur contenu (`Sessions::cell_bytes`).
    deferred: Option<Arc<Deferred>>,
    /// Masquage de chaque colonne, décidé sur les premières lignes : le même pour la suite.
    mask: Vec<Option<MaskMethod>>,
    /// Octets binaires gardés (`BLOB_BUDGET`).
    blob_bytes: usize,
}

#[derive(Default)]
pub struct Sessions {
    sessions: Mutex<HashMap<String, Arc<Session>>>,
    results: Mutex<HashMap<String, Arc<StoredResult>>>,
    /// Débogages PL/SQL en cours (Oracle), avec leurs propres connexions.
    debuggers: Mutex<HashMap<String, Arc<drivers::oracle_debug::OracleDebugger>>>,
    /// Sous-ensembles trouvés, en attente d'écriture (`subset.rs`).
    subsets: Mutex<HashMap<String, Arc<subset::Subset>>>,
}

/// Relâche `value` hors du fil appelant : la fermeture d'une connexion peut attendre le
/// réseau (Oracle : déconnexion d'OCI sur une connexion qu'un pare-feu a coupée sans prévenir),
/// elle ne doit bloquer ni l'interface, ni un verrou, ni un fil du runtime. Dans un runtime
/// tokio, sur un de ses fils bloquants (MySQL y trouve de quoi envoyer sa déconnexion) ; sinon
/// sur un fil à part.
pub fn release_later<T: Send + 'static>(value: T) {
    match tokio::runtime::Handle::try_current() {
        Ok(handle) => {
            handle.spawn_blocking(move || drop(value));
        }
        Err(_) => {
            // Fil impossible à créer : relâchée ici, comme avant.
            let _ = std::thread::Builder::new()
                .name("datanuki-release".into())
                .spawn(move || drop(value));
        }
    }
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

    /// Mot de passe avec lequel la session `id` s'est ouverte, si elle est bien celle de la
    /// connexion `connection` (terminal connecté : saisi à l'ouverture, il n'est pas forcément
    /// dans le trousseau). Jamais rendu à l'interface.
    pub fn password(&self, id: &str, connection: &str) -> Option<String> {
        let session = self.session(id).ok()?;
        let catalog = session.catalog.as_ref()?;
        (catalog.config.id == connection)
            .then(|| catalog.password.clone())
            .flatten()
            .filter(|p| !p.is_empty())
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
                editor: tokio::sync::Semaphore::new(1),
                refused: AtomicBool::new(false),
                extra: Mutex::new(Vec::new()),
                extra_slots: tokio::sync::Semaphore::new(EXTRA_CONNECTIONS),
            }),
            manual: AtomicBool::new(false),
            default_schema: default_schema.map(|_| server.default_schema.clone()),
            switched: Mutex::new(None),
            running: Mutex::new(HashMap::new()),
            pending_changes: AtomicBool::new(false),
            read_only: config.read_only,
            masker: crate::masking::Masker::for_config(
                config.masking.as_ref(),
                crate::masking::forced(),
            ),
            documents: Mutex::new(HashMap::new()),
            writable: AtomicBool::new(false),
            cursors: Mutex::new(HashMap::new()),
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
    /// Ferme une session : retirée tout de suite, ses connexions et ses résultats relâchés
    /// hors du fil appelant et hors des verrous (`release_later`) ; une connexion Oracle coupée
    /// par un pare-feu pendant une longue inactivité peut attendre le réseau des minutes en se
    /// fermant, sans figer l'interface ni les autres sessions.
    pub fn close(&self, session_id: &str) {
        let session = lock(&self.sessions).remove(session_id);
        lock(&self.subsets).retain(|_, s| s.session_id != session_id);
        let results: Vec<Arc<StoredResult>> = {
            let mut results = lock(&self.results);
            let gone: Vec<String> = results
                .iter()
                .filter(|(_, r)| r.session_id == session_id)
                .map(|(id, _)| id.clone())
                .collect();
            gone.iter().filter_map(|id| results.remove(id)).collect()
        };
        release_later((session, results));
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
        self.execute_run(session_id, None, sql, max_rows, binds)
            .await
    }

    /// `execute_binds` nommée `run` par l'interface (une feuille) : `cancel_run` l'annule,
    /// qu'elle attende une connexion ou qu'elle soit commencée, sans toucher aux autres.
    pub async fn execute_run(
        &self,
        session_id: &str,
        run: Option<&str>,
        sql: &str,
        max_rows: usize,
        binds: &[BindVariable],
    ) -> Result<ExecOutcome> {
        self.execute_with(session_id, run, sql, max_rows, binds, None)
            .await
    }

    /// `execute_run` dont la suite d'un résultat limité pourra être lue par `fetch_more` : le
    /// curseur reste ouvert un moment, quand la base et la requête s'y prêtent. `documents` : la
    /// même requête découpée, pour ne lire que le début de ses documents.
    pub async fn execute_paged(
        &self,
        session_id: &str,
        run: Option<&str>,
        sql: &str,
        max_rows: usize,
        binds: &[BindVariable],
        documents: Option<&DocumentQuery>,
    ) -> Result<ExecOutcome> {
        self.execute_with(
            session_id,
            run,
            sql,
            max_rows,
            binds,
            Some(Paged { documents }),
        )
        .await
    }

    /// Lit au plus `max_rows` lignes de plus d'un résultat limité, à la suite des siennes, sans
    /// relancer sa requête. `None` : son curseur n'est plus ouvert (délai passé, connexion
    /// employée depuis…), la requête est à relancer.
    pub async fn fetch_more(
        &self,
        result_id: &str,
        run: Option<&str>,
        max_rows: usize,
    ) -> Result<Option<MoreRows>> {
        let session_id = self.result(result_id)?.session_id.clone();
        let session = self.session(&session_id)?;
        let Some(cursor) = lock(&session.cursors).remove(result_id) else {
            return Ok(None);
        };
        let named = session.named(run);
        let started = Instant::now();
        let (page, idle) = {
            let Some(mut worker) = session.cursor_worker(cursor) else {
                return Ok(None);
            };
            let driver = worker.driver();
            begin(named.execution(), driver.canceller())?;
            let page = driver.fetch_cursor(cursor.id, max_rows.max(1)).await?;
            (page, driver.cursor_idle())
        };
        let Some(CursorRows { mut rows, more }) = page else {
            return Ok(None);
        };
        let row_count = {
            let mut results = lock(&self.results);
            // Résultat libéré pendant la lecture.
            let stored = results
                .get_mut(result_id)
                .ok_or_else(|| err!(ResultNotFound).subject(result_id))?;
            // Copié s'il est aussi gardé ailleurs (comparaison, export en cours).
            let stored = Arc::make_mut(stored);
            // Même requête réécrite : tailles et clés de ces lignes, à la suite des premières.
            if let Some(deferred) = &mut stored.deferred {
                Arc::make_mut(deferred).absorb(&mut rows);
            }
            crate::masking::apply_plan(&stored.mask, &mut [], &mut rows);
            retain_blobs(&mut rows, &mut stored.blob_bytes);
            stored.rows.append(&mut rows);
            stored.rows.len()
        };
        if more {
            session.keep_cursor(result_id, cursor.id, cursor.main, idle);
        }
        Ok(Some(MoreRows {
            row_count,
            truncated: more,
            elapsed_ms: started.elapsed().as_secs_f64() * 1000.0,
        }))
    }

    /// Ferme les curseurs de toutes les sessions qui gardent des verrous : avant une
    /// modification, qui pourrait les attendre.
    async fn release_locks(&self) {
        let sessions: Vec<Arc<Session>> = lock(&self.sessions).values().cloned().collect();
        for session in sessions {
            session.release_locks().await;
        }
    }

    async fn execute_with(
        &self,
        session_id: &str,
        run: Option<&str>,
        sql: &str,
        max_rows: usize,
        binds: &[BindVariable],
        paged: Option<Paged<'_>>,
    ) -> Result<ExecOutcome> {
        let session = self.session(session_id)?;
        let named = session.named(run);
        if !read_only(sql) {
            self.release_locks().await;
        }
        let Ran {
            result,
            deferred,
            elapsed_ms,
            main,
            cursor_idle,
        } = session
            .run(sql, max_rows, binds, named.execution(), paged)
            .await?;
        drop(named);
        let binds = result
            .binds
            .into_iter()
            .map(|bound| BindOutcome {
                name: bound.name,
                value: bound.value,
                cursor: bound.cursor.map(|set| {
                    Box::new(self.outcome(
                        session_id,
                        set.columns,
                        set.rows,
                        set.truncated,
                        0.0,
                        None,
                    ))
                }),
            })
            .collect();
        let more = result
            .more
            .into_iter()
            .map(|set| ExecOutcome {
                messages: Vec::new(),
                affected: None,
                ..self.outcome(
                    session_id,
                    set.columns,
                    set.rows,
                    set.truncated,
                    elapsed_ms,
                    None,
                )
            })
            .collect();
        let outcome = ExecOutcome {
            affected: result.affected,
            messages: result.messages,
            more,
            binds,
            reconnected: result.reconnected,
            ..self.outcome(
                session_id,
                result.columns,
                result.rows,
                result.truncated,
                elapsed_ms,
                deferred,
            )
        };
        if let (Some(cursor), Some(result_id)) = (result.cursor, &outcome.result_id) {
            session.keep_cursor(result_id, cursor, main, cursor_idle);
        }
        Ok(outcome)
    }

    /// Jeu de résultats gardé par le moteur (s'il a des colonnes) et sa première page.
    fn outcome(
        &self,
        session_id: &str,
        mut columns: Vec<ColumnMeta>,
        mut rows: Vec<Row>,
        truncated: bool,
        elapsed_ms: f64,
        deferred: Option<Deferred>,
    ) -> ExecOutcome {
        // Masquage avant tout le reste : rien de ce qui est gardé ou renvoyé n'est en clair.
        let masker = lock(&self.sessions)
            .get(session_id)
            .and_then(|s| s.masker.clone());
        let mask = masker.map_or_else(Vec::new, |masker| masker.apply(&mut columns, &mut rows));
        let mut blob_bytes = 0;
        retain_blobs(&mut rows, &mut blob_bytes);
        let row_count = rows.len();
        let first_rows = rows.iter().take(FIRST_PAGE).cloned().collect();
        let result_id = (!columns.is_empty()).then(|| {
            let id = uuid::Uuid::new_v4().to_string();
            let stored = StoredResult {
                session_id: session_id.to_string(),
                columns: columns.clone(),
                rows,
                deferred: deferred.map(Arc::new),
                mask,
                blob_bytes,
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
            reconnected: false,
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

    /// Contenu binaire complet d'une cellule (visionneuse), lu dans la base s'il ne l'a pas
    /// encore été (`documents.rs`) ; une valeur qui n'est pas binaire, ou dont seul l'aperçu a
    /// été gardé (résultat trop lourd) : `Unsupported`.
    pub async fn cell_bytes(&self, result_id: &str, row: usize, column: usize) -> Result<Vec<u8>> {
        let result = self.result(result_id)?;
        match result.rows.get(row).and_then(|r| r.get(column)) {
            Some(Value::Bytes(bytes)) => Ok(bytes.clone()),
            Some(Value::Null) => Ok(Vec::new()),
            // Colonne masquée : ses valeurs sont déjà du texte, jamais relues ici.
            Some(Value::Partial { .. }) => self.document(&result, row, column).await,
            _ => Err(err!(Unsupported).subject("bytes")),
        }
    }

    /// Lit un document dans la session de son résultat, par la clé de sa ligne : une ligne
    /// exactement, sinon elle a changé depuis (`DocumentGone`).
    async fn document(&self, result: &StoredResult, row: usize, column: usize) -> Result<Vec<u8>> {
        let sql = result
            .deferred
            .as_ref()
            .and_then(|d| d.statement(row, column))
            .ok_or_else(|| err!(Unsupported).subject("bytes"))?;
        let session = self.session(&result.session_id)?;
        let Ran {
            result: mut read, ..
        } = session.run(&sql, 2, &[], None, None).await?;
        match (read.rows.len(), read.rows.pop().and_then(|mut r| r.pop())) {
            (1, Some(Value::Bytes(bytes))) => Ok(bytes),
            (1, Some(Value::Null)) => Ok(Vec::new()),
            _ => Err(err!(DocumentGone)),
        }
    }

    /// Résultat avec le contenu de ses documents, pour l'export et la comparaison : lus un par
    /// un, dans la limite de `BLOB_BUDGET` comme un résultat ordinaire. `strict` : un document
    /// qui ne se lit plus est une erreur, sinon il reste en partie.
    async fn complete(&self, result: Arc<StoredResult>, strict: bool) -> Result<Arc<StoredResult>> {
        if result.deferred.is_none() {
            return Ok(result);
        }
        let mut rows = result.rows.clone();
        let mut kept = 0usize;
        for (i, row) in rows.iter_mut().enumerate() {
            for (j, value) in row.iter_mut().enumerate() {
                let Value::Partial { head, size } = value else {
                    continue;
                };
                kept += *size;
                if kept > BLOB_BUDGET {
                    *value = Value::Text(crate::blob::partial_preview(head, *size));
                    continue;
                }
                match self.document(&result, i, j).await {
                    Ok(bytes) => *value = Value::Bytes(bytes),
                    Err(error) if strict || error.code != crate::ErrorCode::DocumentGone => {
                        return Err(error);
                    }
                    Err(_) => {}
                }
            }
        }
        Ok(Arc::new(StoredResult {
            session_id: result.session_id.clone(),
            columns: result.columns.clone(),
            rows,
            deferred: result.deferred.clone(),
            mask: result.mask.clone(),
            blob_bytes: kept,
        }))
    }

    /// Garde un résultat sous un autre identifiant (comparaison « avant / après ») : il
    /// survit à la réexécution de sa requête, qui libère l'original. Ses documents sont lus
    /// maintenant : plus tard, ce ne seraient plus ceux d'« avant ».
    pub async fn retain_result(&self, result_id: &str) -> Result<String> {
        let result = self.complete(self.result(result_id)?, false).await?;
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
        let a = self.complete(self.result(result_a)?, false).await?;
        let b = self.complete(self.result(result_b)?, false).await?;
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
        let Some(result) = lock(&self.results).remove(result_id) else {
            return;
        };
        let session = lock(&self.sessions).get(&result.session_id).cloned();
        // Curseur fermé en arrière-plan ; hors d'un runtime, par son délai.
        if let (Some(session), Ok(runtime)) = (session, tokio::runtime::Handle::try_current()) {
            if lock(&session.cursors).contains_key(result_id) {
                let result_id = result_id.to_string();
                runtime.spawn(async move { session.close_cursor(&result_id).await });
            }
        }
    }

    /// Écrit un résultat dans un fichier, sur un fil dédié : un gros classeur prend du temps.
    pub async fn export(
        &self,
        result_id: &str,
        path: &Path,
        options: &ExportOptions,
    ) -> Result<usize> {
        let mut result = self.result(result_id)?;
        // Excel ne reçoit que l'aperçu des documents : rien de plus à lire.
        if options.format != ExportFormat::Xlsx {
            result = self.complete(result, true).await?;
        }
        let (path, options) = (path.to_path_buf(), options.clone());
        tokio::task::spawn_blocking(move || {
            export::write(&path, &result.columns, &result.rows, &options)
        })
        .await
        .map_err(|e| err!(Task).detail(e))?
    }

    /// Annule l'exécution `run` : arrêtée par la base si elle est commencée, abandonnée si elle
    /// attend encore une connexion ; rien si elle est déjà finie.
    pub async fn cancel_run(&self, session_id: &str, run: &str) -> Result<()> {
        let session = self.session(session_id)?;
        let Some(execution) = lock(&session.running).get(run).cloned() else {
            return Ok(());
        };
        let canceller = {
            let mut state = lock(&execution.state);
            match &*state {
                RunState::Started(canceller) => canceller.clone(),
                RunState::Cancelled => return Ok(()),
                RunState::Waiting => {
                    *state = RunState::Cancelled;
                    execution.abort.notify_one();
                    return Ok(());
                }
            }
        };
        match canceller {
            Some(canceller) => canceller.cancel().await,
            None => Err(err!(CancelUnsupported)),
        }
    }

    /// Annule l'instruction en cours sur la connexion de la feuille.
    pub async fn cancel(&self, session_id: &str) -> Result<()> {
        let session = self.session(session_id)?;
        match &session.canceller {
            Some(canceller) => canceller.cancel().await,
            None => Err(err!(CancelUnsupported)),
        }
    }

    pub async fn explain(&self, session_id: &str, sql: &str, analyze: bool) -> Result<Plan> {
        let session = self.session(session_id)?;
        let mut driver = session.main().await;
        driver.explain(sql, analyze).await
    }

    /// Validation automatique (par défaut) ou manuelle des instructions de la session.
    pub async fn set_auto_commit(&self, session_id: &str, on: bool) -> Result<()> {
        let session = self.session(session_id)?;
        let mut driver = session.main().await;
        driver.set_auto_commit(on).await?;
        session.manual.store(!on, Ordering::Relaxed);
        session.pending_changes.store(false, Ordering::Relaxed);
        Ok(())
    }

    /// Lecture seule de la connexion levée (`on`) ou rétablie pour la session : connexion de la
    /// feuille changée tout de suite (après l'instruction en cours), connexions de plus libres
    /// fermées (les suivantes suivent le nouvel état). Sans effet sur une connexion qui n'est
    /// pas en lecture seule.
    pub async fn set_writable(&self, session_id: &str, on: bool) -> Result<()> {
        let session = self.session(session_id)?;
        if !session.read_only {
            return Ok(());
        }
        let mut driver = session.main().await;
        driver.set_read_only(!on).await?;
        session.writable.store(on, Ordering::Relaxed);
        if let Some(catalog) = &session.catalog {
            lock(&catalog.extra).clear();
        }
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
        let open = tokio::time::timeout(TRANSACTION_CHECK, check)
            .await
            .map_err(|_| err!(ConnectionLost).subject(session_id))?;
        // Connexion rouverte : la transaction a été annulée par le serveur (dit à l'interface).
        if matches!(&open, Err(e) if e.code == crate::ErrorCode::TransactionLost) {
            session.pending_changes.store(false, Ordering::Relaxed);
        }
        let open = open?;
        // État relu : une feuille sans transaction peut lire sur une connexion de plus.
        session.pending_changes.store(open, Ordering::Relaxed);
        Ok(open)
    }

    /// Connexion de la session vérifiée et rouverte si elle a été coupée (pare-feu, délai
    /// d'inactivité, serveur redémarré) : appelée régulièrement par l'interface pour les
    /// sessions inactives, ce qui les garde aussi ouvertes. Session occupée (instruction en
    /// cours) : rien à vérifier.
    pub async fn check(&self, session_id: &str) -> Result<SessionHealth> {
        let session = self.session(session_id)?;
        let Ok(mut driver) = session.driver.try_lock() else {
            return Ok(SessionHealth::default());
        };
        let health = tokio::time::timeout(TRANSACTION_CHECK * 4, driver.check_alive())
            .await
            .map_err(|_| err!(ConnectionLost).subject(session_id))??;
        if health.transaction_lost {
            session.pending_changes.store(false, Ordering::Relaxed);
        }
        Ok(health)
    }

    pub async fn commit(&self, session_id: &str) -> Result<()> {
        let session = self.session(session_id)?;
        let mut driver = session.main().await;
        let outcome = driver.commit().await;
        // Transaction perdue (connexion rouverte) : plus rien à valider, mais c'est dit.
        if outcome.is_ok()
            || matches!(&outcome, Err(e) if e.code == crate::ErrorCode::TransactionLost)
        {
            session.pending_changes.store(false, Ordering::Relaxed);
        }
        outcome
    }

    /// Annule la transaction ; perdue avec la connexion (rouverte depuis), elle l'a déjà été
    /// par le serveur : rien de plus à faire.
    pub async fn rollback(&self, session_id: &str) -> Result<()> {
        let session = self.session(session_id)?;
        let mut driver = session.main().await;
        match driver.rollback().await {
            Err(e) if e.code != crate::ErrorCode::TransactionLost => return Err(e),
            _ => {}
        }
        session.pending_changes.store(false, Ordering::Relaxed);
        Ok(())
    }

    /// État d'une exécution nommée : en attente d'une connexion (une autre feuille occupe celle
    /// de l'onglet), commencée, ou inconnue (finie).
    pub fn run_state(&self, session_id: &str, run: &str) -> Result<RunStatus> {
        let session = self.session(session_id)?;
        let execution = lock(&session.running).get(run).cloned();
        Ok(
            match execution
                .as_deref()
                .map(|e| matches!(*lock(&e.state), RunState::Waiting))
            {
                Some(true) => RunStatus::Waiting,
                Some(false) => RunStatus::Started,
                None => RunStatus::Unknown,
            },
        )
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

    pub async fn table_states(&self, session_id: &str, schema: &str) -> Result<Vec<DbObject>> {
        let session = self.session(session_id)?;
        let mut reader = session.reader().await;
        let result = reader.driver().table_states(schema).await;
        reader.done(result)
    }

    pub async fn completion(&self, session_id: &str, schema: &str) -> Result<Vec<TableColumns>> {
        let session = self.session(session_id)?;
        let mut reader = session.editor_reader().await;
        let result = reader.driver().completion(schema).await;
        reader.done(result)
    }

    pub async fn routines(&self, session_id: &str, schema: &str) -> Result<Vec<RoutineName>> {
        let session = self.session(session_id)?;
        let mut reader = session.editor_reader().await;
        let result = reader.driver().routines(schema).await;
        reader.done(result)
    }

    /// Code ou définition d'un objet ; `part` : spécification ou corps seulement (Oracle).
    pub async fn source(
        &self,
        session_id: &str,
        object: &DbObject,
        part: Option<SourcePart>,
    ) -> Result<String> {
        let session = self.session(session_id)?;
        let mut reader = session.reader().await;
        let result = match part {
            Some(part) => reader.driver().source_part(object, part).await,
            None => reader.driver().source(object).await,
        };
        reader.done(result)
    }

    /// État de compilation d'un objet et ses erreurs (Oracle), pour les montrer dans son code.
    pub async fn compile_state(
        &self,
        session_id: &str,
        object: &DbObject,
    ) -> Result<Vec<CompiledUnit>> {
        let session = self.session(session_id)?;
        let mut reader = session.reader().await;
        let result = reader.driver().compile_state(object).await;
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
        let mut reader = session.editor_reader().await;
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

    /// Une partie de la conception d'une table (index, clés étrangères ou CHECK) : le
    /// concepteur lit les trois en même temps, chacune sur une connexion de lecture.
    pub async fn table_design_part(
        &self,
        session_id: &str,
        schema: &str,
        table: &str,
        part: DesignPart,
    ) -> Result<TableDesign> {
        let session = self.session(session_id)?;
        let mut reader = session.reader().await;
        let result = reader.driver().table_design_part(schema, table, part).await;
        reader.done(result)
    }

    /// Lance le débogage d'un bloc PL/SQL (Oracle) sur deux connexions ouvertes pour lui ;
    /// renvoie son identifiant et l'état au démarrage.
    pub async fn debug_start(&self, request: &DebugRequest) -> Result<(String, DebugState)> {
        let session = self.session(&request.session_id)?;
        if session.provider != Provider::Oracle {
            return Err(err!(Unsupported).subject("debugger"));
        }
        let Some(catalog) = &session.catalog else {
            return Err(err!(Unsupported).subject("debugger"));
        };
        let (debugger, state) = drivers::oracle_debug::OracleDebugger::start(
            &catalog.config,
            catalog.password.as_deref(),
            request.block.clone(),
            request.breakpoints.clone(),
        )
        .await?;
        let id = uuid::Uuid::new_v4().to_string();
        if !state.terminated {
            lock(&self.debuggers).insert(id.clone(), debugger);
        }
        Ok((id, state))
    }

    fn debugger(&self, id: &str) -> Result<Arc<drivers::oracle_debug::OracleDebugger>> {
        lock(&self.debuggers)
            .get(id)
            .cloned()
            .ok_or_else(|| err!(SessionNotFound).subject(id))
    }

    /// Pas à pas ; un programme terminé libère son débogueur.
    pub async fn debug_step(&self, id: &str, action: DebugAction) -> Result<DebugState> {
        let state = self.debugger(id)?.step(action).await?;
        if state.terminated {
            lock(&self.debuggers).remove(id);
        }
        Ok(state)
    }

    pub async fn debug_values(
        &self,
        id: &str,
        frame: u32,
        names: Vec<String>,
    ) -> Result<Vec<DebugValue>> {
        self.debugger(id)?.values(frame, names).await
    }

    pub async fn debug_breakpoints(
        &self,
        id: &str,
        breakpoints: Vec<DebugBreakpoint>,
    ) -> Result<Vec<DebugBreakpoint>> {
        self.debugger(id)?.add_breakpoints(breakpoints).await
    }

    /// Arrête le programme débogué et ferme ses connexions.
    pub async fn debug_stop(&self, id: &str) -> Result<DebugState> {
        let debugger = lock(&self.debuggers).remove(id);
        match debugger {
            Some(debugger) => debugger.stop().await,
            None => Ok(DebugState {
                terminated: true,
                ..DebugState::default()
            }),
        }
    }

    /// Texte d'une unité stockée, ligne par ligne (numérotation d'ALL_SOURCE).
    pub async fn unit_source(&self, session_id: &str, unit: &DebugUnit) -> Result<Vec<String>> {
        let session = self.session(session_id)?;
        let mut reader = session.reader().await;
        let result = reader.driver().unit_source(unit).await;
        reader.done(result)
    }

    /// Statistiques de l'optimiseur d'une table (connexion de catalogue).
    pub async fn table_stats(
        &self,
        session_id: &str,
        schema: &str,
        table: &str,
    ) -> Result<Option<TableStats>> {
        let session = self.session(session_id)?;
        let mut reader = session.reader().await;
        let result = reader.driver().table_stats(schema, table).await;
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
    /// Un sens des dépendances (« Emploie » ou « Employé par ») : la fenêtre lit les deux en
    /// même temps, chacun sur une connexion de lecture.
    pub async fn dependencies_part(
        &self,
        session_id: &str,
        object: &DbObject,
        direction: DependencyDirection,
    ) -> Result<Dependencies> {
        let session = self.session(session_id)?;
        let mut reader = session.reader().await;
        let result = reader.driver().dependencies_part(object, direction).await;
        reader.done(result)
    }

    pub async fn dependencies(&self, session_id: &str, object: &DbObject) -> Result<Dependencies> {
        let session = self.session(session_id)?;
        let mut reader = session.reader().await;
        let result = reader.driver().dependencies(object).await;
        reader.done(result)
    }

    /// Rattache un fichier de données à une session DuckDB (connexion de la feuille : une base
    /// locale n'en a pas d'autre, et les vues doivent y être visibles).
    pub async fn attach_data_file(
        &self,
        session_id: &str,
        path: &str,
    ) -> Result<crate::datafile::AttachedFile> {
        let session = self.session(session_id)?;
        let mut driver = session.main().await;
        driver.attach_data_file(path).await
    }

    /// Attache une base (`Driver::attach_database`) ; rend son nom dans la session.
    pub async fn attach_database(
        &self,
        session_id: &str,
        base: &str,
        target: &crate::attach::AttachTarget,
        install: bool,
    ) -> Result<String> {
        let session = self.session(session_id)?;
        let mut driver = session.main().await;
        driver.attach_database(base, target, install).await
    }

    /// Détache une base attachée par `attach_database`.
    pub async fn detach_database(&self, session_id: &str, alias: &str) -> Result<()> {
        let session = self.session(session_id)?;
        let mut driver = session.main().await;
        driver.detach_database(alias).await
    }

    /// Objets invalides d'un schéma et leurs erreurs (Oracle).
    pub async fn invalid_objects(
        &self,
        session_id: &str,
        schema: &str,
    ) -> Result<Vec<InvalidObject>> {
        let session = self.session(session_id)?;
        let mut reader = session.reader().await;
        let result = reader.driver().invalid_objects(schema).await;
        reader.done(result)
    }

    /// Recompile un objet sur une connexion de lecture : le DDL d'Oracle valide la transaction
    /// en cours, celle de la feuille n'en est jamais touchée (refusé si elle seule est là, en
    /// validation manuelle).
    pub async fn recompile(
        &self,
        session_id: &str,
        schema: &str,
        name: &str,
        object_type: &str,
    ) -> Result<CompileOutcome> {
        let session = self.session(session_id)?;
        let mut reader = session.reader().await;
        if matches!(reader, Reader::Main(_)) && session.manual.load(Ordering::Relaxed) {
            return Err(err!(Unsupported).subject("recompile"));
        }
        let result = reader.driver().recompile(schema, name, object_type).await;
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
        // Masquage de l'un ou l'autre côté : les différences montrées sont masquées (le
        // rapprochement, lui, compare les vraies valeurs).
        let masker = a.masker.clone().or_else(|| b.masker.clone());
        let mut driver_a = a.main().await;
        let mut driver_b = b.main().await;
        guarded(compare::compare_rows(
            driver_a.as_mut(),
            driver_b.as_mut(),
            request,
            masker.as_ref(),
            cancel,
            progress,
        ))
        .await
    }

    /// Écoute des notifications de la base (`notifications.rs`) sur une connexion à part,
    /// ouverte pour elle et fermée à l'arrêt (`stop`) ; chaque notification est passée à
    /// `on_notification` au fil de l'eau.
    pub async fn listen(
        &self,
        request: &ListenRequest,
        stop: Arc<AtomicBool>,
        on_notification: &mut (dyn FnMut(Notification) + Send),
    ) -> Result<()> {
        let session = self.session(&request.session_id)?;
        if !ListenKind::for_provider(session.provider).contains(&request.kind) {
            return Err(err!(Unsupported).subject("notifications"));
        }
        let sources = request.sources();
        if sources.is_empty() || (request.kind.single_source() && sources.len() > 1) {
            return Err(err!(MissingParameter).subject("sources"));
        }
        let Some(catalog) = &session.catalog else {
            return Err(err!(Unsupported).subject("notifications"));
        };
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
        let work = async {
            if request.kind == ListenKind::OracleChange {
                drivers::oracle_notify::listen_changes(
                    &catalog.config,
                    catalog.password.as_deref(),
                    &sources,
                    tx,
                    stop,
                )
                .await
            } else {
                let mut driver = catalog.connect().await?;
                driver.listen(request, tx, stop).await
            }
        };
        // Les notifications passent tant que l'écoute tourne ; la file se vide à la fin (tous
        // les émetteurs fermés).
        let forward = async {
            while let Some(notification) = rx.recv().await {
                on_notification(notification);
            }
        };
        let (result, ()) = tokio::join!(work, forward);
        result
    }

    /// Envoie une notification d'essai, sur une connexion ouverte pour elle (validée aussitôt,
    /// sans toucher à la transaction de la feuille).
    pub async fn notify(&self, message: &NotifyMessage) -> Result<()> {
        let session = self.session(&message.session_id)?;
        if !ListenKind::for_provider(session.provider).contains(&message.kind) {
            return Err(err!(Unsupported).subject("notifications"));
        }
        if message.target.trim().is_empty() {
            return Err(err!(MissingParameter).subject("target"));
        }
        let Some(catalog) = &session.catalog else {
            return Err(err!(Unsupported).subject("notifications"));
        };
        let mut driver = catalog.connect().await?;
        driver.notify(message).await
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
        session.pending_changes.store(manual, Ordering::Relaxed);
        self.release_locks().await;
        let mut driver = session.main().await;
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

    /// Copie le résultat d'une requête dans une table d'une autre session (`copy.rs`) : lue en
    /// flux sur la connexion de la feuille, écrite par lots, tout ou rien. Les colonnes
    /// masquées de la source le restent dans la copie.
    pub async fn copy_table(
        &self,
        request: &copy::CopyRequest,
        cancel: &AtomicBool,
        progress: &mut (dyn FnMut(usize) + Send),
    ) -> Result<copy::CopyResult> {
        let source = self.session(&request.source_session)?;
        let target = self.session(&request.target_session)?;
        if Arc::ptr_eq(&source, &target) {
            return Err(err!(Unsupported).subject(&request.target_session));
        }
        if target.read_only && !target.writable.load(Ordering::Relaxed) {
            return Err(err!(CopyReadOnly));
        }
        let manual = target.manual.load(Ordering::Relaxed);
        target.pending_changes.store(manual, Ordering::Relaxed);
        self.release_locks().await;
        let mut from = source.main().await;
        let mut to = target.main().await;
        guarded(copy::copy_table(
            from.as_mut(),
            to.as_mut(),
            manual,
            request,
            source.masker.as_ref(),
            cancel,
            progress,
        ))
        .await
    }

    /// Cherche un sous-ensemble cohérent de lignes par les clés étrangères (`subset.rs`) ; gardé
    /// jusqu'à `subset_forget` ou la fermeture de la session.
    pub async fn subset_collect(
        &self,
        request: &subset::SubsetRequest,
        cancel: &AtomicBool,
        progress: &mut (dyn FnMut(usize) + Send),
    ) -> Result<subset::SubsetFound> {
        let session = self.session(&request.session_id)?;
        let mut driver = session.main().await;
        let (subset, found) = guarded(subset::collect(
            driver.as_mut(),
            request,
            session.masker.as_ref(),
            cancel,
            progress,
        ))
        .await?;
        lock(&self.subsets).insert(found.id.clone(), Arc::new(subset));
        Ok(found)
    }

    /// Écrit un sous-ensemble trouvé, anonymisé, dans un script ou une autre session.
    pub async fn subset_write(
        &self,
        request: &subset::WriteRequest,
        cancel: &AtomicBool,
        progress: &mut (dyn FnMut(usize) + Send),
    ) -> Result<subset::SubsetWritten> {
        let found = lock(&self.subsets)
            .get(&request.subset)
            .cloned()
            .ok_or_else(|| err!(SessionNotFound).subject(&request.subset))?;
        let source = self.session(&found.session_id)?;
        let masker = source.masker.as_ref();
        let Some(target) = &request.target_session else {
            let mut from = source.main().await;
            return guarded(subset::write_file(
                from.as_mut(),
                &found,
                request,
                masker,
                cancel,
                progress,
            ))
            .await;
        };
        let target = self.session(target)?;
        if Arc::ptr_eq(&source, &target) {
            return Err(err!(Unsupported).subject(&found.session_id));
        }
        if target.read_only && !target.writable.load(Ordering::Relaxed) {
            return Err(err!(CopyReadOnly));
        }
        let manual = target.manual.load(Ordering::Relaxed);
        target.pending_changes.store(manual, Ordering::Relaxed);
        self.release_locks().await;
        let mut from = source.main().await;
        let mut to = target.main().await;
        guarded(subset::write(
            from.as_mut(),
            &mut subset::Sink::Session(to.as_mut()),
            manual,
            &found,
            request,
            masker,
            cancel,
            progress,
        ))
        .await
    }

    pub fn subset_forget(&self, id: &str) {
        lock(&self.subsets).remove(id);
    }

    /// Exporte le résultat complet d'une requête, relue en flux sur la connexion de la feuille
    /// (mêmes réglages de session, transaction comprise) ; `export::export_query`.
    pub async fn export_query(
        &self,
        session_id: &str,
        sql: &str,
        path: &Path,
        options: &ExportOptions,
        cancel: &AtomicBool,
        progress: &mut (dyn FnMut(usize) + Send),
    ) -> Result<ExportSummary> {
        let session = self.session(session_id)?;
        let mut driver = session.main().await;
        guarded(export::export_query(
            driver.as_mut(),
            sql,
            path,
            options,
            session.masker.as_ref(),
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
    use std::time::Duration;

    /// Valeur dont la libération attend (une connexion qui se ferme sur un réseau coupé).
    struct SlowDrop(std::sync::mpsc::Sender<std::thread::ThreadId>);

    impl Drop for SlowDrop {
        fn drop(&mut self) {
            std::thread::sleep(Duration::from_millis(300));
            let _ = self.0.send(std::thread::current().id());
        }
    }

    #[test]
    fn liberation_hors_du_fil_appelant() {
        // Sans runtime (fil de l'interface) comme dans un runtime : l'appelant n'attend pas.
        let (tx, rx) = std::sync::mpsc::channel();
        let started = Instant::now();
        release_later(SlowDrop(tx.clone()));
        assert!(started.elapsed() < Duration::from_millis(200));
        let freed = rx.recv_timeout(Duration::from_secs(5)).unwrap();
        assert_ne!(freed, std::thread::current().id());

        let runtime = tokio::runtime::Runtime::new().unwrap();
        runtime.block_on(async {
            let started = Instant::now();
            release_later(SlowDrop(tx));
            assert!(started.elapsed() < Duration::from_millis(200));
        });
        assert_ne!(
            rx.recv_timeout(Duration::from_secs(5)).unwrap(),
            std::thread::current().id()
        );
    }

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
