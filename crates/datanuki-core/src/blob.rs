//! Nature des documents rangés dans une archive ZIP (Word, Excel, PowerPoint, OpenDocument,
//! EPUB), que les premiers octets ne disent pas : lue dans le répertoire central de l'archive.
//! L'aperçu d'une valeur binaire envoyé à l'interface la porte (`blob_preview`), pour afficher
//! « Document Word » plutôt que « Archive ZIP » dans la grille. Même lecture que `zipKind`
//! de `src/lib/zip.ts` (modifier les deux ensemble). De même pour les conteneurs OLE (Word,
//! Excel, PowerPoint 97-2003, messages Outlook) : noms des flux, comme `oleKind` de
//! `src/lib/oleDocs.ts`.

use crate::types::{hex_preview, sized_preview};

const LOCAL_HEADER: u32 = 0x0403_4b50;
const CENTRAL_HEADER: u32 = 0x0201_4b50;
const END_OF_CENTRAL: u32 = 0x0605_4b50;

fn u16_at(bytes: &[u8], at: usize) -> Option<usize> {
    Some(u16::from_le_bytes(bytes.get(at..at + 2)?.try_into().ok()?) as usize)
}

fn u32_at(bytes: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_le_bytes(bytes.get(at..at + 4)?.try_into().ok()?))
}

/// Noms des fichiers d'une archive ZIP, et le contenu de `mimetype` (OpenDocument, EPUB) s'il
/// est rangé sans compression comme le veut la norme.
fn zip_names(bytes: &[u8]) -> Option<(Vec<String>, Option<String>)> {
    if u32_at(bytes, 0)? != LOCAL_HEADER {
        return None;
    }
    // Fin du répertoire central : dans les 22 + 65 535 derniers octets (commentaire compris).
    let floor = bytes.len().saturating_sub(22 + 65_535);
    let end = (floor..=bytes.len().checked_sub(22)?)
        .rev()
        .find(|&at| u32_at(bytes, at) == Some(END_OF_CENTRAL))?;
    let count = u16_at(bytes, end + 10)?;
    let mut at = u32_at(bytes, end + 16)? as usize;
    let mut names = Vec::with_capacity(count.min(4096));
    let mut mimetype = None;
    for _ in 0..count.min(4096) {
        if u32_at(bytes, at)? != CENTRAL_HEADER {
            break;
        }
        let method = u16_at(bytes, at + 10)?;
        let size = u32_at(bytes, at + 24)? as usize;
        let name_len = u16_at(bytes, at + 28)?;
        let extra_len = u16_at(bytes, at + 30)?;
        let comment_len = u16_at(bytes, at + 32)?;
        let local = u32_at(bytes, at + 42)? as usize;
        let name = String::from_utf8_lossy(bytes.get(at + 46..at + 46 + name_len)?).into_owned();
        if name == "mimetype" && method == 0 && size < 256 {
            let start = local + 30 + u16_at(bytes, local + 26)? + u16_at(bytes, local + 28)?;
            mimetype = bytes
                .get(start..start + size)
                .map(|m| String::from_utf8_lossy(m).trim().to_string());
        }
        names.push(name);
        at += 46 + name_len + extra_len + comment_len;
    }
    Some((names, mimetype))
}

/// Nature d'un document rangé dans une archive ZIP (`docx`, `xlsx`, `pptx`, `odt`, `ods`,
/// `odp`, `epub`), `zip` pour une autre archive, `None` si ce n'en est pas une.
pub fn zip_kind(bytes: &[u8]) -> Option<&'static str> {
    let (names, mimetype) = zip_names(bytes)?;
    let has = |name: &str| names.iter().any(|n| n == name);
    let kind = match mimetype.as_deref() {
        Some("application/vnd.oasis.opendocument.text") => "odt",
        Some("application/vnd.oasis.opendocument.spreadsheet") => "ods",
        Some("application/vnd.oasis.opendocument.presentation") => "odp",
        Some("application/epub+zip") => "epub",
        _ if has("word/document.xml") => "docx",
        _ if has("xl/workbook.xml") => "xlsx",
        _ if has("ppt/presentation.xml") => "pptx",
        _ => "zip",
    };
    Some(kind)
}

const OLE_SIGNATURE: [u8; 8] = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const END_OF_CHAIN: u32 = 0xffff_fffe;

/// Noms des entrées d'un conteneur OLE (Compound File Binary) : répertoire lu en suivant sa
/// chaîne de secteurs dans la FAT (secteurs de FAT de l'en-tête seulement : 109 au plus, soit
/// des fichiers jusqu'à ~7 Mo en secteurs de 512 octets, au-delà : `None`).
fn ole_names(bytes: &[u8]) -> Option<Vec<String>> {
    if bytes.get(..8)? != OLE_SIGNATURE {
        return None;
    }
    let shift = u16_at(bytes, 0x1e)?;
    if !(7..=16).contains(&shift) {
        return None;
    }
    let size = 1usize << shift;
    let sector = |n: u32| bytes.get(size * (n as usize + 1)..size * (n as usize + 2));
    let fat_count = (u32_at(bytes, 0x2c)? as usize).min(109);
    let mut fat = Vec::new();
    for i in 0..fat_count {
        let data = sector(u32_at(bytes, 0x4c + i * 4)?)?;
        fat.extend(
            data.as_chunks::<4>()
                .0
                .iter()
                .map(|c| u32::from_le_bytes(*c)),
        );
    }
    let mut names = Vec::new();
    let mut at = u32_at(bytes, 0x30)?;
    let mut seen = 0;
    while at != END_OF_CHAIN && seen < 4096 {
        let Some(data) = sector(at) else { break };
        for entry in data.as_chunks::<128>().0 {
            let len = (u16_at(entry, 0x40)? / 2).saturating_sub(1).min(31);
            let units: Vec<u16> = entry[..len * 2]
                .as_chunks::<2>()
                .0
                .iter()
                .map(|c| u16::from_le_bytes(*c))
                .collect();
            if entry[0x42] != 0 {
                names.push(String::from_utf16_lossy(&units));
            }
        }
        at = *fat.get(at as usize)?;
        seen += 1;
    }
    Some(names)
}

/// Nature d'un conteneur OLE (`doc`, `xls`, `ppt`, `msg`), `None` si ce n'en est pas un ou si
/// ses flux ne la disent pas.
pub fn ole_kind(bytes: &[u8]) -> Option<&'static str> {
    let names = ole_names(bytes)?;
    let has = |name: &str| names.iter().any(|n| n.eq_ignore_ascii_case(name));
    if has("WordDocument") {
        Some("doc")
    } else if has("Workbook") || has("Book") {
        Some("xls")
    } else if has("PowerPoint Document") {
        Some("ppt")
    } else if names.iter().any(|n| n.starts_with("__substg1.0_")) {
        Some("msg")
    } else {
        None
    }
}

/// Aperçu d'une valeur binaire pour l'interface : les premiers octets en hexadécimal, la
/// taille, et la nature d'une archive ou d'un conteneur OLE (« 0x504B0304… (18342 octets,
/// docx) »).
pub fn blob_preview(bytes: &[u8]) -> String {
    with_kind(
        hex_preview(bytes),
        zip_kind(bytes).or_else(|| ole_kind(bytes)),
    )
}

/// `blob_preview` d'un document de `size` octets dont seul le début est lu.
pub fn partial_preview(head: &[u8], size: usize) -> String {
    with_kind(sized_preview(head, size), head_kind(head))
}

/// Nature d'une archive d'après les fichiers qu'elle range en premier : son répertoire, à la
/// fin, n'est pas lu. Les logiciels de bureautique écrivent le document principal (ou
/// `mimetype`) parmi les premiers. `None` si rien ne la dit.
fn head_kind(head: &[u8]) -> Option<&'static str> {
    if u32_at(head, 0)? != LOCAL_HEADER {
        return None;
    }
    let has = |text: &str| head.windows(text.len()).any(|w| w == text.as_bytes());
    [
        ("application/vnd.oasis.opendocument.text", "odt"),
        ("application/vnd.oasis.opendocument.spreadsheet", "ods"),
        ("application/vnd.oasis.opendocument.presentation", "odp"),
        ("application/epub+zip", "epub"),
        ("word/", "docx"),
        ("xl/", "xlsx"),
        ("ppt/", "pptx"),
    ]
    .into_iter()
    .find(|(text, _)| has(text))
    .map(|(_, kind)| kind)
}

fn with_kind(preview: String, kind: Option<&'static str>) -> String {
    match kind {
        Some(kind) if preview.ends_with(" octets)") => {
            format!("{}, {kind})", &preview[..preview.len() - 1])
        }
        _ => preview,
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    /// Archive ZIP sans compression (fichiers rangés tels quels), pour les tests.
    pub(crate) fn stored_zip(files: &[(&str, &[u8])]) -> Vec<u8> {
        let mut out = Vec::new();
        let mut central = Vec::new();
        for (name, data) in files {
            let offset = out.len() as u32;
            let mut header = Vec::new();
            header.extend(LOCAL_HEADER.to_le_bytes());
            header.extend([20, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
            header.extend(0u32.to_le_bytes()); // CRC non vérifié par la lecture
            header.extend((data.len() as u32).to_le_bytes());
            header.extend((data.len() as u32).to_le_bytes());
            header.extend((name.len() as u16).to_le_bytes());
            header.extend(0u16.to_le_bytes());
            out.extend(&header);
            out.extend(name.as_bytes());
            out.extend(*data);
            central.extend(CENTRAL_HEADER.to_le_bytes());
            central.extend([20, 0, 20, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
            central.extend(0u32.to_le_bytes());
            central.extend((data.len() as u32).to_le_bytes());
            central.extend((data.len() as u32).to_le_bytes());
            central.extend((name.len() as u16).to_le_bytes());
            central.extend([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
            central.extend(offset.to_le_bytes());
            central.extend(name.as_bytes());
        }
        let start = out.len() as u32;
        out.extend(&central);
        out.extend(END_OF_CENTRAL.to_le_bytes());
        out.extend([0, 0, 0, 0]);
        out.extend((files.len() as u16).to_le_bytes());
        out.extend((files.len() as u16).to_le_bytes());
        out.extend((central.len() as u32).to_le_bytes());
        out.extend(start.to_le_bytes());
        out.extend([0, 0]);
        out
    }

    #[test]
    fn kinds_from_the_first_bytes() {
        let xml: &[u8] = b"<?xml version=\"1.0\"?><root/>";
        let docx = stored_zip(&[("[Content_Types].xml", xml), ("word/document.xml", xml)]);
        assert!(partial_preview(&docx[..120], 90_000).ends_with("… (90000 octets, docx)"));
        let zip = stored_zip(&[("a.txt", xml)]);
        assert!(partial_preview(&zip[..40], 90_000).ends_with("… (90000 octets)"));
        assert!(partial_preview(b"\x89PNG", 90_000).starts_with("0x89504E47… (90000"));
    }

    #[test]
    fn office_and_opendocument_kinds() {
        let xml: &[u8] = b"<?xml version=\"1.0\"?><root/>";
        let docx = stored_zip(&[("[Content_Types].xml", xml), ("word/document.xml", xml)]);
        assert_eq!(zip_kind(&docx), Some("docx"));
        let xlsx = stored_zip(&[("[Content_Types].xml", xml), ("xl/workbook.xml", xml)]);
        assert_eq!(zip_kind(&xlsx), Some("xlsx"));
        let odt = stored_zip(&[
            ("mimetype", b"application/vnd.oasis.opendocument.text"),
            ("content.xml", xml),
        ]);
        assert_eq!(zip_kind(&odt), Some("odt"));
        assert_eq!(
            zip_kind(&stored_zip(&[("notes.txt", b"bonjour")])),
            Some("zip")
        );
        assert_eq!(zip_kind(b"%PDF-1.4"), None);
        assert_eq!(zip_kind(b"PK\x03\x04 tronque"), None);
        // Aperçu : la nature après la taille.
        assert!(blob_preview(&docx).ends_with(&format!("({} octets, docx)", docx.len())));
        assert_eq!(blob_preview(&[0xde, 0xad]), "0xDEAD");
    }

    /// Conteneur OLE minimal : en-tête, un secteur de FAT, un secteur de répertoire.
    fn ole(names: &[&str]) -> Vec<u8> {
        let mut out = vec![0u8; 512 * 3];
        out[..8].copy_from_slice(&OLE_SIGNATURE);
        out[0x1e..0x20].copy_from_slice(&9u16.to_le_bytes());
        out[0x2c..0x30].copy_from_slice(&1u32.to_le_bytes());
        out[0x30..0x34].copy_from_slice(&1u32.to_le_bytes());
        out[0x4c..0x50].copy_from_slice(&0u32.to_le_bytes());
        for i in 1..109 {
            out[0x4c + i * 4..0x50 + i * 4].copy_from_slice(&u32::MAX.to_le_bytes());
        }
        let fat = &mut out[512..1024];
        fat.fill(0xff);
        fat[..4].copy_from_slice(&0xffff_fffdu32.to_le_bytes());
        fat[4..8].copy_from_slice(&END_OF_CHAIN.to_le_bytes());
        for (i, name) in ["Root Entry"].iter().chain(names).enumerate() {
            let entry = &mut out[1024 + i * 128..1024 + (i + 1) * 128];
            let units: Vec<u16> = name.encode_utf16().collect();
            for (j, u) in units.iter().enumerate() {
                entry[j * 2..j * 2 + 2].copy_from_slice(&u.to_le_bytes());
            }
            entry[0x40..0x42].copy_from_slice(&((units.len() as u16 + 1) * 2).to_le_bytes());
            entry[0x42] = if i == 0 { 5 } else { 2 };
        }
        out
    }

    #[test]
    fn ole_kinds() {
        assert_eq!(ole_kind(&ole(&["WordDocument", "1Table"])), Some("doc"));
        assert_eq!(ole_kind(&ole(&["Workbook"])), Some("xls"));
        assert_eq!(ole_kind(&ole(&["PowerPoint Document"])), Some("ppt"));
        assert_eq!(ole_kind(&ole(&["__substg1.0_0037001F"])), Some("msg"));
        assert_eq!(ole_kind(&ole(&["Autre"])), None);
        assert_eq!(ole_kind(b"\xd0\xcf tronque"), None);
        let doc = ole(&["WordDocument"]);
        assert!(blob_preview(&doc).ends_with(&format!("({} octets, doc)", doc.len())));
    }
}
