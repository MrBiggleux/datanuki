//! Partage de connexions avec un collègue : leur configuration et, à la demande, leur mot de
//! passe (lu dans le trousseau, jamais envoyé à l'interface), chiffrés par une phrase de
//! passe (PBKDF2-HMAC-SHA256, 600 000 itérations, sel aléatoire ; AES-256-GCM authentifié),
//! avec une date d'expiration chiffrée elle aussi. Le texte produit est compact
//! (base64url du sel, du nonce et du chiffré) pour tenir dans un QR code ; la phrase de passe
//! se transmet par un autre canal. À l'import, les mots de passe retournent au trousseau.
//!
//! Deux formats : `DNK1.` pour une connexion seule, lu aussi par les versions qui ne
//! connaissent que lui ; `DNK2.` pour plusieurs, qu'elles refusent comme un texte inconnu
//! plutôt que d'accuser la phrase de passe.

use base64::Engine;
use datanuki_core::types::ConnectionConfig;
use datanuki_core::{err, Error};
use ring::aead::{Aad, Nonce, NONCE_LEN};
use ring::rand::{SecureRandom, SystemRandom};
use serde::{Deserialize, Serialize};

use crate::environment::{key, ITERATIONS};

/// Préfixe du texte partagé (format et version) et données authentifiées avec lui : une
/// connexion seule, ou plusieurs.
const ONE: (&str, &[u8]) = ("DNK1.", b"datanuki-share-v1");
const MANY: (&str, &[u8]) = ("DNK2.", b"datanuki-share-v2");
const SALT_LEN: usize = 16;
/// Longueur minimale d'une phrase de passe choisie à la main.
pub const MIN_PASSPHRASE: usize = 8;

/// Connexion partagée.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SharedConnection {
    /// Configuration, sans son identifiant (une nouvelle connexion à l'import).
    pub config: ConnectionConfig,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub password: Option<String>,
    /// Identifiant de la connexion chez qui la partage : la même, reçue de nouveau, est reconnue
    /// (absent des partages des versions précédentes, ignoré par elles).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub origin: Option<String>,
}

/// Contenu d'un partage ; chiffré tel quel au format `DNK2`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Shared {
    pub connections: Vec<SharedConnection>,
    /// Date du partage (millisecondes depuis 1970).
    pub shared_at: i64,
    /// Fin de validité (millisecondes), `None` : sans limite.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expires_at: Option<i64>,
}

/// Contenu chiffré au format `DNK1` : la connexion à la racine.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SharedOne {
    #[serde(flatten)]
    connection: SharedConnection,
    shared_at: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    expires_at: Option<i64>,
}

/// Connexion montrée avant l'import : jamais le mot de passe lui-même.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewConnection {
    pub config: ConnectionConfig,
    pub has_password: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub origin: Option<String>,
}

/// Aperçu montré avant l'import.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SharePreview {
    pub connections: Vec<PreviewConnection>,
    pub shared_at: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expires_at: Option<i64>,
}

/// Connexion choisie à l'import : son rang dans le partage, et le nom qu'elle prendra, ou la
/// connexion du poste qu'elle met à jour (`replace`, son nom ne change pas).
#[derive(Debug, Clone, Deserialize)]
pub struct SharePick {
    pub index: usize,
    pub name: String,
    #[serde(default)]
    pub replace: Option<String>,
}

impl Shared {
    pub fn preview(&self) -> SharePreview {
        SharePreview {
            connections: self
                .connections
                .iter()
                .map(|c| PreviewConnection {
                    config: c.config.clone(),
                    origin: c.origin.clone(),
                    has_password: c.password.as_deref().is_some_and(|p| !p.is_empty()),
                })
                .collect(),
            shared_at: self.shared_at,
            expires_at: self.expires_at,
        }
    }

    /// Connexions choisies, renommées et sans identifiant : prêtes à être enregistrées.
    pub fn pick(self, picks: &[SharePick]) -> Result<Vec<SharedConnection>, Error> {
        if picks.is_empty() {
            return Err(err!(MissingParameter).subject("connections"));
        }
        picks
            .iter()
            .map(|pick| {
                let mut chosen = self
                    .connections
                    .get(pick.index)
                    .cloned()
                    .ok_or_else(|| err!(MissingParameter).subject("connections"))?;
                chosen.config.id = String::new();
                let name = pick.name.trim();
                if !name.is_empty() {
                    chosen.config.name = name.to_string();
                }
                Ok(chosen)
            })
            .collect()
    }

    /// Format du partage, et contenu à chiffrer.
    fn encode(&self) -> Result<(&'static str, &'static [u8], Vec<u8>), Error> {
        let (format, data) = match self.connections.as_slice() {
            [] => return Err(err!(MissingParameter).subject("connections")),
            [connection] => (
                ONE,
                serde_json::to_vec(&SharedOne {
                    connection: connection.clone(),
                    shared_at: self.shared_at,
                    expires_at: self.expires_at,
                }),
            ),
            _ => (MANY, serde_json::to_vec(self)),
        };
        Ok((
            format.0,
            format.1,
            data.map_err(|e| err!(Export).detail(e))?,
        ))
    }
}

impl From<SharedOne> for Shared {
    fn from(one: SharedOne) -> Self {
        Shared {
            connections: vec![one.connection],
            shared_at: one.shared_at,
            expires_at: one.expires_at,
        }
    }
}

fn b64() -> base64::engine::GeneralPurpose {
    base64::engine::general_purpose::URL_SAFE_NO_PAD
}

/// Chiffre un partage avec `passphrase` (`iterations` : celles de PBKDF2).
pub fn seal(shared: &Shared, passphrase: &str, iterations: u32) -> Result<String, Error> {
    if passphrase.chars().count() < MIN_PASSPHRASE {
        return Err(err!(MissingParameter).subject("passphrase"));
    }
    let rng = SystemRandom::new();
    let mut salt = [0u8; SALT_LEN];
    let mut nonce = [0u8; NONCE_LEN];
    rng.fill(&mut salt).map_err(|_| err!(Task))?;
    rng.fill(&mut nonce).map_err(|_| err!(Task))?;
    let (prefix, aad, mut data) = shared.encode()?;
    key(passphrase, &salt, iterations)?
        .seal_in_place_append_tag(
            Nonce::assume_unique_for_key(nonce),
            Aad::from(aad),
            &mut data,
        )
        .map_err(|_| err!(Task))?;
    let mut bytes = Vec::with_capacity(SALT_LEN + NONCE_LEN + data.len() + 4);
    bytes.extend_from_slice(&iterations.to_be_bytes());
    bytes.extend_from_slice(&salt);
    bytes.extend_from_slice(&nonce);
    bytes.extend_from_slice(&data);
    Ok(format!("{prefix}{}", b64().encode(bytes)))
}

/// Déchiffre un partage (texte collé, espaces et retours à la ligne ignorés) ; phrase fausse
/// ou texte abîmé : `WrongPassword` ; pas un partage : `Unsupported` ; expiré à `now` :
/// `ShareExpired`.
pub fn open(text: &str, passphrase: &str, now: i64) -> Result<Shared, Error> {
    let compact: String = text.chars().filter(|c| !c.is_whitespace()).collect();
    let (body, aad) = [ONE, MANY]
        .iter()
        .find_map(|(prefix, aad)| Some((compact.strip_prefix(prefix)?, *aad)))
        .ok_or_else(|| err!(Unsupported).subject("DNK1"))?;
    let bytes = b64()
        .decode(body)
        .map_err(|_| err!(Unsupported).subject("DNK1"))?;
    if bytes.len() < 4 + SALT_LEN + NONCE_LEN + 16 {
        return Err(err!(Unsupported).subject("DNK1"));
    }
    let iterations = u32::from_be_bytes(bytes[..4].try_into().expect("4 octets"));
    // Garde-fou : une valeur absurde ne doit pas bloquer l'application.
    if iterations == 0 || iterations > 10 * ITERATIONS {
        return Err(err!(Unsupported).subject("DNK1"));
    }
    let salt = &bytes[4..4 + SALT_LEN];
    let nonce: [u8; NONCE_LEN] = bytes[4 + SALT_LEN..4 + SALT_LEN + NONCE_LEN]
        .try_into()
        .expect("nonce");
    let mut data = bytes[4 + SALT_LEN + NONCE_LEN..].to_vec();
    let plain = key(passphrase, salt, iterations)?
        .open_in_place(
            Nonce::assume_unique_for_key(nonce),
            Aad::from(aad),
            &mut data,
        )
        .map_err(|_| err!(WrongPassword))?;
    let shared = if aad == ONE.1 {
        serde_json::from_slice::<SharedOne>(plain).map(Shared::from)
    } else {
        serde_json::from_slice::<Shared>(plain)
    }
    .map_err(|e| err!(WrongPassword).detail(e))?;
    if shared.expires_at.is_some_and(|end| end < now) {
        return Err(err!(ShareExpired));
    }
    Ok(shared)
}

#[cfg(test)]
mod tests {
    use super::*;
    use datanuki_core::types::Provider;
    use datanuki_core::ErrorCode;

    fn connection(name: &str, password: Option<&str>) -> SharedConnection {
        let config: ConnectionConfig = serde_json::from_value(serde_json::json!({
            "id": "", "name": name, "provider": "postgres", "host": "db.exemple.fr",
            "port": 5432, "database": "ventes", "username": "lecture",
        }))
        .unwrap();
        assert_eq!(config.provider, Provider::Postgres);
        SharedConnection {
            config,
            password: password.map(Into::into),
            origin: Some("chez-lea".into()),
        }
    }

    fn sample(expires_at: Option<i64>) -> Shared {
        Shared {
            connections: vec![connection("Ventes", Some("s3cret!"))],
            shared_at: 1_000,
            expires_at,
        }
    }

    fn several() -> Shared {
        Shared {
            connections: vec![
                connection("Ventes", Some("s3cret!")),
                connection("Achats", None),
                connection("Stocks", Some("")),
            ],
            shared_at: 1_000,
            expires_at: None,
        }
    }

    #[test]
    fn sealed_then_opened() {
        let text = seal(&sample(Some(5_000)), "phrase de passe", 1_000).unwrap();
        assert!(text.starts_with("DNK1."));
        // Rien de lisible : ni le mot de passe, ni l'hôte.
        assert!(!text.contains("s3cret") && !text.contains("exemple"));
        // Compact : tient dans un QR code.
        assert!(text.len() < 1_200, "{}", text.len());
        // Coupé en lignes par une messagerie : les blancs sont ignorés.
        let wrapped = text
            .as_bytes()
            .chunks(60)
            .map(|c| std::str::from_utf8(c).unwrap())
            .collect::<Vec<_>>()
            .join("\n");
        let opened = open(&wrapped, "phrase de passe", 2_000).unwrap();
        assert_eq!(opened, sample(Some(5_000)));
        assert!(opened.preview().connections[0].has_password);
    }

    #[test]
    fn several_connections() {
        let passphrase = uuid::Uuid::new_v4().to_string();
        let text = seal(&several(), &passphrase, 1_000).unwrap();
        assert!(text.starts_with("DNK2."));
        let opened = open(&text, &passphrase, 2_000).unwrap();
        assert_eq!(opened, several());
        let preview = opened.preview();
        let passwords: Vec<_> = preview.connections.iter().map(|c| c.has_password).collect();
        assert_eq!(passwords, [true, false, false]);
        assert!(!serde_json::to_string(&preview).unwrap().contains("s3cret"));
        // Le préfixe est authentifié : un format ne se fait pas passer pour l'autre.
        let forged = text.replacen("DNK2.", "DNK1.", 1);
        assert_eq!(
            open(&forged, &passphrase, 2_000).unwrap_err().code,
            ErrorCode::WrongPassword
        );
        // Rien à partager.
        let empty = Shared {
            connections: Vec::new(),
            ..several()
        };
        assert!(seal(&empty, &passphrase, 1_000).is_err());
    }

    #[test]
    fn picked_connections() {
        let pick = |index, name: &str| SharePick {
            index,
            name: name.into(),
            replace: None,
        };
        let chosen = several()
            .pick(&[pick(2, " Stocks (2) "), pick(0, " ")])
            .unwrap();
        let names: Vec<_> = chosen.iter().map(|c| c.config.name.as_str()).collect();
        assert_eq!(names, ["Stocks (2)", "Ventes"]);
        assert_eq!(chosen[1].password.as_deref(), Some("s3cret!"));
        assert!(several().pick(&[pick(3, "Absente")]).is_err());
        assert!(several().pick(&[]).is_err());
    }

    #[test]
    fn refused() {
        let text = seal(&sample(Some(5_000)), "phrase de passe", 1_000).unwrap();
        let code = |r: Result<Shared, Error>| r.unwrap_err().code;
        assert_eq!(
            code(open(&text, "autre phrase", 2_000)),
            ErrorCode::WrongPassword
        );
        assert_eq!(
            code(open(&text, "phrase de passe", 9_000)),
            ErrorCode::ShareExpired
        );
        assert_eq!(
            code(open("bonjour", "phrase de passe", 0)),
            ErrorCode::Unsupported
        );
        // Une lettre changée : refusé (chiffrement authentifié).
        let mut damaged = text.clone().into_bytes();
        let last = damaged.len() - 3;
        damaged[last] = if damaged[last] == b'A' { b'B' } else { b'A' };
        let damaged = String::from_utf8(damaged).unwrap();
        assert!(open(&damaged, "phrase de passe", 2_000).is_err());
        // Phrase trop courte.
        assert!(seal(&sample(None), "court", 1_000).is_err());
    }

    /// Texte produit par l'interface de démonstration (WebCrypto, `demoShare.ts`) : même
    /// format, lu par le moteur.
    #[test]
    fn opened_from_interface() {
        const TEXT: &str = "DNK1.AAknwGz5iCtGStHb4RTGX2UU2OoLIf1HbVMqBRML2nFQXxPzwYuyTkhziAZwDBSly_vdDRg3wnEaIWOmFcnBSW5aAmC8hp05J5uM_6T0v8b8K73S3AgeUZ6L_5F_H5Lv5g1nc-P0Il6IyeAbi4fFnKKcN2SDNJDyitUKI56Qr1EwbbGwrQqOJ96ODFVHQZjqRhGONYIFIRUfSyT4SJh6SeZwi4Agszx72c6FJotsewHW_APL0k11Lcc09py1wfDkfvUY0ka5U92SfjX81ZaupVlq3jNthnQhizjv";
        let opened = open(TEXT, "phrase de passe", 2_000).unwrap();
        // Partage d'avant 0.10 : sans identifiant d'origine.
        let mut expected = sample(None);
        expected.connections[0].origin = None;
        assert_eq!(opened, expected);
    }
}
