//! Import de données dans une table : fichier CSV (encodage et séparateur reconnus) ou
//! classeur Excel (`.xlsx`, `.xls`, `.ods` par calamine), aperçu des premières lignes, puis
//! insertions par lots (plusieurs lignes par INSERT) dans une transaction : tout ou rien en
//! validation automatique, dans la transaction de l'onglet en validation manuelle.

use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

use calamine::{open_workbook_auto, Data, DataType, Reader};
use encoding_rs::{UTF_16BE, UTF_16LE, WINDOWS_1252};
use serde::{Deserialize, Serialize};

use crate::driver::Driver;
use crate::types::Provider;
use crate::{err, Result};

/// Lignes montrées dans l'aperçu.
pub const PREVIEW_ROWS: usize = 50;

/// Lecture d'un fichier : feuille d'un classeur, séparateur et encodage d'un CSV (absents :
/// reconnus), première ligne d'en-têtes.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadOptions {
    pub path: String,
    #[serde(default)]
    pub sheet: Option<String>,
    #[serde(default)]
    pub delimiter: Option<String>,
    #[serde(default)]
    pub encoding: Option<String>,
    #[serde(default = "yes")]
    pub header: bool,
}

const fn yes() -> bool {
    true
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DataPreview {
    /// Feuilles d'un classeur (vide pour un CSV) et celle lue.
    pub sheets: Vec<String>,
    pub sheet: Option<String>,
    /// CSV : séparateur et encodage retenus.
    pub delimiter: Option<String>,
    pub encoding: Option<String>,
    /// Noms des colonnes (en-têtes, sinon « Colonne 1 »…).
    pub columns: Vec<String>,
    pub rows: Vec<Vec<Option<String>>>,
    /// Lignes de données en tout (en-tête exclu).
    pub total: usize,
}

/// Nature d'une colonne de la table : décide de l'écriture des valeurs.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ImportKind {
    Text,
    Number,
    Date,
    Bool,
}

/// Colonne de la table remplie par une colonne du fichier.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportColumn {
    /// Nom tel qu'il s'écrit dans la requête (déjà entre délimiteurs si besoin).
    pub name: String,
    pub kind: ImportKind,
    /// Rang de la colonne du fichier.
    pub source: usize,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportRequest {
    pub session_id: String,
    /// Table telle qu'elle s'écrit dans la requête (`schéma.table`, délimiteurs compris).
    pub table: String,
    pub columns: Vec<ImportColumn>,
    pub read: ReadOptions,
    /// Cellule vide : NULL (sinon chaîne vide).
    #[serde(default = "yes")]
    pub empty_as_null: bool,
    /// Dates écrites jour d'abord (31/12/2026), sinon mois d'abord (12/31/2026).
    #[serde(default = "yes")]
    pub day_first: bool,
    /// Table vidée avant l'import (dans la même transaction).
    #[serde(default)]
    pub truncate: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
    pub rows: usize,
}

type Rows = Vec<Vec<Option<String>>>;

/// Texte d'un fichier et encodage reconnu (BOM, UTF-8 valide, sinon Windows-1252).
fn decode(bytes: &[u8], forced: Option<&str>) -> (String, &'static str) {
    if forced == Some("windows-1252") {
        return (
            WINDOWS_1252
                .decode_without_bom_handling(bytes)
                .0
                .into_owned(),
            "windows-1252",
        );
    }
    if let Some(rest) = bytes.strip_prefix(b"\xEF\xBB\xBF") {
        return (String::from_utf8_lossy(rest).into_owned(), "utf-8");
    }
    if let Some(rest) = bytes.strip_prefix(b"\xFF\xFE") {
        return (
            UTF_16LE.decode_without_bom_handling(rest).0.into_owned(),
            "utf-16le",
        );
    }
    if let Some(rest) = bytes.strip_prefix(b"\xFE\xFF") {
        return (
            UTF_16BE.decode_without_bom_handling(rest).0.into_owned(),
            "utf-16be",
        );
    }
    match std::str::from_utf8(bytes) {
        Ok(text) => (text.to_string(), "utf-8"),
        Err(_) if forced == Some("utf-8") => (String::from_utf8_lossy(bytes).into_owned(), "utf-8"),
        Err(_) => (
            WINDOWS_1252
                .decode_without_bom_handling(bytes)
                .0
                .into_owned(),
            "windows-1252",
        ),
    }
}

/// Séparateur le plus probable : celui qui découpe les premières lignes en autant de
/// colonnes (au moins deux), parmi `;`, `,`, tabulation et `|`.
fn guess_delimiter(text: &str) -> u8 {
    let lines: Vec<&str> = text
        .lines()
        .filter(|l| !l.trim().is_empty())
        .take(20)
        .collect();
    let score = |d: u8| {
        let counts: Vec<usize> = lines
            .iter()
            .map(|l| l.bytes().filter(|&b| b == d).count())
            .collect();
        let first = counts.first().copied().unwrap_or(0);
        // Même nombre sur chaque ligne : bien plus probable qu'un caractère du texte.
        let regular = counts.iter().all(|&c| c == first);
        (usize::from(first > 0 && regular), first)
    };
    b";,\t|"
        .iter()
        .copied()
        .max_by_key(|&d| score(d))
        .filter(|&d| score(d).1 > 0)
        .unwrap_or(b',')
}

fn delimiter_of(options: &ReadOptions, text: &str) -> u8 {
    match options.delimiter.as_deref() {
        Some("\\t") | Some("\t") => b'\t',
        Some(d) if d.len() == 1 => d.as_bytes()[0],
        _ => guess_delimiter(text),
    }
}

fn delimiter_name(d: u8) -> String {
    if d == b'\t' {
        "\\t".into()
    } else {
        (d as char).to_string()
    }
}

/// Classeur (selon l'extension) ou CSV.
fn is_workbook(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    [".xlsx", ".xlsm", ".xls", ".xlsb", ".ods"]
        .iter()
        .any(|e| lower.ends_with(e))
}

/// Valeur d'une cellule de classeur en texte (dates en ISO, entiers sans « .0 »).
fn cell_text(cell: &Data) -> Option<String> {
    match cell {
        Data::Empty => None,
        Data::String(s) => Some(s.clone()),
        Data::Int(i) => Some(i.to_string()),
        Data::Float(f) if f.fract() == 0.0 && f.abs() < 1e15 => Some(format!("{}", *f as i64)),
        Data::Float(f) => Some(f.to_string()),
        Data::Bool(b) => Some(b.to_string()),
        Data::DateTime(_) => cell.as_datetime().map(|t| {
            if t.time() == chrono::NaiveTime::MIN {
                t.format("%Y-%m-%d").to_string()
            } else {
                t.format("%Y-%m-%d %H:%M:%S").to_string()
            }
        }),
        Data::DateTimeIso(s) | Data::DurationIso(s) => Some(s.clone()),
        Data::Error(e) => Some(format!("#{e:?}")),
    }
}

/// Toutes les lignes du fichier (en-tête compris), avec ce qui a été reconnu.
fn read_all(options: &ReadOptions) -> Result<(Rows, DataPreview)> {
    let mut preview = DataPreview {
        sheets: Vec::new(),
        sheet: None,
        delimiter: None,
        encoding: None,
        columns: Vec::new(),
        rows: Vec::new(),
        total: 0,
    };
    let rows: Rows = if is_workbook(&options.path) {
        let mut book = open_workbook_auto(Path::new(&options.path))
            .map_err(|e| err!(Io).subject(&options.path).detail(e))?;
        preview.sheets = book.sheet_names().to_vec();
        let sheet = options
            .sheet
            .clone()
            .filter(|s| preview.sheets.contains(s))
            .or_else(|| preview.sheets.first().cloned())
            .ok_or_else(|| err!(Io).subject(&options.path))?;
        let range = book
            .worksheet_range(&sheet)
            .map_err(|e| err!(Io).subject(&options.path).detail(e))?;
        preview.sheet = Some(sheet);
        range
            .rows()
            .map(|row| row.iter().map(cell_text).collect())
            .collect()
    } else {
        let bytes = std::fs::read(&options.path)?;
        let (text, encoding) = decode(&bytes, options.encoding.as_deref());
        let delimiter = delimiter_of(options, &text);
        preview.encoding = Some(encoding.into());
        preview.delimiter = Some(delimiter_name(delimiter));
        let mut reader = csv::ReaderBuilder::new()
            .delimiter(delimiter)
            .has_headers(false)
            .flexible(true)
            .from_reader(text.as_bytes());
        let mut rows = Vec::new();
        for record in reader.records() {
            let record = record.map_err(|e| err!(Io).subject(&options.path).detail(e))?;
            rows.push(
                record
                    .iter()
                    .map(|v| (!v.is_empty()).then(|| v.to_string()))
                    .collect(),
            );
        }
        rows
    };
    // Lignes entièrement vides (fin de fichier, classeur) : ignorées.
    let rows: Rows = rows
        .into_iter()
        .filter(|r: &Vec<Option<String>>| {
            r.iter()
                .any(|v| v.as_deref().is_some_and(|s| !s.trim().is_empty()))
        })
        .collect();
    Ok((rows, preview))
}

/// En-têtes et lignes de données.
fn split_header(mut rows: Rows, header: bool) -> (Vec<String>, Rows) {
    let width = rows.iter().map(Vec::len).max().unwrap_or(0);
    let columns = if header && !rows.is_empty() {
        let names = rows.remove(0);
        (0..width)
            .map(|i| {
                names
                    .get(i)
                    .cloned()
                    .flatten()
                    .map(|n| n.trim().to_string())
                    .filter(|n| !n.is_empty())
                    .unwrap_or_else(|| format!("#{}", i + 1))
            })
            .collect()
    } else {
        (0..width).map(|i| format!("#{}", i + 1)).collect()
    };
    (columns, rows)
}

/// Aperçu d'un fichier : feuilles, séparateur, encodage, colonnes, premières lignes.
pub fn preview(options: &ReadOptions) -> Result<DataPreview> {
    let (rows, mut preview) = read_all(options)?;
    let (columns, rows) = split_header(rows, options.header);
    preview.columns = columns;
    preview.total = rows.len();
    preview.rows = rows.into_iter().take(PREVIEW_ROWS).collect();
    Ok(preview)
}

/// Nombre écrit en notation SQL : signe, chiffres, point décimal, exposant.
fn is_number(text: &str) -> bool {
    let s = text.strip_prefix(['-', '+']).unwrap_or(text);
    let (mantissa, exponent) = match s.split_once(['e', 'E']) {
        Some((m, e)) => (m, Some(e.strip_prefix(['-', '+']).unwrap_or(e))),
        None => (s, None),
    };
    let (int, frac) = mantissa.split_once('.').unwrap_or((mantissa, ""));
    let digits = |p: &str| p.bytes().all(|b| b.is_ascii_digit());
    (!int.is_empty() || !frac.is_empty())
        && digits(int)
        && digits(frac)
        && exponent.is_none_or(|e| !e.is_empty() && digits(e))
}

/// Nombre écrit à la française ou avec des espaces de milliers (`1 234,5`) : `1234.5`.
fn number(text: &str) -> Option<String> {
    let compact: String = text
        .trim()
        .chars()
        .filter(|c| !matches!(c, ' ' | '\u{a0}' | '\u{202f}'))
        .collect();
    if is_number(&compact) {
        return Some(compact);
    }
    // Virgule décimale, sans point : 12,5.
    if compact.matches(',').count() == 1 && !compact.contains('.') {
        let dotted = compact.replace(',', ".");
        if is_number(&dotted) {
            return Some(dotted);
        }
    }
    None
}

/// Date ou date et heure lue (ISO, ou JJ/MM/AAAA selon `day_first`), en ISO.
fn date(text: &str, day_first: bool) -> Option<String> {
    let t = text.trim();
    let iso = |d: &str| {
        chrono::NaiveDate::parse_from_str(d, "%Y-%m-%d")
            .ok()
            .map(|d| d.format("%Y-%m-%d").to_string())
    };
    let (day, time) = match t.split_once([' ', 'T']) {
        Some((d, rest)) => (d, Some(rest.trim())),
        None => (t, None),
    };
    let day = iso(day).or_else(|| {
        let parts: Vec<&str> = day.split(['/', '.', '-']).collect();
        let [a, b, c] = parts[..] else { return None };
        let (d, m) = if day_first { (a, b) } else { (b, a) };
        let year: i32 = if c.len() == 2 {
            2000 + c.parse::<i32>().ok()?
        } else {
            c.parse().ok()?
        };
        chrono::NaiveDate::from_ymd_opt(year, m.parse().ok()?, d.parse().ok()?)
            .map(|d| d.format("%Y-%m-%d").to_string())
    })?;
    match time {
        Some(time) if !time.is_empty() => {
            let ok = chrono::NaiveTime::parse_from_str(time, "%H:%M:%S%.f")
                .or_else(|_| chrono::NaiveTime::parse_from_str(time, "%H:%M"))
                .ok()?;
            Some(format!("{day} {}", ok.format("%H:%M:%S%.f")))
        }
        _ => Some(day),
    }
}

/// Valeur écrite dans l'instruction selon la base et la nature de la colonne.
pub fn literal(
    provider: Provider,
    kind: ImportKind,
    value: Option<&str>,
    empty_as_null: bool,
    day_first: bool,
) -> String {
    let Some(value) = value else {
        return if empty_as_null {
            "NULL".into()
        } else {
            quoted(provider, "")
        };
    };
    if value.is_empty() && empty_as_null {
        return "NULL".into();
    }
    match kind {
        ImportKind::Number => number(value).unwrap_or_else(|| quoted(provider, value)),
        ImportKind::Bool => {
            let on = match value.trim().to_lowercase().as_str() {
                "true" | "1" | "oui" | "yes" | "vrai" | "da" => Some(true),
                "false" | "0" | "non" | "no" | "faux" | "ne" => Some(false),
                _ => None,
            };
            match (on, provider) {
                (Some(on), Provider::Postgres | Provider::Duckdb) => {
                    if on { "TRUE" } else { "FALSE" }.into()
                }
                (Some(on), _) => if on { "1" } else { "0" }.into(),
                (None, _) => quoted(provider, value),
            }
        }
        ImportKind::Date => match date(value, day_first) {
            Some(iso) if provider == Provider::Oracle && iso.len() == 10 => format!("DATE '{iso}'"),
            Some(iso) if provider == Provider::Oracle => format!("TIMESTAMP '{iso}'"),
            Some(iso) => format!("'{iso}'"),
            None => quoted(provider, value),
        },
        ImportKind::Text => quoted(provider, value),
    }
}

pub(crate) fn quoted(provider: Provider, value: &str) -> String {
    let mut text = value.replace('\'', "''");
    if matches!(provider, Provider::Mysql | Provider::Mariadb) {
        text = text.replace('\\', "\\\\");
    }
    if provider == Provider::SqlServer {
        format!("N'{text}'")
    } else {
        format!("'{text}'")
    }
}

/// Lignes par instruction : plusieurs lignes par INSERT, sans dépasser les limites (1000
/// lignes par VALUES pour SQL Server ; INSERT ALL pour Oracle, dont la documentation limite
/// l'ensemble des colonnes citées à 999).
pub(crate) fn batch_size(provider: Provider, columns: usize) -> usize {
    match provider {
        Provider::Oracle => (999 / columns.max(1)).clamp(1, 100),
        _ => 500,
    }
}

/// Instruction qui insère un lot de lignes.
pub fn insert_statement(
    provider: Provider,
    table: &str,
    columns: &[ImportColumn],
    rows: &[Vec<String>],
) -> String {
    let names = columns
        .iter()
        .map(|c| c.name.as_str())
        .collect::<Vec<_>>()
        .join(", ");
    insert_rows(provider, &format!("{table} ({names})"), rows)
}

/// `insert_statement` dont la cible est déjà écrite (`table (colonnes)`).
pub(crate) fn insert_rows(provider: Provider, target: &str, rows: &[Vec<String>]) -> String {
    if provider == Provider::Oracle {
        let into: Vec<String> = rows
            .iter()
            .map(|r| format!("INTO {target} VALUES ({})", r.join(", ")))
            .collect();
        return format!("INSERT ALL\n{}\nSELECT 1 FROM dual", into.join("\n"));
    }
    let values: Vec<String> = rows.iter().map(|r| format!("({})", r.join(", "))).collect();
    format!("INSERT INTO {target} VALUES\n{}", values.join(",\n"))
}

/// Importe les lignes du fichier dans la table, par lots ; `progress` reçoit le nombre de
/// lignes insérées. Annulé par `cancel` entre deux lots.
pub async fn import(
    driver: &mut dyn Driver,
    provider: Provider,
    manual: bool,
    request: &ImportRequest,
    cancel: &AtomicBool,
    progress: &mut (dyn FnMut(usize) + Send),
) -> Result<ImportResult> {
    let (rows, _) = read_all(&request.read)?;
    let (_, rows) = split_header(rows, request.read.header);
    // Validation automatique : tout dans une transaction, annulée au moindre échec.
    if !manual {
        driver.set_auto_commit(false).await?;
    }
    let outcome = insert_all(driver, provider, request, &rows, cancel, progress).await;
    if !manual {
        if outcome.is_ok() {
            if let Err(e) = driver.commit().await {
                let _ = driver.rollback().await;
                let _ = driver.set_auto_commit(true).await;
                return Err(e);
            }
        } else {
            let _ = driver.rollback().await;
        }
        let _ = driver.set_auto_commit(true).await;
    }
    outcome
}

async fn insert_all(
    driver: &mut dyn Driver,
    provider: Provider,
    request: &ImportRequest,
    rows: &Rows,
    cancel: &AtomicBool,
    progress: &mut (dyn FnMut(usize) + Send),
) -> Result<ImportResult> {
    if request.truncate {
        driver
            .execute(&format!("DELETE FROM {}", request.table), 1)
            .await?;
    }
    let mut done = 0;
    for chunk in rows.chunks(batch_size(provider, request.columns.len())) {
        if cancel.load(Ordering::Relaxed) {
            return Err(err!(Cancelled));
        }
        let values: Vec<Vec<String>> = chunk
            .iter()
            .map(|row| {
                request
                    .columns
                    .iter()
                    .map(|c| {
                        let value = row.get(c.source).cloned().flatten();
                        literal(
                            provider,
                            c.kind,
                            value.as_deref(),
                            request.empty_as_null,
                            request.day_first,
                        )
                    })
                    .collect()
            })
            .collect();
        let sql = insert_statement(provider, &request.table, &request.columns, &values);
        // Ligne en échec : son rang dans le fichier (en-tête compris) aide à la retrouver.
        driver.execute(&sql, 1).await.map_err(|mut e| {
            let first = done + 1 + usize::from(request.read.header);
            e.subject = Some(format!("{first}-{}", first + chunk.len() - 1));
            e
        })?;
        done += chunk.len();
        progress(done);
    }
    Ok(ImportResult { rows: done })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn col(name: &str, kind: ImportKind, source: usize) -> ImportColumn {
        ImportColumn {
            name: name.into(),
            kind,
            source,
        }
    }

    #[test]
    fn valeurs_selon_la_colonne_et_la_base() {
        let l = |p, k, v: &str| literal(p, k, Some(v), true, true);
        assert_eq!(
            l(Provider::Postgres, ImportKind::Number, "1 234,5"),
            "1234.5"
        );
        assert_eq!(
            l(Provider::Postgres, ImportKind::Number, "12.5e3"),
            "12.5e3"
        );
        assert_eq!(l(Provider::Postgres, ImportKind::Number, "n/a"), "'n/a'");
        assert_eq!(
            l(Provider::SqlServer, ImportKind::Text, "l'été"),
            "N'l''été'"
        );
        assert_eq!(l(Provider::Mysql, ImportKind::Text, "a\\b"), "'a\\\\b'");
        assert_eq!(l(Provider::Postgres, ImportKind::Bool, "oui"), "TRUE");
        assert_eq!(l(Provider::SqlServer, ImportKind::Bool, "false"), "0");
        assert_eq!(
            l(Provider::Oracle, ImportKind::Date, "31/12/2026"),
            "DATE '2026-12-31'"
        );
        assert_eq!(
            l(Provider::Oracle, ImportKind::Date, "2026-12-31 08:30"),
            "TIMESTAMP '2026-12-31 08:30:00'"
        );
        assert_eq!(
            literal(
                Provider::Postgres,
                ImportKind::Date,
                Some("12/31/2026"),
                true,
                false
            ),
            "'2026-12-31'"
        );
        assert_eq!(
            literal(Provider::Postgres, ImportKind::Text, None, true, true),
            "NULL"
        );
        assert_eq!(
            literal(Provider::Postgres, ImportKind::Text, Some(""), false, true),
            "''"
        );
    }

    #[test]
    fn insertions_par_lots() {
        let columns = [
            col("id", ImportKind::Number, 0),
            col("nom", ImportKind::Text, 1),
        ];
        let rows = vec![
            vec!["1".into(), "'a'".into()],
            vec!["2".into(), "'b'".into()],
        ];
        assert_eq!(
            insert_statement(Provider::Postgres, "t", &columns, &rows),
            "INSERT INTO t (id, nom) VALUES\n(1, 'a'),\n(2, 'b')"
        );
        assert_eq!(
            insert_statement(Provider::Oracle, "HR.T", &columns, &rows),
            "INSERT ALL\nINTO HR.T (id, nom) VALUES (1, 'a')\nINTO HR.T (id, nom) VALUES (2, 'b')\nSELECT 1 FROM dual"
        );
    }

    #[test]
    fn csv_encodage_et_separateur_reconnus() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("clients.csv");
        // Windows-1252 (é = 0xE9), point-virgule, ligne vide à la fin.
        std::fs::write(
            &path,
            b"id;nom;ville\n1;\xc9lise;Lyon\n2;\"Dupont; Jean\";\n\n",
        )
        .unwrap();
        let preview = preview(&ReadOptions {
            path: path.to_string_lossy().into(),
            header: true,
            ..ReadOptions::default()
        })
        .unwrap();
        assert_eq!(preview.encoding.as_deref(), Some("windows-1252"));
        assert_eq!(preview.delimiter.as_deref(), Some(";"));
        assert_eq!(preview.columns, ["id", "nom", "ville"]);
        assert_eq!(preview.total, 2);
        assert_eq!(preview.rows[0][1].as_deref(), Some("Élise"));
        assert_eq!(
            preview.rows[1],
            [Some("2".into()), Some("Dupont; Jean".into()), None]
        );
    }

    #[test]
    fn classeur_excel() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("ventes.xlsx");
        let mut book = rust_xlsxwriter::Workbook::new();
        let sheet = book.add_worksheet().set_name("Ventes").unwrap();
        sheet.write(0, 0, "Produit").unwrap();
        sheet.write(0, 1, "Quantité").unwrap();
        sheet.write(1, 0, "Thé").unwrap();
        sheet.write(1, 1, 3).unwrap();
        sheet.write(2, 0, "Café").unwrap();
        sheet.write(2, 1, 2.5).unwrap();
        book.save(&path).unwrap();
        let preview = preview(&ReadOptions {
            path: path.to_string_lossy().into(),
            header: true,
            ..ReadOptions::default()
        })
        .unwrap();
        assert_eq!(preview.sheets, ["Ventes"]);
        assert_eq!(preview.columns, ["Produit", "Quantité"]);
        assert_eq!(preview.rows[0], [Some("Thé".into()), Some("3".into())]);
        assert_eq!(preview.rows[1][1].as_deref(), Some("2.5"));
    }
}
