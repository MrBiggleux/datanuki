//! SQLite (rusqlite, SQLite compilé avec l'application). Les appels sont bloquants : ils
//! tournent sur un fil dédié (`spawn_blocking`) pour ne pas bloquer le moteur.
//!
//! Fichiers chiffrés : le SQLite compilé est celui de SQLCipher. La clé (phrase secrète ou clé
//! brute) arrive comme un mot de passe ; la version du format (4 à 1) est trouvée à l'essai.
//! Coffre Vaultee : la clé est tirée du keystore voisin (`vaultee.rs`).

use std::io::Read;
use std::path::Path;
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use rusqlite::types::ValueRef;
use rusqlite::{Connection, InterruptHandle, OpenFlags};

use crate::driver::{missing, opens_transaction, Canceller, Driver};
use crate::plan::{self, Plan};
use crate::types::*;
use crate::{err, vaultee, Error, ErrorCode, Result};

pub struct SqliteDriver {
    conn: Arc<Mutex<Connection>>,
    interrupt: Arc<InterruptHandle>,
    /// Validation manuelle : une modification ouvre une transaction (`opens_transaction`).
    manual: bool,
    /// Fichier chiffré, ouvert avec sa clé.
    encrypted: bool,
}

impl SqliteDriver {
    pub async fn open(config: &ConnectionConfig, password: &str) -> Result<Self> {
        let file = config.file.trim();
        if file.is_empty() {
            return Err(missing("file"));
        }
        let path = file.to_string();
        let password = password.to_string();
        let declared = config.is_encrypted_file();
        let (conn, encrypted) = blocking(move || {
            // Base en mémoire, ou fichier existant (pas de création silencieuse d'un fichier
            // vide à cause d'une faute de frappe dans le chemin).
            if path != ":memory:" && !Path::new(&path).exists() {
                return Err(err!(FileNotFound).subject(path));
            }
            let conn = match content(&path) {
                // Fichier vide déclaré chiffré : la clé vaudra pour ce qui y sera écrit.
                Content::Empty if declared => match keys(&password).first() {
                    Some(key) => unlock(&path, key, FORMATS[0]),
                    None => Err(err!(DatabaseEncrypted).subject(path)),
                },
                // Déclaré chiffré à tort : à dire, plutôt que de laisser croire qu'il l'est.
                Content::Plain if declared => Err(err!(DatabaseNotEncrypted).subject(path)),
                Content::Empty | Content::Plain => {
                    return open_file(&path).map(|conn| (conn, false))
                }
                Content::Other if password.is_empty() => Err(err!(DatabaseEncrypted).subject(path)),
                Content::Other => open_encrypted(&path, &password),
            }?;
            Ok((conn, true))
        })
        .await?;
        let interrupt = Arc::new(conn.get_interrupt_handle());
        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
            interrupt,
            manual: false,
            encrypted,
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
            let conn = conn
                .lock()
                .map_err(|_| err!(Task).detail("connexion verrouillée"))?;
            work(&conn)
        })
        .await
    }
}

fn open_file(path: &str) -> Result<Connection> {
    let flags = OpenFlags::SQLITE_OPEN_READ_WRITE
        | OpenFlags::SQLITE_OPEN_URI
        | OpenFlags::SQLITE_OPEN_NO_MUTEX;
    Connection::open_with_flags(path, flags).map_err(sql_error)
}

/// Crée une base vide, chiffrée par SQLCipher si `password` est donné (`newdb.rs`) : son en-tête
/// est écrit, pour que le fichier soit reconnu comme une base par tous les outils.
pub(crate) fn create_file(path: &Path, password: Option<&str>) -> Result<()> {
    let flags = OpenFlags::SQLITE_OPEN_READ_WRITE
        | OpenFlags::SQLITE_OPEN_CREATE
        | OpenFlags::SQLITE_OPEN_NO_MUTEX;
    let conn = Connection::open_with_flags(path, flags).map_err(sql_error)?;
    if let Some(key) = password.and_then(|p| keys(p).into_iter().next()) {
        // Sans détail : le message de SQLite pourrait citer la clé.
        conn.pragma_update(None, "key", key)
            .map_err(|_| err!(Sql).subject("PRAGMA key"))?;
    }
    conn.execute_batch("CREATE TABLE datanuki_new (x); DROP TABLE datanuki_new; VACUUM;")
        .map_err(sql_error)
}

/// Ce que dit le début d'un fichier.
#[derive(Debug, PartialEq, Eq)]
enum Content {
    /// Base en mémoire, fichier vide (base neuve) ou illisible (SQLite dira pourquoi).
    Empty,
    /// En-tête de SQLite.
    Plain,
    /// Autre chose : SQLCipher chiffre tout le fichier, en-tête compris.
    Other,
}

fn content(path: &str) -> Content {
    let mut start = Vec::with_capacity(16);
    let read = std::fs::File::open(path).and_then(|f| f.take(16).read_to_end(&mut start));
    match read {
        Ok(n) if n > 0 => match start.starts_with(b"SQLite format 3\0") {
            true => Content::Plain,
            false => Content::Other,
        },
        _ => Content::Empty,
    }
}

/// Le fichier est-il chiffré (ou étranger à SQLite) ? Pour proposer la saisie de la clé dès le
/// choix du fichier.
pub fn looks_encrypted(path: &Path) -> bool {
    path.to_str().is_some_and(|p| content(p) == Content::Other)
}

/// Versions du format de SQLCipher (`cipher_compatibility`), la plus courante d'abord.
const FORMATS: [u8; 4] = [4, 3, 2, 1];

/// Valeurs de `PRAGMA key` à essayer. Clé brute : `x'…'` comme SQLCipher, `0x…` comme DB Browser,
/// ou les seuls 64 chiffres hexadécimaux (96 avec le sel) ; une phrase secrète peut avoir cette
/// dernière forme : essayée ensuite.
fn keys(password: &str) -> Vec<String> {
    let text = password.trim();
    let raw = |hex: &str| {
        (matches!(hex.len(), 64 | 96) && hex.bytes().all(|b| b.is_ascii_hexdigit()))
            .then(|| format!("x'{hex}'"))
    };
    let quoted = text
        .strip_prefix(['x', 'X'])
        .and_then(|t| t.strip_prefix('\''))
        .and_then(|t| t.strip_suffix('\''));
    let marked = quoted.or_else(|| text.strip_prefix("0x"));
    if let Some(key) = marked.and_then(raw) {
        return vec![key];
    }
    let phrase = (!password.is_empty()).then(|| password.to_string());
    raw(text).into_iter().chain(phrase).collect()
}

fn open_encrypted(path: &str, password: &str) -> Result<Connection> {
    let vault = vaultee::raw_key(path, password);
    for key in vault.into_iter().chain(keys(password)) {
        for format in FORMATS {
            match unlock(path, &key, format) {
                Err(e) if e.code == ErrorCode::DatabaseKeyRejected => {}
                done => return done,
            }
        }
    }
    Err(err!(DatabaseKeyRejected).subject(path))
}

/// Ouvre le fichier avec cette clé et cette version du format, et le vérifie par une première
/// lecture : SQLCipher accepte n'importe quelle clé jusque-là.
fn unlock(path: &str, key: &str, format: u8) -> Result<Connection> {
    let conn = open_file(path)?;
    // Sans détail : le message de SQLite pourrait citer l'instruction, donc la clé.
    let refused = |_| err!(Sql).subject("PRAGMA key");
    // Un essai refusé n'est pas une erreur à écrire sur la sortie de l'application.
    conn.pragma_update(None, "cipher_log_level", "NONE")
        .map_err(refused)?;
    conn.pragma_update(None, "key", key).map_err(refused)?;
    if format != FORMATS[0] {
        conn.pragma_update(None, "cipher_compatibility", format)
            .map_err(refused)?;
    }
    match conn.query_row("SELECT count(*) FROM sqlite_master", [], |_| Ok(())) {
        Ok(()) => Ok(conn),
        Err(rusqlite::Error::SqliteFailure(code, _))
            if code.code == rusqlite::ErrorCode::NotADatabase =>
        {
            Err(err!(DatabaseKeyRejected).subject(path))
        }
        Err(e) => Err(sql_error(e)),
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

fn sql_error(e: rusqlite::Error) -> Error {
    match &e {
        rusqlite::Error::SqliteFailure(code, _)
            if code.code == rusqlite::ErrorCode::OperationInterrupted =>
        {
            err!(Cancelled)
        }
        rusqlite::Error::SqliteFailure(code, _) if code.code == rusqlite::ErrorCode::CannotOpen => {
            err!(FileNotFound).detail(e)
        }
        _ => err!(Sql).detail(e),
    }
}

fn kind_of(decl: Option<&str>) -> ValueKind {
    let Some(decl) = decl else {
        return ValueKind::Other;
    };
    let decl = decl.to_ascii_lowercase();
    // Règles d'affinité de SQLite (https://sqlite.org/datatype3.html), plus les dates.
    if decl.contains("int")
        || ["real", "floa", "doub", "num", "dec"]
            .iter()
            .any(|k| decl.contains(k))
    {
        ValueKind::Number
    } else if decl.contains("bool") {
        ValueKind::Bool
    } else if decl.contains("date") || decl.contains("time") {
        ValueKind::Date
    } else if decl.contains("blob") {
        ValueKind::Binary
    } else if decl.contains("json") {
        ValueKind::Json
    } else {
        ValueKind::Text
    }
}

fn value(v: ValueRef) -> Value {
    match v {
        ValueRef::Null => Value::Null,
        ValueRef::Integer(i) => Value::Int(i),
        ValueRef::Real(f) => Value::Float(f),
        ValueRef::Text(t) => Value::Text(String::from_utf8_lossy(t).into_owned()),
        ValueRef::Blob(b) => Value::Bytes(b.to_vec()),
    }
}

fn quote(name: &str) -> String {
    format!("\"{}\"", name.replace('"', "\"\""))
}

#[async_trait]
impl Driver for SqliteDriver {
    fn provider(&self) -> Provider {
        Provider::Sqlite
    }

    async fn server_info(&mut self) -> Result<ServerInfo> {
        let encrypted = self.encrypted;
        self.with(move |conn| {
            let text = |sql: &str| {
                conn.query_row(sql, [], |r| r.get::<_, String>(0))
                    .map_err(sql_error)
            };
            let mut version = format!("SQLite {}", text("select sqlite_version()")?);
            if encrypted {
                // « 4.20.0 community » : le numéro seul.
                let cipher = text("PRAGMA cipher_version")?;
                let number = cipher.split_whitespace().next().unwrap_or_default();
                version.push_str(&format!(" (SQLCipher {number})"));
            }
            Ok(ServerInfo {
                version,
                default_schema: "main".into(),
                database: String::new(),
            })
        })
        .await
    }

    async fn execute(&mut self, sql: &str, max_rows: usize) -> Result<StatementResult> {
        let begin = self.manual && opens_transaction(sql);
        let sql = sql.to_string();
        self.with(move |conn| {
            if begin && conn.is_autocommit() {
                conn.execute_batch("BEGIN").map_err(sql_error)?;
            }
            let mut stmt = conn.prepare(&sql).map_err(sql_error)?;
            if stmt.column_count() == 0 {
                let affected = stmt.execute([]).map_err(sql_error)?;
                return Ok(StatementResult {
                    affected: Some(affected as u64),
                    ..StatementResult::default()
                });
            }
            let mut columns: Vec<ColumnMeta> = stmt
                .columns()
                .map(|c| {
                    let decl = c.decl_type();
                    ColumnMeta::new(c.name(), decl.unwrap_or_default(), kind_of(decl))
                })
                .collect();
            let count = columns.len();
            let mut rows = Vec::new();
            let mut truncated = false;
            let mut query = stmt.query([]).map_err(sql_error)?;
            while let Some(row) = query.next().map_err(sql_error)? {
                if rows.len() >= max_rows {
                    truncated = true;
                    break;
                }
                let mut values = Vec::with_capacity(count);
                for i in 0..count {
                    values.push(value(row.get_ref(i).map_err(sql_error)?));
                }
                rows.push(values);
            }
            // Expressions sans type déclaré : déduit des valeurs.
            for (i, column) in columns.iter_mut().enumerate() {
                if column.kind == ValueKind::Other {
                    column.kind = match rows.iter().map(|r| &r[i]).find(|v| **v != Value::Null) {
                        Some(Value::Int(_) | Value::Float(_)) => ValueKind::Number,
                        Some(Value::Text(_)) => ValueKind::Text,
                        _ => ValueKind::Other,
                    };
                }
            }
            Ok(StatementResult {
                columns,
                rows,
                truncated,
                ..StatementResult::default()
            })
        })
        .await
    }

    async fn explain(&mut self, sql: &str, _analyze: bool) -> Result<Plan> {
        let sql = format!("EXPLAIN QUERY PLAN {sql}");
        self.with(move |conn| {
            let mut stmt = conn.prepare(&sql).map_err(sql_error)?;
            let rows = stmt
                .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(3)?)))
                .map_err(sql_error)?
                .collect::<rusqlite::Result<Vec<(i64, i64, String)>>>()
                .map_err(sql_error)?;
            Ok(plan::from_sqlite_rows(&rows))
        })
        .await
    }

    async fn schemas(&mut self) -> Result<Vec<SchemaInfo>> {
        self.with(|conn| {
            let mut stmt = conn.prepare("PRAGMA database_list").map_err(sql_error)?;
            let names = stmt
                .query_map([], |r| r.get::<_, String>(1))
                .map_err(sql_error)?
                .collect::<rusqlite::Result<Vec<_>>>()
                .map_err(sql_error)?;
            Ok(names
                .into_iter()
                .map(|name| SchemaInfo {
                    is_default: name == "main",
                    is_system: name == "temp",
                    name,
                })
                .collect())
        })
        .await
    }

    async fn objects(&mut self, schema: &str, kind: ObjectKind) -> Result<Vec<DbObject>> {
        let type_name = match kind {
            ObjectKind::Table => "table",
            ObjectKind::View => "view",
            ObjectKind::Index => "index",
            ObjectKind::Trigger => "trigger",
            _ => return Ok(Vec::new()),
        };
        let schema = schema.to_string();
        self.with(move |conn| {
            let sql = format!(
                "SELECT name, tbl_name FROM {}.sqlite_master WHERE type = ?1 \
                 AND name NOT LIKE 'sqlite_%' ORDER BY name COLLATE NOCASE",
                quote(&schema)
            );
            let mut stmt = conn.prepare(&sql).map_err(sql_error)?;
            let objects = stmt
                .query_map([type_name], |r| {
                    Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
                })
                .map_err(sql_error)?
                .collect::<rusqlite::Result<Vec<_>>>()
                .map_err(sql_error)?
                .into_iter()
                .map(|(name, table)| {
                    let object = DbObject::new(&schema, &name, kind);
                    if matches!(kind, ObjectKind::Index | ObjectKind::Trigger) {
                        object.parent(table)
                    } else {
                        object
                    }
                })
                .collect();
            Ok(objects)
        })
        .await
    }

    async fn columns(&mut self, schema: &str, table: &str) -> Result<Vec<ColumnInfo>> {
        let sql = format!("PRAGMA {}.table_xinfo({})", quote(schema), quote(table));
        let without_rowid = format!(
            "SELECT instr(upper(coalesce(sql, '')), 'WITHOUT ROWID') > 0 \
             FROM {}.sqlite_master WHERE name = ?1",
            quote(schema)
        );
        let table = table.to_string();
        self.with(move |conn| {
            let mut stmt = conn.prepare(&sql).map_err(sql_error)?;
            let mut columns = stmt
                .query_map([], |r| {
                    Ok(ColumnInfo {
                        on_update: None,
                        name: r.get(1)?,
                        data_type: r.get(2)?,
                        nullable: r.get::<_, i64>(3)? == 0,
                        default: r.get(4)?,
                        primary_key: r.get::<_, i64>(5)? > 0,
                        auto_increment: false,
                        comment: None,
                    })
                })
                .map_err(sql_error)?
                .collect::<rusqlite::Result<Vec<_>>>()
                .map_err(sql_error)?;
            let without = conn
                .query_row(&without_rowid, [&table], |r| r.get::<_, bool>(0))
                .unwrap_or(false);
            super::mark_rowid_alias(&mut columns, without);
            Ok(columns)
        })
        .await
    }

    async fn schema_columns(&mut self, schema: &str) -> Result<Vec<TableColumnInfo>> {
        let schema = schema.to_string();
        self.with(move |conn| {
            let sql = format!(
                "SELECT m.name, p.name, p.type, p.\"notnull\", p.dflt_value, p.pk, \
                 instr(upper(coalesce(m.sql, '')), 'WITHOUT ROWID') > 0 \
                 FROM {s}.sqlite_master m JOIN pragma_table_xinfo(m.name, ?1) p \
                 WHERE m.type IN ('table', 'view') AND m.name NOT LIKE 'sqlite_%' \
                 ORDER BY m.name, p.cid",
                s = quote(&schema)
            );
            let mut stmt = conn.prepare(&sql).map_err(sql_error)?;
            let rows = stmt
                .query_map([&schema], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        ColumnInfo {
                            on_update: None,
                            name: r.get(1)?,
                            data_type: r.get(2)?,
                            nullable: r.get::<_, i64>(3)? == 0,
                            default: r.get(4)?,
                            primary_key: r.get::<_, i64>(5)? > 0,
                            auto_increment: false,
                            comment: None,
                        },
                        r.get::<_, bool>(6)?,
                    ))
                })
                .map_err(sql_error)?
                .collect::<rusqlite::Result<Vec<_>>>()
                .map_err(sql_error)?;
            let without: std::collections::HashSet<String> = rows
                .iter()
                .filter(|(_, _, without)| *without)
                .map(|(table, _, _)| table.clone())
                .collect();
            let mut tables =
                super::group_table_columns(rows.into_iter().map(|(table, c, _)| (table, None, c)));
            for t in &mut tables {
                super::mark_rowid_alias(&mut t.columns, without.contains(&t.table));
            }
            Ok(tables)
        })
        .await
    }

    async fn table_objects(
        &mut self,
        schema: &str,
        table: &str,
        kind: ObjectKind,
    ) -> Result<Vec<DbObject>> {
        let (schema, table) = (schema.to_string(), table.to_string());
        self.with(move |conn| {
            let mut objects = Vec::new();
            match kind {
                ObjectKind::Index => {
                    let sql = format!("PRAGMA {}.index_list({})", quote(&schema), quote(&table));
                    let mut stmt = conn.prepare(&sql).map_err(sql_error)?;
                    let list = stmt
                        .query_map([], |r| {
                            Ok((r.get::<_, String>(1)?, r.get::<_, i64>(2)?, r.get::<_, String>(3)?))
                        })
                        .map_err(sql_error)?
                        .collect::<rusqlite::Result<Vec<_>>>()
                        .map_err(sql_error)?;
                    for (name, unique, origin) in list {
                        let sql = format!("PRAGMA {}.index_info({})", quote(&schema), quote(&name));
                        let mut info = conn.prepare(&sql).map_err(sql_error)?;
                        let cols = info
                            .query_map([], |r| r.get::<_, Option<String>>(2))
                            .map_err(sql_error)?
                            .filter_map(|c| c.ok().flatten())
                            .collect::<Vec<_>>()
                            .join(", ");
                        let kind = if origin == "pk" {
                            ObjectKind::PrimaryKey
                        } else {
                            ObjectKind::Index
                        };
                        let detail = if unique == 1 && origin != "pk" {
                            format!("UNIQUE ({cols})")
                        } else {
                            format!("({cols})")
                        };
                        objects.push(DbObject::new(&schema, name, kind).parent(&table).detail(detail));
                    }
                }
                ObjectKind::ForeignKey => {
                    let sql = format!("PRAGMA {}.foreign_key_list({})", quote(&schema), quote(&table));
                    let mut stmt = conn.prepare(&sql).map_err(sql_error)?;
                    let keys = stmt
                        .query_map([], |r| {
                            Ok((r.get::<_, i64>(0)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?, r.get::<_, Option<String>>(4)?))
                        })
                        .map_err(sql_error)?
                        .collect::<rusqlite::Result<Vec<_>>>()
                        .map_err(sql_error)?;
                    for (id, target, from, to) in keys {
                        let to = to.unwrap_or_default();
                        objects.push(
                            DbObject::new(&schema, format!("fk_{table}_{id}"), ObjectKind::ForeignKey)
                                .parent(&table)
                                .detail(format!("{from} → {target}({to})")),
                        );
                    }
                }
                ObjectKind::Trigger => {
                    let sql = format!(
                        "SELECT name FROM {}.sqlite_master WHERE type = 'trigger' AND tbl_name = ?1 ORDER BY name",
                        quote(&schema)
                    );
                    let mut stmt = conn.prepare(&sql).map_err(sql_error)?;
                    let names = stmt
                        .query_map([&table], |r| r.get::<_, String>(0))
                        .map_err(sql_error)?
                        .collect::<rusqlite::Result<Vec<_>>>()
                        .map_err(sql_error)?;
                    for name in names {
                        objects.push(DbObject::new(&schema, name, ObjectKind::Trigger).parent(&table));
                    }
                }
                _ => {}
            }
            Ok(objects)
        })
        .await
    }

    async fn completion(&mut self, schema: &str) -> Result<Vec<TableColumns>> {
        let schema = schema.to_string();
        self.with(move |conn| {
            let sql = format!(
                "SELECT m.name, m.type, p.name FROM {s}.sqlite_master m \
                 JOIN pragma_table_info(m.name, ?1) p \
                 WHERE m.type IN ('table', 'view') AND m.name NOT LIKE 'sqlite_%' \
                 ORDER BY m.name, p.cid",
                s = quote(&schema)
            );
            let mut stmt = conn.prepare(&sql).map_err(sql_error)?;
            let rows = stmt
                .query_map([&schema], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                    ))
                })
                .map_err(sql_error)?
                .collect::<rusqlite::Result<Vec<_>>>()
                .map_err(sql_error)?;
            Ok(super::group_columns(rows.into_iter().map(
                |(table, kind, column)| {
                    let kind = if kind == "view" {
                        ObjectKind::View
                    } else {
                        ObjectKind::Table
                    };
                    (table, kind, column)
                },
            )))
        })
        .await
    }

    async fn table_design(&mut self, schema: &str, table: &str) -> Result<TableDesign> {
        let (schema, table) = (schema.to_string(), table.to_string());
        self.with(move |conn| {
            let s = quote(&schema);
            // Index : ceux des contraintes UNIQUE (origine « u ») ne se suppriment pas seuls.
            let sql = format!("PRAGMA {s}.index_list({})", quote(&table));
            let mut stmt = conn.prepare(&sql).map_err(sql_error)?;
            let list = stmt
                .query_map([], |r| {
                    Ok((
                        r.get::<_, String>(1)?,
                        r.get::<_, i64>(2)?,
                        r.get::<_, String>(3)?,
                    ))
                })
                .map_err(sql_error)?
                .collect::<rusqlite::Result<Vec<_>>>()
                .map_err(sql_error)?;
            let mut rows = Vec::new();
            for (name, unique, origin) in list.into_iter().rev() {
                if origin == "pk" {
                    continue;
                }
                let sql = format!("PRAGMA {s}.index_info({})", quote(&name));
                let mut info = conn.prepare(&sql).map_err(sql_error)?;
                let columns = info
                    .query_map([], |r| r.get::<_, Option<String>>(2))
                    .map_err(sql_error)?
                    .filter_map(|c| c.ok().flatten())
                    .collect::<Vec<_>>();
                for column in columns {
                    rows.push((name.clone(), column, unique == 1, origin == "u"));
                }
            }
            let indexes = super::group_indexes(rows);

            let sql = format!("PRAGMA {s}.foreign_key_list({})", quote(&table));
            let mut stmt = conn.prepare(&sql).map_err(sql_error)?;
            let keys = stmt
                .query_map([], |r| {
                    Ok((
                        r.get::<_, i64>(0)?,
                        r.get::<_, i64>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, String>(3)?,
                        r.get::<_, Option<String>>(4)?,
                        r.get::<_, String>(5)?,
                        r.get::<_, String>(6)?,
                    ))
                })
                .map_err(sql_error)?
                .collect::<rusqlite::Result<Vec<_>>>()
                .map_err(sql_error)?;
            let mut rows = Vec::with_capacity(keys.len());
            // La liste de SQLite est dans l'ordre inverse de la déclaration.
            let mut keys = keys;
            keys.sort_by_key(|k| (k.0, k.1));
            for (id, seq, target, from, to, on_update, on_delete) in keys {
                let to = match to {
                    Some(to) => to,
                    None => conn
                        .query_row(
                            "SELECT name FROM pragma_table_info(?1, ?2) WHERE pk = ?3",
                            rusqlite::params![&target, &schema, seq + 1],
                            |r| r.get::<_, String>(0),
                        )
                        .unwrap_or_default(),
                };
                rows.push([
                    format!("fk_{table}_{id}"),
                    from,
                    schema.clone(),
                    target,
                    to,
                    on_delete,
                    on_update,
                ]);
            }
            let foreign_keys = super::group_foreign_keys(rows);

            // Contraintes CHECK : seulement dans le texte du CREATE TABLE.
            let ddl: String = conn
                .query_row(
                    &format!(
                        "SELECT sql FROM {s}.sqlite_master WHERE type = 'table' AND name = ?1"
                    ),
                    [&table],
                    |r| r.get::<_, Option<String>>(0),
                )
                .map_err(sql_error)?
                .unwrap_or_default();
            Ok(TableDesign {
                indexes,
                foreign_keys,
                checks: super::parse_checks(&table, &ddl),
                triggers: Vec::new(),
            })
        })
        .await
    }

    async fn table_triggers(&mut self, schema: &str, table: &str) -> Result<Vec<TriggerInfo>> {
        let (schema, table) = (schema.to_string(), table.to_string());
        self.with(move |conn| {
            let sql = format!(
                "SELECT name, sql FROM {}.sqlite_master WHERE type = 'trigger' AND tbl_name = ?1 ORDER BY name",
                quote(&schema)
            );
            let mut stmt = conn.prepare(&sql).map_err(sql_error)?;
            let rows = stmt
                .query_map([&table], |r| Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?)))
                .map_err(sql_error)?
                .collect::<rusqlite::Result<Vec<_>>>()
                .map_err(sql_error)?;
            Ok(rows
                .into_iter()
                .map(|(name, sql)| {
                    let (timing, events, _) = super::parse_trigger_header(sql.as_deref().unwrap_or(""));
                    TriggerInfo {
                        name,
                        // Sans moment écrit : BEFORE ; toujours par ligne (seul niveau de SQLite).
                        timing: Some(timing.unwrap_or(TriggerTiming::Before)),
                        events,
                        for_each_row: true,
                        enabled: true,
                        definition: sql.map(|s| format!("{};\n", s.trim_end().trim_end_matches(';'))),
                    }
                })
                .collect())
        })
        .await
    }

    async fn relations(&mut self, schema: &str) -> Result<Vec<Relation>> {
        let schema = schema.to_string();
        self.with(move |conn| {
            let sql = format!(
                "SELECT m.name, f.id, f.\"from\", f.\"table\", f.\"to\", f.seq \
                 FROM {s}.sqlite_master m JOIN pragma_foreign_key_list(m.name, ?1) f \
                 WHERE m.type = 'table' ORDER BY m.name, f.id, f.seq",
                s = quote(&schema)
            );
            let mut stmt = conn.prepare(&sql).map_err(sql_error)?;
            let keys = stmt
                .query_map([&schema], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, i64>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, String>(3)?,
                        r.get::<_, Option<String>>(4)?,
                        r.get::<_, i64>(5)?,
                    ))
                })
                .map_err(sql_error)?
                .collect::<rusqlite::Result<Vec<_>>>()
                .map_err(sql_error)?;
            let mut rows = Vec::with_capacity(keys.len());
            for (table, id, from, target, to, seq) in keys {
                // Sans colonne cible : la clé primaire de la table référencée.
                let to = match to {
                    Some(to) => to,
                    None => conn
                        .query_row(
                            "SELECT name FROM pragma_table_info(?1, ?2) WHERE pk = ?3",
                            rusqlite::params![&target, &schema, seq + 1],
                            |r| r.get::<_, String>(0),
                        )
                        .unwrap_or_default(),
                };
                rows.push([
                    format!("fk_{table}_{id}"),
                    schema.clone(),
                    table,
                    from,
                    schema.clone(),
                    target,
                    to,
                ]);
            }
            Ok(super::group_relations(rows))
        })
        .await
    }

    async fn source(&mut self, object: &DbObject) -> Result<String> {
        let (schema, name) = (object.schema.clone(), object.name.clone());
        self.with(move |conn| {
            let sql = format!(
                "SELECT sql FROM {}.sqlite_master WHERE name = ?1",
                quote(&schema)
            );
            conn.query_row(&sql, [&name], |r| r.get::<_, Option<String>>(0))
                .map_err(|_| err!(ObjectNotFound).subject(&name))
                .map(|s| s.map(|s| format!("{s};")).unwrap_or_default())
        })
        .await
    }

    async fn set_read_only(&mut self, on: bool) -> Result<()> {
        // Toute écriture dans les fichiers de la base refusée (SQLITE_READONLY), DDL compris.
        let sql = if on {
            "PRAGMA query_only = ON"
        } else {
            "PRAGMA query_only = OFF"
        };
        self.with(move |conn| conn.execute_batch(sql).map_err(sql_error))
            .await
    }

    async fn set_auto_commit(&mut self, on: bool) -> Result<()> {
        self.manual = !on;
        Ok(())
    }

    async fn in_transaction(&mut self) -> Result<bool> {
        self.with(|conn| Ok(!conn.is_autocommit())).await
    }

    async fn commit(&mut self) -> Result<()> {
        self.with(|conn| {
            if !conn.is_autocommit() {
                conn.execute_batch("COMMIT").map_err(sql_error)?;
            }
            Ok(())
        })
        .await
    }

    async fn rollback(&mut self) -> Result<()> {
        self.with(|conn| {
            if !conn.is_autocommit() {
                conn.execute_batch("ROLLBACK").map_err(sql_error)?;
            }
            Ok(())
        })
        .await
    }

    fn canceller(&self) -> Option<Arc<dyn Canceller>> {
        Some(Arc::new(SqliteCanceller(self.interrupt.clone())))
    }
}

struct SqliteCanceller(Arc<InterruptHandle>);

#[async_trait]
impl Canceller for SqliteCanceller {
    async fn cancel(&self) -> Result<()> {
        self.0.interrupt();
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const HEX: &str = "2DD29CA851E7B56E4697B0E1F08507293D761A05CE4D1B628663F411A8086D99";

    #[test]
    fn key_forms() {
        let raw = vec![format!("x'{HEX}'")];
        assert_eq!(keys(&format!("x'{HEX}'")), raw);
        assert_eq!(keys(&format!(" X'{HEX}' ")), raw);
        assert_eq!(keys(&format!("0x{HEX}")), raw);
        // Sans marque : clé brute, puis phrase secrète qui en aurait la forme.
        assert_eq!(keys(HEX), vec![format!("x'{HEX}'"), HEX.to_string()]);
        let salted = format!("{HEX}{}", &HEX[..32]);
        assert_eq!(keys(&salted)[0], format!("x'{salted}'"));
        // Phrases secrètes, prises telles quelles (espaces compris).
        for phrase in ["l'été ", "x'abc'", "0x12", &HEX[1..]] {
            assert_eq!(keys(phrase), vec![phrase.to_string()]);
        }
        assert!(keys("").is_empty());
    }

    #[test]
    fn file_content() {
        let dir = tempfile::tempdir().unwrap();
        let file = |name: &str, bytes: &[u8]| {
            let path = dir.path().join(name);
            std::fs::write(&path, bytes).unwrap();
            path
        };
        assert!(!looks_encrypted(&file("vide.db", b"")));
        assert!(!looks_encrypted(&file(
            "clair.db",
            b"SQLite format 3\0\x10\0"
        )));
        assert!(looks_encrypted(&file("chiffre.db", &[0x8f; 4096])));
        assert!(!looks_encrypted(&dir.path().join("absent.db")));
        assert_eq!(content(":memory:"), Content::Empty);
    }
}
