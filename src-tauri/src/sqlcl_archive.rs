//! Archive chiffrée des connexions de SQLcl et de SQL Developer (`CONNMGR EXPORT`, fichier
//! `.backup`). C'est un ZIP qui contient un portefeuille Oracle (`ewallet.p12`, PKCS#12
//! protégé par la clé choisie à l'export) ; son secret `connections.export.data` est un
//! second ZIP en Base64 : `manifest.json`, puis un dossier par connexion, rangé sous ses
//! dossiers (`Production/RH/<identifiant>/`) : `dbtools.properties` (nom, type, hôte, port,
//! service ou SID, compte, chaîne de connexion), `ojdbc.properties` (rôle :
//! `internal_logon=SYSDBA`) et `credentials.sso`, portefeuille « auto-login » qui garde le
//! mot de passe. L'archive est rendue au format d'un export JSON de SQL Developer, lu par
//! l'interface comme les autres (`sqlDeveloper`).
//!
//! Format relevé sur des archives fictives produites par SQLcl 26.3 (`tests`).

use std::io::{Cursor, Read};

use serde_json::{json, Map, Value};

/// Nom du secret qui porte les connexions dans le portefeuille de l'archive.
const EXPORT_SECRET: &str = "connections.export.data";
/// Nom du secret qui porte le mot de passe (Base64) dans `credentials.sso`.
const PASSWORD_SECRET: &str = "dbtools.database.password.base64";

/// L'archive (octets du fichier) en est-elle une ? ZIP qui contient `ewallet.p12`.
pub fn is_archive(bytes: &[u8]) -> bool {
    bytes.starts_with(b"PK\x03\x04")
        && zip::ZipArchive::new(Cursor::new(bytes))
            .map(|zip| zip.index_for_name("ewallet.p12").is_some())
            .unwrap_or(false)
}

/// Connexions de l'archive, au format d'un export de SQL Developer, et leurs mots de passe
/// (par nom de connexion). `None` : clé absente ou incorrecte (portefeuille illisible).
pub fn open(bytes: &[u8], key: &str) -> Option<(String, Map<String, Value>)> {
    let mut outer = zip::ZipArchive::new(Cursor::new(bytes)).ok()?;
    let wallet = entry(&mut outer, "ewallet.p12")?;
    let secrets = pkcs12_secrets(&wallet, &java_password(key.chars()))?;
    let data = secrets
        .iter()
        .find(|(alias, _)| alias == EXPORT_SECRET)
        .map(|(_, value)| value)?;
    use base64::Engine;
    let inner = base64::engine::general_purpose::STANDARD
        .decode(data.trim())
        .ok()?;
    Some(connections(&inner))
}

/// Chiffrement du portefeuille de l'archive que ce lecteur ne sait pas ouvrir (identifiant
/// de l'algorithme), pour distinguer ce cas d'une clé incorrecte.
pub fn unsupported_scheme(bytes: &[u8]) -> Option<String> {
    let mut outer = zip::ZipArchive::new(Cursor::new(bytes)).ok()?;
    let wallet = entry(&mut outer, "ewallet.p12")?;
    let (_, pfx, _) = der(&wallet)?;
    let parts = children(pfx)?;
    let content = children(parts.get(1)?.1)?;
    let (_, auth_safe, _) = der(content.get(1)?.1)?;
    let (_, infos, _) = der(auth_safe)?;
    for (_, info) in children(infos)? {
        let info = children(info)?;
        if info.first()?.1 != OID_ENCRYPTED_DATA {
            continue;
        }
        let data = children(der(info.get(1)?.1)?.1)?;
        let content = children(data.get(1)?.1)?;
        let algorithm = children(content.get(1)?.1)?;
        let oid = algorithm.first()?.1;
        if oid != OID_PBES2 {
            return Some(dotted(oid));
        }
        let params = children(algorithm.get(1)?.1)?;
        let cipher = children(params.get(1)?.1)?;
        let oid = cipher.first()?.1;
        if !oid.starts_with(OID_AES_PREFIX) {
            return Some(dotted(oid));
        }
    }
    None
}

/// Identifiant d'objet en notation pointée (1.2.840…).
fn dotted(oid: &[u8]) -> String {
    let Some((&first, rest)) = oid.split_first() else {
        return String::new();
    };
    let mut parts = vec![(first / 40) as u64, (first % 40) as u64];
    let mut n = 0u64;
    for &b in rest {
        n = (n << 7) | (b & 0x7f) as u64;
        if b & 0x80 == 0 {
            parts.push(n);
            n = 0;
        }
    }
    parts
        .iter()
        .map(u64::to_string)
        .collect::<Vec<_>>()
        .join(".")
}

/// Contenu d'une entrée d'un ZIP.
fn entry<R: std::io::Read + std::io::Seek>(
    zip: &mut zip::ZipArchive<R>,
    name: &str,
) -> Option<Vec<u8>> {
    let mut file = zip.by_name(name).ok()?;
    let mut out = Vec::new();
    file.read_to_end(&mut out).ok()?;
    Some(out)
}

/// Connexions du ZIP intérieur, dans l'ordre du manifeste (sinon celui de l'archive).
fn connections(inner: &[u8]) -> (String, Map<String, Value>) {
    let mut passwords = Map::new();
    let mut list = Vec::new();
    let Ok(mut zip) = zip::ZipArchive::new(Cursor::new(inner)) else {
        return (
            json!({ "archive": "sqlcl", "connections": [] }).to_string(),
            passwords,
        );
    };
    // Dossiers des connexions : `dossier/sous-dossier/<identifiant>/dbtools.properties`.
    let mut dirs: Vec<String> = zip
        .file_names()
        .filter_map(|n| Some(n.ok()?.strip_suffix("dbtools.properties")?.to_string()))
        .collect();
    let order: Vec<String> = entry(&mut zip, "manifest.json")
        .and_then(|m| serde_json::from_slice::<Value>(&m).ok())
        .and_then(|m| m.get("connections").and_then(|c| c.as_array()).cloned())
        .unwrap_or_default()
        .iter()
        .filter_map(|c| c.get("identifier")?.as_str().map(str::to_string))
        .collect();
    let rank = |dir: &str| {
        let id = dir.trim_end_matches('/').rsplit('/').next().unwrap_or("");
        order.iter().position(|o| o == id).unwrap_or(usize::MAX)
    };
    dirs.sort_by_key(|d| rank(d));
    for dir in dirs {
        let read = |zip: &mut zip::ZipArchive<_>, file: &str| {
            entry(zip, &format!("{dir}{file}"))
                .map(|b| properties(&String::from_utf8_lossy(&b)))
                .unwrap_or_default()
        };
        let props = read(&mut zip, "dbtools.properties");
        let get = |k: &str| {
            props
                .iter()
                .find(|(key, _)| key == k)
                .map(|(_, v)| v.clone())
        };
        let role = [
            read(&mut zip, "ojdbc.properties"),
            read(&mut zip, "connection.properties"),
        ]
        .into_iter()
        .flatten()
        .find(|(k, _)| k == "internal_logon")
        .map(|(_, v)| v);
        let name = get("name").unwrap_or_default();
        // Dossier : chemin sans l'identifiant de la connexion.
        let parts: Vec<&str> = dir.trim_end_matches('/').split('/').collect();
        let folder = parts[..parts.len().saturating_sub(1)].join("/");
        let mut info = Map::new();
        let mut put = |k: &str, v: Option<String>| {
            if let Some(v) = v.filter(|v| !v.is_empty()) {
                info.insert(k.into(), v.into());
            }
        };
        put("ConnName", Some(name.clone()));
        put("RaptorConnectionType", Some("Oracle".into()));
        put("user", get("userName"));
        put("role", role);
        put("folder", Some(folder));
        match get("connectionString").filter(|_| get("host").is_none()) {
            // Chaîne personnalisée : alias TNS, sinon EZConnect ou descripteur.
            Some(target) if !target.contains(['/', ':', '(', '@']) => {
                put("OracleConnectionType", Some("TNS".into()));
                put("TnsEntry", Some(target));
            }
            Some(target) => {
                put("OracleConnectionType", Some("ADVANCED".into()));
                put("customUrl", Some(format!("jdbc:oracle:thin:@{target}")));
            }
            None => {
                put("OracleConnectionType", Some("BASIC".into()));
                put("hostname", get("host"));
                put("port", get("port"));
                put("serviceName", get("serviceName"));
                put("sid", get("sid"));
            }
        }
        if let Some(password) =
            entry(&mut zip, &format!("{dir}credentials.sso")).and_then(|sso| sso_password(&sso))
        {
            passwords.insert(name.clone(), password.into());
        }
        list.push(json!({ "name": name, "type": "jdbc", "info": info }));
    }
    let text = json!({ "archive": "sqlcl", "connections": list }).to_string();
    (text, passwords)
}

/// Fichier `.properties` de Java : `clé=valeur` (ou `:` ou espace), commentaires `#` et `!`,
/// lignes prolongées par `\`, échappements `\:`, `\=`, `\t`, `\uXXXX`…
fn properties(text: &str) -> Vec<(String, String)> {
    let mut out = Vec::new();
    let mut logical = String::new();
    for line in text.lines() {
        let line = line.trim_start();
        if logical.is_empty() && (line.is_empty() || line.starts_with(['#', '!'])) {
            continue;
        }
        // Nombre impair de `\` à la fin : la ligne continue.
        let slashes = line.chars().rev().take_while(|&c| c == '\\').count();
        if slashes % 2 == 1 {
            logical.push_str(&line[..line.len() - 1]);
            continue;
        }
        logical.push_str(line);
        out.push(property(&logical));
        logical.clear();
    }
    if !logical.is_empty() {
        out.push(property(&logical));
    }
    out
}

/// Une propriété (ligne logique) : clé jusqu'au premier séparateur non échappé.
fn property(line: &str) -> (String, String) {
    let chars: Vec<char> = line.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        match chars[i] {
            '\\' => i += 2,
            '=' | ':' | ' ' | '\t' | '\x0c' => break,
            _ => i += 1,
        }
    }
    let key: String = chars[..i.min(chars.len())].iter().collect();
    let mut j = i;
    while j < chars.len() && matches!(chars[j], ' ' | '\t' | '\x0c') {
        j += 1;
    }
    if j < chars.len() && matches!(chars[j], '=' | ':') {
        j += 1;
        while j < chars.len() && matches!(chars[j], ' ' | '\t' | '\x0c') {
            j += 1;
        }
    }
    let value: String = chars[j.min(chars.len())..].iter().collect();
    (unescape(&key), unescape(&value))
}

fn unescape(text: &str) -> String {
    let mut out = String::new();
    let mut chars = text.chars();
    while let Some(c) = chars.next() {
        if c != '\\' {
            out.push(c);
            continue;
        }
        match chars.next() {
            Some('t') => out.push('\t'),
            Some('n') => out.push('\n'),
            Some('r') => out.push('\r'),
            Some('f') => out.push('\x0c'),
            Some('u') => {
                let hex: String = chars.by_ref().take(4).collect();
                if let Some(c) = u32::from_str_radix(&hex, 16).ok().and_then(char::from_u32) {
                    out.push(c);
                }
            }
            Some(other) => out.push(other),
            None => {}
        }
    }
    out
}

/* ── Portefeuille « auto-login » (credentials.sso) ─────────────────────────── */

/// Vecteur d'initialisation fixe des portefeuilles « auto-login » d'Oracle (version 6).
const SSO_IV: [u8; 16] = [
    0xc0, 0x34, 0xd8, 0x31, 0x1c, 0x02, 0xce, 0xf8, 0x51, 0xf0, 0x14, 0x4b, 0x81, 0xed, 0x4b, 0xf2,
];

/// Mot de passe rangé dans un portefeuille « auto-login » : en-tête `A1 F8 4E 3x`, version,
/// puis 33 octets (6, clé AES de 16 octets, mot de passe du PKCS#12 chiffré sur 16 octets) et
/// le PKCS#12 lui-même.
fn sso_password(sso: &[u8]) -> Option<String> {
    use aes::cipher::{block_padding::NoPadding, BlockDecryptMut, KeyIvInit};
    if !sso.starts_with(&[0xa1, 0xf8, 0x4e]) || sso.len() < 12 {
        return None;
    }
    let length = sso[11] as usize;
    let block = sso.get(12..12 + length)?;
    if block.first() != Some(&6) || length != 33 {
        return None;
    }
    let mut hidden = block[17..33].to_vec();
    let secret = cbc::Decryptor::<aes::Aes128>::new_from_slices(&block[1..17], &SSO_IV)
        .ok()?
        .decrypt_padded_mut::<NoPadding>(&mut hidden)
        .ok()?
        .to_vec();
    // Octets lus comme des caractères Java (`(char) octet`, signe étendu).
    let password = java_password(secret.iter().map(|&b| {
        char::from_u32(if b < 0x80 {
            b as u32
        } else {
            0xff00 | b as u32
        })
        .unwrap_or('?')
    }));
    let secrets = pkcs12_secrets(&sso[12 + length..], &password)?;
    let value = secrets
        .into_iter()
        .find(|(alias, _)| alias == PASSWORD_SECRET)?
        .1;
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(value.trim())
        .ok()?;
    String::from_utf8(bytes).ok()
}

/// Mot de passe d'un PKCS#12 chiffré en PBES2 : caractères en UTF-8, comme Java.
fn java_password(chars: impl Iterator<Item = char>) -> Vec<u8> {
    chars.collect::<String>().into_bytes()
}

/* ── PKCS#12 (lecture des secrets) ─────────────────────────────────────────── */

const OID_DATA: &[u8] = &[0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x01];
const OID_ENCRYPTED_DATA: &[u8] = &[0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x06];
const OID_PBES2: &[u8] = &[0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x05, 0x0d];
const OID_PBKDF2: &[u8] = &[0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x05, 0x0c];
const OID_HMAC_SHA1: &[u8] = &[0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x02, 0x07];
const OID_HMAC_SHA256: &[u8] = &[0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x02, 0x09];
const OID_HMAC_SHA512: &[u8] = &[0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x02, 0x0b];
/// AES-CBC : 2.16.840.1.101.3.4.1.(2 | 22 | 42), selon la longueur de clé.
const OID_AES_PREFIX: &[u8] = &[0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x01];
const OID_SECRET_BAG: &[u8] = &[
    0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x0c, 0x0a, 0x01, 0x05,
];

/// Élément DER : étiquette, contenu, reste.
fn der(input: &[u8]) -> Option<(u8, &[u8], &[u8])> {
    let (&tag, rest) = input.split_first()?;
    let (&first, rest) = rest.split_first()?;
    let (length, rest) = if first & 0x80 == 0 {
        (first as usize, rest)
    } else {
        let n = (first & 0x7f) as usize;
        if n == 0 || n > 4 || rest.len() < n {
            return None;
        }
        let length = rest[..n]
            .iter()
            .fold(0usize, |acc, &b| (acc << 8) | b as usize);
        (length, &rest[n..])
    };
    (rest.len() >= length).then(|| (tag, &rest[..length], &rest[length..]))
}

/// Éléments contenus dans une séquence (ou un ensemble).
fn children(mut input: &[u8]) -> Option<Vec<(u8, &[u8])>> {
    let mut out = Vec::new();
    while !input.is_empty() {
        let (tag, body, rest) = der(input)?;
        out.push((tag, body));
        input = rest;
    }
    Some(out)
}

/// Secrets (`alias`, valeur) d'un PKCS#12 ; `None` si le mot de passe ne l'ouvre pas.
fn pkcs12_secrets(pfx: &[u8], password: &[u8]) -> Option<Vec<(String, String)>> {
    let (_, pfx, _) = der(pfx)?;
    let parts = children(pfx)?;
    let content = children(parts.get(1)?.1)?;
    if content.first()?.1 != OID_DATA {
        return None;
    }
    let (_, auth_safe, _) = der(content.get(1)?.1)?; // [0] → OCTET STRING
    let (_, infos, _) = der(auth_safe)?;
    let mut secrets = Vec::new();
    for (_, info) in children(infos)? {
        let info = children(info)?;
        let kind = info.first()?.1;
        let body = info.get(1)?.1;
        let safe_contents = if kind == OID_DATA {
            der(body)?.1.to_vec()
        } else if kind == OID_ENCRYPTED_DATA {
            decrypt(der(body)?.1, password)?
        } else {
            continue;
        };
        let (_, bags, _) = der(&safe_contents)?;
        for (_, bag) in children(bags)? {
            let bag = children(bag)?;
            if bag.first()?.1 != OID_SECRET_BAG {
                continue;
            }
            // [0] → SecretBag { type, [0] → { alias, valeur } }
            let (_, secret_bag, _) = der(bag.get(1)?.1)?;
            let secret_bag = children(secret_bag)?;
            let (_, value, _) = der(secret_bag.get(1)?.1)?;
            if let Some(pair) = children(value).filter(|p| p.len() == 2) {
                let text = |b: &[u8]| String::from_utf8_lossy(b).into_owned();
                secrets.push((text(pair[0].1), text(pair[1].1)));
            }
        }
    }
    Some(secrets)
}

/// `EncryptedData` chiffré en PBES2 (PBKDF2, AES-CBC) : contenu déchiffré, bourrage vérifié.
fn decrypt(encrypted_data: &[u8], password: &[u8]) -> Option<Vec<u8>> {
    use aes::cipher::{block_padding::Pkcs7, BlockDecryptMut, KeyIvInit};
    let data = children(encrypted_data)?;
    let content = children(data.get(1)?.1)?; // version, EncryptedContentInfo
    let algorithm = children(content.get(1)?.1)?;
    if algorithm.first()?.1 != OID_PBES2 {
        return None;
    }
    let params = children(algorithm.get(1)?.1)?;
    let kdf = children(params.first()?.1)?;
    if kdf.first()?.1 != OID_PBKDF2 {
        return None;
    }
    let kdf = children(kdf.get(1)?.1)?;
    let salt = kdf.first()?.1;
    let rounds = kdf
        .get(1)?
        .1
        .iter()
        .fold(0u32, |acc, &b| (acc << 8) | b as u32);
    let prf = kdf
        .iter()
        .skip(2)
        .find(|(tag, _)| *tag == 0x30)
        .and_then(|(_, p)| children(p))
        .map(|p| p.first().map(|o| o.1.to_vec()).unwrap_or_default());
    let cipher = children(params.get(1)?.1)?;
    let oid = cipher.first()?.1;
    let iv = cipher.get(1)?.1;
    let key_len = match oid.strip_prefix(OID_AES_PREFIX)? {
        [0x02] => 16,
        [0x16] => 24,
        [0x2a] => 32,
        _ => return None,
    };
    let algorithm = match prf.as_deref() {
        None | Some(OID_HMAC_SHA1) => ring::pbkdf2::PBKDF2_HMAC_SHA1,
        Some(OID_HMAC_SHA256) => ring::pbkdf2::PBKDF2_HMAC_SHA256,
        Some(OID_HMAC_SHA512) => ring::pbkdf2::PBKDF2_HMAC_SHA512,
        Some(_) => return None,
    };
    let mut key = vec![0u8; key_len];
    ring::pbkdf2::derive(
        algorithm,
        std::num::NonZeroU32::new(rounds)?,
        salt,
        password,
        &mut key,
    );
    // [0] IMPLICIT : contenu direct, ou morceaux (OCTET STRING) en BER.
    let (tag, raw) = *content.get(2)?;
    let mut buffer = if tag & 0x20 != 0 {
        children(raw)?
            .into_iter()
            .flat_map(|(_, b)| b.to_vec())
            .collect()
    } else {
        raw.to_vec()
    };
    macro_rules! aes_cbc {
        ($aes:ty) => {
            cbc::Decryptor::<$aes>::new_from_slices(&key, iv)
                .ok()?
                .decrypt_padded_mut::<Pkcs7>(&mut buffer)
                .ok()?
                .to_vec()
        };
    }
    let plain = match key_len {
        16 => aes_cbc!(aes::Aes128),
        24 => aes_cbc!(aes::Aes192),
        _ => aes_cbc!(aes::Aes256),
    };
    // Mauvaise clé : bourrage parfois valide par hasard, mais pas une séquence DER.
    der(&plain).filter(|(tag, _, rest)| *tag == 0x30 && rest.is_empty())?;
    Some(plain)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Archive fictive produite par SQLcl 26.3 (`CONNMGR EXPORT -key … -all
    /// -preserve-folders`), clé « Datanuki-Exemple-2026 » : quatre connexions inventées
    /// (`*.exemple.local`), dont deux avec mot de passe, une en SYSDBA, une en SYSOPER par
    /// SID, un alias TNS, et des dossiers.
    const SAMPLE: &[u8] = include_bytes!("../testdata/sqlcl-exemple.backup");
    const KEY: &str = "Datanuki-Exemple-2026";

    #[test]
    fn reconnait_l_archive() {
        assert!(is_archive(SAMPLE));
        assert!(!is_archive(b"{\"connections\":[]}"));
        assert!(!is_archive(b"PK\x03\x04pas une archive"));
    }

    #[test]
    fn chiffrement_reconnu() {
        assert_eq!(unsupported_scheme(SAMPLE), None);
        assert_eq!(dotted(OID_PBES2), "1.2.840.113549.1.5.13");
    }

    #[test]
    fn mauvaise_cle() {
        assert!(open(SAMPLE, "pas la bonne clé").is_none());
        assert!(open(SAMPLE, "").is_none());
    }

    #[test]
    fn lit_les_connexions_et_les_mots_de_passe() {
        let (text, passwords) = open(SAMPLE, KEY).unwrap();
        let json: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(json["archive"], "sqlcl");
        let list = json["connections"].as_array().unwrap();
        let info = |name: &str| {
            list.iter()
                .find(|c| c["name"] == name)
                .unwrap_or_else(|| panic!("{name} absente"))["info"]
                .clone()
        };
        assert_eq!(list.len(), 4);
        let admin = info("Admin SYSDBA");
        assert_eq!(admin["hostname"], "ora-admin.exemple.local");
        assert_eq!(admin["port"], "1522");
        assert_eq!(admin["serviceName"], "ORCL");
        assert_eq!(admin["user"], "sys");
        assert_eq!(admin["role"], "SYSDBA");
        assert_eq!(admin["folder"], "Production");
        assert_eq!(admin["OracleConnectionType"], "BASIC");
        let rh = info("RH - recette");
        assert_eq!(rh["folder"], "Production/RH");
        assert_eq!(rh["user"], "RH_APP");
        // Échappements des fichiers .properties (`\:`, `\=`).
        let paie = info("Paie: SID");
        assert_eq!(paie["sid"], "PAIE");
        assert_eq!(paie["user"], "paie=lecture");
        assert_eq!(paie["role"], "SYSOPER");
        assert!(paie.get("folder").is_none());
        let dwh = info("Entrepôt TNS");
        assert_eq!(dwh["OracleConnectionType"], "TNS");
        assert_eq!(dwh["TnsEntry"], "DWH");
        assert_eq!(passwords.get("RH - recette").unwrap(), "Secret_RH1");
        assert_eq!(passwords.get("Admin SYSDBA").unwrap(), "Adm1n!");
        assert_eq!(passwords.len(), 2);
    }

    #[test]
    fn fichier_properties() {
        let props = properties(
            "# commentaire\nname=Paie\\: SID\nuser\\=x = a\\=b\nlong=début \\\n    suite\nu=\\u00e9t\\u00e9\n",
        );
        assert_eq!(
            props,
            [
                ("name".into(), "Paie: SID".into()),
                ("user=x".into(), "a=b".into()),
                ("long".into(), "début suite".into()),
                ("u".into(), "été".into()),
            ]
        );
    }
}
