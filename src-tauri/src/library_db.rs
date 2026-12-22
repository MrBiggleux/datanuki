//! Bibliothèque d'équipe dans une base commune : les snippets d'équipe rangés dans une table
//! (`DATANUKI_SNIPPETS` par défaut) d'une connexion enregistrée, au lieu d'un dossier. Pas de
//! Git : une modification est visible de tous aussitôt. Écritures concurrentes : chaque
//! modification vérifie `updated_at` (sinon `Conflict`). Une connexion ouverte par appel,
//! en validation automatique.

use datanuki_core::types::{Provider, StatementResult, Value};
use datanuki_core::{err, Error, ErrorCode};

use crate::library::ID_PREFIX;
use crate::snippets::Snippet;

/// Horodatage en millisecondes (`created_at`, `updated_at`).
pub fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or_default()
}

/// Table par défaut des snippets d'équipe.
pub const DEFAULT_TABLE: &str = "DATANUKI_SNIPPETS";

/// Lignes lues au plus (une bibliothèque, pas une table de données).
pub const MAX_ROWS: usize = 10_000;

/// Colonnes, dans l'ordre de `select_statement` et de `snippet_of`.
const COLUMNS: &str =
    "id, name, folder, provider, description, icon, color, sql_text, created_at, updated_at";

/// Nom de table accepté : `TABLE` ou `SCHEMA.TABLE`, lettres, chiffres, `_`, `$`, `#` (jamais
/// de délimiteur ni d'espace : le nom est écrit tel quel dans les instructions).
pub fn table_name(table: &str) -> Result<String, Error> {
    let table = table.trim();
    let table = if table.is_empty() {
        DEFAULT_TABLE
    } else {
        table
    };
    let parts: Vec<&str> = table.split('.').collect();
    let valid = parts.len() <= 2
        && parts.iter().all(|p| {
            p.starts_with(|c: char| c.is_ascii_alphabetic() || c == '_')
                && p.chars()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '$' | '#'))
        });
    if valid {
        Ok(table.to_string())
    } else {
        Err(err!(MissingParameter).subject(table))
    }
}

/// Création de la table, avec les types de chaque base.
pub fn create_statement(provider: Provider, table: &str) -> Result<String, Error> {
    let (text, long, number) = match provider {
        Provider::Oracle => ("VARCHAR2", "CLOB", "NUMBER(19)"),
        Provider::SqlServer => ("NVARCHAR", "NVARCHAR(MAX)", "BIGINT"),
        Provider::Mysql | Provider::Mariadb => ("VARCHAR", "LONGTEXT", "BIGINT"),
        Provider::Postgres | Provider::Duckdb => ("VARCHAR", "TEXT", "BIGINT"),
        Provider::Sqlite => ("TEXT", "TEXT", "INTEGER"),
        Provider::Salesforce => return Err(err!(Unsupported).subject("salesforce")),
    };
    let sized = |n: u32| {
        if provider == Provider::Sqlite {
            text.to_string()
        } else {
            format!("{text}({n})")
        }
    };
    Ok(format!(
        "CREATE TABLE {table} (\n  id {} PRIMARY KEY,\n  name {} NOT NULL,\n  folder {},\n  provider {},\n  description {},\n  icon {},\n  color {},\n  sql_text {long},\n  created_at {number},\n  updated_at {number},\n  updated_by {}\n)",
        sized(64),
        sized(200),
        sized(400),
        sized(30),
        sized(1000),
        sized(100),
        sized(30),
        sized(128),
    ))
}

pub fn select_statement(table: &str) -> String {
    format!("SELECT {COLUMNS} FROM {table} ORDER BY folder, name")
}

/// Texte d'une valeur dans une instruction, selon la base : apostrophes doublées, `N'…'`
/// pour SQL Server, barres obliques doublées pour MySQL et MariaDB ; `NULL` sans valeur.
fn literal(provider: Provider, value: Option<&str>) -> String {
    let Some(text) = value else {
        return "NULL".into();
    };
    let mut escaped = text.replace('\'', "''");
    if matches!(provider, Provider::Mysql | Provider::Mariadb) {
        escaped = escaped.replace('\\', "\\\\");
    }
    if provider == Provider::SqlServer {
        format!("N'{escaped}'")
    } else {
        format!("'{escaped}'")
    }
}

/// Texte long (le SQL du snippet) : Oracle limite un littéral à 4 000 octets, il est donc
/// découpé en morceaux réunis en CLOB.
fn long_literal(provider: Provider, text: &str) -> String {
    if provider != Provider::Oracle || text.chars().count() <= 1000 {
        return literal(provider, Some(text));
    }
    let chars: Vec<char> = text.chars().collect();
    chars
        .chunks(1000)
        .map(|chunk| {
            let part: String = chunk.iter().collect();
            format!("TO_CLOB({})", literal(provider, Some(&part)))
        })
        .collect::<Vec<_>>()
        .join(" || ")
}

fn provider_name(provider: Option<Provider>) -> Option<String> {
    provider.and_then(|p| match serde_json::to_value(p) {
        Ok(serde_json::Value::String(s)) => Some(s),
        _ => None,
    })
}

/// Champs écrits d'un snippet, dans l'ordre `name … sql_text`.
fn fields(provider: Provider, s: &Snippet) -> [(&'static str, String); 7] {
    let opt = |v: &Option<String>| {
        literal(
            provider,
            v.as_deref().map(str::trim).filter(|v| !v.is_empty()),
        )
    };
    [
        ("name", literal(provider, Some(s.name.trim()))),
        ("folder", opt(&s.folder)),
        (
            "provider",
            literal(provider, provider_name(s.provider).as_deref()),
        ),
        ("description", opt(&s.description)),
        ("icon", opt(&s.icon)),
        ("color", opt(&s.color)),
        ("sql_text", long_literal(provider, &s.sql)),
    ]
}

pub fn insert_statement(
    provider: Provider,
    table: &str,
    id: &str,
    s: &Snippet,
    now: i64,
    user: &str,
) -> String {
    let fields = fields(provider, s);
    let names: Vec<&str> = fields.iter().map(|(n, _)| *n).collect();
    let values: Vec<String> = fields.into_iter().map(|(_, v)| v).collect();
    format!(
        "INSERT INTO {table} (id, {}, created_at, updated_at, updated_by) VALUES ({}, {}, {now}, {now}, {})",
        names.join(", "),
        literal(provider, Some(id)),
        values.join(", "),
        literal(provider, Some(user)),
    )
}

/// Mise à jour seulement si la ligne n'a pas changé depuis sa lecture (`updated_at`).
pub fn update_statement(
    provider: Provider,
    table: &str,
    id: &str,
    s: &Snippet,
    now: i64,
    user: &str,
) -> String {
    let set: Vec<String> = fields(provider, s)
        .into_iter()
        .map(|(n, v)| format!("{n} = {v}"))
        .collect();
    format!(
        "UPDATE {table} SET {}, updated_at = {now}, updated_by = {} WHERE id = {} AND updated_at = {}",
        set.join(", "),
        literal(provider, Some(user)),
        literal(provider, Some(id)),
        s.updated_at,
    )
}

pub fn delete_statement(provider: Provider, table: &str, id: &str) -> String {
    format!(
        "DELETE FROM {table} WHERE id = {}",
        literal(provider, Some(id))
    )
}

fn text(value: &Value) -> Option<String> {
    match value {
        Value::Null => None,
        Value::Text(s) => Some(s.clone()),
        Value::Int(i) => Some(i.to_string()),
        Value::Float(f) => Some(f.to_string()),
        Value::Bool(b) => Some(b.to_string()),
        Value::Bytes(_) | Value::Partial { .. } => None,
    }
}

fn number(value: &Value) -> i64 {
    match value {
        Value::Int(i) => *i,
        Value::Float(f) => *f as i64,
        Value::Text(s) => s.trim().parse().unwrap_or_default(),
        _ => 0,
    }
}

/// Snippets lus par `select_statement` (identifiants préfixés comme ceux d'un dossier).
pub fn snippets_of(result: &StatementResult) -> Vec<Snippet> {
    result
        .rows
        .iter()
        .filter_map(|row| {
            let get = |i: usize| row.get(i).and_then(text).filter(|v| !v.is_empty());
            Some(Snippet {
                id: format!("{ID_PREFIX}{}", get(0)?),
                name: get(1)?,
                folder: get(2),
                provider: get(3).and_then(|p| serde_json::from_value(p.into()).ok()),
                description: get(4),
                icon: get(5),
                color: get(6),
                sql: get(7).unwrap_or_default(),
                connection_id: String::new(),
                created_at: row.get(8).map(number).unwrap_or_default(),
                updated_at: row.get(9).map(number).unwrap_or_default(),
            })
        })
        .collect()
}

/// Ligne modifiée ou supprimée : rien n'a été touché (changée ou supprimée entre-temps).
pub fn check_affected(result: &StatementResult) -> Result<(), Error> {
    match result.affected {
        Some(0) => Err(err!(Conflict)),
        _ => Ok(()),
    }
}

/// Identifiant d'une ligne d'après celui du snippet (`team:<id>`).
pub fn row_id(snippet_id: &str) -> Option<&str> {
    snippet_id
        .strip_prefix(ID_PREFIX)
        .filter(|id| !id.is_empty())
}

/// Erreur d'une lecture : table absente (ou illisible) plutôt qu'une panne de connexion.
pub fn missing_table(error: &Error) -> bool {
    matches!(error.code, ErrorCode::Sql | ErrorCode::ObjectNotFound)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn snippet() -> Snippet {
        Snippet {
            id: String::new(),
            name: "Taille d'une table".into(),
            sql: "SELECT 'a\\b'".into(),
            folder: Some("Oracle/DBA".into()),
            provider: Some(Provider::SqlServer),
            connection_id: String::new(),
            description: None,
            icon: Some("lucide:database".into()),
            color: None,
            created_at: 0,
            updated_at: 1700,
        }
    }

    #[test]
    fn nom_de_table() {
        assert_eq!(table_name("").unwrap(), "DATANUKI_SNIPPETS");
        assert_eq!(table_name(" equipe.snippets ").unwrap(), "equipe.snippets");
        assert!(table_name("a.b.c").is_err());
        assert!(table_name("x; DROP TABLE y").is_err());
        assert!(table_name("\"x\"").is_err());
    }

    #[test]
    fn instructions_par_base() {
        let create = create_statement(Provider::Oracle, "T").unwrap();
        assert!(create.contains("sql_text CLOB") && create.contains("name VARCHAR2(200) NOT NULL"));
        assert!(create_statement(Provider::Sqlite, "T")
            .unwrap()
            .contains("id TEXT PRIMARY KEY"));
        assert!(create_statement(Provider::Salesforce, "T").is_err());

        let s = snippet();
        let insert = insert_statement(Provider::SqlServer, "T", "abc", &s, 5, "sylvain");
        assert!(insert.contains("N'Taille d''une table'"));
        assert!(insert.contains("N'sql-server'"));
        assert!(insert.contains("NULL, N'lucide:database', NULL"));
        assert!(insert.ends_with("5, 5, N'sylvain')"));
        // MySQL : barre oblique doublée.
        let mysql = insert_statement(Provider::Mysql, "T", "abc", &s, 5, "u");
        assert!(mysql.contains("'SELECT ''a\\\\b'''"));

        let update = update_statement(Provider::Postgres, "T", "abc", &s, 9, "u");
        assert!(update.ends_with("WHERE id = 'abc' AND updated_at = 1700"));
        assert!(update.contains("updated_at = 9"));
        assert_eq!(
            delete_statement(Provider::Oracle, "T", "abc"),
            "DELETE FROM T WHERE id = 'abc'"
        );
    }

    #[test]
    fn long_sql_oracle() {
        let long = "x".repeat(2500);
        let text = long_literal(Provider::Oracle, &long);
        assert_eq!(text.matches("TO_CLOB(").count(), 3);
        assert_eq!(long_literal(Provider::Postgres, &long).len(), 2502);
    }

    #[test]
    fn lit_les_lignes() {
        let result = StatementResult {
            rows: vec![
                vec![
                    Value::Text("abc".into()),
                    Value::Text("Doublons".into()),
                    Value::Null,
                    Value::Text("oracle".into()),
                    Value::Null,
                    Value::Null,
                    Value::Text("blue".into()),
                    Value::Text("SELECT 1".into()),
                    Value::Text("12".into()),
                    Value::Int(34),
                ],
                // Sans nom : ignorée.
                vec![Value::Text("x".into()), Value::Null],
            ],
            ..StatementResult::default()
        };
        let list = snippets_of(&result);
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].id, "team:abc");
        assert_eq!(list[0].provider, Some(Provider::Oracle));
        assert_eq!((list[0].created_at, list[0].updated_at), (12, 34));
        assert_eq!(row_id("team:abc"), Some("abc"));
        assert_eq!(row_id("team:"), None);
        assert!(check_affected(&StatementResult {
            affected: Some(0),
            ..StatementResult::default()
        })
        .is_err());
    }
}
