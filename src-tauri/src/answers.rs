//! Historique de l'assistant IA : réponses (erreur expliquée, requête, plan, optimisation)
//! gardées par connexion dans `ai-answers.json` (dossier de configuration), pour les relire
//! sans les redemander. La demande y figure (SQL, plan, message d'erreur), jamais de données
//! lues dans la base.

use std::path::PathBuf;

use datanuki_core::Error;
use serde::{Deserialize, Serialize};

use crate::store::RecordStore;

/// Réponses gardées au plus par connexion : les plus anciennes sont oubliées.
pub const MAX_PER_CONNECTION: usize = 300;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AiAnswer {
    #[serde(default)]
    pub id: String,
    pub connection_id: String,
    /// Titre de la réponse : début de l'instruction concernée.
    pub name: String,
    /// `explain-error`, `explain-query`, `explain-plan` ou `optimize`.
    pub kind: String,
    pub sql: String,
    /// Tâche envoyée au modèle, telle quelle (« Demander à nouveau »).
    #[serde(default)]
    pub task: serde_json::Value,
    pub text: String,
    /// Feuille d'où venait la demande, et son titre à ce moment.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sheet_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sheet_title: Option<String>,
    /// Modèle qui a répondu (« claude-… », « gpt-… »).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(default)]
    pub cancelled: bool,
    #[serde(default)]
    pub created_at: i64,
    #[serde(default)]
    pub updated_at: i64,
}

crate::store::record!(AiAnswer);

pub struct AnswerStore(RecordStore<AiAnswer>);

impl AnswerStore {
    pub fn load(path: PathBuf) -> Self {
        Self(RecordStore::load(path))
    }

    pub fn list(&self, connection_id: &str) -> Vec<AiAnswer> {
        self.0.list(Some(connection_id))
    }

    /// Enregistre une réponse, puis oublie les plus anciennes au-delà de la limite.
    pub fn save(&self, answer: AiAnswer) -> Result<AiAnswer, Error> {
        let connection = answer.connection_id.clone();
        let saved = self.0.save(answer)?;
        for old in self
            .0
            .list(Some(&connection))
            .iter()
            .skip(MAX_PER_CONNECTION)
        {
            self.0.delete(&old.id)?;
        }
        Ok(saved)
    }

    pub fn delete(&self, id: &str) -> Result<(), Error> {
        self.0.delete(id)
    }

    /// Toutes les réponses, toutes connexions (environnement exporté).
    pub fn all(&self) -> Vec<AiAnswer> {
        self.0.list(None)
    }

    pub fn import(&self, answers: Vec<AiAnswer>) -> Result<usize, Error> {
        self.0.import(answers)
    }

    pub fn delete_for_connection(&self, connection_id: &str) -> Result<(), Error> {
        self.0.delete_for_connection(connection_id)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn answer(connection: &str, n: usize) -> AiAnswer {
        AiAnswer {
            id: String::new(),
            connection_id: connection.into(),
            name: format!("SELECT {n}"),
            kind: "explain-query".into(),
            sql: format!("SELECT {n}"),
            task: serde_json::json!({ "kind": "explain-query", "sql": format!("SELECT {n}") }),
            text: "Réponse".into(),
            sheet_id: None,
            sheet_title: None,
            model: None,
            cancelled: false,
            created_at: 0,
            updated_at: 0,
        }
    }

    #[test]
    fn kept_per_connection_and_bounded() {
        let dir = std::env::temp_dir().join(format!("dn-answers-{}", uuid::Uuid::new_v4()));
        let path = dir.join("ai-answers.json");
        let store = AnswerStore::load(path.clone());
        for n in 0..MAX_PER_CONNECTION + 3 {
            store.save(answer("a", n)).unwrap();
        }
        store.save(answer("b", 0)).unwrap();
        let reloaded = AnswerStore::load(path);
        assert_eq!(reloaded.list("a").len(), MAX_PER_CONNECTION);
        assert_eq!(reloaded.list("b").len(), 1);
        // Les plus récentes restent.
        assert!(reloaded
            .list("a")
            .iter()
            .any(|a| a.sql == format!("SELECT {}", MAX_PER_CONNECTION + 2)));
        reloaded.delete_for_connection("a").unwrap();
        assert!(reloaded.list("a").is_empty());
        std::fs::remove_dir_all(dir).ok();
    }
}
