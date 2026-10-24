//! Pilotes de bases de données (un module par base) et petites fonctions partagées.

pub mod duckdb;
pub mod mysql;
pub mod oracle;
pub mod postgres;
pub mod sqlite;
pub mod sqlserver;
mod tls;

use crate::types::{
    CheckInfo, ColumnInfo, ForeignKeyInfo, IndexInfo, ObjectKind, ReferentialAction,
    TableColumnInfo, TableColumns,
};

/// Aperçu hexadécimal d'une valeur binaire (les 64 premiers octets).
pub(crate) fn hex_preview(bytes: &[u8]) -> String {
    const MAX: usize = 64;
    let mut text = String::with_capacity(2 + bytes.len().min(MAX) * 2);
    text.push_str("0x");
    for b in bytes.iter().take(MAX) {
        text.push_str(&format!("{b:02X}"));
    }
    if bytes.len() > MAX {
        text.push_str(&format!("… ({} octets)", bytes.len()));
    }
    text
}

/// Regroupe des lignes (table, type, colonne) triées par table.
pub(crate) fn group_columns(
    rows: impl IntoIterator<Item = (String, ObjectKind, String)>,
) -> Vec<TableColumns> {
    let mut tables: Vec<TableColumns> = Vec::new();
    for (table, kind, column) in rows {
        match tables.last_mut() {
            Some(last) if last.table == table => last.columns.push(column),
            _ => tables.push(TableColumns {
                table,
                kind,
                columns: vec![column],
            }),
        }
    }
    tables
}

/// Valeur par défaut tirée d'une séquence (`nextval('…')`) : colonne auto-incrémentée.
pub(crate) fn sequence_default(default: Option<&str>) -> bool {
    default.is_some_and(|d| d.trim_start().to_ascii_lowercase().starts_with("nextval("))
}

/// SQLite : une clé primaire d'une seule colonne de type INTEGER est l'alias du rowid (valeur
/// attribuée à l'insertion), sauf dans une table WITHOUT ROWID.
pub(crate) fn mark_rowid_alias(columns: &mut [ColumnInfo], without_rowid: bool) {
    let keys: Vec<usize> = (0..columns.len())
        .filter(|&i| columns[i].primary_key)
        .collect();
    if let [only] = keys[..] {
        let column = &mut columns[only];
        column.auto_increment = !without_rowid && column.data_type.eq_ignore_ascii_case("INTEGER");
    }
}

/// Regroupe des lignes (table, colonne), triées par table, en colonnes de chaque table.
pub(crate) fn group_table_columns(
    rows: impl IntoIterator<Item = (String, ColumnInfo)>,
) -> Vec<TableColumnInfo> {
    let mut tables: Vec<TableColumnInfo> = Vec::new();
    for (table, column) in rows {
        match tables.last_mut() {
            Some(last) if last.table == table => last.columns.push(column),
            _ => tables.push(TableColumnInfo {
                table,
                columns: vec![column],
            }),
        }
    }
    tables
}

/// Regroupe des lignes (nom, schéma, table, colonne, schéma référencé, table référencée,
/// colonne référencée), triées par table puis par clé, en clés étrangères.
pub(crate) fn group_relations(
    rows: impl IntoIterator<Item = [String; 7]>,
) -> Vec<crate::types::Relation> {
    let mut relations: Vec<crate::types::Relation> = Vec::new();
    for [name, schema, table, column, ref_schema, ref_table, ref_column] in rows {
        match relations.last_mut() {
            Some(last) if last.name == name && last.schema == schema && last.table == table => {
                last.columns.push(column);
                last.ref_columns.push(ref_column);
            }
            _ => relations.push(crate::types::Relation {
                name,
                schema,
                table,
                columns: vec![column],
                ref_schema,
                ref_table,
                ref_columns: vec![ref_column],
            }),
        }
    }
    relations
}

/// Regroupe des lignes (nom, colonne, unique, contrainte UNIQUE), triées par index puis par
/// position, en index.
pub(crate) fn group_indexes(
    rows: impl IntoIterator<Item = (String, String, bool, bool)>,
) -> Vec<IndexInfo> {
    let mut indexes: Vec<IndexInfo> = Vec::new();
    for (name, column, unique, constraint) in rows {
        match indexes.last_mut() {
            Some(last) if last.name == name => last.columns.push(column),
            _ => indexes.push(IndexInfo {
                name,
                columns: vec![column],
                unique,
                constraint,
            }),
        }
    }
    indexes
}

/// Regroupe des lignes (nom, colonne, schéma référencé, table référencée, colonne
/// référencée, action à la suppression, action à la modification), triées par clé puis par
/// position, en clés étrangères.
pub(crate) fn group_foreign_keys(
    rows: impl IntoIterator<Item = [String; 7]>,
) -> Vec<ForeignKeyInfo> {
    let mut keys: Vec<ForeignKeyInfo> = Vec::new();
    for [name, column, ref_schema, ref_table, ref_column, on_delete, on_update] in rows {
        match keys.last_mut() {
            Some(last) if last.name == name => {
                last.columns.push(column);
                last.ref_columns.push(ref_column);
            }
            _ => keys.push(ForeignKeyInfo {
                name,
                columns: vec![column],
                ref_schema,
                ref_table,
                ref_columns: vec![ref_column],
                on_delete: ReferentialAction::parse(&on_delete),
                on_update: ReferentialAction::parse(&on_update),
            }),
        }
    }
    keys
}

/// Contraintes CHECK d'un CREATE TABLE (SQLite, qui ne les expose pas autrement) :
/// `[CONSTRAINT nom] CHECK (condition)`, hors chaînes et commentaires. Une contrainte sans nom
/// reçoit `ck_<table>_<n>`.
pub(crate) fn parse_checks(table: &str, ddl: &str) -> Vec<CheckInfo> {
    // Jetons : mots, chaînes ou identifiants entre guillemets, parenthèses, autres signes.
    let chars: Vec<char> = ddl.chars().collect();
    let mut tokens: Vec<(String, usize, usize)> = Vec::new();
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        let start = i;
        if c.is_whitespace() {
            i += 1;
            continue;
        }
        if c == '-' && chars.get(i + 1) == Some(&'-') {
            while i < chars.len() && chars[i] != '\n' {
                i += 1;
            }
            continue;
        }
        if c == '/' && chars.get(i + 1) == Some(&'*') {
            i += 2;
            while i + 1 < chars.len() && !(chars[i] == '*' && chars[i + 1] == '/') {
                i += 1;
            }
            i += 2;
            continue;
        }
        if matches!(c, '\'' | '"' | '`' | '[') {
            let close = if c == '[' { ']' } else { c };
            i += 1;
            while i < chars.len() {
                if chars[i] == close {
                    if chars.get(i + 1) == Some(&close) && close != ']' {
                        i += 2;
                        continue;
                    }
                    break;
                }
                i += 1;
            }
            i += 1;
        } else if c.is_alphanumeric() || c == '_' {
            while i < chars.len() && (chars[i].is_alphanumeric() || chars[i] == '_') {
                i += 1;
            }
        } else {
            i += 1;
        }
        let end = i.min(chars.len());
        tokens.push((chars[start..end].iter().collect(), start, end));
    }

    let unquote = |name: &str| {
        let t = name.trim();
        if t.len() >= 2 && matches!(t.chars().next(), Some('"' | '`' | '[')) {
            t[1..t.len() - 1].to_string()
        } else {
            t.to_string()
        }
    };
    let mut checks = Vec::new();
    for (k, (token, _, _)) in tokens.iter().enumerate() {
        if !token.eq_ignore_ascii_case("CHECK") {
            continue;
        }
        let Some((open, _, from)) = tokens.get(k + 1) else {
            continue;
        };
        if open != "(" {
            continue;
        }
        let mut depth = 0;
        let mut to = None;
        for (t, start, _) in &tokens[k + 1..] {
            match t.as_str() {
                "(" => depth += 1,
                ")" => {
                    depth -= 1;
                    if depth == 0 {
                        to = Some(*start);
                        break;
                    }
                }
                _ => {}
            }
        }
        let Some(to) = to else { continue };
        let name = match (
            k.checked_sub(2).map(|j| &tokens[j].0),
            tokens.get(k.wrapping_sub(1)),
        ) {
            (Some(keyword), Some((name, _, _))) if keyword.eq_ignore_ascii_case("CONSTRAINT") => {
                unquote(name)
            }
            _ => format!("ck_{table}_{}", checks.len() + 1),
        };
        let expression: String = chars[*from..to].iter().collect();
        checks.push(CheckInfo {
            name,
            expression: expression.trim().to_string(),
        });
    }
    checks
}

/// CREATE TABLE reconstruit à partir des colonnes (bases sans DDL natif accessible).
pub(crate) fn table_ddl(qualified: &str, columns: &[ColumnInfo]) -> String {
    let mut lines: Vec<String> = columns
        .iter()
        .map(|c| {
            let mut line = format!("    {} {}", c.name, c.data_type);
            if let Some(default) = &c.default {
                line.push_str(&format!(" DEFAULT {default}"));
            }
            if !c.nullable {
                line.push_str(" NOT NULL");
            }
            line
        })
        .collect();
    let keys: Vec<&str> = columns
        .iter()
        .filter(|c| c.primary_key)
        .map(|c| c.name.as_str())
        .collect();
    if !keys.is_empty() {
        lines.push(format!("    PRIMARY KEY ({})", keys.join(", ")));
    }
    format!("CREATE TABLE {qualified} (\n{}\n);", lines.join(",\n"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hex() {
        assert_eq!(hex_preview(&[0xde, 0xad, 0x01]), "0xDEAD01");
        assert!(hex_preview(&[0; 100]).ends_with("… (100 octets)"));
    }

    #[test]
    fn ddl() {
        let col = |name: &str, pk: bool| ColumnInfo {
            name: name.into(),
            data_type: "int".into(),
            nullable: !pk,
            primary_key: pk,
            ..Default::default()
        };
        assert_eq!(
            table_ddl("t", &[col("id", true), col("n", false)]),
            "CREATE TABLE t (\n    id int NOT NULL,\n    n int,\n    PRIMARY KEY (id)\n);"
        );
    }
}
