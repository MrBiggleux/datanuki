//! Feuilles SQL enregistrées : rattachées à la connexion sur laquelle elles ont été créées,
//! rangées dans `worksheets.json` (dossier de configuration de l'application).

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Worksheet {
    /// Vide à la première sauvegarde : un identifiant est attribué.
    #[serde(default)]
    pub id: String,
    pub connection_id: String,
    pub name: String,
    pub sql: String,
    /// Schéma courant au moment de l'enregistrement (rétabli à l'ouverture).
    #[serde(default)]
    pub schema: Option<String>,
    /// Dossier de la liste (« a/b » : dossiers imbriqués) ; `None` : à la racine.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub folder: Option<String>,
    /// Épinglée : en tête de la liste et sur la carte de la connexion (accueil).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub pinned: bool,
    /// Horodatages en millisecondes (création, dernière modification).
    #[serde(default)]
    pub created_at: i64,
    #[serde(default)]
    pub updated_at: i64,
}

crate::store::record!(Worksheet);

pub type WorksheetStore = crate::store::RecordStore<Worksheet>;

#[cfg(test)]
mod tests {
    use super::*;

    fn sheet(connection: &str, name: &str) -> Worksheet {
        Worksheet {
            id: String::new(),
            connection_id: connection.into(),
            name: name.into(),
            sql: "SELECT 1".into(),
            schema: Some("public".into()),
            folder: None,
            pinned: false,
            created_at: 0,
            updated_at: 0,
        }
    }

    #[test]
    fn save_list_update_delete() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("worksheets.json");
        let store = WorksheetStore::load(path.clone());

        let first = store.save(sheet("pg", "  Ventes du mois ")).unwrap();
        assert!(!first.id.is_empty());
        assert_eq!(first.name, "Ventes du mois");
        assert!(first.created_at > 0);
        store.save(sheet("ora", "RH")).unwrap();
        assert_eq!(store.list(Some("pg")).len(), 1);
        assert_eq!(store.list(None).len(), 2);

        // Mise à jour : même identifiant, date de création conservée.
        let mut edited = first.clone();
        edited.sql = "SELECT 2".into();
        let saved = store.save(edited).unwrap();
        assert_eq!(saved.id, first.id);
        assert_eq!(saved.created_at, first.created_at);

        // Relu depuis le disque.
        let reloaded = WorksheetStore::load(path);
        assert_eq!(reloaded.list(Some("pg"))[0].sql, "SELECT 2");
        reloaded.delete_for_connection("pg").unwrap();
        assert_eq!(reloaded.list(None).len(), 1);
        reloaded.delete(&reloaded.list(None)[0].id).unwrap();
        assert!(reloaded.list(None).is_empty());

        assert!(store.save(sheet("pg", "  ")).is_err());
    }
}
