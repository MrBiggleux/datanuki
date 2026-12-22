//! Lecture différée des documents : une table d'images ou de PDF (BLOB, bytea, varbinary(max)…)
//! s'affiche sans télécharger leur contenu. La requête simple découpée par l'interface
//! (`src/lib/documentQuery.ts`) est réécrite pour ne lire de chaque document que sa taille et
//! ses premiers octets, avec la clé primaire de la ligne ; le contenu est relu par cette clé à
//! l'ouverture, au téléchargement ou à l'export (`Sessions::cell_bytes`). Une table sans clé
//! primaire, une requête plus riche, ou une réécriture que la base refuse : la requête est
//! exécutée telle quelle.

use serde::Deserialize;

use crate::export::sql_value;
use crate::types::*;

/// Octets lus d'abord : de quoi reconnaître le document, et tout le contenu des petits. Limite
/// d'un RAW dans une requête Oracle.
pub(crate) const HEAD: usize = 2000;

/// Requête découpée par l'interface (`DocumentQuery` de `src/lib/types.ts`).
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentQuery {
    pub schema: String,
    pub table: String,
    /// Table telle qu'elle est écrite dans la requête.
    pub source: String,
    pub before: String,
    pub items: Vec<DocumentItem>,
    pub after: String,
    #[serde(default)]
    pub order_by: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct DocumentItem {
    pub text: String,
    pub qualifier: String,
    pub star: bool,
    pub column: Option<String>,
    pub expression: Option<String>,
    pub alias: Option<String>,
}

/// Requête réécrite, et la place de ce qu'elle ajoute.
#[derive(Debug, PartialEq)]
pub(crate) struct Plan {
    pub sql: String,
    /// Documents : colonne du résultat, son nom délimité dans la table, sa description.
    documents: Vec<(usize, String, ColumnMeta)>,
    /// Clé primaire : nom délimité et description.
    key: Vec<(String, ColumnMeta)>,
    /// Colonnes de la requête d'origine ; après elles, les tailles puis la clé.
    visible: usize,
}

/// De quoi relire les documents d'un résultat.
#[derive(Debug, Clone)]
pub(crate) struct Deferred {
    provider: Provider,
    source: String,
    documents: Vec<(usize, String)>,
    key: Vec<(String, ColumnMeta)>,
    /// Colonnes de la requête d'origine (`Plan::visible`).
    visible: usize,
    /// Clé de chaque ligne.
    keys: Vec<Vec<Value>>,
}

fn quote(provider: Provider, name: &str) -> String {
    match provider {
        Provider::SqlServer => format!("[{}]", name.replace(']', "]]")),
        Provider::Mysql | Provider::Mariadb => format!("`{}`", name.replace('`', "``")),
        _ => format!("\"{}\"", name.replace('"', "\"\"")),
    }
}

/// Lecture des colonnes de la table, sans aucune ligne.
pub(crate) fn probe(query: &DocumentQuery) -> String {
    format!("SELECT * FROM {} WHERE 1 = 0", query.source)
}

/// Colonne dont le contenu peut attendre. RAW, LONG RAW et BFILE d'Oracle : jamais (courts, ou
/// sans lecture partielle) ; `binary` et rowversion de SQL Server non plus (courts).
pub(crate) fn is_document(provider: Provider, column: &ColumnMeta) -> bool {
    column.kind == ValueKind::Binary
        && match provider {
            Provider::Oracle => column.type_name == "BLOB",
            // Noms de tiberius : varbinary(n ou max), et l'ancien type image.
            Provider::SqlServer => matches!(column.type_name.as_str(), "bigvarbin" | "image"),
            Provider::Postgres | Provider::Mysql | Provider::Mariadb | Provider::Sqlite => true,
            _ => false,
        }
}

/// Clé dont la valeur s'écrit sans perte dans une requête : ni date (précision affichée), ni
/// nombre à virgule flottante.
fn exact_key(column: &ColumnMeta) -> bool {
    let name = column.type_name.to_ascii_lowercase();
    match column.kind {
        ValueKind::Number => !["float", "double", "real"].iter().any(|k| name.contains(k)),
        ValueKind::Text | ValueKind::Binary => true,
        _ => false,
    }
}

/// Début et taille d'un document, en SQL.
fn head_and_size(provider: Provider, column: &str) -> (String, String) {
    match provider {
        Provider::Oracle => (
            format!("DBMS_LOB.SUBSTR({column}, {HEAD}, 1)"),
            format!("DBMS_LOB.GETLENGTH({column})"),
        ),
        Provider::SqlServer => (
            format!("SUBSTRING({column}, 1, {HEAD})"),
            format!("DATALENGTH({column})"),
        ),
        Provider::Postgres => (
            format!("substring({column} from 1 for {HEAD})"),
            format!("octet_length({column})"),
        ),
        // Une colonne BLOB de SQLite peut contenir autre chose : gardé entier.
        Provider::Sqlite => (
            format!("CASE typeof({column}) WHEN 'blob' THEN substr({column}, 1, {HEAD}) ELSE {column} END"),
            format!("CASE typeof({column}) WHEN 'blob' THEN length({column}) END"),
        ),
        _ => (
            format!("SUBSTRING({column}, 1, {HEAD})"),
            format!("OCTET_LENGTH({column})"),
        ),
    }
}

/// `name` cité dans `text`, mot entier, casse ignorée.
fn mentions(text: &str, name: &str) -> bool {
    let name = name.to_lowercase();
    text.to_lowercase()
        .split(|c: char| !(c.is_alphanumeric() || matches!(c, '_' | '$' | '#')))
        .any(|word| word == name)
}

/// Réécrit la requête d'après les colonnes de la table (`probe`) et sa clé primaire ; `None` si
/// elle ne lit aucun document, ou si rien ne désigne ses lignes.
pub(crate) fn plan(
    provider: Provider,
    query: &DocumentQuery,
    table: &[ColumnMeta],
    key: &[String],
) -> Option<Plan> {
    let find = |name: &str| {
        table.iter().find(|c| c.name == name).or_else(|| {
            let mut same = table.iter().filter(|c| c.name.eq_ignore_ascii_case(name));
            same.next().filter(|_| same.next().is_none())
        })
    };
    let key: Vec<(String, ColumnMeta)> = key
        .iter()
        .map(|name| {
            let column = find(name)?;
            exact_key(column).then(|| (quote(provider, &column.name), column.clone()))
        })
        .collect::<Option<_>>()?;
    if key.is_empty() {
        return None;
    }
    let mut list: Vec<String> = Vec::new();
    let mut sizes = Vec::new();
    let mut documents = Vec::new();
    let mut read = |list: &mut Vec<String>, column: &ColumnMeta, expression: &str, alias: &str| {
        let (head, size) = head_and_size(provider, expression);
        documents.push((list.len(), quote(provider, &column.name), column.clone()));
        sizes.push(size);
        list.push(format!("{head} AS {alias}"));
    };
    let is_key = |column: &ColumnMeta| key.iter().any(|(_, k)| k.name == column.name);
    for item in &query.items {
        if item.star {
            for column in table {
                let name = quote(provider, &column.name);
                let expression = format!("{}{name}", item.qualifier);
                if is_document(provider, column) && !is_key(column) {
                    read(&mut list, column, &expression, &name);
                } else {
                    list.push(expression);
                }
            }
            continue;
        }
        let document = item
            .column
            .as_deref()
            .and_then(find)
            .filter(|c| is_document(provider, c) && !is_key(c));
        match (document, &item.expression) {
            (Some(column), Some(expression)) => {
                let name = quote(provider, &column.name);
                let alias = item.alias.as_deref().unwrap_or(&name);
                read(&mut list, column, expression, alias);
            }
            _ => list.push(item.text.clone()),
        }
    }
    if documents.is_empty() {
        return None;
    }
    // Tri sur un document : il porterait sur son début.
    if let Some(order) = &query.order_by {
        if documents.iter().any(|(_, _, c)| mentions(order, &c.name)) {
            return None;
        }
    }
    let visible = list.len();
    for (i, size) in sizes.iter().enumerate() {
        list.push(format!("{size} AS datanuki_size_{i}"));
    }
    for (i, (name, _)) in key.iter().enumerate() {
        list.push(format!("{name} AS datanuki_key_{i}"));
    }
    Some(Plan {
        sql: format!("{}{} {}", query.before, list.join(", "), query.after),
        documents,
        key,
        visible,
    })
}

impl Plan {
    /// Résultat de la requête d'origine, chaque document lu en partie, et de quoi le relire.
    /// `None` si la base n'a pas rendu les colonnes attendues.
    pub(crate) fn split(
        self,
        provider: Provider,
        source: &str,
        mut result: StatementResult,
    ) -> Option<(StatementResult, Deferred)> {
        if result.columns.len() != self.visible + self.documents.len() + self.key.len() {
            return None;
        }
        result.columns.truncate(self.visible);
        for (at, _, meta) in &self.documents {
            let name = std::mem::take(&mut result.columns[*at].name);
            result.columns[*at] = ColumnMeta {
                name,
                ..meta.clone()
            };
        }
        let mut deferred = Deferred {
            provider,
            source: source.to_string(),
            documents: self
                .documents
                .into_iter()
                .map(|(at, name, _)| (at, name))
                .collect(),
            key: self.key,
            visible: self.visible,
            keys: Vec::with_capacity(result.rows.len()),
        };
        deferred.absorb(&mut result.rows);
        Some((result, deferred))
    }
}

impl Deferred {
    /// Lignes lues par la requête réécrite (les premières, puis la suite de sa lecture) : tailles
    /// et clé retirées, chaque document lu en partie marqué comme tel.
    pub(crate) fn absorb(&mut self, rows: &mut [Row]) {
        for row in rows {
            let mut tail = row.split_off(self.visible);
            self.keys.push(tail.split_off(self.documents.len()));
            for ((at, _), size) in self.documents.iter().zip(tail) {
                // Oracle : NUMBER, rendu en texte.
                let size = size.as_text().and_then(|s| s.parse::<usize>().ok());
                row[*at] = match (std::mem::replace(&mut row[*at], Value::Null), size) {
                    // DBMS_LOB.SUBSTR d'un BLOB vide donne NULL.
                    (Value::Null, Some(0)) => Value::Bytes(Vec::new()),
                    (Value::Bytes(head), Some(size)) if size > head.len() => {
                        Value::Partial { head, size }
                    }
                    (value, _) => value,
                };
            }
        }
    }

    /// Lecture du document entier d'une cellule, par la clé de sa ligne.
    pub(crate) fn statement(&self, row: usize, column: usize) -> Option<String> {
        let (_, name) = self.documents.iter().find(|(at, _)| *at == column)?;
        let conditions: Vec<String> = self
            .key
            .iter()
            .zip(self.keys.get(row)?)
            .map(|((name, meta), value)| {
                (*value != Value::Null)
                    .then(|| format!("{name} = {}", sql_value(self.provider, meta, value)))
            })
            .collect::<Option<_>>()?;
        Some(format!(
            "SELECT {name} FROM {} WHERE {}",
            self.source,
            conditions.join(" AND ")
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn query(items: Vec<DocumentItem>) -> DocumentQuery {
        DocumentQuery {
            schema: "public".into(),
            table: "docs".into(),
            source: "docs".into(),
            before: "SELECT ".into(),
            items,
            after: "FROM docs WHERE id > 3 ORDER BY id".into(),
            order_by: Some("ORDER BY id".into()),
        }
    }

    fn star() -> DocumentItem {
        DocumentItem {
            text: "*".into(),
            star: true,
            ..DocumentItem::default()
        }
    }

    fn table() -> Vec<ColumnMeta> {
        vec![
            ColumnMeta::new("id", "int4", ValueKind::Number),
            ColumnMeta::new("photo", "bytea", ValueKind::Binary),
            ColumnMeta::new("name", "text", ValueKind::Text),
        ]
    }

    #[test]
    fn whole_table() {
        let key = ["id".to_string()];
        let plan = plan(Provider::Postgres, &query(vec![star()]), &table(), &key).unwrap();
        assert_eq!(
            plan.sql,
            "SELECT \"id\", substring(\"photo\" from 1 for 2000) AS \"photo\", \"name\", \
             octet_length(\"photo\") AS datanuki_size_0, \"id\" AS datanuki_key_0 \
             FROM docs WHERE id > 3 ORDER BY id"
        );
        let result = StatementResult {
            columns: vec![ColumnMeta::new("?", "?", ValueKind::Other); 5],
            rows: vec![
                vec![
                    Value::Int(4),
                    Value::Bytes(vec![1; 2000]),
                    Value::Null,
                    Value::Text("90000".into()),
                    Value::Int(4),
                ],
                vec![
                    Value::Int(5),
                    Value::Null,
                    Value::Null,
                    Value::Int(0),
                    Value::Int(5),
                ],
            ],
            ..StatementResult::default()
        };
        let (result, deferred) = plan.split(Provider::Postgres, "docs", result).unwrap();
        assert_eq!(result.columns.len(), 3);
        assert_eq!(result.columns[1].type_name, "bytea");
        assert!(
            matches!(&result.rows[0][1], Value::Partial { head, size: 90000 } if head.len() == 2000)
        );
        assert_eq!(result.rows[1][1], Value::Bytes(Vec::new()));
        assert_eq!(
            deferred.statement(0, 1).unwrap(),
            "SELECT \"photo\" FROM docs WHERE \"id\" = 4"
        );
        assert_eq!(deferred.statement(0, 0), None);
    }

    #[test]
    fn left_as_written() {
        let id = ["id".to_string()];
        let of = |items, key: &[String]| {
            plan(Provider::Postgres, &query(items), &table(), key).map(|p| p.sql)
        };
        let column = |name: &str| DocumentItem {
            text: name.into(),
            column: Some(name.into()),
            expression: Some(name.into()),
            ..DocumentItem::default()
        };
        // Sans clé primaire, sans document lu, ou trié sur le document.
        assert_eq!(of(vec![star()], &[]), None);
        assert_eq!(of(vec![column("id"), column("name")], &id), None);
        let mut sorted = query(vec![star()]);
        sorted.order_by = Some("ORDER BY Photo DESC".into());
        assert_eq!(plan(Provider::Postgres, &sorted, &table(), &id), None);
        // Clé absente du résultat : ajoutée, sans se voir.
        let sql = of(vec![column("photo")], &id).unwrap();
        assert!(
            sql.starts_with("SELECT substring(photo from 1 for 2000) AS \"photo\", octet_length")
        );
        // Clé flottante ou date : elle ne s'écrirait pas sans perte.
        let mut dated = table();
        dated[0] = ColumnMeta::new("id", "timestamp", ValueKind::Date);
        assert_eq!(
            plan(Provider::Postgres, &query(vec![star()]), &dated, &id),
            None
        );
    }

    #[test]
    fn documents_per_database() {
        let column = |name: &str| ColumnMeta::new("c", name, ValueKind::Binary);
        assert!(is_document(Provider::Oracle, &column("BLOB")));
        assert!(!is_document(Provider::Oracle, &column("RAW(16)")));
        assert!(is_document(Provider::SqlServer, &column("bigvarbin")));
        assert!(!is_document(Provider::SqlServer, &column("bigbinary")));
        assert!(!is_document(Provider::Duckdb, &column("BLOB")));
        assert_eq!(quote(Provider::SqlServer, "a]b"), "[a]]b]");
        assert_eq!(quote(Provider::Mysql, "a`b"), "`a``b`");
    }
}
