//! Dépendances d'un objet (fenêtre « Dépendances », avertissement avant une suppression).
//!
//! PostgreSQL, SQL Server et Oracle les lisent dans leur catalogue (`pg_depend`,
//! `sys.sql_expression_dependencies`, `all_dependencies`) ; SQLite, DuckDB, MySQL et MariaDB,
//! qui n'en gardent pas la trace, passent par [`by_text`] : clés étrangères, puis noms
//! relevés dans le code des vues, routines et déclencheurs du schéma.

use crate::driver::Driver;
use crate::types::{DbObject, Dependencies, DependencyKind, ObjectDependency, ObjectKind};
use crate::Result;

/// Le nom apparaît-il dans le code, comme identifiant (hors commentaires et chaînes) ?
/// Sans tenir compte de la casse ; `"nom"`, `[nom]`, `` `nom` `` et `schéma.nom` comptent.
pub(crate) fn mentions(code: &str, name: &str) -> bool {
    if name.is_empty() {
        return false;
    }
    let code = strip(code).to_lowercase();
    let name = name.to_lowercase();
    let word = |c: Option<char>| c.is_some_and(|c| c.is_alphanumeric() || "_$#".contains(c));
    let mut from = 0;
    while let Some(at) = code[from..].find(&name) {
        let start = from + at;
        let end = start + name.len();
        if !word(code[..start].chars().next_back()) && !word(code[end..].chars().next()) {
            return true;
        }
        from = start + code[start..].chars().next().map_or(1, char::len_utf8);
    }
    false
}

/// Code sans ses commentaires ni ses chaînes entre apostrophes (remplacés par une espace).
fn strip(code: &str) -> String {
    let mut out = String::with_capacity(code.len());
    let mut chars = code.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '-' if chars.peek() == Some(&'-') => {
                for c in chars.by_ref() {
                    if c == '\n' {
                        break;
                    }
                }
                out.push('\n');
            }
            '/' if chars.peek() == Some(&'*') => {
                chars.next();
                let mut last = ' ';
                for c in chars.by_ref() {
                    if last == '*' && c == '/' {
                        break;
                    }
                    last = c;
                }
                out.push(' ');
            }
            '\'' => {
                while let Some(c) = chars.next() {
                    if c == '\'' {
                        if chars.peek() == Some(&'\'') {
                            chars.next();
                        } else {
                            break;
                        }
                    }
                }
                out.push(' ');
            }
            c => out.push(c),
        }
    }
    out
}

fn same(a: &str, b: &str) -> bool {
    a.eq_ignore_ascii_case(b)
}

fn dependency(object: &DbObject, via: DependencyKind) -> ObjectDependency {
    ObjectDependency {
        schema: object.schema.clone(),
        name: object.name.clone(),
        kind: object.kind,
        parent: object.parent.clone(),
        via,
        detail: object.detail.clone(),
    }
}

/// Catégories dont le code peut employer un autre objet.
const CODE: [ObjectKind; 6] = [
    ObjectKind::View,
    ObjectKind::MaterializedView,
    ObjectKind::Function,
    ObjectKind::Procedure,
    ObjectKind::Package,
    ObjectKind::Trigger,
];

/// Dépendances relevées sans catalogue : clés étrangères (`relations`) et noms employés dans
/// le code des objets du schéma (`schema_sources`, une lecture groupée quand le pilote sait).
pub(crate) async fn by_text<D: Driver + ?Sized>(
    driver: &mut D,
    object: &DbObject,
) -> Result<Dependencies> {
    let schema = object.schema.as_str();
    let mut out = Dependencies::default();
    let is = |s: &str, n: &str| same(s, schema) && same(n, &object.name);
    if matches!(object.kind, ObjectKind::Table) {
        for r in driver.relations(schema).await.unwrap_or_default() {
            let link = |schema: &str, name: &str| ObjectDependency {
                schema: schema.to_string(),
                name: name.to_string(),
                kind: ObjectKind::Table,
                parent: None,
                via: DependencyKind::ForeignKey,
                detail: Some(r.name.clone()),
            };
            let from = is(&r.schema, &r.table);
            let to = is(&r.ref_schema, &r.ref_table);
            if from && !to {
                out.uses.push(link(&r.ref_schema, &r.ref_table));
            } else if to && !from {
                out.used_by.push(link(&r.schema, &r.table));
            }
        }
    }

    let mut code = Vec::new();
    for kind in CODE {
        code.extend(driver.objects(schema, kind).await.unwrap_or_default());
    }
    let sources = driver.schema_sources(&code).await.unwrap_or_default();
    let mut own = None;
    for (other, source) in code.iter().zip(sources) {
        if other.kind == object.kind && is(&other.schema, &other.name) {
            own = source;
            continue;
        }
        let on_table = other.kind == ObjectKind::Trigger
            && other
                .parent
                .as_deref()
                .is_some_and(|p| same(p, &object.name));
        if on_table {
            out.used_by.push(dependency(other, DependencyKind::Trigger));
        } else if source.is_some_and(|s| mentions(&s, &object.name)) {
            out.used_by.push(dependency(other, DependencyKind::Code));
        }
    }

    if object.kind == ObjectKind::Trigger {
        if let Some(parent) = &object.parent {
            out.uses.push(ObjectDependency {
                schema: schema.to_string(),
                name: parent.clone(),
                kind: ObjectKind::Table,
                parent: None,
                via: DependencyKind::Trigger,
                detail: None,
            });
        }
    }
    if let Some(source) = own {
        let mut candidates = Vec::new();
        for kind in [ObjectKind::Table, ObjectKind::Sequence] {
            candidates.extend(driver.objects(schema, kind).await.unwrap_or_default());
        }
        candidates.extend(code.into_iter().filter(|o| o.kind != ObjectKind::Trigger));
        for candidate in candidates {
            let parent = object
                .parent
                .as_deref()
                .is_some_and(|p| same(p, &candidate.name));
            if is(&candidate.schema, &candidate.name) || parent {
                continue;
            }
            if mentions(&source, &candidate.name) {
                out.uses.push(dependency(&candidate, DependencyKind::Code));
            }
        }
    }
    Ok(tidy(out))
}

/// Lignes du catalogue : sens (`uses` ou `used-by`), schéma, nom, nature (texte propre à la
/// base, traduit par `kind`), lien (`foreign-key`, `code`…), précision, table parente.
/// Objets d'une nature inconnue écartés, doublons retirés.
pub(crate) fn dependency_rows(
    rows: Vec<Vec<Option<String>>>,
    kind: impl Fn(&str) -> Option<ObjectKind>,
) -> Dependencies {
    let mut out = Dependencies::default();
    for row in rows {
        let text = |i: usize| {
            row.get(i)
                .cloned()
                .flatten()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        };
        let (Some(direction), Some(schema), Some(name), Some(found)) = (
            text(0),
            text(1),
            text(2),
            text(3).as_deref().and_then(&kind),
        ) else {
            continue;
        };
        let via = match text(4).as_deref() {
            Some("foreign-key") => DependencyKind::ForeignKey,
            Some("code") => DependencyKind::Code,
            Some("trigger") => DependencyKind::Trigger,
            Some("default") => DependencyKind::Default,
            Some("constraint") => DependencyKind::Constraint,
            Some("synonym") => DependencyKind::Synonym,
            _ => DependencyKind::Other,
        };
        let item = ObjectDependency {
            schema,
            name,
            kind: found,
            parent: text(6),
            via,
            detail: text(5),
        };
        if direction == "uses" {
            out.uses.push(item);
        } else {
            out.used_by.push(item);
        }
    }
    tidy(out)
}

/// Doublons retirés (le premier lien gardé), puis tri par nature et par nom.
fn tidy(mut deps: Dependencies) -> Dependencies {
    for list in [&mut deps.uses, &mut deps.used_by] {
        let mut seen = std::collections::HashSet::new();
        list.retain(|d| {
            seen.insert((
                d.schema.to_lowercase(),
                d.name.to_lowercase(),
                d.kind,
                d.parent.clone(),
                d.detail
                    .clone()
                    .filter(|_| d.via == DependencyKind::ForeignKey),
            ))
        });
        list.sort_by(|a, b| {
            (a.kind as u8, &a.schema, &a.name).cmp(&(b.kind as u8, &b.schema, &b.name))
        });
    }
    deps
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn identifiants() {
        assert!(mentions("SELECT * FROM clients c", "clients"));
        assert!(mentions("select * from \"Clients\"", "clients"));
        assert!(mentions("SELECT * FROM [dbo].[Clients]", "Clients"));
        assert!(mentions("from `ventes`.`clients`", "clients"));
        assert!(mentions("FROM ventes.clients", "clients"));
        assert!(!mentions("SELECT * FROM clients_archive", "clients"));
        assert!(!mentions("SELECT nb_clients FROM t", "clients"));
        assert!(!mentions("SELECT 'clients' FROM t -- clients\n", "clients"));
        assert!(!mentions("SELECT 1 /* clients */ FROM t", "clients"));
        assert!(mentions("SELECT 'l''état' FROM clients", "clients"));
        assert!(mentions("FROM données", "données"));
        assert!(!mentions("FROM donnéesx", "données"));
    }

    #[test]
    fn lignes_du_catalogue() {
        let row = |v: &[&str]| -> Vec<Option<String>> {
            v.iter()
                .map(|s| (!s.is_empty()).then(|| s.to_string()))
                .collect()
        };
        let deps = dependency_rows(
            vec![
                row(&["used-by", "app", "v_clients", "V", "code", "", ""]),
                row(&["used-by", "app", "v_clients", "V", "code", "", ""]),
                row(&[
                    "used-by",
                    "app",
                    "commandes",
                    "U",
                    "foreign-key",
                    "fk_c",
                    "",
                ]),
                row(&["used-by", "app", "trg", "TR", "trigger", "", "clients"]),
                row(&["uses", "app", "inconnu", "??", "code", "", ""]),
            ],
            |k| match k {
                "U" => Some(ObjectKind::Table),
                "V" => Some(ObjectKind::View),
                "TR" => Some(ObjectKind::Trigger),
                _ => None,
            },
        );
        assert!(deps.uses.is_empty());
        assert_eq!(deps.used_by.len(), 3);
        assert_eq!(deps.used_by[0].kind, ObjectKind::Table);
        assert_eq!(deps.used_by[0].detail.as_deref(), Some("fk_c"));
        assert_eq!(deps.used_by[2].parent.as_deref(), Some("clients"));
    }
}
