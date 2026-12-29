//! Mots de passe des connexions : trousseau du système, avec un cache mémoire pour ne pas le
//! solliciter à chaque ouverture. Rien n'est écrit en clair sur le disque.

use std::collections::HashMap;
use std::sync::Mutex;

use datanuki_core::{err, Error};

const SERVICE: &str = "datanuki";

/// Stockage de secrets ; `KeyringStore` en production, `MemoryStore` pour les tests.
pub trait SecretStore: Send + Sync {
    fn get(&self, key: &str) -> Result<Option<String>, Error>;
    fn set(&self, key: &str, value: &str) -> Result<(), Error>;
    fn delete(&self, key: &str) -> Result<(), Error>;
}

pub struct KeyringStore {
    cache: Mutex<HashMap<String, Option<String>>>,
}

impl KeyringStore {
    pub fn new() -> Self {
        Self {
            cache: Mutex::new(HashMap::new()),
        }
    }

    fn entry(key: &str) -> Result<keyring::Entry, Error> {
        keyring::Entry::new(SERVICE, key).map_err(unavailable)
    }
}

fn unavailable(e: keyring::Error) -> Error {
    err!(Keyring).detail(e)
}

impl SecretStore for KeyringStore {
    fn get(&self, key: &str) -> Result<Option<String>, Error> {
        if let Ok(cache) = self.cache.lock() {
            if let Some(value) = cache.get(key) {
                return Ok(value.clone());
            }
        }
        let value = match Self::entry(key)?.get_password() {
            Ok(v) => Some(v),
            Err(keyring::Error::NoEntry) => None,
            Err(e) => return Err(unavailable(e)),
        };
        if let Ok(mut cache) = self.cache.lock() {
            cache.insert(key.to_string(), value.clone());
        }
        Ok(value)
    }

    fn set(&self, key: &str, value: &str) -> Result<(), Error> {
        Self::entry(key)?.set_password(value).map_err(unavailable)?;
        if let Ok(mut cache) = self.cache.lock() {
            cache.insert(key.to_string(), Some(value.to_string()));
        }
        Ok(())
    }

    fn delete(&self, key: &str) -> Result<(), Error> {
        match Self::entry(key)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => {}
            Err(e) => return Err(unavailable(e)),
        }
        if let Ok(mut cache) = self.cache.lock() {
            cache.insert(key.to_string(), None);
        }
        Ok(())
    }
}

/// Stockage en mémoire, pour les tests.
#[cfg(test)]
#[derive(Default)]
pub struct MemoryStore(Mutex<HashMap<String, String>>);

#[cfg(test)]
impl SecretStore for MemoryStore {
    fn get(&self, key: &str) -> Result<Option<String>, Error> {
        Ok(self
            .0
            .lock()
            .map_err(|e| err!(Task).detail(e))?
            .get(key)
            .cloned())
    }
    fn set(&self, key: &str, value: &str) -> Result<(), Error> {
        self.0
            .lock()
            .map_err(|e| err!(Task).detail(e))?
            .insert(key.into(), value.into());
        Ok(())
    }
    fn delete(&self, key: &str) -> Result<(), Error> {
        self.0.lock().map_err(|e| err!(Task).detail(e))?.remove(key);
        Ok(())
    }
}

/// Clé du mot de passe d'une connexion.
pub fn password_key(connection: &str) -> String {
    format!("connection:{connection}:password")
}

/// Clé du trousseau pour la phrase de passe d'une collection d'équipe (`collection.rs`).
pub fn collection_key(collection: &str) -> String {
    format!("collection:{collection}:passphrase")
}

/// Clé du secret SSH d'une connexion (mot de passe SSH ou phrase de passe de sa clé privée).
pub fn ssh_key(connection: &str) -> String {
    format!("connection:{connection}:ssh")
}
