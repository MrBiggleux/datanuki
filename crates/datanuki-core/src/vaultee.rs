//! Coffres Vaultee : la base SQLCipher y est chiffrée par une clé aléatoire, elle-même
//! enveloppée dans `vaultee.keystore.json` sous la phrase secrète et sous la clé de secours
//! (Argon2id, puis XChaCha20-Poly1305). La clé retrouvée ne quitte pas le moteur.

use std::io::Read;
use std::path::{Path, PathBuf};

use argon2::{Algorithm, Argon2, Params, Version};
use base64::{engine::general_purpose::STANDARD, Engine};
use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use serde::Deserialize;

const FILE_NAME: &str = "vaultee.keystore.json";
/// Dossier des sauvegardes d'un coffre : des copies de la base, sans keystore à elles.
const BACKUPS: &str = "backups";
/// Un keystore fait environ 1 Ko.
const MAX_SIZE: u64 = 64 * 1024;
/// Coût maximal accepté : un fichier trafiqué ne doit pas épuiser la mémoire (Vaultee : 64 Mio,
/// 3 passes, 1 voie).
const MAX_MEMORY_KIB: u32 = 256 * 1024;
const MAX_PASSES: u32 = 10;
const MAX_LANES: u32 = 4;

#[derive(Deserialize)]
struct Keystore {
    version: u32,
    kdf: Kdf,
    passphrase: Wrap,
    recovery: Option<Wrap>,
}

#[derive(Deserialize)]
struct Kdf {
    algo: String,
    m_kib: u32,
    t: u32,
    p: u32,
}

/// Clé de la base, enveloppée sous un secret (champs en base64).
#[derive(Deserialize)]
struct Wrap {
    salt: String,
    nonce: String,
    ct: String,
}

/// Clé brute (`x'…'`) de la base, si un keystore l'accompagne et que `secret` est sa phrase
/// secrète ou sa clé de secours.
pub(crate) fn raw_key(database: &str, secret: &str) -> Option<String> {
    unwrap_key(&read(&keystore_path(Path::new(database))?)?, secret)
}

fn keystore_path(database: &Path) -> Option<PathBuf> {
    let folder = database.parent()?;
    let beside = folder.join(FILE_NAME);
    if beside.is_file() {
        return Some(beside);
    }
    let above = folder.parent()?.join(FILE_NAME);
    (folder.file_name()? == BACKUPS && above.is_file()).then_some(above)
}

fn read(path: &Path) -> Option<Keystore> {
    let mut text = Vec::new();
    let file = std::fs::File::open(path).ok()?;
    file.take(MAX_SIZE).read_to_end(&mut text).ok()?;
    serde_json::from_slice(&text).ok()
}

fn unwrap_key(keystore: &Keystore, secret: &str) -> Option<String> {
    let Kdf { algo, m_kib, t, p } = &keystore.kdf;
    let known = keystore.version == 1
        && algo == "argon2id"
        && *m_kib <= MAX_MEMORY_KIB
        && *t <= MAX_PASSES
        && *p <= MAX_LANES;
    if !known {
        return None;
    }
    let params = Params::new(*m_kib, *t, *p, Some(32)).ok()?;
    let argon = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);
    let open = |wrap: &Wrap, secret: &str, purpose: &[u8]| {
        let decode = |text: &str| STANDARD.decode(text).ok();
        let nonce: [u8; 24] = decode(&wrap.nonce)?.try_into().ok()?;
        let mut key = [0u8; 32];
        argon
            .hash_password_into(secret.as_bytes(), &decode(&wrap.salt)?, &mut key)
            .ok()?;
        let sealed = Payload {
            msg: &decode(&wrap.ct)?,
            aad: purpose,
        };
        let key = XChaCha20Poly1305::new(&key.into())
            .decrypt(&XNonce::from(nonce), sealed)
            .ok()?;
        let hex: String = key.iter().map(|b| format!("{b:02x}")).collect();
        (key.len() == 32).then(|| format!("x'{hex}'"))
    };
    open(&keystore.passphrase, secret, b"vaultee-ks-v1:passphrase").or_else(|| {
        let secret = recovery_key(secret)?;
        let wrap = keystore.recovery.as_ref()?;
        open(wrap, &secret, b"vaultee-ks-v1:recovery")
    })
}

/// Clé de secours telle que Vaultee la normalise : 32 signes, sans tirets ni espaces, les
/// lettres ambiguës ramenées à leur chiffre. `None` si le texte n'en a pas la forme (inutile de
/// refaire le calcul, volontairement lent).
fn recovery_key(text: &str) -> Option<String> {
    let key: String = text
        .chars()
        .filter(|c| !c.is_whitespace() && *c != '-')
        .map(|c| match c.to_ascii_uppercase() {
            'I' | 'L' => '1',
            'O' => '0',
            'U' => 'V',
            other => other,
        })
        .collect();
    (key.len() == 32 && key.bytes().all(|b| b.is_ascii_alphanumeric())).then_some(key)
}

/// Keystore fictif, écrit avec les bibliothèques et les réglages de Vaultee.
#[cfg(test)]
pub(crate) mod sample {
    pub const PHRASE: &str = "phrase fictive";
    pub const RECOVERY: &str = "ABCDE-FGHJK-01234-56789-MNPQR-STVWX-YZ";
    pub const KEY: &str = "x'030a11181f262d343b424950575e656c737a81888f969da4abb2b9c0c7ced5dc'";
    pub const KEYSTORE: &str = r#"{"version":1,"kdf":{"algo":"argon2id","m_kib":65536,"t":3,"p":1},"passphrase":{"salt":"BQUFBQUFBQUFBQUFBQUFBQ==","nonce":"CQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJ","ct":"nBfsPQC57o/2AeWrjHUEvvptryTsqA4mwKBPKyWetbwM4i1f5GyLEZ2OgsE/7PmD"},"recovery":{"salt":"BgYGBgYGBgYGBgYGBgYGBg==","nonce":"CgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoK","ct":"pANjs8vrg86se+pgJ9J5VVzx6K8ErkQUU3Xid59M8R3bfxIbRkNxut8863pAf3Iv"}}"#;
}

#[cfg(test)]
mod tests {
    use super::sample::*;
    use super::*;

    #[test]
    fn secrets_of_a_keystore() {
        let keystore: Keystore = serde_json::from_str(KEYSTORE).unwrap();
        assert_eq!(unwrap_key(&keystore, PHRASE).as_deref(), Some(KEY));
        assert_eq!(unwrap_key(&keystore, RECOVERY).as_deref(), Some(KEY));
        let typed = RECOVERY.to_lowercase().replace('-', " ").replace('0', "o");
        assert_eq!(unwrap_key(&keystore, &typed).as_deref(), Some(KEY));
        for wrong in ["", "phrase fictive ", "autre"] {
            assert_eq!(unwrap_key(&keystore, wrong), None);
        }
    }

    #[test]
    fn unknown_or_costly_keystore() {
        let changed = |from: &str, to: &str| {
            assert!(KEYSTORE.contains(from));
            serde_json::from_str::<Keystore>(&KEYSTORE.replace(from, to)).unwrap()
        };
        for keystore in [
            changed(r#""version":1"#, r#""version":2"#),
            changed("argon2id", "scrypt"),
            changed("65536", "4294967295"),
            changed(r#""t":3"#, r#""t":4000000000"#),
            changed(r#""p":1"#, r#""p":1000"#),
            changed(r#""nonce":"CQkJ"#, r#""nonce":""#),
        ] {
            assert_eq!(unwrap_key(&keystore, PHRASE), None);
        }
    }

    #[test]
    fn keystore_place() {
        let dir = tempfile::tempdir().unwrap();
        let folder = |name: &str| {
            let path = dir.path().join(name);
            std::fs::create_dir(&path).unwrap();
            path
        };
        let (backups, other) = (folder("backups"), folder("autre"));
        let database = dir.path().join("vaultee.db");
        assert_eq!(keystore_path(&database), None);
        let keystore = dir.path().join(FILE_NAME);
        std::fs::write(&keystore, "pas du JSON").unwrap();
        assert_eq!(keystore_path(&database), Some(keystore.clone()));
        assert_eq!(keystore_path(&backups.join("a.db")), Some(keystore));
        assert_eq!(keystore_path(&other.join("a.db")), None);
        assert_eq!(raw_key(database.to_str().unwrap(), PHRASE), None);
    }
}
