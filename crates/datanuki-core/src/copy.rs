//! Copie d'une table ou du résultat d'une requête vers une autre connexion (issue #16) : les
//! lignes sont lues en flux dans la session source (`Driver::scan`) et écrites par lots dans la
//! session cible, sans jamais tenir entières en mémoire. L'interface décide du reste (types,
//! colonnes rapprochées, script de création : `lib/tableCopy.ts`).
//!
//! Tout ou rien par table : création, lignes et index dans une seule transaction, annulée au
//! moindre échec. Là où le DDL se valide d'office (Oracle, MySQL, MariaDB), la table créée par
//! la copie est supprimée (`undo`) ; une table qui existait déjà n'est jamais supprimée.

use std::sync::atomic::{AtomicBool, Ordering};

use serde::{Deserialize, Serialize};
use tokio::sync::mpsc::Receiver;

use crate::driver::{Driver, ScanItem};
use crate::export::{binary_literal, hex};
use crate::import::{batch_size, insert_rows, literal, quoted, ImportKind};
use crate::masking::{apply_plan, MaskMethod, Masker};
use crate::types::*;
use crate::{err, Result};

/// Taille d'une instruction au-delà de laquelle le lot part sans attendre d'être complet
/// (longs textes, images) : loin des limites des serveurs (`max_allowed_packet` de MySQL).
const MAX_STATEMENT: usize = 1024 * 1024;

/// Oracle : longueur d'un littéral (4 000 octets, soit 2 000 octets en hexadécimal), et taille
/// des morceaux d'un contenu plus long.
const ORACLE_LITERAL: usize = 4000;
const ORACLE_TEXT_CHUNK: usize = 1000;
const ORACLE_BLOB_CHUNK: usize = 16_000;

/// Nature d'une colonne de la table cible : décide de l'écriture des valeurs.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum CopyKind {
    Text,
    Number,
    Date,
    Bool,
    Binary,
}

/// Colonne de la table cible remplie par une colonne de la requête.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CopyColumn {
    /// Nom tel qu'il s'écrit dans la requête (déjà entre délimiteurs si besoin).
    pub name: String,
    pub kind: CopyKind,
    /// Rang de la colonne de la requête.
    pub source: usize,
    /// Décimales de seconde acceptées par le type de la cible (`datetime` de SQL Server : 3) ;
    /// absent : ce que la base accepte au plus.
    #[serde(default)]
    pub fraction: Option<usize>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CopyRequest {
    /// Session de l'onglet, où la requête est lue (sa transaction en cours est vue).
    pub source_session: String,
    /// Session ouverte pour la copie sur la connexion cible.
    pub target_session: String,
    pub query: String,
    /// Table cible telle qu'elle s'écrit dans la requête (`schéma.table`, délimiteurs compris).
    pub table: String,
    pub columns: Vec<CopyColumn>,
    /// Une colonne remplie est numérotée par la base : valeurs de la source gardées
    /// (IDENTITY_INSERT, OVERRIDING SYSTEM VALUE).
    #[serde(default)]
    pub identity: bool,
    /// Table vidée avant la copie (dans la même transaction).
    #[serde(default)]
    pub empty_first: bool,
    /// Création de la table, avant les lignes.
    #[serde(default)]
    pub prepare: Vec<String>,
    /// Après les lignes : index, clés étrangères, suite d'une séquence.
    #[serde(default)]
    pub finish: Vec<String>,
    /// Suppression de la table créée, là où sa création est déjà validée.
    #[serde(default)]
    pub undo: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CopyResult {
    pub rows: usize,
    /// Colonnes de la source copiées masquées (`masking.rs`).
    pub masked: Vec<String>,
}

/// Le DDL valide la transaction en cours : un `ROLLBACK` ne défait pas la création.
pub(crate) fn commits_ddl(provider: Provider) -> bool {
    matches!(
        provider,
        Provider::Oracle | Provider::Mysql | Provider::Mariadb
    )
}

/// Copie le résultat de `request.query` dans la table cible ; `progress` reçoit le nombre de
/// lignes écrites. Rien ne reste d'une copie annulée ou en échec.
pub async fn copy_table(
    source: &mut dyn Driver,
    target: &mut dyn Driver,
    manual: bool,
    request: &CopyRequest,
    masker: Option<&Masker>,
    cancel: &AtomicBool,
    progress: &mut (dyn FnMut(usize) + Send),
) -> Result<CopyResult> {
    let provider = target.provider();
    if provider == Provider::Salesforce {
        return Err(err!(Unsupported).subject(&request.table));
    }
    if request.columns.is_empty() {
        return Err(err!(MissingParameter).subject("columns"));
    }
    if !manual {
        target.set_auto_commit(false).await?;
    }
    let mut created = false;
    let mut outcome = run(
        source,
        target,
        request,
        masker,
        cancel,
        progress,
        &mut created,
    )
    .await;
    if outcome.is_ok() {
        if let Err(e) = target.commit().await {
            outcome = Err(e);
        }
    }
    if outcome.is_err() {
        let _ = target.rollback().await;
        // Réglage de session, gardé par un ROLLBACK : sans lui, la table suivante échouerait.
        if request.identity && provider == Provider::SqlServer {
            let _ = target
                .execute(&identity_insert(&request.table, false), 1)
                .await;
        }
        if created && commits_ddl(provider) {
            for sql in &request.undo {
                let _ = target.execute(sql, 1).await;
            }
        }
    }
    if !manual {
        let _ = target.set_auto_commit(true).await;
    }
    outcome
}

pub(crate) fn identity_insert(table: &str, on: bool) -> String {
    format!(
        "SET IDENTITY_INSERT {table} {}",
        if on { "ON" } else { "OFF" }
    )
}

async fn run(
    source: &mut dyn Driver,
    target: &mut dyn Driver,
    request: &CopyRequest,
    masker: Option<&Masker>,
    cancel: &AtomicBool,
    progress: &mut (dyn FnMut(usize) + Send),
    created: &mut bool,
) -> Result<CopyResult> {
    for sql in &request.prepare {
        target.execute(sql, 1).await?;
        *created = true;
    }
    if request.empty_first {
        target
            .execute(&format!("DELETE FROM {}", request.table), 1)
            .await?;
    }
    let identity = request.identity && target.provider() == Provider::SqlServer;
    if identity {
        target
            .execute(&identity_insert(&request.table, true), 1)
            .await?;
    }
    let (tx, rx) = tokio::sync::mpsc::channel(2);
    let (read, written) = tokio::join!(
        source.scan(&request.query, tx),
        write(target, request, masker, cancel, progress, rx)
    );
    // Une lecture interrompue ferme le flux comme une lecture finie : son erreur d'abord.
    read?;
    let result = written?;
    if identity {
        target
            .execute(&identity_insert(&request.table, false), 1)
            .await?;
    }
    for sql in &request.finish {
        if cancel.load(Ordering::Relaxed) {
            return Err(err!(Cancelled));
        }
        target.execute(sql, 1).await?;
    }
    Ok(result)
}

/// Écrit les lignes reçues, par lots.
async fn write(
    target: &mut dyn Driver,
    request: &CopyRequest,
    masker: Option<&Masker>,
    cancel: &AtomicBool,
    progress: &mut (dyn FnMut(usize) + Send),
    mut rx: Receiver<ScanItem>,
) -> Result<CopyResult> {
    let mut lot = Batch::new(
        target.provider(),
        &request.table,
        &request.columns,
        request.identity,
    );
    let mut metas: Vec<ColumnMeta> = Vec::new();
    let mut plan: Option<Vec<Option<MaskMethod>>> = None;
    while let Some(item) = rx.recv().await {
        if cancel.load(Ordering::Relaxed) {
            return Err(err!(Cancelled));
        }
        match item {
            ScanItem::Columns(columns) => {
                // Requête changée depuis le choix des colonnes : rien n'est écrit de travers.
                if let Some(c) = request.columns.iter().find(|c| c.source >= columns.len()) {
                    return Err(err!(MissingParameter).subject(&c.name));
                }
                metas = columns;
            }
            ScanItem::Rows(mut rows) => {
                if let Some(masker) = masker {
                    let plan = plan.get_or_insert_with(|| masker.plan(&metas, &rows));
                    apply_plan(plan, &mut metas, &mut rows);
                }
                for row in &rows {
                    if lot.push(row, &metas) {
                        if cancel.load(Ordering::Relaxed) {
                            return Err(err!(Cancelled));
                        }
                        progress(lot.flush(target).await?);
                    }
                }
            }
        }
    }
    if cancel.load(Ordering::Relaxed) {
        return Err(err!(Cancelled));
    }
    progress(lot.flush(target).await?);
    Ok(CopyResult {
        rows: lot.done,
        masked: metas
            .into_iter()
            .enumerate()
            .filter(|(i, m)| m.masked && request.columns.iter().any(|c| c.source == *i))
            .map(|(_, m)| m.name)
            .collect(),
    })
}

/// Lignes en attente d'écriture, déjà en littéraux.
pub(crate) struct Batch<'a> {
    provider: Provider,
    columns: &'a [CopyColumn],
    /// `table (colonnes)`, telle qu'écrite après `INSERT INTO`.
    into: String,
    limit: usize,
    rows: Vec<Vec<String>>,
    size: usize,
    /// Ligne écrite à part (Oracle : contenu binaire trop long pour un littéral).
    alone: Vec<String>,
    done: usize,
}

impl<'a> Batch<'a> {
    pub(crate) fn new(
        provider: Provider,
        table: &str,
        columns: &'a [CopyColumn],
        identity: bool,
    ) -> Self {
        let names: Vec<&str> = columns.iter().map(|c| c.name.as_str()).collect();
        let mut into = format!("{table} ({})", names.join(", "));
        if identity && provider == Provider::Postgres {
            into.push_str(" OVERRIDING SYSTEM VALUE");
        }
        Self {
            provider,
            columns,
            into,
            limit: batch_size(provider, columns.len()),
            rows: Vec::new(),
            size: 0,
            alone: Vec::new(),
            done: 0,
        }
    }

    /// Ajoute une ligne ; `true` quand le lot est à écrire.
    pub(crate) fn push(&mut self, row: &Row, metas: &[ColumnMeta]) -> bool {
        let value = |c: &CopyColumn| match row.get(c.source) {
            // Valeur masquée (un texte) : sans équivalent dans une colonne d'un autre type.
            Some(_)
                if metas.get(c.source).is_some_and(|m| m.masked) && c.kind != CopyKind::Text =>
            {
                &Value::Null
            }
            Some(value) => value,
            None => &Value::Null,
        };
        let long = |v: &Value| matches!(v, Value::Bytes(b) if b.len() * 2 > ORACLE_LITERAL);
        if self.provider == Provider::Oracle
            && self
                .columns
                .iter()
                .any(|c| c.kind == CopyKind::Binary && long(value(c)))
        {
            let values: Vec<&Value> = self.columns.iter().map(value).collect();
            let block = oracle_block(&self.into, self.columns, &values);
            self.size += block.len();
            self.alone.push(block);
        } else {
            let values: Vec<String> = self
                .columns
                .iter()
                .map(|c| value_literal(self.provider, c, value(c)))
                .collect();
            self.size += values.iter().map(String::len).sum::<usize>();
            self.rows.push(values);
        }
        self.rows.len() + self.alone.len() >= self.limit || self.size >= MAX_STATEMENT
    }

    /// Instructions du lot en attente, et son nombre de lignes ; le lot repart vide.
    pub(crate) fn take(&mut self) -> (Vec<String>, usize) {
        let count = self.rows.len() + self.alone.len();
        let mut statements = std::mem::take(&mut self.alone);
        if !self.rows.is_empty() {
            statements.push(insert_rows(self.provider, &self.into, &self.rows));
        }
        self.rows.clear();
        self.size = 0;
        self.done += count;
        (statements, count)
    }

    /// Écrit le lot ; rend le nombre de lignes écrites depuis le début.
    async fn flush(&mut self, target: &mut dyn Driver) -> Result<usize> {
        let (statements, count) = self.take();
        for sql in statements {
            // Lot en échec : le rang de ses lignes aide à retrouver la valeur refusée.
            target.execute(&sql, 1).await.map_err(|mut e| {
                e.subject = Some(format!("{}-{}", self.done - count + 1, self.done));
                e
            })?;
        }
        Ok(self.done)
    }
}

/// Oracle : ligne dont un contenu binaire dépasse un littéral, écrite par un bloc PL/SQL qui
/// l'assemble morceau par morceau dans un BLOB temporaire.
fn oracle_block(into: &str, columns: &[CopyColumn], values: &[&Value]) -> String {
    let mut declare = String::new();
    let mut fill = String::new();
    let mut list = Vec::with_capacity(values.len());
    for (i, (column, value)) in columns.iter().zip(values).enumerate() {
        match value {
            Value::Bytes(bytes)
                if column.kind == CopyKind::Binary && bytes.len() * 2 > ORACLE_LITERAL =>
            {
                declare.push_str(&format!("  b{i} BLOB;\n"));
                fill.push_str(&format!("  DBMS_LOB.CREATETEMPORARY(b{i}, TRUE);\n"));
                for part in bytes.chunks(ORACLE_BLOB_CHUNK) {
                    fill.push_str(&format!(
                        "  DBMS_LOB.WRITEAPPEND(b{i}, {}, HEXTORAW('{}'));\n",
                        part.len(),
                        hex(part)
                    ));
                }
                list.push(format!("b{i}"));
            }
            value => list.push(value_literal(Provider::Oracle, column, value)),
        }
    }
    format!(
        "DECLARE\n{declare}BEGIN\n{fill}  INSERT INTO {into} VALUES ({});\nEND;",
        list.join(", ")
    )
}

/// Valeur écrite selon la base et la nature de la colonne cible.
pub(crate) fn value_literal(provider: Provider, column: &CopyColumn, value: &Value) -> String {
    let text = match value {
        Value::Null => return "NULL".into(),
        Value::Bytes(bytes) if column.kind == CopyKind::Binary => {
            return binary_literal(provider, bytes)
        }
        Value::Bytes(_) | Value::Partial { .. } => value.as_text().unwrap_or_default(),
        Value::Float(f) if column.kind == CopyKind::Number => return float(provider, *f),
        Value::Bool(b) if column.kind == CopyKind::Number => {
            return if *b { "1" } else { "0" }.into()
        }
        other => other.as_text().unwrap_or_default(),
    };
    match column.kind {
        CopyKind::Binary => binary_literal(provider, text.as_bytes()),
        CopyKind::Number => literal(provider, ImportKind::Number, Some(&text), false, false),
        CopyKind::Bool => literal(provider, ImportKind::Bool, Some(&text), false, false),
        CopyKind::Date => date(provider, &text, column.fraction),
        CopyKind::Text => text_literal(provider, &text),
    }
}

/// Nombre à virgule flottante : exposant pour les très grands et très petits (300 chiffres
/// sinon), infinis et NaN seulement là où la base les connaît.
fn float(provider: Provider, value: f64) -> String {
    if !value.is_finite() {
        return match provider {
            Provider::Postgres | Provider::Duckdb => format!("'{value}'"),
            _ => "NULL".into(),
        };
    }
    let size = value.abs();
    if size != 0.0 && !(1e-5..1e15).contains(&size) {
        format!("{value:e}")
    } else {
        value.to_string()
    }
}

fn text_literal(provider: Provider, text: &str) -> String {
    match provider {
        // Le caractère nul n'existe pas dans un texte de PostgreSQL.
        Provider::Postgres if text.contains('\0') => quoted(provider, &text.replace('\0', "")),
        Provider::Oracle if text.len() > ORACLE_LITERAL => {
            let chars: Vec<char> = text.chars().collect();
            chars
                .chunks(ORACLE_TEXT_CHUNK)
                .map(|part| {
                    let part: String = part.iter().collect();
                    format!("TO_CLOB({})", quoted(provider, &part))
                })
                .collect::<Vec<_>>()
                .join(" || ")
        }
        _ => quoted(provider, text),
    }
}

/// Date ou instant lu par un pilote (`2026-12-31`, `2026-12-31 10:20:30.5`, avec un décalage
/// `+02:00` ou `Z` le cas échéant), réécrit pour la base cible. Autre chose (heure seule,
/// `infinity`, texte libre d'une base SQLite) : tel quel, à la base d'en juger.
fn date(provider: Provider, text: &str, fraction: Option<usize>) -> String {
    let t = text.trim();
    let iso_day =
        |d: &str| d.len() == 10 && chrono::NaiveDate::parse_from_str(d, "%Y-%m-%d").is_ok();
    let Some((day, rest)) = t
        .get(..10)
        .map(|d| (d, &t[10..]))
        .filter(|(d, _)| iso_day(d))
    else {
        return quoted(provider, text);
    };
    let rest = rest.trim_start_matches(['T', ' ']).trim_end();
    if rest.is_empty() {
        return match provider {
            Provider::Oracle => format!("DATE '{day}'"),
            // Sans tirets : lu de la même façon quelle que soit la langue de la session.
            Provider::SqlServer => format!("'{}'", day.replace('-', "")),
            _ => format!("'{day}'"),
        };
    }
    let (clock, offset) = split_offset(rest);
    let Some(clock) = time(clock, fraction.unwrap_or(max_fraction(provider))) else {
        return quoted(provider, text);
    };
    match (offset, provider) {
        (None, Provider::Oracle) => format!("TIMESTAMP '{day} {clock}'"),
        (None, Provider::SqlServer) => format!("'{day}T{clock}'"),
        (None, _) => format!("'{day} {clock}'"),
        (Some(offset), Provider::Oracle) => format!("TIMESTAMP '{day} {clock} {offset}'"),
        // `datetime` (précision donnée) refuse un décalage : l'heure écrite est gardée.
        (Some(_), Provider::SqlServer) if fraction.is_some() => format!("'{day}T{clock}'"),
        (Some(offset), Provider::SqlServer) => format!("'{day}T{clock}{offset}'"),
        // Ni l'un ni l'autre ne garde de décalage : le même instant, en UTC.
        (Some(offset), Provider::Mysql | Provider::Mariadb) => {
            match chrono::DateTime::parse_from_str(
                &format!("{day} {clock} {offset}"),
                "%Y-%m-%d %H:%M:%S%.f %:z",
            ) {
                Ok(instant) => format!("'{}'", instant.naive_utc().format("%Y-%m-%d %H:%M:%S%.f")),
                Err(_) => quoted(provider, text),
            }
        }
        (Some(offset), _) => format!("'{day} {clock}{offset}'"),
    }
}

/// Décimales de seconde acceptées au plus.
fn max_fraction(provider: Provider) -> usize {
    match provider {
        Provider::Oracle => 9,
        Provider::SqlServer => 7,
        _ => 6,
    }
}

/// `10:20:30.5 +02:00` → l'heure et le décalage (`+02:00`).
fn split_offset(rest: &str) -> (&str, Option<String>) {
    if let Some(clock) = rest.strip_suffix(['Z', 'z']) {
        return (clock.trim_end(), Some("+00:00".into()));
    }
    let Some(at) = rest.find(['+', '-']) else {
        return (rest, None);
    };
    let (clock, offset) = rest.split_at(at);
    let digits: String = offset[1..].chars().filter(char::is_ascii_digit).collect();
    let (hours, minutes) = digits.split_at(digits.len().min(2));
    let minutes = minutes.get(..2).unwrap_or("00");
    (
        clock.trim_end(),
        Some(format!("{}{hours:0>2}:{minutes}", &offset[..1])),
    )
}

/// Heure vérifiée, décimales limitées à `fraction` et sans zéros inutiles.
fn time(clock: &str, fraction: usize) -> Option<String> {
    let parsed = chrono::NaiveTime::parse_from_str(clock, "%H:%M:%S%.f")
        .or_else(|_| chrono::NaiveTime::parse_from_str(clock, "%H:%M"))
        .ok()?;
    let full = parsed.format("%H:%M:%S%.9f").to_string();
    let (seconds, decimals) = full.split_once('.').unwrap_or((&full, ""));
    let decimals = decimals.get(..fraction.min(9)).unwrap_or("");
    let decimals = decimals.trim_end_matches('0');
    Some(if decimals.is_empty() {
        seconds.to_string()
    } else {
        format!("{seconds}.{decimals}")
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn column(kind: CopyKind) -> CopyColumn {
        CopyColumn {
            name: "c".into(),
            kind,
            source: 0,
            fraction: None,
        }
    }

    fn write(provider: Provider, kind: CopyKind, value: Value) -> String {
        value_literal(provider, &column(kind), &value)
    }

    #[test]
    fn nombres_et_booleens() {
        use CopyKind::*;
        use Provider::*;
        assert_eq!(write(Oracle, Number, Value::Text("12.50".into())), "12.50");
        assert_eq!(write(Oracle, Number, Value::Bool(true)), "1");
        assert_eq!(write(Oracle, Number, Value::Float(1.5)), "1.5");
        assert_eq!(write(Mysql, Number, Value::Float(1e300)), "1e300");
        assert_eq!(write(Mysql, Number, Value::Float(f64::NAN)), "NULL");
        assert_eq!(write(Postgres, Number, Value::Float(f64::NAN)), "'NaN'");
        assert_eq!(write(Postgres, Bool, Value::Int(1)), "TRUE");
        assert_eq!(write(SqlServer, Bool, Value::Bool(false)), "0");
        assert_eq!(write(Postgres, Text, Value::Int(12)), "'12'");
        assert_eq!(write(Postgres, Text, Value::Null), "NULL");
    }

    #[test]
    fn textes() {
        let text = |provider, s: &str| write(provider, CopyKind::Text, Value::Text(s.into()));
        assert_eq!(text(Provider::SqlServer, "l'été"), "N'l''été'");
        assert_eq!(text(Provider::Mysql, "a\\b"), "'a\\\\b'");
        assert_eq!(text(Provider::Postgres, "a\0b"), "'ab'");
        // Chaîne vide : gardée (Oracle en fait un NULL de lui-même).
        assert_eq!(text(Provider::Postgres, ""), "''");
        let long = text(Provider::Oracle, &"é".repeat(2500));
        assert_eq!(long.matches("TO_CLOB(").count(), 3);
        assert_eq!(
            text(Provider::Oracle, &"x".repeat(4000))
                .matches("TO_CLOB(")
                .count(),
            0
        );
    }

    #[test]
    fn dates() {
        let date = |provider, s: &str| write(provider, CopyKind::Date, Value::Text(s.into()));
        use Provider::*;
        assert_eq!(date(Oracle, "2026-12-31"), "DATE '2026-12-31'");
        assert_eq!(date(SqlServer, "2026-12-31"), "'20261231'");
        assert_eq!(date(Postgres, "2026-12-31T10:20"), "'2026-12-31 10:20:00'");
        assert_eq!(
            date(Oracle, "2026-12-31 10:20:30.500000"),
            "TIMESTAMP '2026-12-31 10:20:30.5'"
        );
        assert_eq!(
            date(SqlServer, "2026-12-31 10:20:30.123456789"),
            "'2026-12-31T10:20:30.1234567'"
        );
        // Fuseau horaire : gardé, ou ramené en UTC là où il n'existe pas.
        let zoned = "2026-12-31 01:20:30.5+02:00";
        assert_eq!(date(Postgres, zoned), "'2026-12-31 01:20:30.5+02:00'");
        assert_eq!(
            date(Oracle, "2026-12-31 01:20:30.5 +02:00"),
            "TIMESTAMP '2026-12-31 01:20:30.5 +02:00'"
        );
        assert_eq!(date(SqlServer, zoned), "'2026-12-31T01:20:30.5+02:00'");
        assert_eq!(date(Mariadb, zoned), "'2026-12-30 23:20:30.500'");
        assert_eq!(
            date(Postgres, "2026-12-31T00:00:00Z"),
            "'2026-12-31 00:00:00+00:00'"
        );
        // `datetime` de SQL Server : trois décimales, jamais de décalage.
        let datetime = CopyColumn {
            fraction: Some(3),
            ..column(CopyKind::Date)
        };
        assert_eq!(
            value_literal(
                SqlServer,
                &datetime,
                &Value::Text("2026-12-31 10:20:30.123456+02:00".into())
            ),
            "'2026-12-31T10:20:30.123'"
        );
        // Ni date ni instant : tel quel.
        assert_eq!(date(Postgres, "infinity"), "'infinity'");
        assert_eq!(date(Mysql, "10:20:30"), "'10:20:30'");
        assert_eq!(date(Sqlite, "31/12/2026"), "'31/12/2026'");
        assert_eq!(date(Sqlite, "été été été"), "'été été été'");
    }

    #[test]
    fn contenus_binaires() {
        let bytes = |provider| write(provider, CopyKind::Binary, Value::Bytes(vec![0, 255]));
        assert_eq!(bytes(Provider::SqlServer), "0x00FF");
        assert_eq!(bytes(Provider::Postgres), "'\\x00FF'::bytea");
        assert_eq!(bytes(Provider::Duckdb), "from_hex('00FF')");
        assert_eq!(bytes(Provider::Sqlite), "X'00FF'");
        // Oracle : au-delà d'un littéral, assemblé par un bloc PL/SQL.
        let columns = [column(CopyKind::Number), column(CopyKind::Binary)];
        let long = Value::Bytes(vec![7; 20_000]);
        let block = oracle_block("t (a, b)", &columns, &[&Value::Int(1), &long]);
        assert_eq!(block.matches("WRITEAPPEND(b1,").count(), 2);
        assert!(block.contains("WRITEAPPEND(b1, 4000, HEXTORAW('0707"));
        assert!(block.ends_with("INSERT INTO t (a, b) VALUES (1, b1);\nEND;"));
    }
}
