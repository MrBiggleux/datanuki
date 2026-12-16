//! SQLite (rusqlite, SQLite compilé avec l'application). Les appels sont bloquants : ils
//! tournent sur un fil dédié (`spawn_blocking`) pour ne pas bloquer le moteur.

use std::path::Path;
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use rusqlite::types::ValueRef;
use rusqlite::{Connection, InterruptHandle, OpenFlags};

use crate::driver::{missing, opens_transaction, Canceller, Driver};
use crate::plan::{self, Plan};
use crate::types::*;
use crate::{err, Error, Result};

pub struct SqliteDriver {
    conn: Arc<Mutex<Connection>>,
    interrupt: Arc<InterruptHandle>,
    /// Validation manuelle : une modification ouvre une transaction (`opens_transaction`).
    manual: bool,
}

impl SqliteDriver {
    pub async fn open(config: &ConnectionConfig) -> Result<Self> {
        let file = config.file.trim();
        if file.is_empty() {
            return Err(missing("file"));
        }
        let path = file.to_string();
        let conn = blocking(move || {
            // Base en mémoire, ou fichier existant (pas de création silencieuse d'un fichier
            // vide à cause d'une faute de frappe dans le chemin).
            if path != ":memory:" && !Path::new(&path).exists() {
                return Err(err!(FileNotFound).subject(path));
            }
            let flags = OpenFlags::SQLITE_OPEN_READ_WRITE
                | OpenFlags::SQLITE_OPEN_URI
                | OpenFlags::SQLITE_OPEN_NO_MUTEX;
            Connection::open_with_flags(&path, flags).map_err(sql_error)
        })
        .await?;
        let interrupt = Arc::new(conn.get_interrupt_handle());
        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
            interrupt,
            manual: false,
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
        self.with(|conn| {
            let version: String = conn
                .query_row("select sqlite_version()", [], |r| r.get(0))
                .map_err(sql_error)?;
            Ok(ServerInfo {
                version: format!("SQLite {version}"),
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
