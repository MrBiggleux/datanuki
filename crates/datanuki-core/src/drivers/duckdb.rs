//! DuckDB (base analytique dans un fichier local, ou en mémoire), compilé avec l'application.
//! Comme pour SQLite, les appels sont bloquants : ils tournent sur un fil dédié. Les valeurs
//! imbriquées (listes, structures, maps) sont affichées dans la syntaxe de DuckDB.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use chrono::{DateTime, Duration, NaiveDate, NaiveTime};
use duckdb::arrow::datatypes::DataType;
use duckdb::types::{TimeUnit, Value as Duck};
use duckdb::{Connection, InterruptHandle};

use crate::attach::{self, AttachTarget, WORKBENCH_FILE};
use crate::datafile::{self, AttachedFile, DataFileKind};
use crate::driver::{
    first_keyword, missing, opens_transaction, returns_rows, transaction_keyword, Canceller, Driver,
};
use crate::plan::{self, Plan};
use crate::types::*;
use crate::{err, Error, Result};

/// Schémas système, ceux de DuckDB et ceux des bases attachées (PostgreSQL, MySQL).
macro_rules! system_schemas {
    () => {
        "('information_schema', 'pg_catalog', 'pg_toast', 'mysql', 'sys', 'performance_schema')"
    };
}

/// Fichier de l'atelier « Données locales » (`attach::WORKBENCH_FILE`), réglé au démarrage de
/// l'application (dossier de ses données).
static WORKBENCH: Mutex<Option<PathBuf>> = Mutex::new(None);

pub fn set_workbench_file(path: PathBuf) {
    *WORKBENCH.lock().unwrap_or_else(|e| e.into_inner()) = Some(path);
}

pub fn workbench_file() -> Option<PathBuf> {
    WORKBENCH.lock().unwrap_or_else(|e| e.into_inner()).clone()
}

pub struct DuckDbDriver {
    conn: Arc<Mutex<OpenBase>>,
    interrupt: Arc<InterruptHandle>,
    /// Validation manuelle : une modification ouvre une transaction (`opens_transaction`).
    manual: bool,
    /// Transaction ouverte, suivie d'après les instructions exécutées (`is_autocommit` de
    /// duckdb-rs répond toujours oui).
    open: bool,
}

/// Connexion et, pour un fichier, sa part dans le registre `SHARED`. L'ordre des champs compte :
/// la connexion se ferme avant que sa part soit rendue, même quand une requête encore en cours
/// survit au pilote ; le fichier ne peut donc pas être rouvert à côté d'une instance vivante.
struct OpenBase {
    conn: Connection,
    _lease: Option<Lease>,
}

/// Part d'une session dans un fichier ouvert (chemin réel), rendue à sa destruction.
struct Lease(PathBuf);

impl Drop for Lease {
    fn drop(&mut self) {
        let mut shared = SHARED.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(i) = shared.iter().position(|(path, ..)| *path == self.0) {
            shared[i].2 -= 1;
            if shared[i].2 == 0 {
                shared.remove(i);
            }
        }
    }
}

/// Fichiers DuckDB ouverts : une seule instance de base par fichier dans l'application (deux
/// instances écriraient le même fichier sans se voir, et l'abîmeraient). Une connexion de
/// plus (autre onglet, atelier ouvert deux fois) est un clone de la première ; l'instance est
/// fermée avec la dernière.
static SHARED: Mutex<Vec<(PathBuf, Connection, usize)>> = Mutex::new(Vec::new());

fn open_shared(file: &Path) -> Result<OpenBase> {
    let real = || file.canonicalize().unwrap_or_else(|_| file.to_path_buf());
    let mut shared = SHARED.lock().unwrap_or_else(|e| e.into_inner());
    let key = real();
    if let Some(entry) = shared.iter_mut().find(|(path, ..)| *path == key) {
        let conn = entry.1.try_clone().map_err(sql_error)?;
        entry.2 += 1;
        return Ok(OpenBase {
            conn,
            _lease: Some(Lease(key)),
        });
    }
    let conn = Connection::open(file).map_err(sql_error)?;
    let root = conn.try_clone().map_err(sql_error)?;
    // Chemin réel relu : il n'existe qu'une fois le fichier créé (lien `/var` de macOS, préfixe
    // `\\?\` de Windows), et c'est lui que trouvera la prochaine ouverture.
    let key = real();
    shared.push((key.clone(), root, 1));
    Ok(OpenBase {
        conn,
        _lease: Some(Lease(key)),
    })
}

/// Crée une base vide (`newdb.rs`), refermée aussitôt.
pub(crate) fn create_file(path: &Path) -> Result<()> {
    let conn = Connection::open(path).map_err(sql_error)?;
    conn.execute_batch("CHECKPOINT").map_err(sql_error)?;
    conn.close().map_err(|(_, e)| sql_error(e))
}

impl DuckDbDriver {
    pub async fn open(config: &ConnectionConfig) -> Result<Self> {
        let file = config.file.trim();
        if file.is_empty() {
            return Err(missing("file"));
        }
        let path = file.to_string();
        let base = blocking(move || {
            if path == ":memory:" {
                return Ok(OpenBase {
                    conn: Connection::open_in_memory().map_err(sql_error)?,
                    _lease: None,
                });
            }
            // Atelier « Données locales » : fichier du dossier de l'application, créé au
            // premier usage.
            let file = if path == WORKBENCH_FILE {
                let file = workbench_file().ok_or_else(|| err!(FileNotFound).subject(&path))?;
                if let Some(dir) = file.parent() {
                    std::fs::create_dir_all(dir)?;
                }
                file
            } else {
                // Fichier existant seulement (pas de base vide créée par une faute de frappe).
                if !Path::new(&path).exists() {
                    return Err(err!(FileNotFound).subject(path));
                }
                PathBuf::from(&path)
            };
            open_shared(&file)
        })
        .await?;
        let interrupt = base.conn.interrupt_handle();
        Ok(Self {
            conn: Arc::new(Mutex::new(base)),
            interrupt,
            manual: false,
            open: false,
        })
    }

    /// Exécute `work` avec la connexion, sur un fil dédié.
    async fn with<T, F>(&self, work: F) -> Result<T>
    where
        T: Send + 'static,
        F: FnOnce(&Connection) -> Result<T> + Send + 'static,
    {
        let conn = self.conn.clone();
        blocking(move || {
            let base = conn
                .lock()
                .map_err(|_| err!(Task).detail("connexion verrouillée"))?;
            work(&base.conn)
        })
        .await
    }

    /// Exécute une instruction, après un BEGIN quand la validation manuelle en ouvre une.
    async fn run(&self, sql: String, begin: bool, max_rows: usize) -> Result<StatementResult> {
        self.with(move |conn| {
            if begin {
                conn.execute_batch("BEGIN TRANSACTION").map_err(sql_error)?;
            }
            let mut stmt = conn.prepare(&sql).map_err(sql_error)?;
            let mut rows = stmt.query([]).map_err(sql_error)?;
            let (names, types) = match rows.as_ref() {
                Some(s) => {
                    let count = s.column_count();
                    (
                        s.column_names(),
                        (0..count).map(|i| s.column_type(i)).collect::<Vec<_>>(),
                    )
                }
                None => (Vec::new(), Vec::new()),
            };
            // INSERT, UPDATE, DELETE : une ligne « Count » ; CREATE, SET… : rien à afficher.
            if changes_rows(&sql) && names.len() == 1 && names[0] == "Count" {
                let count: Option<i64> = match rows.next().map_err(sql_error)? {
                    Some(row) => row.get(0).map_err(sql_error)?,
                    None => None,
                };
                return Ok(StatementResult {
                    affected: Some(count.unwrap_or(0).max(0) as u64),
                    ..StatementResult::default()
                });
            }
            if names.is_empty() || (!returns_rows(&sql) && names == ["Success"]) {
                return Ok(StatementResult {
                    affected: Some(0),
                    ..StatementResult::default()
                });
            }
            let mut result = StatementResult {
                columns: names
                    .iter()
                    .zip(&types)
                    .map(|(name, ty)| ColumnMeta::new(name, type_name(ty), kind_of(ty)))
                    .collect(),
                ..StatementResult::default()
            };
            // TIMESTAMPTZ : instants lus en UTC, décalage ajouté (affichés dans le fuseau du
            // poste par l'interface).
            let zoned: Vec<bool> = types
                .iter()
                .map(|ty| matches!(ty, DataType::Timestamp(_, Some(_))))
                .collect();
            while let Some(row) = rows.next().map_err(sql_error)? {
                if result.rows.len() >= max_rows {
                    result.truncated = true;
                    break;
                }
                let mut values = Vec::with_capacity(names.len());
                for (i, zoned) in zoned.iter().enumerate() {
                    let mut cell = value(row.get::<_, Duck>(i).map_err(sql_error)?);
                    if let (true, Value::Text(text)) = (zoned, &mut cell) {
                        text.push_str("+00:00");
                    }
                    values.push(cell);
                }
                result.rows.push(values);
            }
            Ok(result)
        })
        .await
    }

    async fn end_transaction(&mut self, sql: &'static str) -> Result<()> {
        if self.open {
            let done = self
                .with(move |conn| conn.execute_batch(sql).map_err(sql_error))
                .await;
            self.open = false;
            done?;
        }
        Ok(())
    }

    /// Base et schéma DuckDB d'un schéma nommé par l'interface (paramètres des requêtes du
    /// catalogue) : un schéma de la base courante (`main`), sinon `base.schéma` d'une base
    /// attachée, ou le nom seul d'une base attachée (son schéma par défaut, comme
    /// `base.table` dans une requête).
    async fn scope(&self, schema: &str) -> Result<Vec<String>> {
        let rows = self
            .strings(
                concat!(
                    "SELECT database_name, schema_name FROM duckdb_schemas() \
                     WHERE (database_name = current_database() AND schema_name = $1) \
                     OR (database_name <> current_database() \
                       AND (database_name || '.' || schema_name = $1 OR database_name = $1)) \
                     ORDER BY database_name = current_database() DESC, \
                     database_name || '.' || schema_name = $1 DESC, \
                     schema_name IN ('main', 'public') DESC, \
                     internal OR schema_name IN ",
                    system_schemas!(),
                    ", schema_name LIMIT 1"
                ),
                vec![schema.to_string()],
            )
            .await?;
        match rows.into_iter().next() {
            Some(found) => Ok(found),
            // Schéma inconnu : cherché dans la base courante (réponses vides).
            None => {
                let current = self
                    .strings("SELECT current_database()", Vec::new())
                    .await?
                    .into_iter()
                    .flatten()
                    .next()
                    .unwrap_or_default();
                Ok(vec![current, schema.to_string()])
            }
        }
    }

    /// Lignes d'une requête du catalogue, en texte.
    async fn strings(&self, sql: &'static str, params: Vec<String>) -> Result<Vec<Vec<String>>> {
        self.with(move |conn| {
            let mut stmt = conn.prepare(sql).map_err(sql_error)?;
            let mut rows = stmt
                .query(duckdb::params_from_iter(params.iter()))
                .map_err(sql_error)?;
            let count = rows.as_ref().map_or(0, |s| s.column_count());
            let mut out = Vec::new();
            while let Some(row) = rows.next().map_err(sql_error)? {
                let mut values = Vec::with_capacity(count);
                for i in 0..count {
                    let value: Duck = row.get(i).map_err(sql_error)?;
                    values.push(match value {
                        Duck::Null => String::new(),
                        other => format_value(&other),
                    });
                }
                out.push(values);
            }
            Ok(out)
        })
        .await
    }
}

async fn blocking<T, F>(work: F) -> Result<T>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T> + Send + 'static,
{
    tokio::task::spawn_blocking(work)
        .await
        .map_err(|e| err!(Task).detail(e))?
}

fn sql_error(e: duckdb::Error) -> Error {
    let text = e.to_string();
    if text.contains("INTERRUPT") || text.contains("Interrupted") {
        err!(Cancelled)
    } else {
        err!(Sql).detail(text)
    }
}

fn kind_of(ty: &DataType) -> ValueKind {
    match ty {
        DataType::Boolean => ValueKind::Bool,
        DataType::Int8
        | DataType::Int16
        | DataType::Int32
        | DataType::Int64
        | DataType::UInt8
        | DataType::UInt16
        | DataType::UInt32
        | DataType::UInt64
        | DataType::Float16
        | DataType::Float32
        | DataType::Float64
        | DataType::Decimal128(..)
        | DataType::Decimal256(..) => ValueKind::Number,
        DataType::Date32
        | DataType::Date64
        | DataType::Timestamp(..)
        | DataType::Time32(_)
        | DataType::Time64(_) => ValueKind::Date,
        DataType::Utf8 | DataType::LargeUtf8 | DataType::Utf8View => ValueKind::Text,
        DataType::Binary | DataType::LargeBinary | DataType::FixedSizeBinary(_) => {
            ValueKind::Binary
        }
        DataType::List(_)
        | DataType::LargeList(_)
        | DataType::FixedSizeList(..)
        | DataType::Struct(_)
        | DataType::Map(..) => ValueKind::Json,
        _ => ValueKind::Other,
    }
}

/// Nom lisible d'un type de colonne (types Arrow ramenés aux noms SQL de DuckDB).
fn type_name(ty: &DataType) -> String {
    match ty {
        DataType::Boolean => "BOOLEAN".into(),
        DataType::Int8 => "TINYINT".into(),
        DataType::Int16 => "SMALLINT".into(),
        DataType::Int32 => "INTEGER".into(),
        DataType::Int64 => "BIGINT".into(),
        DataType::UInt8 => "UTINYINT".into(),
        DataType::UInt16 => "USMALLINT".into(),
        DataType::UInt32 => "UINTEGER".into(),
        DataType::UInt64 => "UBIGINT".into(),
        DataType::Float32 => "FLOAT".into(),
        DataType::Float64 => "DOUBLE".into(),
        DataType::Decimal128(p, s) | DataType::Decimal256(p, s) => format!("DECIMAL({p},{s})"),
        DataType::Date32 | DataType::Date64 => "DATE".into(),
        DataType::Timestamp(_, Some(_)) => "TIMESTAMPTZ".into(),
        DataType::Timestamp(..) => "TIMESTAMP".into(),
        DataType::Time32(_) | DataType::Time64(_) => "TIME".into(),
        DataType::Interval(_) => "INTERVAL".into(),
        DataType::Utf8 | DataType::LargeUtf8 | DataType::Utf8View => "VARCHAR".into(),
        DataType::Binary | DataType::LargeBinary | DataType::FixedSizeBinary(_) => "BLOB".into(),
        DataType::List(_) | DataType::LargeList(_) | DataType::FixedSizeList(..) => "LIST".into(),
        DataType::Struct(_) => "STRUCT".into(),
        DataType::Map(..) => "MAP".into(),
        other => format!("{other}"),
    }
}

fn to_micros(unit: TimeUnit, value: i64) -> i64 {
    match unit {
        TimeUnit::Second => value.saturating_mul(1_000_000),
        TimeUnit::Millisecond => value.saturating_mul(1_000),
        TimeUnit::Microsecond => value,
        TimeUnit::Nanosecond => value / 1_000,
    }
}

/// Fraction de seconde sans zéros inutiles (« 12:30:00.25 »).
fn trim_fraction(text: String) -> String {
    match text.split_once('.') {
        Some((base, fraction)) => {
            let fraction = fraction.trim_end_matches('0');
            if fraction.is_empty() {
                base.to_string()
            } else {
                format!("{base}.{fraction}")
            }
        }
        None => text,
    }
}

/// Valeur en texte, dans la syntaxe de DuckDB pour les valeurs imbriquées.
fn format_value(value: &Duck) -> String {
    let nested = |v: &Duck| match v {
        Duck::Text(s) | Duck::Enum(s) => format!("'{}'", s.replace('\'', "''")),
        Duck::Null => "NULL".into(),
        other => format_value(other),
    };
    match value {
        Duck::Null => String::new(),
        Duck::Boolean(b) => b.to_string(),
        Duck::TinyInt(i) => i.to_string(),
        Duck::SmallInt(i) => i.to_string(),
        Duck::Int(i) => i.to_string(),
        Duck::BigInt(i) => i.to_string(),
        Duck::HugeInt(i) => i.to_string(),
        Duck::UHugeInt(i) => i.to_string(),
        Duck::UTinyInt(i) => i.to_string(),
        Duck::USmallInt(i) => i.to_string(),
        Duck::UInt(i) => i.to_string(),
        Duck::UBigInt(i) => i.to_string(),
        Duck::Float(f) => f.to_string(),
        Duck::Double(f) => f.to_string(),
        Duck::Decimal(d) => d.to_string(),
        Duck::Timestamp(unit, v) => DateTime::from_timestamp_micros(to_micros(*unit, *v))
            .map(|t| trim_fraction(t.naive_utc().format("%Y-%m-%d %H:%M:%S%.6f").to_string()))
            .unwrap_or_else(|| v.to_string()),
        Duck::Text(s) | Duck::Enum(s) => s.clone(),
        Duck::Blob(b) | Duck::Geometry(b) => super::hex_preview(b),
        Duck::Date32(days) => NaiveDate::from_ymd_opt(1970, 1, 1)
            .and_then(|epoch| epoch.checked_add_signed(Duration::days(i64::from(*days))))
            .map(|d| d.to_string())
            .unwrap_or_else(|| days.to_string()),
        Duck::Time64(unit, v) => {
            let micros = to_micros(*unit, *v);
            NaiveTime::from_num_seconds_from_midnight_opt(
                (micros / 1_000_000) as u32,
                ((micros % 1_000_000) * 1_000) as u32,
            )
            .map(|t| trim_fraction(t.format("%H:%M:%S%.6f").to_string()))
            .unwrap_or_else(|| v.to_string())
        }
        Duck::Interval {
            months,
            days,
            nanos,
        } => {
            let mut parts = Vec::new();
            if *months != 0 {
                parts.push(format!("{months} months"));
            }
            if *days != 0 {
                parts.push(format!("{days} days"));
            }
            if *nanos != 0 || parts.is_empty() {
                let micros = nanos / 1_000;
                let (sign, micros) = if micros < 0 {
                    ("-", -micros)
                } else {
                    ("", micros)
                };
                let seconds = micros / 1_000_000;
                parts.push(trim_fraction(format!(
                    "{sign}{:02}:{:02}:{:02}.{:06}",
                    seconds / 3600,
                    seconds / 60 % 60,
                    seconds % 60,
                    micros % 1_000_000
                )));
            }
            parts.join(" ")
        }
        Duck::List(items) | Duck::Array(items) => format!(
            "[{}]",
            items.iter().map(nested).collect::<Vec<_>>().join(", ")
        ),
        Duck::Struct(fields) => format!(
            "{{{}}}",
            fields
                .iter()
                .map(|(k, v)| format!("'{k}': {}", nested(v)))
                .collect::<Vec<_>>()
                .join(", ")
        ),
        Duck::Map(entries) => format!(
            "{{{}}}",
            entries
                .iter()
                .map(|(k, v)| format!("{}={}", nested(k), nested(v)))
                .collect::<Vec<_>>()
                .join(", ")
        ),
        Duck::Union(inner) => format_value(inner),
        // Types ajoutés par une version future de DuckDB.
        other => format!("{other:?}"),
    }
}

fn value(raw: Duck) -> Value {
    match raw {
        Duck::Null => Value::Null,
        Duck::Boolean(b) => Value::Bool(b),
        Duck::TinyInt(i) => Value::Int(i.into()),
        Duck::SmallInt(i) => Value::Int(i.into()),
        Duck::Int(i) => Value::Int(i.into()),
        Duck::BigInt(i) => Value::Int(i),
        Duck::UTinyInt(i) => Value::Int(i.into()),
        Duck::USmallInt(i) => Value::Int(i.into()),
        Duck::UInt(i) => Value::Int(i.into()),
        Duck::UBigInt(i) => {
            i64::try_from(i).map_or_else(|_| Value::Text(i.to_string()), Value::Int)
        }
        Duck::Float(f) => Value::Float(f.into()),
        Duck::Double(f) => Value::Float(f),
        Duck::Blob(b) => Value::Bytes(b),
        // Décimaux et très grands entiers : exacts, en texte.
        other => Value::Text(format_value(&other)),
    }
}

/// Instructions qui modifient des lignes : DuckDB renvoie une colonne « Count ».
fn changes_rows(sql: &str) -> bool {
    matches!(
        first_keyword(sql).as_str(),
        "insert" | "update" | "delete" | "merge" | "copy"
    )
}

#[async_trait]
impl Driver for DuckDbDriver {
    fn provider(&self) -> Provider {
        Provider::Duckdb
    }

    async fn server_info(&mut self) -> Result<ServerInfo> {
        self.with(|conn| {
            let (version, schema, database): (String, String, String) = conn
                .query_row(
                    "SELECT version(), current_schema(), current_database()",
                    [],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .map_err(sql_error)?;
            Ok(ServerInfo {
                version: format!("DuckDB {}", version.trim_start_matches('v')),
                default_schema: schema,
                database,
            })
        })
        .await
    }

    async fn execute(&mut self, sql: &str, max_rows: usize) -> Result<StatementResult> {
        let begin = self.manual && !self.open && opens_transaction(sql);
        let effect = transaction_keyword(sql);
        let sql = sql.to_string();
        let result = self.run(sql, begin, max_rows).await;
        // Transaction ouverte par le mode manuel (même si l'instruction échoue : elle reste
        // à annuler), ou par BEGIN, fermée par COMMIT / ROLLBACK.
        self.open |= begin;
        match effect {
            Some(true) if result.is_ok() => self.open = true,
            Some(false) => self.open = false,
            _ => {}
        }
        result
    }

    async fn explain(&mut self, sql: &str, analyze: bool) -> Result<Plan> {
        let read_only = returns_rows(sql);
        let query = if analyze {
            format!("EXPLAIN (ANALYZE, FORMAT JSON) {sql}")
        } else {
            format!("EXPLAIN (FORMAT JSON) {sql}")
        };
        let open = self.open;
        self.with(move |conn| {
            // Plan réel d'une modification : dans une transaction annulée ensuite (DuckDB n'a
            // pas de point de sauvegarde : impossible dans une transaction déjà ouverte).
            let undo = analyze && !read_only;
            if undo {
                if open {
                    return Err(err!(ExplainInTransaction));
                }
                conn.execute_batch("BEGIN TRANSACTION").map_err(sql_error)?;
            }
            let raw = conn.query_row(&query, [], |r| r.get::<_, String>(1));
            if undo {
                conn.execute_batch("ROLLBACK").map_err(sql_error)?;
            }
            plan::parse_duckdb(&raw.map_err(sql_error)?, analyze)
        })
        .await
    }

    async fn schemas(&mut self) -> Result<Vec<SchemaInfo>> {
        // Schémas de la base courante, puis ceux des bases attachées (`base.schéma`).
        let rows = self
            .strings(
                concat!(
                    "SELECT CASE WHEN database_name = current_database() THEN schema_name \
                     ELSE database_name || '.' || schema_name END, \
                     (internal AND schema_name <> 'main') OR schema_name IN ",
                    system_schemas!(),
                    ", database_name = current_database() AND schema_name = current_schema() \
                     FROM duckdb_schemas() WHERE database_name = current_database() \
                     OR database_name IN (SELECT database_name FROM duckdb_databases() \
                       WHERE NOT internal) \
                     ORDER BY database_name <> current_database(), database_name, schema_name"
                ),
                Vec::new(),
            )
            .await?;
        Ok(rows
            .into_iter()
            .map(|r| SchemaInfo {
                is_system: r[1] == "true",
                is_default: r[2] == "true",
                name: r[0].clone(),
            })
            .collect())
    }

    async fn objects(&mut self, schema: &str, kind: ObjectKind) -> Result<Vec<DbObject>> {
        let sql = match kind {
            ObjectKind::Table => {
                "SELECT table_name, NULL, comment FROM duckdb_tables() \
                 WHERE database_name = ? AND schema_name = ? ORDER BY table_name"
            }
            ObjectKind::View => {
                "SELECT view_name, NULL, comment FROM duckdb_views() \
                 WHERE NOT internal AND database_name = ? AND schema_name = ? \
                 ORDER BY view_name"
            }
            ObjectKind::Function => {
                "SELECT DISTINCT function_name, NULL, function_type FROM duckdb_functions() \
                 WHERE NOT internal AND database_name = ? AND schema_name = ? \
                 AND function_type IN ('macro', 'table_macro') ORDER BY function_name"
            }
            ObjectKind::Sequence => {
                "SELECT sequence_name, NULL, NULL FROM duckdb_sequences() \
                 WHERE database_name = ? AND schema_name = ? \
                 ORDER BY sequence_name"
            }
            ObjectKind::Type => {
                "SELECT type_name, NULL, logical_type FROM duckdb_types() \
                 WHERE NOT internal AND database_name = ? AND schema_name = ? \
                 ORDER BY type_name"
            }
            ObjectKind::Index => {
                "SELECT index_name, table_name, CASE WHEN is_unique THEN 'UNIQUE' END \
                 FROM duckdb_indexes() \
                 WHERE database_name = ? AND schema_name = ? ORDER BY index_name"
            }
            _ => return Ok(Vec::new()),
        };
        let rows = self.strings(sql, self.scope(schema).await?).await?;
        Ok(rows
            .into_iter()
            .map(|r| {
                let mut object = DbObject::new(schema, &r[0], kind);
                if !r[1].is_empty() {
                    object = object.parent(&r[1]);
                }
                // Tables et vues : la troisième colonne est leur commentaire.
                if matches!(kind, ObjectKind::Table | ObjectKind::View) {
                    object = object.comment(Some(r[2].clone()));
                } else if !r[2].is_empty() {
                    object = object.detail(&r[2]);
                }
                object
            })
            .collect())
    }

    async fn columns(&mut self, schema: &str, table: &str) -> Result<Vec<ColumnInfo>> {
        let rows = self
            .strings(
                "SELECT c.column_name, c.data_type, c.is_nullable, c.column_default, \
                 EXISTS (SELECT 1 FROM duckdb_constraints() k \
                   WHERE k.database_name = c.database_name AND k.schema_name = c.schema_name \
                   AND k.table_name = c.table_name AND k.constraint_type = 'PRIMARY KEY' \
                   AND list_contains(k.constraint_column_names, c.column_name)), \
                 c.column_default IS NULL, coalesce(c.comment, '') \
                 FROM duckdb_columns() c \
                 WHERE c.database_name = ? AND c.schema_name = ? \
                 AND c.table_name = ? ORDER BY c.column_index",
                [self.scope(schema).await?, vec![table.to_string()]].concat(),
            )
            .await?;
        Ok(rows
            .into_iter()
            .map(|r| ColumnInfo {
                on_update: None,
                name: r[0].clone(),
                data_type: r[1].clone(),
                nullable: r[2] == "true",
                primary_key: r[4] == "true",
                // Pas d'identité dans DuckDB : une séquence en valeur par défaut.
                auto_increment: r[5] != "true" && super::sequence_default(Some(&r[3])),
                default: (r[5] != "true").then(|| r[3].clone()),
                comment: super::comment(Some(r[6].clone())),
            })
            .collect())
    }

    async fn schema_columns(&mut self, schema: &str) -> Result<Vec<TableColumnInfo>> {
        let rows = self
            .strings(
                "SELECT c.table_name, c.column_name, c.data_type, c.is_nullable, c.column_default, \
                 EXISTS (SELECT 1 FROM duckdb_constraints() k \
                   WHERE k.database_name = c.database_name AND k.schema_name = c.schema_name \
                   AND k.table_name = c.table_name AND k.constraint_type = 'PRIMARY KEY' \
                   AND list_contains(k.constraint_column_names, c.column_name)), \
                 c.column_default IS NULL, coalesce(c.comment, ''), coalesce(t.comment, '') \
                 FROM duckdb_columns() c \
                 LEFT JOIN (SELECT database_name, schema_name, table_name, comment FROM duckdb_tables() \
                   UNION ALL SELECT database_name, schema_name, view_name, comment FROM duckdb_views()) t \
                   ON t.database_name = c.database_name AND t.schema_name = c.schema_name \
                   AND t.table_name = c.table_name \
                 WHERE c.database_name = ? AND c.schema_name = ? \
                 ORDER BY c.table_name, c.column_index",
                self.scope(schema).await?,
            )
            .await?;
        Ok(super::group_table_columns(rows.into_iter().map(|r| {
            (
                r[0].clone(),
                super::comment(Some(r[8].clone())),
                ColumnInfo {
                    on_update: None,
                    name: r[1].clone(),
                    data_type: r[2].clone(),
                    nullable: r[3] == "true",
                    primary_key: r[5] == "true",
                    auto_increment: r[6] != "true" && super::sequence_default(Some(&r[4])),
                    default: (r[6] != "true").then(|| r[4].clone()),
                    comment: super::comment(Some(r[7].clone())),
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
        let params = [self.scope(schema).await?, vec![table.to_string()]].concat();
        let rows = match kind {
            ObjectKind::Index => {
                self.strings(
                    "SELECT index_name, CASE WHEN is_unique THEN 'UNIQUE ' ELSE '' END || expressions, \
                     'index' FROM duckdb_indexes() \
                     WHERE database_name = ? AND schema_name = ? AND table_name = ? \
                     UNION ALL \
                     SELECT constraint_name, '(' || array_to_string(constraint_column_names, ', ') || ')', \
                     'primary-key' FROM duckdb_constraints() \
                     WHERE database_name = ? AND schema_name = ? AND table_name = ? \
                     AND constraint_type = 'PRIMARY KEY'",
                    [params.clone(), params].concat(),
                )
                .await?
            }
            ObjectKind::ForeignKey => {
                self.strings(
                    "SELECT constraint_name, constraint_text, 'foreign-key' FROM duckdb_constraints() \
                     WHERE database_name = ? AND schema_name = ? AND table_name = ? \
                     AND constraint_type = 'FOREIGN KEY' ORDER BY constraint_index",
                    params,
                )
                .await?
            }
            ObjectKind::Constraint => {
                self.strings(
                    "SELECT constraint_name, constraint_text, 'constraint' FROM duckdb_constraints() \
                     WHERE database_name = ? AND schema_name = ? AND table_name = ? \
                     AND constraint_type IN ('UNIQUE', 'CHECK') ORDER BY constraint_index",
                    params,
                )
                .await?
            }
            _ => return Ok(Vec::new()),
        };
        Ok(rows
            .into_iter()
            .map(|r| {
                let kind = match r[2].as_str() {
                    "primary-key" => ObjectKind::PrimaryKey,
                    "foreign-key" => ObjectKind::ForeignKey,
                    "constraint" => ObjectKind::Constraint,
                    _ => ObjectKind::Index,
                };
                DbObject::new(schema, &r[0], kind)
                    .parent(table)
                    .detail(&r[1])
            })
            .collect())
    }

    async fn completion(&mut self, schema: &str) -> Result<Vec<TableColumns>> {
        let rows = self
            .strings(
                "SELECT c.table_name, v.view_name IS NOT NULL, c.column_name \
                 FROM duckdb_columns() c LEFT JOIN duckdb_views() v \
                   ON v.database_name = c.database_name AND v.schema_name = c.schema_name \
                   AND v.view_name = c.table_name \
                 WHERE c.database_name = ? AND c.schema_name = ? \
                 ORDER BY c.table_name, c.column_index",
                self.scope(schema).await?,
            )
            .await?;
        Ok(super::group_columns(rows.into_iter().map(|r| {
            let kind = if r[1] == "true" {
                ObjectKind::View
            } else {
                ObjectKind::Table
            };
            (r[0].clone(), kind, r[2].clone())
        })))
    }

    async fn comment(&mut self, object: &DbObject) -> Result<Option<String>> {
        let sql = match object.kind {
            ObjectKind::Table => {
                "SELECT coalesce(comment, '') FROM duckdb_tables() \
                 WHERE database_name = ? AND schema_name = ? AND table_name = ?"
            }
            ObjectKind::View => {
                "SELECT coalesce(comment, '') FROM duckdb_views() \
                 WHERE database_name = ? AND schema_name = ? AND view_name = ?"
            }
            _ => return Ok(None),
        };
        let rows = self
            .strings(
                sql,
                [self.scope(&object.schema).await?, vec![object.name.clone()]].concat(),
            )
            .await?;
        Ok(super::comment(
            rows.into_iter().next().and_then(|r| r.into_iter().next()),
        ))
    }

    async fn table_design(&mut self, schema: &str, table: &str) -> Result<TableDesign> {
        let params = [self.scope(schema).await?, vec![table.to_string()]].concat();
        // Index créés par CREATE INDEX (« [ville, pays] »), puis contraintes UNIQUE.
        let rows = self
            .strings(
                "SELECT index_name, expressions::VARCHAR, is_unique::VARCHAR, 'false' \
                 FROM duckdb_indexes() \
                 WHERE database_name = ? AND schema_name = ? AND table_name = ? \
                 UNION ALL \
                 SELECT constraint_name, constraint_column_names::VARCHAR, 'true', 'true' \
                 FROM duckdb_constraints() \
                 WHERE database_name = ? AND schema_name = ? AND table_name = ? \
                 AND constraint_type = 'UNIQUE' ORDER BY 1",
                [params.clone(), params.clone()].concat(),
            )
            .await?;
        let indexes = rows
            .into_iter()
            .map(|r| IndexInfo {
                name: r[0].clone(),
                columns: r[1]
                    .trim()
                    .trim_start_matches('[')
                    .trim_end_matches(']')
                    .split(", ")
                    .map(|c| c.trim().trim_matches('\'').to_string())
                    .filter(|c| !c.is_empty())
                    .collect(),
                unique: r[2] == "true",
                constraint: r[3] == "true",
            })
            .collect();
        // DuckDB n'applique pas d'action ON DELETE / ON UPDATE.
        let rows = self
            .strings(
                "SELECT constraint_name, unnest(constraint_column_names), schema_name, \
                   referenced_table, unnest(referenced_column_names), 'NO ACTION', 'NO ACTION' \
                 FROM duckdb_constraints() \
                 WHERE database_name = ? AND schema_name = ? AND table_name = ? \
                 AND constraint_type = 'FOREIGN KEY' ORDER BY constraint_index",
                params.clone(),
            )
            .await?;
        let foreign_keys = super::group_foreign_keys(rows.into_iter().map(|mut r| {
            if let Some(cell) = r.get_mut(2) {
                *cell = schema.to_string();
            }
            std::array::from_fn(|i| r.get(i).cloned().unwrap_or_default())
        }));
        let rows = self
            .strings(
                "SELECT constraint_name, expression FROM duckdb_constraints() \
                 WHERE database_name = ? AND schema_name = ? AND table_name = ? \
                 AND constraint_type = 'CHECK' ORDER BY constraint_index",
                params,
            )
            .await?;
        let checks = rows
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

    async fn relations(&mut self, schema: &str) -> Result<Vec<Relation>> {
        let rows = self
            .strings(
                "SELECT constraint_name, schema_name, table_name, \
                   unnest(constraint_column_names), schema_name, referenced_table, \
                   unnest(referenced_column_names) \
                 FROM duckdb_constraints() \
                 WHERE database_name = ? AND schema_name = ? \
                 AND constraint_type = 'FOREIGN KEY' ORDER BY table_name, constraint_index",
                self.scope(schema).await?,
            )
            .await?;
        // Schéma tel que l'interface le nomme (`base.schéma` pour une base attachée).
        Ok(super::group_relations(rows.into_iter().map(|mut r| {
            for i in [1, 4] {
                if let Some(cell) = r.get_mut(i) {
                    *cell = schema.to_string();
                }
            }
            std::array::from_fn(|i| r.get(i).cloned().unwrap_or_default())
        })))
    }

    async fn parameters(&mut self, object: &DbObject) -> Result<Vec<RoutineParameter>> {
        // Macros : des noms de paramètres, sans type.
        let rows = self
            .strings(
                "SELECT unnest(parameters) FROM (SELECT parameters FROM duckdb_functions() \
                 WHERE database_name = ? AND schema_name = ? \
                 AND function_name = ? AND NOT internal LIMIT 1)",
                [self.scope(&object.schema).await?, vec![object.name.clone()]].concat(),
            )
            .await?;
        Ok(rows
            .into_iter()
            .map(|r| RoutineParameter {
                name: r.into_iter().next().unwrap_or_default(),
                data_type: String::new(),
                mode: ParameterMode::In,
            })
            .collect())
    }

    async fn source(&mut self, object: &DbObject) -> Result<String> {
        let params = [self.scope(&object.schema).await?, vec![object.name.clone()]].concat();
        let sql: &'static str = match object.kind {
            ObjectKind::Table => {
                "SELECT sql FROM duckdb_tables() WHERE database_name = ? \
                 AND schema_name = ? AND table_name = ?"
            }
            ObjectKind::View => {
                "SELECT sql FROM duckdb_views() WHERE database_name = ? \
                 AND schema_name = ? AND view_name = ?"
            }
            ObjectKind::Index => {
                "SELECT sql FROM duckdb_indexes() WHERE database_name = ? \
                 AND schema_name = ? AND index_name = ?"
            }
            ObjectKind::Sequence => {
                "SELECT sql FROM duckdb_sequences() WHERE database_name = ? \
                 AND schema_name = ? AND sequence_name = ?"
            }
            ObjectKind::Type => {
                "SELECT 'CREATE TYPE ' || type_name || ' AS ' || logical_type || ';' \
                 FROM duckdb_types() WHERE database_name = ? \
                 AND schema_name = ? AND type_name = ?"
            }
            ObjectKind::Function => {
                "SELECT 'CREATE MACRO ' || function_name || '(' || array_to_string(parameters, ', ') \
                 || ') AS ' || CASE WHEN function_type = 'table_macro' THEN 'TABLE ' ELSE '' END \
                 || macro_definition || ';' \
                 FROM duckdb_functions() WHERE database_name = ? \
                 AND schema_name = ? AND function_name = ?"
            }
            _ => return Err(err!(Unsupported).subject(&object.name)),
        };
        let rows = self.strings(sql, params).await?;
        let texts: Vec<String> = rows
            .into_iter()
            .filter_map(|r| r.into_iter().next())
            .collect();
        if texts.is_empty() {
            return Err(err!(ObjectNotFound).subject(&object.name));
        }
        // Plusieurs surcharges d'une macro : toutes, l'une après l'autre.
        Ok(texts
            .iter()
            .map(|t| {
                let t = t.trim_end();
                if t.ends_with(';') {
                    t.to_string()
                } else {
                    format!("{t};")
                }
            })
            .collect::<Vec<_>>()
            .join("\n\n"))
    }

    async fn attach_data_file(&mut self, path: &str) -> Result<AttachedFile> {
        let path = path.to_string();
        let kind = datafile::kind_of(&path).ok_or_else(|| err!(Unsupported).subject(&path))?;
        // Transaction de la feuille ouverte (validation manuelle) : les objets y entrent ;
        // sinon tout ou rien.
        let own = !self.open;
        self.with(move |conn| {
            if !Path::new(&path).is_file() {
                return Err(err!(FileNotFound).subject(path));
            }
            let mut taken = Vec::new();
            {
                let mut stmt = conn
                    .prepare(
                        "SELECT table_name FROM information_schema.tables \
                         WHERE table_schema = current_schema()",
                    )
                    .map_err(sql_error)?;
                let mut rows = stmt.query([]).map_err(sql_error)?;
                while let Some(row) = rows.next().map_err(sql_error)? {
                    taken.push(row.get::<_, String>(0).map_err(sql_error)?);
                }
            }
            let stem = datafile::file_stem(&path);
            let mut statements = Vec::new();
            let mut objects = Vec::new();
            if kind == DataFileKind::Workbook {
                let sheets = datafile::read_workbook(&path)?;
                let single = sheets.len() == 1;
                for sheet in &sheets {
                    let base = if single {
                        stem.clone()
                    } else {
                        format!("{stem}_{}", sheet.sheet)
                    };
                    let name = datafile::object_name(&base, &mut taken);
                    statements.extend(datafile::sheet_statements(&name, sheet));
                    objects.push(name);
                }
            } else {
                let name = datafile::object_name(&stem, &mut taken);
                statements.extend(datafile::view_sql(&name, &path, kind));
                objects.push(name);
            }
            if own {
                conn.execute_batch("BEGIN TRANSACTION").map_err(sql_error)?;
            }
            for sql in &statements {
                if let Err(e) = conn.execute_batch(sql) {
                    if own {
                        let _ = conn.execute_batch("ROLLBACK");
                    }
                    return Err(sql_error(e).subject(path));
                }
            }
            if own {
                conn.execute_batch("COMMIT").map_err(sql_error)?;
            }
            Ok(AttachedFile {
                path,
                kind,
                objects,
            })
        })
        .await
    }

    async fn attach_database(
        &mut self,
        base: &str,
        target: &AttachTarget,
        install: bool,
    ) -> Result<String> {
        let base = base.to_string();
        let target = target.clone();
        self.with(move |conn| {
            if let (Some(extension), Some(id)) =
                (target.kind.extension(), target.kind.extension_id())
            {
                let installed: bool = conn
                    .query_row(
                        "SELECT coalesce(bool_or(installed), false) FROM duckdb_extensions() \
                         WHERE extension_name = ?",
                        [id],
                        |row| row.get(0),
                    )
                    .map_err(sql_error)?;
                if !installed {
                    // Téléchargement (extensions.duckdb.org) seulement avec l'accord donné.
                    if !install {
                        return Err(err!(ExtensionMissing).subject(extension));
                    }
                    conn.execute_batch(&format!("INSTALL {extension}"))
                        .map_err(|e| sql_error(e).subject(extension))?;
                }
                conn.execute_batch(&format!("LOAD {extension}"))
                    .map_err(|e| sql_error(e).subject(extension))?;
            }
            let mut taken = Vec::new();
            {
                let mut stmt = conn
                    .prepare("SELECT database_name FROM duckdb_databases()")
                    .map_err(sql_error)?;
                let mut rows = stmt.query([]).map_err(sql_error)?;
                while let Some(row) = rows.next().map_err(sql_error)? {
                    taken.push(row.get::<_, String>(0).map_err(sql_error)?);
                }
            }
            let alias = datafile::object_name(&base, &mut taken);
            let (secret, sql) = attach::attach_sql(&alias, &target);
            let attached = match &secret {
                Some(secret) => conn
                    .execute_batch(secret)
                    .and_then(|()| conn.execute_batch(&sql)),
                None => conn.execute_batch(&sql),
            };
            // Secret supprimé quoi qu'il arrive : l'extension garde la connexion ouverte.
            if secret.is_some() {
                conn.execute_batch(&attach::drop_secret_sql())
                    .map_err(sql_error)?;
            }
            attached.map_err(|e| sql_error(e).subject(&base))?;
            Ok(alias)
        })
        .await
    }

    async fn detach_database(&mut self, alias: &str) -> Result<()> {
        let sql = format!("DETACH DATABASE IF EXISTS {}", datafile::quote_ident(alias));
        self.with(move |conn| conn.execute_batch(&sql).map_err(sql_error))
            .await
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
        Some(Arc::new(DuckDbCanceller(self.interrupt.clone())))
    }
}

struct DuckDbCanceller(Arc<InterruptHandle>);

#[async_trait]
impl Canceller for DuckDbCanceller {
    async fn cancel(&self) -> Result<()> {
        self.0.interrupt();
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn config(file: &str) -> ConnectionConfig {
        ConnectionConfig {
            id: "duck".into(),
            name: "duck".into(),
            provider: Provider::Duckdb,
            host: String::new(),
            port: None,
            database: String::new(),
            username: String::new(),
            file: file.into(),
            ssl: SslMode::Disable,
            integrated: false,
            color: None,
            folder: None,
            schema_filter: None,
            schema: None,
            privilege: None,
            tags: Vec::new(),
            connection_string: None,
            client_id: None,
            sid: false,
            environment: None,
            read_only: false,
            diagnostics_pack: false,
            encrypted: false,
            masking: None,
            ssh: None,
            entra: None,
        }
    }

    #[tokio::test]
    async fn duckdb_end_to_end() {
        let mut db = DuckDbDriver::open(&config(":memory:")).await.unwrap();
        let info = db.server_info().await.unwrap();
        assert!(info.version.starts_with("DuckDB "));
        assert_eq!(info.default_schema, "main");

        for sql in [
            "CREATE TYPE humeur AS ENUM ('bien', 'moyen')",
            "CREATE TABLE villes (id INTEGER PRIMARY KEY, nom VARCHAR NOT NULL, \
             pop DECIMAL(12,2), fondee DATE, tags VARCHAR[], h humeur)",
            "CREATE INDEX idx_villes_nom ON villes (nom)",
            "CREATE MACRO double_pop(x) AS x * 2",
            "CREATE VIEW grandes AS SELECT * FROM villes WHERE pop > 100000",
        ] {
            db.execute(sql, 10).await.unwrap();
        }
        let inserted = db
            .execute(
                "INSERT INTO villes VALUES (1, 'Lyon', 522250.5, DATE '0043-10-09', ['gones'], 'bien'), \
                 (2, 'Annecy', 131000, NULL, [], NULL)",
                10,
            )
            .await
            .unwrap();
        assert_eq!(inserted.affected, Some(2));

        let result = db
            .execute(
                "SELECT nom, pop, fondee, tags, h, {'a': 1} AS s, INTERVAL 90 MINUTE AS d \
                 FROM villes ORDER BY id",
                1,
            )
            .await
            .unwrap();
        assert!(result.truncated);
        assert_eq!(result.columns[1].kind, ValueKind::Number);
        assert_eq!(
            result.rows[0],
            vec![
                Value::Text("Lyon".into()),
                Value::Text("522250.50".into()),
                Value::Text("0043-10-09".into()),
                Value::Text("['gones']".into()),
                Value::Text("bien".into()),
                Value::Text("{'a': 1}".into()),
                Value::Text("01:30:00".into()),
            ]
        );

        // TIMESTAMPTZ : l'instant en UTC, avec son décalage.
        db.execute("SET TimeZone = 'Europe/Paris'", 1)
            .await
            .unwrap();
        let zoned = db
            .execute(
                "SELECT TIMESTAMPTZ '2026-10-21 08:30:00+02' AS t, TIMESTAMP '2026-10-21 08:30' AS n",
                1,
            )
            .await
            .unwrap();
        assert_eq!(zoned.columns[0].type_name, "TIMESTAMPTZ");
        assert_eq!(
            zoned.rows[0],
            vec![
                Value::Text("2026-10-21 06:30:00+00:00".into()),
                Value::Text("2026-10-21 08:30:00".into()),
            ]
        );

        let tables = db.objects("main", ObjectKind::Table).await.unwrap();
        assert_eq!(tables[0].name, "villes");
        let columns = db.columns("main", "villes").await.unwrap();
        assert!(columns[0].primary_key && !columns[1].nullable);
        let all = db.schema_columns("main").await.unwrap();
        let villes = all.iter().find(|t| t.table == "villes").unwrap();
        assert_eq!(villes.columns, columns);
        // Pas d'identité dans DuckDB : une séquence en valeur par défaut.
        assert!(!columns[0].auto_increment);
        for sql in [
            "CREATE SEQUENCE seq_tickets",
            "CREATE TABLE tickets (id INTEGER DEFAULT nextval('seq_tickets') PRIMARY KEY, t VARCHAR)",
        ] {
            db.execute(sql, 10).await.unwrap();
        }
        let tickets = db.columns("main", "tickets").await.unwrap();
        assert!(tickets[0].auto_increment && !tickets[1].auto_increment);

        // Commentaires : table, colonne, vue ; COMMENT … IS NULL les retire.
        for sql in [
            "COMMENT ON TABLE villes IS 'Villes et leur population'",
            "COMMENT ON COLUMN villes.nom IS 'Nom usuel'",
            "COMMENT ON VIEW grandes IS 'Plus de 100 000 habitants'",
        ] {
            db.execute(sql, 10).await.unwrap();
        }
        let villes = DbObject::new("main", "villes", ObjectKind::Table);
        assert_eq!(
            db.comment(&villes).await.unwrap().as_deref(),
            Some("Villes et leur population")
        );
        let grandes = DbObject::new("main", "grandes", ObjectKind::View);
        assert_eq!(
            db.comment(&grandes).await.unwrap().as_deref(),
            Some("Plus de 100 000 habitants")
        );
        let tables = db.objects("main", ObjectKind::Table).await.unwrap();
        let listed = tables.iter().find(|t| t.name == "villes").unwrap();
        assert_eq!(listed.comment.as_deref(), Some("Villes et leur population"));
        assert_eq!(listed.detail, None);
        let views = db.objects("main", ObjectKind::View).await.unwrap();
        assert_eq!(
            views[0].comment.as_deref(),
            Some("Plus de 100 000 habitants")
        );
        let columns = db.columns("main", "villes").await.unwrap();
        assert_eq!(columns[1].comment.as_deref(), Some("Nom usuel"));
        assert_eq!(columns[0].comment, None);
        let all = db.schema_columns("main").await.unwrap();
        let described = all.iter().find(|t| t.table == "villes").unwrap();
        assert_eq!(
            described.comment.as_deref(),
            Some("Villes et leur population")
        );
        assert_eq!(described.columns[1].comment.as_deref(), Some("Nom usuel"));
        db.execute("COMMENT ON COLUMN villes.nom IS NULL", 10)
            .await
            .unwrap();
        assert_eq!(db.columns("main", "villes").await.unwrap()[1].comment, None);
        let indexes = db
            .table_objects("main", "villes", ObjectKind::Index)
            .await
            .unwrap();
        assert!(indexes.iter().any(|i| i.name == "idx_villes_nom"));
        assert!(indexes.iter().any(|i| i.kind == ObjectKind::PrimaryKey));
        db.execute(
            "CREATE TABLE habitants (id INTEGER, ville INTEGER REFERENCES villes(id))",
            1,
        )
        .await
        .unwrap();
        let relations = db.relations("main").await.unwrap();
        assert_eq!(relations[0].table, "habitants");
        assert_eq!(relations[0].columns, ["ville"]);
        assert_eq!(relations[0].ref_table, "villes");
        assert_eq!(relations[0].ref_columns, ["id"]);
        for sql in [
            "CREATE TABLE quartiers (id INTEGER PRIMARY KEY, ville INTEGER REFERENCES villes(id), \
             code VARCHAR UNIQUE, surface DOUBLE CHECK (surface > 0))",
            "CREATE INDEX idx_quartiers ON quartiers (code, surface)",
        ] {
            db.execute(sql, 1).await.unwrap();
        }
        let design = db.table_design("main", "quartiers").await.unwrap();
        let index = design
            .indexes
            .iter()
            .find(|i| i.name == "idx_quartiers")
            .unwrap();
        assert_eq!(index.columns, ["code", "surface"], "{:?}", design.indexes);
        let unique = design.indexes.iter().find(|i| i.constraint).unwrap();
        assert_eq!(unique.columns, ["code"], "{:?}", design.indexes);
        assert_eq!(design.foreign_keys[0].columns, ["ville"]);
        assert_eq!(design.foreign_keys[0].ref_table, "villes");
        assert!(
            design.checks[0].expression.contains("surface > 0"),
            "{:?}",
            design.checks
        );
        let macros = db.objects("main", ObjectKind::Function).await.unwrap();
        assert_eq!(macros[0].name, "double_pop");
        let source = db.source(&macros[0]).await.unwrap();
        let parameters = db.parameters(&macros[0]).await.unwrap();
        assert_eq!(parameters[0].name, "x");
        assert!(
            source.starts_with("CREATE MACRO double_pop(x) AS"),
            "{source}"
        );
        let view = db
            .source(&DbObject::new("main", "grandes", ObjectKind::View))
            .await
            .unwrap();
        assert!(view.contains("pop > 100000"), "{view}");
        let completion = db.completion("main").await.unwrap();
        assert!(completion
            .iter()
            .any(|t| t.table == "grandes" && t.kind == ObjectKind::View));

        let plan = db
            .explain("SELECT nom FROM villes WHERE pop > 1", false)
            .await
            .unwrap();
        assert!(!plan.root.operation.is_empty());
        let analyzed = db
            .explain("UPDATE villes SET pop = pop + 1", true)
            .await
            .unwrap();
        assert!(analyzed.analyzed);
        assert!(!analyzed.statistics.is_empty());
        // ANALYZE d'une modification : annulée.
        let pop = db
            .execute("SELECT pop FROM villes WHERE id = 2", 1)
            .await
            .unwrap();
        assert_eq!(pop.rows[0][0], Value::Text("131000.00".into()));
    }

    #[tokio::test]
    async fn data_files_become_views_and_tables() {
        let dir = tempfile::tempdir().unwrap();
        let path = |name: &str| dir.path().join(name).to_string_lossy().into_owned();
        std::fs::write(
            path("ventes 2024.csv"),
            "id,produit,qte\n1,Thé,3\n2,Café,5\n",
        )
        .unwrap();
        std::fs::write(
            path("clients.jsonl"),
            "{\"id\": 1, \"nom\": \"Ada\"}\n{\"id\": 2, \"nom\": \"Linus\"}\n",
        )
        .unwrap();
        let xlsx = path("Budget.xlsx");
        let mut book = rust_xlsxwriter::Workbook::new();
        let sheet = book.add_worksheet().set_name("Charges").unwrap();
        sheet.write(0, 0, "Poste").unwrap();
        sheet.write(0, 1, "Montant").unwrap();
        sheet.write(1, 0, "Loyer").unwrap();
        sheet.write(1, 1, 950.5).unwrap();
        sheet.write(2, 0, "Eau").unwrap();
        sheet.write(2, 1, 30).unwrap();
        book.add_worksheet().set_name("Vide").unwrap();
        let sheet = book.add_worksheet().set_name("Recettes").unwrap();
        sheet.write(0, 0, "Mois").unwrap();
        sheet.write(1, 0, "Janvier").unwrap();
        book.save(&xlsx).unwrap();

        let mut db = DuckDbDriver::open(&config(":memory:")).await.unwrap();
        // Lecteurs CSV, JSON et Parquet compilés avec l'application (features `json` et
        // `parquet` de la crate) : rien à télécharger ni à installer.
        for sql in [
            "SET autoinstall_known_extensions = false",
            "SET autoload_known_extensions = false",
        ] {
            db.execute(sql, 1).await.unwrap();
        }
        // Un Parquet produit par DuckDB lui-même, sans réseau.
        let parquet = path("stock.parquet");
        db.execute(
            &format!(
                "COPY (SELECT 1 AS id, 'Thé' AS produit) TO {} (FORMAT parquet)",
                datafile::quote_text(&parquet)
            ),
            10,
        )
        .await
        .unwrap();

        let csv = db.attach_data_file(&path("ventes 2024.csv")).await.unwrap();
        assert_eq!(csv.kind, DataFileKind::Csv);
        assert_eq!(csv.objects, ["ventes_2024"]);
        let again = db.attach_data_file(&path("ventes 2024.csv")).await.unwrap();
        assert_eq!(again.objects, ["ventes_2024_2"]);
        let json = db.attach_data_file(&path("clients.jsonl")).await.unwrap();
        assert_eq!(json.objects, ["clients"]);
        let pq = db.attach_data_file(&parquet).await.unwrap();
        assert_eq!(pq.objects, ["stock"]);
        let book = db.attach_data_file(&xlsx).await.unwrap();
        assert_eq!(book.kind, DataFileKind::Workbook);
        assert_eq!(book.objects, ["Budget_Charges", "Budget_Recettes"]);

        let joined = db
            .execute(
                "SELECT v.produit, v.qte, c.nom FROM ventes_2024 v \
                 JOIN clients c ON c.id = v.id JOIN stock s ON s.produit = v.produit",
                10,
            )
            .await
            .unwrap();
        assert_eq!(
            joined.rows,
            [vec![
                Value::Text("Thé".into()),
                Value::Int(3),
                Value::Text("Ada".into())
            ]]
        );
        let charges = db
            .execute(
                "SELECT Poste, Montant FROM Budget_Charges ORDER BY Montant",
                10,
            )
            .await
            .unwrap();
        assert_eq!(charges.rows[0][0], Value::Text("Eau".into()));
        assert_eq!(charges.rows[1][1], Value::Float(950.5));

        let missing = db.attach_data_file(&path("absent.csv")).await.unwrap_err();
        assert_eq!(missing.code, crate::ErrorCode::FileNotFound);
        let other = db.attach_data_file(&path("notes.txt")).await.unwrap_err();
        assert_eq!(other.code, crate::ErrorCode::Unsupported);
    }
}
