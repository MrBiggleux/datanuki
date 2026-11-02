//! Mots de passe des autres outils que l'import peut reprendre : fichier `.pgpass` du poste
//! (PostgreSQL), valeurs chiffrées par DPAPI des serveurs enregistrés de SSMS et coffre de
//! MySQL Workbench (`workbench_user_data.dat`). DPAPI ne se déchiffre que sous Windows, pour
//! le compte qui a chiffré : ailleurs, rien n'est trouvé et l'import demande les mots de passe.
//! Les formats sont lus ici (testés partout) ; la correspondance avec les connexions se fait
//! dans l'interface (`src/lib/connectionImport/`).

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

/// Mots de passe de SSMS déchiffrés, par valeur chiffrée (JSON), si DPAPI en ouvre au moins un.
pub fn ssms_passwords(text: &str) -> Option<String> {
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
    (!found.is_empty()).then(|| serde_json::Value::Object(found).to_string())
}

/// Coffre de MySQL Workbench (`workbench_user_data.dat` à côté de `connections.xml`),
/// déchiffré (JSON), s'il existe et que DPAPI l'ouvre.
pub fn workbench_passwords(connections: &Path) -> Option<String> {
    let dir = connections.parent()?;
    let bytes = std::fs::read(dir.join("workbench_user_data.dat")).ok()?;
    let plain = unprotect(&bytes)?;
    let vault = workbench_vault(&String::from_utf8_lossy(&plain));
    (!vault.is_empty()).then(|| serde_json::Value::Object(vault).to_string())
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
    fn coffre_de_workbench() {
        let text = "Mysql@db.local:3306\u{2}app\u{3}B0utique\r\nMysql@127.0.0.1:3306@bastion:22\u{2}root\u{3}R:o;t\nligne abîmée\n";
        let vault = workbench_vault(text);
        assert_eq!(vault.len(), 2);
        assert_eq!(vault["Mysql@db.local:3306\u{2}app"], "B0utique");
        assert_eq!(vault["Mysql@127.0.0.1:3306@bastion:22\u{2}root"], "R:o;t");
    }
}
