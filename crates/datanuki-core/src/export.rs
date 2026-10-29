//! Export d'un jeu de résultats en CSV (UTF-8 avec BOM, lisible par Excel) ou en classeur
//! Excel (.xlsx) : nombres en nombres, en-tête en gras, première ligne figée, filtres.

use std::fs::File;
use std::io::{BufWriter, Write};
use std::path::Path;

use rust_xlsxwriter::{Format, Workbook};

use crate::types::*;
use crate::{err, Result};

/// Limite d'Excel : 1 048 576 lignes, en-tête compris.
const XLSX_MAX_ROWS: usize = 1_048_575;

pub fn write(
    path: &Path,
    columns: &[ColumnMeta],
    rows: &[Row],
    options: &ExportOptions,
) -> Result<()> {
    match options.format {
        ExportFormat::Csv => csv(path, columns, rows, options),
        ExportFormat::Xlsx => xlsx(path, columns, rows, options),
    }
}

fn csv(path: &Path, columns: &[ColumnMeta], rows: &[Row], options: &ExportOptions) -> Result<()> {
    let mut file = BufWriter::new(File::create(path)?);
    // BOM : Excel reconnaît l'UTF-8 (accents, alphabet cyrillique…).
    file.write_all(b"\xEF\xBB\xBF")?;
    let delimiter = u8::try_from(options.delimiter).unwrap_or(b';');
    let mut writer = ::csv::WriterBuilder::new()
        .delimiter(delimiter)
        .from_writer(file);
    let fail = |e: ::csv::Error| err!(Export).detail(e);
    if options.header {
        writer
            .write_record(columns.iter().map(|c| c.name.as_str()))
            .map_err(fail)?;
    }
    for row in rows {
        writer
            .write_record(row.iter().map(|v| v.as_text().unwrap_or_default()))
            .map_err(fail)?;
    }
    writer.flush()?;
    Ok(())
}

fn xlsx(path: &Path, columns: &[ColumnMeta], rows: &[Row], options: &ExportOptions) -> Result<()> {
    let fail = |e: rust_xlsxwriter::XlsxError| err!(Export).detail(e);
    let mut workbook = Workbook::new();
    let sheet = workbook.add_worksheet();
    let name: String = options
        .sheet_name
        .as_deref()
        .unwrap_or("Résultats")
        .chars()
        .filter(|c| !"[]:*?/\\".contains(*c))
        .take(31)
        .collect();
    sheet
        .set_name(if name.is_empty() { "Résultats" } else { &name })
        .map_err(fail)?;

    let bold = Format::new().set_bold();
    let header = u32::from(options.header);
    if options.header {
        for (c, column) in columns.iter().enumerate() {
            sheet
                .write_string_with_format(0, c as u16, &column.name, &bold)
                .map_err(fail)?;
        }
    }
    for (r, row) in rows.iter().take(XLSX_MAX_ROWS).enumerate() {
        let r = r as u32 + header;
        for (c, value) in row.iter().enumerate() {
            let c = c as u16;
            match value {
                Value::Null => {}
                // Excel : l'aperçu (une cellule tient 32 767 caractères au plus).
                Value::Bytes(b) => {
                    sheet
                        .write_string(r, c, crate::types::hex_preview(b))
                        .map_err(fail)?;
                }
                Value::Bool(b) => {
                    sheet.write_boolean(r, c, *b).map_err(fail)?;
                }
                Value::Int(i) => {
                    sheet.write_number(r, c, *i as f64).map_err(fail)?;
                }
                Value::Float(f) if f.is_finite() => {
                    sheet.write_number(r, c, *f).map_err(fail)?;
                }
                Value::Float(f) => {
                    sheet.write_string(r, c, f.to_string()).map_err(fail)?;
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
                        Some(n) => sheet.write_number(r, c, n).map_err(fail)?,
                        None => sheet.write_string(r, c, text).map_err(fail)?,
                    };
                }
            }
        }
    }
    if options.header && !columns.is_empty() {
        sheet.set_freeze_panes(1, 0).map_err(fail)?;
        let last_row = rows.len().min(XLSX_MAX_ROWS) as u32;
        sheet
            .autofilter(0, 0, last_row, columns.len() as u16 - 1)
            .map_err(fail)?;
    }
    sheet.autofit();
    workbook.save(path).map_err(fail)?;
    Ok(())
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

    #[test]
    fn csv_with_bom_and_quotes() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("r.csv");
        let (columns, rows) = sample();
        let options = ExportOptions {
            format: ExportFormat::Csv,
            delimiter: ';',
            header: true,
            sheet_name: None,
        };
        write(&path, &columns, &rows, &options).unwrap();
        let text = std::fs::read_to_string(&path).unwrap();
        assert_eq!(
            text,
            "\u{feff}id;nom;prix\n1;\"Café; « crème »\";2.50\n2;;12345678901234567890.1\n"
        );
    }

    #[test]
    fn xlsx_file_is_written() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("r.xlsx");
        let (columns, rows) = sample();
        let options = ExportOptions {
            format: ExportFormat::Xlsx,
            delimiter: ';',
            header: true,
            sheet_name: Some("Ventes [2026]".into()),
        };
        write(&path, &columns, &rows, &options).unwrap();
        let bytes = std::fs::read(&path).unwrap();
        // Un .xlsx est une archive ZIP.
        assert_eq!(&bytes[..2], b"PK");
    }
}
