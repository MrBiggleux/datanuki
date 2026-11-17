//! Fichiers `tnsnames.ora` (Oracle) : alias et descripteurs, emplacements habituels du poste,
//! alias résolu au moment de la connexion. Le descripteur est passé tel quel au client
//! Oracle : il n'a pas besoin de connaître le dossier (`TNS_ADMIN`), et un `tnsnames.ora`
//! modifié est relu à la connexion suivante.

use std::path::{Path, PathBuf};
use std::sync::RwLock;

use serde::Serialize;

/// Dossier choisi dans les réglages (prioritaire sur les emplacements habituels).
static DIRECTORY: RwLock<Option<PathBuf>> = RwLock::new(None);

/// Fichiers inclus (`IFILE`) suivis au plus à cette profondeur (inclusions en boucle).
const MAX_INCLUDES: usize = 8;
/// Fichiers lus au plus pour un `tnsnames.ora` et ses inclusions.
const MAX_FILES: usize = 64;
/// Taille au plus d'un fichier lu (un `tnsnames.ora` fait quelques kilo-octets).
const MAX_FILE_SIZE: u64 = 4 * 1024 * 1024;

/// Alias d'un `tnsnames.ora` et son descripteur `(DESCRIPTION=…)`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TnsAlias {
    pub name: String,
    pub descriptor: String,
}

/// `tnsnames.ora` trouvé et ses alias, dans l'ordre du fichier (inclusions à leur place).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TnsFile {
    pub path: String,
    pub aliases: Vec<TnsAlias>,
}

/// Dossier choisi dans les réglages ; `None` : emplacements habituels seulement.
pub fn set_directory(dir: Option<PathBuf>) {
    *DIRECTORY.write().unwrap_or_else(|e| e.into_inner()) =
        dir.filter(|d| !d.as_os_str().is_empty());
}

/// Dossiers où chercher `tnsnames.ora`, dans l'ordre du client Oracle : dossier choisi,
/// `TNS_ADMIN`, `ORACLE_HOME/network/admin`, puis `network/admin` des Instant Client
/// trouvés dans le chemin des bibliothèques (PATH, LD_LIBRARY_PATH, DYLD_LIBRARY_PATH).
pub fn directories() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = DIRECTORY
        .read()
        .unwrap_or_else(|e| e.into_inner())
        .clone()
        .into_iter()
        .collect();
    dirs.extend(std::env::var_os("TNS_ADMIN").map(PathBuf::from));
    dirs.extend(
        std::env::var_os("ORACLE_HOME").map(|h| PathBuf::from(h).join("network").join("admin")),
    );
    for var in ["PATH", "LD_LIBRARY_PATH", "DYLD_LIBRARY_PATH"] {
        let Some(value) = std::env::var_os(var) else {
            continue;
        };
        for dir in std::env::split_paths(&value) {
            let client = ["oci.dll", "libclntsh.so", "libclntsh.dylib"]
                .iter()
                .any(|lib| dir.join(lib).is_file());
            if client {
                dirs.push(dir.join("network").join("admin"));
            }
        }
    }
    let mut seen = std::collections::HashSet::new();
    dirs.retain(|d| seen.insert(d.clone()));
    dirs
}

/// Premier `tnsnames.ora` des emplacements habituels.
pub fn locate() -> Option<PathBuf> {
    directories()
        .into_iter()
        .map(|d| d.join("tnsnames.ora"))
        .find(|f| f.is_file())
}

/// `tnsnames.ora` du poste et ses alias ; `None` s'il n'y en a pas.
pub fn find() -> Option<TnsFile> {
    let path = locate()?;
    Some(TnsFile {
        aliases: load(&path),
        path: path.to_string_lossy().into_owned(),
    })
}

/// Descripteur d'un alias du `tnsnames.ora` du poste ; `None` s'il n'y figure pas (le
/// client Oracle le cherchera alors lui-même : LDAP, autre configuration).
pub fn resolve(alias: &str) -> Option<String> {
    lookup(&load(&locate()?), alias)
}

/// Texte d'une connexion qui n'est qu'un nom d'alias (ni descripteur, ni EZConnect).
pub fn is_alias(text: &str) -> bool {
    let text = text.trim();
    text.starts_with(|c: char| c.is_ascii_alphabetic())
        && text
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-' | '$' | '#'))
}

/// Alias d'un fichier et de ceux qu'il inclut (`IFILE`, chemin relatif à son dossier).
/// Chaque fichier n'est lu qu'une fois : un fichier qui s'inclut plusieurs fois lui-même ne
/// multiplie pas les lectures (sinon exponentielles avec la profondeur).
pub fn load(path: &Path) -> Vec<TnsAlias> {
    let mut out = Vec::new();
    let mut seen = std::collections::HashSet::new();
    load_into(path, 0, &mut seen, &mut out);
    out
}

fn load_into(
    path: &Path,
    depth: usize,
    seen: &mut std::collections::HashSet<PathBuf>,
    out: &mut Vec<TnsAlias>,
) {
    let key = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    if seen.len() >= MAX_FILES || !seen.insert(key) {
        return;
    }
    let Some(bytes) = read_limited(path) else {
        return;
    };
    let text = String::from_utf8_lossy(&bytes);
    for entry in parse(&text) {
        match entry {
            Entry::Alias(alias) => out.push(alias),
            Entry::Include(file) if depth < MAX_INCLUDES => {
                let file = PathBuf::from(file.trim_matches(|c| c == '"' || c == '\''));
                let file = if file.is_relative() {
                    path.parent().unwrap_or(Path::new("")).join(file)
                } else {
                    file
                };
                load_into(&file, depth + 1, seen, out);
            }
            Entry::Include(_) => {}
        }
    }
}

/// Contenu d'un fichier ordinaire d'au plus `MAX_FILE_SIZE` octets (jamais un périphérique
/// comme `/dev/zero`, lu sans fin).
fn read_limited(path: &Path) -> Option<Vec<u8>> {
    use std::io::Read;
    let file = std::fs::File::open(path).ok()?;
    if !file.metadata().ok()?.is_file() {
        return None;
    }
    let mut bytes = Vec::new();
    file.take(MAX_FILE_SIZE + 1).read_to_end(&mut bytes).ok()?;
    (bytes.len() as u64 <= MAX_FILE_SIZE).then_some(bytes)
}

/// Élément d'un `tnsnames.ora`.
#[derive(Debug, PartialEq, Eq)]
enum Entry {
    Alias(TnsAlias),
    /// `IFILE = chemin` : fichier inclus.
    Include(String),
}

/// Alias (`NOM =` ou `A, B =` en début de ligne) suivis de leur descripteur entre
/// parenthèses ; commentaires `#` retirés, noms en majuscules (le client les compare sans
/// tenir compte de la casse).
fn parse(text: &str) -> Vec<Entry> {
    let clean: String = text
        .lines()
        .map(|line| line.split('#').next().unwrap_or_default())
        .collect::<Vec<_>>()
        .join("\n");
    let bytes = clean.as_bytes();
    let mut out = Vec::new();
    let mut i = 0;
    while i < bytes.len() {
        let Some(eq) = clean[i..].find('=').map(|p| p + i) else {
            break;
        };
        let names = clean[i..eq].rsplit('\n').next().unwrap_or_default().trim();
        let mut start = eq + 1;
        while start < bytes.len() && bytes[start].is_ascii_whitespace() {
            start += 1;
        }
        if bytes.get(start) != Some(&b'(') {
            // IFILE = chemin, ou ligne mal formée : ligne suivante.
            let end = clean[eq..].find('\n').map_or(clean.len(), |p| p + eq);
            if names.eq_ignore_ascii_case("ifile") {
                out.push(Entry::Include(clean[eq + 1..end].trim().to_string()));
            }
            i = end + 1;
            continue;
        }
        let mut depth = 0usize;
        let mut end = start;
        while end < bytes.len() {
            match bytes[end] {
                b'(' => depth += 1,
                b')' => {
                    depth -= 1;
                    if depth == 0 {
                        break;
                    }
                }
                _ => {}
            }
            end += 1;
        }
        let descriptor = compact(&clean[start..(end + 1).min(clean.len())]);
        for name in names.split(',').map(str::trim).filter(|n| !n.is_empty()) {
            out.push(Entry::Alias(TnsAlias {
                name: name.to_ascii_uppercase(),
                descriptor: descriptor.clone(),
            }));
        }
        i = end + 1;
    }
    out
}

/// Descripteur sur une ligne : blancs autour des parenthèses et des `=` retirés.
fn compact(descriptor: &str) -> String {
    let mut out = String::with_capacity(descriptor.len());
    let mut pending_space = false;
    for c in descriptor.chars() {
        if c.is_whitespace() {
            pending_space = true;
            continue;
        }
        if pending_space && !matches!(c, '(' | ')' | '=') && !out.ends_with(['(', ')', '=']) {
            out.push(' ');
        }
        pending_space = false;
        out.push(c);
    }
    out
}

/// Alias cherché sans tenir compte de la casse : nom exact, sinon sans domaine (`DWH` pour
/// `DWH.WORLD`, domaine par défaut de `sqlnet.ora`).
pub fn lookup(aliases: &[TnsAlias], alias: &str) -> Option<String> {
    let name = alias.trim().to_ascii_uppercase();
    let bare = |n: &str| n.split('.').next().unwrap_or_default().to_string();
    aliases
        .iter()
        .find(|a| a.name == name)
        .or_else(|| aliases.iter().find(|a| bare(&a.name) == bare(&name)))
        .map(|a| a.descriptor.clone())
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = "# Fichier fictif
DWH.WORLD =
  (DESCRIPTION =
    (ADDRESS = (PROTOCOL = TCP)(HOST = dwh-db.exemple.local)(PORT = 1521))
    (CONNECT_DATA = (SERVICE_NAME = DWH))  # commentaire
  )

RH, RH_SECOURS=(DESCRIPTION=(ADDRESS_LIST=(ADDRESS=(HOST=rh1)(PORT=1522))
  (ADDRESS=(HOST=rh2)(PORT=1522)))(CONNECT_DATA=(SID=RH)))
IFILE = commun.ora
ligne mal formée
";

    #[test]
    fn lit_les_alias_et_les_inclusions() {
        let entries = parse(SAMPLE);
        assert_eq!(entries.len(), 4);
        assert_eq!(
            entries[0],
            Entry::Alias(TnsAlias {
                name: "DWH.WORLD".into(),
                descriptor: "(DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=dwh-db.exemple.local)\
                             (PORT=1521))(CONNECT_DATA=(SERVICE_NAME=DWH)))"
                    .into(),
            })
        );
        let Entry::Alias(rh) = &entries[2] else {
            panic!("alias attendu")
        };
        assert_eq!(rh.name, "RH_SECOURS");
        assert!(rh.descriptor.ends_with("(CONNECT_DATA=(SID=RH)))"));
        assert_eq!(entries[3], Entry::Include("commun.ora".into()));
    }

    #[test]
    fn resout_un_alias() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("tnsnames.ora"), SAMPLE).unwrap();
        std::fs::write(
            dir.path().join("commun.ora"),
            "OUTILS = (DESCRIPTION=(ADDRESS=(HOST=outils)(PORT=1521))(CONNECT_DATA=(SERVICE_NAME=OUT)))\nIFILE=tnsnames.ora\n",
        )
        .unwrap();
        let aliases = load(&dir.path().join("tnsnames.ora"));
        // Inclusion en boucle : bornée.
        assert!(aliases.iter().any(|a| a.name == "OUTILS"));
        assert!(lookup(&aliases, "dwh")
            .unwrap()
            .contains("dwh-db.exemple.local"));
        assert!(lookup(&aliases, "rh").unwrap().contains("rh1"));
        assert_eq!(lookup(&aliases, "INCONNU"), None);

        set_directory(Some(dir.path().to_path_buf()));
        assert_eq!(locate(), Some(dir.path().join("tnsnames.ora")));
        assert!(resolve("outils").unwrap().contains("SERVICE_NAME=OUT"));
        set_directory(None);
    }

    #[test]
    fn inclusions_lues_une_seule_fois() {
        let dir = tempfile::tempdir().unwrap();
        // Six inclusions de lui-même : 6^8 lectures sans garde-fou.
        let text = format!(
            "SEUL = (DESCRIPTION=(ADDRESS=(HOST=h)(PORT=1521))(CONNECT_DATA=(SERVICE_NAME=S)))\n{}",
            "IFILE = tnsnames.ora\n".repeat(6)
        );
        std::fs::write(dir.path().join("tnsnames.ora"), text).unwrap();
        let aliases = load(&dir.path().join("tnsnames.ora"));
        assert_eq!(aliases.len(), 1);
        #[cfg(unix)]
        {
            std::fs::write(dir.path().join("zero.ora"), "IFILE = /dev/zero\n").unwrap();
            assert!(load(&dir.path().join("zero.ora")).is_empty());
        }
    }

    #[test]
    fn reconnait_un_alias() {
        assert!(is_alias("DWH"));
        assert!(is_alias("dwh.world"));
        assert!(!is_alias("//hote:1521/service"));
        assert!(!is_alias("hote:1521/service"));
        assert!(!is_alias("(DESCRIPTION=(ADDRESS=(HOST=h)))"));
        assert!(!is_alias(""));
    }
}
