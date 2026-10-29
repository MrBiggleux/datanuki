//! Snippets : requêtes types rangées par dossier, proposées à toutes les bases, à celles d'un
//! type (`provider`) ou à une seule connexion ; `snippets.json` (dossier de configuration),
//! quelques exemples au premier lancement.

use std::path::PathBuf;

use datanuki_core::types::Provider;
use serde::{Deserialize, Serialize};

use crate::store::RecordStore;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Snippet {
    /// Vide à la première sauvegarde : un identifiant est attribué.
    #[serde(default)]
    pub id: String,
    pub name: String,
    pub sql: String,
    /// Dossier (« a/b » : imbriqués) ; `None` : à la racine.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub folder: Option<String>,
    /// Bases d'un type seulement ; `None` (et sans connexion) : toutes les bases.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub provider: Option<Provider>,
    /// Une seule connexion ; vide : selon `provider`.
    #[serde(default)]
    pub connection_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    /// Icône du panneau : un emoji, ou `lucide:<nom>` ; `None` : les accolades.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
    /// Couleur de l'icône (nom d'une couleur des connexions) ; `None` : celle du thème.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(default)]
    pub created_at: i64,
    #[serde(default)]
    pub updated_at: i64,
}

crate::store::record!(Snippet);

pub type SnippetStore = RecordStore<Snippet>;

/// Magasin des snippets ; sans fichier (premier lancement), les exemples.
pub fn load(path: PathBuf) -> SnippetStore {
    if path.exists() {
        SnippetStore::load(path)
    } else {
        SnippetStore::with(path, examples())
    }
}

fn example(id: &str, name: &str, provider: Option<Provider>, sql: &str) -> Snippet {
    Snippet {
        id: format!("exemple-{id}"),
        name: name.into(),
        sql: sql.into(),
        folder: Some("Exemples".into()),
        provider,
        connection_id: String::new(),
        description: None,
        icon: None,
        color: None,
        created_at: 0,
        updated_at: 0,
    }
}

/// Requêtes types proposées au premier lancement (modifiables, supprimables). `${nom}` :
/// champ à remplir après l'insertion (Tab passe au suivant).
fn examples() -> Vec<Snippet> {
    let mysql_sizes = "SELECT table_name, ROUND((data_length + index_length) / 1024 / 1024, 1) AS mo,\n       table_rows\nFROM information_schema.tables\nWHERE table_schema = DATABASE()\nORDER BY mo DESC";
    vec![
        example(
            "doublons",
            "Doublons d'une colonne",
            None,
            "SELECT ${colonne}, COUNT(*) AS nombre\nFROM ${table}\nGROUP BY ${colonne}\nHAVING COUNT(*) > 1\nORDER BY nombre DESC",
        ),
        example(
            "oracle-tailles",
            "Taille des tables",
            Some(Provider::Oracle),
            "SELECT segment_name, ROUND(SUM(bytes) / 1024 / 1024, 1) AS mo\nFROM user_segments\nWHERE segment_type LIKE 'TABLE%'\nGROUP BY segment_name\nORDER BY mo DESC",
        ),
        example(
            "oracle-invalides",
            "Objets invalides",
            Some(Provider::Oracle),
            "SELECT object_type, object_name, last_ddl_time\nFROM user_objects\nWHERE status = 'INVALID'\nORDER BY object_type, object_name",
        ),
        example(
            "pg-tailles",
            "Taille des tables",
            Some(Provider::Postgres),
            "SELECT relname AS table_name,\n       pg_size_pretty(pg_total_relation_size(relid)) AS taille\nFROM pg_catalog.pg_statio_user_tables\nORDER BY pg_total_relation_size(relid) DESC",
        ),
        example(
            "pg-requetes",
            "Requêtes en cours",
            Some(Provider::Postgres),
            "SELECT pid, now() - query_start AS duree, state, query\nFROM pg_stat_activity\nWHERE state <> 'idle' AND pid <> pg_backend_pid()\nORDER BY duree DESC",
        ),
        example(
            "mssql-tailles",
            "Taille des tables",
            Some(Provider::SqlServer),
            "SELECT s.name AS schema_name, t.name AS table_name, SUM(p.row_count) AS lignes,\n       SUM(p.used_page_count) * 8 / 1024.0 AS mo\nFROM sys.dm_db_partition_stats p\nJOIN sys.tables t ON t.object_id = p.object_id\nJOIN sys.schemas s ON s.schema_id = t.schema_id\nWHERE p.index_id IN (0, 1)\nGROUP BY s.name, t.name\nORDER BY mo DESC",
        ),
        example("mysql-tailles", "Taille des tables", Some(Provider::Mysql), mysql_sizes),
        example("mariadb-tailles", "Taille des tables", Some(Provider::Mariadb), mysql_sizes),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exemples_au_premier_lancement_seulement() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("snippets.json");
        let store = load(path.clone());
        let count = store.list(None).len();
        assert!(count >= 5);
        // Un exemple supprimé ne revient pas : le fichier existe désormais.
        let first = store.list(None)[0].id.clone();
        store.delete(&first).unwrap();
        assert_eq!(load(path.clone()).list(None).len(), count - 1);

        let mut mine = example(
            "x",
            "Mon snippet",
            Some(Provider::Oracle),
            "SELECT 1 FROM dual",
        );
        mine.id = String::new();
        let saved = store.save(mine).unwrap();
        let reloaded = load(path);
        let read = reloaded
            .list(None)
            .into_iter()
            .find(|s| s.id == saved.id)
            .unwrap();
        assert_eq!(read.provider, Some(Provider::Oracle));
        assert_eq!(read.folder.as_deref(), Some("Exemples"));
    }
}
