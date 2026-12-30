//! Nouvelle base : fichier SQLite ou DuckDB créé vide, et connexion d'une base voisine sur le
//! même serveur (après un `CREATE DATABASE`, écrit et confirmé dans l'interface).
//!
//! Un fichier qui contient déjà quelque chose n'est jamais remplacé : créer une base ne doit pas
//! pouvoir en effacer une autre.

use std::path::Path;

use crate::drivers::{duckdb, mysql, postgres, sqlite, sqlserver};
use crate::types::{ConnectionConfig, Provider};
use crate::{err, Result};

/// Crée la base vide `path` (SQLite, chiffrée si `password` est donné, ou DuckDB).
pub async fn create_file(provider: Provider, path: &Path, password: Option<&str>) -> Result<()> {
    let path = path.to_path_buf();
    let password = password.map(str::to_string).filter(|p| !p.is_empty());
    tokio::task::spawn_blocking(move || {
        match std::fs::metadata(&path) {
            Ok(meta) if meta.is_dir() || meta.len() > 0 => {
                return Err(err!(FileExists).subject(path.to_string_lossy()));
            }
            // Fichier vide laissé par un sélecteur « Enregistrer sous » : à remplacer.
            Ok(_) => std::fs::remove_file(&path)?,
            Err(_) => {}
        }
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let created = match provider {
            Provider::Sqlite => sqlite::create_file(&path, password.as_deref()),
            Provider::Duckdb => duckdb::create_file(&path),
            _ => Err(err!(MissingParameter).subject("provider")),
        };
        // Échec en cours de route : pas de base à moitié créée.
        if created.is_err() {
            let _ = std::fs::remove_file(&path);
        }
        created
    })
    .await
    .map_err(|e| err!(Task).detail(e))?
}

/// Nom de fichier d'une base rangée par Datanuki : jamais un chemin ni un nom réservé.
pub fn file_name(provider: Provider, name: &str) -> String {
    let clean: String = name
        .trim()
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || matches!(c, '-' | '_' | ' ') {
                c
            } else {
                '_'
            }
        })
        .take(80)
        .collect();
    let stem = if clean.trim().is_empty() {
        "base"
    } else {
        clean.trim()
    };
    let extension = if provider == Provider::Duckdb {
        "duckdb"
    } else {
        "sqlite"
    };
    format!("{stem}.{extension}")
}

/// Connexion à la base `database` du serveur de `config` : mêmes hôte, compte, chiffrement et
/// tunnel ; la chaîne de connexion, s'il y en a une, est réécrite puis relue par le pilote.
pub fn with_database(config: &ConnectionConfig, database: &str) -> Result<ConnectionConfig> {
    let database = database.trim();
    if database.is_empty() {
        return Err(err!(MissingParameter).subject("database"));
    }
    let connection_string = config
        .raw_connection_string()
        .map(|text| string_with_database(config.provider, text, database))
        .transpose()?;
    Ok(ConnectionConfig {
        database: database.to_string(),
        connection_string,
        // Schémas de l'autre base : la nouvelle n'a que ceux de départ.
        schema: None,
        schema_filter: None,
        ..config.clone()
    })
}

fn string_with_database(provider: Provider, text: &str, database: &str) -> Result<String> {
    let invalid = || err!(InvalidConnectionString).subject(database);
    // Dans une chaîne, un nom hors du commun demanderait les échappements de chaque format.
    if !database
        .chars()
        .all(|c| c.is_alphanumeric() || matches!(c, '_' | '-'))
    {
        return Err(invalid());
    }
    let rewritten = match provider {
        Provider::Postgres if text.contains("://") => url(text, database),
        Provider::Postgres => {
            let (at, end) = pair(text, &["dbname"], ' ').unwrap_or((text.len(), text.len()));
            let space = if at == end && !text.ends_with(' ') {
                " "
            } else {
                ""
            };
            format!("{}{space}dbname={database}{}", &text[..at], &text[end..])
        }
        Provider::Mysql | Provider::Mariadb => url(text, database),
        Provider::SqlServer => {
            let jdbc = text.trim_start().to_ascii_lowercase().starts_with("jdbc:");
            let keys: &[&str] = if jdbc {
                &["databasename", "database"]
            } else {
                &["database", "initial catalog"]
            };
            let name = if jdbc { "databaseName" } else { "Database" };
            match pair(text, keys, ';') {
                Some((at, end)) => {
                    format!("{}{name}={database}{}", &text[..at], &text[end..])
                }
                None => format!(
                    "{};{name}={database}",
                    text.trim_end().trim_end_matches(';')
                ),
            }
        }
        _ => return Err(invalid()),
    };
    // Relue par le pilote : c'est bien la nouvelle base qui sera ouverte, jamais l'ancienne.
    let read = match provider {
        Provider::Postgres => postgres::config_from_string(&rewritten)?
            .0
            .get_dbname()
            .map(str::to_string),
        Provider::SqlServer => sqlserver::string_database(&rewritten),
        _ => mysql::url_opts(&rewritten)?.db_name().map(str::to_string),
    };
    if read.as_deref() == Some(database) {
        Ok(rewritten)
    } else {
        Err(invalid())
    }
}

/// `schéma://compte@hôte:port/base?options` : le chemin remplacé, le reste gardé.
fn url(text: &str, database: &str) -> String {
    let start = text.find("://").map_or(0, |i| i + 3);
    let options = text[start..].find('?').map_or(text.len(), |i| start + i);
    let path = text[start..options]
        .find('/')
        .map_or(options, |i| start + i);
    format!("{}/{database}{}", &text[..path], &text[options..])
}

/// Place de la paire `clé=valeur` d'une des clés, valeur comprise (guillemets et accolades lus).
fn pair(text: &str, keys: &[&str], separator: char) -> Option<(usize, usize)> {
    let mut start = 0;
    let mut quote: Option<char> = None;
    let ends = text
        .char_indices()
        .filter_map(|(i, c)| {
            match quote {
                Some(q) if c == q => quote = None,
                Some(_) => {}
                None if matches!(c, '\'' | '"') => quote = Some(c),
                None if c == '{' => quote = Some('}'),
                None if c == separator => return Some(i),
                None => {}
            }
            None
        })
        .collect::<Vec<_>>();
    for end in ends.into_iter().chain([text.len()]) {
        let part = &text[start..end];
        let key = part.split('=').next().unwrap_or("").trim();
        if part.contains('=') && keys.iter().any(|k| key.eq_ignore_ascii_case(k)) {
            let lead = part.len() - part.trim_start().len();
            return Some((start + lead, end));
        }
        start = end + separator.len_utf8();
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::driver;
    use crate::ErrorCode;

    fn config(provider: Provider, string: Option<&str>) -> ConnectionConfig {
        serde_json::from_value(serde_json::json!({
            "id": "a", "name": "Serveur", "provider": provider, "host": "db.local", "port": 5432,
            "database": "ancienne", "username": "app", "file": "", "ssl": "prefer",
            "integrated": false, "color": null, "folder": "Clients", "schema": "vente",
            "connectionString": string,
        }))
        .unwrap()
    }

    #[test]
    fn neighbour_database_of_the_same_server() {
        let made = with_database(&config(Provider::Postgres, None), " nouvelle ").unwrap();
        assert_eq!(made.database, "nouvelle");
        assert_eq!(made.host, "db.local");
        assert_eq!(made.schema, None);
        assert!(with_database(&config(Provider::Postgres, None), "  ").is_err());
    }

    #[test]
    fn connection_strings_follow_the_database() {
        let string = |provider, text: &str| {
            with_database(&config(provider, Some(text)), "neuve")
                .unwrap()
                .connection_string
                .unwrap()
        };
        use Provider::*;
        for (provider, before, after) in [
            (
                Postgres,
                "postgres://app@db.local:5433/ancienne?sslmode=require",
                "postgres://app@db.local:5433/neuve?sslmode=require",
            ),
            (
                Postgres,
                "postgresql://app@db.local",
                "postgresql://app@db.local/neuve",
            ),
            (
                Postgres,
                "host=db.local dbname='la vieille' user=app",
                "host=db.local dbname=neuve user=app",
            ),
            (
                Postgres,
                "host=db.local user=app",
                "host=db.local user=app dbname=neuve",
            ),
            (
                Mysql,
                "mysql://app@db.local:3307/ancienne",
                "mysql://app@db.local:3307/neuve",
            ),
            (
                Mariadb,
                "mariadb://app@db.local/",
                "mariadb://app@db.local/neuve",
            ),
            (
                SqlServer,
                "Server=db.local,1433;Initial Catalog=ancienne;User Id=app;Encrypt=true",
                "Server=db.local,1433;Database=neuve;User Id=app;Encrypt=true",
            ),
            (
                SqlServer,
                "Server=db.local;User Id=app;",
                "Server=db.local;User Id=app;Database=neuve",
            ),
            (
                SqlServer,
                "jdbc:sqlserver://db.local:1433;databaseName=ancienne;user=app",
                "jdbc:sqlserver://db.local:1433;databaseName=neuve;user=app",
            ),
        ] {
            assert_eq!(string(provider, before), after);
        }
        // Un nom à échapper est refusé plutôt que d'ouvrir une autre base.
        let odd = with_database(
            &config(Postgres, Some("host=db.local dbname=a")),
            "x host=ailleurs",
        );
        assert_eq!(odd.unwrap_err().code, ErrorCode::InvalidConnectionString);
    }

    #[test]
    fn file_names_stay_in_their_folder() {
        assert_eq!(
            file_name(Provider::Sqlite, " Ma boutique "),
            "Ma boutique.sqlite"
        );
        assert_eq!(
            file_name(Provider::Duckdb, "../../etc/x"),
            "______etc_x.duckdb"
        );
        assert_eq!(file_name(Provider::Sqlite, "  "), "base.sqlite");
    }

    fn file_config(provider: Provider, path: &Path, encrypted: bool) -> ConnectionConfig {
        ConnectionConfig {
            file: path.to_string_lossy().into_owned(),
            encrypted,
            ..config(provider, None)
        }
    }

    #[tokio::test]
    async fn creates_files_that_open_and_never_replaces_one() {
        let dir = tempfile::tempdir().unwrap();
        for (provider, name, password) in [
            (Provider::Sqlite, "clair.sqlite", None),
            (Provider::Sqlite, "secret.sqlite", Some("ma phrase")),
            (Provider::Duckdb, "local.duckdb", None),
        ] {
            let path = dir.path().join("bases").join(name);
            create_file(provider, &path, password).await.unwrap();
            assert!(std::fs::metadata(&path).unwrap().len() > 0, "{name}");
            let config = ConnectionConfig {
                schema: None,
                ..file_config(provider, &path, password.is_some())
            };
            let mut driver = driver::connect(&config, password).await.unwrap();
            driver
                .execute("CREATE TABLE t (id INTEGER)", 1)
                .await
                .unwrap();
            drop(driver);
            let again = create_file(provider, &path, password).await.unwrap_err();
            assert_eq!(again.code, ErrorCode::FileExists);
            // Refusée, la base existante reste telle quelle.
            let mut driver = driver::connect(&config, password).await.unwrap();
            driver.execute("SELECT id FROM t", 1).await.unwrap();
        }
        // Chiffrée pour de bon : illisible sans sa clé.
        assert!(sqlite::looks_encrypted(
            &dir.path().join("bases/secret.sqlite")
        ));
        assert!(!sqlite::looks_encrypted(
            &dir.path().join("bases/clair.sqlite")
        ));
        // Fichier vide d'un sélecteur : remplacé.
        let empty = dir.path().join("vide.duckdb");
        std::fs::write(&empty, b"").unwrap();
        create_file(Provider::Duckdb, &empty, None).await.unwrap();
        assert!(create_file(Provider::Oracle, &dir.path().join("x"), None)
            .await
            .is_err());
    }
}
