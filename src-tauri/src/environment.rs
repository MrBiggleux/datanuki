//! Environnement transférable (nouvelle machine, réinstallation) : connexions, feuilles,
//! snippets, diagrammes, historique de l'assistant IA, instantanés du bilan de santé et
//! réglages de l'interface, dans un fichier chiffré par un mot de passe (PBKDF2-HMAC-SHA256,
//! 600 000 itérations, sel aléatoire ; AES-256-GCM, authentifié : un mot de passe faux ou un
//! fichier abîmé est refusé). Les mots de passe des connexions et les clés des services IA,
//! lus dans le trousseau, n'y sont qu'à la demande ; à l'import, ils retournent au trousseau.
//! Jamais de données des bases.

use std::collections::BTreeMap;
use std::num::NonZeroU32;

use base64::Engine;
use datanuki_core::{err, Error};
use ring::aead::{Aad, LessSafeKey, Nonce, UnboundKey, AES_256_GCM, NONCE_LEN};
use ring::rand::{SecureRandom, SystemRandom};
use serde::{Deserialize, Serialize};

use crate::answers::AiAnswer;
use crate::checkups::CheckupSnapshot;
use crate::connections::SavedConnection;
use crate::diagrams::Diagram;
use crate::snippets::Snippet;
use crate::worksheets::Worksheet;

/// Format du fichier (enveloppe et contenu).
const FORMAT: &str = "datanuki-environment";
const VERSION: u32 = 1;
/// Itérations de PBKDF2 (recommandation OWASP pour HMAC-SHA256).
pub const ITERATIONS: u32 = 600_000;
const AAD: &[u8] = b"datanuki-environment-v1";

/// Contenu chiffré.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Environment {
    #[serde(default)]
    pub app_version: String,
    /// Date de l'export (millisecondes).
    #[serde(default)]
    pub exported_at: i64,
    #[serde(default)]
    pub connections: Vec<SavedConnection>,
    /// Mots de passe des connexions (identifiant → mot de passe), si demandés.
    #[serde(default)]
    pub passwords: BTreeMap<String, String>,
    /// Secrets des tunnels SSH (identifiant → mot de passe ou phrase de passe), avec les mots de
    /// passe. Absent des environnements exportés avant (et de la démonstration).
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub ssh_secrets: BTreeMap<String, String>,
    /// Clés des services IA (nom au trousseau → clé), si demandées.
    #[serde(default)]
    pub ai_keys: BTreeMap<String, String>,
    #[serde(default)]
    pub worksheets: Vec<Worksheet>,
    #[serde(default)]
    pub snippets: Vec<Snippet>,
    #[serde(default)]
    pub diagrams: Vec<Diagram>,
    #[serde(default)]
    pub answers: Vec<AiAnswer>,
    /// Instantanés du bilan de santé (absents des environnements exportés avant).
    #[serde(default)]
    pub checkups: Vec<CheckupSnapshot>,
    /// Réglages de l'interface (stockage local : thème, disposition, signets…).
    #[serde(default)]
    pub ui: BTreeMap<String, String>,
}

/// Ce que contient un environnement (aperçu avant l'import, bilan de l'export).
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EnvironmentSummary {
    pub app_version: String,
    pub exported_at: i64,
    pub connections: usize,
    pub passwords: usize,
    pub ai_keys: usize,
    pub worksheets: usize,
    pub snippets: usize,
    pub diagrams: usize,
    pub answers: usize,
    pub checkups: usize,
    pub ui: usize,
}

impl Environment {
    pub fn summary(&self) -> EnvironmentSummary {
        EnvironmentSummary {
            app_version: self.app_version.clone(),
            exported_at: self.exported_at,
            connections: self.connections.len(),
            passwords: self.passwords.len(),
            ai_keys: self.ai_keys.len(),
            worksheets: self.worksheets.len(),
            snippets: self.snippets.len(),
            diagrams: self.diagrams.len(),
            answers: self.answers.len(),
            checkups: self.checkups.len(),
            ui: self.ui.len(),
        }
    }
}

/// Enveloppe écrite sur le disque (JSON lisible : rien d'autre que le format en clair).
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Envelope {
    format: String,
    version: u32,
    kdf: String,
    iterations: u32,
    salt: String,
    nonce: String,
    data: String,
}

fn b64() -> base64::engine::GeneralPurpose {
    base64::engine::general_purpose::STANDARD
}

/// Clé AES-256 tirée d'un mot de passe (PBKDF2-HMAC-SHA256) ; servie aussi au partage.
pub(crate) fn key(password: &str, salt: &[u8], iterations: u32) -> Result<LessSafeKey, Error> {
    let iterations = NonZeroU32::new(iterations).ok_or_else(|| err!(WrongPassword))?;
    let mut bytes = [0u8; 32];
    ring::pbkdf2::derive(
        ring::pbkdf2::PBKDF2_HMAC_SHA256,
        iterations,
        salt,
        password.as_bytes(),
        &mut bytes,
    );
    let unbound = UnboundKey::new(&AES_256_GCM, &bytes).map_err(|_| err!(Task))?;
    Ok(LessSafeKey::new(unbound))
}

/// Chiffre un environnement avec `password` (`iterations` : celles de PBKDF2).
pub fn seal(env: &Environment, password: &str, iterations: u32) -> Result<String, Error> {
    if password.is_empty() {
        return Err(err!(MissingParameter).subject("password"));
    }
    let rng = SystemRandom::new();
    let mut salt = [0u8; 16];
    let mut nonce = [0u8; NONCE_LEN];
    rng.fill(&mut salt).map_err(|_| err!(Task))?;
    rng.fill(&mut nonce).map_err(|_| err!(Task))?;
    let mut data = serde_json::to_vec(env).map_err(|e| err!(Export).detail(e))?;
    key(password, &salt, iterations)?
        .seal_in_place_append_tag(
            Nonce::assume_unique_for_key(nonce),
            Aad::from(AAD),
            &mut data,
        )
        .map_err(|_| err!(Task))?;
    let envelope = Envelope {
        format: FORMAT.into(),
        version: VERSION,
        kdf: "pbkdf2-sha256".into(),
        iterations,
        salt: b64().encode(salt),
        nonce: b64().encode(nonce),
        data: b64().encode(data),
    };
    serde_json::to_string_pretty(&envelope).map_err(|e| err!(Export).detail(e))
}

/// Déchiffre un environnement ; mot de passe faux ou fichier abîmé : `WrongPassword`.
pub fn open(text: &str, password: &str) -> Result<Environment, Error> {
    let envelope: Envelope =
        serde_json::from_str(text).map_err(|_| err!(Unsupported).subject(FORMAT))?;
    if envelope.format != FORMAT || envelope.version > VERSION || envelope.kdf != "pbkdf2-sha256" {
        return Err(err!(Unsupported).subject(FORMAT));
    }
    let decode = |s: &str| b64().decode(s).map_err(|_| err!(WrongPassword));
    let salt = decode(&envelope.salt)?;
    let nonce: [u8; NONCE_LEN] = decode(&envelope.nonce)?
        .try_into()
        .map_err(|_| err!(WrongPassword))?;
    let mut data = decode(&envelope.data)?;
    // Garde-fou (comme `share.rs`) : un nombre d'itérations absurde, lu dans le fichier, ne
    // doit pas occuper le processeur pendant des heures.
    if envelope.iterations == 0 || envelope.iterations > 10 * ITERATIONS {
        return Err(err!(Unsupported).subject(FORMAT));
    }
    let plain = key(password, &salt, envelope.iterations)?
        .open_in_place(
            Nonce::assume_unique_for_key(nonce),
            Aad::from(AAD),
            &mut data,
        )
        .map_err(|_| err!(WrongPassword))?;
    serde_json::from_slice(plain).map_err(|e| err!(WrongPassword).detail(e))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Environment {
        Environment {
            app_version: "0.1.0".into(),
            exported_at: 1,
            passwords: BTreeMap::from([("c1".into(), "s3cret".into())]),
            ui: BTreeMap::from([("datanuki.settings".into(), "{\"theme\":\"dark\"}".into())]),
            ..Default::default()
        }
    }

    #[test]
    fn sealed_then_opened() {
        let text = seal(&sample(), "mot de passe", 1_000).unwrap();
        // Rien de lisible en clair : ni le mot de passe d'une connexion, ni les réglages.
        assert!(!text.contains("s3cret") && !text.contains("theme"));
        assert_eq!(open(&text, "mot de passe").unwrap(), sample());
    }

    #[test]
    fn wrong_password_or_damaged_file_refused() {
        let text = seal(&sample(), "bon", 1_000).unwrap();
        assert_eq!(
            open(&text, "mauvais").unwrap_err().code,
            ErrorCode::WrongPassword
        );
        let mut envelope: serde_json::Value = serde_json::from_str(&text).unwrap();
        let data = envelope["data"].as_str().unwrap().to_string();
        let flipped = format!(
            "{}{}",
            if data.starts_with('A') { "B" } else { "A" },
            &data[1..]
        );
        envelope["data"] = flipped.into();
        assert_eq!(
            open(&envelope.to_string(), "bon").unwrap_err().code,
            ErrorCode::WrongPassword
        );
        assert_eq!(open("{}", "bon").unwrap_err().code, ErrorCode::Unsupported);
        assert_eq!(
            seal(&sample(), "", 1_000).unwrap_err().code,
            ErrorCode::MissingParameter
        );
    }

    use datanuki_core::ErrorCode;
}
