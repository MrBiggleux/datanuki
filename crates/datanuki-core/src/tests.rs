//! Tests de bout en bout du moteur : SQLite (toujours), et les serveurs donnés par une variable
//! d'environnement (test ignoré sans elle) : PostgreSQL `DATANUKI_TEST_PG`
//! (`hôte:port:base:utilisateur:mot de passe`), MySQL / MariaDB `DATANUKI_TEST_MYSQL`
//! (`hôte:port:utilisateur:mot de passe`), SQL Server `DATANUKI_TEST_SQLSERVER` (comme
//! PostgreSQL), Oracle `DATANUKI_TEST_ORACLE` (`hôte:port:utilisateur:mot de passe:SID:service`).
//! `DATANUKI_TEST_REQUIRED=1` (CI) : une variable absente est un échec.

use crate::types::*;
use crate::{ErrorCode, Sessions};

use crate::plan::{Plan, StatKind};

mod cursors;
mod oracle;
mod sqlserver;

/// Mesure d'un plan réel, 0 si la base ne l'a pas donnée.
fn measure(plan: &Plan, kind: StatKind) -> f64 {
    let stat = plan.statistics.iter().find(|s| s.kind == kind);
    stat.map_or(0.0, |s| s.value)
}

/// CI : aucun serveur oublié. Sans cette garde, une variable mal écrite laisserait passer des
/// tests qui n'ont rien vérifié.
#[test]
fn serveurs_exiges() {
    if std::env::var_os("DATANUKI_TEST_REQUIRED").is_none() {
        return;
    }
    assert!(postgres_config().is_some(), "DATANUKI_TEST_PG");
    assert!(mysql_config().is_some(), "DATANUKI_TEST_MYSQL");
    assert!(
        sqlserver::sqlserver_config().is_some(),
        "DATANUKI_TEST_SQLSERVER"
    );
    assert!(oracle_config().is_some(), "DATANUKI_TEST_ORACLE");
}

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

/// Export complet relu en flux (`Sessions::export_query`) dans chaque format : toutes les
/// lignes, progression, puis annulation (fichier commencé supprimé).
async fn check_export_query(sessions: &Sessions, id: &str, sql: &str, expected: usize) {
    use std::sync::atomic::AtomicBool;
    let dir = tempfile::tempdir().unwrap();
    let options = |format| ExportOptions {
        format,
        delimiter: ';',
        header: true,
        sheet_name: None,
        null_text: None,
        table: Some("copie".into()),
        provider: Some(sessions.provider(id).unwrap()),
    };
    for format in [
        ExportFormat::Json,
        ExportFormat::Sql,
        ExportFormat::Csv,
        ExportFormat::Markdown,
        ExportFormat::Xlsx,
        ExportFormat::Parquet,
    ] {
        let path = dir.path().join(format!("all-{format:?}"));
        let mut last = 0;
        let summary = sessions
            .export_query(
                id,
                sql,
                &path,
                &options(format),
                &AtomicBool::new(false),
                &mut |n| last = n,
            )
            .await
            .unwrap();
        assert_eq!((summary.rows, summary.truncated), (expected, false));
        assert_eq!(last, expected, "{format:?}");
        let bytes = std::fs::read(&path).unwrap();
        match format {
            ExportFormat::Json => {
                let rows: Vec<serde_json::Value> = serde_json::from_slice(&bytes).unwrap();
                assert_eq!(rows.len(), expected);
            }
            ExportFormat::Sql => {
                let text = String::from_utf8(bytes).unwrap();
                assert_eq!(text.lines().count(), expected);
                assert!(text.starts_with("INSERT INTO copie ("));
            }
            ExportFormat::Csv => {
                assert_eq!(
                    String::from_utf8(bytes).unwrap().lines().count(),
                    expected + 1
                );
            }
            ExportFormat::Markdown => {
                assert_eq!(
                    String::from_utf8(bytes).unwrap().lines().count(),
                    expected + 2
                );
            }
            ExportFormat::Xlsx => assert_eq!(&bytes[..2], b"PK"),
            ExportFormat::Parquet => {
                assert_eq!(&bytes[..4], b"PAR1");
                let check = duckdb::Connection::open_in_memory().unwrap();
                let count: i64 = check
                    .query_row(
                        &format!(
                            "SELECT count(*) FROM read_parquet('{}')",
                            path.to_str().unwrap().replace('\'', "''")
                        ),
                        [],
                        |r| r.get(0),
                    )
                    .unwrap();
                assert_eq!(count as usize, expected);
            }
        }
    }
    // Annulé : erreur dite, fichier commencé supprimé.
    let path = dir.path().join("cancelled.csv");
    let error = sessions
        .export_query(
            id,
            sql,
            &path,
            &options(ExportFormat::Csv),
            &AtomicBool::new(true),
            &mut |_| {},
        )
        .await
        .unwrap_err();
    assert_eq!(error.code, ErrorCode::Cancelled);
    assert!(!path.exists());
}

#[tokio::test]
async fn postgres_export_query() {
    let Some((config, password)) = postgres_config() else {
        eprintln!("DATANUKI_TEST_PG absent : test PostgreSQL ignoré");
        return;
    };
    let sessions = Sessions::new();
    let info = sessions.open(&config, Some(&password)).await.unwrap();
    // Plus de lignes qu'un lot de lecture (`SCAN_BATCH`) : lues et écrites en flux.
    check_export_query(
        &sessions,
        &info.session_id,
        "SELECT g AS id, 'ligne ' || g AS nom, g * 1.5 AS prix, NULL::text AS vide \
         FROM generate_series(1, 5000) AS g",
        5000,
    )
    .await;
}

/// Connexion en lecture seule : modification refusée par la base elle-même (le contrôle de
/// l'interface mis à part), acceptée une fois la lecture seule levée pour la session, refusée
/// de nouveau quand elle est rétablie. `ddl` : DDL refusé aussi (SQLite, PostgreSQL).
async fn check_read_only(config: &ConnectionConfig, password: Option<&str>, ddl: bool) {
    let sessions = Sessions::new();
    let writer = sessions.open(config, password).await.unwrap();
    let run = |id: String, sql: String| {
        let sessions = &sessions;
        async move { sessions.execute(&id, &sql, 10).await }
    };
    let w = writer.session_id.clone();
    run(w.clone(), "DROP TABLE IF EXISTS ro_test".into())
        .await
        .unwrap();
    run(w.clone(), "CREATE TABLE ro_test (id INTEGER)".into())
        .await
        .unwrap();
    let read_only = ConnectionConfig {
        read_only: true,
        diagnostics_pack: false,
        encrypted: false,
        masking: None,
        ..config.clone()
    };
    let info = sessions.open(&read_only, password).await.unwrap();
    let id = info.session_id.clone();
    let insert = "INSERT INTO ro_test (id) VALUES (1)".to_string();
    assert!(run(id.clone(), insert.clone()).await.is_err());
    run(id.clone(), "SELECT COUNT(*) FROM ro_test".into())
        .await
        .unwrap();
    sessions.set_writable(&id, true).await.unwrap();
    run(id.clone(), insert.clone()).await.unwrap();
    sessions.set_writable(&id, false).await.unwrap();
    assert!(run(id.clone(), insert).await.is_err());
    if ddl {
        assert!(run(id.clone(), "DROP TABLE ro_test".into()).await.is_err());
    }
    run(w, "DROP TABLE ro_test".into()).await.unwrap();
}

#[tokio::test]
async fn sqlite_read_only() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("ro.db");
    rusqlite::Connection::open(&file).unwrap();
    check_read_only(&sqlite_config(file.to_str().unwrap()), None, true).await;
}

#[tokio::test]
async fn postgres_read_only() {
    let Some((config, password)) = postgres_config() else {
        eprintln!("DATANUKI_TEST_PG absent : test PostgreSQL ignoré");
        return;
    };
    check_read_only(&config, Some(&password), true).await;
}

#[tokio::test]
async fn mysql_read_only() {
    let Some((config, password)) = mysql_config() else {
        eprintln!("DATANUKI_TEST_MYSQL absent : test MySQL / MariaDB ignoré");
        return;
    };
    // Données seulement : le DDL n'est pas vérifié ici (l'interface le refuse dans tous les cas).
    // Sa propre base : un serveur neuf n'en a aucune.
    let sessions = Sessions::new();
    let admin = sessions.open(&config, Some(&password)).await.unwrap();
    let run = |sql: &'static str| {
        let (sessions, id) = (&sessions, admin.session_id.clone());
        async move { sessions.execute(&id, sql, 1).await.unwrap() }
    };
    run("CREATE DATABASE IF NOT EXISTS dn_lecture").await;
    let config = ConnectionConfig {
        database: "dn_lecture".into(),
        ..config
    };
    check_read_only(&config, Some(&password), false).await;
    run("DROP DATABASE dn_lecture").await;
}

/// Tunnel SSH réel : `DATANUKI_TEST_SSH=hôte:port:utilisateur:mot de passe` (serveur SSH),
/// la base de `DATANUKI_TEST_PG` étant donnée telle que le serveur SSH la voit ;
/// `DATANUKI_TEST_SSH_KEY=fichier:phrase de passe` essaie aussi une clé privée.
fn ssh_config() -> Option<crate::ssh::SshTunnel> {
    let spec = std::env::var("DATANUKI_TEST_SSH").ok()?;
    let parts: Vec<&str> = spec.splitn(4, ':').collect();
    let [host, port, user, password] = parts[..] else {
        return None;
    };
    Some(crate::ssh::SshTunnel {
        host: host.into(),
        port: port.parse().ok(),
        username: user.into(),
        auth: crate::ssh::SshAuth::Password,
        key_file: None,
        secret: Some(password.into()),
    })
}

#[tokio::test]
async fn postgres_through_ssh() {
    let (Some((config, password)), Some(ssh)) = (postgres_config(), ssh_config()) else {
        eprintln!("DATANUKI_TEST_SSH ou DATANUKI_TEST_PG absent : test du tunnel SSH ignoré");
        return;
    };
    let dir = tempfile::tempdir().unwrap();
    crate::ssh::set_known_hosts(dir.path().join("known_hosts"));
    let config = ConnectionConfig {
        ssh: Some(ssh.clone()),
        ..config
    };
    // Clé du serveur inconnue (sauf si `~/.ssh/known_hosts` la connaît) : approuvée par son
    // empreinte, puis la connexion passe.
    let sessions = Sessions::new();
    let info = match sessions.open(&config, Some(&password)).await {
        Ok(info) => info,
        Err(error) => {
            assert_eq!(error.code, ErrorCode::SshUnknownHost, "{error:?}");
            let label = error.subject.clone().unwrap();
            assert_eq!(label, ssh.label());
            let shown = error.detail.clone().unwrap();
            assert!(shown.starts_with("SHA256:"));
            assert_eq!(
                crate::ssh::trust_host(&label, "SHA256:autre")
                    .unwrap_err()
                    .code,
                ErrorCode::SshHostKeyChanged
            );
            crate::ssh::trust_host(&label, &shown).unwrap();
            sessions.open(&config, Some(&password)).await.unwrap()
        }
    };
    let outcome = sessions
        .execute(&info.session_id, "SELECT 40 + 2", 10)
        .await
        .unwrap();
    assert_eq!(outcome.first_rows[0][0], Value::Int(42));
    // Catalogue lu sur ses propres connexions, par le même tunnel.
    assert!(!sessions.schemas(&info.session_id).await.unwrap().is_empty());

    // Mauvais mot de passe SSH (autre compte : autre tunnel) : refus du serveur SSH.
    let wrong = ConnectionConfig {
        ssh: Some(crate::ssh::SshTunnel {
            username: "personne".into(),
            secret: Some("faux".into()),
            ..ssh.clone()
        }),
        ..config.clone()
    };
    let error = Sessions::new()
        .open(&wrong, Some(&password))
        .await
        .unwrap_err();
    assert_eq!(error.code, ErrorCode::SshAuthFailed);
    assert_eq!(error.subject.as_deref(), Some(ssh.label().as_str()));

    // Base injoignable depuis le serveur SSH : redirection refusée, dite comme telle.
    let nowhere = ConnectionConfig {
        port: Some(1),
        ..config.clone()
    };
    let error = Sessions::new()
        .open(&nowhere, Some(&password))
        .await
        .unwrap_err();
    assert_eq!(error.code, ErrorCode::SshForwardRefused);

    // Clé privée chiffrée : sans phrase de passe, puis avec.
    if let Some((file, phrase)) = std::env::var("DATANUKI_TEST_SSH_KEY").ok().and_then(|v| {
        v.split_once(':')
            .map(|(f, p)| (f.to_string(), p.to_string()))
    }) {
        let mut by_key = crate::ssh::SshTunnel {
            auth: crate::ssh::SshAuth::Key,
            key_file: Some(file),
            secret: None,
            ..ssh.clone()
        };
        let keyed = |ssh: crate::ssh::SshTunnel| ConnectionConfig {
            ssh: Some(ssh),
            ..config.clone()
        };
        let error = Sessions::new()
            .open(&keyed(by_key.clone()), Some(&password))
            .await
            .unwrap_err();
        assert_eq!(error.code, ErrorCode::SshKeyFile);
        by_key.secret = Some(phrase);
        let sessions = Sessions::new();
        let info = sessions
            .open(&keyed(by_key), Some(&password))
            .await
            .unwrap();
        sessions
            .execute(&info.session_id, "SELECT 1", 10)
            .await
            .unwrap();
    }
}

/// PostgreSQL réel par une chaîne de connexion gardée telle quelle (URL sans mot de passe,
/// mot de passe du trousseau ajouté par le pilote).
#[tokio::test]
async fn postgres_par_chaine() {
    let Some((config, password)) = postgres_config() else {
        eprintln!("DATANUKI_TEST_PG absent : test PostgreSQL ignoré");
        return;
    };
    let url = format!(
        "postgresql://{}@{}:{}/{}?application_name=chaine",
        config.username,
        config.host,
        config.port.unwrap_or(5432),
        config.database
    );
    let by_string = ConnectionConfig {
        host: String::new(),
        port: None,
        database: String::new(),
        username: String::new(),
        connection_string: Some(url),
        client_id: None,
        sid: false,
        ..config
    };
    let sessions = Sessions::new();
    let info = sessions.open(&by_string, Some(&password)).await.unwrap();
    let result = sessions
        .execute(
            &info.session_id,
            "SELECT current_setting('application_name')",
            10,
        )
        .await
        .unwrap();
    assert_eq!(result.first_rows[0][0], Value::Text("chaine".into()));
    // Mauvais mot de passe : refusé comme avec les champs.
    let error = Sessions::new()
        .open(&by_string, Some("faux"))
        .await
        .unwrap_err();
    assert_eq!(error.code, ErrorCode::AuthFailed);
}

/// Catalogue lu sur des connexions à part : l'arborescence et l'auto-complétion n'attendent
/// pas la requête en cours dans la feuille, et se lisent en parallèle.
#[tokio::test(flavor = "multi_thread")]
async fn postgres_catalogue_en_parallele() {
    let Some((config, password)) = postgres_config() else {
        eprintln!("DATANUKI_TEST_PG absent : test PostgreSQL ignoré");
        return;
    };
    let sessions = std::sync::Arc::new(Sessions::new());
    let info = sessions.open(&config, Some(&password)).await.unwrap();
    let id = info.session_id.clone();
    let busy = {
        let (sessions, id) = (sessions.clone(), id.clone());
        tokio::spawn(async move { sessions.execute(&id, "SELECT pg_sleep(3)", 10).await })
    };
    tokio::time::sleep(std::time::Duration::from_millis(300)).await;
    let started = std::time::Instant::now();
    let schema = info.server.default_schema.clone();
    let (schemas, tables, views, completion) = tokio::join!(
        sessions.schemas(&id),
        sessions.objects(&id, &schema, ObjectKind::Table),
        sessions.objects(&id, &schema, ObjectKind::View),
        sessions.completion(&id, &schema),
    );
    assert!(schemas.unwrap().iter().any(|s| s.name == schema));
    tables.unwrap();
    views.unwrap();
    completion.unwrap();
    assert!(
        started.elapsed() < std::time::Duration::from_secs(2),
        "catalogue bloqué par la feuille : {:?}",
        started.elapsed()
    );
    busy.await.unwrap().unwrap();
    // Validation manuelle : la table créée, pas encore validée, se voit dans l'arborescence.
    sessions.set_auto_commit(&id, false).await.unwrap();
    sessions
        .execute(&id, "CREATE TABLE catalogue_tx (id int)", 10)
        .await
        .unwrap();
    let tables = sessions
        .objects(&id, &schema, ObjectKind::Table)
        .await
        .unwrap();
    assert!(tables.iter().any(|t| t.name == "catalogue_tx"));
    sessions.rollback(&id).await.unwrap();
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
        null_text: None,
        table: None,
        provider: None,
    };
    assert_eq!(
        sessions.export(&result_id, &csv, &options).await.unwrap(),
        300
    );
    let text = std::fs::read_to_string(&csv).unwrap();
    assert!(text.starts_with("\u{feff}id,name,born,ratio\n1,Client 1,1990-01-01,1.5\n"));
    let xlsx = dir.path().join("r.xlsx");
    let options = ExportOptions {
        format: ExportFormat::Xlsx,
        ..options
    };
    sessions.export(&result_id, &xlsx, &options).await.unwrap();
    assert!(xlsx.exists());

    // Export complet relu en flux : les 500 lignes, sans la limite de la grille.
    check_export_query(
        &sessions,
        &id,
        "SELECT id, name, born FROM customers ORDER BY id",
        500,
    )
    .await;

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
    let source = sessions.source(&id, &views[0], None).await.unwrap();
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

/// Fichier chiffré par SQLCipher, dans une version donnée du format.
fn encrypted_file(dir: &tempfile::TempDir, name: &str, key: &str, format: u8) -> ConnectionConfig {
    let file = dir.path().join(name);
    let db = rusqlite::Connection::open(&file).unwrap();
    db.pragma_update(None, "key", key).unwrap();
    db.pragma_update(None, "cipher_compatibility", format)
        .unwrap();
    db.execute_batch(
        "CREATE TABLE secrets (id INTEGER PRIMARY KEY, note TEXT);
         INSERT INTO secrets VALUES (1, 'confidentiel')",
    )
    .unwrap();
    let mut config = sqlite_config(file.to_str().unwrap());
    config.encrypted = true;
    config
}

#[tokio::test]
async fn sqlite_encrypted() {
    let sessions = Sessions::new();
    let dir = tempfile::tempdir().unwrap();
    let hex = "2DD29CA851E7B56E4697B0E1F08507293D761A05CE4D1B628663F411A8086D99";
    let raw = format!("x'{hex}'");
    // Clé du fichier, version du format, clé donnée à la connexion.
    let cases = [
        ("l'été ; \"--", 4, "l'été ; \"--"),
        ("phrase", 3, "phrase"),
        ("phrase", 2, "phrase"),
        ("phrase", 1, "phrase"),
        (raw.as_str(), 4, hex),
        (raw.as_str(), 3, raw.as_str()),
        // Phrase secrète qui a la forme d'une clé brute.
        (hex, 4, hex),
    ];
    for (i, (key, format, given)) in cases.into_iter().enumerate() {
        let config = encrypted_file(&dir, &format!("{i}.db"), key, format);
        let bytes = std::fs::read(&config.file).unwrap();
        assert!(!bytes.windows(12).any(|w| w == b"confidentiel"));
        let info = sessions.open(&config, Some(given)).await.unwrap();
        let version = &info.server.version;
        assert!(version.contains("(SQLCipher 4."), "{version}");
        let id = info.session_id;
        let rows = sessions
            .execute(&id, "SELECT note FROM secrets", 10)
            .await
            .unwrap();
        assert_eq!(rows.first_rows[0][0], Value::Text("confidentiel".into()));
        // Catalogue : lu sur une autre connexion, ouverte elle aussi avec la clé.
        let tables = sessions.completion(&id, "main").await.unwrap();
        assert!(tables.iter().any(|t| t.table == "secrets"));
        sessions
            .execute(&id, "INSERT INTO secrets VALUES (2, 'autre')", 10)
            .await
            .unwrap();
        sessions.close(&id);
    }
}

#[tokio::test]
async fn sqlite_encrypted_refusals() {
    let sessions = Sessions::new();
    let dir = tempfile::tempdir().unwrap();
    let config = encrypted_file(&dir, "a.db", "phrase", 4);
    let refusal = |config: ConnectionConfig, password: Option<&'static str>| {
        let sessions = &sessions;
        async move { sessions.open(&config, password).await.unwrap_err() }
    };
    let error = refusal(config.clone(), Some("mauvaise-cle")).await;
    assert_eq!(error.code, ErrorCode::DatabaseKeyRejected);
    assert!(!format!("{error:?}").contains("mauvaise-cle"));
    for password in [None, Some("")] {
        let error = refusal(config.clone(), password).await;
        assert_eq!(error.code, ErrorCode::DatabaseEncrypted);
    }
    // Pas déclaré chiffré : dit aussi ; avec la clé, il s'ouvre.
    let undeclared = sqlite_config(&config.file);
    let error = refusal(undeclared.clone(), None).await;
    assert_eq!(error.code, ErrorCode::DatabaseEncrypted);
    sessions.open(&undeclared, Some("phrase")).await.unwrap();
    // En clair, mais déclaré chiffré.
    let plain = dir.path().join("clair.db");
    rusqlite::Connection::open(&plain)
        .unwrap()
        .execute_batch("CREATE TABLE t (id INTEGER)")
        .unwrap();
    let mut declared = sqlite_config(plain.to_str().unwrap());
    sessions.open(&declared, None).await.unwrap();
    declared.encrypted = true;
    let error = refusal(declared, Some("phrase")).await;
    assert_eq!(error.code, ErrorCode::DatabaseNotEncrypted);
}

/// Coffre Vaultee : phrase secrète ou clé de secours du keystore voisin, ou clé de la base.
#[tokio::test]
async fn sqlite_vaultee() {
    use crate::vaultee::sample::{KEY, KEYSTORE, PHRASE, RECOVERY};
    let sessions = Sessions::new();
    let dir = tempfile::tempdir().unwrap();
    let config = encrypted_file(&dir, "vaultee.db", KEY, 4);
    let keystore = dir.path().join("vaultee.keystore.json");
    let error = sessions.open(&config, Some(PHRASE)).await.unwrap_err();
    assert_eq!(error.code, ErrorCode::DatabaseKeyRejected);
    std::fs::write(&keystore, KEYSTORE).unwrap();
    for secret in [PHRASE, RECOVERY, KEY] {
        let id = sessions
            .open(&config, Some(secret))
            .await
            .unwrap()
            .session_id;
        let tables = sessions.completion(&id, "main").await.unwrap();
        assert!(tables.iter().any(|t| t.table == "secrets"));
        sessions.close(&id);
    }
    let error = sessions.open(&config, Some("autre")).await.unwrap_err();
    assert_eq!(error.code, ErrorCode::DatabaseKeyRejected);
    // Base voisine d'un keystore qui n'est pas le sien : sa propre phrase secrète suffit.
    let other = encrypted_file(&dir, "autre.db", PHRASE, 4);
    sessions.open(&other, Some(PHRASE)).await.unwrap();
}

/// Fichier vide déclaré chiffré : ce qui y est écrit l'est.
#[tokio::test]
async fn sqlite_encrypted_from_empty() {
    let sessions = Sessions::new();
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("neuf.db");
    std::fs::write(&file, b"").unwrap();
    let mut config = sqlite_config(file.to_str().unwrap());
    config.encrypted = true;
    let id = sessions
        .open(&config, Some("phrase"))
        .await
        .unwrap()
        .session_id;
    sessions
        .execute(&id, "CREATE TABLE t (id INTEGER)", 10)
        .await
        .unwrap();
    sessions.close(&id);
    assert!(!std::fs::read(&file).unwrap().starts_with(b"SQLite format"));
    sessions.open(&config, Some("phrase")).await.unwrap();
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

#[test]
fn reads_that_may_run_beside_a_transaction() {
    use crate::session::read_only;
    assert!(read_only("SELECT * FROM t"));
    assert!(read_only(
        "  -- commentaire\nwith a AS (SELECT 1) SELECT * FROM a"
    ));
    assert!(!read_only("SELECT * FROM t FOR UPDATE"));
    assert!(!read_only(
        "WITH a AS (DELETE FROM t RETURNING *) SELECT * FROM a"
    ));
    assert!(!read_only("UPDATE t SET x = 1"));
    assert!(!read_only("BEGIN p; END;"));
}

/// Deux feuilles sur une base locale : la seconde attend son tour, et son annulation ne
/// touche pas la requête de la première.
#[tokio::test]
async fn sqlite_cancel_waiting_run() {
    let dir = tempfile::tempdir().unwrap();
    let sessions = std::sync::Arc::new(Sessions::new());
    let id = sqlite_session(&sessions, &dir).await;
    let (s, i) = (sessions.clone(), id.clone());
    let slow = tokio::spawn(async move {
        s.execute_run(
            &i,
            Some("feuille-1"),
            "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n) SELECT count(*) FROM n",
            1,
            &[])
        .await
    });
    tokio::time::sleep(std::time::Duration::from_millis(200)).await;
    let (s, i) = (sessions.clone(), id.clone());
    let waiting = tokio::spawn(async move {
        s.execute_run(&i, Some("feuille-2"), "SELECT 1", 1, &[])
            .await
    });
    tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    sessions.cancel_run(&id, "feuille-2").await.unwrap();
    let error = waiting.await.unwrap().unwrap_err();
    assert_eq!(error.code, ErrorCode::Cancelled);
    tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    assert!(!slow.is_finished(), "la première requête continue");
    // Exécution déjà finie ou inconnue : rien à annuler.
    sessions.cancel_run(&id, "feuille-3").await.unwrap();
    sessions.cancel_run(&id, "feuille-1").await.unwrap();
    assert_eq!(slow.await.unwrap().unwrap_err().code, ErrorCode::Cancelled);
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

/// État attendu d'un objet : nom, invalide, autres états.
type State = (String, bool, Vec<ObjectState>);

fn state(name: &str, invalid: bool, states: &[ObjectState]) -> State {
    (name.into(), invalid, states.to_vec())
}

/// États des objets qui en ont un ; les autres (actifs et valides) sont laissés de côté.
fn states_of(objects: Vec<DbObject>) -> Vec<State> {
    objects
        .into_iter()
        .filter(|o| o.invalid || !o.states.is_empty())
        .map(|o| (o.name, o.invalid, o.states))
        .collect()
}

/// États de l'arborescence : déclencheur désactivé, contrainte non validée, index invalide,
/// vue matérialisée jamais remplie.
#[tokio::test]
async fn postgres_etats() {
    let Some((config, password)) = postgres_config() else {
        eprintln!("DATANUKI_TEST_PG absent : test PostgreSQL ignoré");
        return;
    };
    let sessions = Sessions::new();
    let info = sessions.open(&config, Some(&password)).await.unwrap();
    let id = info.session_id;
    let run = |sql: &'static str| {
        let (sessions, id) = (&sessions, id.clone());
        async move { sessions.execute(&id, sql, 10).await }
    };
    for sql in [
        "DROP SCHEMA IF EXISTS dnk_etats CASCADE",
        "CREATE SCHEMA dnk_etats",
        "CREATE TABLE dnk_etats.t (id int PRIMARY KEY, a int, b int)",
        "INSERT INTO dnk_etats.t VALUES (1, 1, -1), (2, 1, 2)",
        "CREATE TABLE dnk_etats.f (t_id int)",
        "INSERT INTO dnk_etats.f VALUES (99)",
        "ALTER TABLE dnk_etats.f ADD CONSTRAINT fk_t FOREIGN KEY (t_id) REFERENCES dnk_etats.t NOT VALID",
        "ALTER TABLE dnk_etats.t ADD CONSTRAINT ck_b CHECK (b > 0) NOT VALID",
        "ALTER TABLE dnk_etats.t ADD CONSTRAINT ck_ok CHECK (a > 0)",
        "CREATE FUNCTION dnk_etats.touch() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RETURN NEW; END'",
        "CREATE TRIGGER tr_ok BEFORE UPDATE ON dnk_etats.t FOR EACH ROW EXECUTE FUNCTION dnk_etats.touch()",
        "CREATE TRIGGER tr_off BEFORE UPDATE ON dnk_etats.t FOR EACH ROW EXECUTE FUNCTION dnk_etats.touch()",
        "ALTER TABLE dnk_etats.t DISABLE TRIGGER tr_off",
        "CREATE MATERIALIZED VIEW dnk_etats.vide AS SELECT 1 AS n WITH NO DATA",
        "CREATE MATERIALIZED VIEW dnk_etats.pleine AS SELECT 1 AS n",
    ] {
        run(sql).await.unwrap();
    }
    // Doublons : l'index reste, invalide.
    run("CREATE UNIQUE INDEX CONCURRENTLY ux_a ON dnk_etats.t (a)")
        .await
        .unwrap_err();
    // NOT ENFORCED : PostgreSQL 18 et plus.
    let enforced = run("ALTER TABLE dnk_etats.t ADD CONSTRAINT ck_non CHECK (a > 5) NOT ENFORCED")
        .await
        .is_err();

    use ObjectState::*;
    let objects = |kind| sessions.objects(&id, "dnk_etats", kind);
    let children =
        |table: &'static str, kind| sessions.table_objects(&id, "dnk_etats", table, kind);
    let off = [state("tr_off", false, &[Disabled])];
    assert_eq!(states_of(objects(ObjectKind::Trigger).await.unwrap()), off);
    assert_eq!(
        states_of(children("t", ObjectKind::Trigger).await.unwrap()),
        off
    );
    assert_eq!(
        states_of(objects(ObjectKind::MaterializedView).await.unwrap()),
        [state("vide", false, &[Unusable])]
    );
    assert!(states_of(objects(ObjectKind::Table).await.unwrap()).is_empty());
    assert_eq!(
        states_of(children("t", ObjectKind::Index).await.unwrap()),
        [state("ux_a", true, &[])]
    );
    let mut checks = vec![state("ck_b", false, &[NotValidated])];
    if !enforced {
        checks.push(state("ck_non", false, &[Disabled]));
    }
    assert_eq!(
        states_of(children("t", ObjectKind::Constraint).await.unwrap()),
        checks
    );
    let key = [state("fk_t", false, &[NotValidated])];
    assert_eq!(
        states_of(children("f", ObjectKind::ForeignKey).await.unwrap()),
        key
    );
    let all = sessions.table_states(&id, "dnk_etats").await.unwrap();
    assert_eq!(all[0].kind, ObjectKind::ForeignKey);
    assert_eq!(all[0].parent.as_deref(), Some("f"));
    assert_eq!(all.last().unwrap().kind, ObjectKind::Index);
    assert_eq!(
        states_of(all),
        [&key[..], &checks[..], &[state("ux_a", true, &[])][..]].concat()
    );
    run("DROP SCHEMA dnk_etats CASCADE").await.unwrap();
}

/// Schéma courant choisi pour la connexion (`search_path`), et schémas sans droit d'usage
/// absents de la liste.
#[tokio::test]
async fn postgres_schema_courant() {
    let Some((config, password)) = postgres_config() else {
        eprintln!("DATANUKI_TEST_PG absent : test PostgreSQL ignoré");
        return;
    };
    let sessions = Sessions::new();
    let admin = sessions.open(&config, Some(&password)).await.unwrap();
    for sql in [
        "DROP SCHEMA IF EXISTS dn_app CASCADE",
        "DROP SCHEMA IF EXISTS dn_secret CASCADE",
        "DROP ROLE IF EXISTS dn_lecteur",
        "CREATE SCHEMA dn_app",
        "CREATE TABLE dn_app.commandes (id int)",
        "CREATE SCHEMA dn_secret",
        "CREATE ROLE dn_lecteur LOGIN PASSWORD 'dn-lecteur'",
        "GRANT USAGE ON SCHEMA dn_app TO dn_lecteur",
    ] {
        sessions.execute(&admin.session_id, sql, 10).await.unwrap();
    }

    let app = ConnectionConfig {
        schema: Some("dn_app".into()),
        ..config.clone()
    };
    let info = sessions.open(&app, Some(&password)).await.unwrap();
    assert_eq!(info.server.default_schema, "dn_app");
    sessions
        .execute(&info.session_id, "SELECT * FROM commandes", 10)
        .await
        .unwrap();
    let schemas = sessions.schemas(&info.session_id).await.unwrap();
    let current: Vec<_> = schemas.iter().filter(|s| s.is_default).collect();
    assert_eq!(current.len(), 1);
    assert_eq!(current[0].name, "dn_app");

    let reader = ConnectionConfig {
        username: "dn_lecteur".into(),
        ..config.clone()
    };
    let names: Vec<String> = crate::connection_schemas(&reader, Some("dn-lecteur"))
        .await
        .unwrap()
        .into_iter()
        .map(|s| s.name)
        .collect();
    assert!(names.contains(&"dn_app".to_string()));
    assert!(!names.contains(&"dn_secret".to_string()));

    sessions.close(&info.session_id);
    for sql in [
        "DROP SCHEMA dn_app CASCADE",
        "DROP SCHEMA dn_secret CASCADE",
        "DROP ROLE dn_lecteur",
    ] {
        sessions.execute(&admin.session_id, sql, 10).await.unwrap();
    }
}

/// Import d'un CSV dans une table : par lots, tout ou rien.
#[tokio::test]
async fn postgres_import_csv() {
    use crate::import::{ImportColumn, ImportKind, ImportRequest, ReadOptions};
    let Some((config, password)) = postgres_config() else {
        eprintln!("DATANUKI_TEST_PG absent : test PostgreSQL ignoré");
        return;
    };
    let sessions = Sessions::new();
    let info = sessions.open(&config, Some(&password)).await.unwrap();
    let id = info.session_id;
    for sql in [
        "DROP TABLE IF EXISTS dn_import",
        "CREATE TABLE dn_import (id int PRIMARY KEY, nom text, prix numeric, le date)",
    ] {
        sessions.execute(&id, sql, 10).await.unwrap();
    }
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("produits.csv");
    let mut csv = String::from("Ref;Nom;Prix;Date\n");
    for i in 1..=1203 {
        csv.push_str(&format!("{i};Produit {i};{i},5;31/12/2026\n"));
    }
    std::fs::write(&path, &csv).unwrap();
    let column = |name: &str, kind, source| ImportColumn {
        name: name.into(),
        kind,
        source,
    };
    let mut request = ImportRequest {
        session_id: id.clone(),
        table: "dn_import".into(),
        columns: vec![
            column("id", ImportKind::Number, 0),
            column("nom", ImportKind::Text, 1),
            column("prix", ImportKind::Number, 2),
            column("le", ImportKind::Date, 3),
        ],
        read: ReadOptions {
            path: path.to_string_lossy().into(),
            header: true,
            ..ReadOptions::default()
        },
        empty_as_null: true,
        day_first: true,
        truncate: false,
    };
    let stop = std::sync::atomic::AtomicBool::new(false);
    let mut steps = Vec::new();
    let done = sessions
        .import_data(&request, &stop, &mut |n| steps.push(n))
        .await
        .unwrap();
    assert_eq!(done.rows, 1203);
    assert_eq!(steps, [500, 1000, 1203]);
    let check = sessions
        .execute(
            &id,
            "SELECT count(*), sum(prix), min(le)::text FROM dn_import",
            10,
        )
        .await
        .unwrap();
    let texts: Vec<Option<String>> = check.first_rows[0].iter().map(Value::as_text).collect();
    assert_eq!(
        texts,
        [
            Some("1203".into()),
            Some("724807.5".into()),
            Some("2026-12-31".into())
        ]
    );
    // Clé en double au deuxième lot : rien n'est importé (table vidée d'abord, puis rétablie).
    request.truncate = true;
    csv.push_str("1;Doublon;1;01/01/2026\n");
    std::fs::write(&path, &csv).unwrap();
    let error = sessions
        .import_data(&request, &stop, &mut |_| {})
        .await
        .unwrap_err();
    assert_eq!(error.code, ErrorCode::Sql);
    let count = sessions
        .execute(&id, "SELECT count(*) FROM dn_import", 10)
        .await
        .unwrap();
    assert_eq!(count.first_rows[0][0].as_text().as_deref(), Some("1203"));
    sessions
        .execute(&id, "DROP TABLE dn_import", 10)
        .await
        .unwrap();
}

/// Activité du serveur : session bloquée par une autre (verrou), puis bloquante fermée.
#[tokio::test(flavor = "multi_thread")]
async fn postgres_activite() {
    let Some((config, password)) = postgres_config() else {
        eprintln!("DATANUKI_TEST_PG absent : test PostgreSQL ignoré");
        return;
    };
    let sessions = std::sync::Arc::new(Sessions::new());
    let a = sessions
        .open(&config, Some(&password))
        .await
        .unwrap()
        .session_id;
    let b = sessions
        .open(&config, Some(&password))
        .await
        .unwrap()
        .session_id;
    for sql in [
        "DROP TABLE IF EXISTS dn_verrou",
        "CREATE TABLE dn_verrou (id int PRIMARY KEY, n int)",
        "INSERT INTO dn_verrou VALUES (1, 0)",
    ] {
        sessions.execute(&a, sql, 10).await.unwrap();
    }
    sessions.set_auto_commit(&a, false).await.unwrap();
    sessions
        .execute(&a, "UPDATE dn_verrou SET n = 1 WHERE id = 1", 10)
        .await
        .unwrap();
    let blocked = {
        let (sessions, b) = (sessions.clone(), b.clone());
        tokio::spawn(async move {
            sessions
                .execute(&b, "UPDATE dn_verrou SET n = 2 WHERE id = 1", 10)
                .await
        })
    };
    tokio::time::sleep(std::time::Duration::from_millis(500)).await;
    // Une troisième session surveille (comme le panneau « Activité » d'un autre onglet).
    let watch = sessions
        .open(&config, Some(&password))
        .await
        .unwrap()
        .session_id;
    let list = sessions.activity(&watch).await.unwrap().sessions;
    assert!(!sessions.activity(&watch).await.unwrap().limited);
    assert_eq!(list.iter().filter(|s| s.current).count(), 1);
    let waiting = list
        .iter()
        .find(|s| s.query.as_deref() == Some("UPDATE dn_verrou SET n = 2 WHERE id = 1"))
        .expect("session bloquée listée");
    assert!(waiting.active);
    let blocker = waiting
        .blocked_by
        .first()
        .expect("session bloquante")
        .clone();
    assert!(list.iter().any(|s| s.id == blocker));
    // Identifiant douteux : refusé avant d'arriver à la base.
    assert!(sessions
        .end_session(&watch, "1; DROP", false)
        .await
        .is_err());
    // Session bloquante fermée : la bloquée passe.
    sessions.end_session(&watch, &blocker, false).await.unwrap();
    assert!(blocked.await.unwrap().is_ok());
    sessions
        .execute(&watch, "DROP TABLE dn_verrou", 10)
        .await
        .unwrap();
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
    run("COMMENT ON TABLE dnk_test.lines IS 'Lignes de commande'").await;
    run("COMMENT ON COLUMN dnk_test.lines.qty IS 'Quantité commandée'").await;
    let lines = DbObject::new("dnk_test", "lines", ObjectKind::Table);
    assert_eq!(
        sessions.comment(&id, &lines).await.unwrap().as_deref(),
        Some("Lignes de commande")
    );
    let columns = sessions.columns(&id, "dnk_test", "lines").await.unwrap();
    let qty = columns.iter().find(|c| c.name == "qty").unwrap();
    assert_eq!(qty.comment.as_deref(), Some("Quantité commandée"));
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
    // Parties lues à part (concepteur) : chacune seule, la même que dans l'ensemble.
    let keys = sessions
        .table_design_part(&id, "dnk_test", "lines", DesignPart::ForeignKeys)
        .await
        .unwrap();
    assert_eq!(keys.foreign_keys, design.foreign_keys);
    assert!(keys.indexes.is_empty() && keys.checks.is_empty());
    let checks = sessions
        .table_design_part(&id, "dnk_test", "lines", DesignPart::Checks)
        .await
        .unwrap();
    assert_eq!(checks.checks, design.checks);
    assert!(checks.indexes.is_empty() && checks.foreign_keys.is_empty());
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
    assert_eq!(row[6], Value::Text("2026-10-21 08:30:00.5+00:00".into()));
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
    assert!(measure(&plan, StatKind::LogicalReads) > 0.0);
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
    let source = sessions.source(&id, &functions[0], None).await.unwrap();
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

    // Deux feuilles : la seconde s'exécute sur une connexion de plus pendant que la première
    // tourne, et s'annule seule.
    let (s, i) = (sessions.clone(), id.clone());
    let first = tokio::spawn(async move {
        s.execute_run(&i, Some("feuille-1"), "SELECT pg_sleep(3), 1 AS un", 1, &[])
            .await
    });
    tokio::time::sleep(std::time::Duration::from_millis(300)).await;
    let quick = sessions
        .execute_run(&id, Some("feuille-2"), "SELECT 42 AS reponse", 1, &[])
        .await
        .unwrap();
    assert_eq!(quick.first_rows[0][0], Value::Int(42));
    assert!(!first.is_finished(), "sans attendre la première");
    let (s, i) = (sessions.clone(), id.clone());
    let second = tokio::spawn(async move {
        s.execute_run(&i, Some("feuille-2"), "SELECT pg_sleep(10)", 1, &[])
            .await
    });
    tokio::time::sleep(std::time::Duration::from_millis(300)).await;
    sessions.cancel_run(&id, "feuille-2").await.unwrap();
    assert_eq!(
        second.await.unwrap().unwrap_err().code,
        ErrorCode::Cancelled
    );
    assert!(!first.is_finished(), "la première continue");
    assert_eq!(first.await.unwrap().unwrap().row_count, 1);

    // Validation manuelle : une lecture part aussi sur une connexion de plus tant que rien
    // n'attend d'être validé ; après une modification, elle attend la feuille.
    sessions.set_auto_commit(&id, false).await.unwrap();
    let (s, i) = (sessions.clone(), id.clone());
    let first = tokio::spawn(async move {
        s.execute_run(&i, Some("feuille-1"), "SELECT pg_sleep(2)", 1, &[])
            .await
    });
    tokio::time::sleep(std::time::Duration::from_millis(300)).await;
    sessions
        .execute_run(&id, Some("feuille-2"), "SELECT 1", 1, &[])
        .await
        .unwrap();
    assert!(
        !first.is_finished(),
        "lecture sans attendre en validation manuelle"
    );
    first.await.unwrap().unwrap();
    sessions
        .execute(&id, "CREATE TEMP TABLE dnk_attente (x int)", 1)
        .await
        .unwrap();
    let (s, i) = (sessions.clone(), id.clone());
    let first = tokio::spawn(async move {
        s.execute_run(&i, Some("feuille-1"), "SELECT pg_sleep(1)", 1, &[])
            .await
    });
    tokio::time::sleep(std::time::Duration::from_millis(300)).await;
    sessions
        .execute_run(
            &id,
            Some("feuille-2"),
            "SELECT count(*) FROM dnk_attente",
            1,
            &[],
        )
        .await
        .unwrap();
    assert!(
        first.is_finished(),
        "modifications à valider : la lecture attend la feuille"
    );
    sessions.rollback(&id).await.unwrap();
    sessions.set_auto_commit(&id, true).await.unwrap();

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

/// Une base supprimée pendant la connexion est passée, au lieu de la faire échouer.
#[tokio::test]
async fn mysql_base_supprimee_a_la_connexion() {
    let Some((config, password)) = mysql_config() else {
        eprintln!("DATANUKI_TEST_MYSQL absent : test MySQL / MariaDB ignoré");
        return;
    };
    let mut driver = crate::drivers::mysql::MySqlDriver::connect(&config, &password)
        .await
        .unwrap();
    let names = vec!["dn_absente".to_string(), "information_schema".to_string()];
    assert_eq!(driver.use_first(names).await.unwrap(), "information_schema");
    let gone = vec!["dn_absente".to_string()];
    assert_eq!(driver.use_first(gone).await.unwrap(), "");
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
    assert_eq!(row[6], Value::Bytes(vec![0xCA, 0xFE]));
    assert_eq!(row[7], Value::Int(10));
    assert_eq!(row[8], Value::Text("2469.00".into()));
    assert_eq!(outcome.columns[1].type_name, "bigint unsigned");
    // Déclencheur : total négatif ramené à 0.
    assert_eq!(outcome.first_rows[1][2], Value::Text("0.00".into()));

    // Valeurs par défaut : des expressions SQL, comme pour les autres bases (MySQL donne les
    // littéraux sans guillemets, MariaDB note NULL pour une colonne sans valeur par défaut).
    run("CREATE TABLE defauts (id INT AUTO_INCREMENT PRIMARY KEY, etat VARCHAR(20) DEFAULT 'l''été',
           n INT DEFAULT 0, le DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3), u CHAR(36) DEFAULT (uuid()),
           libre VARCHAR(5), code CHAR(2) DEFAULT '42')")
    .await;
    let defaults: Vec<_> = sessions
        .columns(&id, "dnk_test", "defauts")
        .await
        .unwrap()
        .into_iter()
        .map(|c| c.default.map(|d| d.to_ascii_lowercase()))
        .collect();
    let some = |d: &str| Some(d.to_string());
    assert_eq!(
        defaults,
        vec![
            None,
            some("'l''été'"),
            some("0"),
            some("current_timestamp(3)"),
            some(if mariadb { "uuid()" } else { "(uuid())" }),
            None,
            some("'42'"),
        ]
    );
    // ON UPDATE : lu à part, gardé par le MODIFY COLUMN qu'écrit le concepteur.
    run("CREATE TABLE maj (id INT PRIMARY KEY,
           a TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
           b DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
           c DATETIME DEFAULT CURRENT_TIMESTAMP)")
    .await;
    let on_update = |columns: Vec<ColumnInfo>| -> Vec<Option<String>> {
        columns
            .into_iter()
            .map(|c| c.on_update.map(|d| d.to_ascii_lowercase()))
            .collect()
    };
    assert_eq!(
        on_update(sessions.columns(&id, "dnk_test", "maj").await.unwrap()),
        vec![
            None,
            some(if mariadb {
                "current_timestamp()"
            } else {
                "current_timestamp"
            }),
            some("current_timestamp(3)"),
            None,
        ]
    );
    let tables = sessions.schema_columns(&id, "dnk_test").await.unwrap();
    let table = tables.into_iter().find(|t| t.table == "maj").unwrap();
    assert_eq!(on_update(table.columns)[2], some("current_timestamp(3)"));
    run("ALTER TABLE maj MODIFY COLUMN a datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP")
        .await;
    let columns = sessions.columns(&id, "dnk_test", "maj").await.unwrap();
    assert_eq!(columns[1].data_type, "datetime");
    assert!(columns[1].on_update.is_some());
    run("DROP TABLE maj").await;
    run("DROP TABLE defauts").await;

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
    // Deux clients, deux commandes : au moins quatre lignes lues, et rien d'une autre requête.
    let read = measure(&plan, StatKind::RowsScanned) + measure(&plan, StatKind::RowsIndexed);
    assert!((4.0..20.0).contains(&read), "{:?}", plan.statistics);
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
    assert_eq!(events[0].detail.as_deref(), Some("EVERY 1 DAY"));
    assert_eq!(events[0].states, [ObjectState::Disabled]);
    let source = sessions.source(&id, &events[0], None).await.unwrap();
    assert!(source.contains("EVENT `purge_paniers`"), "{source}");
    let functions = sessions
        .objects(&id, "dnk_test", ObjectKind::Function)
        .await
        .unwrap();
    let source = sessions.source(&id, &functions[0], None).await.unwrap();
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
            None,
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

/* ── Comparaison de schémas et de données ─────────────────────────────────── */

use crate::compare::{DataRequest, RowDiffKind, SnapshotOptions};
use std::sync::atomic::AtomicBool;

const FULL: SnapshotOptions = SnapshotOptions {
    design: true,
    programmable: true,
};

#[tokio::test]
async fn sqlite_compare() {
    let dir = tempfile::tempdir().unwrap();
    let sessions = Sessions::new();
    let mut ids = Vec::new();
    for (file, extra) in [
        ("a.db", "CREATE INDEX idx_name ON customers(name)"),
        ("b.db", "ALTER TABLE customers ADD COLUMN city TEXT"),
    ] {
        let path = dir.path().join(file);
        rusqlite::Connection::open(&path).unwrap();
        let id = sessions
            .open(&sqlite_config(path.to_str().unwrap()), None)
            .await
            .unwrap()
            .session_id;
        for sql in [
            "CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT NOT NULL)",
            "CREATE VIEW names AS SELECT name FROM customers",
            extra,
        ] {
            sessions.execute(&id, sql, 1).await.unwrap();
        }
        ids.push(id);
    }
    // Données : 2 identiques, 1 modifiée, 1 de chaque côté seulement.
    for (id, sql) in [
        (
            &ids[0],
            "INSERT INTO customers VALUES (1, 'Ana'), (2, 'Bo'), (3, 'Cy'), (4, 'Di')",
        ),
        (
            &ids[1],
            "INSERT INTO customers (id, name) VALUES (1, 'Ana'), (2, 'Bob'), (3, 'Cy'), (5, 'Ed')",
        ),
    ] {
        sessions.execute(id, sql, 1).await.unwrap();
    }

    let cancel = AtomicBool::new(false);
    let mut steps = Vec::new();
    let a = sessions
        .snapshot(&ids[0], "main", &FULL, &cancel, &mut |s| steps.push(s))
        .await
        .unwrap();
    assert_eq!(steps.len(), 5);
    let b = sessions
        .snapshot(&ids[1], "main", &FULL, &cancel, &mut |_| {})
        .await
        .unwrap();
    let customers = |s: &crate::compare::SchemaSnapshot| {
        s.tables
            .iter()
            .find(|t| t.name == "customers")
            .cloned()
            .unwrap()
    };
    assert_eq!(customers(&a).design.unwrap().indexes[0].name, "idx_name");
    assert_eq!(customers(&b).columns.len(), 3);
    let view = a.tables.iter().find(|t| t.name == "names").unwrap();
    assert_eq!(view.kind, ObjectKind::View);
    assert!(view.source.as_deref().unwrap().contains("SELECT name"));

    let request = DataRequest {
        session_a: ids[0].clone(),
        sql_a: "SELECT id, name FROM customers ORDER BY id".into(),
        session_b: ids[1].clone(),
        sql_b: "SELECT id, name FROM customers ORDER BY id".into(),
        key_columns: 1,
        max_differences: 100,
    };
    let diff = sessions
        .compare_data(&request, &cancel, &mut |_, _| {})
        .await
        .unwrap();
    assert_eq!(
        (diff.same, diff.changed, diff.only_a, diff.only_b),
        (2, 1, 1, 1)
    );
    assert_eq!(diff.differences[0].kind, RowDiffKind::Changed);
    assert_eq!(diff.differences[0].changed, vec![1]);

    // Une même session des deux côtés est refusée (elle se bloquerait elle-même).
    let same = DataRequest {
        session_b: ids[0].clone(),
        ..request.clone()
    };
    assert!(sessions
        .compare_data(&same, &cancel, &mut |_, _| {})
        .await
        .is_err());
    // Annulée d'avance : rien n'est comparé.
    cancel.store(true, std::sync::atomic::Ordering::Relaxed);
    let error = sessions
        .compare_data(&request, &cancel, &mut |_, _| {})
        .await
        .unwrap_err();
    assert_eq!(error.code, ErrorCode::Cancelled);
}

#[tokio::test]
async fn postgres_compare() {
    let Some((config, password)) = postgres_config() else {
        eprintln!("DATANUKI_TEST_PG absent : test PostgreSQL ignoré");
        return;
    };
    let sessions = Sessions::new();
    let a = sessions
        .open(&config, Some(&password))
        .await
        .unwrap()
        .session_id;
    let b = sessions
        .open(&config, Some(&password))
        .await
        .unwrap()
        .session_id;
    for schema in ["dnk_cmp_a", "dnk_cmp_b"] {
        for sql in [
            format!("DROP SCHEMA IF EXISTS {schema} CASCADE"),
            format!("CREATE SCHEMA {schema}"),
            format!(
                "CREATE TABLE {schema}.items (id int PRIMARY KEY, label text NOT NULL,
                   price numeric(10,2) CHECK (price >= 0), code text UNIQUE)"
            ),
            format!(
                "CREATE TABLE {schema}.lines (id int PRIMARY KEY,
                   item_id int REFERENCES {schema}.items(id) ON DELETE CASCADE, qty int)"
            ),
            format!("CREATE INDEX lines_qty ON {schema}.lines (qty DESC, item_id)"),
            format!("CREATE VIEW {schema}.cheap AS SELECT * FROM {schema}.items WHERE price < 10"),
            format!(
                "CREATE FUNCTION {schema}.twice(x int) RETURNS int LANGUAGE sql AS 'SELECT x * 2'"
            ),
            format!(
                "CREATE FUNCTION {schema}.twice(x text) RETURNS text LANGUAGE sql AS 'SELECT x || x'"
            ),
            format!(
                "CREATE FUNCTION {schema}.touch() RETURNS trigger LANGUAGE plpgsql AS
                 'BEGIN RETURN NEW; END'"
            ),
            format!(
                "CREATE TRIGGER items_touch BEFORE UPDATE ON {schema}.items
                 FOR EACH ROW EXECUTE FUNCTION {schema}.touch()"
            ),
            // Plus de lignes qu'un lot de `scan` : la lecture en flux est vraiment exercée.
            format!(
                "INSERT INTO {schema}.items
                 SELECT g, 'item ' || g, g % 50, 'c' || g FROM generate_series(1, 5000) g"
            ),
        ] {
            sessions.execute(&a, &sql, 1).await.unwrap();
        }
    }
    for sql in [
        "UPDATE dnk_cmp_b.items SET label = 'changé' WHERE id IN (10, 4000)",
        "DELETE FROM dnk_cmp_b.items WHERE id = 2500",
        "INSERT INTO dnk_cmp_b.items VALUES (9999, 'nouveau', 1, 'n')",
        "ALTER TABLE dnk_cmp_b.lines ADD COLUMN note text",
        "DROP INDEX dnk_cmp_b.lines_qty",
    ] {
        sessions.execute(&a, sql, 1).await.unwrap();
    }

    let cancel = AtomicBool::new(false);
    let snap = sessions
        .snapshot(&a, "dnk_cmp_a", &FULL, &cancel, &mut |_| {})
        .await
        .unwrap();
    // Lectures groupées identiques aux lectures une à une.
    for table in snap.tables.iter().filter(|t| t.kind == ObjectKind::Table) {
        let one = sessions
            .table_design(&a, "dnk_cmp_a", &table.name)
            .await
            .unwrap();
        assert_eq!(table.design.as_ref(), Some(&one), "{}", table.name);
    }
    let items = snap.tables.iter().find(|t| t.name == "items").unwrap();
    let design = items.design.as_ref().unwrap();
    assert_eq!(design.checks.len(), 1);
    assert_eq!(design.indexes.len(), 1);
    let lines = snap.tables.iter().find(|t| t.name == "lines").unwrap();
    assert_eq!(lines.design.as_ref().unwrap().foreign_keys.len(), 1);
    let view = snap.tables.iter().find(|t| t.name == "cheap").unwrap();
    assert_eq!(
        view.source.as_deref(),
        Some(
            sessions
                .source(
                    &a,
                    &DbObject::new("dnk_cmp_a", "cheap", ObjectKind::View),
                    None
                )
                .await
                .unwrap()
                .as_str()
        )
    );
    let objects = sessions
        .objects(&a, "dnk_cmp_a", ObjectKind::Function)
        .await
        .unwrap();
    for object in objects.iter().chain(
        &sessions
            .objects(&a, "dnk_cmp_a", ObjectKind::Trigger)
            .await
            .unwrap(),
    ) {
        let found = snap
            .objects
            .iter()
            .find(|o| o.kind == object.kind && o.name == object.name && o.detail == object.detail)
            .unwrap_or_else(|| panic!("{object:?}"));
        assert_eq!(
            found.source.as_deref(),
            Some(sessions.source(&a, object, None).await.unwrap().as_str()),
            "{object:?}"
        );
    }
    assert_eq!(snap.objects.iter().filter(|o| o.name == "twice").count(), 2);

    // Données lues en flux des deux côtés (deux sessions).
    let mut progress = 0;
    let diff = sessions
        .compare_data(
            &DataRequest {
                session_a: a.clone(),
                sql_a: "SELECT id, label, price FROM dnk_cmp_a.items ORDER BY id".into(),
                session_b: b.clone(),
                sql_b: "SELECT id, label, price FROM dnk_cmp_b.items ORDER BY id".into(),
                key_columns: 1,
                max_differences: 10,
            },
            &cancel,
            &mut |_, _| progress += 1,
        )
        .await
        .unwrap();
    assert!(progress > 1);
    assert_eq!((diff.rows_a, diff.rows_b), (5000, 5000));
    assert_eq!(
        (diff.same, diff.changed, diff.only_a, diff.only_b),
        (4997, 2, 1, 1)
    );
    // Sessions toujours utilisables après la lecture en flux.
    sessions.execute(&b, "SELECT 1", 1).await.unwrap();
    for schema in ["dnk_cmp_a", "dnk_cmp_b"] {
        sessions
            .execute(&a, &format!("DROP SCHEMA {schema} CASCADE"), 1)
            .await
            .unwrap();
    }
}

/// Chaînes de connexion gardées telles quelles : relues par chaque pilote, mot de passe du
/// trousseau ajouté.
#[test]
fn chaines_de_connexion() {
    use crate::drivers::{mysql, postgres, sqlserver};

    let (pg, verify) = postgres::config_from_string(
        "postgresql://app@db.local:5433/shop?sslmode=verify-full&application_name=rapports",
    )
    .unwrap();
    assert!(verify);
    assert_eq!(pg.get_ports(), [5433]);
    assert_eq!(pg.get_dbname(), Some("shop"));
    assert_eq!(pg.get_application_name(), Some("rapports"));
    let (pg, verify) = postgres::config_from_string("host=pg1 dbname=paie user=rh").unwrap();
    assert!(!verify);
    assert_eq!(pg.get_application_name(), Some("Datanuki"));
    assert_eq!(
        postgres::config_from_string("dbname=paie")
            .unwrap_err()
            .code,
        ErrorCode::MissingParameter
    );
    assert_eq!(
        postgres::config_from_string("postgresql://h:x/")
            .unwrap_err()
            .code,
        ErrorCode::InvalidConnectionString
    );

    // SQL Server : ADO.NET et JDBC, mot de passe à caractères spéciaux.
    let ms = sqlserver::config_from_string(
        "Server=tcp:sql-prod,1450;Database=Ventes;User Id=app;Password=ancien;Encrypt=true",
        "n;o\"u}v'eau",
        "",
    )
    .unwrap();
    assert_eq!(ms.get_addr(), "sql-prod:1450");
    let ms = sqlserver::config_from_string(
        "jdbc:sqlserver://sql-recette:1433;databaseName=Ventes;user=app",
        "a;b}c",
        "app",
    )
    .unwrap();
    assert_eq!(ms.get_addr(), "sql-recette:1433");
    assert_eq!(
        sqlserver::config_from_string("Server=\"sans fin", "", "")
            .unwrap_err()
            .code,
        ErrorCode::InvalidConnectionString
    );
    // Microsoft Entra ID nommé par la chaîne : méthode et application reconnues.
    use crate::entra::EntraMethod;
    assert_eq!(
        sqlserver::string_entra(
            "Server=tcp:srv.database.windows.net,1433;Authentication=Active Directory Default"
        ),
        Some((EntraMethod::AzureCli, None))
    );
    assert_eq!(
        sqlserver::string_entra(
            "Server=srv;Authentication=ActiveDirectoryServicePrincipal;User Id=11111111-app"
        ),
        Some((EntraMethod::ServicePrincipal, Some("11111111-app".into())))
    );
    assert_eq!(
        sqlserver::string_entra("Server=srv;User Id=app;Authentication=SqlPassword"),
        None
    );
    // Le secret n'est pas pris pour un mot de passe SQL.
    sqlserver::config_from_string(
        "Server=srv;Authentication=Active Directory Service Principal;User Id=app",
        "secret-client",
        "",
    )
    .unwrap();

    // MySQL / MariaDB : URL, `mariadb://` accepté.
    let opts =
        mysql::opts_from_string("mariadb://stock@mariadb.local:3307/stock", "s3cret").unwrap();
    assert_eq!(opts.ip_or_hostname(), "mariadb.local");
    assert_eq!(opts.tcp_port(), 3307);
    assert_eq!(opts.db_name(), Some("stock"));
    assert_eq!(opts.pass(), Some("s3cret"));
    assert_eq!(
        mysql::opts_from_string("Server=x;Uid=y", "")
            .unwrap_err()
            .code,
        ErrorCode::InvalidConnectionString
    );
}

#[test]
fn compte_oracle_avec_privilege() {
    let account = |username: &str, privilege: Option<OraclePrivilege>| {
        ConnectionConfig {
            provider: Provider::Oracle,
            username: username.into(),
            privilege,
            ..sqlite_config("")
        }
        .oracle_account()
    };
    assert_eq!(account("hr", None), ("hr".into(), None));
    assert_eq!(
        account("sys as SYSDBA", None),
        ("sys".into(), Some(OraclePrivilege::Sysdba))
    );
    // Le privilège choisi l'emporte sur celui écrit dans le compte.
    assert_eq!(
        account("SYS AS SYSDBA", Some(OraclePrivilege::Sysoper)),
        ("SYS".into(), Some(OraclePrivilege::Sysoper))
    );
    assert_eq!(
        account("backup", Some(OraclePrivilege::Sysbackup)),
        ("backup".into(), Some(OraclePrivilege::Sysbackup))
    );
    // « as » sans privilège connu : nom gardé tel quel.
    assert_eq!(account("x as y", None), ("x as y".into(), None));
}

/// Noms des dépendances, `nature:nom` triés, pour les comparer d'un coup.
fn dependency_names(list: &[ObjectDependency]) -> Vec<String> {
    let mut names: Vec<String> = list
        .iter()
        .map(|d| {
            format!(
                "{}:{}",
                serde_json::to_value(d.kind).unwrap().as_str().unwrap(),
                d.name
            )
        })
        .collect();
    names.sort();
    names
}

/// Dépendances relevées par le texte (SQLite) : clés étrangères, vues, déclencheurs.
#[tokio::test]
async fn sqlite_dependances() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("deps.db");
    rusqlite::Connection::open(&file).unwrap();
    let sessions = Sessions::new();
    let id = sessions
        .open(&sqlite_config(file.to_str().unwrap()), None)
        .await
        .unwrap()
        .session_id;
    for sql in [
        "CREATE TABLE clients (id INTEGER PRIMARY KEY, nom TEXT)",
        "CREATE TABLE clients_archive (id INTEGER PRIMARY KEY)",
        "CREATE TABLE commandes (id INTEGER PRIMARY KEY, client INTEGER REFERENCES clients(id))",
        "CREATE TABLE journal (texte TEXT)",
        "CREATE VIEW v_clients AS SELECT nom FROM clients -- pas commandes",
        "CREATE VIEW v_archive AS SELECT id FROM clients_archive",
        "CREATE TRIGGER trg_clients AFTER INSERT ON clients BEGIN \
           INSERT INTO journal VALUES ('clients'); END",
    ] {
        sessions.execute(&id, sql, 10).await.unwrap();
    }
    let table = DbObject::new("main", "clients", ObjectKind::Table);
    let deps = sessions.dependencies(&id, &table).await.unwrap();
    assert!(deps.uses.is_empty(), "{:?}", deps.uses);
    assert_eq!(
        dependency_names(&deps.used_by),
        ["table:commandes", "trigger:trg_clients", "view:v_clients"]
    );
    let fk = deps.used_by.iter().find(|d| d.name == "commandes").unwrap();
    assert_eq!(fk.via, DependencyKind::ForeignKey);

    let trigger = DbObject::new("main", "trg_clients", ObjectKind::Trigger).parent("clients");
    let deps = sessions.dependencies(&id, &trigger).await.unwrap();
    assert_eq!(
        dependency_names(&deps.uses),
        ["table:clients", "table:journal"]
    );
    assert!(deps.used_by.is_empty());

    let view = DbObject::new("main", "v_clients", ObjectKind::View);
    let deps = sessions.dependencies(&id, &view).await.unwrap();
    assert_eq!(dependency_names(&deps.uses), ["table:clients"]);
}

/// Dépendances lues dans `pg_depend` : vue, clé étrangère, déclencheur et sa fonction,
/// séquence d'une valeur par défaut, fonction au corps SQL standard.
#[tokio::test]
async fn postgres_dependances() {
    let Some((config, password)) = postgres_config() else {
        eprintln!("DATANUKI_TEST_PG absent : test PostgreSQL ignoré");
        return;
    };
    let sessions = Sessions::new();
    let id = sessions
        .open(&config, Some(&password))
        .await
        .unwrap()
        .session_id;
    for sql in [
        "DROP SCHEMA IF EXISTS dn_deps CASCADE",
        "CREATE SCHEMA dn_deps",
        "CREATE SEQUENCE dn_deps.numeros",
        "CREATE TABLE dn_deps.clients (id int PRIMARY KEY DEFAULT nextval('dn_deps.numeros'), nom text)",
        "CREATE TABLE dn_deps.commandes (id serial PRIMARY KEY, client int REFERENCES dn_deps.clients)",
        "CREATE VIEW dn_deps.v_clients AS SELECT nom FROM dn_deps.clients",
        "CREATE FUNCTION dn_deps.trace() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RETURN NEW; END'",
        "CREATE TRIGGER trg_clients BEFORE INSERT ON dn_deps.clients \
           FOR EACH ROW EXECUTE FUNCTION dn_deps.trace()",
        "CREATE FUNCTION dn_deps.nombre() RETURNS bigint LANGUAGE sql \
           BEGIN ATOMIC SELECT count(*) FROM dn_deps.clients; END",
    ] {
        sessions.execute(&id, sql, 10).await.unwrap();
    }
    let table = DbObject::new("dn_deps", "clients", ObjectKind::Table);
    let deps = sessions.dependencies(&id, &table).await.unwrap();
    assert_eq!(dependency_names(&deps.uses), ["sequence:numeros"]);
    assert_eq!(deps.uses[0].via, DependencyKind::Default);
    assert_eq!(
        dependency_names(&deps.used_by),
        [
            "function:nombre",
            "table:commandes",
            "trigger:trg_clients",
            "view:v_clients"
        ]
    );
    let fk = deps.used_by.iter().find(|d| d.name == "commandes").unwrap();
    assert_eq!(fk.via, DependencyKind::ForeignKey);
    assert_eq!(fk.detail.as_deref(), Some("commandes_client_fkey"));

    let trigger = DbObject::new("dn_deps", "trg_clients", ObjectKind::Trigger).parent("clients");
    let deps = sessions.dependencies(&id, &trigger).await.unwrap();
    assert_eq!(
        dependency_names(&deps.uses),
        ["function:trace", "table:clients"]
    );

    let function = DbObject::new("dn_deps", "trace", ObjectKind::Function).detail("()");
    let deps = sessions.dependencies(&id, &function).await.unwrap();
    assert_eq!(dependency_names(&deps.used_by), ["trigger:trg_clients"]);
    assert_eq!(deps.used_by[0].parent.as_deref(), Some("clients"));

    sessions
        .execute(&id, "DROP SCHEMA dn_deps CASCADE", 10)
        .await
        .unwrap();
}

/// Dépendances MySQL / MariaDB : clés étrangères et déclencheurs du catalogue, vues et
/// routines relevées par leur texte.
#[tokio::test]
async fn mysql_dependances() {
    let Some((config, password)) = mysql_config() else {
        eprintln!("DATANUKI_TEST_MYSQL absent : test MySQL / MariaDB ignoré");
        return;
    };
    let sessions = Sessions::new();
    let id = sessions
        .open(&config, Some(&password))
        .await
        .unwrap()
        .session_id;
    for sql in [
        "DROP DATABASE IF EXISTS dnk_deps",
        "CREATE DATABASE dnk_deps",
        "CREATE TABLE dnk_deps.clients (id int PRIMARY KEY, nom text)",
        "CREATE TABLE dnk_deps.clients_archive (id int PRIMARY KEY)",
        "CREATE TABLE dnk_deps.journal (texte text)",
        "CREATE TABLE dnk_deps.commandes (id int PRIMARY KEY, client int, \
           CONSTRAINT fk_client FOREIGN KEY (client) REFERENCES dnk_deps.clients (id))",
        "CREATE VIEW dnk_deps.v_clients AS SELECT nom FROM dnk_deps.clients",
        "CREATE VIEW dnk_deps.v_archive AS SELECT id FROM dnk_deps.clients_archive",
        "CREATE TRIGGER dnk_deps.trg_clients AFTER INSERT ON dnk_deps.clients \
           FOR EACH ROW INSERT INTO journal VALUES ('ajout')",
        "CREATE FUNCTION dnk_deps.nombre() RETURNS int READS SQL DATA \
           RETURN (SELECT count(*) FROM clients)",
    ] {
        sessions.execute(&id, sql, 10).await.unwrap();
    }
    let table = DbObject::new("dnk_deps", "clients", ObjectKind::Table);
    let deps = sessions.dependencies(&id, &table).await.unwrap();
    assert!(deps.uses.is_empty(), "{:?}", deps.uses);
    assert_eq!(
        dependency_names(&deps.used_by),
        [
            "function:nombre",
            "table:commandes",
            "trigger:trg_clients",
            "view:v_clients"
        ]
    );
    let view = DbObject::new("dnk_deps", "v_clients", ObjectKind::View);
    let deps = sessions.dependencies(&id, &view).await.unwrap();
    assert_eq!(dependency_names(&deps.uses), ["table:clients"]);
    let trigger = DbObject::new("dnk_deps", "trg_clients", ObjectKind::Trigger).parent("clients");
    let deps = sessions.dependencies(&id, &trigger).await.unwrap();
    assert_eq!(
        dependency_names(&deps.uses),
        ["table:clients", "table:journal"]
    );
    sessions
        .execute(&id, "DROP DATABASE dnk_deps", 10)
        .await
        .unwrap();
}

/// Deux résultats comparés (avant / après) : résultat gardé malgré sa libération, colonnes
/// rapprochées par leur nom, clé choisie ou toutes les colonnes.
#[tokio::test]
async fn sqlite_comparer_resultats() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("cmp.db");
    rusqlite::Connection::open(&file).unwrap();
    let sessions = Sessions::new();
    let id = sessions
        .open(&sqlite_config(file.to_str().unwrap()), None)
        .await
        .unwrap()
        .session_id;
    for sql in [
        "CREATE TABLE stock (id INTEGER PRIMARY KEY, article TEXT, qte NUMERIC)",
        "INSERT INTO stock VALUES (1, 'vis', 10), (2, 'écrou', 5), (3, 'clou', 7)",
    ] {
        sessions.execute(&id, sql, 10).await.unwrap();
    }
    let before = sessions
        .execute(&id, "SELECT id, article, qte FROM stock", 100)
        .await
        .unwrap()
        .result_id
        .unwrap();
    let kept = sessions.retain_result(&before).await.unwrap();
    sessions.release(&before);
    for sql in [
        "UPDATE stock SET qte = 6 WHERE id = 2",
        "DELETE FROM stock WHERE id = 3",
        "INSERT INTO stock VALUES (4, 'boulon', 1)",
    ] {
        sessions.execute(&id, sql, 10).await.unwrap();
    }
    // Colonnes dans un autre ordre, et une de plus.
    let after = sessions
        .execute(
            &id,
            "SELECT qte, id, article, 'x' AS marque FROM stock",
            100,
        )
        .await
        .unwrap()
        .result_id
        .unwrap();
    let result = sessions
        .compare_results(&kept, &after, vec!["ID".into()], 100)
        .await
        .unwrap();
    assert_eq!(result.columns, ["id", "article", "qte"]);
    assert_eq!(result.key_columns, 1);
    assert_eq!(result.only_b, ["marque"]);
    let diff = &result.diff;
    assert_eq!(
        (diff.same, diff.changed, diff.only_a, diff.only_b),
        (1, 1, 1, 1)
    );
    let changed = diff
        .differences
        .iter()
        .find(|d| d.kind == crate::compare::RowDiffKind::Changed)
        .unwrap();
    assert_eq!(changed.changed, [2]);

    // Sans clé : lignes entières, une ligne modifiée compte des deux côtés.
    let whole = sessions
        .compare_results(&kept, &after, Vec::new(), 100)
        .await
        .unwrap();
    assert_eq!(whole.key_columns, 3);
    assert_eq!(
        (whole.diff.same, whole.diff.only_a, whole.diff.only_b),
        (1, 2, 2)
    );
}

/// « Transaction ouverte ? » répond en quelques secondes au plus, même quand la connexion
/// est occupée (ou morte) : la fermeture de l'application n'attend jamais indéfiniment.
#[tokio::test]
async fn postgres_transaction_bornee() {
    let Some((config, password)) = postgres_config() else {
        eprintln!("DATANUKI_TEST_PG absent : test PostgreSQL ignoré");
        return;
    };
    let sessions = std::sync::Arc::new(Sessions::new());
    let id = sessions
        .open(&config, Some(&password))
        .await
        .unwrap()
        .session_id;
    let busy = {
        let sessions = sessions.clone();
        let id = id.clone();
        tokio::spawn(async move { sessions.execute(&id, "SELECT pg_sleep(8)", 1).await })
    };
    tokio::time::sleep(std::time::Duration::from_millis(300)).await;
    let started = std::time::Instant::now();
    let answer = sessions.in_transaction(&id).await;
    assert!(started.elapsed() < std::time::Duration::from_secs(6));
    assert_eq!(answer.unwrap_err().code, ErrorCode::ConnectionLost);
    busy.await.unwrap().unwrap();
    assert!(!sessions.in_transaction(&id).await.unwrap());
}

/// Valeurs binaires : l'interface reçoit l'aperçu, la visionneuse lit le contenu complet.
#[tokio::test]
async fn sqlite_blob_bytes() {
    let sessions = Sessions::new();
    let dir = tempfile::tempdir().unwrap();
    let id = sqlite_session(&sessions, &dir).await;
    let blob: Vec<u8> = (0..200u8).collect();
    let hex: String = blob.iter().map(|b| format!("{b:02X}")).collect();
    sessions
        .execute(
            &id,
            "CREATE TABLE files (id INTEGER PRIMARY KEY, body BLOB)",
            10,
        )
        .await
        .unwrap();
    sessions
        .execute(
            &id,
            &format!("INSERT INTO files VALUES (1, X'{hex}'), (2, NULL)"),
            10,
        )
        .await
        .unwrap();
    let outcome = sessions
        .execute(&id, "SELECT id, body FROM files ORDER BY id", 10)
        .await
        .unwrap();
    let json = serde_json::to_value(&outcome.first_rows).unwrap();
    let preview = json[0][1].as_str().unwrap();
    assert!(preview.starts_with("0x000102") && preview.ends_with("(200 octets)"));
    let result = outcome.result_id.unwrap();
    assert_eq!(sessions.cell_bytes(&result, 0, 1).await.unwrap(), blob);
    assert!(sessions.cell_bytes(&result, 1, 1).await.unwrap().is_empty());
    assert_eq!(
        sessions.cell_bytes(&result, 0, 0).await.unwrap_err().code,
        crate::ErrorCode::Unsupported
    );
}

/// LISTEN / NOTIFY : une écoute sur sa connexion reçoit la notification envoyée par une
/// autre, puis s'arrête à la demande.
#[tokio::test]
async fn postgres_notifications() {
    use crate::notifications::{ListenKind, ListenRequest, NotificationField, NotifyMessage};
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Arc;

    let Some((config, password)) = postgres_config() else {
        eprintln!("DATANUKI_TEST_PG absent : test PostgreSQL ignoré");
        return;
    };
    let sessions = Arc::new(Sessions::new());
    let info = sessions.open(&config, Some(&password)).await.unwrap();
    let id = info.session_id.clone();
    let stop = Arc::new(AtomicBool::new(false));
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
    let listener = {
        let (sessions, stop, id) = (sessions.clone(), stop.clone(), id.clone());
        tokio::spawn(async move {
            let request = ListenRequest {
                session_id: id,
                kind: ListenKind::PgNotify,
                sources: vec!["Datanuki Essai".into()],
                consumer: None,
                browse: false,
            };
            sessions
                .listen(&request, stop, &mut |n| {
                    let _ = tx.send(n);
                })
                .await
        })
    };
    // LISTEN passé avant l'envoi (une notification sans écoute est perdue).
    tokio::time::sleep(std::time::Duration::from_millis(800)).await;
    sessions
        .notify(&NotifyMessage {
            session_id: id.clone(),
            kind: ListenKind::PgNotify,
            target: "Datanuki Essai".into(),
            payload: "bonjour".into(),
        })
        .await
        .unwrap();
    let received = tokio::time::timeout(std::time::Duration::from_secs(5), rx.recv())
        .await
        .expect("notification reçue")
        .unwrap();
    assert_eq!(received.source, "Datanuki Essai");
    assert_eq!(received.payload.as_deref(), Some("bonjour"));
    assert!(received
        .details
        .iter()
        .any(|d| d.name == NotificationField::Sender));
    stop.store(true, Ordering::Relaxed);
    listener.await.unwrap().unwrap();
    // Mécanisme d'un autre moteur : refusé.
    let other = sessions
        .notify(&NotifyMessage {
            session_id: id,
            kind: ListenKind::OracleAlert,
            target: "x".into(),
            payload: String::new(),
        })
        .await
        .unwrap_err();
    assert_eq!(other.code, ErrorCode::Unsupported);
}

/// Serveur Oracle de `DATANUKI_TEST_ORACLE` : `hôte:port:utilisateur:mot de passe:SID:service`
/// (Oracle Free : `localhost:1521:system:…:FREE:FREEPDB1`), Instant Client chargeable.
fn oracle_config() -> Option<(ConnectionConfig, String, String, String)> {
    let spec = std::env::var("DATANUKI_TEST_ORACLE").ok()?;
    let parts: Vec<&str> = spec.splitn(6, ':').collect();
    let [host, port, user, password, sid, service] = parts[..] else {
        return None;
    };
    Some((
        ConnectionConfig {
            provider: Provider::Oracle,
            host: host.into(),
            port: port.parse().ok(),
            username: user.into(),
            ..sqlite_config("")
        },
        password.into(),
        sid.into(),
        service.into(),
    ))
}

#[tokio::test]
async fn oracle_sid_or_service() {
    let Some((config, password, sid, service)) = oracle_config() else {
        eprintln!("DATANUKI_TEST_ORACLE absent : test Oracle ignoré");
        return;
    };
    let open = |database: &str, by_sid: bool| {
        let config = ConnectionConfig {
            database: database.into(),
            sid: by_sid,
            ..config.clone()
        };
        let password = password.clone();
        async move { crate::test_connection(&config, Some(&password)).await }
    };
    // L'instance par son SID (descripteur), la base par son nom de service (EZConnect).
    open(&sid, true).await.unwrap();
    open(&service, false).await.unwrap();
    // Un nom de service qui n'est pas un SID : refusé par le listener en mode SID.
    if !service.eq_ignore_ascii_case(&sid) {
        assert!(open(&service, true).await.is_err());
    }
}

/// Mot de passe de la session de l'onglet, repris par un terminal connecté (`terminal.rs`) :
/// seulement pour la connexion qui l'a ouverte, et tant qu'elle est ouverte.
#[tokio::test(flavor = "multi_thread")]
async fn oracle_session_password() {
    let Some((config, password, _, service)) = oracle_config() else {
        eprintln!("DATANUKI_TEST_ORACLE absent : test Oracle ignoré");
        return;
    };
    let config = ConnectionConfig {
        id: "c-terminal".into(),
        database: service,
        ..config
    };
    let sessions = Sessions::new();
    let info = sessions.open(&config, Some(&password)).await.unwrap();
    assert_eq!(
        sessions.password(&info.session_id, "c-terminal"),
        Some(password)
    );
    assert_eq!(sessions.password(&info.session_id, "autre"), None);
    sessions.close(&info.session_id);
    assert_eq!(sessions.password(&info.session_id, "c-terminal"), None);
}

#[tokio::test]
async fn oracle_column_defaults() {
    let Some((config, password, _, service)) = oracle_config() else {
        eprintln!("DATANUKI_TEST_ORACLE absent : test Oracle ignoré");
        return;
    };
    let config = ConnectionConfig {
        database: service,
        ..config
    };
    let sessions = Sessions::new();
    let info = sessions.open(&config, Some(&password)).await.unwrap();
    let id = info.session_id;
    let schema = info.server.default_schema.clone();
    let run = |sql: &'static str| {
        let (sessions, id) = (&sessions, id.clone());
        async move { sessions.execute(&id, sql, 10).await }
    };
    let _ = run("DROP TABLE dnk_defauts PURGE").await;
    run("CREATE TABLE dnk_defauts (
           id NUMBER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
           etat VARCHAR2(20) DEFAULT 'EN COURS' NOT NULL,
           n NUMBER(10,0) DEFAULT 0,
           le DATE DEFAULT SYSDATE,
           libre VARCHAR2(5),
           retire VARCHAR2(5) DEFAULT 'X',
           ttc NUMBER GENERATED ALWAYS AS (n * 1.2) VIRTUAL)")
    .await
    .unwrap();
    // Valeur par défaut retirée : Oracle écrit alors « NULL ».
    run("ALTER TABLE dnk_defauts MODIFY (retire DEFAULT NULL)")
        .await
        .unwrap();
    let expected = |columns: &[ColumnInfo]| {
        let defaults: Vec<_> = columns
            .iter()
            .map(|c| (c.name.as_str(), c.default.as_deref()))
            .collect();
        assert_eq!(
            defaults[1..],
            [
                ("ETAT", Some("'EN COURS'")),
                ("N", Some("0")),
                ("LE", Some("SYSDATE")),
                ("LIBRE", None),
                ("RETIRE", None),
                ("TTC", None),
            ]
        );
        // Identité : la séquence, reconnue par le script DDL.
        assert!(columns[0].auto_increment);
        assert!(columns[0]
            .default
            .as_deref()
            .is_some_and(|d| d.to_ascii_lowercase().ends_with(".nextval")));
    };
    let columns = sessions.columns(&id, &schema, "DNK_DEFAUTS").await.unwrap();
    expected(&columns);
    let tables = sessions.schema_columns(&id, &schema).await.unwrap();
    let table = tables.iter().find(|t| t.table == "DNK_DEFAUTS").unwrap();
    expected(&table.columns);
    run("DROP TABLE dnk_defauts PURGE").await.unwrap();
}

/// Fermeture d'une session : retirée tout de suite avec ses résultats, ses connexions relâchées
/// en arrière-plan (`release_later`) ; le fichier peut être rouvert aussitôt.
#[tokio::test]
async fn fermeture_d_une_session() {
    let sessions = Sessions::new();
    let dir = tempfile::tempdir().unwrap();
    let id = sqlite_session(&sessions, &dir).await;
    let outcome = sessions
        .execute(&id, "SELECT id FROM customers", 1)
        .await
        .unwrap();
    let result_id = outcome
        .result_id
        .expect("résultat gardé (plus d'une ligne)");
    sessions.close(&id);
    assert_eq!(
        sessions.provider(&id).unwrap_err().code,
        ErrorCode::SessionNotFound
    );
    assert_eq!(
        sessions.page(&result_id, 0, 1).unwrap_err().code,
        ErrorCode::ResultNotFound
    );
    let file = dir.path().join("shop.db");
    let again = sessions
        .open(&sqlite_config(file.to_str().unwrap()), None)
        .await
        .unwrap();
    sessions.close(&again.session_id);
}

fn duckdb_config(file: &str) -> ConnectionConfig {
    ConnectionConfig {
        provider: Provider::Duckdb,
        ..sqlite_config(file)
    }
}

/// Base attachée à un onglet DuckDB (issue #15, phase 2) : un fichier DuckDB (sans
/// extension, donc sans réseau), en lecture seule ; ses schémas nommés `base.schéma` dans
/// l'arborescence, son schéma par défaut par le nom seul de la base ; extension absente
/// refusée sans accord ; détachée.
#[tokio::test]
async fn duckdb_attaches_databases() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("stock.duckdb");
    {
        let other = duckdb::Connection::open(&file).unwrap();
        other
            .execute_batch(
                "CREATE TABLE articles (id INTEGER PRIMARY KEY, libelle VARCHAR); \
                 INSERT INTO articles VALUES (1, 'Vis'), (2, 'Écrou'); \
                 CREATE SCHEMA ventes; \
                 CREATE TABLE ventes.lignes (article_id INTEGER, quantite INTEGER); \
                 INSERT INTO ventes.lignes VALUES (1, 10), (2, 5), (1, 3);",
            )
            .unwrap();
    }
    let sessions = Sessions::new();
    let info = sessions
        .open(&duckdb_config(":memory:"), None)
        .await
        .unwrap();
    let id = info.session_id.clone();
    let target = crate::attach::target(&duckdb_config(file.to_str().unwrap()), None).unwrap();
    let alias = sessions
        .attach_database(&id, "Stock", &target, false)
        .await
        .unwrap();
    assert_eq!(alias, "Stock");
    // Même nom une seconde fois : un autre alias.
    let again = sessions.attach_database(&id, "stock", &target, false).await;
    // Le même fichier ne s'attache pas deux fois (DuckDB le refuse) : erreur claire.
    if let Ok(second) = &again {
        assert_ne!(second, "Stock");
        sessions.detach_database(&id, second).await.unwrap();
    }

    let schemas: Vec<String> = sessions
        .schemas(&id)
        .await
        .unwrap()
        .into_iter()
        .filter(|s| !s.is_system)
        .map(|s| s.name)
        .collect();
    assert_eq!(schemas, ["main", "Stock.main", "Stock.ventes"]);
    let tables = sessions
        .objects(&id, "Stock.ventes", ObjectKind::Table)
        .await
        .unwrap();
    assert_eq!(tables.len(), 1);
    assert_eq!(tables[0].name, "lignes");
    assert_eq!(tables[0].schema, "Stock.ventes");
    // Le nom seul de la base : son schéma par défaut.
    let columns = sessions.columns(&id, "Stock", "articles").await.unwrap();
    assert_eq!(
        columns.iter().map(|c| c.name.as_str()).collect::<Vec<_>>(),
        ["id", "libelle"]
    );
    assert!(columns[0].primary_key);
    let completion = sessions.completion(&id, "Stock.ventes").await.unwrap();
    assert_eq!(completion[0].table, "lignes");
    // Rien de la base attachée dans le schéma de la base courante.
    assert!(sessions.completion(&id, "main").await.unwrap().is_empty());

    let joined = sessions
        .execute(
            &id,
            "SELECT a.libelle, sum(l.quantite)::INTEGER AS total FROM \"Stock\".articles a \
             JOIN \"Stock\".ventes.lignes l ON l.article_id = a.id GROUP BY ALL ORDER BY 1",
            10,
        )
        .await
        .unwrap();
    assert_eq!(
        joined.first_rows,
        vec![
            vec![Value::Text("Vis".into()), Value::Int(13)],
            vec![Value::Text("Écrou".into()), Value::Int(5)],
        ]
    );
    // Lecture seule.
    assert!(sessions
        .execute(&id, "INSERT INTO \"Stock\".articles VALUES (3, 'Clou')", 1)
        .await
        .is_err());

    // Extension absente (dossier d'extensions vide) : refus sans accord, rien téléchargé.
    let empty = tempfile::tempdir().unwrap();
    sessions
        .execute(
            &id,
            &format!(
                "SET extension_directory = '{}'",
                empty.path().to_str().unwrap().replace('\'', "''")
            ),
            1,
        )
        .await
        .unwrap();
    let lite = crate::attach::target(&sqlite_config("/nonexistent/x.db"), None).unwrap();
    let error = sessions
        .attach_database(&id, "x", &lite, false)
        .await
        .unwrap_err();
    assert_eq!(error.code, ErrorCode::ExtensionMissing);
    assert_eq!(error.subject.as_deref(), Some("sqlite"));

    sessions.detach_database(&id, "Stock").await.unwrap();
    let schemas = sessions.schemas(&id).await.unwrap();
    assert!(!schemas.iter().any(|s| s.name.starts_with("Stock")));
    sessions.close(&id);
}

/// Atelier « Données locales » : fichier DuckDB créé au premier usage, gardé d'une session à
/// l'autre.
#[tokio::test]
async fn duckdb_workbench_is_created_and_kept() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().to_path_buf();
    // Dossier atteint par un lien (`/var` de macOS) : le chemin réel, connu une fois le fichier
    // créé, diffère de celui de la première ouverture.
    #[cfg(unix)]
    let root = {
        let link = root.join("lien");
        std::fs::create_dir(root.join("reel")).unwrap();
        std::os::unix::fs::symlink(root.join("reel"), &link).unwrap();
        link
    };
    let file = root.join("données").join("workbench.duckdb");
    crate::drivers::duckdb::set_workbench_file(file.clone());
    let sessions = Sessions::new();
    let config = duckdb_config(crate::attach::WORKBENCH_FILE);
    let info = sessions.open(&config, None).await.unwrap();
    assert!(file.exists());
    // Deux onglets sur l'atelier : une seule base, chacun voit ce que l'autre valide.
    let other = sessions.open(&config, None).await.unwrap();
    sessions
        .execute(
            &info.session_id,
            "CREATE TABLE gardee AS SELECT 42 AS reponse",
            1,
        )
        .await
        .unwrap();
    let seen = sessions
        .execute(&other.session_id, "SELECT reponse FROM gardee", 1)
        .await
        .unwrap();
    assert_eq!(seen.first_rows, vec![vec![Value::Int(42)]]);
    sessions.close(&other.session_id);
    sessions.close(&info.session_id);
    let info = sessions.open(&config, None).await.unwrap();
    let kept = sessions
        .execute(&info.session_id, "SELECT reponse FROM gardee", 1)
        .await
        .unwrap();
    assert_eq!(kept.first_rows, vec![vec![Value::Int(42)]]);
    sessions.close(&info.session_id);
}

/// Base PostgreSQL attachée à un onglet DuckDB : mot de passe par un secret temporaire,
/// supprimé aussitôt (jamais dans `duckdb_secrets()` ni dans le chemin), jointure avec une
/// table DuckDB. Télécharge l'extension `postgres` si besoin.
#[tokio::test]
async fn postgres_attached_to_duckdb() {
    let Some((config, password)) = postgres_config() else {
        eprintln!("DATANUKI_TEST_PG absent : test PostgreSQL ignoré");
        return;
    };
    let sessions = Sessions::new();
    let pg = sessions.open(&config, Some(&password)).await.unwrap();
    for sql in [
        "DROP TABLE IF EXISTS attach_test",
        "CREATE TABLE attach_test (id INTEGER PRIMARY KEY, nom TEXT)",
        "INSERT INTO attach_test VALUES (1, 'Alice'), (2, 'Bob')",
    ] {
        sessions.execute(&pg.session_id, sql, 1).await.unwrap();
    }
    let duck = sessions
        .open(&duckdb_config(":memory:"), None)
        .await
        .unwrap();
    let id = duck.session_id.clone();
    let target = crate::attach::target(&config, Some(&password)).unwrap();
    let alias = sessions
        .attach_database(&id, "Base PG", &target, true)
        .await
        .unwrap();
    assert_eq!(alias, "Base_PG");
    let secrets = sessions
        .execute(&id, "SELECT count(*) FROM duckdb_secrets()", 1)
        .await
        .unwrap();
    assert_eq!(secrets.first_rows, vec![vec![Value::Int(0)]]);
    let paths = sessions
        .execute(
            &id,
            "SELECT path FROM duckdb_databases() WHERE database_name = 'Base_PG'",
            1,
        )
        .await
        .unwrap();
    assert!(!format!("{:?}", paths.first_rows).contains(&password));
    sessions
        .execute(&id, "CREATE TABLE notes AS SELECT 2 AS id, 'vu' AS note", 1)
        .await
        .unwrap();
    let joined = sessions
        .execute(
            &id,
            "SELECT t.nom, n.note FROM Base_PG.attach_test t JOIN notes n ON n.id = t.id",
            10,
        )
        .await
        .unwrap();
    assert_eq!(
        joined.first_rows,
        vec![vec![Value::Text("Bob".into()), Value::Text("vu".into())]]
    );
    assert!(sessions
        .objects(&id, "Base_PG.public", ObjectKind::Table)
        .await
        .unwrap()
        .iter()
        .any(|t| t.name == "attach_test"));
    sessions.close(&id);
    sessions
        .execute(&pg.session_id, "DROP TABLE attach_test", 1)
        .await
        .unwrap();
    sessions.close(&pg.session_id);
}

/// Requête de copie de `from` vers `to` : colonnes (nom, nature) dans l'ordre de la requête.
fn copy_request(
    from: &str,
    to: &str,
    query: &str,
    table: &str,
    columns: &[(&str, &str)],
) -> crate::copy::CopyRequest {
    let columns: Vec<_> = columns
        .iter()
        .enumerate()
        .map(|(i, (name, kind))| serde_json::json!({ "name": name, "kind": kind, "source": i }))
        .collect();
    serde_json::from_value(serde_json::json!({
        "sourceSession": from, "targetSession": to, "query": query, "table": table,
        "columns": columns,
    }))
    .unwrap()
}

/// Valeurs d'une requête, en texte.
async fn texts(sessions: &Sessions, id: &str, sql: &str) -> Vec<Vec<Option<String>>> {
    let outcome = sessions.execute(id, sql, 100).await.unwrap();
    outcome
        .first_rows
        .iter()
        .map(|r| r.iter().map(Value::as_text).collect())
        .collect()
}

/// Copie vers `target` : création, plusieurs lots, valeurs gardées, index ; ajout en échec sans
/// trace, table existante jamais supprimée, table vidée d'abord, annulation.
async fn check_copy(sessions: &Sessions, target: &str, types: [&str; 5]) {
    let source = sessions.open(&sqlite_config(""), None).await;
    assert!(source.is_err());
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("source.db");
    rusqlite::Connection::open(&file)
        .unwrap()
        .execute_batch(
            "CREATE TABLE produits (id INTEGER PRIMARY KEY, nom TEXT, prix NUMERIC, le DATETIME, image BLOB);
             WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 4500)
             INSERT INTO produits
             SELECT i, 'l''été ' || i, i * 1.5, '2026-12-31 10:20:30', x'00ff' FROM n;
             UPDATE produits SET nom = NULL WHERE id = 2;",
        )
        .unwrap();
    let source = sessions
        .open(&sqlite_config(file.to_str().unwrap()), None)
        .await
        .unwrap()
        .session_id;
    let _ = sessions
        .execute(target, "DROP TABLE IF EXISTS dn_copie", 1)
        .await;
    let columns = [
        ("id", "number"),
        ("nom", "text"),
        ("prix", "number"),
        ("le", "date"),
        ("image", "binary"),
    ];
    let query = "SELECT id, nom, prix, le, image FROM produits ORDER BY id";
    let stop = AtomicBool::new(false);
    let [int, text, number, date, binary] = types;
    let create = format!(
        "CREATE TABLE dn_copie (id {int} NOT NULL PRIMARY KEY, nom {text}, prix {number}, le {date}, image {binary})"
    );
    let drop = "DROP TABLE dn_copie".to_string();

    // Dernière instruction en échec : ni table ni lignes.
    let failing = crate::copy::CopyRequest {
        prepare: vec![create.clone()],
        finish: vec!["CREATE INDEX dn_ix ON dn_copie (absente)".into()],
        undo: vec![drop.clone()],
        ..copy_request(&source, target, query, "dn_copie", &columns)
    };
    sessions
        .copy_table(&failing, &stop, &mut |_| {})
        .await
        .unwrap_err();
    assert!(sessions
        .execute(target, "SELECT 1 FROM dn_copie", 1)
        .await
        .is_err());

    let good = crate::copy::CopyRequest {
        finish: vec!["CREATE INDEX dn_ix ON dn_copie (nom)".into()],
        ..failing.clone()
    };
    let mut steps = Vec::new();
    let done = sessions
        .copy_table(&good, &stop, &mut |n| steps.push(n))
        .await
        .unwrap();
    assert_eq!(done.rows, 4500);
    // Lignes par instruction : 500, moins pour Oracle.
    let lot = |columns| crate::import::batch_size(sessions.provider(target).unwrap(), columns);
    assert_eq!((steps[0], *steps.last().unwrap()), (lot(5), 4500));
    assert_eq!(
        texts(sessions, target, "SELECT count(*), sum(prix) FROM dn_copie").await[0]
            .iter()
            .map(|v| v.as_deref().unwrap().parse::<f64>().unwrap())
            .collect::<Vec<_>>(),
        [4500.0, 15_187_500.0 + 3375.0]
    );
    let rows = texts(
        sessions,
        target,
        "SELECT nom, le, image FROM dn_copie WHERE id IN (1, 2) ORDER BY id",
    )
    .await;
    assert_eq!(rows[0][0].as_deref(), Some("l'été 1"));
    assert!(rows[0][1].as_deref().unwrap().contains("10:20:30"));
    assert_eq!(rows[0][2].as_deref(), Some("0x00FF"));
    assert_eq!(rows[1][0], None);

    // Table déjà là : la création échoue, la table et ses lignes restent.
    sessions
        .copy_table(&good, &stop, &mut |_| {})
        .await
        .unwrap_err();
    let count = "SELECT count(*) FROM dn_copie";
    assert_eq!(
        texts(sessions, target, count).await[0][0].as_deref(),
        Some("4500")
    );
    // Clés en double, table vidée d'abord : rien n'a changé, lignes en cause données.
    let twice = "SELECT id, nom FROM produits WHERE id <= 600 UNION ALL SELECT 600, 'x'";
    let append = crate::copy::CopyRequest {
        empty_first: true,
        ..copy_request(&source, target, twice, "dn_copie", &columns[..2])
    };
    let error = sessions
        .copy_table(&append, &stop, &mut |_| {})
        .await
        .unwrap_err();
    let first = 600 / lot(2) * lot(2) + 1;
    assert_eq!(error.subject, Some(format!("{first}-601")));
    assert_eq!(
        texts(sessions, target, count).await[0][0].as_deref(),
        Some("4500")
    );
    // Annulée : rien non plus.
    let append = crate::copy::CopyRequest {
        query: "SELECT id, nom FROM produits WHERE id <= 600".into(),
        ..append
    };
    let error = sessions
        .copy_table(&append, &AtomicBool::new(true), &mut |_| {})
        .await
        .unwrap_err();
    assert_eq!(error.code, ErrorCode::Cancelled);
    assert_eq!(
        texts(sessions, target, count).await[0][0].as_deref(),
        Some("4500")
    );
    sessions
        .copy_table(&append, &stop, &mut |_| {})
        .await
        .unwrap();
    assert_eq!(
        texts(sessions, target, count).await[0][0].as_deref(),
        Some("600")
    );
    // Requête en échec : signalée, sans rien écrire.
    let wrong = crate::copy::CopyRequest {
        query: "SELECT absente, nom FROM produits".into(),
        ..append
    };
    assert_eq!(
        sessions
            .copy_table(&wrong, &stop, &mut |_| {})
            .await
            .unwrap_err()
            .code,
        ErrorCode::Sql
    );
    assert_eq!(
        texts(sessions, target, count).await[0][0].as_deref(),
        Some("600")
    );
    // La session cible est revenue en validation automatique.
    assert!(!sessions.in_transaction(target).await.unwrap());
    sessions.execute(target, &drop, 1).await.unwrap();
}

/// Instantané d'un schéma (comparaison, santé) : lu en quelques requêtes, il dit la même chose
/// que la lecture table par table. Rend le nom de ses objets hors tables.
async fn check_snapshot(sessions: &Sessions, id: &str, schema: &str) -> Vec<String> {
    let snapshot = sessions
        .snapshot(id, schema, &FULL, &AtomicBool::new(false), &mut |_| {})
        .await
        .unwrap();
    for table in &snapshot.tables {
        let columns = sessions.columns(id, schema, &table.name).await.unwrap();
        assert_eq!(table.columns, columns, "{}", table.name);
        if table.kind == ObjectKind::Table {
            let design = sessions
                .table_design(id, schema, &table.name)
                .await
                .unwrap();
            assert_eq!(table.design.as_ref(), Some(&design), "{}", table.name);
        }
    }
    snapshot.objects.into_iter().map(|o| o.name).collect()
}

/// Copie d'une requête (identifiant, nom, prix, envoi, image) d'une base serveur vers SQLite :
/// lignes, somme des prix, plus petit et plus grand envoi, image en hexadécimal, dernier nom.
async fn copied_to_sqlite(sessions: &Sessions, source: &str, query: &str) -> Vec<String> {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("cible.db");
    rusqlite::Connection::open(&file)
        .unwrap()
        .execute_batch(
            "CREATE TABLE cible (id INTEGER, nom TEXT, prix NUMERIC, envoi TEXT, image BLOB)",
        )
        .unwrap();
    let target = sessions
        .open(&sqlite_config(file.to_str().unwrap()), None)
        .await
        .unwrap()
        .session_id;
    let columns = [
        ("id", "number"),
        ("nom", "text"),
        ("prix", "number"),
        ("envoi", "text"),
        ("image", "binary"),
    ];
    let request = copy_request(source, &target, query, "cible", &columns);
    sessions
        .copy_table(&request, &AtomicBool::new(false), &mut |_| {})
        .await
        .unwrap();
    texts(
        sessions,
        &target,
        "SELECT count(*), sum(prix), min(envoi), max(envoi), min(hex(image)), max(nom) FROM cible",
    )
    .await
    .remove(0)
    .into_iter()
    .map(Option::unwrap)
    .collect()
}

#[tokio::test]
async fn copie_vers_sqlite_et_duckdb() {
    let dir = tempfile::tempdir().unwrap();
    let sessions = Sessions::new();
    let file = dir.path().join("cible.db");
    rusqlite::Connection::open(&file).unwrap();
    let sqlite = sessions
        .open(&sqlite_config(file.to_str().unwrap()), None)
        .await
        .unwrap();
    check_copy(
        &sessions,
        &sqlite.session_id,
        ["INTEGER", "TEXT", "NUMERIC", "DATETIME", "BLOB"],
    )
    .await;
    let duckdb = sessions
        .open(&duckdb_config(":memory:"), None)
        .await
        .unwrap();
    check_copy(
        &sessions,
        &duckdb.session_id,
        ["INTEGER", "VARCHAR", "DECIMAL(18,2)", "TIMESTAMP", "BLOB"],
    )
    .await;
}

#[tokio::test]
async fn copie_masquee_et_refusee() {
    let dir = tempfile::tempdir().unwrap();
    let sessions = Sessions::new();
    let mut ids = Vec::new();
    for (name, masking, read_only) in [
        ("a.db", true, false),
        ("b.db", false, false),
        ("c.db", false, true),
    ] {
        let file = dir.path().join(name);
        rusqlite::Connection::open(&file)
            .unwrap()
            .execute_batch("CREATE TABLE clients (id INTEGER, email TEXT, telephone NUMERIC)")
            .unwrap();
        let config = ConnectionConfig {
            read_only,
            masking: masking.then(|| crate::masking::MaskingConfig {
                enabled: true,
                auto: true,
                rules: Vec::new(),
            }),
            ..sqlite_config(file.to_str().unwrap())
        };
        ids.push(sessions.open(&config, None).await.unwrap().session_id);
    }
    sessions
        .execute(
            &ids[0],
            "INSERT INTO clients VALUES (1, 'alice@exemple.fr', 1234)",
            1,
        )
        .await
        .unwrap();
    let columns = [("id", "number"), ("email", "text"), ("telephone", "number")];
    let query = "SELECT id, email, telephone FROM clients";
    let stop = AtomicBool::new(false);
    let done = sessions
        .copy_table(
            &copy_request(&ids[0], &ids[1], query, "clients", &columns),
            &stop,
            &mut |_| {},
        )
        .await
        .unwrap();
    // Valeur masquée dans la copie ; sans équivalent dans une colonne de nombres : NULL.
    assert_eq!(done.masked, ["email", "telephone"]);
    let rows = texts(&sessions, &ids[1], query).await;
    assert_eq!(rows[0][0].as_deref(), Some("1"));
    assert!(!rows[0][1].as_deref().unwrap().contains("alice"));
    assert_eq!(rows[0][2], None);
    for (from, to, code) in [
        (0, 2, ErrorCode::CopyReadOnly),
        (1, 1, ErrorCode::Unsupported),
    ] {
        let request = copy_request(&ids[from], &ids[to], query, "clients", &columns);
        let error = sessions
            .copy_table(&request, &stop, &mut |_| {})
            .await
            .unwrap_err();
        assert_eq!(error.code, code);
    }
}

#[tokio::test]
async fn postgres_copie() {
    let Some((config, password)) = postgres_config() else {
        eprintln!("DATANUKI_TEST_PG absent : test PostgreSQL ignoré");
        return;
    };
    let sessions = Sessions::new();
    let id = sessions
        .open(&config, Some(&password))
        .await
        .unwrap()
        .session_id;
    check_copy(
        &sessions,
        &id,
        ["integer", "text", "numeric", "timestamp", "bytea"],
    )
    .await;
    // Types propres à PostgreSQL relus puis réécrits ; colonne GENERATED ALWAYS gardée.
    let other = sessions
        .open(&config, Some(&password))
        .await
        .unwrap()
        .session_id;
    let types = "n integer GENERATED ALWAYS AS IDENTITY, z timestamptz, u uuid, j jsonb, a integer[], h time, f float8, b boolean, d numeric(20,6)";
    for sql in [
        "DROP TABLE IF EXISTS dn_types, dn_types_2".to_string(),
        format!("CREATE TABLE dn_types ({types})"),
        format!("CREATE TABLE dn_types_2 ({types})"),
        "INSERT INTO dn_types OVERRIDING SYSTEM VALUE VALUES \
         (7, '2026-12-31 10:20:30.123456+02', 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11', '{\"a\": [1]}', '{1,2}', '10:20:30.5', 'NaN', true, 12345678901234.123456), \
         (8, NULL, NULL, NULL, NULL, NULL, 1e300, false, NULL)"
            .to_string(),
    ] {
        sessions.execute(&id, &sql, 1).await.unwrap();
    }
    let columns = [
        ("n", "number"),
        ("z", "date"),
        ("u", "text"),
        ("j", "text"),
        ("a", "text"),
        ("h", "date"),
        ("f", "number"),
        ("b", "bool"),
        ("d", "number"),
    ];
    let request = crate::copy::CopyRequest {
        identity: true,
        ..copy_request(
            &id,
            &other,
            "SELECT * FROM dn_types",
            "dn_types_2",
            &columns,
        )
    };
    sessions
        .copy_table(&request, &AtomicBool::new(false), &mut |_| {})
        .await
        .unwrap();
    let difference = texts(
        &sessions,
        &id,
        "(SELECT * FROM dn_types EXCEPT SELECT * FROM dn_types_2) \
         UNION ALL (SELECT * FROM dn_types_2 EXCEPT SELECT * FROM dn_types)",
    )
    .await;
    assert!(difference.is_empty(), "{difference:?}");
    sessions
        .execute(&id, "DROP TABLE dn_types, dn_types_2", 1)
        .await
        .unwrap();
}

#[tokio::test]
async fn mysql_copie() {
    let Some((config, password)) = mysql_config() else {
        eprintln!("DATANUKI_TEST_MYSQL absent : test MySQL / MariaDB ignoré");
        return;
    };
    let sessions = Sessions::new();
    let id = sessions
        .open(&config, Some(&password))
        .await
        .unwrap()
        .session_id;
    for sql in ["CREATE DATABASE IF NOT EXISTS dn_copies", "USE dn_copies"] {
        sessions.execute(&id, sql, 1).await.unwrap();
    }
    check_copy(
        &sessions,
        &id,
        [
            "int",
            "varchar(100)",
            "decimal(18,2)",
            "datetime(6)",
            "longblob",
        ],
    )
    .await;
    sessions
        .execute(&id, "DROP DATABASE dn_copies", 1)
        .await
        .unwrap();
}

/// Définition lue, exécutée de nouveau après la suppression de l'objet, puis relue : la même.
async fn definition_replayed(
    sessions: &Sessions,
    id: &str,
    object: DbObject,
    drop: &str,
) -> String {
    let ddl = sessions.source(id, &object, None).await.unwrap();
    sessions.execute(id, drop, 10).await.unwrap();
    let statement = ddl.trim_end().trim_end_matches("GO").trim_end();
    sessions
        .execute(id, statement, 10)
        .await
        .unwrap_or_else(|e| panic!("{e:?}\n{ddl}"));
    assert_eq!(sessions.source(id, &object, None).await.unwrap(), ddl);
    ddl
}

/// Séquences et types : définitions écrites d'après le catalogue.
#[tokio::test]
async fn postgres_definitions() {
    let Some((config, password)) = postgres_config() else {
        eprintln!("DATANUKI_TEST_PG absent : test PostgreSQL ignoré");
        return;
    };
    let sessions = Sessions::new();
    let id = sessions
        .open(&config, Some(&password))
        .await
        .unwrap()
        .session_id;
    for sql in [
        "DROP SCHEMA IF EXISTS dn_def CASCADE",
        "CREATE SCHEMA dn_def",
        "CREATE SEQUENCE dn_def.\"Suite\" AS integer INCREMENT BY 5 MINVALUE 10 MAXVALUE 900 START WITH 20 CACHE 3 CYCLE",
        "CREATE TYPE dn_def.etat AS ENUM ('ouvert', 'l''autre')",
        "CREATE DOMAIN dn_def.code AS varchar(5) DEFAULT 'A' NOT NULL CONSTRAINT court CHECK (length(VALUE) > 0)",
        "CREATE TYPE dn_def.adresse AS (rue text, cp varchar(5))",
        "CREATE TYPE dn_def.periode AS RANGE (subtype = date)",
    ] {
        sessions.execute(&id, sql, 10).await.unwrap();
    }
    for (name, kind, drop) in [
        (
            "Suite",
            ObjectKind::Sequence,
            "DROP SEQUENCE dn_def.\"Suite\"",
        ),
        ("etat", ObjectKind::Type, "DROP TYPE dn_def.etat"),
        ("code", ObjectKind::Type, "DROP DOMAIN dn_def.code"),
        ("adresse", ObjectKind::Type, "DROP TYPE dn_def.adresse"),
        ("periode", ObjectKind::Type, "DROP TYPE dn_def.periode"),
    ] {
        let ddl =
            definition_replayed(&sessions, &id, DbObject::new("dn_def", name, kind), drop).await;
        assert!(ddl.starts_with("CREATE "), "{ddl}");
    }
    sessions
        .execute(&id, "DROP SCHEMA dn_def CASCADE", 10)
        .await
        .unwrap();
}

#[tokio::test]
async fn sqlserver_definitions() {
    let Some((config, password)) = sqlserver::sqlserver_config() else {
        eprintln!("DATANUKI_TEST_SQLSERVER absent : test SQL Server ignoré");
        return;
    };
    let sessions = Sessions::new();
    let id = sessions
        .open(&config, Some(&password))
        .await
        .unwrap()
        .session_id;
    for sql in [
        "DROP TABLE IF EXISTS dbo.dn_t; DROP SEQUENCE IF EXISTS dbo.dn_s; DROP SYNONYM IF EXISTS dbo.dn_y; DROP TYPE IF EXISTS dbo.dn_a; DROP TYPE IF EXISTS dbo.dn_l",
        "CREATE TABLE dbo.dn_t (id int NOT NULL CONSTRAINT dn_pk PRIMARY KEY, a nvarchar(20), b int, c int CONSTRAINT dn_u UNIQUE)",
        "CREATE UNIQUE INDEX dn_i ON dbo.dn_t (a DESC, b) INCLUDE (c) WHERE b > 0",
        "CREATE SEQUENCE dbo.dn_s AS int START WITH 5 INCREMENT BY 2 MINVALUE 1 MAXVALUE 99 CYCLE CACHE 10",
        "CREATE SYNONYM dbo.dn_y FOR dbo.dn_t",
        "CREATE TYPE dbo.dn_a FROM nvarchar(30) NOT NULL",
        "CREATE TYPE dbo.dn_l AS TABLE (id int NOT NULL PRIMARY KEY, n decimal(9, 2) DEFAULT 0, t varchar(max))",
    ] {
        sessions.execute(&id, sql, 10).await.unwrap();
    }
    let child = |name: &str, kind| DbObject {
        parent: Some("dn_t".into()),
        ..DbObject::new("dbo", name, kind)
    };
    for (object, drop) in [
        (
            child("dn_i", ObjectKind::Index),
            "DROP INDEX dn_i ON dbo.dn_t",
        ),
        (
            child("dn_u", ObjectKind::Index),
            "ALTER TABLE dbo.dn_t DROP CONSTRAINT dn_u",
        ),
        (
            child("dn_pk", ObjectKind::PrimaryKey),
            "ALTER TABLE dbo.dn_t DROP CONSTRAINT dn_pk",
        ),
        (
            DbObject::new("dbo", "dn_s", ObjectKind::Sequence),
            "DROP SEQUENCE dbo.dn_s",
        ),
        (
            DbObject::new("dbo", "dn_y", ObjectKind::Synonym),
            "DROP SYNONYM dbo.dn_y",
        ),
        (
            DbObject::new("dbo", "dn_a", ObjectKind::Type),
            "DROP TYPE dbo.dn_a",
        ),
        (
            DbObject::new("dbo", "dn_l", ObjectKind::Type),
            "DROP TYPE dbo.dn_l",
        ),
    ] {
        let ddl = definition_replayed(&sessions, &id, object, drop).await;
        println!("{ddl}");
    }
    sessions
        .execute(&id, "DROP TABLE dbo.dn_t; DROP SEQUENCE dbo.dn_s; DROP SYNONYM dbo.dn_y; DROP TYPE dbo.dn_a; DROP TYPE dbo.dn_l", 10)
        .await
        .unwrap();
}

/// Package d'Oracle : spécification et corps séparés, avec l'état et les erreurs de chacun.
#[tokio::test]
async fn oracle_spec_and_body() {
    let Some((config, password, _, service)) = oracle_config() else {
        eprintln!("DATANUKI_TEST_ORACLE absent : test Oracle ignoré");
        return;
    };
    let config = ConnectionConfig {
        database: service,
        ..config
    };
    let sessions = Sessions::new();
    let info = sessions.open(&config, Some(&password)).await.unwrap();
    let (id, schema) = (info.session_id, info.server.default_schema);
    for sql in [
        "CREATE OR REPLACE PACKAGE dnk_pkg AS\n  PROCEDURE a;\nEND;",
        "CREATE OR REPLACE PACKAGE dnk_seul AS\n  c CONSTANT NUMBER := 1;\nEND;",
    ] {
        sessions.execute(&id, sql, 10).await.unwrap();
    }
    // Erreur de compilation : objet créé, invalide (ORA-24344, selon la version du client).
    let _ = sessions
        .execute(&id, "CREATE OR REPLACE PACKAGE BODY dnk_pkg AS\n  PROCEDURE a IS\n  BEGIN\n    DELETE FROM dnk_absente;\n  END;\nEND;", 10)
        .await;
    let list = sessions
        .objects(&id, &schema, ObjectKind::Package)
        .await
        .unwrap();
    let find = |name: &str| list.iter().find(|o| o.name == name).unwrap();
    let parts: Vec<_> = find("DNK_PKG")
        .parts
        .iter()
        .map(|p| (p.part, p.invalid))
        .collect();
    assert_eq!(parts, [(SourcePart::Spec, false), (SourcePart::Body, true)]);
    assert!(find("DNK_SEUL").parts.is_empty());

    let object = find("DNK_PKG");
    let spec = sessions
        .source(&id, object, Some(SourcePart::Spec))
        .await
        .unwrap();
    let body = sessions
        .source(&id, object, Some(SourcePart::Body))
        .await
        .unwrap();
    assert!(
        spec.contains("PROCEDURE a;") && !spec.to_uppercase().contains("PACKAGE BODY"),
        "{spec}"
    );
    assert!(
        body.to_uppercase().contains("PACKAGE BODY") && !body.contains("PROCEDURE a;"),
        "{body}"
    );
    let both = sessions.source(&id, object, None).await.unwrap();
    assert!(both.contains("PROCEDURE a;") && both.contains("dnk_absente"));

    let units = sessions.compile_state(&id, object).await.unwrap();
    assert_eq!(units.len(), 2);
    assert!(units[0].valid && units[0].errors.is_empty());
    assert!(!units[1].valid);
    assert!(
        units[1]
            .errors
            .iter()
            .any(|e| e.line == 4 && e.text.contains("ORA-00942")),
        "{:?}",
        units[1]
    );
    for name in ["dnk_pkg", "dnk_seul"] {
        sessions
            .execute(&id, &format!("DROP PACKAGE {name}"), 10)
            .await
            .unwrap();
    }
}

/// Documents d'une table lus en partie, puis entiers à la demande (`documents.rs`). `big` : une
/// expression SQL de 100 000 octets ; `tables` : création et lignes 1 (grand), 2 (petit),
/// 3 (NULL), 4 (vide) et 5 (grand) de `dn_docs (id, name, body)`.
async fn check_documents(config: &ConnectionConfig, password: Option<&str>, setup: &[&str]) {
    use crate::documents::{DocumentItem, DocumentQuery};
    let sessions = Sessions::new();
    let info = sessions.open(config, password).await.unwrap();
    let id = info.session_id;
    for sql in setup {
        let done = sessions.execute(&id, sql, 10).await;
        // DROP d'une table absente (Oracle avant 23ai) : sans importance.
        if !sql.starts_with("DROP") {
            done.unwrap_or_else(|e| panic!("{sql} : {e:?}"));
        }
    }
    let upper = config.provider == Provider::Oracle;
    let query = |after: &str| DocumentQuery {
        schema: info.server.default_schema.clone(),
        table: if upper { "DN_DOCS" } else { "dn_docs" }.into(),
        source: "dn_docs".into(),
        before: "SELECT ".into(),
        items: vec![DocumentItem {
            text: "*".into(),
            star: true,
            ..DocumentItem::default()
        }],
        after: after.into(),
        order_by: Some("ORDER BY id".into()),
    };
    let limited = async |after: &str, limit: usize| {
        let sql = format!("SELECT * {after}");
        let query = query(after);
        sessions
            .execute_paged(&id, None, &sql, limit, &[], Some(&query))
            .await
    };
    let read = async |after: &str| limited(after, 100).await;
    let from = "FROM dn_docs WHERE id < 10 ORDER BY id";
    let whole = sessions
        .execute(&id, &format!("SELECT * {from}"), 100)
        .await
        .unwrap();
    let whole_id = whole.result_id.clone().unwrap();
    let outcome = read(from).await.unwrap();
    // Mêmes colonnes et mêmes aperçus que la lecture ordinaire.
    assert_eq!(outcome.columns, whole.columns);
    assert_eq!(outcome.row_count, 5);
    assert!(
        matches!(&outcome.first_rows[0][2], Value::Partial { size: 100_000, head } if head.len() == 2000)
    );
    assert!(matches!(&outcome.first_rows[1][2], Value::Bytes(b) if b.len() == 4));
    // Le client Oracle rend un BLOB vide comme NULL ; sa taille le distingue ici.
    assert_eq!(outcome.first_rows[3][2], Value::Bytes(Vec::new()));
    let mut expected = whole.first_rows.clone();
    expected[3][2] = Value::Bytes(Vec::new());
    assert_eq!(
        serde_json::to_value(&outcome.first_rows).unwrap(),
        serde_json::to_value(&expected).unwrap()
    );
    let result = outcome.result_id.unwrap();
    for row in 0..5 {
        let content = sessions.cell_bytes(&result, row, 2).await.unwrap();
        assert_eq!(
            content,
            sessions.cell_bytes(&whole_id, row, 2).await.unwrap()
        );
    }
    // Suite d'un résultat limité : ses documents sont lus en partie aussi, et par la bonne clé.
    let first = limited(from, 2).await.unwrap();
    assert_eq!((first.row_count, first.truncated), (2, true));
    let first_id = first.result_id.clone().unwrap();
    let next = sessions.fetch_more(&first_id, None, 100).await.unwrap();
    let cursor = matches!(
        config.provider,
        Provider::Postgres | Provider::SqlServer | Provider::Oracle
    );
    assert_eq!(next.is_some(), cursor);
    if let Some(next) = next {
        assert_eq!((next.row_count, next.truncated), (5, false));
        assert_eq!(
            sessions.page(&first_id, 0, 10).unwrap(),
            sessions.page(&result, 0, 10).unwrap()
        );
        for row in 0..5 {
            assert_eq!(
                sessions.cell_bytes(&first_id, row, 2).await.unwrap(),
                sessions.cell_bytes(&whole_id, row, 2).await.unwrap()
            );
        }
    }
    // Export : contenu entier.
    let dir = tempfile::tempdir().unwrap();
    let export = async |result: &str, name: &str| {
        let path = dir.path().join(name);
        let options = serde_json::from_value(serde_json::json!({ "format": "csv" })).unwrap();
        sessions.export(result, &path, &options).await.unwrap();
        std::fs::read(path).unwrap()
    };
    let exported = String::from_utf8(export(&result, "a.csv").await).unwrap();
    let ordinary = String::from_utf8(export(&whole_id, "b.csv").await).unwrap();
    assert_eq!(
        exported.replace(";0x\n", ";\n"),
        ordinary.replace(";0x\n", ";\n")
    );
    // Erreur de l'utilisateur : celle de sa requête, pas de la réécriture.
    let wrong = "FROM dn_docs WHERE inconnue = 1 ORDER BY id";
    let expected = sessions
        .execute(&id, &format!("SELECT * {wrong}"), 10)
        .await;
    assert_eq!(
        read(wrong).await.unwrap_err().detail,
        expected.unwrap_err().detail
    );
    // Validation manuelle : la transaction ouverte et ses lignes restent.
    sessions.set_auto_commit(&id, false).await.unwrap();
    let gone = "DELETE FROM dn_docs WHERE id = 5";
    sessions.execute(&id, gone, 10).await.unwrap();
    assert_eq!(read(from).await.unwrap().row_count, 4);
    // Curseur ouvert dans cette transaction (point de reprise relâché depuis, PostgreSQL) ; SQL
    // Server n'en ouvre pas.
    let first = limited(from, 2).await.unwrap().result_id.unwrap();
    let next = sessions.fetch_more(&first, None, 100).await.unwrap();
    assert_eq!(
        next.map(|n| n.row_count),
        (cursor && config.provider != Provider::SqlServer).then_some(4)
    );
    // Ligne supprimée depuis la lecture.
    let error = sessions.cell_bytes(&result, 4, 2).await.unwrap_err();
    assert_eq!(error.code, crate::ErrorCode::DocumentGone);
    sessions.rollback(&id).await.unwrap();
    assert_eq!(read(from).await.unwrap().row_count, 5);
    sessions.set_auto_commit(&id, true).await.unwrap();
    sessions
        .execute(&id, "DROP TABLE dn_docs", 10)
        .await
        .unwrap();
}

#[tokio::test]
async fn sqlite_documents() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("docs.db");
    std::fs::write(&file, b"").unwrap();
    let big = "CAST(replace(hex(zeroblob(25000)), '00', 'abcd') AS BLOB)";
    check_documents(
        &sqlite_config(file.to_str().unwrap()),
        None,
        &[
            "CREATE TABLE dn_docs (id INTEGER PRIMARY KEY, name TEXT, body BLOB)",
            &format!("INSERT INTO dn_docs VALUES (1, 'a', {big}), (2, 'b', X'89504E47'), (3, NULL, NULL), (4, 'd', X''), (5, 'e', {big})"),
        ],
    )
    .await;
}

#[tokio::test]
async fn postgres_documents() {
    let Some((config, password)) = postgres_config() else {
        eprintln!("DATANUKI_TEST_PG absent : test PostgreSQL ignoré");
        return;
    };
    let big = "decode(repeat('AB01', 50000), 'hex')";
    check_documents(
        &config,
        Some(&password),
        &[
            "DROP TABLE IF EXISTS dn_docs",
            "CREATE TABLE dn_docs (id int PRIMARY KEY, name text, body bytea)",
            &format!("INSERT INTO dn_docs VALUES (1, 'a', {big}), (2, 'b', '\\x89504E47'), (3, NULL, NULL), (4, 'd', ''), (5, 'e', {big})"),
            "INSERT INTO dn_docs SELECT 10 + n, 'x', (SELECT string_agg(sha256((n::text || i)::bytea), ''::bytea) FROM generate_series(1, 32000) i) FROM generate_series(1, 40) n",
            "ANALYZE dn_docs",
        ],
    )
    .await;
}

#[tokio::test]
async fn mysql_documents() {
    let Some((mut config, password)) = mysql_config() else {
        eprintln!("DATANUKI_TEST_MYSQL absent : test MySQL / MariaDB ignoré");
        return;
    };
    // Base du test : un serveur neuf n'en a pas d'autre que celles du système.
    let sessions = Sessions::new();
    let admin = sessions.open(&config, Some(&password)).await.unwrap();
    let admin = admin.session_id;
    let create = "CREATE DATABASE IF NOT EXISTS dn_documents";
    sessions.execute(&admin, create, 1).await.unwrap();
    config.database = "dn_documents".into();
    let big = "REPEAT(X'AB01', 50000)";
    check_documents(
        &config,
        Some(&password),
        &[
            "DROP TABLE IF EXISTS dn_docs",
            "CREATE TABLE dn_docs (id int PRIMARY KEY, name varchar(20), body longblob)",
            &format!("INSERT INTO dn_docs VALUES (1, 'a', {big}), (2, 'b', X'89504E47'), (3, NULL, NULL), (4, 'd', ''), (5, 'e', {big})"),
            "INSERT INTO dn_docs WITH RECURSIVE s(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM s WHERE n < 40) SELECT 10 + n, 'x', REPEAT(X'AB01', 500000) FROM s",
        ],
    )
    .await;
    let drop = "DROP DATABASE dn_documents";
    sessions.execute(&admin, drop, 1).await.unwrap();
}

#[tokio::test]
async fn sqlserver_documents() {
    let Some((config, password)) = sqlserver::sqlserver_config() else {
        eprintln!("DATANUKI_TEST_SQLSERVER absent : test SQL Server ignoré");
        return;
    };
    let big = "CAST(REPLICATE(CAST('ab' AS varchar(max)), 50000) AS varbinary(max))";
    check_documents(
        &config,
        Some(&password),
        &[
            "DROP TABLE IF EXISTS dn_docs",
            "CREATE TABLE dn_docs (id int PRIMARY KEY, name nvarchar(20), body varbinary(max))",
            &format!("INSERT INTO dn_docs VALUES (1, 'a', {big}), (2, 'b', 0x89504E47), (3, NULL, NULL), (4, 'd', 0x), (5, 'e', {big})"),
            "INSERT INTO dn_docs SELECT TOP 40 10 + ROW_NUMBER() OVER (ORDER BY object_id), 'x', CAST(REPLICATE(CAST('ab' AS varchar(max)), 500000) AS varbinary(max)) FROM sys.all_objects",
        ],
    )
    .await;
}

#[tokio::test]
async fn oracle_documents() {
    let Some((config, password, _, service)) = oracle_config() else {
        eprintln!("DATANUKI_TEST_ORACLE absent : test Oracle ignoré");
        return;
    };
    let config = ConnectionConfig {
        database: service,
        ..config
    };
    check_documents(
        &config,
        Some(&password),
        &[
            "DROP TABLE dn_docs",
            "CREATE TABLE dn_docs (id number PRIMARY KEY, name varchar2(20), body blob)",
            "DECLARE
               b BLOB;
               PROCEDURE doc(p NUMBER, n NUMBER) IS BEGIN
                 INSERT INTO dn_docs VALUES (p, 'a', EMPTY_BLOB()) RETURNING body INTO b;
                 FOR i IN 1 .. n LOOP
                   DBMS_LOB.WRITEAPPEND(b, 2000, UTL_RAW.COPIES(HEXTORAW('AB01'), 1000));
                 END LOOP;
               END;
             BEGIN
               doc(1, 50); doc(5, 50); doc(4, 0);
               INSERT INTO dn_docs VALUES (2, 'b', HEXTORAW('89504E47'));
               INSERT INTO dn_docs VALUES (3, NULL, NULL);
               FOR i IN 11 .. 50 LOOP doc(i, 500); END LOOP;
               COMMIT;
             END;",
        ],
    )
    .await;
}

/* ── Extraction d'un sous-ensemble (issue #13) ───────────────────────────── */

/// Tables de l'essai, dans leur ordre d'insertion : nom, colonnes (nom, nature, type SQLite),
/// clé. `employes` et `services` se désignent l'une l'autre ; `clients` se désigne elle-même.
type SubsetTableSpec = (
    &'static str,
    &'static [(&'static str, &'static str)],
    &'static [usize],
);
const SUBSET_TABLES: [SubsetTableSpec; 7] = [
    ("dn_pays", &[("code", "text"), ("nom", "text")], &[0]),
    (
        "dn_clients",
        &[
            ("id", "number"),
            ("nom", "text"),
            ("email", "text"),
            ("pays", "text"),
            ("parrain", "number"),
            ("naissance", "date"),
        ],
        &[0],
    ),
    ("dn_services", &[("id", "number"), ("chef", "number")], &[0]),
    (
        "dn_employes",
        &[("id", "number"), ("nom", "text"), ("service", "number")],
        &[0],
    ),
    ("dn_produits", &[("id", "number"), ("nom", "text")], &[0]),
    (
        "dn_commandes",
        &[
            ("id", "number"),
            ("client", "number"),
            ("vendeur", "number"),
        ],
        &[0],
    ),
    (
        "dn_lignes",
        &[
            ("commande", "number"),
            ("numero", "number"),
            ("produit", "number"),
        ],
        &[0, 1],
    ),
];

/// Clés étrangères : table, colonne, table désignée, colonne désignée.
const SUBSET_KEYS: [(usize, usize, usize, usize); 8] = [
    (1, 3, 0, 0),
    (1, 4, 1, 0),
    (2, 1, 3, 0),
    (3, 2, 2, 0),
    (5, 1, 1, 0),
    (5, 2, 3, 0),
    (6, 0, 5, 0),
    (6, 2, 4, 0),
];

/// Clés étrangères écrites à part : MySQL ignore celles d'une colonne (`REFERENCES` seul).
fn subset_ddl(types: [&str; 3]) -> Vec<String> {
    let [int, text, date] = types;
    vec![
        format!("CREATE TABLE dn_pays (code {text} NOT NULL PRIMARY KEY, nom {text})"),
        format!(
            "CREATE TABLE dn_clients (id {int} NOT NULL PRIMARY KEY, nom {text}, email {text} UNIQUE, \
             pays {text}, parrain {int}, naissance {date}, FOREIGN KEY (pays) REFERENCES dn_pays(code), \
             FOREIGN KEY (parrain) REFERENCES dn_clients(id))"
        ),
        format!("CREATE TABLE dn_services (id {int} NOT NULL PRIMARY KEY, chef {int})"),
        format!(
            "CREATE TABLE dn_employes (id {int} NOT NULL PRIMARY KEY, nom {text}, service {int}, \
             FOREIGN KEY (service) REFERENCES dn_services(id))"
        ),
        format!("CREATE TABLE dn_produits (id {int} NOT NULL PRIMARY KEY, nom {text})"),
        format!(
            "CREATE TABLE dn_commandes (id {int} NOT NULL PRIMARY KEY, client {int} NOT NULL, vendeur {int}, \
             FOREIGN KEY (client) REFERENCES dn_clients(id), FOREIGN KEY (vendeur) REFERENCES dn_employes(id))"
        ),
        format!(
            "CREATE TABLE dn_lignes (commande {int} NOT NULL, numero {int} NOT NULL, produit {int} NOT NULL, \
             PRIMARY KEY (commande, numero), FOREIGN KEY (commande) REFERENCES dn_commandes(id), \
             FOREIGN KEY (produit) REFERENCES dn_produits(id))"
        ),
    ]
}

fn subset_drops() -> Vec<String> {
    SUBSET_TABLES
        .iter()
        .rev()
        .map(|t| format!("DROP TABLE {}", t.0))
        .collect()
}

/// Données : 1 200 clients (2 a pour parrain 1, 3 a pour parrain 2), deux commandes chacun, de
/// deux lignes. Le service 1 est dirigé par l'employé 1, qui y travaille.
fn subset_source(path: &std::path::Path) {
    let db = rusqlite::Connection::open(path).unwrap();
    for sql in subset_ddl(["INTEGER", "TEXT", "DATE"]) {
        db.execute_batch(&sql).unwrap();
    }
    db.execute_batch(
        "INSERT INTO dn_pays VALUES ('FR', 'France'), ('l''Est', 'Ailleurs'), ('XX', 'Inutile');
         WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 1200)
         INSERT INTO dn_clients
         SELECT i, 'Vrai Nom ' || i, 'vrai' || i || '@reel.fr', CASE WHEN i % 2 THEN 'FR' ELSE 'l''Est' END,
                CASE WHEN i IN (2, 3) THEN i - 1 END, '1980-05-06' FROM n;
         UPDATE dn_clients SET parrain = 41 WHERE id = 42;
         UPDATE dn_clients SET parrain = 42 WHERE id = 41;
         INSERT INTO dn_services VALUES (1, 1), (2, NULL);
         INSERT INTO dn_employes VALUES (1, 'Vrai Chef', 1), (2, 'Vrai Vendeur', 1), (3, 'Personne', 2);
         INSERT INTO dn_produits VALUES (1, 'Lampe'), (2, 'Table'), (3, 'Jamais vendu');
         INSERT INTO dn_commandes SELECT id, id, 2 FROM dn_clients;
         INSERT INTO dn_commandes SELECT 10000 + id, id, NULL FROM dn_clients;
         INSERT INTO dn_lignes SELECT id, 1, 1 FROM dn_commandes;
         INSERT INTO dn_lignes SELECT id, 2, 2 FROM dn_commandes;",
    )
    .unwrap();
}

fn subset_request(
    session: &str,
    query: &str,
    down: bool,
    max_rows: Option<usize>,
) -> crate::subset::SubsetRequest {
    let tables: Vec<_> = SUBSET_TABLES
        .iter()
        .map(|(name, columns, key)| {
            let columns: Vec<_> = columns
                .iter()
                .map(|(n, kind)| {
                    serde_json::json!({ "name": n, "label": n, "kind": kind, "sample": *kind == "text" })
                })
                .collect();
            serde_json::json!({ "name": name, "columns": columns, "key": key })
        })
        .collect();
    let relations: Vec<_> = SUBSET_KEYS
        .iter()
        .map(|(t, c, r, k)| {
            serde_json::json!({ "table": t, "columns": [c], "refTable": r, "refColumns": [k], "down": down })
        })
        .collect();
    serde_json::from_value(serde_json::json!({
        "sessionId": session, "tables": tables, "relations": relations, "start": 1,
        "query": query, "maxRows": max_rows,
    }))
    .unwrap()
}

/// Demande d'écriture : noms, e-mails et naissances des clients et employés remplacés ; la
/// boucle `services` → `employes` et le parrain remplis à la fin.
fn write_request(
    subset: &str,
    target: Option<&str>,
    path: Option<&std::path::Path>,
) -> crate::subset::WriteRequest {
    let tables: Vec<_> = SUBSET_TABLES
        .iter()
        .enumerate()
        .map(|(i, (name, columns, _))| {
            let list: Vec<_> = columns
                .iter()
                .enumerate()
                .map(|(c, (n, kind))| serde_json::json!({ "name": n, "kind": kind, "source": c }))
                .collect();
            let fakes: Vec<_> = columns
                .iter()
                .map(|(n, kind)| {
                    let method = match (*name, *n) {
                        ("dn_clients" | "dn_employes", "nom") => Some("full-name"),
                        (_, "email") => Some("email"),
                        (_, "naissance") => Some("birth-date"),
                        _ => None,
                    };
                    let email = *n == "email";
                    serde_json::json!({
                        "method": method, "kind": kind, "max": 60,
                        "unique": email, "domain": email.then_some(0),
                    })
                })
                .collect();
            let deferred = match i {
                2 => vec![vec![1]],
                _ => vec![],
            };
            let own = if i == 1 { vec![vec![4]] } else { vec![] };
            serde_json::json!({
                "index": i, "table": name, "columns": list, "fakes": fakes, "deferred": deferred,
                "own": own,
            })
        })
        .collect();
    serde_json::from_value(serde_json::json!({
        "subset": subset, "targetSession": target, "path": path, "tables": tables,
    }))
    .unwrap()
}

/// Nombre de lignes de chaque table de l'essai.
async fn subset_counts(sessions: &Sessions, id: &str) -> Vec<usize> {
    let mut out = Vec::new();
    for (name, ..) in SUBSET_TABLES {
        let rows = texts(sessions, id, &format!("SELECT count(*) FROM {name}")).await;
        out.push(rows[0][0].as_deref().unwrap().parse().unwrap());
    }
    out
}

/// Ce que doit contenir la cible : relations intactes, rien de vrai.
async fn check_subset_target(sessions: &Sessions, id: &str, clients: usize) {
    let real = "SELECT count(*) FROM dn_clients WHERE nom LIKE 'Vrai%' OR email LIKE '%reel.fr'";
    assert_eq!(texts(sessions, id, real).await[0][0].as_deref(), Some("0"));
    let emails = "SELECT count(DISTINCT email) FROM dn_clients";
    assert_eq!(
        texts(sessions, id, emails).await[0][0].as_deref(),
        Some(clients.to_string().as_str())
    );
    // Clés laissées à NULL puis remplies.
    let chief = "SELECT chef FROM dn_services WHERE id = 1";
    assert_eq!(texts(sessions, id, chief).await[0][0].as_deref(), Some("1"));
    let sponsor = "SELECT parrain FROM dn_clients WHERE id = 3";
    assert_eq!(
        texts(sessions, id, sponsor).await[0][0].as_deref(),
        Some("2")
    );
    let country = "SELECT nom FROM dn_pays WHERE code = 'l''Est'";
    assert_eq!(
        texts(sessions, id, country).await[0][0].as_deref(),
        Some("Ailleurs")
    );
}

/// Vers `server` depuis SQLite (toutes les lignes, plusieurs lots), puis de `server` vers
/// SQLite (quelques lignes et leurs liées), clés étrangères vérifiées des deux côtés.
async fn check_subset(sessions: &Sessions, server: &str, types: [&str; 3]) {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("source.db");
    subset_source(&file);
    let source = sessions
        .open(&sqlite_config(file.to_str().unwrap()), None)
        .await
        .unwrap()
        .session_id;
    let stop = AtomicBool::new(false);
    // DuckDB réécrit une ligne modifiée, donc la refuse si une autre la désigne : pas de boucle.
    if sessions.provider(server).unwrap() == Provider::Duckdb {
        let sql = "UPDATE dn_clients SET parrain = NULL WHERE id IN (41, 42)";
        sessions.execute(&source, sql, 1).await.unwrap();
    }
    for sql in subset_drops() {
        let _ = sessions.execute(server, &sql, 1).await;
    }
    for sql in subset_ddl(types) {
        sessions.execute(server, &sql, 1).await.unwrap();
    }

    let all = subset_request(&source, "SELECT id FROM dn_clients", true, None);
    let mut last = 0;
    let found = sessions
        .subset_collect(&all, &stop, &mut |n| last = n)
        .await
        .unwrap();
    assert_eq!(found.rows, [2, 1200, 1, 2, 2, 2400, 4800]);
    assert_eq!(last, found.rows.iter().sum::<usize>());
    assert!(found.truncated.is_empty());
    // E-mails reconnus à leur forme.
    assert_eq!(found.detected.len(), 1);
    assert_eq!((found.detected[0].table, found.detected[0].column), (1, 2));

    // Annulée en cours de route : la cible reste vide.
    let write = write_request(&found.id, Some(server), None);
    let error = sessions
        .subset_write(&write, &AtomicBool::new(true), &mut |_| {})
        .await
        .unwrap_err();
    assert_eq!(error.code, ErrorCode::Cancelled);
    assert_eq!(subset_counts(sessions, server).await, [0; 7]);

    let written = sessions
        .subset_write(&write, &stop, &mut |_| {})
        .await
        .unwrap();
    assert_eq!(written.rows, found.rows);
    assert_eq!(subset_counts(sessions, server).await, found.rows);
    check_subset_target(sessions, server, 1200).await;

    // Une seconde fois : refusée en bloc, ou lignes déjà là laissées telles quelles.
    sessions
        .subset_write(&write, &stop, &mut |_| {})
        .await
        .unwrap_err();
    let again = crate::subset::WriteRequest {
        skip_existing: true,
        ..write
    };
    let written = sessions
        .subset_write(&again, &stop, &mut |_| {})
        .await
        .unwrap();
    assert_eq!(written.rows, [0; 7]);
    assert_eq!(written.skipped, found.rows);

    // Du serveur vers SQLite : trois clients, leurs commandes, et ce qu'elles désignent.
    let target_file = dir.path().join("cible.db");
    let db = rusqlite::Connection::open(&target_file).unwrap();
    for sql in subset_ddl(["INTEGER", "TEXT", "DATE"]) {
        db.execute_batch(&sql).unwrap();
    }
    drop(db);
    let target = sessions
        .open(&sqlite_config(target_file.to_str().unwrap()), None)
        .await
        .unwrap()
        .session_id;
    sessions
        .execute(&target, "PRAGMA foreign_keys = ON", 1)
        .await
        .unwrap();
    let few = "SELECT id FROM dn_clients WHERE id = 3";
    let found = sessions
        .subset_collect(&subset_request(server, few, true, None), &stop, &mut |_| {})
        .await
        .unwrap();
    // Client 3, son parrain 2, le parrain de celui-ci : leurs commandes à eux ne suivent pas.
    assert_eq!(found.rows, [2, 3, 1, 2, 2, 2, 4]);
    sessions
        .subset_write(
            &write_request(&found.id, Some(&target), None),
            &stop,
            &mut |_| {},
        )
        .await
        .unwrap();
    assert_eq!(subset_counts(sessions, &target).await, found.rows);
    check_subset_target(sessions, &target, 3).await;

    // Le même extrait dans un script du serveur.
    let script = dir.path().join("extrait.sql");
    let file = write_request(&found.id, None, Some(&script));
    sessions
        .subset_write(&file, &stop, &mut |_| {})
        .await
        .unwrap();
    let text = std::fs::read_to_string(&script).unwrap();
    assert!(
        !text.contains("Vrai") && !text.contains("reel.fr"),
        "{text}"
    );
    assert!(
        text.trim_end().ends_with(";") && text.contains("COMMIT"),
        "{text}"
    );

    for sql in subset_drops() {
        sessions.execute(server, &sql, 1).await.unwrap();
    }
}

#[tokio::test]
async fn extraction_sqlite_et_duckdb() {
    let dir = tempfile::tempdir().unwrap();
    let sessions = Sessions::new();
    let file = dir.path().join("serveur.db");
    rusqlite::Connection::open(&file).unwrap();
    let sqlite = sessions
        .open(&sqlite_config(file.to_str().unwrap()), None)
        .await
        .unwrap()
        .session_id;
    check_subset(&sessions, &sqlite, ["INTEGER", "TEXT", "DATE"]).await;
    let duckdb = sessions
        .open(&duckdb_config(":memory:"), None)
        .await
        .unwrap()
        .session_id;
    check_subset(&sessions, &duckdb, ["INTEGER", "VARCHAR", "DATE"]).await;
}

#[tokio::test]
async fn extraction_limitee_vers_un_fichier() {
    let dir = tempfile::tempdir().unwrap();
    let sessions = Sessions::new();
    let file = dir.path().join("source.db");
    subset_source(&file);
    let source = sessions
        .open(&sqlite_config(file.to_str().unwrap()), None)
        .await
        .unwrap()
        .session_id;
    let stop = AtomicBool::new(false);
    // Sans les lignes liées : le client, son pays, ses parrains.
    let one = "SELECT id FROM dn_clients WHERE id = 3";
    let found = sessions
        .subset_collect(
            &subset_request(&source, one, false, None),
            &stop,
            &mut |_| {},
        )
        .await
        .unwrap();
    assert_eq!(found.rows, [2, 3, 0, 0, 0, 0, 0]);
    // Dix commandes au plus, chacune complète de ce qu'elle désigne ; départ hors limite.
    let many = "SELECT id FROM dn_clients WHERE id <= 40";
    let found = sessions
        .subset_collect(
            &subset_request(&source, many, true, Some(10)),
            &stop,
            &mut |_| {},
        )
        .await
        .unwrap();
    assert_eq!((found.rows[1], found.rows[5], found.rows[6]), (40, 10, 10));
    assert_eq!(found.truncated, [5, 6]);

    let script = dir.path().join("extrait.sql");
    let written = sessions
        .subset_write(
            &write_request(&found.id, None, Some(&script)),
            &stop,
            &mut |_| {},
        )
        .await
        .unwrap();
    assert_eq!(written.rows, found.rows);
    let text = std::fs::read_to_string(&script).unwrap();
    assert!(
        !text.contains("Vrai") && !text.contains("reel.fr"),
        "{text}"
    );
    // Le script se rejoue, clés étrangères vérifiées à chaque instruction.
    let target = rusqlite::Connection::open_in_memory().unwrap();
    target.execute_batch("PRAGMA foreign_keys = ON").unwrap();
    for sql in subset_ddl(["INTEGER", "TEXT", "DATE"]) {
        target.execute_batch(&sql).unwrap();
    }
    target.execute_batch(&text).unwrap();
    let count: i64 = target
        .query_row("SELECT count(*) FROM dn_lignes", [], |r| r.get(0))
        .unwrap();
    assert_eq!(count, 10);
    // Écriture annulée : aucun fichier.
    let other = dir.path().join("annule.sql");
    sessions
        .subset_write(
            &write_request(&found.id, None, Some(&other)),
            &AtomicBool::new(true),
            &mut |_| {},
        )
        .await
        .unwrap_err();
    assert!(!other.exists());
    // Oubliée : plus rien à écrire.
    sessions.subset_forget(&found.id);
    assert_eq!(
        sessions
            .subset_write(
                &write_request(&found.id, None, Some(&other)),
                &stop,
                &mut |_| {},
            )
            .await
            .unwrap_err()
            .code,
        ErrorCode::SessionNotFound
    );
}

/// Connexion masquée : ce que le masquage protège n'est jamais écrit en clair, même sans
/// remplacement choisi, et une clé protégée garde ses liens.
#[tokio::test]
async fn extraction_d_une_connexion_masquee() {
    let dir = tempfile::tempdir().unwrap();
    let sessions = Sessions::new();
    let file = dir.path().join("source.db");
    subset_source(&file);
    let config = ConnectionConfig {
        masking: Some(crate::masking::MaskingConfig {
            enabled: true,
            auto: true,
            rules: vec![crate::masking::MaskRule {
                column: "code".into(),
                method: crate::masking::MaskMethod::Hide,
            }],
        }),
        ..sqlite_config(file.to_str().unwrap())
    };
    let source = sessions.open(&config, None).await.unwrap().session_id;
    let stop = AtomicBool::new(false);
    let few = "SELECT id FROM dn_clients WHERE id <= 4";
    let found = sessions
        .subset_collect(
            &subset_request(&source, few, false, None),
            &stop,
            &mut |_| {},
        )
        .await
        .unwrap();
    assert!(found.detected.iter().all(|d| d.shape.is_none()));
    let script = dir.path().join("extrait.sql");
    let mut request = write_request(&found.id, None, Some(&script));
    for table in &mut request.tables {
        for fake in &mut table.fakes {
            fake.method = None;
        }
    }
    // Code du pays et colonne qui le désigne : le même domaine.
    for (table, column) in [(0, 0), (1, 3)] {
        let fake = &mut request.tables[table].fakes[column];
        fake.unique = true;
        fake.domain = Some(7);
    }
    let written = sessions
        .subset_write(&request, &stop, &mut |_| {})
        .await
        .unwrap();
    for name in ["dn_pays.code", "dn_clients.pays", "dn_clients.email"] {
        assert!(written.protected.iter().any(|p| p == name), "{name}");
    }
    let text = std::fs::read_to_string(&script).unwrap();
    assert!(
        !text.contains("reel.fr") && !text.contains("'FR'"),
        "{text}"
    );
    let target = rusqlite::Connection::open_in_memory().unwrap();
    target.execute_batch("PRAGMA foreign_keys = ON").unwrap();
    for sql in subset_ddl(["INTEGER", "TEXT", "DATE"]) {
        target.execute_batch(&sql).unwrap();
    }
    target.execute_batch(&text).unwrap();
}

#[tokio::test]
async fn postgres_extraction() {
    let Some((config, password)) = postgres_config() else {
        eprintln!("DATANUKI_TEST_PG absent : test PostgreSQL ignoré");
        return;
    };
    let sessions = Sessions::new();
    let id = sessions
        .open(&config, Some(&password))
        .await
        .unwrap()
        .session_id;
    check_subset(&sessions, &id, ["integer", "varchar(60)", "date"]).await;
}

#[tokio::test]
async fn mysql_extraction() {
    let Some((config, password)) = mysql_config() else {
        eprintln!("DATANUKI_TEST_MYSQL absent : test MySQL / MariaDB ignoré");
        return;
    };
    let sessions = Sessions::new();
    let id = sessions
        .open(&config, Some(&password))
        .await
        .unwrap()
        .session_id;
    for sql in [
        "CREATE DATABASE IF NOT EXISTS dn_extraits",
        "USE dn_extraits",
    ] {
        sessions.execute(&id, sql, 1).await.unwrap();
    }
    check_subset(&sessions, &id, ["integer", "varchar(60)", "date"]).await;
    sessions
        .execute(&id, "DROP DATABASE dn_extraits", 1)
        .await
        .unwrap();
}
