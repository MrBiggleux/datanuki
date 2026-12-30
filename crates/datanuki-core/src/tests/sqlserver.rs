//! SQL Server réel (`DATANUKI_TEST_SQLSERVER`, `hôte:port:base:utilisateur:mot de passe`) :
//! chaque test crée sa base et la supprime.

use super::*;

pub(super) fn sqlserver_config() -> Option<(ConnectionConfig, String)> {
    let spec = std::env::var("DATANUKI_TEST_SQLSERVER").ok()?;
    let parts: Vec<&str> = spec.splitn(5, ':').collect();
    let [host, port, database, user, password] = parts[..] else {
        return None;
    };
    Some((
        ConnectionConfig {
            provider: Provider::SqlServer,
            host: host.into(),
            port: port.parse().ok(),
            database: database.into(),
            username: user.into(),
            ssl: SslMode::Prefer,
            ..sqlite_config("")
        },
        password.into(),
    ))
}

/// Session sur une base neuve, avec la configuration et le mot de passe qui la rouvrent.
pub(super) async fn fresh_database(
    sessions: &Sessions,
    name: &str,
) -> Option<(String, ConnectionConfig, String)> {
    let Some((config, password)) = sqlserver_config() else {
        eprintln!("DATANUKI_TEST_SQLSERVER absent : test SQL Server ignoré");
        return None;
    };
    let admin = sessions
        .open(&config, Some(&password))
        .await
        .unwrap()
        .session_id;
    for sql in [drop_database(name), format!("CREATE DATABASE {name}")] {
        sessions.execute(&admin, &sql, 1).await.unwrap();
    }
    sessions.close(&admin);
    let config = ConnectionConfig {
        database: name.into(),
        ..config
    };
    let info = sessions.open(&config, Some(&password)).await.unwrap();
    assert!(
        info.server.version.starts_with("SQL Server "),
        "{}",
        info.server.version
    );
    assert_eq!(info.server.database, name);
    assert_eq!(info.server.default_schema, "dbo");
    Some((info.session_id, config, password))
}

fn drop_database(name: &str) -> String {
    format!(
        "IF DB_ID('{name}') IS NOT NULL BEGIN \
         ALTER DATABASE {name} SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE {name}; END"
    )
}

pub(super) async fn drop_test_database(sessions: &Sessions, id: &str, name: &str) {
    sessions.close(id);
    let (config, password) = sqlserver_config().unwrap();
    let admin = sessions
        .open(&config, Some(&password))
        .await
        .unwrap()
        .session_id;
    sessions
        .execute(&admin, &drop_database(name), 1)
        .await
        .unwrap();
}

fn text(value: &str) -> Value {
    Value::Text(value.into())
}

#[tokio::test]
async fn sqlserver_end_to_end() {
    let sessions = Sessions::new();
    let Some((id, ..)) = fresh_database(&sessions, "dnk_test").await else {
        return;
    };
    let run = |sql: &'static str| {
        let (sessions, id) = (&sessions, id.clone());
        async move { sessions.execute(&id, sql, 1000).await.unwrap() }
    };
    run("CREATE SCHEMA ventes").await;
    run("CREATE TABLE ventes.clients (
           id int IDENTITY(1,1) CONSTRAINT pk_clients PRIMARY KEY, nom nvarchar(80) NOT NULL,
           ville varchar(40) DEFAULT 'Lyon')")
    .await;
    run("CREATE TABLE ventes.commandes (
           id bigint PRIMARY KEY, client_id int NOT NULL
             CONSTRAINT fk_client REFERENCES ventes.clients (id) ON DELETE CASCADE,
           total decimal(12,3) CONSTRAINT ck_total CHECK (total >= 0), prix money, ratio float,
           payee bit, le datetime2(3), jour date, heure time(0), envoi datetimeoffset(3),
           cle uniqueidentifier, photo varbinary(max), notes nvarchar(max), fiche xml)")
    .await;
    run("CREATE INDEX ix_total ON ventes.commandes (total DESC, client_id)").await;
    let inserted = run("INSERT INTO ventes.clients (nom) VALUES (N'Café Lumière'), (N'Thé')").await;
    assert_eq!(inserted.affected, Some(2));
    run("INSERT INTO ventes.commandes VALUES
           (9007199254740993, 1, 12345.678, 19.99, 0.5, 1, '2026-10-21T08:30:00.250', '2026-10-21',
            '08:30:00', '2026-10-21T10:30:00.500+02:00', 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
            0xCAFE, REPLICATE(CAST(N'é' AS nvarchar(max)), 9000), N'<a>1</a>'),
           (2, 2, 0.004, NULL, NULL, 0, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL)")
    .await;

    // Valeurs et natures des colonnes.
    let outcome = run("SELECT * FROM ventes.commandes ORDER BY id DESC").await;
    let row = &outcome.first_rows[0];
    assert_eq!(row[0], Value::Int(9007199254740993));
    assert_eq!(row[1], Value::Int(1));
    assert_eq!(row[2], text("12345.678"));
    assert_eq!(row[3], Value::Float(19.99));
    assert_eq!(row[4], Value::Float(0.5));
    assert_eq!(row[5], Value::Bool(true));
    assert_eq!(row[6], text("2026-10-21 08:30:00.250"));
    assert_eq!(row[7], text("2026-10-21"));
    assert_eq!(row[8], text("08:30:00"));
    assert_eq!(row[9], text("2026-10-21 10:30:00.500 +02:00"));
    assert_eq!(row[10], text("A0EEBC99-9C0B-4EF8-BB6D-6BB9BD380A11"));
    assert_eq!(row[11], Value::Bytes(vec![0xCA, 0xFE]));
    assert_eq!(row[12].as_text().unwrap().chars().count(), 9000);
    assert_eq!(row[13], text("<a>1</a>"));
    let second = &outcome.first_rows[1];
    assert_eq!(second[2], text("0.004"));
    assert!(second[6..].iter().all(|v| *v == Value::Null), "{second:?}");
    let kinds: Vec<_> = outcome.columns.iter().map(|c| c.kind).collect();
    use ValueKind::*;
    assert_eq!(
        kinds[..13],
        [
            Number, Number, Number, Number, Number, Bool, Date, Date, Date, Date, Text, Binary,
            Text
        ]
    );

    // Erreur du serveur : numéro et ligne ; la connexion reste utilisable.
    let error = sessions
        .execute(&id, "SELECT\n absente FROM ventes.clients", 1)
        .await
        .unwrap_err();
    assert_eq!(error.code, ErrorCode::Sql);
    let detail = error.detail.unwrap();
    assert!(
        detail.contains("Msg 207") && detail.contains("Line 2"),
        "{detail}"
    );
    let error = sessions
        .execute(
            &id,
            "INSERT INTO ventes.commandes (id, client_id, total) VALUES (3, 1, -1)",
            1,
        )
        .await
        .unwrap_err();
    assert!(error.detail.unwrap().contains("ck_total"));

    // Lot de plusieurs jeux de résultats ; limite de lignes par jeu.
    let sets = run("DECLARE @n int = 2; SELECT @n AS n; SELECT nom FROM ventes.clients").await;
    assert_eq!(sets.columns[0].name, "n");
    assert_eq!((sets.more.len(), sets.more[0].row_count), (1, 2));
    let limited = sessions
        .execute(&id, "SELECT nom FROM ventes.clients", 1)
        .await
        .unwrap();
    assert!(limited.truncated && limited.row_count == 1);

    // Plans estimé et réel ; le plan réel d'une modification ne laisse rien.
    let query = "SELECT c.nom, o.total FROM ventes.clients c
                 JOIN ventes.commandes o ON o.client_id = c.id";
    let plan = sessions.explain(&id, query, false).await.unwrap();
    assert!(!plan.analyzed);
    let plan = sessions.explain(&id, query, true).await.unwrap();
    assert!(plan.analyzed);
    assert!(measure(&plan, StatKind::LogicalReads) > 0.0);
    assert!(plan.execution_ms.is_some());
    sessions
        .explain(&id, "DELETE FROM ventes.commandes", true)
        .await
        .unwrap();
    assert_eq!(
        run("SELECT COUNT(*) FROM ventes.commandes")
            .await
            .first_rows[0][0],
        Value::Int(2)
    );

    // Vue, fonctions, procédure, déclencheur, synonyme, séquence.
    run("CREATE VIEW ventes.gros AS SELECT id, total FROM ventes.commandes WHERE total > 100")
        .await;
    run(
        "CREATE FUNCTION ventes.double_total(@x decimal(12,3)) RETURNS decimal(12,3)
           AS BEGIN RETURN @x * 2 END",
    )
    .await;
    run("CREATE FUNCTION ventes.de_client(@id int) RETURNS TABLE
           AS RETURN SELECT id, total FROM ventes.commandes WHERE client_id = @id")
    .await;
    run(
        "CREATE PROCEDURE ventes.resume @id int, @nom nvarchar(80) OUTPUT AS
           BEGIN
             SELECT @nom = nom FROM ventes.clients WHERE id = @id;
             SELECT id, total FROM ventes.commandes WHERE client_id = @id;
           END",
    )
    .await;
    run(
        "CREATE TRIGGER ventes.trg_total ON ventes.commandes AFTER INSERT, UPDATE
           AS SET NOCOUNT ON",
    )
    .await;
    run("CREATE SEQUENCE ventes.suite START WITH 10").await;
    run("CREATE SYNONYM ventes.cl FOR ventes.clients").await;
    run(
        "EXEC sp_addextendedproperty 'MS_Description', N'Clients livrés', 'SCHEMA', 'ventes',
           'TABLE', 'clients'",
    )
    .await;
    let called = run("DECLARE @n nvarchar(80); EXEC ventes.resume 1, @n OUTPUT; SELECT @n").await;
    assert_eq!(called.columns[1].name, "total");
    assert_eq!(called.more[0].first_rows[0][0], text("Café Lumière"));

    // Métadonnées.
    let schemas = sessions.schemas(&id).await.unwrap();
    assert!(schemas.iter().any(|s| s.name == "dbo" && s.is_default));
    assert!(schemas.iter().any(|s| s.name == "ventes" && !s.is_system));
    let names = |kind| {
        let (sessions, id) = (&sessions, id.clone());
        async move {
            sessions
                .objects(&id, "ventes", kind)
                .await
                .unwrap()
                .into_iter()
                .map(|o| o.name)
                .collect::<Vec<_>>()
        }
    };
    assert_eq!(names(ObjectKind::Table).await, ["clients", "commandes"]);
    assert_eq!(names(ObjectKind::View).await, ["gros"]);
    assert_eq!(
        names(ObjectKind::Function).await,
        ["de_client", "double_total"]
    );
    assert_eq!(names(ObjectKind::Procedure).await, ["resume"]);
    assert_eq!(names(ObjectKind::Trigger).await, ["trg_total"]);
    assert_eq!(names(ObjectKind::Sequence).await, ["suite"]);
    assert_eq!(names(ObjectKind::Synonym).await, ["cl"]);
    let clients = DbObject::new("ventes", "clients", ObjectKind::Table);
    assert_eq!(
        sessions.comment(&id, &clients).await.unwrap().as_deref(),
        Some("Clients livrés")
    );
    let columns = sessions.columns(&id, "ventes", "clients").await.unwrap();
    assert!(columns[0].primary_key && columns[0].auto_increment);
    assert_eq!(columns[1].data_type, "nvarchar(80)");
    assert!(!columns[1].nullable && columns[2].nullable);
    assert_eq!(columns[2].default.as_deref(), Some("'Lyon'"));
    let all = sessions.schema_columns(&id, "ventes").await.unwrap();
    assert_eq!(
        all.iter().find(|t| t.table == "clients").unwrap().columns,
        columns
    );
    let design = sessions
        .table_design(&id, "ventes", "commandes")
        .await
        .unwrap();
    let index = design
        .indexes
        .iter()
        .find(|i| i.name == "ix_total")
        .unwrap();
    assert_eq!(index.columns, ["total DESC", "client_id"]);
    assert_eq!(design.foreign_keys[0].ref_table, "clients");
    assert_eq!(design.foreign_keys[0].on_delete, ReferentialAction::Cascade);
    assert_eq!(design.checks[0].name, "ck_total");
    let triggers = sessions
        .table_design_part(&id, "ventes", "commandes", DesignPart::Triggers)
        .await
        .unwrap()
        .triggers;
    assert_eq!(triggers[0].name, "trg_total");
    assert_eq!(triggers[0].events.len(), 2);
    assert!(triggers[0].enabled);
    let relations = sessions.relations(&id, "ventes").await.unwrap();
    assert_eq!(
        (relations.len(), relations[0].name.as_str()),
        (1, "fk_client")
    );
    let others = check_snapshot(&sessions, &id, "ventes").await;
    for name in ["resume", "de_client", "trg_total"] {
        assert!(others.iter().any(|o| o == name), "{name} : {others:?}");
    }
    let resume = DbObject::new("ventes", "resume", ObjectKind::Procedure);
    let source = sessions.source(&id, &resume, None).await.unwrap();
    assert!(
        source.starts_with("CREATE PROCEDURE ventes.resume"),
        "{source}"
    );
    let parameters = sessions.parameters(&id, &resume).await.unwrap();
    assert_eq!(
        parameters
            .iter()
            .map(|p| (p.name.as_str(), p.data_type.as_str(), p.mode))
            .collect::<Vec<_>>(),
        [
            ("@id", "int", ParameterMode::In),
            ("@nom", "nvarchar(80)", ParameterMode::InOut)
        ]
    );
    let returned = sessions.routine_columns(&id, &resume).await.unwrap();
    assert_eq!(
        returned.iter().map(|c| c.name.as_str()).collect::<Vec<_>>(),
        ["id", "total"]
    );
    let dependencies = sessions.dependencies(&id, &clients).await.unwrap();
    for name in ["commandes", "resume", "cl"] {
        assert!(
            dependencies.used_by.iter().any(|d| d.name == name),
            "{name} : {:?}",
            dependencies.used_by
        );
    }
    let stats = sessions
        .table_stats(&id, "ventes", "clients")
        .await
        .unwrap()
        .unwrap();
    assert_eq!(stats.rows, Some(2));
    assert!(!sessions.activity(&id).await.unwrap().sessions.is_empty());
    drop_test_database(&sessions, &id, "dnk_test").await;
}

/// Une session en train de s'ouvrir porte la date 1900-01-01 au serveur : l'activité lue à cet
/// instant ne doit pas échouer (vu en CI, d'autres tests se connectant en même temps).
#[tokio::test]
async fn sqlserver_activite_pendant_des_connexions() {
    let Some((config, password)) = sqlserver_config() else {
        eprintln!("DATANUKI_TEST_SQLSERVER absent : test SQL Server ignoré");
        return;
    };
    let sessions = std::sync::Arc::new(Sessions::new());
    let id = sessions
        .open(&config, Some(&password))
        .await
        .unwrap()
        .session_id;
    let end = std::time::Instant::now() + std::time::Duration::from_secs(4);
    let openers: Vec<_> = (0..6)
        .map(|_| {
            let (s, c, p) = (sessions.clone(), config.clone(), password.clone());
            tokio::spawn(async move {
                while std::time::Instant::now() < end {
                    let opened = s.open(&c, Some(&p)).await.unwrap().session_id;
                    s.close(&opened);
                }
            })
        })
        .collect();
    while std::time::Instant::now() < end {
        assert!(!sessions.activity(&id).await.unwrap().sessions.is_empty());
    }
    for opener in openers {
        opener.await.unwrap();
    }
}

/// Annulation (Attention TDS), exécutions nommées, validation manuelle.
#[tokio::test]
async fn sqlserver_annulation_et_transactions() {
    let sessions = std::sync::Arc::new(Sessions::new());
    let Some((id, ..)) = fresh_database(&sessions, "dnk_transactions").await else {
        return;
    };
    let pause = || tokio::time::sleep(std::time::Duration::from_millis(300));
    let (s, i) = (sessions.clone(), id.clone());
    let slow = tokio::spawn(async move { s.execute(&i, "WAITFOR DELAY '00:00:10'", 1).await });
    pause().await;
    let asked = std::time::Instant::now();
    sessions.cancel(&id).await.unwrap();
    assert_eq!(slow.await.unwrap().unwrap_err().code, ErrorCode::Cancelled);
    assert!(asked.elapsed().as_secs() < 5);
    // Même connexion, encore utilisable.
    sessions
        .execute(&id, "CREATE TABLE t (x int)", 1)
        .await
        .unwrap();

    // Deux feuilles : la seconde n'attend pas la première, et s'annule seule.
    let named = |name: &'static str, sql: &'static str| {
        let (s, i) = (sessions.clone(), id.clone());
        tokio::spawn(async move { s.execute_run(&i, Some(name), sql, 1, &[]).await })
    };
    let first = named("feuille-1", "WAITFOR DELAY '00:00:02'; SELECT 1 AS un");
    pause().await;
    let second = named(
        "feuille-2",
        "SELECT 42 AS reponse; WAITFOR DELAY '00:00:10'",
    );
    pause().await;
    sessions.cancel_run(&id, "feuille-2").await.unwrap();
    assert_eq!(
        second.await.unwrap().unwrap_err().code,
        ErrorCode::Cancelled
    );
    assert!(!first.is_finished(), "la première continue");
    first.await.unwrap().unwrap();

    // Validation manuelle : rien n'est gardé avant COMMIT.
    sessions.set_auto_commit(&id, false).await.unwrap();
    assert!(!sessions.in_transaction(&id).await.unwrap());
    let insert = "INSERT INTO t VALUES (1)";
    sessions.execute(&id, insert, 1).await.unwrap();
    assert!(sessions.in_transaction(&id).await.unwrap());
    sessions.rollback(&id).await.unwrap();
    sessions.execute(&id, insert, 1).await.unwrap();
    sessions.commit(&id).await.unwrap();
    assert!(!sessions.in_transaction(&id).await.unwrap());
    let count = texts(&sessions, &id, "SELECT COUNT(*) FROM t").await;
    assert_eq!(count[0][0].as_deref(), Some("1"));
    sessions.set_auto_commit(&id, true).await.unwrap();
    drop_test_database(&sessions, &id, "dnk_transactions").await;
}

#[tokio::test]
async fn sqlserver_copie() {
    let sessions = Sessions::new();
    let Some((id, ..)) = fresh_database(&sessions, "dnk_copie").await else {
        return;
    };
    let types = [
        "int",
        "nvarchar(100)",
        "decimal(18,2)",
        "datetime2",
        "varbinary(max)",
    ];
    check_copy(&sessions, &id, types).await;

    // Copie depuis SQL Server : lecture en flux, plusieurs lots.
    for sql in [
        "CREATE TABLE source (id int, nom nvarchar(50), prix decimal(12,2),
           envoi datetimeoffset(3), image varbinary(10))",
        "INSERT INTO source SELECT TOP 4500 n, CONCAT(N'l''été ', n), n * 1.5,
           '2026-12-31T10:20:30.250+02:00', 0x00FF
         FROM (SELECT ROW_NUMBER() OVER (ORDER BY (SELECT 1)) AS n
               FROM sys.all_columns a CROSS JOIN sys.all_columns b) q",
    ] {
        sessions.execute(&id, sql, 1).await.unwrap();
    }
    let query = "SELECT id, nom, prix, envoi, image FROM source ORDER BY id";
    let row = copied_to_sqlite(&sessions, &id, query).await;
    assert_eq!(row[0], "4500");
    assert_eq!(row[1].parse::<f64>().unwrap(), 15_190_875.0);
    assert!(
        row[2] == row[3]
            && row[2].starts_with("2026-12-31 10:20:30.25")
            && row[2].ends_with("+02:00"),
        "{row:?}"
    );
    assert_eq!((row[4].as_str(), row[5].as_str()), ("00FF", "l'été 999"));
    drop_test_database(&sessions, &id, "dnk_copie").await;
}

/// Un lot part comme depuis SSMS : objets qui doivent commencer leur lot, tables temporaires
/// gardées d'une instruction à l'autre, transactions écrites dans la feuille.
#[tokio::test]
async fn sqlserver_lots() {
    let sessions = Sessions::new();
    let Some((id, ..)) = fresh_database(&sessions, "dnk_lots").await else {
        return;
    };
    for (sql, affected) in [
        ("CREATE TABLE t (x int)", None),
        ("CREATE OR ALTER VIEW v AS SELECT x FROM t", None),
        ("ALTER VIEW v AS SELECT x + 1 AS y FROM t", None),
        ("CREATE TABLE #tmp (x int)", None),
        ("INSERT INTO #tmp VALUES (1), (2)", Some(2)),
        ("INSERT INTO t SELECT x FROM #tmp", Some(2)),
        ("BEGIN TRANSACTION", None),
        ("UPDATE t SET x = 0", Some(2)),
        ("ROLLBACK", None),
        ("BEGIN TRANSACTION", None),
        ("DELETE FROM t WHERE x = 1", Some(1)),
        ("COMMIT", None),
    ] {
        let outcome = sessions.execute(&id, sql, 10).await.unwrap();
        assert_eq!(outcome.affected, affected, "{sql}");
        assert!(outcome.result_id.is_none(), "{sql}");
    }
    assert_eq!(
        texts(&sessions, &id, "SELECT y FROM v").await,
        [[Some("3".to_string())]]
    );
    assert!(!sessions.in_transaction(&id).await.unwrap());
    // Base changée par USE : gardée par la session.
    sessions.execute(&id, "USE master", 1).await.unwrap();
    assert_eq!(
        texts(&sessions, &id, "SELECT DB_NAME()").await,
        [[Some("master".to_string())]]
    );
    drop_test_database(&sessions, &id, "dnk_lots").await;
}

#[tokio::test]
async fn sqlserver_extraction() {
    let sessions = Sessions::new();
    let Some((id, ..)) = fresh_database(&sessions, "dnk_extrait").await else {
        return;
    };
    check_subset(&sessions, &id, ["int", "nvarchar(60)", "date"]).await;
    drop_test_database(&sessions, &id, "dnk_extrait").await;
}

/// États de l'arborescence : déclencheur, contraintes et index désactivés ou non vérifiés.
#[tokio::test]
async fn sqlserver_etats() {
    let sessions = Sessions::new();
    let Some((id, ..)) = fresh_database(&sessions, "dnk_etats").await else {
        return;
    };
    for sql in [
        "CREATE TABLE t (id int CONSTRAINT pk_t PRIMARY KEY, a int CONSTRAINT ck_a CHECK (a > 0),
           b int CONSTRAINT ck_b CHECK (b > 0), c int CONSTRAINT ck_c CHECK (c > 0))",
        "CREATE TABLE f (t_id int CONSTRAINT fk_t REFERENCES t (id))",
        "CREATE INDEX ix_a ON t (a)",
        "CREATE INDEX ix_b ON t (b)",
        "CREATE TRIGGER tr_ok ON t AFTER INSERT AS SET NOCOUNT ON",
        "CREATE TRIGGER tr_off ON t AFTER INSERT AS SET NOCOUNT ON",
        "DISABLE TRIGGER tr_off ON t",
        "ALTER TABLE t NOCHECK CONSTRAINT ck_a",
        "ALTER TABLE t NOCHECK CONSTRAINT ck_b",
        // Réactivée sans relire les lignes : l'optimiseur ne s'y fie pas.
        "ALTER TABLE t CHECK CONSTRAINT ck_b",
        "ALTER TABLE f NOCHECK CONSTRAINT fk_t",
        "ALTER INDEX ix_a ON t DISABLE",
    ] {
        sessions.execute(&id, sql, 1).await.unwrap();
    }
    use ObjectState::*;
    let off = [state("tr_off", false, &[Disabled])];
    let triggers = sessions.objects(&id, "dbo", ObjectKind::Trigger).await;
    assert_eq!(states_of(triggers.unwrap()), off);
    let children = |table: &'static str, kind| {
        let (sessions, id) = (&sessions, id.clone());
        async move {
            states_of(
                sessions
                    .table_objects(&id, "dbo", table, kind)
                    .await
                    .unwrap(),
            )
        }
    };
    assert_eq!(children("t", ObjectKind::Trigger).await, off);
    assert_eq!(
        children("t", ObjectKind::Constraint).await,
        [
            state("ck_a", false, &[Disabled]),
            state("ck_b", false, &[NotValidated]),
        ]
    );
    assert_eq!(
        children("t", ObjectKind::Index).await,
        [state("ix_a", false, &[Disabled])]
    );
    assert_eq!(
        children("f", ObjectKind::ForeignKey).await,
        [state("fk_t", false, &[Disabled])]
    );
    let all = sessions.table_states(&id, "dbo").await.unwrap();
    assert_eq!(
        (
            all[0].kind,
            all[0].parent.as_deref(),
            all[0].detail.as_deref()
        ),
        (ObjectKind::ForeignKey, Some("f"), Some("→ dbo.t"))
    );
    assert_eq!(all[3].kind, ObjectKind::Index);
    assert_eq!(
        states_of(all),
        [
            state("fk_t", false, &[Disabled]),
            state("ck_a", false, &[Disabled]),
            state("ck_b", false, &[NotValidated]),
            state("ix_a", false, &[Disabled]),
        ]
    );
    drop_test_database(&sessions, &id, "dnk_etats").await;
}
