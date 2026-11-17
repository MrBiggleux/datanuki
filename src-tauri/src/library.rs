//! Bibliothèque d'équipe : snippets partagés dans un dossier (en pratique le clone d'un dépôt
//! Git), un fichier `.sql` par snippet, ses sous-dossiers comme dossiers du panneau. En-tête
//! de commentaires facultatif (`-- name:`, `-- provider:`, `-- description:`, `-- icon:`,
//! `-- color:`), puis le SQL. Datanuki lit et écrit les fichiers ; Git (pull, commit, push)
//! reste à l'utilisateur : ni bibliothèque Git embarquée, ni identifiants.

use std::path::{Component, Path, PathBuf};

use datanuki_core::{err, Error};

use crate::files::{self, FileEncoding};
use crate::snippets::Snippet;

/// Préfixe des identifiants (chemin relatif du fichier) : distingue les snippets d'équipe.
pub const ID_PREFIX: &str = "team:";

/// Fichiers lus au plus, et taille au plus d'un fichier (un dépôt mal choisi ne fige rien).
const MAX_FILES: usize = 5000;
const MAX_SIZE: u64 = 1024 * 1024;

/// Champs de l'en-tête reconnus.
const KEYS: [&str; 5] = ["name", "provider", "description", "icon", "color"];

/// Snippets du dossier, sous-dossiers compris (dossiers cachés, comme `.git`, ignorés).
pub fn list(dir: &Path) -> Result<Vec<Snippet>, Error> {
    if !dir.is_dir() {
        return Err(err!(FileNotFound).subject(dir.display().to_string()));
    }
    let mut out = Vec::new();
    let mut stack = vec![dir.to_path_buf()];
    while let Some(current) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&current) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let name = entry.file_name().to_string_lossy().into_owned();
            // Liens symboliques ignorés : un lien vers `/` (parcours de tout le disque) ou
            // vers `/dev/zero` (lecture sans fin) ne doit pas sortir de la bibliothèque.
            // `file_type` ne suit pas les liens, contrairement à `is_dir` ou `metadata`.
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            if name.starts_with('.') || kind.is_symlink() {
                continue;
            }
            if kind.is_dir() {
                stack.push(path);
            } else if kind.is_file()
                && is_sql(&path)
                && entry.metadata().is_ok_and(|m| m.len() <= MAX_SIZE)
                && out.len() < MAX_FILES
            {
                if let Ok(snippet) = read(dir, &path) {
                    out.push(snippet);
                }
            }
        }
    }
    out.sort_by(|a, b| a.id.cmp(&b.id));
    Ok(out)
}

fn is_sql(path: &Path) -> bool {
    path.extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("sql"))
}

/// Chemin relatif (`a/b/nom.sql`), séparateurs `/` quel que soit le système.
fn relative(dir: &Path, path: &Path) -> String {
    path.strip_prefix(dir)
        .unwrap_or(path)
        .components()
        .map(|c| c.as_os_str().to_string_lossy().into_owned())
        .collect::<Vec<_>>()
        .join("/")
}

/// Snippet d'un fichier : en-tête, SQL, dossier d'après son emplacement.
fn read(dir: &Path, path: &Path) -> Result<Snippet, Error> {
    let file = files::read(path)?;
    let rel = relative(dir, path);
    let (header, sql) = split_header(&file.text);
    let field = |key: &str| {
        header
            .iter()
            .find(|(k, _)| k == key)
            .map(|(_, v)| v.clone())
            .filter(|v| !v.is_empty())
    };
    let stem = path
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default();
    let folder = rel.rsplit_once('/').map(|(folder, _)| folder.to_string());
    Ok(Snippet {
        id: format!("{ID_PREFIX}{rel}"),
        name: field("name").unwrap_or(stem),
        sql,
        folder,
        provider: field("provider").and_then(|p| serde_json::from_value(p.into()).ok()),
        connection_id: String::new(),
        description: field("description"),
        icon: field("icon"),
        color: field("color"),
        created_at: file.modified,
        updated_at: file.modified,
    })
}

/// En-tête (`-- clé: valeur` en tête du fichier, clés connues) et SQL qui suit.
fn split_header(text: &str) -> (Vec<(String, String)>, String) {
    let mut header = Vec::new();
    let mut rest = text;
    loop {
        let (line, after) = rest.split_once('\n').unwrap_or((rest, ""));
        let parsed = line
            .trim_end_matches('\r')
            .strip_prefix("--")
            .and_then(|l| l.split_once(':'))
            .map(|(k, v)| (k.trim().to_ascii_lowercase(), v.trim().to_string()))
            .filter(|(k, _)| KEYS.contains(&k.as_str()));
        match parsed {
            Some(pair) if !line.is_empty() => {
                header.push(pair);
                rest = after;
            }
            _ => break,
        }
    }
    // Ligne vide entre l'en-tête et le SQL.
    let sql = if header.is_empty() {
        rest
    } else {
        rest.strip_prefix("\r\n")
            .or_else(|| rest.strip_prefix('\n'))
            .unwrap_or(rest)
    };
    (header, sql.trim_end().to_string())
}

/// Texte du fichier d'un snippet : en-tête (champs renseignés seulement), ligne vide, SQL.
fn render(snippet: &Snippet) -> String {
    let mut out = format!("-- name: {}\n", one_line(&snippet.name));
    if let Some(provider) = snippet.provider {
        if let Ok(serde_json::Value::String(p)) = serde_json::to_value(provider) {
            out.push_str(&format!("-- provider: {p}\n"));
        }
    }
    for (key, value) in [
        ("description", &snippet.description),
        ("icon", &snippet.icon),
        ("color", &snippet.color),
    ] {
        if let Some(v) = value.as_deref().filter(|v| !v.trim().is_empty()) {
            out.push_str(&format!("-- {key}: {}\n", one_line(v)));
        }
    }
    out.push('\n');
    out.push_str(snippet.sql.trim_end());
    out.push('\n');
    out
}

fn one_line(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Nom de fichier ou de dossier sans caractère interdit (Windows compris).
fn safe_part(text: &str) -> String {
    let cleaned: String = text
        .trim()
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            c if c.is_control() => '_',
            c => c,
        })
        .collect();
    let cleaned = cleaned.trim_matches(['.', ' ']).to_string();
    if cleaned.is_empty() {
        "snippet".into()
    } else {
        cleaned
    }
}

/// Fichier d'un snippet d'après son dossier et son nom, dans `dir`.
fn target_path(dir: &Path, snippet: &Snippet) -> PathBuf {
    let mut path = dir.to_path_buf();
    for part in snippet
        .folder
        .as_deref()
        .unwrap_or_default()
        .split('/')
        .filter(|p| !p.trim().is_empty())
    {
        path.push(safe_part(part));
    }
    path.push(format!("{}.sql", safe_part(&snippet.name)));
    path
}

/// Fichier désigné par un identifiant, s'il reste dans le dossier (pas de `..`).
fn path_of(dir: &Path, id: &str) -> Option<PathBuf> {
    let rel = Path::new(id.strip_prefix(ID_PREFIX)?);
    let inside = rel.components().all(|c| matches!(c, Component::Normal(_)));
    inside.then(|| dir.join(rel))
}

/// Écrit un snippet : fichier créé, réécrit ou renommé (nom ou dossier changés), encodage
/// d'un fichier existant gardé. Rend le snippet relu (identifiant = nouveau chemin).
pub fn save(dir: &Path, snippet: Snippet) -> Result<Snippet, Error> {
    if !dir.is_dir() {
        return Err(err!(FileNotFound).subject(dir.display().to_string()));
    }
    let previous = path_of(dir, &snippet.id).filter(|p| p.is_file());
    let mut target = target_path(dir, &snippet);
    // Autre fichier déjà à cet emplacement : nom suivi d'un numéro.
    let mut n = 2;
    while target.exists() && previous.as_deref() != Some(target.as_path()) {
        let stem = safe_part(&snippet.name);
        target.set_file_name(format!("{stem} ({n}).sql"));
        n += 1;
    }
    let encoding = previous
        .as_deref()
        .and_then(|p| files::read(p).ok())
        .map_or(FileEncoding::Utf8, |f| f.encoding);
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent)?;
    }
    files::write(&target, &render(&snippet), encoding)?;
    if let Some(old) = previous.filter(|p| *p != target) {
        std::fs::remove_file(old)?;
    }
    read(dir, &target)
}

/// Supprime le fichier d'un snippet.
pub fn delete(dir: &Path, id: &str) -> Result<(), Error> {
    let path = path_of(dir, id).ok_or_else(|| err!(FileNotFound).subject(id))?;
    std::fs::remove_file(&path).map_err(Error::from)
}

#[cfg(test)]
mod tests {
    use super::*;
    use datanuki_core::types::Provider;

    fn snippet(name: &str, folder: Option<&str>) -> Snippet {
        Snippet {
            id: String::new(),
            name: name.into(),
            sql: "SELECT *\nFROM dual".into(),
            folder: folder.map(Into::into),
            provider: Some(Provider::Oracle),
            connection_id: String::new(),
            description: Some("Pour\nvoir".into()),
            icon: None,
            color: Some("blue".into()),
            created_at: 0,
            updated_at: 0,
        }
    }

    #[test]
    fn lit_un_dossier_d_equipe() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::create_dir_all(root.join("Oracle/Tailles")).unwrap();
        std::fs::create_dir_all(root.join(".git")).unwrap();
        std::fs::write(
            root.join("Oracle/Tailles/segments.sql"),
            "-- name: Taille des segments\n-- provider: oracle\n-- Commentaire libre\nSELECT 1 FROM dual\n",
        )
        .unwrap();
        std::fs::write(root.join("sans-entete.sql"), "SELECT 2\n").unwrap();
        std::fs::write(root.join(".git/config.sql"), "ignoré").unwrap();
        std::fs::write(root.join("notes.txt"), "ignoré").unwrap();
        let list = list(root).unwrap();
        assert_eq!(list.len(), 2);
        let seg = list
            .iter()
            .find(|s| s.name == "Taille des segments")
            .unwrap();
        assert_eq!(seg.id, "team:Oracle/Tailles/segments.sql");
        assert_eq!(seg.folder.as_deref(), Some("Oracle/Tailles"));
        assert_eq!(seg.provider, Some(Provider::Oracle));
        // Un commentaire qui n'est pas un champ connu appartient au SQL.
        assert_eq!(seg.sql, "-- Commentaire libre\nSELECT 1 FROM dual");
        let bare = list.iter().find(|s| s.name == "sans-entete").unwrap();
        assert_eq!((bare.folder.as_deref(), bare.provider), (None, None));
    }

    #[cfg(unix)]
    #[test]
    fn ignore_les_liens_symboliques() {
        let outside = tempfile::tempdir().unwrap();
        std::fs::write(outside.path().join("secret.sql"), "SELECT 'dehors'\n").unwrap();
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::write(root.join("vrai.sql"), "SELECT 1\n").unwrap();
        // Dossier et fichiers hors de la bibliothèque, et périphérique sans fin.
        std::os::unix::fs::symlink(outside.path(), root.join("dehors")).unwrap();
        std::os::unix::fs::symlink(outside.path().join("secret.sql"), root.join("lien.sql"))
            .unwrap();
        std::os::unix::fs::symlink("/dev/zero", root.join("zero.sql")).unwrap();
        let list = list(root).unwrap();
        assert_eq!(
            list.iter().map(|s| s.id.as_str()).collect::<Vec<_>>(),
            ["team:vrai.sql"]
        );
    }

    #[test]
    fn ecrit_renomme_et_supprime() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let saved = save(root, snippet("Objets: invalides", Some("Oracle/DBA"))).unwrap();
        assert_eq!(saved.id, "team:Oracle/DBA/Objets_ invalides.sql");
        let text = std::fs::read_to_string(root.join("Oracle/DBA/Objets_ invalides.sql")).unwrap();
        assert_eq!(
            text,
            "-- name: Objets: invalides\n-- provider: oracle\n-- description: Pour voir\n-- color: blue\n\nSELECT *\nFROM dual\n"
        );
        assert_eq!(saved.description.as_deref(), Some("Pour voir"));
        assert_eq!(saved.sql, "SELECT *\nFROM dual");

        // Renommé et déplacé : l'ancien fichier disparaît.
        let moved = save(
            root,
            Snippet {
                name: "Invalides".into(),
                folder: None,
                ..saved.clone()
            },
        )
        .unwrap();
        assert_eq!(moved.id, "team:Invalides.sql");
        assert!(!root.join("Oracle/DBA/Objets_ invalides.sql").exists());

        // Même nom qu'un autre fichier : numéroté.
        let other = save(root, snippet("Invalides", None)).unwrap();
        assert_eq!(other.id, "team:Invalides (2).sql");

        delete(root, &moved.id).unwrap();
        assert!(!root.join("Invalides.sql").exists());
        assert!(delete(root, "team:../dehors.sql").is_err());
    }
}
