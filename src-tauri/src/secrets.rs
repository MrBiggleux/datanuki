//! Mots de passe des connexions : trousseau du système, avec un cache mémoire pour ne pas le
//! solliciter à chaque ouverture. Rien n'est écrit en clair sur le disque. Android n'a pas de
//! trousseau pour la crate `keyring` (elle y garderait tout en mémoire, sans le dire) : `vault` y
//! chiffre par une clé du Keystore (`Native.kt`).

use std::collections::HashMap;
use std::sync::Mutex;

use datanuki_core::{err, Error};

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
}

fn unavailable(e: impl std::fmt::Display) -> Error {
    err!(Keyring).detail(e)
}

/// Coffre du système.
#[cfg(not(target_os = "android"))]
mod vault {
    use keyring::{Entry, Error, Result};

    const SERVICE: &str = "datanuki";

    pub fn read(key: &str) -> Result<Option<String>> {
        match Entry::new(SERVICE, key)?.get_password() {
            Ok(value) => Ok(Some(value)),
            Err(Error::NoEntry) => Ok(None),
            Err(e) => Err(e),
        }
    }

    pub fn write(key: &str, value: &str) -> Result<()> {
        Entry::new(SERVICE, key)?.set_password(value)
    }

    pub fn remove(key: &str) -> Result<()> {
        match Entry::new(SERVICE, key)?.delete_credential() {
            Ok(()) | Err(Error::NoEntry) => Ok(()),
            Err(e) => Err(e),
        }
    }
}

#[cfg(target_os = "android")]
mod vault {
    use crate::android::call;

    pub fn read(key: &str) -> Result<Option<String>, String> {
        call("secret-get", key, "")
    }

    pub fn write(key: &str, value: &str) -> Result<(), String> {
        call("secret-set", key, value).map(drop)
    }

    pub fn remove(key: &str) -> Result<(), String> {
        call("secret-delete", key, "").map(drop)
    }
}

/// Coffre joignable : une entrée absente n'est pas une erreur, un service absent (Secret Service
/// sous Linux…) en est une. Message du système pour la fenêtre des prérequis.
pub fn probe() -> Result<(), String> {
    vault::read("check:probe")
        .map(drop)
        .map_err(|e| e.to_string())
}

impl SecretStore for KeyringStore {
    fn get(&self, key: &str) -> Result<Option<String>, Error> {
        if let Ok(cache) = self.cache.lock() {
            if let Some(value) = cache.get(key) {
                return Ok(value.clone());
            }
        }
        let value = vault::read(key).map_err(unavailable)?;
        if let Ok(mut cache) = self.cache.lock() {
            cache.insert(key.to_string(), value.clone());
        }
        Ok(value)
    }

    fn set(&self, key: &str, value: &str) -> Result<(), Error> {
        vault::write(key, value).map_err(unavailable)?;
        if let Ok(mut cache) = self.cache.lock() {
            cache.insert(key.to_string(), Some(value.to_string()));
        }
        Ok(())
    }

    fn delete(&self, key: &str) -> Result<(), Error> {
        vault::remove(key).map_err(unavailable)?;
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
