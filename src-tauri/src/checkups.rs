//! Instantanés du bilan de santé (#110) : résultats d'un bilan gardés par connexion et par
//! schéma dans `checkups.json` (dossier de configuration), pour le comparer au précédent
//! (« depuis la dernière fois »). Les constats n'y portent que des noms, des réglages et des
//! mesures ; le texte des requêtes y arrive sans ses littéraux (`lib/checkup/history.ts`).
//! Jamais de données lues dans les tables.

use std::path::PathBuf;

use datanuki_core::Error;
use serde::{Deserialize, Serialize};

use crate::store::RecordStore;

/// Instantanés gardés au plus par connexion et par schéma : les plus anciens sont oubliés.
pub const MAX_PER_SCHEMA: usize = 30;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CheckupSnapshot {
    #[serde(default)]
    pub id: String,
    pub connection_id: String,
    /// Schéma du bilan (nom de l'enregistrement).
    pub name: String,
    /// Base (`postgres`, `sql-server`…) et version lue, pour situer l'instantané.
    #[serde(default)]
    pub provider: String,
    #[serde(default)]
    pub server_version: String,
    /// Fin du bilan (millisecondes) ; l'instantané peut être mis à jour après (corrections).
    #[serde(default)]
    pub at: i64,
    /// Résultats des contrôles, tels que l'interface les décrit (`SnapshotResult[]`).
    #[serde(default)]
    pub results: serde_json::Value,
    #[serde(default)]
    pub created_at: i64,
    #[serde(default)]
    pub updated_at: i64,
}

crate::store::record!(CheckupSnapshot);

pub struct CheckupStore(RecordStore<CheckupSnapshot>);

impl CheckupStore {
    pub fn load(path: PathBuf) -> Self {
        Self(RecordStore::load(path))
    }

    /// Instantanés d'une connexion, les plus récents (date du bilan) d'abord.
    pub fn list(&self, connection_id: &str) -> Vec<CheckupSnapshot> {
        let mut list = self.0.list(Some(connection_id));
        list.sort_by_key(|s| std::cmp::Reverse(s.at));
        list
    }

    /// Enregistre un instantané (nouveau, ou mis à jour après des corrections), puis oublie les
    /// plus anciens du même schéma au-delà de la limite.
    pub fn save(&self, snapshot: CheckupSnapshot) -> Result<CheckupSnapshot, Error> {
        let saved = self.0.save(snapshot)?;
        for old in self
            .list(&saved.connection_id)
            .iter()
            .filter(|s| s.name == saved.name)
            .skip(MAX_PER_SCHEMA)
        {
            self.0.delete(&old.id)?;
        }
        Ok(saved)
    }

    pub fn delete(&self, id: &str) -> Result<(), Error> {
        self.0.delete(id)
    }

    /// Tous les instantanés, toutes connexions (environnement exporté).
    pub fn all(&self) -> Vec<CheckupSnapshot> {
        self.0.list(None)
    }

    pub fn import(&self, snapshots: Vec<CheckupSnapshot>) -> Result<usize, Error> {
        self.0.import(snapshots)
    }

    pub fn delete_for_connection(&self, connection_id: &str) -> Result<(), Error> {
        self.0.delete_for_connection(connection_id)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn snapshot(connection: &str, schema: &str, at: i64) -> CheckupSnapshot {
        CheckupSnapshot {
            id: String::new(),
            connection_id: connection.into(),
            name: schema.into(),
            provider: "postgres".into(),
            server_version: "PostgreSQL 16.4".into(),
            at,
            results: serde_json::json!([{ "id": "noPrimaryKey", "status": "passed", "findings": [] }]),
            created_at: 0,
            updated_at: 0,
        }
    }

    #[test]
    fn gardes_par_schema_et_bornes() {
        let dir = std::env::temp_dir().join(format!("dn-checkups-{}", uuid::Uuid::new_v4()));
        let path = dir.join("checkups.json");
        let store = CheckupStore::load(path.clone());
        for n in 0..MAX_PER_SCHEMA as i64 + 3 {
            store.save(snapshot("a", "public", 1000 + n)).unwrap();
        }
        store.save(snapshot("a", "audit", 1)).unwrap();
        store.save(snapshot("b", "public", 1)).unwrap();

        let reloaded = CheckupStore::load(path);
        let list = reloaded.list("a");
        assert_eq!(
            list.iter().filter(|s| s.name == "public").count(),
            MAX_PER_SCHEMA
        );
        // Un autre schéma de la même connexion n'est pas compté avec lui.
        assert_eq!(list.iter().filter(|s| s.name == "audit").count(), 1);
        // Les plus récents restent, dans l'ordre des bilans.
        assert_eq!(list[0].at, 1000 + MAX_PER_SCHEMA as i64 + 2);
        assert!(list.windows(2).all(|w| w[0].at >= w[1].at));
        assert_eq!(reloaded.list("b").len(), 1);

        // Mise à jour après des corrections : même identifiant, rien d'ajouté.
        let mut first = list[0].clone();
        first.results = serde_json::json!([]);
        reloaded.save(first.clone()).unwrap();
        assert_eq!(reloaded.list("a").len(), MAX_PER_SCHEMA + 1);
        assert_eq!(reloaded.list("a")[0].results, serde_json::json!([]));

        reloaded.delete_for_connection("a").unwrap();
        assert!(reloaded.list("a").is_empty());
        std::fs::remove_dir_all(dir).ok();
    }
}
