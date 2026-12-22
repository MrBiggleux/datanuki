//! Suite d'une lecture limitée (`Sessions::fetch_more`) sur de vrais serveurs : le curseur est
//! lu là où il s'était arrêté, fermé dès qu'il gênerait, et ne change rien à la transaction.

use std::time::Duration;

use super::*;

/// Requête exécutée comme depuis une feuille, limitée à `max_rows` lignes.
async fn paged(sessions: &Sessions, id: &str, sql: &str, max_rows: usize) -> ExecOutcome {
    sessions
        .execute_paged(id, None, sql, max_rows, &[], None)
        .await
        .unwrap()
}

async fn more(sessions: &Sessions, outcome: &ExecOutcome, max_rows: usize) -> Option<MoreRows> {
    sessions
        .fetch_more(outcome.result_id.as_deref().unwrap(), None, max_rows)
        .await
        .unwrap()
}

async fn number(sessions: &Sessions, id: &str, sql: &str) -> String {
    let outcome = sessions.execute(id, sql, 1).await.unwrap();
    outcome.first_rows[0][0].as_text().unwrap()
}

/// `query` renvoie les nombres de 1 à 2 500 dans l'ordre : lus en trois fois, sans trou ni
/// doublon.
async fn check_pages(sessions: &Sessions, id: &str, query: &str) {
    let outcome = paged(sessions, id, query, 1000).await;
    assert_eq!((outcome.row_count, outcome.truncated), (1000, true));
    let result = outcome.result_id.clone().unwrap();
    // Gardé ailleurs (comparaison) : la suite ne le change pas.
    let kept = sessions.retain_result(&result).await.unwrap();
    let next = more(sessions, &outcome, 1000)
        .await
        .expect("curseur ouvert");
    assert_eq!((next.row_count, next.truncated), (2000, true));
    let last = more(sessions, &outcome, usize::MAX)
        .await
        .expect("curseur ouvert");
    assert_eq!((last.row_count, last.truncated), (2500, false));
    let numbers = |id: &str| -> Vec<String> {
        sessions
            .page(id, 0, 5000)
            .unwrap()
            .iter()
            .map(|row| row[0].as_text().unwrap())
            .collect()
    };
    let expected: Vec<String> = (1..=2500).map(|n| n.to_string()).collect();
    assert_eq!(numbers(&result), expected);
    assert_eq!(numbers(&kept), expected[..1000]);
    // Tout est lu : plus de curseur.
    assert!(more(sessions, &outcome, 1000).await.is_none());

    // Exactement la limite, ou moins : rien à garder.
    let whole = paged(sessions, id, query, 2500).await;
    assert_eq!((whole.row_count, whole.truncated), (2500, false));
    assert!(more(sessions, &whole, 1000).await.is_none());
    // Sans `execute_paged`, jamais de curseur.
    let plain = sessions.execute(id, query, 1000).await.unwrap();
    assert!(plain.truncated);
    assert!(more(sessions, &plain, 1000).await.is_none());
}

/// Une modification lancée depuis une autre session de l'application n'attend pas le curseur.
async fn check_locks(sessions: &Sessions, id: &str, other: &str, query: &str, alter: &str) {
    let outcome = paged(sessions, id, query, 1000).await;
    tokio::time::timeout(Duration::from_secs(10), sessions.execute(other, alter, 1))
        .await
        .expect("bloquée par le curseur")
        .unwrap();
    assert!(more(sessions, &outcome, 1000).await.is_none());
}

/// Lecture longue arrêtée : la connexion reste utilisable.
async fn check_cancel(sessions: &Sessions, id: &str, slow: &str, one: &str, after: u64) {
    let run = sessions.execute_paged(id, Some("feuille"), slow, 1000, &[], None);
    let stop = async {
        tokio::time::sleep(Duration::from_millis(after)).await;
        sessions.cancel_run(id, "feuille").await.unwrap();
    };
    let (outcome, ()) = tokio::join!(run, stop);
    let error = outcome.unwrap_err();
    assert_eq!(error.code, ErrorCode::Cancelled, "{:?}", error.detail);
    assert_eq!(number(sessions, id, one).await, "1");
}

#[tokio::test]
async fn postgres_curseurs() {
    let Some((config, password)) = postgres_config() else {
        eprintln!("DATANUKI_TEST_PG absent : test PostgreSQL ignoré");
        return;
    };
    let sessions = Sessions::new();
    let open = |config: ConnectionConfig| {
        let (sessions, password) = (&sessions, password.clone());
        async move {
            let info = sessions.open(&config, Some(&password)).await.unwrap();
            info.session_id
        }
    };
    let id = open(config.clone()).await;
    let run = |sql: &'static str| {
        let (sessions, id) = (&sessions, id.clone());
        async move { sessions.execute(&id, sql, 1000).await.unwrap() }
    };
    run("DROP SCHEMA IF EXISTS dn_curseurs CASCADE").await;
    run("CREATE SCHEMA dn_curseurs").await;
    run("CREATE TABLE dn_curseurs.nombres AS SELECT g AS n, 'client' || g || '@exemple.fr' AS email FROM generate_series(1, 2500) g").await;
    run("CREATE TABLE dn_curseurs.traces (n int)").await;
    run(
        "CREATE FUNCTION dn_curseurs.trace(n int) RETURNS int LANGUAGE sql AS
         'INSERT INTO dn_curseurs.traces VALUES (n) RETURNING n'",
    )
    .await;
    run("ANALYZE dn_curseurs.nombres").await;
    let query = "SELECT n, email FROM dn_curseurs.nombres ORDER BY n -- fin";
    check_pages(&sessions, &id, query).await;
    let other = open(config.clone()).await;
    check_locks(
        &sessions,
        &id,
        &other,
        query,
        "ALTER TABLE dn_curseurs.nombres ADD COLUMN b int",
    )
    .await;
    check_cancel(
        &sessions,
        &id,
        "SELECT count(*) OVER (), a.n FROM dn_curseurs.nombres a, dn_curseurs.nombres b, dn_curseurs.nombres c",
        "SELECT 1",
        500,
    )
    .await;

    // Annulée pendant le calcul du plan (longue liste de jointures), avant l'exécution.
    let joins: Vec<String> = (0..11)
        .map(|i| format!("JOIN dn_curseurs.nombres j{i} ON j{i}.n = a.n"))
        .collect();
    let slow = format!(
        "SELECT count(*) OVER (), a.n FROM dn_curseurs.nombres a {}, dn_curseurs.nombres b, dn_curseurs.nombres c",
        joins.join(" ")
    );
    for after in [2, 5, 10, 20, 30, 40, 60, 90] {
        check_cancel(&sessions, &id, &slow, "SELECT 1", after).await;
    }

    // Une autre instruction ferme la transaction du curseur, sans qu'elle se voie.
    let outcome = paged(&sessions, &id, query, 1000).await;
    assert!(!sessions.in_transaction(&id).await.unwrap());
    assert!(run("SELECT 1").await.row_count == 1);
    assert!(more(&sessions, &outcome, 1000).await.is_none());
    // Résultat libéré : curseur fermé, plus aucun verrou.
    let outcome = paged(&sessions, &id, query, 1000).await;
    sessions.release(outcome.result_id.as_deref().unwrap());
    tokio::time::timeout(Duration::from_secs(5), async {
        while locks_held(&sessions, &other).await > 0 {
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    })
    .await
    .expect("curseur resté ouvert");

    // Fonction qui modifie : exécutée pour toutes les lignes, comme sans curseur.
    let traces = "SELECT dn_curseurs.trace(n) FROM dn_curseurs.nombres";
    let count = "SELECT count(*) FROM dn_curseurs.traces";
    let outcome = paged(&sessions, &id, traces, 1000).await;
    assert_eq!((outcome.row_count, outcome.truncated), (1000, true));
    assert!(more(&sessions, &outcome, 1000).await.is_none());
    assert_eq!(number(&sessions, &id, count).await, "2500");

    // Erreur au milieu des lignes, puis connexion utilisable.
    let outcome = paged(
        &sessions,
        &id,
        "SELECT 1 / (1500 - n) FROM (SELECT n FROM dn_curseurs.nombres ORDER BY n) q",
        1000,
    )
    .await;
    let error = sessions
        .fetch_more(outcome.result_id.as_deref().unwrap(), None, 1000)
        .await
        .unwrap_err();
    assert_eq!(error.code, ErrorCode::Sql);
    assert_eq!(number(&sessions, &id, "SELECT 1").await, "1");

    // Validation manuelle, modifications en attente : le curseur vit dans la transaction de
    // l'utilisateur, à côté des autres instructions.
    sessions.set_auto_commit(&id, false).await.unwrap();
    run("DELETE FROM dn_curseurs.traces WHERE n > 10").await;
    let first = paged(&sessions, &id, query, 1000).await;
    let second = paged(&sessions, &id, query, 500).await;
    assert_eq!(number(&sessions, &id, count).await, "10");
    sessions
        .columns(&id, "dn_curseurs", "nombres")
        .await
        .unwrap();
    assert_eq!(more(&sessions, &first, 1000).await.unwrap().row_count, 2000);
    assert_eq!(more(&sessions, &second, 500).await.unwrap().row_count, 1000);
    assert_eq!(
        more(&sessions, &second, 9000).await.unwrap().row_count,
        2500
    );
    assert!(sessions.in_transaction(&id).await.unwrap());
    let outcome = paged(&sessions, &id, traces, 1000).await;
    assert!(more(&sessions, &outcome, 1000).await.is_none());
    assert_eq!(number(&sessions, &id, count).await, "2510");
    // Curseur disparu avec un point de sauvegarde : la transaction n'est pas annulée.
    run("SAVEPOINT avant").await;
    let outcome = paged(&sessions, &id, query, 1000).await;
    run("ROLLBACK TO SAVEPOINT avant").await;
    assert!(more(&sessions, &outcome, 1000).await.is_none());
    assert_eq!(number(&sessions, &id, count).await, "2510");
    let outcome = paged(&sessions, &id, query, 1000).await;
    sessions.commit(&id).await.unwrap();
    assert!(more(&sessions, &outcome, 1000).await.is_none());
    assert_eq!(number(&sessions, &other, count).await, "2510");
    // Rien en attente : catalogue lu ailleurs, le curseur reste ouvert.
    let outcome = paged(&sessions, &id, query, 1000).await;
    sessions
        .columns(&id, "dn_curseurs", "nombres")
        .await
        .unwrap();
    assert!(!sessions.in_transaction(&id).await.unwrap());
    assert_eq!(
        more(&sessions, &outcome, 1000).await.unwrap().row_count,
        2000
    );

    // Masquage : décidé sur les premières lignes, appliqué à la suite.
    let masked = open(ConnectionConfig {
        masking: Some(crate::masking::MaskingConfig {
            enabled: true,
            auto: true,
            rules: Vec::new(),
        }),
        ..config
    })
    .await;
    let outcome = paged(&sessions, &masked, query, 1000).await;
    assert!(outcome.columns[1].masked);
    more(&sessions, &outcome, 1000).await.unwrap();
    let rows = sessions
        .page(outcome.result_id.as_deref().unwrap(), 0, 2000)
        .unwrap();
    for (i, row) in rows.iter().enumerate() {
        let email = row[1].as_text().unwrap_or_default();
        assert!(!email.contains(&format!("client{}@", i + 1)), "{email}");
    }
    sessions.close(&masked);
    run("DROP SCHEMA dn_curseurs CASCADE").await;
    sessions.commit(&id).await.unwrap();
}

/// Verrous tenus sur la table du test.
async fn locks_held(sessions: &Sessions, id: &str) -> usize {
    number(
        sessions,
        id,
        "SELECT count(*) FROM pg_locks l JOIN pg_class c ON c.oid = l.relation
         WHERE c.relname = 'nombres' AND l.database = (SELECT oid FROM pg_database WHERE datname = current_database())",
    )
    .await
    .parse()
    .unwrap()
}

#[tokio::test]
async fn sqlserver_curseurs() {
    let sessions = Sessions::new();
    let name = "datanuki_curseurs";
    let Some((id, config, password)) = sqlserver::fresh_database(&sessions, name).await else {
        return;
    };
    let run = |sql: &'static str| {
        let (sessions, id) = (&sessions, id.clone());
        async move { sessions.execute(&id, sql, 1000).await.unwrap() }
    };
    run("CREATE TABLE nombres (n int PRIMARY KEY, texte nvarchar(400))").await;
    run("INSERT INTO nombres SELECT TOP (2500) ROW_NUMBER() OVER (ORDER BY (SELECT 1)), REPLICATE(N'x', 400)
         FROM sys.all_objects a CROSS JOIN sys.all_objects b")
    .await;
    let query = "SELECT n, texte FROM nombres ORDER BY n";
    check_pages(&sessions, &id, query).await;
    let other = sessions
        .open(&config, Some(&password))
        .await
        .unwrap()
        .session_id;
    check_locks(
        &sessions,
        &id,
        &other,
        query,
        "ALTER TABLE nombres ADD b int",
    )
    .await;
    check_cancel(
        &sessions,
        &id,
        "SELECT COUNT_BIG(*) FROM nombres a CROSS JOIN nombres b CROSS JOIN nombres c CROSS JOIN nombres d WHERE a.n + b.n = c.n - d.n",
        "SELECT 1",
        500,
    )
    .await;

    let outcome = paged(&sessions, &id, query, 1000).await;
    // Vérifications régulières de l'interface : sans effet sur le curseur.
    assert!(!sessions.in_transaction(&id).await.unwrap());
    sessions.check(&id).await.unwrap();
    assert!(more(&sessions, &outcome, 1000).await.is_some());
    // Une autre instruction prend la connexion.
    assert_eq!(
        number(&sessions, &id, "SELECT COUNT(*) FROM nombres").await,
        "2500"
    );
    assert!(more(&sessions, &outcome, 1000).await.is_none());

    let outcome = paged(
        &sessions,
        &id,
        "SELECT 1 / (1500 - n) FROM nombres ORDER BY n",
        1000,
    )
    .await;
    let error = sessions
        .fetch_more(outcome.result_id.as_deref().unwrap(), None, 1000)
        .await
        .unwrap_err();
    assert_eq!(error.code, ErrorCode::Sql);
    assert_eq!(number(&sessions, &id, "SELECT 1").await, "1");

    // Dans une transaction, avec XACT_ABORT : pas de curseur, rien n'est annulé.
    run("SET XACT_ABORT ON").await;
    sessions.set_auto_commit(&id, false).await.unwrap();
    run("UPDATE nombres SET b = 7 WHERE n = 1").await;
    let outcome = paged(&sessions, &id, query, 1000).await;
    assert_eq!((outcome.row_count, outcome.truncated), (1000, true));
    assert!(more(&sessions, &outcome, 1000).await.is_none());
    assert!(sessions.in_transaction(&id).await.unwrap());
    sessions.commit(&id).await.unwrap();
    assert_eq!(
        number(&sessions, &other, "SELECT b FROM nombres WHERE n = 1").await,
        "7"
    );
    sessions.close(&other);
    sqlserver::drop_test_database(&sessions, &id, name).await;
}

#[tokio::test]
async fn oracle_curseurs() {
    let sessions = Sessions::new();
    let schema = "DNK_CURSEURS";
    let Some(id) = oracle::fresh_schema(&sessions, schema).await else {
        return;
    };
    let run = |sql: &'static str| {
        let (sessions, id) = (&sessions, id.clone());
        async move { sessions.execute(&id, sql, 1000).await.unwrap() }
    };
    run("CREATE TABLE nombres AS SELECT LEVEL AS n, SYSTIMESTAMP AS vu FROM dual CONNECT BY LEVEL <= 2500").await;
    let query = "SELECT n, vu FROM nombres ORDER BY n";
    check_pages(&sessions, &id, query).await;
    check_cancel(
        &sessions,
        &id,
        "SELECT COUNT(*) FROM nombres a, nombres b, nombres c, nombres d WHERE a.n + b.n = c.n - d.n",
        "SELECT 1 FROM dual",
        500,
    )
    .await;

    // Le curseur n'occupe pas la connexion : d'autres instructions, une validation et un autre
    // curseur ne le ferment pas ; il lit toujours les données du départ.
    let outcome = paged(&sessions, &id, query, 1000).await;
    let other = paged(&sessions, &id, query, 10).await;
    run("DELETE FROM nombres WHERE n > 1500").await;
    assert_eq!(
        number(&sessions, &id, "SELECT COUNT(*) FROM nombres").await,
        "1500"
    );
    assert_eq!(more(&sessions, &other, 10).await.unwrap().row_count, 20);
    assert_eq!(
        more(&sessions, &outcome, 5000).await.unwrap().row_count,
        2500
    );
    // Curseurs gardés au plus par connexion : le plus ancien est fermé.
    let mut all = Vec::new();
    for _ in 0..11 {
        all.push(paged(&sessions, &id, query, 10).await);
    }
    assert!(more(&sessions, &other, 10).await.is_none());
    assert!(more(&sessions, &all[10], 10).await.is_some());
    sessions.release(all[10].result_id.as_deref().unwrap());

    let outcome = paged(
        &sessions,
        &id,
        "SELECT 1 / (1400 - ROWNUM) FROM nombres",
        500,
    )
    .await;
    let error = sessions
        .fetch_more(outcome.result_id.as_deref().unwrap(), None, 1000)
        .await
        .unwrap_err();
    assert_eq!(error.code, ErrorCode::Sql);
    oracle::drop_schema(&sessions, &id, schema).await;
}

/// Curseur oublié : fermé par son délai (`Driver::cursor_idle`, 30 s pour SQL Server).
#[tokio::test]
#[ignore = "attend le délai du curseur"]
async fn sqlserver_curseur_oublie() {
    let sessions = Sessions::new();
    let name = "datanuki_oublie";
    let Some((id, ..)) = sqlserver::fresh_database(&sessions, name).await else {
        return;
    };
    let query = "SELECT a.object_id FROM sys.all_columns a CROSS JOIN sys.all_objects b";
    let outcome = paged(&sessions, &id, query, 1000).await;
    tokio::time::sleep(Duration::from_secs(20)).await;
    assert!(more(&sessions, &outcome, 1000).await.is_some());
    // Le délai repart de la dernière lecture.
    tokio::time::sleep(Duration::from_secs(20)).await;
    assert!(more(&sessions, &outcome, 1000).await.is_some());
    tokio::time::sleep(Duration::from_secs(35)).await;
    assert!(more(&sessions, &outcome, 1000).await.is_none());
    sqlserver::drop_test_database(&sessions, &id, name).await;
}
