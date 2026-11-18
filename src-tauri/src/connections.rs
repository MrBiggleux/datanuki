//! Connexions enregistrées : paramètres dans `connections.json` (dossier de configuration de
//! l'application), mots de passe dans le trousseau du système.

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use datanuki_core::types::ConnectionConfig;
use datanuki_core::{err, Error};
use serde::{Deserialize, Serialize};

use crate::secrets::{password_key, SecretStore};

/// Connexion telle que l'interface la voit : paramètres, et présence d'un mot de passe
/// enregistré (jamais le mot de passe lui-même).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SavedConnection {
    #[serde(flatten)]
    pub config: ConnectionConfig,
    #[serde(default)]
    pub has_password: bool,
}

pub struct ConnectionStore {
    path: PathBuf,
    secrets: Arc<dyn SecretStore>,
    list: Mutex<Vec<SavedConnection>>,
}

impl ConnectionStore {
    pub fn load(path: PathBuf, secrets: Arc<dyn SecretStore>) -> Self {
        let list = std::fs::read_to_string(&path)
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default();
        Self {
            path,
            secrets,
            list: Mutex::new(list),
        }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Vec<SavedConnection>> {
        self.list.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn persist(&self, list: &[SavedConnection]) -> Result<(), Error> {
        if let Some(dir) = self.path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let text = serde_json::to_string_pretty(list).map_err(|e| err!(Io).detail(e))?;
        // Écriture atomique : un fichier temporaire renommé, jamais un fichier à moitié écrit.
        let tmp = self.path.with_extension("json.tmp");
        std::fs::write(&tmp, text)?;
        std::fs::rename(&tmp, &self.path)?;
        Ok(())
    }

    pub fn list(&self) -> Vec<SavedConnection> {
        self.lock().clone()
    }

    pub fn get(&self, id: &str) -> Result<SavedConnection, Error> {
        self.lock()
            .iter()
            .find(|c| c.config.id == id)
            .cloned()
            .ok_or_else(|| err!(SessionNotFound).subject(id))
    }

    /// Ajoute ou remplace une connexion. `password` : `None` inchangé, vide : supprimé.
    pub fn save(
        &self,
        mut config: ConnectionConfig,
        password: Option<String>,
    ) -> Result<SavedConnection, Error> {
        if config.id.is_empty() {
            config.id = uuid::Uuid::new_v4().to_string();
        }
        let key = password_key(&config.id);
        match password.as_deref() {
            Some("") => self.secrets.delete(&key)?,
            Some(value) => self.secrets.set(&key, value)?,
            None => {}
        }
        let mut list = self.lock();
        let has_password = match password {
            Some(value) => !value.is_empty(),
            None => list
                .iter()
                .find(|c| c.config.id == config.id)
                .is_some_and(|c| c.has_password),
        };
        let saved = SavedConnection {
            config,
            has_password,
        };
        match list.iter_mut().find(|c| c.config.id == saved.config.id) {
            Some(existing) => *existing = saved.clone(),
            None => list.push(saved.clone()),
        }
        self.persist(&list)?;
        Ok(saved)
    }

    pub fn delete(&self, id: &str) -> Result<(), Error> {
        self.secrets.delete(&password_key(id))?;
        let mut list = self.lock();
        list.retain(|c| c.config.id != id);
        self.persist(&list)
    }

    /// Mot de passe enregistré d'une connexion.
    pub fn password(&self, id: &str) -> Result<Option<String>, Error> {
        self.secrets.get(&password_key(id))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::secrets::MemoryStore;
    use datanuki_core::types::{Provider, SchemaFilter, SslMode};

    fn config(id: &str) -> ConnectionConfig {
        ConnectionConfig {
            id: id.into(),
            name: "Prod".into(),
            provider: Provider::Postgres,
            host: "db.local".into(),
            port: None,
            database: "shop".into(),
            username: "app".into(),
            file: String::new(),
            ssl: SslMode::Prefer,
            integrated: false,
            color: Some("red".into()),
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
        }
    }

    #[test]
    fn save_load_and_passwords() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("connections.json");
        let secrets = Arc::new(MemoryStore::default());
        let store = ConnectionStore::load(path.clone(), secrets.clone());

        let saved = store.save(config(""), Some("s3cret".into())).unwrap();
        assert!(!saved.config.id.is_empty());
        assert!(saved.has_password);
        assert_eq!(
            store.password(&saved.config.id).unwrap().as_deref(),
            Some("s3cret")
        );
        // Le mot de passe n'est jamais écrit dans le fichier.
        let text = std::fs::read_to_string(&path).unwrap();
        assert!(!text.contains("s3cret"));

        // Mot de passe inchangé à la modification, puis supprimé.
        let id = saved.config.id.clone();
        let mut renamed = saved.config.clone();
        renamed.name = "Production".into();
        assert!(store.save(renamed.clone(), None).unwrap().has_password);
        assert!(
            !store
                .save(renamed, Some(String::new()))
                .unwrap()
                .has_password
        );
        assert_eq!(store.password(&id).unwrap(), None);

        let reloaded = ConnectionStore::load(path, secrets);
        assert_eq!(reloaded.list()[0].config.name, "Production");
        reloaded.delete(&id).unwrap();
        assert!(reloaded.list().is_empty());
    }

    #[test]
    fn schema_filter_kept_and_optional() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("connections.json");
        let secrets = Arc::new(MemoryStore::default());
        // Fichier d'une version précédente : pas de filtre, tous les schémas.
        std::fs::write(
            &path,
            r#"[{"id":"a","name":"Ancienne","provider":"oracle","host":"ora","database":"XE"}]"#,
        )
        .unwrap();
        let store = ConnectionStore::load(path.clone(), secrets.clone());
        assert_eq!(store.list()[0].config.schema_filter, None);

        let mut config = store.list()[0].config.clone();
        config.schema_filter = Some(SchemaFilter {
            current: true,
            names: vec!["RH_COMMUN".into()],
        });
        store.save(config.clone(), None).unwrap();
        let text = std::fs::read_to_string(&path).unwrap();
        assert!(text.contains("\"schemaFilter\""), "{text}");
        let reloaded = ConnectionStore::load(path, secrets);
        assert_eq!(
            reloaded.list()[0].config.schema_filter,
            config.schema_filter
        );
    }
}
