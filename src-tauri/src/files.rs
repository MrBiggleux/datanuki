//! Fichiers .sql : lecture avec détection de l'encodage (BOM UTF-8, UTF-16 des scripts
//! exportés par SSMS, sinon UTF-8, et Windows-1252 en dernier recours) ; écriture dans
//! l'encodage d'origine ; date de modification pour repérer les changements faits ailleurs.

use std::path::Path;
use std::time::UNIX_EPOCH;

use datanuki_core::{err, Error};
use encoding_rs::{UTF_16BE, UTF_16LE, WINDOWS_1252};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum FileEncoding {
    #[serde(rename = "utf-8")]
    Utf8,
    /// UTF-8 précédé d'un BOM (fichiers enregistrés par certains éditeurs Windows).
    #[serde(rename = "utf-8-bom")]
    Utf8Bom,
    #[serde(rename = "utf-16le")]
    Utf16le,
    #[serde(rename = "utf-16be")]
    Utf16be,
    #[serde(rename = "windows-1252")]
    Windows1252,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SqlFile {
    pub path: String,
    pub name: String,
    pub text: String,
    pub encoding: FileEncoding,
    /// Dernière modification, en millisecondes.
    pub modified: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileInfo {
    pub path: String,
    pub name: String,
    pub modified: i64,
}

fn name_of(path: &Path) -> String {
    path.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default()
}

/// Dernière modification d'un fichier, en millisecondes ; `None` s'il n'existe pas.
pub fn modified(path: &Path) -> Option<i64> {
    let time = std::fs::metadata(path).ok()?.modified().ok()?;
    Some(time.duration_since(UNIX_EPOCH).ok()?.as_millis() as i64)
}

/// Texte d'un fichier et encodage reconnu.
pub fn decode(bytes: &[u8]) -> (String, FileEncoding) {
    if let Some(rest) = bytes.strip_prefix(b"\xEF\xBB\xBF") {
        return (
            String::from_utf8_lossy(rest).into_owned(),
            FileEncoding::Utf8Bom,
        );
    }
    if let Some(rest) = bytes.strip_prefix(b"\xFF\xFE") {
        return (
            UTF_16LE.decode_without_bom_handling(rest).0.into_owned(),
            FileEncoding::Utf16le,
        );
    }
    if let Some(rest) = bytes.strip_prefix(b"\xFE\xFF") {
        return (
            UTF_16BE.decode_without_bom_handling(rest).0.into_owned(),
            FileEncoding::Utf16be,
        );
    }
    match std::str::from_utf8(bytes) {
        Ok(text) => (text.to_string(), FileEncoding::Utf8),
        Err(_) => (
            WINDOWS_1252
                .decode_without_bom_handling(bytes)
                .0
                .into_owned(),
            FileEncoding::Windows1252,
        ),
    }
}

/// Octets d'un texte dans l'encodage voulu (avec son BOM s'il en a un).
pub fn encode(text: &str, encoding: FileEncoding) -> Vec<u8> {
    match encoding {
        FileEncoding::Utf8 => text.as_bytes().to_vec(),
        FileEncoding::Utf8Bom => [b"\xEF\xBB\xBF".as_slice(), text.as_bytes()].concat(),
        FileEncoding::Utf16le => {
            let mut bytes = vec![0xFF, 0xFE];
            bytes.extend(text.encode_utf16().flat_map(|u| u.to_le_bytes()));
            bytes
        }
        FileEncoding::Utf16be => {
            let mut bytes = vec![0xFE, 0xFF];
            bytes.extend(text.encode_utf16().flat_map(|u| u.to_be_bytes()));
            bytes
        }
        FileEncoding::Windows1252 => {
            let (bytes, _, unmappable) = WINDOWS_1252.encode(text);
            // Un caractère hors de Windows-1252 serait perdu : UTF-8 à la place.
            if unmappable {
                text.as_bytes().to_vec()
            } else {
                bytes.into_owned()
            }
        }
    }
}

pub fn read(path: &Path) -> Result<SqlFile, Error> {
    let bytes = std::fs::read(path).map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => err!(FileNotFound).subject(path.display().to_string()),
        _ => Error::from(e),
    })?;
    let (text, encoding) = decode(&bytes);
    Ok(SqlFile {
        path: path.display().to_string(),
        name: name_of(path),
        text,
        encoding,
        modified: modified(path).unwrap_or_default(),
    })
}

pub fn write(path: &Path, text: &str, encoding: FileEncoding) -> Result<FileInfo, Error> {
    replace(path, &encode(text, encoding))?;
    Ok(FileInfo {
        path: path.display().to_string(),
        name: name_of(path),
        modified: modified(path).unwrap_or_default(),
    })
}

/// Fichier binaire (image d'un diagramme…), écrit comme `write`.
pub fn write_bytes(path: &Path, bytes: &[u8]) -> Result<FileInfo, Error> {
    replace(path, bytes)?;
    Ok(FileInfo {
        path: path.display().to_string(),
        name: name_of(path),
        modified: modified(path).unwrap_or_default(),
    })
}

/// Écriture atomique : fichier temporaire à côté, puis renommage. Le fichier temporaire a un
/// nom imprévisible et il est créé en exclusivité (`create_new`, qui ne suit jamais un lien
/// symbolique) : un lien déposé à l'avance dans le dossier (dépôt Git, bibliothèque d'équipe)
/// ne peut pas détourner l'écriture vers un autre fichier.
fn replace(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    let dir = path.parent().unwrap_or(Path::new("."));
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let tmp = dir.join(format!(
        ".{name}.{}.datanuki-tmp",
        uuid::Uuid::new_v4().simple()
    ));
    let written = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&tmp)
        .and_then(|mut file| {
            file.write_all(bytes)?;
            file.sync_all()
        })
        .and_then(|()| std::fs::rename(&tmp, path));
    if written.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    written
}

/// « C%3A%5Cdiagrammes%5Cventes.png » → « C:\diagrammes\ventes.png » (chemin passé dans un
/// en-tête, qui n'accepte que l'ASCII).
pub fn percent_decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        let hex = |b: u8| (b as char).to_digit(16);
        match (bytes[i], bytes.get(i + 1), bytes.get(i + 2)) {
            (b'%', Some(&h), Some(&l)) if hex(h).is_some() && hex(l).is_some() => {
                out.push((hex(h).unwrap() * 16 + hex(l).unwrap()) as u8);
                i += 3;
            }
            (b, _, _) => {
                out.push(b);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[test]
    fn writing_never_follows_a_planted_link() {
        let dir = tempfile::tempdir().unwrap();
        let victim = dir.path().join("victim.txt");
        std::fs::write(&victim, "intact").unwrap();
        let script = dir.path().join("deploy.sql");
        std::fs::write(&script, "SELECT 1;").unwrap();
        // Ancien nom du fichier temporaire, remplacé par un lien vers un autre fichier.
        std::os::unix::fs::symlink(&victim, dir.path().join("deploy.sql.datanuki-tmp")).unwrap();
        write(&script, "DROP TABLE x;", FileEncoding::Utf8).unwrap();
        assert_eq!(std::fs::read_to_string(&victim).unwrap(), "intact");
        assert_eq!(std::fs::read_to_string(&script).unwrap(), "DROP TABLE x;");
        // Aucun fichier temporaire laissé derrière.
        let left: Vec<_> = std::fs::read_dir(dir.path())
            .unwrap()
            .flatten()
            .filter(|e| e.file_name().to_string_lossy().ends_with(".datanuki-tmp"))
            .filter(|e| !e.file_type().unwrap().is_symlink())
            .collect();
        assert!(left.is_empty());
    }

    #[test]
    fn percent_decoding() {
        assert_eq!(
            percent_decode("C%3A%5Cdiagrammes%5Cvente%CC%81s.png"),
            "C:\\diagrammes\\vente\u{301}s.png"
        );
        assert_eq!(percent_decode("/tmp/a%2"), "/tmp/a%2");
    }

    #[test]
    fn encodings_round_trip() {
        let text = "SELECT 'café', N'Ђорђе' FROM dual;\n";
        for encoding in [
            FileEncoding::Utf8,
            FileEncoding::Utf8Bom,
            FileEncoding::Utf16le,
            FileEncoding::Utf16be,
        ] {
            assert_eq!(
                decode(&encode(text, encoding)),
                (text.to_string(), encoding)
            );
        }
        // Windows-1252 : accents d'un vieux script ; un caractère cyrillique bascule en UTF-8.
        let latin = "SELECT 'café';";
        let bytes = encode(latin, FileEncoding::Windows1252);
        assert_eq!(bytes.len(), latin.chars().count());
        assert_eq!(
            decode(&bytes),
            (latin.to_string(), FileEncoding::Windows1252)
        );
        assert_eq!(
            decode(&encode(text, FileEncoding::Windows1252)).1,
            FileEncoding::Utf8
        );
    }

    #[test]
    fn encoding_names_match_the_interface() {
        // Mêmes noms que `FileEncoding` dans src/lib/types.ts.
        let names = [
            FileEncoding::Utf8,
            FileEncoding::Utf8Bom,
            FileEncoding::Utf16le,
            FileEncoding::Utf16be,
            FileEncoding::Windows1252,
        ]
        .map(|e| serde_json::to_string(&e).unwrap());
        assert_eq!(
            names,
            [
                "\"utf-8\"",
                "\"utf-8-bom\"",
                "\"utf-16le\"",
                "\"utf-16be\"",
                "\"windows-1252\""
            ]
        );
    }

    #[test]
    fn read_write_and_modified() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("rapport.sql");
        assert!(modified(&path).is_none());
        assert_eq!(
            read(&path).unwrap_err().code,
            datanuki_core::ErrorCode::FileNotFound
        );
        let info = write(&path, "SELECT 1;", FileEncoding::Utf16le).unwrap();
        assert_eq!(info.name, "rapport.sql");
        assert!(info.modified > 0);
        let file = read(&path).unwrap();
        assert_eq!(file.text, "SELECT 1;");
        assert_eq!(file.encoding, FileEncoding::Utf16le);
        assert_eq!(file.modified, info.modified);
    }
}
