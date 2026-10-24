//! Contrat commun des pilotes : une connexion ouverte sait exécuter une instruction, donner
//! son plan d'exécution et décrire la base (schémas, objets, colonnes, sources).

use std::sync::Arc;

use async_trait::async_trait;

use crate::plan::Plan;
use crate::types::*;
use crate::{drivers, err, Result};

#[async_trait]
pub trait Driver: Send {
    fn provider(&self) -> Provider;
    async fn server_info(&mut self) -> Result<ServerInfo>;

    /// Exécute une instruction (le découpage d'un script est fait par l'interface).
    /// Au plus `max_rows` lignes sont gardées ; `truncated` signale qu'il y en avait plus.
    async fn execute(&mut self, sql: &str, max_rows: usize) -> Result<StatementResult>;

    /// `execute` avec des variables de liaison (VARIABLE de SQL*Plus) : celles que
    /// l'instruction cite sont liées, leurs valeurs relues ensuite (`StatementResult::binds`).
    /// Oracle seulement.
    async fn execute_binds(
        &mut self,
        sql: &str,
        max_rows: usize,
        binds: &[BindVariable],
    ) -> Result<StatementResult> {
        if binds.is_empty() {
            self.execute(sql, max_rows).await
        } else {
            Err(err!(Unsupported))
        }
    }

    /// Plan d'exécution ; avec `analyze`, la requête est réellement exécutée (dans une
    /// transaction annulée ensuite quand la base le permet) pour mesurer temps et lignes.
    async fn explain(&mut self, sql: &str, analyze: bool) -> Result<Plan>;

    async fn schemas(&mut self) -> Result<Vec<SchemaInfo>>;
    /// Objets d'un schéma d'une catégorie (`Provider::categories`).
    async fn objects(&mut self, schema: &str, kind: ObjectKind) -> Result<Vec<DbObject>>;
    async fn columns(&mut self, schema: &str, table: &str) -> Result<Vec<ColumnInfo>>;
    /// Colonnes de toutes les tables et vues d'un schéma, en une requête (diagrammes de
    /// centaines de tables : une requête par table serait bien trop lente).
    async fn schema_columns(&mut self, schema: &str) -> Result<Vec<TableColumnInfo>>;
    /// Index, déclencheurs, clés d'une table.
    async fn table_objects(
        &mut self,
        schema: &str,
        table: &str,
        kind: ObjectKind,
    ) -> Result<Vec<DbObject>>;
    /// Tables et vues d'un schéma avec leurs colonnes (auto-complétion).
    async fn completion(&mut self, schema: &str) -> Result<Vec<TableColumns>>;
    /// Code source ou définition (vue, fonction, procédure, package, déclencheur…).
    async fn source(&mut self, object: &DbObject) -> Result<String>;
    /// Clés étrangères des tables d'un schéma (diagrammes, modèle Entity Framework).
    async fn relations(&mut self, schema: &str) -> Result<Vec<Relation>>;
    /// Index (hors clé primaire), clés étrangères et contraintes CHECK d'une table, pour la
    /// fenêtre de conception.
    async fn table_design(&mut self, schema: &str, table: &str) -> Result<TableDesign>;
    /// Paramètres d'une fonction ou d'une procédure, valeur renvoyée comprise.
    async fn parameters(&mut self, object: &DbObject) -> Result<Vec<RoutineParameter>> {
        Err(err!(Unsupported).subject(&object.name))
    }

    /// Colonnes des lignes renvoyées par une fonction (table) ou une procédure (premier jeu
    /// de résultats), quand la base sait les décrire ; vide sinon (modèle Entity Framework).
    async fn routine_columns(&mut self, _object: &DbObject) -> Result<Vec<ColumnInfo>> {
        Ok(Vec::new())
    }

    /// Annule la requête en cours depuis un autre fil, si le pilote le permet.
    fn canceller(&self) -> Option<Arc<dyn Canceller>> {
        None
    }

    /// Validation automatique de chaque instruction (par défaut), ou manuelle : les
    /// modifications restent dans une transaction jusqu'à `commit` ou `rollback`. Repasser en
    /// automatique ne valide ni n'annule une transaction ouverte (l'interface le demande avant).
    async fn set_auto_commit(&mut self, on: bool) -> Result<()>;
    /// Transaction ouverte : modifications à valider ou annuler.
    async fn in_transaction(&mut self) -> Result<bool>;
    /// Valide la transaction ouverte (sans effet s'il n'y en a pas).
    async fn commit(&mut self) -> Result<()>;
    /// Annule la transaction ouverte (sans effet s'il n'y en a pas).
    async fn rollback(&mut self) -> Result<()>;
}

/// Annulation d'une requête en cours, utilisable pendant que la connexion est occupée.
#[async_trait]
pub trait Canceller: Send + Sync {
    async fn cancel(&self) -> Result<()>;
}

/// Ouvre une connexion. `password` vient du trousseau (ou de la saisie) : jamais stocké ici.
pub async fn connect(config: &ConnectionConfig, password: Option<&str>) -> Result<Box<dyn Driver>> {
    let password = password.unwrap_or_default();
    Ok(match config.provider {
        Provider::Sqlite => Box::new(drivers::sqlite::SqliteDriver::open(config).await?),
        Provider::Postgres => {
            Box::new(drivers::postgres::PostgresDriver::connect(config, password).await?)
        }
        Provider::SqlServer => {
            Box::new(drivers::sqlserver::SqlServerDriver::connect(config, password).await?)
        }
        Provider::Oracle => {
            Box::new(drivers::oracle::OracleDriver::connect(config, password).await?)
        }
        Provider::Mysql | Provider::Mariadb => {
            Box::new(drivers::mysql::MySqlDriver::connect(config, password).await?)
        }
        Provider::Duckdb => Box::new(drivers::duckdb::DuckDbDriver::open(config).await?),
    })
}

/// Premier mot-clé d'une instruction, en minuscules (commentaires et parenthèses ignorés).
pub fn first_keyword(sql: &str) -> String {
    let mut rest = sql.trim_start();
    loop {
        if let Some(stripped) = rest.strip_prefix("--") {
            rest = stripped
                .split_once('\n')
                .map(|(_, r)| r)
                .unwrap_or_default()
                .trim_start();
        } else if let Some(stripped) = rest.strip_prefix("/*") {
            rest = stripped
                .split_once("*/")
                .map(|(_, r)| r)
                .unwrap_or_default()
                .trim_start();
        } else if let Some(stripped) = rest.strip_prefix('(') {
            rest = stripped.trim_start();
        } else {
            break;
        }
    }
    rest.chars()
        .take_while(|c| c.is_alphanumeric() || *c == '_')
        .collect::<String>()
        .to_lowercase()
}

/// Premiers mots d'une instruction, en minuscules (commentaires ignorés).
pub fn leading_words(sql: &str, count: usize) -> Vec<String> {
    let first = first_keyword(sql);
    // Minuscules ASCII : mêmes positions en octets que le texte d'origine.
    let Some(start) = sql
        .to_ascii_lowercase()
        .find(&first)
        .filter(|_| !first.is_empty())
    else {
        return Vec::new();
    };
    sql[start..]
        .split(|c: char| !(c.is_alphanumeric() || c == '_'))
        .filter(|w| !w.is_empty())
        .take(count)
        .map(str::to_lowercase)
        .collect()
}

/// Effet d'une instruction de gestion des transactions : `Some(true)` en ouvre une (BEGIN,
/// START TRANSACTION), `Some(false)` la ferme (COMMIT, END, ROLLBACK sauf vers un point de
/// sauvegarde, ABORT, PREPARE TRANSACTION).
pub fn transaction_keyword(sql: &str) -> Option<bool> {
    let words = leading_words(sql, 3);
    let word = |i: usize| words.get(i).map(String::as_str).unwrap_or_default();
    match word(0) {
        "start" if word(1) == "transaction" => Some(true),
        "begin" if is_begin_transaction(&words) => Some(true),
        "commit" | "end" | "abort" => Some(false),
        "rollback" if word(1) != "to" && word(2) != "to" => Some(false),
        "prepare" if word(1) == "transaction" => Some(false),
        _ => None,
    }
}

/// BEGIN qui ouvre une transaction (PostgreSQL, SQLite, DuckDB, `BEGIN TRAN` de SQL Server),
/// pas un bloc BEGIN … END (T-SQL, PL/SQL).
fn is_begin_transaction(words: &[String]) -> bool {
    matches!(
        words.get(1).map(String::as_str),
        None | Some(
            "tran"
                | "transaction"
                | "work"
                | "isolation"
                | "read"
                | "not"
                | "deferred"
                | "immediate"
                | "exclusive"
                | "distributed"
        )
    )
}

/// Validation manuelle émulée (PostgreSQL, SQL Server, SQLite, DuckDB : pas de transaction
/// implicite) : instruction qui ouvre une transaction si aucune ne l'est, comme psql avec
/// AUTOCOMMIT off. Pas les lectures (SELECT sans verrou, SHOW, EXPLAIN…), ni la gestion des
/// transactions elle-même, ni ce qui ne s'exécute pas dans une transaction (VACUUM, CREATE
/// DATABASE, CREATE INDEX CONCURRENTLY…).
pub fn opens_transaction(sql: &str) -> bool {
    let words = leading_words(sql, 4);
    let word = |i: usize| words.get(i).map(String::as_str).unwrap_or_default();
    let lower = sql.to_lowercase();
    match word(0) {
        "" => false,
        // SELECT … FOR UPDATE (verrous gardés jusqu'à la fin) ou SELECT … INTO (table créée).
        "select" => [
            " for update",
            " for no key update",
            " for share",
            " for key share",
            " into ",
        ]
        .iter()
        .any(|k| lower.contains(k)),
        // EXPLAIN ANALYZE exécute l'instruction.
        "explain" => {
            lower.contains("analyze")
                && ["insert ", "update ", "delete ", "merge "]
                    .iter()
                    .any(|k| lower.contains(k))
        }
        "begin" => !is_begin_transaction(&words),
        "show" | "values" | "table" | "describe" | "desc" | "pragma" | "summarize" | "from"
        | "start" | "commit" | "end" | "rollback" | "abort" | "savepoint" | "release"
        | "prepare" | "set" | "reset" | "use" | "print" | "vacuum" | "checkpoint" | "discard"
        | "reindex" | "cluster" | "load" | "install" | "attach" | "detach" | "backup"
        | "restore" | "dbcc" | "listen" | "unlisten" => false,
        "create" | "drop" => {
            !matches!(word(1), "database" | "tablespace" | "subscription")
                && !(word(1) == "index" && word(2) == "concurrently")
                && !(word(1) == "unique" && word(2) == "index" && word(3) == "concurrently")
        }
        "alter" => !matches!(word(1), "system" | "database"),
        _ => true,
    }
}

/// Instruction qui renvoie (en principe) des lignes.
pub fn returns_rows(sql: &str) -> bool {
    matches!(
        first_keyword(sql).as_str(),
        "select"
            | "with"
            | "values"
            | "table"
            | "show"
            | "pragma"
            | "explain"
            | "exec"
            | "execute"
            | "describe"
            | "desc"
            | "summarize"
            | "from"
    )
}

/// Erreur de session perdue ou de paramètre manquant, avec le nom du paramètre.
pub(crate) fn missing(parameter: &str) -> crate::Error {
    err!(MissingParameter).subject(parameter)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keywords() {
        assert_eq!(
            first_keyword("  -- commentaire\n /* bloc */ SELECT 1"),
            "select"
        );
        assert_eq!(first_keyword("(select 1) union (select 2)"), "select");
        assert_eq!(first_keyword("update t set a = 1"), "update");
        assert!(returns_rows("WITH x AS (SELECT 1) SELECT * FROM x"));
        assert!(!returns_rows("insert into t values (1)"));
    }

    #[test]
    fn transactions() {
        assert_eq!(transaction_keyword("BEGIN"), Some(true));
        assert_eq!(transaction_keyword("begin transaction"), Some(true));
        assert_eq!(transaction_keyword("BEGIN TRAN"), Some(true));
        assert_eq!(
            transaction_keyword("START TRANSACTION READ ONLY"),
            Some(true)
        );
        assert_eq!(transaction_keyword("BEGIN\n  hr.p(1);\nEND;"), None);
        assert_eq!(transaction_keyword("commit"), Some(false));
        assert_eq!(transaction_keyword("ROLLBACK"), Some(false));
        assert_eq!(transaction_keyword("ROLLBACK TO SAVEPOINT a"), None);
        assert_eq!(transaction_keyword("rollback work to a"), None);
        assert_eq!(transaction_keyword("SELECT 1"), None);

        assert!(opens_transaction("UPDATE t SET a = 1"));
        assert!(opens_transaction("-- note\ninsert into t values (1)"));
        assert!(opens_transaction("CREATE TABLE t (a int)"));
        assert!(opens_transaction(
            "WITH x AS (DELETE FROM t RETURNING *) SELECT * FROM x"
        ));
        assert!(opens_transaction("EXEC dbo.p"));
        assert!(opens_transaction("SELECT * FROM t WHERE id = 1 FOR UPDATE"));
        assert!(opens_transaction("BEGIN\n  UPDATE t SET a = 1;\nEND"));
        assert!(!opens_transaction("SELECT * FROM t"));
        assert!(!opens_transaction("BEGIN"));
        assert!(!opens_transaction("COMMIT"));
        assert!(!opens_transaction("SHOW search_path"));
        assert!(!opens_transaction("VACUUM t"));
        assert!(!opens_transaction("CREATE DATABASE d"));
        assert!(!opens_transaction("CREATE INDEX CONCURRENTLY i ON t (a)"));
        assert!(!opens_transaction("EXPLAIN SELECT 1"));
        assert!(opens_transaction("EXPLAIN ANALYZE UPDATE t SET a = 1"));
        assert!(!opens_transaction("EXPLAIN ANALYZE SELECT 1"));
        assert_eq!(
            leading_words("/* x */ Create  Index\tConcurrently i", 3),
            ["create", "index", "concurrently"]
        );
    }
}
