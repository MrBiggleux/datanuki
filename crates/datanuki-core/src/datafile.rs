//! Fichiers de données ouverts comme une base (issue #15) : un CSV, un JSON ou un Parquet
//! devient une vue DuckDB qui lit le fichier à chaque requête (`read_csv_auto`,
//! `read_json_auto`, `read_parquet`, compilés avec l'application : rien n'est téléchargé) ;
//! un classeur (Excel, OpenDocument) est lu par calamine, chaque feuille non vide devient une
//! table aux colonnes typées d'après ses cellules. Noms tirés du nom du fichier, sans
//! collision avec les objets déjà là.

use std::path::Path;

use calamine::{open_workbook_auto, Data, DataType, Reader};
use serde::Serialize;

use crate::{err, Result};

/// Lignes insérées par instruction (classeurs).
const BATCH: usize = 500;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum DataFileKind {
    Csv,
    Json,
    Parquet,
    Workbook,
}

/// Fichier rattaché : ses objets (vues, ou tables d'un classeur) dans le schéma `main`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachedFile {
    pub path: String,
    pub kind: DataFileKind,
    pub objects: Vec<String>,
}

/// Nature d'un fichier d'après son extension (`.csv.gz`… compris) ; `None` : pas un fichier
/// de données.
pub fn kind_of(path: &str) -> Option<DataFileKind> {
    let lower = path.to_lowercase();
    let lower = lower.strip_suffix(".gz").unwrap_or(&lower);
    let ext = Path::new(lower).extension()?.to_str()?;
    Some(match ext {
        "csv" | "tsv" | "tab" => DataFileKind::Csv,
        "json" | "jsonl" | "ndjson" => DataFileKind::Json,
        "parquet" => DataFileKind::Parquet,
        "xlsx" | "xlsm" | "xlsb" | "xls" | "ods" if !path.to_lowercase().ends_with(".gz") => {
            DataFileKind::Workbook
        }
        _ => return None,
    })
}

/// Nom d'objet tiré d'un texte (nom de fichier sans extension, feuille) : lettres, chiffres
/// et `_`, jamais vide ni commençant par un chiffre ; sans collision (casse ignorée, comme
/// DuckDB) avec `taken`, qui le reçoit.
pub fn object_name(base: &str, taken: &mut Vec<String>) -> String {
    let mut name = String::new();
    for c in base.chars() {
        if c.is_alphanumeric() {
            name.push(c);
        } else if !name.ends_with('_') {
            name.push('_');
        }
    }
    let name = name.trim_matches('_');
    let name = match name.chars().next() {
        None => "data".to_string(),
        Some(c) if c.is_ascii_digit() => format!("t_{name}"),
        Some(_) => name.to_string(),
    };
    let free = |n: &str| !taken.iter().any(|t| t.eq_ignore_ascii_case(n));
    let mut chosen = name.clone();
    let mut i = 2;
    while !free(&chosen) {
        chosen = format!("{name}_{i}");
        i += 1;
    }
    taken.push(chosen.clone());
    chosen
}

/// Nom de base d'un fichier : son nom sans extension(s) de données (`ventes.csv.gz` →
/// `ventes`).
pub fn file_stem(path: &str) -> String {
    // Séparateurs des deux systèmes : le nom reste le même partout.
    let name = path.rsplit(['/', '\\']).next().unwrap_or(path);
    let name = if name.is_empty() { "data" } else { name };
    let name = name.strip_suffix(".gz").unwrap_or(name);
    match name.rfind('.') {
        Some(i) if i > 0 => name[..i].to_string(),
        _ => name.to_string(),
    }
}

/// Identifiant entre guillemets doubles.
pub fn quote_ident(name: &str) -> String {
    format!("\"{}\"", name.replace('"', "\"\""))
}

/// Chaîne SQL entre apostrophes.
pub fn quote_text(text: &str) -> String {
    format!("'{}'", text.replace('\'', "''"))
}

/// Vue qui lit un CSV, un JSON ou un Parquet (`None` pour un classeur).
pub fn view_sql(name: &str, path: &str, kind: DataFileKind) -> Option<String> {
    let reader = match kind {
        DataFileKind::Csv => "read_csv_auto",
        DataFileKind::Json => "read_json_auto",
        DataFileKind::Parquet => "read_parquet",
        DataFileKind::Workbook => return None,
    };
    Some(format!(
        "CREATE VIEW {} AS SELECT * FROM {reader}({})",
        quote_ident(name),
        quote_text(path)
    ))
}

/// Type d'une colonne de classeur, d'après ses cellules non vides.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ColumnType {
    Integer,
    Double,
    Boolean,
    Date,
    Timestamp,
    Text,
}

impl ColumnType {
    fn sql(self) -> &'static str {
        match self {
            ColumnType::Integer => "BIGINT",
            ColumnType::Double => "DOUBLE",
            ColumnType::Boolean => "BOOLEAN",
            ColumnType::Date => "DATE",
            ColumnType::Timestamp => "TIMESTAMP",
            ColumnType::Text => "VARCHAR",
        }
    }
}

/// Feuille lue : colonnes (première ligne, sinon « #1 »…), leurs types et les lignes.
#[derive(Debug, Clone)]
pub struct SheetData {
    pub sheet: String,
    pub columns: Vec<String>,
    pub types: Vec<ColumnType>,
    pub rows: Vec<Vec<Option<String>>>,
}

fn cell_type(cell: &Data) -> Option<ColumnType> {
    Some(match cell {
        Data::Empty => return None,
        Data::Int(_) => ColumnType::Integer,
        Data::Float(f) if f.fract() == 0.0 && f.abs() < 1e15 => ColumnType::Integer,
        Data::Float(_) => ColumnType::Double,
        Data::Bool(_) => ColumnType::Boolean,
        Data::DateTime(_) | Data::DateTimeIso(_) => match cell.as_datetime() {
            Some(t) if t.time() == chrono::NaiveTime::MIN => ColumnType::Date,
            Some(_) => ColumnType::Timestamp,
            None => ColumnType::Text,
        },
        Data::String(s) if s.trim().is_empty() => return None,
        _ => ColumnType::Text,
    })
}

/// Type commun de deux cellules d'une colonne (entiers et décimaux : décimaux ; dates et
/// horodatages : horodatages ; sinon texte).
fn merge(a: ColumnType, b: ColumnType) -> ColumnType {
    use ColumnType::*;
    match (a, b) {
        _ if a == b => a,
        (Integer, Double) | (Double, Integer) => Double,
        (Date, Timestamp) | (Timestamp, Date) => Timestamp,
        _ => Text,
    }
}

/// Valeur d'une cellule en texte, selon le type de sa colonne (DuckDB convertit le texte à
/// l'insertion).
fn cell_value(cell: &Data, ty: ColumnType) -> Option<String> {
    match cell {
        Data::Empty => None,
        Data::String(s) if s.trim().is_empty() && ty != ColumnType::Text => None,
        Data::String(s) => Some(s.clone()),
        Data::Int(i) => Some(i.to_string()),
        Data::Float(f) if f.fract() == 0.0 && f.abs() < 1e15 => Some(format!("{}", *f as i64)),
        Data::Float(f) => Some(f.to_string()),
        Data::Bool(b) => Some(b.to_string()),
        Data::DateTime(_) | Data::DateTimeIso(_) => match (cell.as_datetime(), ty) {
            (Some(t), ColumnType::Date) => Some(t.format("%Y-%m-%d").to_string()),
            (Some(t), _) => Some(t.format("%Y-%m-%d %H:%M:%S").to_string()),
            (None, _) => cell.as_string(),
        },
        Data::DurationIso(s) => Some(s.clone()),
        Data::Error(e) => Some(format!("#{e:?}")),
    }
}

/// Feuille en colonnes typées : première ligne non vide pour les noms, lignes vides ignorées.
pub fn sheet_data(sheet: &str, cells: Vec<Vec<Data>>) -> Option<SheetData> {
    let filled = |row: &Vec<Data>| row.iter().any(|c| cell_type(c).is_some());
    let mut rows = cells.into_iter().filter(filled);
    let header = rows.next()?;
    let body: Vec<Vec<Data>> = rows.collect();
    let width = header
        .len()
        .max(body.iter().map(Vec::len).max().unwrap_or(0));
    let mut taken = Vec::new();
    let columns = (0..width)
        .map(|i| {
            let text = header
                .get(i)
                .and_then(|c| cell_value(c, ColumnType::Text))
                .map(|t| t.trim().to_string())
                .filter(|t| !t.is_empty())
                .unwrap_or_else(|| format!("#{}", i + 1));
            unique_column(&text, &mut taken)
        })
        .collect();
    let types: Vec<ColumnType> = (0..width)
        .map(|i| {
            body.iter()
                .filter_map(|row| row.get(i).and_then(cell_type))
                .reduce(merge)
                .unwrap_or(ColumnType::Text)
        })
        .collect();
    let rows = body
        .iter()
        .map(|row| {
            (0..width)
                .map(|i| row.get(i).and_then(|c| cell_value(c, types[i])))
                .collect()
        })
        .collect();
    Some(SheetData {
        sheet: sheet.to_string(),
        columns,
        types,
        rows,
    })
}

/// Nom de colonne tel quel, rendu unique (casse ignorée) par un suffixe.
fn unique_column(text: &str, taken: &mut Vec<String>) -> String {
    let mut chosen = text.to_string();
    let mut i = 2;
    while taken.iter().any(|t| t.eq_ignore_ascii_case(&chosen)) {
        chosen = format!("{text}_{i}");
        i += 1;
    }
    taken.push(chosen.clone());
    chosen
}

/// Feuilles non vides d'un classeur.
pub fn read_workbook(path: &str) -> Result<Vec<SheetData>> {
    let mut book =
        open_workbook_auto(Path::new(path)).map_err(|e| err!(Io).subject(path).detail(e))?;
    let names = book.sheet_names().to_vec();
    let mut out = Vec::new();
    for name in names {
        let range = book
            .worksheet_range(&name)
            .map_err(|e| err!(Io).subject(path).detail(e))?;
        let cells = range.rows().map(<[Data]>::to_vec).collect();
        out.extend(sheet_data(&name, cells));
    }
    Ok(out)
}

/// CREATE TABLE d'une feuille, puis ses INSERT par lots.
pub fn sheet_statements(name: &str, sheet: &SheetData) -> Vec<String> {
    let columns = sheet
        .columns
        .iter()
        .zip(&sheet.types)
        .map(|(c, t)| format!("{} {}", quote_ident(c), t.sql()))
        .collect::<Vec<_>>()
        .join(", ");
    let mut out = vec![format!("CREATE TABLE {} ({columns})", quote_ident(name))];
    for chunk in sheet.rows.chunks(BATCH) {
        let values = chunk
            .iter()
            .map(|row| {
                let cells = row
                    .iter()
                    .map(|v| v.as_deref().map_or_else(|| "NULL".into(), quote_text))
                    .collect::<Vec<_>>()
                    .join(", ");
                format!("({cells})")
            })
            .collect::<Vec<_>>()
            .join(", ");
        out.push(format!("INSERT INTO {} VALUES {values}", quote_ident(name)));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kinds_by_extension() {
        assert_eq!(kind_of("/d/ventes.CSV"), Some(DataFileKind::Csv));
        assert_eq!(kind_of("ventes.tsv.gz"), Some(DataFileKind::Csv));
        assert_eq!(kind_of("a.ndjson"), Some(DataFileKind::Json));
        assert_eq!(kind_of("a.parquet"), Some(DataFileKind::Parquet));
        assert_eq!(kind_of("C:\\x\\Budget.xlsx"), Some(DataFileKind::Workbook));
        assert_eq!(kind_of("a.ods"), Some(DataFileKind::Workbook));
        assert_eq!(kind_of("a.xlsx.gz"), None);
        assert_eq!(kind_of("a.sql"), None);
        assert_eq!(kind_of("csv"), None);
    }

    #[test]
    fn names_from_files() {
        assert_eq!(file_stem("/d/ventes 2024.csv.gz"), "ventes 2024");
        assert_eq!(file_stem("C:\\x\\.hidden"), ".hidden");
        let mut taken = vec!["VENTES_2024".to_string()];
        assert_eq!(object_name("ventes 2024", &mut taken), "ventes_2024_2");
        assert_eq!(object_name("2024-ventes", &mut taken), "t_2024_ventes");
        assert_eq!(object_name("Étés ☀", &mut taken), "Étés");
        assert_eq!(object_name("***", &mut taken), "data");
        assert_eq!(object_name("***", &mut taken), "data_2");
    }

    #[test]
    fn views_quote_path_and_name() {
        assert_eq!(
            view_sql("o'k", "/d/l'été.csv", DataFileKind::Csv).unwrap(),
            "CREATE VIEW \"o'k\" AS SELECT * FROM read_csv_auto('/d/l''été.csv')"
        );
        assert!(view_sql("x", "/d/x.xlsx", DataFileKind::Workbook).is_none());
        assert!(view_sql("x", "x.parquet", DataFileKind::Parquet)
            .unwrap()
            .contains("read_parquet('x.parquet')"));
    }

    #[test]
    fn sheet_types_and_values() {
        let date = Data::DateTime(calamine::ExcelDateTime::new(
            45658.0,
            calamine::ExcelDateTimeType::DateTime,
            false,
        ));
        let stamp = Data::DateTime(calamine::ExcelDateTime::new(
            45658.5,
            calamine::ExcelDateTimeType::DateTime,
            false,
        ));
        let cells = vec![
            vec![Data::Empty, Data::Empty],
            vec![
                Data::String("id".into()),
                Data::String("Prix".into()),
                Data::String("id".into()),
                Data::Empty,
                Data::String("Le".into()),
                Data::String("Actif".into()),
            ],
            vec![
                Data::Float(1.0),
                Data::Float(1.5),
                Data::String("a".into()),
                Data::Empty,
                date.clone(),
                Data::Bool(true),
            ],
            vec![
                Data::Int(2),
                Data::Int(3),
                Data::Int(7),
                Data::Empty,
                stamp,
                Data::Empty,
            ],
        ];
        let sheet = sheet_data("Feuil1", cells).unwrap();
        assert_eq!(sheet.columns, ["id", "Prix", "id_2", "#4", "Le", "Actif"]);
        use ColumnType::*;
        assert_eq!(
            sheet.types,
            [Integer, Double, Text, Text, Timestamp, Boolean]
        );
        assert_eq!(
            sheet.rows[0],
            [
                Some("1".into()),
                Some("1.5".into()),
                Some("a".into()),
                None,
                Some("2025-01-01 00:00:00".into()),
                Some("true".into())
            ]
        );
        assert_eq!(sheet.rows[1][4].as_deref(), Some("2025-01-01 12:00:00"));
        assert!(sheet_data("vide", vec![vec![Data::Empty]]).is_none());
        let statements = sheet_statements("t", &sheet);
        assert_eq!(
            statements[0],
            "CREATE TABLE \"t\" (\"id\" BIGINT, \"Prix\" DOUBLE, \"id_2\" VARCHAR, \"#4\" VARCHAR, \"Le\" TIMESTAMP, \"Actif\" BOOLEAN)"
        );
        assert!(statements[1].starts_with("INSERT INTO \"t\" VALUES ('1', '1.5', 'a', NULL, "));
    }
}
