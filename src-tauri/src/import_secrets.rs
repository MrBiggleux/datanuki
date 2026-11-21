//! Mots de passe des autres outils que l'import peut reprendre : fichier `.pgpass` du poste
//! (PostgreSQL), valeurs chiffrées par DPAPI des serveurs enregistrés de SSMS, coffre de
//! MySQL Workbench (`workbench_user_data.dat`) et identifiants de DBeaver
//! (`credentials-config.json`). DPAPI ne se déchiffre que sous Windows, pour le compte qui a
//! chiffré : ailleurs, rien n'est trouvé et l'import demande les mots de passe.
//! Les formats sont lus ici (testés partout) ; les mots de passe restent dans le moteur
//! (`import_vault.rs`), l'interface ne reçoit que des jetons et fait la correspondance avec
//! les connexions (`src/lib/connectionImport/`).

use std::path::{Path, PathBuf};

use base64::Engine;

use crate::imports::{Os, Places};

/// Fichier `.pgpass` : `PGPASSFILE`, sinon `%APPDATA%\postgresql\pgpass.conf` (Windows) ou
/// `~/.pgpass`.
pub fn pgpass_path(places: &Places, env: Option<PathBuf>) -> Option<PathBuf> {
    env.or_else(|| match places.os {
        Os::Windows => places
            .appdata
            .as_ref()
            .map(|a| a.join("postgresql").join("pgpass.conf")),
        _ => places.home.as_ref().map(|h| h.join(".pgpass")),
    })
}

/// Contenu du `.pgpass` du poste, s'il existe.
pub fn pgpass(places: &Places) -> Option<String> {
    let path = pgpass_path(places, std::env::var_os("PGPASSFILE").map(PathBuf::from))?;
    std::fs::read_to_string(path).ok()
}

/// Ligne d'un `.pgpass` : `hôte:port:base:compte` (motifs, `*` pour tout) et mot de passe.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PgpassEntry {
    pub fields: [String; 4],
    pub password: String,
}

/// Champs d'une ligne (`hôte:port:base:compte:mot de passe`, `\:` et `\\` échappés) ; le
/// mot de passe garde ses `:`.
fn pgpass_fields(line: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut current = String::new();
    let mut chars = line.chars();
    while let Some(ch) = chars.next() {
        match ch {
            '\\' => match chars.next() {
                Some(next) => current.push(next),
                None => current.push(ch),
            },
            ':' if out.len() < 4 => out.push(std::mem::take(&mut current)),
            _ => current.push(ch),
        }
    }
    out.push(current);
    out
}

/// Lignes d'un fichier `.pgpass` (commentaires et lignes incomplètes ignorés).
pub fn pgpass_entries(text: &str) -> Vec<PgpassEntry> {
    text.split('\n')
        .map(|line| line.strip_suffix('\r').unwrap_or(line))
        .filter(|line| !line.trim().is_empty() && !line.trim_start().starts_with('#'))
        .map(pgpass_fields)
        .filter(|f| f.len() == 5)
        .map(|mut f| {
            let password = f.pop().unwrap_or_default();
            PgpassEntry {
                fields: [
                    std::mem::take(&mut f[0]),
                    std::mem::take(&mut f[1]),
                    std::mem::take(&mut f[2]),
                    std::mem::take(&mut f[3]),
                ],
                password,
            }
        })
        .collect()
}

/// Clé (publique) avec laquelle DBeaver chiffre `credentials-config.json`.
const DBEAVER_KEY: [u8; 16] = [
    0xba, 0xbb, 0x4a, 0x9f, 0x77, 0x4a, 0xb8, 0x53, 0xc9, 0x6c, 0x2d, 0x65, 0x3d, 0xfe, 0x54, 0x4a,
];

/// Identifiants d'une connexion de DBeaver.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct DbeaverCredential {
    pub user: Option<String>,
    pub password: Option<String>,
}

/// Identifiants d'un `credentials-config.json` de DBeaver (AES-128-CBC, vecteur en tête,
/// clé connue), par identifiant de connexion ; `None` s'il ne se lit pas (autre version,
/// protégé par un mot de passe principal).
pub fn dbeaver_credentials(bytes: &[u8]) -> Option<Vec<(String, DbeaverCredential)>> {
    use aes::cipher::{block_padding::Pkcs7, BlockModeDecrypt, KeyIvInit};
    if bytes.len() <= 16 {
        return None;
    }
    let mut buffer = bytes[16..].to_vec();
    let plain = cbc::Decryptor::<aes::Aes128>::new_from_slices(&DBEAVER_KEY, &bytes[..16])
        .ok()?
        .decrypt_padded::<Pkcs7>(&mut buffer)
        .ok()?;
    let json: serde_json::Value = serde_json::from_slice(plain).ok()?;
    let text = |v: Option<&serde_json::Value>| {
        v.and_then(serde_json::Value::as_str)
            .map(str::trim)
            .filter(|t| !t.is_empty())
            .map(str::to_string)
    };
    Some(
        json.as_object()?
            .iter()
            .map(|(id, value)| {
                let connection = value.get("#connection");
                let credential = DbeaverCredential {
                    user: text(connection.and_then(|c| c.get("user"))),
                    password: text(connection.and_then(|c| c.get("password"))),
                };
                (id.clone(), credential)
            })
            .collect(),
    )
}

/// Valeurs `password=` / `pwd=` des chaînes de connexion d'un fichier de SSMS (Base64 d'un
/// bloc DPAPI), guillemets retirés, sans doublon.
pub fn ssms_encrypted(text: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for part in text.split([';', '>', '<']) {
        let Some((name, value)) = part.split_once('=') else {
            continue;
        };
        let name = name.trim().to_ascii_lowercase();
        if name != "password" && name != "pwd" {
            continue;
        }
        let value = value.trim().trim_matches('"').to_string();
        if !value.is_empty() && !out.contains(&value) {
            out.push(value);
        }
    }
    out
}

/// Texte déchiffré : UTF-16LE (chaînes .NET de SSMS) ou UTF-8, sans zéro final.
pub fn plain_text(bytes: &[u8]) -> Option<String> {
    let utf16 = bytes.len() >= 2
        && bytes.len().is_multiple_of(2)
        && bytes.iter().skip(1).step_by(2).all(|&b| b == 0);
    let text = if utf16 {
        let units: Vec<u16> = bytes
            .as_chunks::<2>()
            .0
            .iter()
            .map(|c| u16::from_le_bytes(*c))
            .collect();
        String::from_utf16(&units).ok()?
    } else {
        String::from_utf8(bytes.to_vec()).ok()?
    };
    let text = text.trim_end_matches('\0').to_string();
    (!text.is_empty()).then_some(text)
}

/// Coffre déchiffré de MySQL Workbench : une ligne par mot de passe,
/// `service \x02 compte \x03 mot de passe` ; rendu par clé `service\u{2}compte`.
pub fn workbench_vault(text: &str) -> serde_json::Map<String, serde_json::Value> {
    text.split('\n')
        .filter_map(|line| {
            let line = line.strip_suffix('\r').unwrap_or(line);
            let (key, password) = line.split_once('\u{3}')?;
            key.contains('\u{2}')
                .then(|| (key.to_string(), serde_json::Value::from(password)))
        })
        .collect()
}

/// Mots de passe de SSMS déchiffrés, par valeur chiffrée, si DPAPI en ouvre au moins un.
pub fn ssms_passwords(text: &str) -> Option<serde_json::Map<String, serde_json::Value>> {
    let found: serde_json::Map<String, serde_json::Value> = ssms_encrypted(text)
        .into_iter()
        .filter_map(|value| {
            let blob = base64::engine::general_purpose::STANDARD
                .decode(&value)
                .ok()?;
            let plain = plain_text(&unprotect(&blob)?)?;
            Some((value, plain.into()))
        })
        .collect();
    (!found.is_empty()).then_some(found)
}

/// Coffre de MySQL Workbench (`workbench_user_data.dat` à côté de `connections.xml`),
/// déchiffré, s'il existe et que DPAPI l'ouvre.
pub fn workbench_passwords(
    connections: &Path,
) -> Option<serde_json::Map<String, serde_json::Value>> {
    let dir = connections.parent()?;
    let bytes = std::fs::read(dir.join("workbench_user_data.dat")).ok()?;
    let plain = unprotect(&bytes)?;
    let vault = workbench_vault(&String::from_utf8_lossy(&plain));
    (!vault.is_empty()).then_some(vault)
}

/// Données protégées par DPAPI pour le compte courant (`CryptUnprotectData`).
#[cfg(windows)]
fn unprotect(data: &[u8]) -> Option<Vec<u8>> {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };
    let input = CRYPT_INTEGER_BLOB {
        cbData: u32::try_from(data.len()).ok()?,
        pbData: data.as_ptr().cast_mut(),
    };
    let mut output = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: std::ptr::null_mut(),
    };
    // SAFETY : blocs d'entrée et de sortie valides le temps de l'appel ; la sortie, allouée
    // par Windows, est copiée puis libérée par LocalFree.
    unsafe {
        let ok = CryptUnprotectData(
            &input,
            std::ptr::null_mut(),
            std::ptr::null(),
            std::ptr::null(),
            std::ptr::null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output,
        );
        if ok == 0 || output.pbData.is_null() {
            return None;
        }
        let plain = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
        LocalFree(output.pbData.cast());
        Some(plain)
    }
}

/// Hors Windows, DPAPI n'existe pas : rien n'est déchiffré.
#[cfg(not(windows))]
fn unprotect(_data: &[u8]) -> Option<Vec<u8>> {
    None
}

/// Chiffre des identifiants comme DBeaver (vecteur en tête) : fichiers des tests.
#[cfg(test)]
pub(crate) fn dbeaver_encrypt(json: &str, iv: [u8; 16]) -> Vec<u8> {
    use aes::cipher::{block_padding::Pkcs7, BlockModeEncrypt, KeyIvInit};
    let mut buffer = json.as_bytes().to_vec();
    buffer.resize(json.len() + 16, 0);
    let cipher = cbc::Encryptor::<aes::Aes128>::new_from_slices(&DBEAVER_KEY, &iv)
        .unwrap()
        .encrypt_padded::<Pkcs7>(&mut buffer, json.len())
        .unwrap()
        .to_vec();
    [&iv[..], &cipher].concat()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn places(os: Os) -> Places {
        Places {
            os,
            home: Some(PathBuf::from("/home/ada")),
            appdata: Some(PathBuf::from("C:/Users/ada/AppData/Roaming")),
            config: None,
            data: None,
        }
    }

    #[test]
    fn emplacement_du_pgpass() {
        assert_eq!(
            pgpass_path(&places(Os::Linux), None),
            Some(PathBuf::from("/home/ada/.pgpass"))
        );
        assert_eq!(
            pgpass_path(&places(Os::Windows), None),
            Some(PathBuf::from(
                "C:/Users/ada/AppData/Roaming/postgresql/pgpass.conf"
            ))
        );
        assert_eq!(
            pgpass_path(&places(Os::Mac), Some(PathBuf::from("/srv/pgpass"))),
            Some(PathBuf::from("/srv/pgpass"))
        );
    }

    #[test]
    fn valeurs_chiffrees_de_ssms() {
        let xml = r#"<ConnectionStringWithEncryptedPassword type="string">server=tcp:sql-dev,1435;user id=dev_app;password="AQAAANCMnd8BFdERjHoAwE";pooling=false</ConnectionStringWithEncryptedPassword>
<ConnectionStringWithEncryptedPassword type="string">data source=prod;integrated security=true</ConnectionStringWithEncryptedPassword>
<ConnectionStringWithEncryptedPassword type="string">server=b;uid=x;PWD=QUJD;</ConnectionStringWithEncryptedPassword>
<x>password="AQAAANCMnd8BFdERjHoAwE"</x>"#;
        assert_eq!(ssms_encrypted(xml), ["AQAAANCMnd8BFdERjHoAwE", "QUJD"]);
        // Hors Windows, DPAPI n'ouvre rien : aucun voisin.
        if !cfg!(windows) {
            assert_eq!(ssms_passwords(xml), None);
        }
    }

    #[test]
    fn texte_dechiffre_utf16_ou_utf8() {
        let utf16: Vec<u8> = "Dév#1".encode_utf16().flat_map(u16::to_le_bytes).collect();
        assert_eq!(plain_text(&utf16).as_deref(), Some("Dév#1"));
        assert_eq!(plain_text("Pass\0".as_bytes()).as_deref(), Some("Pass"));
        assert_eq!(plain_text(b""), None);
    }

    #[test]
    fn lignes_du_pgpass() {
        let text = "# commentaire\n\
                    pg-prod:5432:boutique:app:Pr0d\\:pass\r\n\
                    *:*:*:postgres:a:b\\\\c\n\
                    incomplete:5432\n\
                    \n";
        let entries = pgpass_entries(text);
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0].fields, ["pg-prod", "5432", "boutique", "app"]);
        assert_eq!(entries[0].password, "Pr0d:pass");
        assert_eq!(entries[1].fields, ["*", "*", "*", "postgres"]);
        // Après le quatrième « : », le reste est le mot de passe.
        assert_eq!(entries[1].password, "a:b\\c");
    }

    #[test]
    fn identifiants_de_dbeaver() {
        let json = r##"{"postgres-jdbc-1":{"#connection":{"user":"lecture","password":"motdepasse"}},"sqlite-2":{"#connection":{}}}"##;
        let iv = [7u8; 16];
        let bytes = dbeaver_encrypt(json, iv);
        let credentials = dbeaver_credentials(&bytes).unwrap();
        assert_eq!(
            credentials,
            [
                (
                    "postgres-jdbc-1".to_string(),
                    DbeaverCredential {
                        user: Some("lecture".into()),
                        password: Some("motdepasse".into()),
                    }
                ),
                ("sqlite-2".to_string(), DbeaverCredential::default()),
            ]
        );
        // Illisible (autre version, mot de passe principal) : rien.
        assert_eq!(dbeaver_credentials(&[&iv[..], &[1, 2, 3]].concat()), None);
        assert_eq!(dbeaver_credentials(&[1, 2, 3]), None);
    }

    #[test]
    fn coffre_de_workbench() {
        let text = "Mysql@db.local:3306\u{2}app\u{3}B0utique\r\nMysql@127.0.0.1:3306@bastion:22\u{2}root\u{3}R:o;t\nligne abîmée\n";
        let vault = workbench_vault(text);
        assert_eq!(vault.len(), 2);
        assert_eq!(vault["Mysql@db.local:3306\u{2}app"], "B0utique");
        assert_eq!(vault["Mysql@127.0.0.1:3306@bastion:22\u{2}root"], "R:o;t");
    }
}
