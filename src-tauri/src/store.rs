//! Petits enregistrements rattachés à une connexion (feuilles SQL, diagrammes), rangés dans
//! un fichier JSON du dossier de configuration de l'application, écrit de façon atomique.

use std::path::PathBuf;
use std::sync::Mutex;

use datanuki_core::{err, Error};
use serde::de::DeserializeOwned;
use serde::Serialize;

/// Enregistrement d'un magasin : identifiant attribué à la première sauvegarde, connexion,
/// nom, horodatages en millisecondes.
pub trait Record: Clone + Serialize + DeserializeOwned {
    fn id(&self) -> &str;
    fn set_id(&mut self, id: String);
    fn connection_id(&self) -> &str;
    fn name_mut(&mut self) -> &mut String;
    fn created_at(&self) -> i64;
    fn set_times(&mut self, created_at: i64, updated_at: i64);
    fn updated_at(&self) -> i64;
}

pub struct RecordStore<T: Record> {
    path: PathBuf,
    list: Mutex<Vec<T>>,
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or_default()
}

impl<T: Record> RecordStore<T> {
    pub fn load(path: PathBuf) -> Self {
        let list = std::fs::read_to_string(&path)
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default();
        Self {
            path,
            list: Mutex::new(list),
        }
    }

    /// Magasin qui commence avec `list` (sans fichier encore) ; écrit à la première
    /// modification.
    pub fn with(path: PathBuf, list: Vec<T>) -> Self {
        Self {
            path,
            list: Mutex::new(list),
        }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Vec<T>> {
        self.list.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn persist(&self, list: &[T]) -> Result<(), Error> {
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

    /// Enregistrements d'une connexion (tous si `None`), les plus récents d'abord.
    pub fn list(&self, connection_id: Option<&str>) -> Vec<T> {
        let mut list: Vec<T> = self
            .lock()
            .iter()
            .filter(|r| connection_id.is_none_or(|id| r.connection_id() == id))
            .cloned()
            .collect();
        list.sort_by_key(|r| std::cmp::Reverse(r.updated_at()));
        list
    }

    /// Ajoute ou met à jour un enregistrement ; la date de création d'origine est conservée.
    pub fn save(&self, mut record: T) -> Result<T, Error> {
        let name = record.name_mut().trim().to_string();
        if name.is_empty() {
            return Err(err!(MissingParameter).subject("name"));
        }
        *record.name_mut() = name;
        let now = now_ms();
        let mut list = self.lock();
        match list
            .iter_mut()
            .find(|r| !record.id().is_empty() && r.id() == record.id())
        {
            Some(existing) => {
                record.set_times(existing.created_at(), now);
                *existing = record.clone();
            }
            None => {
                if record.id().is_empty() {
                    record.set_id(uuid::Uuid::new_v4().to_string());
                }
                record.set_times(now, now);
                list.push(record.clone());
            }
        }
        self.persist(&list)?;
        Ok(record)
    }

    /// Reprend des enregistrements tels quels (identifiants et dates gardés) : ajoutés, ou
    /// remplaçant ceux de même identifiant (environnement importé).
    pub fn import(&self, records: Vec<T>) -> Result<usize, Error> {
        let count = records.len();
        if count == 0 {
            return Ok(0);
        }
        let mut list = self.lock();
        for record in records {
            match list.iter_mut().find(|r| r.id() == record.id()) {
                Some(existing) => *existing = record,
                None => list.push(record),
            }
        }
        self.persist(&list)?;
        Ok(count)
    }

    pub fn delete(&self, id: &str) -> Result<(), Error> {
        let mut list = self.lock();
        list.retain(|r| r.id() != id);
        self.persist(&list)
    }

    /// Supprime les enregistrements d'une connexion (connexion supprimée).
    pub fn delete_for_connection(&self, connection_id: &str) -> Result<(), Error> {
        let mut list = self.lock();
        let before = list.len();
        list.retain(|r| r.connection_id() != connection_id);
        if list.len() == before {
            return Ok(());
        }
        self.persist(&list)
    }
}

/// Implémente `Record` pour une structure aux champs `id`, `connection_id`, `name`,
/// `created_at`, `updated_at`.
macro_rules! record {
    ($type:ty) => {
        impl $crate::store::Record for $type {
            fn id(&self) -> &str {
                &self.id
            }
            fn set_id(&mut self, id: String) {
                self.id = id;
            }
            fn connection_id(&self) -> &str {
                &self.connection_id
            }
            fn name_mut(&mut self) -> &mut String {
                &mut self.name
            }
            fn created_at(&self) -> i64 {
                self.created_at
            }
            fn updated_at(&self) -> i64 {
                self.updated_at
            }
            fn set_times(&mut self, created_at: i64, updated_at: i64) {
                self.created_at = created_at;
                self.updated_at = updated_at;
            }
        }
    };
}
pub(crate) use record;
