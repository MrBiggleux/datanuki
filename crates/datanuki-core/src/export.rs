//! Export d'un jeu de résultats : CSV (UTF-8 avec BOM, lisible par Excel), classeur Excel
//! (.xlsx : nombres en nombres, en-tête en gras, première ligne figée, filtres), JSON (tableau
//! d'objets), SQL (`INSERT` par ligne), Markdown ou Parquet (`parquet.rs`).
//!
//! Écrit au fil de l'eau (`ExportWriter`) : les lignes lues de la grille (`write`), ou toute
//! la requête relue en flux par le moteur (`Sessions::export_query`), sans jamais la garder
//! en mémoire (Excel en « mémoire constante »).

use std::fs::File;
use std::io::{BufWriter, Write};
use std::path::Path;

use rust_xlsxwriter::{Format, Workbook};

use std::sync::atomic::{AtomicBool, Ordering};

use crate::driver::{Driver, ScanItem};
use crate::import::{literal, ImportKind};
use crate::types::*;
use crate::{err, Result};

/// Limite d'Excel : 1 048 576 lignes, en-tête compris.
const XLSX_MAX_ROWS: usize = 1_048_575;

/// Lignes lues avant de fixer la largeur des colonnes Excel (mémoire constante : les largeurs
/// précèdent les lignes dans le fichier).
const XLSX_SAMPLE: usize = 500;

/// Exporte des lignes déjà lues (résultat de la grille) ; rend le nombre de lignes écrites.
pub fn write(
    path: &Path,
    columns: &[ColumnMeta],
    rows: &[Row],
    options: &ExportOptions,
) -> Result<usize> {
    let mut writer = ExportWriter::create(path, columns, options)?;
    writer.write(rows)?;
    Ok(writer.finish()?.rows)
}

/// Exporte tout le résultat de `sql`, relu en flux (`Driver::scan`) et écrit au fil de l'eau ;
/// `progress` reçoit le nombre de lignes écrites. Annulé, en échec ou sans résultat : le fichier
/// commencé est supprimé. Excel s'arrête à sa limite de lignes (`truncated`).
pub async fn export_query(
    driver: &mut dyn Driver,
    sql: &str,
    path: &Path,
    options: &ExportOptions,
    masker: Option<&crate::masking::Masker>,
    cancel: &AtomicBool,
    progress: &mut (dyn FnMut(usize) + Send),
) -> Result<ExportSummary> {
    let (tx, mut rx) = tokio::sync::mpsc::channel(2);
    let write = async move {
        let mut writer: Option<ExportWriter> = None;
        // Masquage : plan établi sur le premier lot (noms et forme des valeurs), puis appliqué
        // à chaque lot.
        let mut columns: Vec<ColumnMeta> = Vec::new();
        let mut plan: Option<Vec<Option<crate::masking::MaskMethod>>> = None;
        while let Some(item) = rx.recv().await {
            if cancel.load(Ordering::Relaxed) {
                return Err(err!(Cancelled));
            }
            match item {
                ScanItem::Columns(cols) => {
                    writer = Some(ExportWriter::create(path, &cols, options)?);
                    columns = cols;
                }
                ScanItem::Rows(mut rows) => {
                    let Some(writer) = writer.as_mut() else {
                        continue;
                    };
                    if let Some(masker) = masker {
                        let plan = plan.get_or_insert_with(|| masker.plan(&columns, &rows));
                        crate::masking::apply_plan(plan, &mut columns, &mut rows);
                    }
                    writer.write(&rows)?;
                    progress(writer.rows());
                    // Limite d'Excel : la lecture s'arrête (le canal fermé l'interrompt).
                    if writer.full() {
                        break;
                    }
                }
            }
        }
        if cancel.load(Ordering::Relaxed) {
            return Err(err!(Cancelled));
        }
        // Instruction sans résultat (modification, DDL) : rien à exporter.
        writer
            .ok_or_else(|| err!(Export).detail("no result set"))?
            .finish()
    };
    let (read, written) = tokio::join!(driver.scan(sql, tx), write);
    let outcome = match (read, written) {
        (_, Ok(summary)) if summary.truncated => Ok(summary),
        (Err(error), _) => Err(error),
        (Ok(()), written) => written,
    };
    if outcome.is_err() {
        let _ = std::fs::remove_file(path);
    }
    outcome
}

/// Fichier d'export en cours d'écriture.
pub struct ExportWriter {
    columns: Vec<ColumnMeta>,
    options: ExportOptions,
    out: Output,
    rows: usize,
    truncated: bool,
}

enum Output {
    Csv(Box<csv::Writer<BufWriter<File>>>),
    Xlsx(Box<XlsxOutput>),
    Json {
        file: BufWriter<File>,
        first: bool,
    },
    Sql {
        file: BufWriter<File>,
        prefix: String,
    },
    Markdown(BufWriter<File>),
    Parquet(Box<crate::parquet::ParquetWriter>),
}

struct XlsxOutput {
    workbook: Workbook,
    path: std::path::PathBuf,
    /// Premières lignes gardées le temps de mesurer les colonnes.
    sample: Vec<Row>,
    started: bool,
    next_row: u32,
}

fn xlsx_error(e: rust_xlsxwriter::XlsxError) -> crate::Error {
    err!(Export).detail(e)
}

impl ExportWriter {
    pub fn create(path: &Path, columns: &[ColumnMeta], options: &ExportOptions) -> Result<Self> {
        let out = match options.format {
            ExportFormat::Csv => {
                let mut file = BufWriter::new(File::create(path)?);
                // BOM : Excel reconnaît l'UTF-8 (accents, alphabet cyrillique…).
                file.write_all(b"\xEF\xBB\xBF")?;
                let delimiter = u8::try_from(options.delimiter).unwrap_or(b';');
                let mut writer = csv::WriterBuilder::new()
                    .delimiter(delimiter)
                    .from_writer(file);
                if options.header {
                    writer
                        .write_record(columns.iter().map(|c| c.name.as_str()))
                        .map_err(csv_error)?;
                }
                Output::Csv(Box::new(writer))
            }
            ExportFormat::Xlsx => {
                let mut workbook = Workbook::new();
                let sheet = workbook
                    .add_worksheet_with_constant_memory()
                    .map_err(xlsx_error)?;
                sheet.set_name(sheet_name(options)).map_err(xlsx_error)?;
                Output::Xlsx(Box::new(XlsxOutput {
                    workbook,
                    path: path.to_path_buf(),
                    sample: Vec::new(),
                    started: false,
                    next_row: 0,
                }))
            }
            ExportFormat::Json => {
                let mut file = BufWriter::new(File::create(path)?);
                file.write_all(b"[")?;
                Output::Json { file, first: true }
            }
            ExportFormat::Sql => {
                let provider = options.provider.unwrap_or(Provider::Postgres);
                let table = options
                    .table
                    .as_deref()
                    .map(str::trim)
                    .filter(|t| !t.is_empty())
                    .ok_or_else(|| err!(MissingParameter).subject("table"))?;
                let names: Vec<String> = columns
                    .iter()
                    .map(|c| quote_column(provider, &c.name))
                    .collect();
                Output::Sql {
                    file: BufWriter::new(File::create(path)?),
                    prefix: format!("INSERT INTO {table} ({}) VALUES (", names.join(", ")),
                }
            }
            ExportFormat::Markdown => {
                let mut file = BufWriter::new(File::create(path)?);
                let names: Vec<String> = columns.iter().map(|c| markdown_cell(&c.name)).collect();
                writeln!(file, "| {} |", names.join(" | "))?;
                let rule: Vec<&str> = columns
                    .iter()
                    .map(|c| {
                        if c.kind == ValueKind::Number {
                            "---:"
                        } else {
                            "---"
                        }
                    })
                    .collect();
                writeln!(file, "| {} |", rule.join(" | "))?;
                Output::Markdown(file)
            }
            ExportFormat::Parquet => Output::Parquet(Box::new(
                crate::parquet::ParquetWriter::create(path, columns)?,
            )),
        };
        Ok(Self {
            columns: columns.to_vec(),
            options: options.clone(),
            out,
            rows: 0,
            truncated: false,
        })
    }

    /// Lignes écrites jusqu'ici.
    pub fn rows(&self) -> usize {
        self.rows
    }

    /// Plus aucune ligne n'est acceptée (limite d'Excel atteinte).
    pub fn full(&self) -> bool {
        self.truncated
    }

    pub fn write(&mut self, rows: &[Row]) -> Result<()> {
        let null = self.options.null_text.clone().unwrap_or_default();
        match &mut self.out {
            Output::Csv(writer) => {
                for row in rows {
                    writer
                        .write_record(row.iter().map(|v| v.as_text().unwrap_or(null.clone())))
                        .map_err(csv_error)?;
                }
            }
            Output::Xlsx(xlsx) => {
                let room = XLSX_MAX_ROWS.saturating_sub(self.rows);
                if rows.len() > room {
                    self.truncated = true;
                }
                let rows = &rows[..rows.len().min(room)];
                if !xlsx.started {
                    xlsx.sample.extend_from_slice(rows);
                    if xlsx.sample.len() >= XLSX_SAMPLE {
                        start_xlsx(xlsx, &self.columns, &self.options)?;
                    }
                } else {
                    write_xlsx_rows(xlsx, &self.columns, rows)?;
                }
                self.rows += rows.len();
                return Ok(());
            }
            Output::Json { file, first } => {
                for row in rows {
                    file.write_all(if *first { b"\n  {" } else { b",\n  {" })?;
                    *first = false;
                    for (i, (column, value)) in self.columns.iter().zip(row).enumerate() {
                        if i > 0 {
                            file.write_all(b", ")?;
                        }
                        let key = serde_json::to_string(&column.name).unwrap_or_default();
                        write!(file, "{key}: {}", json_value(column, value))?;
                    }
                    file.write_all(b"}")?;
                }
            }
            Output::Sql { file, prefix } => {
                let provider = self.options.provider.unwrap_or(Provider::Postgres);
                for row in rows {
                    let values: Vec<String> = self
                        .columns
                        .iter()
                        .zip(row)
                        .map(|(column, value)| sql_value(provider, column, value))
                        .collect();
                    writeln!(file, "{prefix}{});", values.join(", "))?;
                }
            }
            Output::Parquet(writer) => writer.write(rows)?,
            Output::Markdown(file) => {
                for row in rows {
                    let cells: Vec<String> = row
                        .iter()
                        .map(|v| markdown_cell(&v.as_text().unwrap_or(null.clone())))
                        .collect();
                    writeln!(file, "| {} |", cells.join(" | "))?;
                }
            }
        }
        self.rows += rows.len();
        Ok(())
    }

    /// Termine le fichier (fin du JSON, filtres et largeurs d'Excel) et rend le bilan.
    pub fn finish(self) -> Result<ExportSummary> {
        let summary = ExportSummary {
            rows: self.rows,
            truncated: self.truncated,
        };
        match self.out {
            Output::Csv(mut writer) => writer.flush()?,
            Output::Xlsx(mut xlsx) => {
                if !xlsx.started {
                    start_xlsx(&mut xlsx, &self.columns, &self.options)?;
                }
                let sheet = xlsx.workbook.worksheet_from_index(0).map_err(xlsx_error)?;
                if self.options.header && !self.columns.is_empty() {
                    let last = xlsx.next_row.saturating_sub(1);
                    sheet
                        .autofilter(0, 0, last, self.columns.len() as u16 - 1)
                        .map_err(xlsx_error)?;
                }
                let path = xlsx.path.clone();
                xlsx.workbook.save(&path).map_err(xlsx_error)?;
            }
            Output::Json { mut file, first } => {
                file.write_all(if first { b"]\n" } else { b"\n]\n" })?;
                file.flush()?;
            }
            Output::Sql { mut file, .. } | Output::Markdown(mut file) => file.flush()?,
            Output::Parquet(writer) => writer.finish()?,
        }
        Ok(summary)
    }
}

fn csv_error(e: csv::Error) -> crate::Error {
    err!(Export).detail(e)
}

/// Nom de feuille accepté par Excel (31 caractères, sans `[]:*?/\`).
fn sheet_name(options: &ExportOptions) -> String {
    let name: String = options
        .sheet_name
        .as_deref()
        .unwrap_or("Résultats")
        .chars()
        .filter(|c| !"[]:*?/\\".contains(*c))
        .take(31)
        .collect();
    if name.trim().is_empty() {
        "Résultats".into()
    } else {
        name
    }
}

/// Largeurs mesurées sur les premières lignes, en-tête écrit, puis ces lignes.
fn start_xlsx(
    xlsx: &mut XlsxOutput,
    columns: &[ColumnMeta],
    options: &ExportOptions,
) -> Result<()> {
    xlsx.started = true;
    let sample = std::mem::take(&mut xlsx.sample);
    let sheet = xlsx.workbook.worksheet_from_index(0).map_err(xlsx_error)?;
    for (c, column) in columns.iter().enumerate() {
        let longest = sample
            .iter()
            .filter_map(|row| row.get(c))
            .map(|v| v.as_text().map_or(0, |t| t.chars().count().min(60)))
            .max()
            .unwrap_or(0)
            .max(if options.header {
                column.name.chars().count()
            } else {
                0
            });
        sheet
            .set_column_width(c as u16, (longest as f64 + 2.0).clamp(6.0, 62.0))
            .map_err(xlsx_error)?;
    }
    if options.header {
        let bold = Format::new().set_bold();
        for (c, column) in columns.iter().enumerate() {
            sheet
                .write_string_with_format(0, c as u16, &column.name, &bold)
                .map_err(xlsx_error)?;
        }
        if !columns.is_empty() {
            sheet.set_freeze_panes(1, 0).map_err(xlsx_error)?;
        }
        xlsx.next_row = 1;
    }
    write_xlsx_rows(xlsx, columns, &sample)
}

fn write_xlsx_rows(xlsx: &mut XlsxOutput, columns: &[ColumnMeta], rows: &[Row]) -> Result<()> {
    let sheet = xlsx.workbook.worksheet_from_index(0).map_err(xlsx_error)?;
    for row in rows {
        let r = xlsx.next_row;
        for (c, value) in row.iter().enumerate() {
            let c = c as u16;
            match value {
                Value::Null => {}
                // Excel : l'aperçu (une cellule tient 32 767 caractères au plus).
                Value::Bytes(b) => {
                    sheet
                        .write_string(r, c, crate::types::hex_preview(b))
                        .map_err(xlsx_error)?;
                }
                Value::Partial { .. } => {
                    sheet
                        .write_string(r, c, value.as_text().unwrap_or_default())
                        .map_err(xlsx_error)?;
                }
                Value::Bool(b) => {
                    sheet.write_boolean(r, c, *b).map_err(xlsx_error)?;
                }
                Value::Int(i) => {
                    sheet.write_number(r, c, *i as f64).map_err(xlsx_error)?;
                }
                Value::Float(f) if f.is_finite() => {
                    sheet.write_number(r, c, *f).map_err(xlsx_error)?;
                }
                Value::Float(f) => {
                    sheet
                        .write_string(r, c, f.to_string())
                        .map_err(xlsx_error)?;
                }
                Value::Text(text) => {
                    // Décimaux exacts : en nombre si Excel peut les représenter sans perte
                    // visible (15 chiffres significatifs), sinon en texte.
                    let number = (columns.get(c as usize).map(|col| col.kind)
                        == Some(ValueKind::Number))
                    .then(|| text.parse::<f64>().ok())
                    .flatten()
                    .filter(|_| text.chars().filter(char::is_ascii_digit).count() <= 15);
                    match number {
                        Some(n) => sheet.write_number(r, c, n).map_err(xlsx_error)?,
                        None => sheet.write_string(r, c, text).map_err(xlsx_error)?,
                    };
                }
            }
        }
        xlsx.next_row += 1;
    }
    Ok(())
}

/// Valeur JSON : nombres en nombres (décimaux exacts gardés tels quels), le reste en texte.
fn json_value(column: &ColumnMeta, value: &Value) -> String {
    match value {
        Value::Null => "null".into(),
        Value::Bool(b) => b.to_string(),
        Value::Int(i) => i.to_string(),
        Value::Float(f) if f.is_finite() => f.to_string(),
        Value::Text(text) if column.kind == ValueKind::Number && is_json_number(text) => {
            text.clone()
        }
        // JSON d'une colonne json / jsonb : gardé tel quel s'il est valide.
        Value::Text(text)
            if column.kind == ValueKind::Json
                && serde_json::from_str::<serde_json::Value>(text).is_ok() =>
        {
            text.clone()
        }
        other => serde_json::to_string(&other.as_text().unwrap_or_default()).unwrap_or_default(),
    }
}

/// Nombre écrit comme JSON l'accepte (`-12.5e3`, pas `+1`, `.5` ni `NaN`).
fn is_json_number(text: &str) -> bool {
    let body = text.strip_prefix('-').unwrap_or(text);
    let (mantissa, exponent) = match body.split_once(['e', 'E']) {
        Some((m, e)) => (m, Some(e)),
        None => (body, None),
    };
    let (int, frac) = match mantissa.split_once('.') {
        Some((i, f)) => (i, Some(f)),
        None => (mantissa, None),
    };
    let digits = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    let int_ok = digits(int) && (int == "0" || !int.starts_with('0'));
    let frac_ok = frac.is_none_or(digits);
    let exp_ok = exponent.is_none_or(|e| digits(e.strip_prefix(['+', '-']).unwrap_or(e)));
    int_ok && frac_ok && exp_ok
}

/// Littéral SQL d'une valeur, selon la base (mêmes règles que l'import de données).
pub(crate) fn sql_value(provider: Provider, column: &ColumnMeta, value: &Value) -> String {
    match value {
        Value::Null => "NULL".into(),
        Value::Bytes(bytes) => binary_literal(provider, bytes),
        Value::Bool(b) => literal(
            provider,
            ImportKind::Bool,
            Some(&b.to_string()),
            true,
            false,
        ),
        Value::Int(i) => i.to_string(),
        Value::Float(f) if f.is_finite() => f.to_string(),
        other => {
            let text = other.as_text().unwrap_or_default();
            let kind = match column.kind {
                ValueKind::Number => ImportKind::Number,
                ValueKind::Bool => ImportKind::Bool,
                ValueKind::Date => ImportKind::Date,
                _ => ImportKind::Text,
            };
            literal(provider, kind, Some(&text), false, false)
        }
    }
}

/// Octets en hexadécimal, sans préfixe.
pub(crate) fn hex(bytes: &[u8]) -> String {
    use std::fmt::Write as _;
    let mut text = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        let _ = write!(text, "{byte:02X}");
    }
    text
}

/// Valeur binaire écrite dans une instruction (Oracle : 2 000 octets au plus dans un littéral).
pub(crate) fn binary_literal(provider: Provider, bytes: &[u8]) -> String {
    let hex = hex(bytes);
    match provider {
        Provider::SqlServer => format!("0x{hex}"),
        Provider::Oracle => format!("HEXTORAW('{hex}')"),
        Provider::Postgres => format!("'\\x{hex}'::bytea"),
        // DuckDB n'a pas la notation X'…'.
        Provider::Duckdb => format!("from_hex('{hex}')"),
        _ => format!("X'{hex}'"),
    }
}

/// Mots réservés courants : un nom de colonne qui en est un est toujours cité.
const RESERVED: &[&str] = &[
    "select", "from", "where", "order", "group", "by", "table", "user", "date", "time", "key",
    "value", "values", "level", "number", "comment", "size", "index", "type", "desc", "asc",
    "check", "default", "column", "row", "rows", "start", "end", "limit", "offset", "session",
];

/// Nom de colonne cité si besoin : caractères inhabituels, mot réservé, ou casse que la base
/// changerait (majuscules pour Oracle, minuscules pour PostgreSQL et DuckDB).
fn quote_column(provider: Provider, name: &str) -> String {
    let simple = name
        .chars()
        .next()
        .is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
        && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_');
    let case_kept = match provider {
        Provider::Oracle => !name.chars().any(|c| c.is_ascii_lowercase()),
        Provider::Postgres | Provider::Duckdb => !name.chars().any(|c| c.is_ascii_uppercase()),
        _ => true,
    };
    if simple && case_kept && !RESERVED.contains(&name.to_ascii_lowercase().as_str()) {
        return name.to_string();
    }
    match provider {
        Provider::SqlServer => format!("[{}]", name.replace(']', "]]")),
        Provider::Mysql | Provider::Mariadb => format!("`{}`", name.replace('`', "``")),
        _ => format!("\"{}\"", name.replace('"', "\"\"")),
    }
}

/// Cellule Markdown : `|` échappé, retours à la ligne en `<br>`.
fn markdown_cell(text: &str) -> String {
    text.replace('\\', "\\\\")
        .replace('|', "\\|")
        .replace("\r\n", "<br>")
        .replace(['\n', '\r'], "<br>")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> (Vec<ColumnMeta>, Vec<Row>) {
        (
            vec![
                ColumnMeta::new("id", "int", ValueKind::Number),
                ColumnMeta::new("nom", "text", ValueKind::Text),
                ColumnMeta::new("prix", "numeric", ValueKind::Number),
            ],
            vec![
                vec![
                    Value::Int(1),
                    Value::Text("Café; « crème »".into()),
                    Value::Text("2.50".into()),
                ],
                vec![
                    Value::Int(2),
                    Value::Null,
                    Value::Text("12345678901234567890.1".into()),
                ],
            ],
        )
    }

    fn options(format: ExportFormat) -> ExportOptions {
        ExportOptions {
            format,
            delimiter: ';',
            header: true,
            sheet_name: None,
            null_text: None,
            table: None,
            provider: None,
        }
    }

    fn written(format: ExportFormat, tweak: impl FnOnce(&mut ExportOptions)) -> String {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("r");
        let (columns, rows) = sample();
        let mut options = options(format);
        tweak(&mut options);
        assert_eq!(write(&path, &columns, &rows, &options).unwrap(), 2);
        std::fs::read_to_string(&path).unwrap()
    }

    #[test]
    fn csv_with_bom_and_quotes() {
        assert_eq!(
            written(ExportFormat::Csv, |_| {}),
            "\u{feff}id;nom;prix\n1;\"Café; « crème »\";2.50\n2;;12345678901234567890.1\n"
        );
        // NULL écrit comme demandé.
        assert!(
            written(ExportFormat::Csv, |o| o.null_text = Some("NULL".into())).contains("2;NULL;")
        );
    }

    #[test]
    fn json_numbers_kept_exactly() {
        let text = written(ExportFormat::Json, |_| {});
        let parsed: serde_json::Value = serde_json::from_str(&text).unwrap();
        assert_eq!(parsed[0]["nom"], "Café; « crème »");
        assert_eq!(parsed[1]["nom"], serde_json::Value::Null);
        // Décimal exact écrit tel quel (pas arrondi par un f64).
        assert!(text.contains("\"prix\": 12345678901234567890.1"));
        // Sans ligne : un tableau vide valide.
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("e.json");
        let (columns, _) = sample();
        write(&path, &columns, &[], &options(ExportFormat::Json)).unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "[]\n");
        assert!(is_json_number("-0.5e10") && !is_json_number("01") && !is_json_number(".5"));
    }

    #[test]
    fn sql_inserts_per_database() {
        let text = written(ExportFormat::Sql, |o| {
            o.table = Some("ventes.\"Produits\"".into());
            o.provider = Some(Provider::SqlServer);
        });
        assert_eq!(
            text,
            "INSERT INTO ventes.\"Produits\" (id, nom, prix) VALUES (1, N'Café; « crème »', 2.50);\n\
             INSERT INTO ventes.\"Produits\" (id, nom, prix) VALUES (2, NULL, 12345678901234567890.1);\n"
        );
        // Table obligatoire.
        let dir = tempfile::tempdir().unwrap();
        let (columns, rows) = sample();
        let error = write(
            &dir.path().join("x.sql"),
            &columns,
            &rows,
            &options(ExportFormat::Sql),
        )
        .unwrap_err();
        assert_eq!(error.code, crate::ErrorCode::MissingParameter);
        // Noms cités selon la base, binaires en hexadécimal.
        assert_eq!(quote_column(Provider::Oracle, "EMPLOYEE_ID"), "EMPLOYEE_ID");
        assert_eq!(quote_column(Provider::Oracle, "camelCase"), "\"camelCase\"");
        assert_eq!(quote_column(Provider::Postgres, "Total"), "\"Total\"");
        assert_eq!(quote_column(Provider::SqlServer, "order"), "[order]");
        assert_eq!(quote_column(Provider::Mysql, "a b"), "`a b`");
        let blob = ColumnMeta::new("b", "bytea", ValueKind::Binary);
        let bytes = Value::Bytes(vec![0xCA, 0xFE]);
        assert_eq!(
            sql_value(Provider::Postgres, &blob, &bytes),
            "'\\xCAFE'::bytea"
        );
        assert_eq!(sql_value(Provider::SqlServer, &blob, &bytes), "0xCAFE");
    }

    #[test]
    fn markdown_table() {
        assert_eq!(
            written(ExportFormat::Markdown, |o| o.null_text = Some("NULL".into())),
            "| id | nom | prix |\n| ---: | --- | ---: |\n| 1 | Café; « crème » | 2.50 |\n| 2 | NULL | 12345678901234567890.1 |\n"
        );
        assert_eq!(markdown_cell("a|b\nc"), "a\\|b<br>c");
    }

    #[test]
    fn xlsx_file_is_written() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("r.xlsx");
        let (columns, rows) = sample();
        let mut options = options(ExportFormat::Xlsx);
        options.sheet_name = Some("Ventes [2026]".into());
        // Écrit en plusieurs fois, au-delà de l'échantillon des largeurs.
        let mut writer = ExportWriter::create(&path, &columns, &options).unwrap();
        for _ in 0..(XLSX_SAMPLE / 2 + 10) {
            writer.write(&rows).unwrap();
        }
        let summary = writer.finish().unwrap();
        assert_eq!(summary.rows, (XLSX_SAMPLE / 2 + 10) * 2);
        assert!(!summary.truncated);
        let bytes = std::fs::read(&path).unwrap();
        // Un .xlsx est une archive ZIP.
        assert_eq!(&bytes[..2], b"PK");
    }
}
