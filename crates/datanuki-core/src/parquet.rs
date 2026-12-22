//! Export Parquet (issue #15, phase 2) : écrit par DuckDB, compilé avec l'application et son
//! lecteur / écrivain Parquet intégré (aucun téléchargement).
//!
//! Les lignes arrivent par lots (`ExportWriter`) : elles sont rangées dans une table DuckDB en
//! mémoire (texte, binaire pour les colonnes binaires ; DuckDB déborde sur le disque au
//! besoin), puis chaque colonne reçoit à la fin le type le plus précis que toutes ses valeurs
//! acceptent (entier, décimal, flottant, booléen, date, horodatage avec ou sans fuseau, heure,
//! JSON), et `COPY … (FORMAT parquet)` écrit le fichier compressé (zstd).

use std::path::{Path, PathBuf};

use duckdb::types::Value as Duck;
use duckdb::Connection;

use crate::datafile::{quote_ident, quote_text};
use crate::types::{ColumnMeta, Row, Value, ValueKind};
use crate::{err, Result};

fn duck_error(e: duckdb::Error) -> crate::Error {
    err!(Export).detail(e)
}

pub struct ParquetWriter {
    conn: Connection,
    path: PathBuf,
    columns: Vec<ColumnMeta>,
    /// Colonnes ayant reçu un flottant du pilote : DOUBLE, jamais un décimal.
    floats: Vec<bool>,
}

/// Colonne gardée en binaire (sinon en texte).
fn binary(column: &ColumnMeta) -> bool {
    column.kind == ValueKind::Binary && !column.masked
}

impl ParquetWriter {
    pub fn create(path: &Path, columns: &[ColumnMeta]) -> Result<Self> {
        if columns.is_empty() {
            return Err(err!(Export).detail("no columns"));
        }
        let conn = Connection::open_in_memory().map_err(duck_error)?;
        // Tout est intégré (json, parquet) : jamais d'extension téléchargée pendant un export.
        conn.execute_batch(NO_DOWNLOAD).map_err(duck_error)?;
        let definitions: Vec<String> = columns
            .iter()
            .enumerate()
            .map(|(i, c)| format!("c{i} {}", if binary(c) { "BLOB" } else { "VARCHAR" }))
            .collect();
        conn.execute_batch(&format!("CREATE TABLE rows ({})", definitions.join(", ")))
            .map_err(duck_error)?;
        Ok(Self {
            conn,
            path: path.to_path_buf(),
            columns: columns.to_vec(),
            floats: vec![false; columns.len()],
        })
    }

    pub fn write(&mut self, rows: &[Row]) -> Result<()> {
        let mut appender = self.conn.appender("rows").map_err(duck_error)?;
        for row in rows {
            for (i, value) in row.iter().enumerate() {
                if let (Value::Float(_), Some(float)) = (value, self.floats.get_mut(i)) {
                    *float = true;
                }
            }
            let values: Vec<Duck> = self
                .columns
                .iter()
                .enumerate()
                .map(|(i, column)| match row.get(i).unwrap_or(&Value::Null) {
                    Value::Null => Duck::Null,
                    Value::Bytes(bytes) if binary(column) => Duck::Blob(bytes.clone()),
                    value => value.as_text().map_or(Duck::Null, Duck::Text),
                })
                .collect();
            appender
                .append_row(duckdb::appender_params_from_iter(values))
                .map_err(duck_error)?;
        }
        appender.flush().map_err(duck_error)
    }

    /// Types choisis, puis le fichier écrit.
    pub fn finish(self) -> Result<()> {
        let mut taken: Vec<String> = Vec::new();
        let mut selects = Vec::with_capacity(self.columns.len());
        for (i, column) in self.columns.iter().enumerate() {
            let expression = match self.target_type(i, column)? {
                Some(ty) => format!("TRY_CAST(c{i} AS {ty})"),
                None => format!("c{i}"),
            };
            selects.push(format!(
                "{expression} AS {}",
                quote_ident(&unique_name(&column.name, &mut taken))
            ));
        }
        self.conn
            .execute_batch(&format!(
                "COPY (SELECT {} FROM rows) TO {} (FORMAT parquet, COMPRESSION zstd)",
                selects.join(", "),
                quote_text(&self.path.to_string_lossy())
            ))
            .map_err(duck_error)
    }

    /// Requête d'une ligne de booléens et de nombres sur la colonne `c{i}` (texte vide : 0).
    fn probe(&self, sql: &str) -> Result<Vec<String>> {
        let mut stmt = self.conn.prepare(sql).map_err(duck_error)?;
        let mut rows = stmt.query([]).map_err(duck_error)?;
        let Some(row) = rows.next().map_err(duck_error)? else {
            return Ok(Vec::new());
        };
        let count = row.as_ref().column_count();
        (0..count)
            .map(|j| {
                Ok(match row.get::<_, Duck>(j).map_err(duck_error)? {
                    Duck::Boolean(b) => b.to_string(),
                    Duck::BigInt(n) => n.to_string(),
                    Duck::Int(n) => n.to_string(),
                    _ => String::new(),
                })
            })
            .collect()
    }

    /// Toutes les valeurs non nulles de la colonne se convertissent en `ty`.
    fn all_cast(&self, i: usize, ty: &str, extra: &str) -> Result<bool> {
        let sql = format!(
            "SELECT coalesce(bool_and(c{i} IS NULL OR (TRY_CAST(c{i} AS {ty}) IS NOT NULL{extra})), true) \
             FROM rows"
        );
        Ok(self.probe(&sql)?.first().is_some_and(|v| v == "true"))
    }

    /// Type Parquet de la colonne ; `None` : gardée telle quelle (texte ou binaire).
    fn target_type(&self, i: usize, column: &ColumnMeta) -> Result<Option<String>> {
        if column.masked || binary(column) {
            return Ok(None);
        }
        let ty = match column.kind {
            ValueKind::Bool => self
                .all_cast(i, "BOOLEAN", "")?
                .then(|| "BOOLEAN".to_string()),
            ValueKind::Number => self.number_type(i)?,
            ValueKind::Date => self.date_type(i)?,
            ValueKind::Json => self.all_cast(i, "JSON", "")?.then(|| "JSON".to_string()),
            _ => None,
        };
        Ok(ty)
    }

    fn number_type(&self, i: usize) -> Result<Option<String>> {
        // DuckDB arrondit « 12.5 » en entier : écriture entière exigée.
        if self.all_cast(
            i,
            "BIGINT",
            &format!(" AND regexp_full_match(c{i}, '-?[0-9]+')"),
        )? {
            return Ok(Some("BIGINT".into()));
        }
        // Décimaux écrits en clair (NUMERIC, DECIMAL, MONEY…) : leur précision gardée.
        let probe = self.probe(&format!(
            "SELECT coalesce(bool_and(c{i} IS NULL OR regexp_full_match(c{i}, '-?[0-9]+\\.[0-9]+|-?[0-9]+')), true), \
             coalesce(max(length(split_part(c{i}, '.', 2))), 0)::BIGINT, \
             coalesce(max(length(regexp_replace(c{i}, '[^0-9]', '', 'g'))), 0)::BIGINT \
             FROM rows"
        ))?;
        let plain = probe.first().is_some_and(|v| v == "true") && !self.floats[i];
        let scale: usize = probe.get(1).and_then(|v| v.parse().ok()).unwrap_or(0);
        let digits: usize = probe.get(2).and_then(|v| v.parse().ok()).unwrap_or(0);
        if plain && scale <= 18 && digits <= 38 {
            return Ok(Some(format!("DECIMAL(38, {scale})")));
        }
        Ok(self
            .all_cast(i, "DOUBLE", "")?
            .then(|| "DOUBLE".to_string()))
    }

    fn date_type(&self, i: usize) -> Result<Option<String>> {
        // Décalage écrit (`+02:00`, `Z`) : instant avec fuseau.
        let zoned = self.probe(&format!(
            "SELECT coalesce(bool_or(length(c{i}) > 10 \
             AND regexp_matches(c{i}, '([+-][0-9]{{2}}(:?[0-9]{{2}})?|Z)$')), false) FROM rows"
        ))?;
        if zoned.first().is_some_and(|v| v == "true") {
            return Ok(self
                .all_cast(i, "TIMESTAMPTZ", "")?
                .then(|| "TIMESTAMPTZ".to_string()));
        }
        if self.all_cast(i, "DATE", &format!(" AND length(c{i}) <= 10"))? {
            return Ok(Some("DATE".into()));
        }
        for ty in ["TIMESTAMP", "TIME"] {
            if self.all_cast(i, ty, "")? {
                return Ok(Some(ty.into()));
            }
        }
        Ok(None)
    }
}

/// DuckDB ne télécharge ni ne charge d'extension de lui-même (accord de l'utilisateur requis).
const NO_DOWNLOAD: &str =
    "SET autoinstall_known_extensions = false; SET autoload_known_extensions = false";

/// Nom de colonne unique (casse ignorée) : Parquet refuse deux colonnes du même nom.
fn unique_name(name: &str, taken: &mut Vec<String>) -> String {
    let base = if name.trim().is_empty() {
        "column".to_string()
    } else {
        name.to_string()
    };
    let free = |n: &str, taken: &[String]| !taken.iter().any(|t| t.eq_ignore_ascii_case(n));
    let mut chosen = base.clone();
    let mut i = 2;
    while !free(&chosen, taken) {
        chosen = format!("{base}_{i}");
        i += 1;
    }
    taken.push(chosen.clone());
    chosen
}

#[cfg(test)]
mod tests {
    use super::*;

    fn column(name: &str, kind: ValueKind) -> ColumnMeta {
        ColumnMeta::new(name, "", kind)
    }

    #[test]
    fn writes_typed_parquet() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("o'export.parquet");
        let columns = vec![
            column("id", ValueKind::Number),
            column("prix", ValueKind::Number),
            column("ratio", ValueKind::Number),
            column("actif", ValueKind::Bool),
            column("jour", ValueKind::Date),
            column("moment", ValueKind::Date),
            column("instant", ValueKind::Date),
            column("nom", ValueKind::Text),
            column("Nom", ValueKind::Text),
            column("doc", ValueKind::Binary),
            column("data", ValueKind::Json),
        ];
        let mut writer = ParquetWriter::create(&path, &columns).unwrap();
        let text = |s: &str| Value::Text(s.into());
        writer
            .write(&[
                vec![
                    Value::Int(1),
                    text("12.50"),
                    Value::Float(0.25),
                    Value::Bool(true),
                    text("2026-12-21"),
                    text("2026-12-21 08:30:00"),
                    text("2026-12-21 08:30:00+02:00"),
                    text("Élodie"),
                    text("x"),
                    Value::Bytes(vec![0, 159, 255]),
                    text("{\"a\": 1}"),
                ],
                vec![
                    Value::Int(9_007_199_254_740_993),
                    text("-3.125"),
                    Value::Float(1e-7),
                    Value::Null,
                    Value::Null,
                    text("2026-12-22 09:00:00.5"),
                    text("2026-12-22 07:00:00Z"),
                    Value::Null,
                    text("y"),
                    Value::Null,
                    text("[1, 2]"),
                ],
            ])
            .unwrap();
        writer.finish().unwrap();

        let check = Connection::open_in_memory().unwrap();
        check.execute_batch(NO_DOWNLOAD).unwrap();
        let file = quote_text(&path.to_string_lossy());
        let mut stmt = check
            .prepare(&format!(
                "SELECT column_name, column_type FROM (DESCRIBE SELECT * FROM read_parquet({file}))"
            ))
            .unwrap();
        let types: Vec<(String, String)> = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .map(|r| r.unwrap())
            .collect();
        let expected = [
            ("id", "BIGINT"),
            ("prix", "DECIMAL(38,3)"),
            ("ratio", "DOUBLE"),
            ("actif", "BOOLEAN"),
            ("jour", "DATE"),
            ("moment", "TIMESTAMP"),
            ("instant", "TIMESTAMP WITH TIME ZONE"),
            ("nom", "VARCHAR"),
            ("Nom_2", "VARCHAR"),
            ("doc", "BLOB"),
            ("data", "JSON"),
        ];
        assert_eq!(
            types,
            expected
                .iter()
                .map(|(a, b)| (a.to_string(), b.to_string()))
                .collect::<Vec<_>>()
        );
        let row: (i64, String, Duck, Vec<u8>) = check
            .query_row(
                &format!(
                    "SELECT id, prix::VARCHAR, instant, doc FROM read_parquet({file}) \
                     ORDER BY id LIMIT 1"
                ),
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .unwrap();
        assert_eq!(row.0, 1);
        assert_eq!(row.1, "12.500");
        // 08:30 à +02:00 : 06:30 UTC.
        assert_eq!(
            row.2,
            Duck::Timestamp(duckdb::types::TimeUnit::Microsecond, 1_797_834_600_000_000)
        );
        assert_eq!(row.3, vec![0, 159, 255]);
    }

    #[test]
    fn mixed_or_masked_columns_stay_text() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("mixed.parquet");
        let mut masked = column("code", ValueKind::Number);
        masked.masked = true;
        let columns = vec![column("valeur", ValueKind::Number), masked];
        let mut writer = ParquetWriter::create(&path, &columns).unwrap();
        writer
            .write(&[
                vec![Value::Text("12".into()), Value::Text("***".into())],
                vec![Value::Text("n/a".into()), Value::Text("1234".into())],
            ])
            .unwrap();
        writer.finish().unwrap();
        let check = Connection::open_in_memory().unwrap();
        check.execute_batch(NO_DOWNLOAD).unwrap();
        let ty: String = check
            .query_row(
                &format!(
                    "SELECT string_agg(column_type, ',') FROM (DESCRIBE SELECT * FROM read_parquet({}))",
                    quote_text(&path.to_string_lossy())
                ),
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(ty, "VARCHAR,VARCHAR");
        assert!(ParquetWriter::create(&path, &[]).is_err());
    }
}
