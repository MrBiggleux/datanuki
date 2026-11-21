//! Mots de passe trouvés par l'import des connexions d'autres outils (déchiffrés par DPAPI,
//! coffre de MySQL Workbench, SQL Developer, DBeaver, `.pgpass`) : gardés ici, dans le
//! moteur, jamais envoyés à l'interface. Elle ne reçoit qu'un jeton opaque
//! (`import-secret:<id>`), qu'elle repasse à `save_connection` à la place du mot de passe ;
//! le moteur le remplace alors par le mot de passe, rangé au trousseau.
//!
//! Le coffre est vidé à la fermeture de la fenêtre d'import (`forget_import_secrets`) ; un
//! jeton expire de lui-même après `TTL`. Un jeton peut servir à plusieurs connexions (même
//! compte sur plusieurs serveurs) : il n'est pas retiré à la première utilisation.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// Préfixe d'un jeton passé à la place d'un mot de passe.
pub const PREFIX: &str = "import-secret:";

/// Durée de vie d'un jeton : le temps de passer en revue les connexions à importer.
pub const TTL: Duration = Duration::from_secs(30 * 60);

#[derive(Default)]
pub struct ImportVault {
    entries: Mutex<HashMap<String, (String, Instant)>>,
}

impl ImportVault {
    /// Garde un mot de passe ; rend le jeton à donner à l'interface.
    pub fn keep(&self, password: String) -> String {
        self.keep_at(password, Instant::now())
    }

    fn keep_at(&self, password: String, now: Instant) -> String {
        let id = uuid::Uuid::new_v4().simple().to_string();
        let mut entries = self.lock();
        entries.retain(|_, (_, at)| now.saturating_duration_since(*at) < TTL);
        entries.insert(id.clone(), (password, now));
        format!("{PREFIX}{id}")
    }

    /// Mot de passe d'un jeton (texte commençant par `PREFIX`) ; `None` s'il est inconnu ou
    /// expiré.
    pub fn resolve(&self, token: &str) -> Option<String> {
        self.resolve_at(token, Instant::now())
    }

    fn resolve_at(&self, token: &str, now: Instant) -> Option<String> {
        let id = token.strip_prefix(PREFIX)?;
        let mut entries = self.lock();
        entries.retain(|_, (_, at)| now.saturating_duration_since(*at) < TTL);
        entries.get(id).map(|(password, _)| password.clone())
    }

    /// Oublie tous les mots de passe (fenêtre d'import fermée).
    pub fn clear(&self) {
        self.lock().clear();
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<String, (String, Instant)>> {
        // Un verrou empoisonné ne garde que des chaînes : la table reste utilisable.
        self.entries
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    #[cfg(test)]
    pub fn len(&self) -> usize {
        self.lock().len()
    }
}

/// Valeurs d'une table JSON `nom → mot de passe` remplacées par des jetons du coffre.
pub fn tokens(
    vault: &ImportVault,
    passwords: serde_json::Map<String, serde_json::Value>,
) -> serde_json::Map<String, serde_json::Value> {
    passwords
        .into_iter()
        .filter_map(|(name, value)| match value {
            serde_json::Value::String(p) if !p.is_empty() => Some((name, vault.keep(p).into())),
            _ => None,
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn jeton_opaque_reutilisable_puis_oublie() {
        let vault = ImportVault::default();
        let token = vault.keep("S3cret!".into());
        assert!(token.starts_with(PREFIX));
        assert!(!token.contains("S3cret"));
        // Même compte sur plusieurs connexions : le jeton sert plusieurs fois.
        assert_eq!(vault.resolve(&token).as_deref(), Some("S3cret!"));
        assert_eq!(vault.resolve(&token).as_deref(), Some("S3cret!"));
        // Texte qui n'est pas un jeton, ou jeton inconnu : rien.
        assert_eq!(vault.resolve("S3cret!"), None);
        assert_eq!(vault.resolve(&format!("{PREFIX}inconnu")), None);
        vault.clear();
        assert_eq!(vault.resolve(&token), None);
    }

    #[test]
    fn jeton_expire() {
        let vault = ImportVault::default();
        let start = Instant::now();
        let token = vault.keep_at("ancien".into(), start);
        assert_eq!(
            vault.resolve_at(&token, start + TTL - Duration::from_secs(1)),
            Some("ancien".into())
        );
        assert_eq!(vault.resolve_at(&token, start + TTL), None);
        // Les entrées expirées sont retirées.
        assert_eq!(vault.len(), 0);
    }

    #[test]
    fn table_de_mots_de_passe_en_jetons() {
        let vault = ImportVault::default();
        let map = serde_json::json!({ "RH": "Secret_RH1", "Vide": "", "Nombre": 3 });
        let out = tokens(&vault, map.as_object().unwrap().clone());
        assert_eq!(out.len(), 1);
        let token = out["RH"].as_str().unwrap();
        assert!(!serde_json::Value::Object(out.clone())
            .to_string()
            .contains("Secret_RH1"));
        assert_eq!(vault.resolve(token).as_deref(), Some("Secret_RH1"));
    }
}
