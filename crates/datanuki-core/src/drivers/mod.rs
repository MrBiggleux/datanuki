//! Pilotes de bases de données (un module par base) et petites fonctions partagées.

pub mod duckdb;
pub mod mysql;
pub mod oracle;
pub mod oracle_debug;
pub mod oracle_notify;
pub mod postgres;
pub mod salesforce;
pub mod sqlite;
pub mod sqlserver;
pub(crate) mod tls;

use std::collections::HashMap;

use crate::types::{
    ActivitySession, CheckInfo, ColumnInfo, ForeignKeyInfo, IndexInfo, ObjectKind,
    ReferentialAction, TableColumnInfo, TableColumns, TableDesign, TriggerEvent, TriggerTiming,
};

pub(crate) use crate::types::hex_preview;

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
                system: false,
            }),
        }
    }
    tables
}

/// Expression sans les parenthèses qui l'entourent tout entière : SQL Server enregistre
/// `((0))`, `('texte')`, `(getdate())` pour `0`, `'texte'`, `getdate()`. Les parenthèses dans
/// une chaîne ne comptent pas ; `(a) + (b)` reste tel quel.
pub(crate) fn unwrap_parens(text: &str) -> &str {
    let mut text = text.trim();
    while text.starts_with('(') && text.ends_with(')') {
        let mut depth = 0usize;
        let mut quoted = false;
        let mut wraps = true;
        for (i, ch) in text.char_indices() {
            match ch {
                '\'' => quoted = !quoted,
                '(' if !quoted => depth += 1,
                ')' if !quoted => {
                    depth -= 1;
                    // Parenthèse ouvrante fermée avant la fin : elle n'entoure pas tout.
                    if depth == 0 && i + 1 < text.len() {
                        wraps = false;
                        break;
                    }
                }
                _ => {}
            }
        }
        if !wraps || depth != 0 {
            break;
        }
        text = text[1..text.len() - 1].trim();
    }
    text
}

/// Valeur par défaut d'une colonne MySQL ou MariaDB (`COLUMN_DEFAULT`, `EXTRA`, type), en
/// expression SQL comme pour les autres bases. MariaDB (10.2.7 et plus) l'écrit déjà ainsi,
/// mais note `NULL` pour une colonne sans valeur par défaut. MySQL donne un littéral sans ses
/// guillemets, et une expression (`DEFAULT_GENERATED`) sans les parenthèses qu'exige sa
/// syntaxe, sauf pour CURRENT_TIMESTAMP et ses synonymes.
pub(crate) fn mysql_default(
    default: Option<&str>,
    extra: &str,
    data_type: &str,
    mariadb: bool,
) -> Option<String> {
    let value = default?;
    if mariadb {
        let value = value.trim();
        return (!value.is_empty() && !value.eq_ignore_ascii_case("NULL"))
            .then(|| value.to_string());
    }
    let ty = data_type.trim_start().to_ascii_lowercase();
    let generated = extra.to_ascii_lowercase().contains("default_generated");
    let lower = value.trim().to_ascii_lowercase();
    // MySQL 5.7 ne marque pas CURRENT_TIMESTAMP (DEFAULT_GENERATED) : reconnu sur un type date.
    let temporal = ["timestamp", "datetime"].iter().any(|t| ty.starts_with(t));
    let now = (generated || temporal)
        && ["current_timestamp", "now", "localtime", "localtimestamp"]
            .iter()
            .any(|f| {
                lower.strip_prefix(f).is_some_and(|rest| {
                    rest.is_empty()
                        || rest
                            .strip_prefix('(')
                            .and_then(|r| r.strip_suffix(')'))
                            .is_some_and(|digits| digits.chars().all(|c| c.is_ascii_digit()))
                })
            });
    if now {
        return Some(value.trim().to_string());
    }
    if generated {
        // Les chaînes d'une expression arrivent échappées (`_utf8mb4\'a\'`).
        return Some(format!("({})", value.trim().replace("\\'", "'")));
    }
    let numeric = [
        "tinyint",
        "smallint",
        "mediumint",
        "int",
        "bigint",
        "decimal",
        "numeric",
        "float",
        "double",
        "real",
        "year",
    ]
    .iter()
    .any(|t| ty.starts_with(t));
    // Nombre d'une colonne numérique ; b'1' d'une colonne BIT : déjà écrits en SQL.
    if (numeric && value.trim().parse::<f64>().is_ok())
        || (ty.starts_with("bit") && value.starts_with("b'"))
    {
        return Some(value.trim().to_string());
    }
    Some(format!(
        "'{}'",
        value.replace('\\', "\\\\").replace('\'', "''")
    ))
}

/// Valeur reprise à chaque modification de la ligne, lue dans `EXTRA` de MySQL
/// (`DEFAULT_GENERATED on update CURRENT_TIMESTAMP(3)`) ou de MariaDB
/// (`on update current_timestamp()`).
pub(crate) fn mysql_on_update(extra: &str) -> Option<String> {
    let lower = extra.to_ascii_lowercase();
    let start = lower.find("on update ")? + "on update ".len();
    // Une seule expression (CURRENT_TIMESTAMP et ses synonymes, sans espace).
    let value = extra[start..].split_whitespace().next()?;
    Some(value.to_string())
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

/// Regroupe des lignes (table, commentaire de la table, colonne), triées par table, en
/// colonnes de chaque table.
pub(crate) fn group_table_columns(
    rows: impl IntoIterator<Item = (String, Option<String>, ColumnInfo)>,
) -> Vec<TableColumnInfo> {
    let mut tables: Vec<TableColumnInfo> = Vec::new();
    for (table, comment, column) in rows {
        match tables.last_mut() {
            Some(last) if last.table == table => last.columns.push(column),
            _ => tables.push(TableColumnInfo {
                table,
                columns: vec![column],
                comment,
            }),
        }
    }
    tables
}

/// Commentaire lu dans la base : vide ou blanc, il n'y en a pas.
pub(crate) fn comment(text: Option<String>) -> Option<String> {
    text.filter(|t| !t.trim().is_empty())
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

/// Lignes `(table, …)` d'une requête sur tout un schéma, réparties par table (ordre gardé).
pub(crate) fn by_table<T>(rows: impl IntoIterator<Item = (String, T)>) -> HashMap<String, Vec<T>> {
    let mut map: HashMap<String, Vec<T>> = HashMap::new();
    for (table, row) in rows {
        map.entry(table).or_default().push(row);
    }
    map
}

/// Conception des tables demandées (`schema_design` en lot), à partir des lignes d'index
/// (nom, colonne, unique, contrainte), de clés étrangères (comme `group_foreign_keys`) et des
/// contraintes CHECK réparties par table ; une table sans ligne n'a rien de tout cela.
pub(crate) fn designs(
    tables: &[String],
    mut indexes: HashMap<String, Vec<(String, String, bool, bool)>>,
    mut keys: HashMap<String, Vec<[String; 7]>>,
    mut checks: HashMap<String, Vec<CheckInfo>>,
) -> Vec<Option<TableDesign>> {
    tables
        .iter()
        .map(|table| {
            Some(TableDesign {
                indexes: group_indexes(indexes.remove(table).unwrap_or_default()),
                foreign_keys: group_foreign_keys(keys.remove(table).unwrap_or_default()),
                checks: checks.remove(table).unwrap_or_default(),
                triggers: Vec::new(),
            })
        })
        .collect()
}

/// En-tête d'un `CREATE TRIGGER` (SQLite, qui ne l'expose pas autrement) : moment,
/// opérations et `FOR EACH ROW`, lus avant `BEGIN`, hors chaînes et commentaires.
pub(crate) fn parse_trigger_header(sql: &str) -> (Option<TriggerTiming>, Vec<TriggerEvent>, bool) {
    let code = strip_literals(sql);
    let words: Vec<String> = code
        .split(|c: char| !(c.is_alphanumeric() || c == '_' || c == '$'))
        .filter(|w| !w.is_empty())
        .map(|w| w.to_ascii_uppercase())
        .take_while(|w| w != "BEGIN")
        .collect();
    // Après TRIGGER [IF NOT EXISTS] nom : moment et opérations jusqu'à ON.
    let Some(start) = words.iter().position(|w| w == "TRIGGER") else {
        return (None, Vec::new(), false);
    };
    let mut rest = &words[start + 1..];
    if rest.len() >= 3 && rest[0] == "IF" && rest[1] == "NOT" && rest[2] == "EXISTS" {
        rest = &rest[3..];
    }
    // Nom (éventuellement qualifié : schema.nom donne deux mots, le premier n'est jamais un
    // mot-clé attendu ici).
    let rest = rest.get(1..).unwrap_or_default();
    let on = rest.iter().position(|w| w == "ON").unwrap_or(rest.len());
    let (head, tail) = rest.split_at(on);
    let mut timing = None;
    let mut events = Vec::new();
    for (i, word) in head.iter().enumerate() {
        match word.as_str() {
            "BEFORE" => timing = Some(TriggerTiming::Before),
            "AFTER" => timing = Some(TriggerTiming::After),
            "INSTEAD" if head.get(i + 1).is_some_and(|w| w == "OF") => {
                timing = Some(TriggerTiming::InsteadOf)
            }
            // UPDATE OF colonnes : des noms, jamais ces mots-clés (sinon entre guillemets).
            "INSERT" | "UPDATE" | "DELETE" | "TRUNCATE" => {
                let event = match word.as_str() {
                    "INSERT" => TriggerEvent::Insert,
                    "UPDATE" => TriggerEvent::Update,
                    "DELETE" => TriggerEvent::Delete,
                    _ => TriggerEvent::Truncate,
                };
                if !events.contains(&event) {
                    events.push(event);
                }
            }
            _ => {}
        }
    }
    let each_row = tail
        .windows(3)
        .any(|w| w[0] == "FOR" && w[1] == "EACH" && w[2] == "ROW");
    (timing, events, each_row)
}

/// Opérations d'une liste (`INSERT,UPDATE` de SQL Server, `INSERT OR UPDATE OR DELETE`
/// d'Oracle, `INSERT` de MySQL) ; les autres mots sont ignorés.
pub(crate) fn trigger_events(list: &str) -> Vec<TriggerEvent> {
    let mut events = Vec::new();
    for word in list.split(|c: char| !c.is_ascii_alphabetic()) {
        let event = match word.to_ascii_uppercase().as_str() {
            "INSERT" => TriggerEvent::Insert,
            "UPDATE" => TriggerEvent::Update,
            "DELETE" => TriggerEvent::Delete,
            "TRUNCATE" => TriggerEvent::Truncate,
            _ => continue,
        };
        if !events.contains(&event) {
            events.push(event);
        }
    }
    events
}

/// `ALL_TRIGGERS.TRIGGER_TYPE` d'Oracle (`BEFORE EACH ROW`, `AFTER STATEMENT`, `INSTEAD OF`,
/// `COMPOUND`) : moment et niveau.
pub(crate) fn oracle_trigger_type(kind: &str) -> (Option<TriggerTiming>, bool) {
    let kind = kind.to_ascii_uppercase();
    let timing = if kind.starts_with("BEFORE") {
        Some(TriggerTiming::Before)
    } else if kind.starts_with("AFTER") {
        Some(TriggerTiming::After)
    } else if kind.starts_with("INSTEAD") {
        Some(TriggerTiming::InsteadOf)
    } else if kind.starts_with("COMPOUND") {
        Some(TriggerTiming::Compound)
    } else {
        None
    };
    // INSTEAD OF : toujours par ligne.
    let each_row = kind.contains("EACH ROW") || timing == Some(TriggerTiming::InsteadOf);
    (timing, each_row)
}

/// Texte sans chaînes, identifiants entre guillemets ni commentaires (remplacés par une
/// espace) : les mots-clés y sont lus sans risque.
fn strip_literals(sql: &str) -> String {
    let chars: Vec<char> = sql.chars().collect();
    let mut out = String::with_capacity(sql.len());
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        if c == '-' && chars.get(i + 1) == Some(&'-') {
            while i < chars.len() && chars[i] != '\n' {
                i += 1;
            }
            out.push(' ');
        } else if c == '/' && chars.get(i + 1) == Some(&'*') {
            i += 2;
            while i < chars.len() && !(chars[i] == '*' && chars.get(i + 1) == Some(&'/')) {
                i += 1;
            }
            i += 2;
            out.push(' ');
        } else if matches!(c, '\'' | '"' | '`' | '[') {
            let close = if c == '[' { ']' } else { c };
            i += 1;
            while i < chars.len() && chars[i] != close {
                i += 1;
            }
            i += 1;
            out.push_str(" x ");
        } else {
            out.push(c);
            i += 1;
        }
    }
    out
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

/// Sessions du serveur d'après des lignes de texte, colonnes dans l'ordre : identifiant,
/// identifiant d'arrêt, compte, programme, poste, base, état, requête, durée (ms), attente,
/// sessions bloquantes (séparées par des virgules), « 1 » pour la session qui lit.
pub(crate) fn activity_rows(
    rows: Vec<Vec<Option<String>>>,
    active: impl Fn(&str) -> bool,
) -> Vec<ActivitySession> {
    let text = |row: &[Option<String>], i: usize| {
        row.get(i)
            .cloned()
            .flatten()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
    };
    rows.into_iter()
        .map(|row| {
            let id = text(&row, 0).unwrap_or_default();
            let state = text(&row, 6);
            ActivitySession {
                kill_id: text(&row, 1).unwrap_or_else(|| id.clone()),
                id,
                user: text(&row, 2),
                program: text(&row, 3),
                host: text(&row, 4),
                database: text(&row, 5),
                active: state.as_deref().is_some_and(&active),
                state,
                query: text(&row, 7),
                elapsed_ms: text(&row, 8).and_then(|v| v.parse().ok()),
                wait: text(&row, 9),
                blocked_by: text(&row, 10)
                    .map(|v| {
                        v.split(',')
                            .map(|s| s.trim().to_string())
                            .filter(|s| !s.is_empty() && s != "0")
                            .collect()
                    })
                    .unwrap_or_default(),
                current: text(&row, 11).as_deref() == Some("1"),
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn trigger_header_of_sqlite() {
        use TriggerEvent::*;
        assert_eq!(
            parse_trigger_header(
                "CREATE TRIGGER IF NOT EXISTS trg_orders_audit AFTER UPDATE OF status, total ON orders
                 FOR EACH ROW WHEN NEW.status <> 'BEFORE' BEGIN INSERT INTO audit VALUES (1); END"
            ),
            (Some(TriggerTiming::After), vec![Update], true)
        );
        // Moment absent, nom entre guillemets contenant des mots-clés, commentaire.
        assert_eq!(
            parse_trigger_header(
                "create temp trigger \"after delete\" -- AFTER\n insert on main.clients begin select 1; end"
            ),
            (None, vec![Insert], false)
        );
        assert_eq!(
            parse_trigger_header("CREATE TRIGGER v_ins INSTEAD OF INSERT ON v BEGIN SELECT 1; END"),
            (Some(TriggerTiming::InsteadOf), vec![Insert], false)
        );
        assert_eq!(parse_trigger_header("not a trigger"), (None, vec![], false));
    }

    #[test]
    fn trigger_lists_and_oracle_types() {
        use TriggerEvent::*;
        assert_eq!(
            trigger_events("INSERT OR UPDATE OR DELETE"),
            vec![Insert, Update, Delete]
        );
        assert_eq!(trigger_events("UPDATE,INSERT,UPDATE"), vec![Update, Insert]);
        assert_eq!(trigger_events("LOGON"), vec![]);
        assert_eq!(
            oracle_trigger_type("BEFORE EACH ROW"),
            (Some(TriggerTiming::Before), true)
        );
        assert_eq!(
            oracle_trigger_type("AFTER STATEMENT"),
            (Some(TriggerTiming::After), false)
        );
        assert_eq!(
            oracle_trigger_type("INSTEAD OF"),
            (Some(TriggerTiming::InsteadOf), true)
        );
        assert_eq!(
            oracle_trigger_type("COMPOUND"),
            (Some(TriggerTiming::Compound), false)
        );
    }

    #[test]
    fn unwraps_parentheses() {
        assert_eq!(unwrap_parens("((0))"), "0");
        assert_eq!(unwrap_parens("('EN COURS')"), "'EN COURS'");
        assert_eq!(unwrap_parens("(getdate())"), "getdate()");
        assert_eq!(unwrap_parens("(newid())"), "newid()");
        assert_eq!(unwrap_parens("((1)+(2))"), "(1)+(2)");
        assert_eq!(unwrap_parens("(1)+(2)"), "(1)+(2)");
        assert_eq!(unwrap_parens("(')(')"), "')('");
        assert_eq!(unwrap_parens("'abc'"), "'abc'");
    }

    #[test]
    fn mysql_on_updates() {
        assert_eq!(mysql_on_update(""), None);
        assert_eq!(mysql_on_update("auto_increment"), None);
        assert_eq!(mysql_on_update("DEFAULT_GENERATED"), None);
        assert_eq!(
            mysql_on_update("DEFAULT_GENERATED on update CURRENT_TIMESTAMP").as_deref(),
            Some("CURRENT_TIMESTAMP")
        );
        assert_eq!(
            mysql_on_update("on update CURRENT_TIMESTAMP(3)").as_deref(),
            Some("CURRENT_TIMESTAMP(3)")
        );
        assert_eq!(
            mysql_on_update("on update current_timestamp()").as_deref(),
            Some("current_timestamp()")
        );
    }

    #[test]
    fn mysql_defaults() {
        let my = |d: Option<&str>, extra: &str, ty: &str| mysql_default(d, extra, ty, false);
        assert_eq!(my(None, "", "varchar(20)"), None);
        assert_eq!(my(Some("abc"), "", "varchar(20)").as_deref(), Some("'abc'"));
        assert_eq!(my(Some(""), "", "varchar(20)").as_deref(), Some("''"));
        assert_eq!(
            my(Some("l'été"), "", "varchar(20)").as_deref(),
            Some("'l''été'")
        );
        assert_eq!(my(Some("0"), "", "int").as_deref(), Some("0"));
        assert_eq!(
            my(Some("1.50"), "", "decimal(10,2)").as_deref(),
            Some("1.50")
        );
        assert_eq!(my(Some("b'1'"), "", "bit(1)").as_deref(), Some("b'1'"));
        // Chiffres dans une colonne texte : un littéral texte.
        assert_eq!(my(Some("42"), "", "char(2)").as_deref(), Some("'42'"));
        assert_eq!(
            my(Some("CURRENT_TIMESTAMP"), "DEFAULT_GENERATED", "timestamp").as_deref(),
            Some("CURRENT_TIMESTAMP")
        );
        assert_eq!(
            my(
                Some("CURRENT_TIMESTAMP(3)"),
                "DEFAULT_GENERATED on update CURRENT_TIMESTAMP(3)",
                "datetime(3)"
            )
            .as_deref(),
            Some("CURRENT_TIMESTAMP(3)")
        );
        assert_eq!(
            my(Some("uuid()"), "DEFAULT_GENERATED", "char(36)").as_deref(),
            Some("(uuid())")
        );
        assert_eq!(
            my(
                Some("concat(_utf8mb4\\'a\\',_utf8mb4\\'b\\')"),
                "DEFAULT_GENERATED",
                "varchar(9)"
            )
            .as_deref(),
            Some("(concat(_utf8mb4'a',_utf8mb4'b'))")
        );
        let maria = |d: Option<&str>| mysql_default(d, "", "varchar(20)", true);
        assert_eq!(maria(Some("NULL")), None);
        assert_eq!(maria(Some("'abc'")).as_deref(), Some("'abc'"));
        assert_eq!(
            maria(Some("current_timestamp()")).as_deref(),
            Some("current_timestamp()")
        );
        assert_eq!(maria(Some("0")).as_deref(), Some("0"));
    }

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
