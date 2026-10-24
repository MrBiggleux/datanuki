//! SQL Server (tiberius, Rust pur, TLS par rustls). Instances nommées (`serveur\instance`)
//! résolues par SQL Browser ; authentification SQL, ou Windows sous Windows ; redirection
//! d'Azure SQL suivie.

use async_trait::async_trait;
use futures_util::TryStreamExt;
use tiberius::{
    AuthMethod, Client, ColumnData, ColumnType, Config, EncryptionLevel, FromSql, QueryItem,
    SqlBrowser,
};
use tokio::net::TcpStream;
use tokio_util::compat::{Compat, TokioAsyncWriteCompatExt};

use super::tls;
use crate::driver::{first_keyword, missing, opens_transaction, returns_rows, Driver};
use crate::plan::{self, Plan};
use crate::types::*;
use crate::{err, Error, ErrorCode, Result};

type SqlClient = Client<Compat<TcpStream>>;

pub struct SqlServerDriver {
    client: SqlClient,
    /// Validation manuelle : une modification ouvre une transaction (`opens_transaction`).
    /// Pas IMPLICIT_TRANSACTIONS : il en ouvrirait une à chaque lecture du catalogue.
    manual: bool,
}

impl SqlServerDriver {
    pub async fn connect(config: &ConnectionConfig, password: &str) -> Result<Self> {
        tls::ensure_provider();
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
        if config.integrated {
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
            SslMode::VerifyFull => ms.encryption(EncryptionLevel::Required),
        }

        let client = match Self::open(&ms, instance.is_some()).await {
            // Azure SQL : la passerelle indique le serveur à joindre.
            Err(tiberius::error::Error::Routing { host, port }) => {
                ms.host(&host);
                ms.port(port);
                Self::open(&ms, false).await
            }
            other => other,
        }
        .map_err(connect_error)?;
        Ok(Self {
            client,
            manual: false,
        })
    }

    async fn open(config: &Config, named: bool) -> tiberius::Result<SqlClient> {
        let tcp = if named {
            TcpStream::connect_named(config).await?
        } else {
            TcpStream::connect(config.get_addr()).await?
        };
        tcp.set_nodelay(true)?;
        Client::connect(config.clone(), tcp.compat_write()).await
    }

    /// Lignes d'une requête de métadonnées (paramètres @P1, @P2…).
    async fn rows(
        &mut self,
        sql: &str,
        params: &[&dyn tiberius::ToSql],
    ) -> Result<Vec<tiberius::Row>> {
        self.client
            .query(sql, params)
            .await
            .map_err(sql_error)?
            .into_first_result()
            .await
            .map_err(sql_error)
    }

    /// Transactions ouvertes (`@@TRANCOUNT`).
    async fn trancount(&mut self) -> Result<i32> {
        Ok(self
            .rows("SELECT @@TRANCOUNT", &[])
            .await?
            .first()
            .and_then(|r| r.get::<i32, _>(0))
            .unwrap_or(0))
    }

    async fn batch(&mut self, sql: &str) -> Result<()> {
        self.client
            .simple_query(sql)
            .await
            .map_err(sql_error)?
            .into_results()
            .await
            .map_err(sql_error)?;
        Ok(())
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
        ColumnData::Binary(v) => opt(v.as_ref().map(|b| Value::Text(super::hex_preview(b)))),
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
) -> Result<StatementResult> {
    let mut sets: Vec<StatementResult> = Vec::new();
    let mut stream = stream;
    while let Some(item) = stream.try_next().await.map_err(sql_error)? {
        match item {
            QueryItem::Metadata(meta) => sets.push(StatementResult {
                columns: meta
                    .columns()
                    .iter()
                    .map(|c| {
                        ColumnMeta::new(
                            c.name(),
                            type_name(c.column_type()),
                            kind_of(c.column_type()),
                        )
                    })
                    .collect(),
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

/// Lot qui peut renvoyer des lignes : requête, EXEC, ou lot qui commence par une
/// déclaration, un bloc ou une option (`DECLARE @n …; EXEC …; SELECT @n`, `SET NOCOUNT ON;
/// SELECT …`). Les autres passent par `execute`, qui donne les lignes modifiées.
fn batch_returns_rows(sql: &str) -> bool {
    returns_rows(sql)
        || matches!(
            first_keyword(sql).as_str(),
            "declare" | "begin" | "if" | "while" | "set"
        )
}

const OBJECT_ID: &str = "OBJECT_ID(QUOTENAME(@P1) + '.' + QUOTENAME(@P2))";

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
        let text = |i: usize| row.get::<&str, _>(i).unwrap_or_default().to_string();
        Ok(ServerInfo {
            version: format!("SQL Server {} ({})", text(0), text(1)),
            default_schema: text(2),
            database: text(3),
        })
    }

    async fn execute(&mut self, sql: &str, max_rows: usize) -> Result<StatementResult> {
        if self.manual && opens_transaction(sql) && self.trancount().await? == 0 {
            self.batch("BEGIN TRANSACTION").await?;
        }
        if batch_returns_rows(sql) {
            let stream = self.client.simple_query(sql).await.map_err(sql_error)?;
            let result = read_stream(stream, max_rows).await?;
            return Ok(result);
        }
        let done = self.client.execute(sql, &[]).await.map_err(sql_error)?;
        Ok(StatementResult {
            affected: Some(done.total()),
            ..StatementResult::default()
        })
    }

    async fn set_auto_commit(&mut self, on: bool) -> Result<()> {
        self.manual = !on;
        Ok(())
    }

    async fn in_transaction(&mut self) -> Result<bool> {
        Ok(self.trancount().await? > 0)
    }

    async fn commit(&mut self) -> Result<()> {
        self.batch("IF @@TRANCOUNT > 0 COMMIT TRANSACTION").await
    }

    async fn rollback(&mut self) -> Result<()> {
        self.batch("IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION").await
    }

    async fn explain(&mut self, sql: &str, analyze: bool) -> Result<Plan> {
        if !analyze {
            self.batch("SET SHOWPLAN_XML ON").await?;
            let outcome = async {
                let stream = self.client.simple_query(sql).await.map_err(sql_error)?;
                read_stream(stream, 1).await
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
                .client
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
                let name = r.get::<&str, _>(0).unwrap_or_default().to_string();
                SchemaInfo {
                    is_default: r.get::<i32, _>(1) == Some(1),
                    is_system: matches!(name.as_str(), "sys" | "INFORMATION_SCHEMA" | "guest")
                        || name.starts_with("db_"),
                    name,
                }
            })
            .collect())
    }

    async fn objects(&mut self, schema: &str, kind: ObjectKind) -> Result<Vec<DbObject>> {
        let sql = match kind {
            ObjectKind::Table => "SELECT o.name, NULL FROM sys.tables o",
            ObjectKind::View => "SELECT o.name, NULL FROM sys.views o",
            ObjectKind::Procedure => "SELECT o.name, NULL FROM sys.procedures o",
            ObjectKind::Function => {
                "SELECT o.name, CASE o.type WHEN 'FN' THEN 'scalar' WHEN 'IF' THEN 'inline'
                 WHEN 'TF' THEN 'table' ELSE 'clr' END
                 FROM sys.objects o WHERE o.type IN ('FN', 'IF', 'TF', 'FS', 'FT') AND 1 = 1"
            }
            ObjectKind::Trigger => {
                "SELECT o.name, p.name FROM sys.triggers o
                 JOIN sys.objects p ON p.object_id = o.parent_id"
            }
            ObjectKind::Sequence => "SELECT o.name, NULL FROM sys.sequences o",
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
                let name = r.get::<&str, _>(0).unwrap_or_default();
                let extra = r.get::<&str, _>(1).unwrap_or_default();
                let object = DbObject::new(schema, name, kind);
                if kind == ObjectKind::Trigger {
                    object.parent(extra)
                } else {
                    object.detail(extra)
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
               c.is_identity
             FROM sys.columns c JOIN sys.types t ON t.user_type_id = c.user_type_id
             WHERE c.object_id = {OBJECT_ID} ORDER BY c.column_id"
        );
        let rows = self.rows(&sql, &[&schema, &table]).await?;
        Ok(rows
            .iter()
            .map(|r| ColumnInfo {
                name: r.get::<&str, _>(0).unwrap_or_default().into(),
                data_type: r.get::<&str, _>(1).unwrap_or_default().into(),
                nullable: r.get::<bool, _>(2).unwrap_or(true),
                default: r.get::<&str, _>(3).map(Into::into),
                primary_key: r.get::<i32, _>(4) == Some(1),
                auto_increment: r.get::<bool, _>(5).unwrap_or(false),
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
               c.is_identity
             FROM sys.columns c
             JOIN sys.types t ON t.user_type_id = c.user_type_id
             JOIN sys.objects o ON o.object_id = c.object_id
             WHERE o.schema_id = SCHEMA_ID(@P1) AND o.type IN ('U', 'V')
             ORDER BY o.name, c.column_id";
        let rows = self.rows(sql, &[&schema]).await?;
        Ok(super::group_table_columns(rows.iter().map(|r| {
            (
                r.get::<&str, _>(0).unwrap_or_default().to_string(),
                ColumnInfo {
                    name: r.get::<&str, _>(1).unwrap_or_default().into(),
                    data_type: r.get::<&str, _>(2).unwrap_or_default().into(),
                    nullable: r.get::<bool, _>(3).unwrap_or(true),
                    default: r.get::<&str, _>(4).map(Into::into),
                    primary_key: r.get::<i32, _>(5) == Some(1),
                    auto_increment: r.get::<bool, _>(6).unwrap_or(false),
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
                     ORDER BY ic.key_ordinal FOR XML PATH('')), 1, 2, '')
                 FROM sys.indexes i WHERE i.object_id = {OBJECT_ID} AND i.name IS NOT NULL
                 ORDER BY i.is_primary_key DESC, i.name"
            ),
            ObjectKind::ForeignKey => format!(
                "SELECT f.name, CAST(0 AS bit), CAST(0 AS bit),
                   OBJECT_SCHEMA_NAME(f.referenced_object_id) + '.' + OBJECT_NAME(f.referenced_object_id)
                 FROM sys.foreign_keys f WHERE f.parent_object_id = {OBJECT_ID} ORDER BY f.name"
            ),
            ObjectKind::Constraint => format!(
                "SELECT k.name, CAST(0 AS bit), CAST(0 AS bit), k.definition
                 FROM sys.check_constraints k WHERE k.parent_object_id = {OBJECT_ID}
                 UNION ALL
                 SELECT k.name, CAST(0 AS bit), CAST(1 AS bit), 'UNIQUE'
                 FROM sys.key_constraints k WHERE k.parent_object_id = {OBJECT_ID} AND k.type = 'UQ'
                 ORDER BY 1"
            ),
            ObjectKind::Trigger => format!(
                "SELECT t.name, CAST(0 AS bit), CAST(0 AS bit), NULL
                 FROM sys.triggers t WHERE t.parent_id = {OBJECT_ID} ORDER BY t.name"
            ),
            _ => return Ok(Vec::new()),
        };
        let rows = self.rows(&sql, &[&schema, &table]).await?;
        Ok(rows
            .iter()
            .map(|r| {
                let name = r.get::<&str, _>(0).unwrap_or_default();
                let primary = r.get::<bool, _>(1).unwrap_or(false);
                let unique = r.get::<bool, _>(2).unwrap_or(false);
                let extra = r.get::<&str, _>(3).unwrap_or_default();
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
            let kind = if r.get::<&str, _>(1).unwrap_or_default().trim() == "V" {
                ObjectKind::View
            } else {
                ObjectKind::Table
            };
            (
                r.get::<&str, _>(0).unwrap_or_default().to_string(),
                kind,
                r.get::<&str, _>(2).unwrap_or_default().to_string(),
            )
        })))
    }

    async fn table_design(&mut self, schema: &str, table: &str) -> Result<TableDesign> {
        let text =
            |r: &tiberius::Row, i: usize| r.get::<&str, _>(i).unwrap_or_default().to_string();
        let sql = format!(
            "SELECT i.name, c.name, i.is_unique, i.is_unique_constraint, ic.is_descending_key
             FROM sys.indexes i
             JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
             JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
             WHERE i.object_id = {OBJECT_ID} AND i.name IS NOT NULL AND i.is_primary_key = 0
               AND ic.is_included_column = 0
             ORDER BY i.name, ic.key_ordinal"
        );
        let rows = self.rows(&sql, &[&schema, &table]).await?;
        let indexes = super::group_indexes(rows.iter().map(|r| {
            let flag = |i| r.get::<bool, _>(i).unwrap_or_default();
            let column = if flag(4) {
                format!("{} DESC", text(r, 1))
            } else {
                text(r, 1)
            };
            (text(r, 0), column, flag(2), flag(3))
        }));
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
        let rows = self.rows(&sql, &[&schema, &table]).await?;
        let foreign_keys =
            super::group_foreign_keys(rows.iter().map(|r| std::array::from_fn(|i| text(r, i))));
        let sql = format!(
            "SELECT k.name, k.definition FROM sys.check_constraints k
             WHERE k.parent_object_id = {OBJECT_ID} ORDER BY k.name"
        );
        let rows = self.rows(&sql, &[&schema, &table]).await?;
        let checks = rows
            .iter()
            .map(|r| CheckInfo {
                name: text(r, 0),
                expression: text(r, 1),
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
            std::array::from_fn(|i| r.get::<&str, _>(i).unwrap_or_default().to_string())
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
                name: r.get::<&str, _>(0).unwrap_or_default().into(),
                data_type: r.get::<&str, _>(1).unwrap_or_default().into(),
                nullable: r.get::<bool, _>(2).unwrap_or(true),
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
                let id = r.get::<i32, _>(3).unwrap_or_default();
                RoutineParameter {
                    name: r.get::<&str, _>(0).unwrap_or_default().to_string(),
                    data_type: r.get::<&str, _>(1).unwrap_or_default().to_string(),
                    mode: if id == 0 {
                        ParameterMode::Return
                    } else if r.get::<i32, _>(2) == Some(1) {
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
        let sql = format!("SELECT OBJECT_DEFINITION({OBJECT_ID})");
        let rows = self.rows(&sql, &[&schema, &name]).await?;
        rows.first()
            .and_then(|r| r.get::<&str, _>(0))
            .map(|s| format!("{}\nGO\n", s.trim_end()))
            .ok_or_else(|| err!(ObjectNotFound).subject(name))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lots_qui_renvoient_des_lignes() {
        assert!(batch_returns_rows("SELECT 1"));
        assert!(batch_returns_rows("EXEC dbo.p @a = 1"));
        assert!(batch_returns_rows(
            "DECLARE @n int;\nEXEC dbo.p @n = @n OUTPUT;\nSELECT @n AS n;"
        ));
        assert!(batch_returns_rows("SET NOCOUNT ON; SELECT 1"));
        assert!(batch_returns_rows("IF 1 = 1 SELECT 1 ELSE SELECT 2"));
        assert!(!batch_returns_rows("UPDATE t SET a = 1"));
        assert!(!batch_returns_rows("CREATE TABLE t (a int)"));
    }
}
