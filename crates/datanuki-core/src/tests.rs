//! Tests de bout en bout du moteur : SQLite (toujours), PostgreSQL si la variable
//! `DATANUKI_TEST_PG` donne un serveur (`hôte:port:base:utilisateur:mot de passe`).

use crate::types::*;
use crate::{ErrorCode, Sessions};

fn sqlite_config(file: &str) -> ConnectionConfig {
    ConnectionConfig {
        id: "test".into(),
        name: "Test".into(),
        provider: Provider::Sqlite,
        host: String::new(),
        port: None,
        database: String::new(),
        username: String::new(),
        file: file.into(),
        ssl: SslMode::Disable,
        integrated: false,
        color: None,
        folder: None,
    }
}

async fn sqlite_session(sessions: &Sessions, dir: &tempfile::TempDir) -> String {
    let file = dir.path().join("shop.db");
    rusqlite::Connection::open(&file).unwrap();
    let info = sessions
        .open(&sqlite_config(file.to_str().unwrap()), None)
        .await
        .unwrap();
    assert!(info.server.version.starts_with("SQLite 3."));
    assert_eq!(info.server.default_schema, "main");
    let id = info.session_id;
    for sql in [
        "CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT NOT NULL, born DATE)",
        "CREATE TABLE orders (id INTEGER PRIMARY KEY, customer_id INTEGER REFERENCES customers(id), total NUMERIC(10,2))",
        "CREATE INDEX idx_orders_customer ON orders(customer_id)",
        "CREATE VIEW big_orders AS SELECT * FROM orders WHERE total > 100",
        "CREATE TRIGGER trg_orders AFTER INSERT ON orders BEGIN SELECT 1; END",
    ] {
        sessions.execute(&id, sql, 100).await.unwrap();
    }
    let outcome = sessions
        .execute(
            &id,
            "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 500)
             INSERT INTO customers (id, name, born) SELECT i, 'Client ' || i, '1990-01-01' FROM n",
            100,
        )
        .await
        .unwrap();
    assert_eq!(outcome.affected, Some(500));
    id
}

/// Validation automatique et manuelle, BEGIN de l'utilisateur : état de la transaction,
/// commit, rollback (la table `tx_test (id)` est créée par `create`).
async fn check_transactions(sessions: &Sessions, id: &str, create: &str) {
    let exec = |sql: &'static str| async move { sessions.execute(id, sql, 100).await.unwrap() };
    let open = || async { sessions.in_transaction(id).await.unwrap() };
    let rows = || async { exec("SELECT id FROM tx_test").await.row_count };
    sessions.execute(id, create, 100).await.unwrap();
    // Automatique : chaque modification est validée.
    exec("INSERT INTO tx_test (id) VALUES (1)").await;
    assert!(!open().await, "automatique : pas de transaction ouverte");

    // Manuelle : une lecture n'ouvre rien, une modification ouvre une transaction.
    sessions.set_auto_commit(id, false).await.unwrap();
    assert_eq!(rows().await, 1);
    assert!(!open().await, "lecture : pas de transaction");
    exec("INSERT INTO tx_test (id) VALUES (2)").await;
    assert!(open().await, "modification : transaction ouverte");
    assert_eq!(rows().await, 2);
    sessions.rollback(id).await.unwrap();
    assert!(!open().await);
    assert_eq!(rows().await, 1, "rollback : ligne retirée");
    exec("INSERT INTO tx_test (id) VALUES (3)").await;
    sessions.commit(id).await.unwrap();
    assert!(!open().await);
    sessions.rollback(id).await.unwrap();
    assert_eq!(rows().await, 2, "commit : ligne gardée");

    // Automatique, transaction ouverte par l'utilisateur.
    sessions.set_auto_commit(id, true).await.unwrap();
    exec("BEGIN").await;
    exec("INSERT INTO tx_test (id) VALUES (4)").await;
    assert!(open().await, "BEGIN : transaction ouverte");
    sessions.rollback(id).await.unwrap();
    assert!(!open().await);
    assert_eq!(rows().await, 2);
    exec("DROP TABLE tx_test").await;
}

#[tokio::test]
async fn sqlite_transactions() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("tx.db");
    rusqlite::Connection::open(&file).unwrap();
    let sessions = Sessions::new();
    let info = sessions
        .open(&sqlite_config(file.to_str().unwrap()), None)
        .await
        .unwrap();
    check_transactions(
        &sessions,
        &info.session_id,
        "CREATE TABLE tx_test (id INTEGER)",
    )
    .await;
}

#[tokio::test]
async fn duckdb_transactions() {
    let sessions = Sessions::new();
    let config = ConnectionConfig {
        provider: Provider::Duckdb,
        ..sqlite_config(":memory:")
    };
    let info = sessions.open(&config, None).await.unwrap();
    check_transactions(
        &sessions,
        &info.session_id,
        "CREATE TABLE tx_test (id INTEGER)",
    )
    .await;
}

#[tokio::test]
async fn postgres_transactions() {
    let Some((config, password)) = postgres_config() else {
        eprintln!("DATANUKI_TEST_PG absent : test PostgreSQL ignoré");
        return;
    };
    let sessions = Sessions::new();
    let info = sessions.open(&config, Some(&password)).await.unwrap();
    let id = info.session_id;
    sessions
        .execute(&id, "DROP TABLE IF EXISTS tx_test", 10)
        .await
        .unwrap();
    check_transactions(&sessions, &id, "CREATE TABLE tx_test (id int)").await;
    // Validation manuelle : une erreur laisse la transaction ouverte (à annuler).
    sessions.set_auto_commit(&id, false).await.unwrap();
    assert!(sessions
        .execute(&id, "INSERT INTO absente VALUES (1)", 10)
        .await
        .is_err());
    assert!(sessions.in_transaction(&id).await.unwrap());
    sessions.rollback(&id).await.unwrap();
    assert!(!sessions.in_transaction(&id).await.unwrap());
    sessions.execute(&id, "SELECT 1", 10).await.unwrap();
}

#[tokio::test]
async fn mysql_transactions() {
    let Some((config, password)) = mysql_config() else {
        eprintln!("DATANUKI_TEST_MYSQL absent : test MySQL / MariaDB ignoré");
        return;
    };
    let sessions = Sessions::new();
    let info = sessions.open(&config, Some(&password)).await.unwrap();
    let id = info.session_id;
    for sql in [
        "CREATE DATABASE IF NOT EXISTS dnk_tx",
        "USE dnk_tx",
        "DROP TABLE IF EXISTS tx_test",
    ] {
        sessions.execute(&id, sql, 10).await.unwrap();
    }
    check_transactions(
        &sessions,
        &id,
        "CREATE TABLE tx_test (id INT) ENGINE = InnoDB",
    )
    .await;
    // Validation manuelle : un DDL valide implicitement la transaction.
    sessions.set_auto_commit(&id, false).await.unwrap();
    sessions
        .execute(&id, "CREATE TABLE tx_ddl (id INT)", 10)
        .await
        .unwrap();
    sessions
        .execute(&id, "INSERT INTO tx_ddl VALUES (1)", 10)
        .await
        .unwrap();
    assert!(sessions.in_transaction(&id).await.unwrap());
    sessions
        .execute(&id, "DROP TABLE tx_ddl", 10)
        .await
        .unwrap();
    assert!(!sessions.in_transaction(&id).await.unwrap());
    sessions
        .execute(&id, "DROP DATABASE dnk_tx", 10)
        .await
        .unwrap();
}

#[tokio::test]
async fn sqlite_end_to_end() {
    let dir = tempfile::tempdir().unwrap();
    let sessions = Sessions::new();
    let id = sqlite_session(&sessions, &dir).await;

    // Clé étrangère sans colonne cible : la clé primaire de la table référencée.
    let relations = sessions.relations(&id, "main").await.unwrap();
    assert_eq!(relations.len(), 1);
    assert_eq!(relations[0].table, "orders");
    assert_eq!(relations[0].columns, ["customer_id"]);
    assert_eq!(relations[0].ref_table, "customers");
    assert_eq!(relations[0].ref_columns, ["id"]);

    // Fenêtre de conception : index, clés étrangères et CHECK (lus dans le CREATE TABLE).
    for sql in [
        "CREATE TABLE lines (id INTEGER PRIMARY KEY, order_id INTEGER,
           qty INTEGER CONSTRAINT ck_qty CHECK (qty > 0), price REAL CHECK (price >= 0),
           note TEXT DEFAULT 'CHECK (1)', UNIQUE (order_id, qty),
           FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE)",
        "CREATE INDEX idx_lines_price ON lines(price)",
    ] {
        sessions.execute(&id, sql, 1).await.unwrap();
    }
    let design = sessions.table_design(&id, "main", "lines").await.unwrap();
    let names: Vec<_> = design
        .checks
        .iter()
        .map(|c| (c.name.as_str(), c.expression.as_str()))
        .collect();
    assert_eq!(names, [("ck_qty", "qty > 0"), ("ck_lines_2", "price >= 0")]);
    assert_eq!(design.foreign_keys[0].columns, ["order_id"]);
    assert_eq!(design.foreign_keys[0].ref_columns, ["id"]);
    assert_eq!(design.foreign_keys[0].on_delete, ReferentialAction::Cascade);
    let price = design
        .indexes
        .iter()
        .find(|i| i.name == "idx_lines_price")
        .unwrap();
    assert_eq!(
        (price.columns.as_slice(), price.unique, price.constraint),
        (&["price".to_string()][..], false, false)
    );
    let unique = design.indexes.iter().find(|i| i.constraint).unwrap();
    assert_eq!(unique.columns, ["order_id", "qty"]);
    sessions.execute(&id, "DROP TABLE lines", 1).await.unwrap();

    // Requête limitée : 300 lignes gardées sur 500, première page de 200.
    let outcome = sessions
        .execute(
            &id,
            "SELECT id, name, born, 1.5 AS ratio FROM customers",
            300,
        )
        .await
        .unwrap();
    assert_eq!(outcome.row_count, 300);
    assert!(outcome.truncated);
    assert_eq!(outcome.first_rows.len(), crate::session::FIRST_PAGE);
    assert_eq!(outcome.columns[0].kind, ValueKind::Number);
    assert_eq!(outcome.columns[1].kind, ValueKind::Text);
    assert_eq!(outcome.columns[2].kind, ValueKind::Date);
    assert_eq!(outcome.columns[3].kind, ValueKind::Number);
    assert_eq!(outcome.first_rows[0][1], Value::Text("Client 1".into()));
    let result_id = outcome.result_id.unwrap();
    let page = sessions.page(&result_id, 250, 100).unwrap();
    assert_eq!(page.len(), 50);
    assert_eq!(page[0][0], Value::Int(251));

    // Export CSV et Excel du résultat.
    let csv = dir.path().join("r.csv");
    let options = ExportOptions {
        format: ExportFormat::Csv,
        delimiter: ',',
        header: true,
        sheet_name: None,
    };
    assert_eq!(sessions.export(&result_id, &csv, &options).unwrap(), 300);
    let text = std::fs::read_to_string(&csv).unwrap();
    assert!(text.starts_with("\u{feff}id,name,born,ratio\n1,Client 1,1990-01-01,1.5\n"));
    let xlsx = dir.path().join("r.xlsx");
    let options = ExportOptions {
        format: ExportFormat::Xlsx,
        ..options
    };
    sessions.export(&result_id, &xlsx, &options).unwrap();
    assert!(xlsx.exists());

    sessions.release(&result_id);
    assert_eq!(
        sessions.page(&result_id, 0, 1).unwrap_err().code,
        ErrorCode::ResultNotFound
    );

    // Erreur SQL : code et message du serveur.
    let error = sessions
        .execute(&id, "SELECT * FROM nope", 10)
        .await
        .unwrap_err();
    assert_eq!(error.code, ErrorCode::Sql);
    assert!(error.detail.unwrap().contains("no such table"));

    // Plan d'exécution.
    let plan = sessions
        .explain(
            &id,
            "SELECT * FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.customer_id = 3",
            false,
        )
        .await
        .unwrap();
    let text = serde_json::to_string(&plan).unwrap();
    assert!(text.contains("idx_orders_customer"), "{text}");

    // Métadonnées.
    let schemas = sessions.schemas(&id).await.unwrap();
    assert!(schemas.iter().any(|s| s.name == "main" && s.is_default));
    let tables = sessions
        .objects(&id, "main", ObjectKind::Table)
        .await
        .unwrap();
    let names: Vec<_> = tables.iter().map(|t| t.name.as_str()).collect();
    assert_eq!(names, ["customers", "orders"]);
    let views = sessions
        .objects(&id, "main", ObjectKind::View)
        .await
        .unwrap();
    assert_eq!(views[0].name, "big_orders");
    let columns = sessions.columns(&id, "main", "orders").await.unwrap();
    assert!(columns[0].primary_key);
    // INTEGER PRIMARY KEY : alias du rowid, valeur attribuée à l'insertion.
    assert!(columns[0].auto_increment && !columns[1].auto_increment);
    sessions
        .execute(
            &id,
            "CREATE TABLE codes (id INTEGER PRIMARY KEY, v TEXT) WITHOUT ROWID",
            10,
        )
        .await
        .unwrap();
    let codes = sessions.columns(&id, "main", "codes").await.unwrap();
    assert!(codes[0].primary_key && !codes[0].auto_increment);
    sessions.execute(&id, "DROP TABLE codes", 10).await.unwrap();
    // Tout le schéma en une requête : mêmes colonnes, tables et vues dans l'ordre des noms.
    let all = sessions.schema_columns(&id, "main").await.unwrap();
    let tables: Vec<_> = all.iter().map(|t| t.table.as_str()).collect();
    assert_eq!(tables, ["big_orders", "customers", "orders"]);
    assert_eq!(all[2].columns, columns);
    assert_eq!(columns[2].data_type, "NUMERIC(10,2)");
    let indexes = sessions
        .table_objects(&id, "main", "orders", ObjectKind::Index)
        .await
        .unwrap();
    assert_eq!(indexes[0].detail.as_deref(), Some("(customer_id)"));
    let keys = sessions
        .table_objects(&id, "main", "orders", ObjectKind::ForeignKey)
        .await
        .unwrap();
    assert_eq!(
        keys[0].detail.as_deref(),
        Some("customer_id → customers(id)")
    );
    let triggers = sessions
        .table_objects(&id, "main", "orders", ObjectKind::Trigger)
        .await
        .unwrap();
    assert_eq!(triggers[0].name, "trg_orders");
    let completion = sessions.completion(&id, "main").await.unwrap();
    assert_eq!(completion.len(), 3);
    assert_eq!(completion[0].table, "big_orders");
    assert_eq!(completion[0].kind, ObjectKind::View);
    assert_eq!(completion[1].columns, ["id", "name", "born"]);
    let source = sessions.source(&id, &views[0]).await.unwrap();
    assert!(source.starts_with("CREATE VIEW big_orders"));

    sessions.close(&id);
    assert_eq!(
        sessions.execute(&id, "SELECT 1", 1).await.unwrap_err().code,
        ErrorCode::SessionNotFound
    );
}

#[tokio::test]
async fn sqlite_missing_file() {
    let sessions = Sessions::new();
    let error = sessions
        .open(&sqlite_config("/nulle/part/base.db"), None)
        .await
        .unwrap_err();
    assert_eq!(error.code, ErrorCode::FileNotFound);
}

#[tokio::test]
async fn sqlite_cancel() {
    let dir = tempfile::tempdir().unwrap();
    let sessions = std::sync::Arc::new(Sessions::new());
    let id = sqlite_session(&sessions, &dir).await;
    let (s, i) = (sessions.clone(), id.clone());
    let slow = tokio::spawn(async move {
        s.execute(
            &i,
            "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n) SELECT count(*) FROM n",
            1,
        )
        .await
    });
    tokio::time::sleep(std::time::Duration::from_millis(200)).await;
    sessions.cancel(&id).await.unwrap();
    let error = slow.await.unwrap().unwrap_err();
    assert_eq!(error.code, ErrorCode::Cancelled);
}

/// Serveur PostgreSQL de test, s'il est configuré.
fn postgres_config() -> Option<(ConnectionConfig, String)> {
    let spec = std::env::var("DATANUKI_TEST_PG").ok()?;
    let parts: Vec<&str> = spec.splitn(5, ':').collect();
    let [host, port, database, user, password] = parts[..] else {
        return None;
    };
    Some((
        ConnectionConfig {
            provider: Provider::Postgres,
            host: host.into(),
            port: port.parse().ok(),
            database: database.into(),
            username: user.into(),
            ssl: SslMode::Disable,
            ..sqlite_config("")
        },
        password.into(),
    ))
}

#[tokio::test]
async fn postgres_end_to_end() {
    let Some((config, password)) = postgres_config() else {
        eprintln!("DATANUKI_TEST_PG absent : test PostgreSQL ignoré");
        return;
    };
    let sessions = Sessions::new();
    let info = sessions.open(&config, Some(&password)).await.unwrap();
    assert!(info.server.version.starts_with("PostgreSQL"));
    let id = info.session_id;
    let run = |sql: &'static str| {
        let (sessions, id) = (&sessions, id.clone());
        async move { sessions.execute(&id, sql, 1000).await.unwrap() }
    };
    run("DROP SCHEMA IF EXISTS dnk_test CASCADE").await;
    run("CREATE SCHEMA dnk_test").await;
    run("CREATE TYPE dnk_test.mood AS ENUM ('ok', 'ko')").await;
    run("CREATE TABLE dnk_test.items (
           id serial PRIMARY KEY, label text NOT NULL, price numeric(12,3), qty int8,
           tags text[], meta jsonb, uid uuid, seen timestamptz, day date, span interval,
           ok boolean, mood dnk_test.mood, ip inet)")
    .await;
    run("CREATE INDEX items_label ON dnk_test.items (label)").await;
    run(
        "CREATE TABLE dnk_test.lines (id serial PRIMARY KEY,
           item_id int REFERENCES dnk_test.items(id) ON DELETE SET NULL ON UPDATE CASCADE,
           qty int CONSTRAINT ck_qty CHECK (qty > 0), code text, CONSTRAINT uq_code UNIQUE (code))",
    )
    .await;
    run("CREATE INDEX lines_qty ON dnk_test.lines (qty DESC, lower(code))").await;
    let design = sessions
        .table_design(&id, "dnk_test", "lines")
        .await
        .unwrap();
    let qty = design
        .indexes
        .iter()
        .find(|i| i.name == "lines_qty")
        .unwrap();
    assert_eq!(qty.columns, ["qty DESC", "lower(code)"]);
    assert!(!qty.constraint && !qty.unique);
    let code = design.indexes.iter().find(|i| i.name == "uq_code").unwrap();
    assert!(code.constraint && code.unique);
    assert!(!design.indexes.iter().any(|i| i.name == "lines_pkey"));
    let key = &design.foreign_keys[0];
    assert_eq!(
        (key.columns.as_slice(), key.ref_table.as_str()),
        (&["item_id".to_string()][..], "items")
    );
    assert_eq!(
        (key.on_delete, key.on_update),
        (ReferentialAction::SetNull, ReferentialAction::Cascade)
    );
    assert_eq!(
        (
            design.checks[0].name.as_str(),
            design.checks[0].expression.as_str()
        ),
        ("ck_qty", "(qty > 0)")
    );
    run("DROP TABLE dnk_test.lines").await;
    run("CREATE FUNCTION dnk_test.twice(x int) RETURNS int LANGUAGE sql AS 'SELECT x * 2'").await;
    let inserted = run(
        "INSERT INTO dnk_test.items (label, price, qty, tags, meta, uid, seen, day, span, ok, mood, ip)
         VALUES ('Café', 12345.678, 9007199254740993, ARRAY['a','b c'], '{\"k\": [1, 2]}',
                 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11', '2026-10-21 08:30:00.5+00', '2026-10-21',
                 '1 day 02:03:04', true, 'ok', '10.0.0.1'),
                ('Thé', -0.004, NULL, '{}', NULL, NULL, NULL, NULL, NULL, false, 'ko', NULL)",
    )
    .await;
    assert_eq!(inserted.affected, Some(2));

    let outcome = run("SELECT label, price, qty, tags, meta, uid, seen, day, span, ok, mood, ip FROM dnk_test.items ORDER BY id").await;
    let row = &outcome.first_rows[0];
    assert_eq!(row[0], Value::Text("Café".into()));
    assert_eq!(row[1], Value::Text("12345.678".into()));
    assert_eq!(row[2], Value::Int(9007199254740993));
    assert_eq!(row[3], Value::Text("{a,\"b c\"}".into()));
    assert_eq!(row[4], Value::Text("{\"k\": [1, 2]}".into()));
    assert_eq!(
        row[5],
        Value::Text("a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11".into())
    );
    assert_eq!(row[6], Value::Text("2026-10-21 08:30:00.5+00".into()));
    assert_eq!(row[7], Value::Text("2026-10-21".into()));
    assert_eq!(row[8], Value::Text("1 day 02:03:04".into()));
    assert_eq!(row[9], Value::Bool(true));
    assert_eq!(row[10], Value::Text("ok".into()));
    assert_eq!(row[11], Value::Text("10.0.0.1".into()));
    assert_eq!(outcome.first_rows[1][1], Value::Text("-0.004".into()));
    assert_eq!(outcome.first_rows[1][3], Value::Text("{}".into()));
    assert_eq!(outcome.columns[1].kind, ValueKind::Number);

    // NOTICE recueillis.
    let notice = run("DO $$ BEGIN RAISE NOTICE 'bonjour %', 42; END $$").await;
    assert_eq!(notice.messages, ["NOTICE: bonjour 42"]);

    // Plusieurs commandes dans une même chaîne : protocole simple.
    let multi = run("SELECT 1 AS a; SELECT 2 AS b").await;
    assert_eq!(multi.columns[0].name, "a");

    // Plans estimé et réel ; ANALYZE n'a pas d'effet durable.
    let plan = sessions
        .explain(
            &id,
            "SELECT * FROM dnk_test.items WHERE label = 'Café'",
            false,
        )
        .await
        .unwrap();
    assert!(!plan.analyzed);
    let plan = sessions
        .explain(&id, "DELETE FROM dnk_test.items", true)
        .await
        .unwrap();
    assert!(plan.analyzed);
    assert!(plan.execution_ms.is_some());
    assert_eq!(
        run("SELECT count(*) FROM dnk_test.items").await.first_rows[0][0],
        Value::Int(2)
    );

    // Métadonnées.
    let tables = sessions
        .objects(&id, "dnk_test", ObjectKind::Table)
        .await
        .unwrap();
    assert_eq!(tables[0].name, "items");
    let functions = sessions
        .objects(&id, "dnk_test", ObjectKind::Function)
        .await
        .unwrap();
    assert_eq!(functions[0].detail.as_deref(), Some("(x integer)"));
    let source = sessions.source(&id, &functions[0]).await.unwrap();
    assert!(source.contains("CREATE OR REPLACE FUNCTION dnk_test.twice"));
    let parameters = sessions.parameters(&id, &functions[0]).await.unwrap();
    assert_eq!(
        parameters,
        [
            RoutineParameter {
                name: "x".into(),
                data_type: "integer".into(),
                mode: ParameterMode::In
            },
            RoutineParameter {
                name: String::new(),
                data_type: "integer".into(),
                mode: ParameterMode::Return
            }
        ]
    );
    // Colonnes renvoyées : aucune (fonction scalaire), RETURNS TABLE, SETOF une table.
    assert!(sessions
        .routine_columns(&id, &functions[0])
        .await
        .unwrap()
        .is_empty());
    run(
        "CREATE FUNCTION dnk_test.labels(p text) RETURNS TABLE (id int, label text)
           LANGUAGE sql AS 'SELECT id, label FROM dnk_test.items WHERE label LIKE p'",
    )
    .await;
    run(
        "CREATE FUNCTION dnk_test.all_items() RETURNS SETOF dnk_test.items
           LANGUAGE sql AS 'SELECT * FROM dnk_test.items'",
    )
    .await;
    let functions = sessions
        .objects(&id, "dnk_test", ObjectKind::Function)
        .await
        .unwrap();
    let find = |name: &str| functions.iter().find(|f| f.name == name).unwrap().clone();
    let labels = sessions
        .routine_columns(&id, &find("labels"))
        .await
        .unwrap();
    let names: Vec<_> = labels
        .iter()
        .map(|c| (c.name.as_str(), c.data_type.as_str()))
        .collect();
    assert_eq!(names, [("id", "integer"), ("label", "text")]);
    let items = sessions
        .routine_columns(&id, &find("all_items"))
        .await
        .unwrap();
    assert_eq!(items[1].name, "label");
    assert_eq!(items.len(), 13);
    let types = sessions
        .objects(&id, "dnk_test", ObjectKind::Type)
        .await
        .unwrap();
    assert_eq!(types[0].detail.as_deref(), Some("enum"));
    let indexes = sessions
        .table_objects(&id, "dnk_test", "items", ObjectKind::Index)
        .await
        .unwrap();
    assert_eq!(indexes[0].kind, ObjectKind::PrimaryKey);
    assert_eq!(indexes[1].detail.as_deref(), Some("(label)"));
    let columns = sessions.columns(&id, "dnk_test", "items").await.unwrap();
    assert_eq!(columns[2].data_type, "numeric(12,3)");
    assert!(columns[0].primary_key);
    // serial (séquence par défaut) et colonne d'identité.
    assert!(columns[0].auto_increment && !columns[1].auto_increment);
    run("CREATE TABLE dnk_test.tickets (id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, t text)")
        .await;
    let tickets = sessions.columns(&id, "dnk_test", "tickets").await.unwrap();
    assert!(tickets[0].auto_increment && !tickets[1].auto_increment);
    let all = sessions.schema_columns(&id, "dnk_test").await.unwrap();
    let items = all.iter().find(|t| t.table == "items").unwrap();
    assert_eq!(items.columns, columns);

    // Annulation.
    let sessions = std::sync::Arc::new(sessions);
    let (s, i) = (sessions.clone(), id.clone());
    let slow = tokio::spawn(async move { s.execute(&i, "SELECT pg_sleep(10)", 1).await });
    tokio::time::sleep(std::time::Duration::from_millis(300)).await;
    sessions.cancel(&id).await.unwrap();
    assert_eq!(slow.await.unwrap().unwrap_err().code, ErrorCode::Cancelled);

    sessions
        .execute(&id, "DROP SCHEMA dnk_test CASCADE", 1)
        .await
        .unwrap();
}

/// Serveur MySQL ou MariaDB de test, s'il est configuré (`hôte:port:utilisateur:mot de passe`).
fn mysql_config() -> Option<(ConnectionConfig, String)> {
    let spec = std::env::var("DATANUKI_TEST_MYSQL").ok()?;
    let parts: Vec<&str> = spec.splitn(4, ':').collect();
    let [host, port, user, password] = parts[..] else {
        return None;
    };
    Some((
        ConnectionConfig {
            provider: Provider::Mysql,
            host: host.into(),
            port: port.parse().ok(),
            username: user.into(),
            ssl: SslMode::Prefer,
            ..sqlite_config("")
        },
        password.into(),
    ))
}

#[tokio::test]
async fn mysql_end_to_end() {
    let Some((config, password)) = mysql_config() else {
        eprintln!("DATANUKI_TEST_MYSQL absent : test MySQL / MariaDB ignoré");
        return;
    };
    let sessions = Sessions::new();
    let info = sessions.open(&config, Some(&password)).await.unwrap();
    let mariadb = info.server.version.starts_with("MariaDB");
    // Sans TLS : authentification caching_sha2 de MySQL 8 par la clé publique du serveur.
    let plain = ConnectionConfig {
        ssl: SslMode::Disable,
        ..config.clone()
    };
    let other = sessions.open(&plain, Some(&password)).await.unwrap();
    sessions.close(&other.session_id);
    assert!(mariadb || info.server.version.starts_with("MySQL"));
    let id = info.session_id;
    let run = |sql: &'static str| {
        let (sessions, id) = (&sessions, id.clone());
        async move { sessions.execute(&id, sql, 1000).await.unwrap() }
    };
    run("DROP DATABASE IF EXISTS dnk_test").await;
    run("CREATE DATABASE dnk_test CHARACTER SET utf8mb4").await;
    run("USE dnk_test").await;
    run(
        "CREATE TABLE clients (id INT AUTO_INCREMENT PRIMARY KEY, nom VARCHAR(80) NOT NULL,
           ville VARCHAR(40), UNIQUE KEY uq_nom (nom))",
    )
    .await;
    run("CREATE TABLE commandes (
           id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, client_id INT NOT NULL,
           total DECIMAL(12,2), payee TINYINT(1), le DATETIME(3), donnees JSON, photo BLOB,
           drapeaux BIT(4), INDEX idx_client (client_id),
           CONSTRAINT fk_client FOREIGN KEY (client_id) REFERENCES clients (id))")
    .await;
    run(
        "CREATE TRIGGER trg_total BEFORE INSERT ON commandes FOR EACH ROW
           BEGIN IF NEW.total < 0 THEN SET NEW.total = 0; END IF; END",
    )
    .await;
    run(
        "CREATE FUNCTION double_total(x DECIMAL(12,2)) RETURNS DECIMAL(12,2) DETERMINISTIC
           RETURN x * 2",
    )
    .await;
    run("CREATE EVENT purge_paniers ON SCHEDULE EVERY 1 DAY DISABLE
           DO DELETE FROM commandes WHERE total = 0")
    .await;
    let inserted =
        run("INSERT INTO clients (nom, ville) VALUES ('Café Lumière', 'Lyon'), ('Thé', NULL)")
            .await;
    assert_eq!(inserted.affected, Some(2));
    run(
        "INSERT INTO commandes (client_id, total, payee, le, donnees, photo, drapeaux)
         VALUES (1, 1234.5, 1, '2026-10-21 08:30:00.250', '{\"k\": [1, 2]}', x'CAFE', b'1010'),
                (2, -3, 0, NULL, NULL, NULL, NULL)",
    )
    .await;

    let outcome = run(
        "SELECT c.nom, o.id, o.total, o.payee, o.le, o.donnees, o.photo, o.drapeaux,
                              double_total(o.total) AS d
                       FROM commandes o JOIN clients c ON c.id = o.client_id ORDER BY o.id",
    )
    .await;
    let row = &outcome.first_rows[0];
    assert_eq!(row[0], Value::Text("Café Lumière".into()));
    assert_eq!(row[1], Value::Int(1));
    assert_eq!(row[2], Value::Text("1234.50".into()));
    assert_eq!(row[3], Value::Bool(true));
    assert_eq!(row[4], Value::Text("2026-10-21 08:30:00.250".into()));
    // JSON : type à part pour MySQL ; alias de LONGTEXT pour MariaDB.
    let json = if mariadb {
        ValueKind::Text
    } else {
        ValueKind::Json
    };
    assert_eq!(outcome.columns[5].kind, json);
    assert_eq!(row[6], Value::Text("0xCAFE".into()));
    assert_eq!(row[7], Value::Int(10));
    assert_eq!(row[8], Value::Text("2469.00".into()));
    assert_eq!(outcome.columns[1].type_name, "bigint unsigned");
    // Déclencheur : total négatif ramené à 0.
    assert_eq!(outcome.first_rows[1][2], Value::Text("0.00".into()));

    // Procédure à deux jeux de résultats : chacun gardé à part (pages, export).
    run("CREATE PROCEDURE resume_client(IN p_id INT)
           BEGIN
             SELECT nom, ville FROM clients WHERE id = p_id;
             SELECT id, total FROM commandes WHERE client_id = p_id;
           END")
    .await;
    let summary = run("CALL resume_client(1)").await;
    assert_eq!(summary.columns[0].name, "nom");
    assert_eq!(
        summary.first_rows,
        vec![vec![
            Value::Text("Café Lumière".into()),
            Value::Text("Lyon".into())
        ]]
    );
    assert_eq!(summary.more.len(), 1);
    let orders = &summary.more[0];
    assert_eq!(orders.columns[1].name, "total");
    assert_eq!(orders.row_count, 1);
    assert!(orders.result_id.is_some() && orders.result_id != summary.result_id);
    assert_eq!(
        sessions
            .page(orders.result_id.as_ref().unwrap(), 0, 10)
            .unwrap()[0][1],
        Value::Text("1234.50".into())
    );
    // Procédure sans lignes : nombre de lignes modifiées, pas de jeu.
    run("CREATE PROCEDURE renomme(IN p_ville VARCHAR(40))
           BEGIN UPDATE clients SET ville = p_ville WHERE ville IS NULL; END")
    .await;
    let renamed = run("CALL renomme('Nantes')").await;
    assert!(renamed.result_id.is_none() && renamed.more.is_empty());
    assert_eq!(renamed.affected, Some(1));
    // Une instruction ordinaire : un seul jeu, lignes modifiées comme avant.
    let updated = run("UPDATE clients SET ville = 'Lyon' WHERE id = 1").await;
    assert_eq!((updated.affected, updated.more.len()), (Some(0), 0));

    // Avertissements du serveur.
    let warned = run("SELECT CAST('12abc' AS SIGNED) AS n").await;
    assert!(!warned.messages.is_empty(), "{:?}", warned.messages);

    // Plans estimé et réel ; ANALYZE d'une modification n'a pas d'effet durable.
    let plan = sessions
        .explain(&id, "SELECT * FROM commandes WHERE client_id = 1", false)
        .await
        .unwrap();
    assert!(!plan.analyzed);
    let plan = sessions
        .explain(
            &id,
            "SELECT c.nom FROM clients c JOIN commandes o ON o.client_id = c.id",
            true,
        )
        .await
        .unwrap();
    assert!(plan.analyzed);
    assert!(plan.root.actual_ms.is_some());
    if mariadb {
        sessions
            .explain(&id, "DELETE FROM commandes WHERE total > 100", true)
            .await
            .unwrap();
        assert_eq!(
            run("SELECT COUNT(*) FROM commandes").await.first_rows[0][0],
            Value::Int(2)
        );
    }

    // Métadonnées.
    let schemas = sessions.schemas(&id).await.unwrap();
    assert!(schemas.iter().any(|s| s.name == "dnk_test" && s.is_default));
    assert!(schemas
        .iter()
        .any(|s| s.name == "information_schema" && s.is_system));
    let tables = sessions
        .objects(&id, "dnk_test", ObjectKind::Table)
        .await
        .unwrap();
    assert_eq!(
        tables.iter().map(|t| t.name.as_str()).collect::<Vec<_>>(),
        ["clients", "commandes"]
    );
    let triggers = sessions
        .objects(&id, "dnk_test", ObjectKind::Trigger)
        .await
        .unwrap();
    assert_eq!(triggers[0].parent.as_deref(), Some("commandes"));
    let events = sessions
        .objects(&id, "dnk_test", ObjectKind::Event)
        .await
        .unwrap();
    assert_eq!(events[0].name, "purge_paniers");
    assert_eq!(events[0].detail.as_deref(), Some("EVERY 1 DAY · DISABLED"));
    let source = sessions.source(&id, &events[0]).await.unwrap();
    assert!(source.contains("EVENT `purge_paniers`"), "{source}");
    let functions = sessions
        .objects(&id, "dnk_test", ObjectKind::Function)
        .await
        .unwrap();
    let source = sessions.source(&id, &functions[0]).await.unwrap();
    assert!(source.contains("FUNCTION `double_total`"), "{source}");
    let indexes = sessions
        .table_objects(&id, "dnk_test", "commandes", ObjectKind::Index)
        .await
        .unwrap();
    assert_eq!(indexes[0].kind, ObjectKind::PrimaryKey);
    assert!(indexes.iter().any(|i| i.name == "idx_client"));
    let keys = sessions
        .table_objects(&id, "dnk_test", "commandes", ObjectKind::ForeignKey)
        .await
        .unwrap();
    assert_eq!(keys[0].detail.as_deref(), Some("(client_id) → clients(id)"));
    let relations = sessions.relations(&id, "dnk_test").await.unwrap();
    assert_eq!(relations.len(), 1);
    assert_eq!(
        (relations[0].table.as_str(), relations[0].ref_table.as_str()),
        ("commandes", "clients")
    );
    assert_eq!(relations[0].ref_columns, ["id"]);
    run(
        "CREATE TABLE lignes (id INT PRIMARY KEY, commande_id BIGINT UNSIGNED, qte INT,
           CONSTRAINT ck_qte CHECK (qte > 0), INDEX idx_qte (qte DESC, id),
           CONSTRAINT fk_cmd FOREIGN KEY (commande_id) REFERENCES commandes (id)
             ON DELETE CASCADE ON UPDATE SET NULL)",
    )
    .await;
    let design = sessions
        .table_design(&id, "dnk_test", "lignes")
        .await
        .unwrap();
    let qte = design.indexes.iter().find(|i| i.name == "idx_qte").unwrap();
    assert_eq!(qte.columns, ["qte DESC", "id"]);
    let key = &design.foreign_keys[0];
    assert_eq!(
        (key.name.as_str(), key.ref_table.as_str()),
        ("fk_cmd", "commandes")
    );
    assert_eq!(
        (key.on_delete, key.on_update),
        (ReferentialAction::Cascade, ReferentialAction::SetNull)
    );
    assert_eq!(design.checks[0].name, "ck_qte");
    assert!(
        design.checks[0].expression.contains("qte"),
        "{:?}",
        design.checks
    );
    run("DROP TABLE lignes").await;
    let parameters = sessions.parameters(&id, &functions[0]).await.unwrap();
    assert_eq!(parameters[0].mode, ParameterMode::Return);
    assert_eq!(parameters[1].name, "x");
    assert_eq!(parameters[1].data_type, "decimal(12,2)");
    let columns = sessions
        .columns(&id, "dnk_test", "commandes")
        .await
        .unwrap();
    assert!(columns[0].primary_key);
    assert_eq!(columns[2].data_type, "decimal(12,2)");
    assert!(columns[0].auto_increment && !columns[1].auto_increment);
    let all = sessions.schema_columns(&id, "dnk_test").await.unwrap();
    let commandes = all.iter().find(|t| t.table == "commandes").unwrap();
    assert_eq!(commandes.columns, columns);
    let completion = sessions.completion(&id, "dnk_test").await.unwrap();
    assert_eq!(completion[0].columns, ["id", "nom", "ville"]);
    let ddl = sessions
        .source(
            &id,
            &DbObject::new("dnk_test", "clients", ObjectKind::Table),
        )
        .await
        .unwrap();
    assert!(ddl.starts_with("CREATE TABLE `clients`"), "{ddl}");

    // Annulation par KILL QUERY.
    let sessions = std::sync::Arc::new(sessions);
    let (s, i) = (sessions.clone(), id.clone());
    let slow = tokio::spawn(async move { s.execute(&i, "SELECT SLEEP(10)", 1).await });
    tokio::time::sleep(std::time::Duration::from_millis(400)).await;
    sessions.cancel(&id).await.unwrap();
    let cancelled = slow.await.unwrap();
    // SLEEP interrompu renvoie 1 sans erreur sur certains serveurs : les deux sont admis.
    assert!(
        cancelled
            .as_ref()
            .is_err_and(|e| e.code == ErrorCode::Cancelled)
            || cancelled.as_ref().is_ok_and(|r| r
                .first_rows
                .first()
                .is_some_and(|row| row[0] == Value::Int(1))),
        "{cancelled:?}"
    );

    sessions
        .execute(&id, "DROP DATABASE dnk_test", 1)
        .await
        .unwrap();
}
