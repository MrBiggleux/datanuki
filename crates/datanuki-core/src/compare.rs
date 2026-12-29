//! Comparaison de deux schémas et de leurs données. Le moteur lit les deux côtés : instantané
//! d'un schéma en quelques requêtes groupées (`snapshot`), lignes de deux tables lues en flux
//! et rapprochées par leur clé (`Matcher`). L'interface compare les instantanés et écrit les
//! scripts de synchronisation (`src/lib/compare/`).

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;

use serde::{Deserialize, Serialize};

use crate::driver::{Driver, ScanItem};
use crate::types::*;
use crate::{err, Result};

/* ── Instantané d'un schéma ───────────────────────────────────────────────── */

/// Ce qu'un instantané lit en plus des tables, vues et colonnes.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotOptions {
    /// Index, clés étrangères et contraintes CHECK des tables.
    pub design: bool,
    /// Autres objets (routines, séquences, déclencheurs…) et définitions (vues comprises).
    pub programmable: bool,
}

/// Table, vue ou vue matérialisée, avec ses colonnes.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotTable {
    pub name: String,
    pub kind: ObjectKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub comment: Option<String>,
    pub columns: Vec<ColumnInfo>,
    /// Index, clés étrangères, CHECK (tables ; absent s'il n'a pas été lu).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub design: Option<TableDesign>,
    /// Définition d'une vue.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
}

/// Routine, package, séquence, déclencheur, type, synonyme… et sa définition.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotObject {
    pub name: String,
    pub kind: ObjectKind,
    /// Table d'un déclencheur.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parent: Option<String>,
    /// Arguments d'une routine surchargée (PostgreSQL) : font partie de son identité.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SchemaSnapshot {
    pub provider: Provider,
    pub schema: String,
    pub tables: Vec<SnapshotTable>,
    pub objects: Vec<SnapshotObject>,
    /// Durée de la lecture (ms).
    pub elapsed: u64,
}

/// Étape en cours d'un instantané (barre de progression).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum SnapshotStep {
    Tables,
    Columns,
    Design,
    Objects,
    Sources,
}

/// Sortes d'objets lues comme « tables » (avec leurs colonnes).
const RELATIONS: [ObjectKind; 3] = [
    ObjectKind::Table,
    ObjectKind::View,
    ObjectKind::MaterializedView,
];

/// Lit un schéma : tables et vues avec leurs colonnes (une requête), conception des tables
/// et définitions des objets en lot (`Driver::schema_design`, `schema_sources`). `step`
/// annonce chaque étape ; `cancel` interrompt entre deux étapes.
pub async fn snapshot(
    driver: &mut dyn Driver,
    schema: &str,
    options: &SnapshotOptions,
    cancel: &AtomicBool,
    step: &mut (dyn FnMut(SnapshotStep) + Send),
) -> Result<SchemaSnapshot> {
    let started = Instant::now();
    let provider = driver.provider();
    let check = || {
        if cancel.load(Ordering::Relaxed) {
            Err(err!(Cancelled))
        } else {
            Ok(())
        }
    };

    step(SnapshotStep::Tables);
    let mut relations: Vec<DbObject> = Vec::new();
    for kind in RELATIONS {
        if provider.categories().contains(&kind) {
            relations.extend(driver.objects(schema, kind).await?);
        }
    }
    check()?;

    step(SnapshotStep::Columns);
    let mut columns: HashMap<String, TableColumnInfo> = driver
        .schema_columns(schema)
        .await?
        .into_iter()
        .map(|t| (t.table.clone(), t))
        .collect();
    let mut tables: Vec<SnapshotTable> = relations
        .iter()
        .map(|o| {
            let info = columns.remove(&o.name);
            SnapshotTable {
                name: o.name.clone(),
                kind: o.kind,
                comment: o
                    .comment
                    .clone()
                    .or_else(|| info.as_ref().and_then(|i| i.comment.clone())),
                columns: info.map(|i| i.columns).unwrap_or_default(),
                design: None,
                source: None,
            }
        })
        .collect();
    check()?;

    if options.design {
        step(SnapshotStep::Design);
        let names: Vec<String> = tables
            .iter()
            .filter(|t| t.kind == ObjectKind::Table)
            .map(|t| t.name.clone())
            .collect();
        let mut designs: HashMap<String, TableDesign> = names
            .iter()
            .cloned()
            .zip(driver.schema_design(schema, &names).await?)
            .filter_map(|(name, design)| design.map(|d| (name, d)))
            .collect();
        for table in &mut tables {
            table.design = designs.remove(&table.name);
        }
        check()?;
    }

    let mut objects: Vec<SnapshotObject> = Vec::new();
    if options.programmable {
        step(SnapshotStep::Objects);
        let mut found: Vec<DbObject> = Vec::new();
        for &kind in provider.categories() {
            // Index : lus avec la conception des tables. Tâches planifiées : propres à un serveur.
            if RELATIONS.contains(&kind) || matches!(kind, ObjectKind::Index | ObjectKind::Job) {
                continue;
            }
            // Sorte d'objets que ce serveur ne connaît pas (version) : ignorée.
            if let Ok(list) = driver.objects(schema, kind).await {
                found.extend(list);
            }
            check()?;
        }

        step(SnapshotStep::Sources);
        let views: Vec<DbObject> = relations
            .iter()
            .filter(|o| o.kind != ObjectKind::Table)
            .cloned()
            .collect();
        let wanted: Vec<DbObject> = views.iter().chain(&found).cloned().collect();
        let mut sources = driver.schema_sources(&wanted).await?.into_iter();
        for (table, source) in tables
            .iter_mut()
            .filter(|t| t.kind != ObjectKind::Table)
            .zip(sources.by_ref())
        {
            table.source = source;
        }
        objects = found
            .into_iter()
            .zip(sources)
            .map(|(o, source)| SnapshotObject {
                name: o.name,
                kind: o.kind,
                parent: o.parent,
                detail: o.detail,
                source,
            })
            .collect();
        check()?;
    }

    Ok(SchemaSnapshot {
        provider,
        schema: schema.to_string(),
        tables,
        objects,
        elapsed: started.elapsed().as_millis() as u64,
    })
}

/* ── Données ──────────────────────────────────────────────────────────────── */

/// Comparaison des lignes d'une table : `SELECT` de chaque côté écrits par l'interface, avec
/// les mêmes colonnes dans le même ordre, les `key_columns` premières formant la clé.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DataRequest {
    pub session_a: String,
    pub sql_a: String,
    pub session_b: String,
    pub sql_b: String,
    pub key_columns: usize,
    /// Différences gardées (les compteurs, eux, comptent tout).
    pub max_differences: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum RowDiffKind {
    Changed,
    OnlyA,
    OnlyB,
}

/// Ligne différente : les deux versions (une seule si elle n'existe que d'un côté) et les
/// colonnes qui diffèrent.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RowDiff {
    pub kind: RowDiffKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub a: Option<Row>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub b: Option<Row>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub changed: Vec<usize>,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DataDiff {
    pub rows_a: u64,
    pub rows_b: u64,
    pub same: u64,
    pub changed: u64,
    pub only_a: u64,
    pub only_b: u64,
    /// Lignes de même clé en double d'un côté (clé qui n'est pas unique) : comptées à part.
    pub duplicates: u64,
    /// Différences gardées, au plus `max_differences` (clé croissante pour les lignes d'un
    /// seul côté).
    pub differences: Vec<RowDiff>,
    /// Plus de différences que celles gardées.
    pub truncated: bool,
    pub elapsed: u64,
}

/// Valeur réduite à une forme comparable entre deux bases : un nombre s'écrit d'une seule
/// façon (1, 1.0 et le texte « 1.00 » d'un DECIMAL sont égaux), le reste tel quel.
fn canonical(value: &Value, number: bool, out: &mut String) {
    match value {
        Value::Null => out.push('\u{0}'),
        Value::Bool(b) => out.push(if *b { '1' } else { '0' }),
        Value::Int(i) => out.push_str(&i.to_string()),
        Value::Float(f) if f.fract() == 0.0 && f.abs() < 1e15 => {
            out.push_str(&(*f as i64).to_string())
        }
        Value::Float(f) => out.push_str(&f.to_string()),
        Value::Text(t) if number => out.push_str(&decimal(t)),
        Value::Text(t) => out.push_str(t),
        // Contenu binaire : comparé octet par octet (en hexadécimal).
        Value::Bytes(_) | Value::Partial { .. } => {
            out.push_str(&value.as_text().unwrap_or_default())
        }
    }
}

/// « +012.500 » → « 12.5 » ; un texte qui n'est pas un nombre reste tel quel.
fn decimal(text: &str) -> String {
    let t = text.trim();
    let (negative, digits) = match t.strip_prefix('-') {
        Some(rest) => (true, rest),
        None => (false, t.strip_prefix('+').unwrap_or(t)),
    };
    let (int, frac) = digits.split_once('.').unwrap_or((digits, ""));
    let valid = !digits.is_empty()
        && int.chars().all(|c| c.is_ascii_digit())
        && frac.chars().all(|c| c.is_ascii_digit())
        && !(int.is_empty() && frac.is_empty());
    if !valid {
        return text.to_string();
    }
    let int = int.trim_start_matches('0');
    let frac = frac.trim_end_matches('0');
    let mut out = String::new();
    if negative && !(int.is_empty() && frac.is_empty()) {
        out.push('-');
    }
    out.push_str(if int.is_empty() { "0" } else { int });
    if !frac.is_empty() {
        out.push('.');
        out.push_str(frac);
    }
    out
}

/// Rapprochement des lignes de deux tables par leur clé. Les lignes arrivent dans l'ordre de
/// la clé de chaque côté ; tant que les deux ordres concordent (même tri), une ligne trouve
/// sa jumelle aussitôt et l'attente reste minuscule. Sinon (collations différentes), les
/// lignes attendent leur jumelle : le résultat reste juste, la mémoire grandit.
pub struct Matcher {
    key_len: usize,
    number: Vec<bool>,
    max_differences: usize,
    pending_a: HashMap<String, Row>,
    pending_b: HashMap<String, Row>,
    out: DataDiff,
}

impl Matcher {
    /// `columns_a` et `columns_b` : colonnes de chaque côté (une colonne est comparée comme
    /// un nombre si l'un des deux côtés en est un).
    pub fn new(
        columns_a: &[ColumnMeta],
        columns_b: &[ColumnMeta],
        key_len: usize,
        max_differences: usize,
    ) -> Self {
        let width = columns_a.len().max(columns_b.len());
        let number = (0..width)
            .map(|i| {
                [columns_a.get(i), columns_b.get(i)]
                    .iter()
                    .flatten()
                    .any(|c| c.kind == ValueKind::Number)
            })
            .collect();
        Self {
            key_len: key_len.max(1).min(width.max(1)),
            number,
            max_differences,
            pending_a: HashMap::new(),
            pending_b: HashMap::new(),
            out: DataDiff::default(),
        }
    }

    fn key(&self, row: &Row) -> String {
        let mut key = String::new();
        for (i, value) in row.iter().take(self.key_len).enumerate() {
            if i > 0 {
                key.push('\u{1f}');
            }
            canonical(value, self.number[i], &mut key);
        }
        key
    }

    fn same(&self, i: usize, a: &Value, b: &Value) -> bool {
        let (mut x, mut y) = (String::new(), String::new());
        let number = self.number.get(i).copied().unwrap_or(false);
        canonical(a, number, &mut x);
        canonical(b, number, &mut y);
        x == y
    }

    fn keep(&mut self, diff: RowDiff) {
        if self.out.differences.len() < self.max_differences {
            self.out.differences.push(diff);
        } else {
            self.out.truncated = true;
        }
    }

    fn pair(&mut self, a: Row, b: Row) {
        let width = a.len().max(b.len());
        let changed: Vec<usize> = (self.key_len..width)
            .filter(|&i| match (a.get(i), b.get(i)) {
                (Some(x), Some(y)) => !self.same(i, x, y),
                _ => true,
            })
            .collect();
        if changed.is_empty() {
            self.out.same += 1;
        } else {
            self.out.changed += 1;
            self.keep(RowDiff {
                kind: RowDiffKind::Changed,
                a: Some(a),
                b: Some(b),
                changed,
            });
        }
    }

    pub fn push_a(&mut self, row: Row) {
        self.out.rows_a += 1;
        let key = self.key(&row);
        if let Some(b) = self.pending_b.remove(&key) {
            self.pair(row, b);
        } else if self.pending_a.insert(key, row).is_some() {
            self.out.duplicates += 1;
        }
    }

    pub fn push_b(&mut self, row: Row) {
        self.out.rows_b += 1;
        let key = self.key(&row);
        if let Some(a) = self.pending_a.remove(&key) {
            self.pair(a, row);
        } else if self.pending_b.insert(key, row).is_some() {
            self.out.duplicates += 1;
        }
    }

    pub fn rows(&self) -> (u64, u64) {
        (self.out.rows_a, self.out.rows_b)
    }

    /// Lignes restées sans jumelle : seulement d'un côté.
    pub fn finish(mut self) -> DataDiff {
        let mut only_a: Vec<(String, Row)> =
            std::mem::take(&mut self.pending_a).into_iter().collect();
        let mut only_b: Vec<(String, Row)> =
            std::mem::take(&mut self.pending_b).into_iter().collect();
        self.out.only_a = only_a.len() as u64;
        self.out.only_b = only_b.len() as u64;
        only_a.sort_by(|x, y| x.0.cmp(&y.0));
        only_b.sort_by(|x, y| x.0.cmp(&y.0));
        for (_, row) in only_a {
            self.keep(RowDiff {
                kind: RowDiffKind::OnlyA,
                a: Some(row),
                b: None,
                changed: Vec::new(),
            });
        }
        for (_, row) in only_b {
            self.keep(RowDiff {
                kind: RowDiffKind::OnlyB,
                a: None,
                b: Some(row),
                changed: Vec::new(),
            });
        }
        self.out
    }
}

/// Comparaison de deux résultats de requête (grille) : colonnes rapprochées par leur nom.
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResultDiff {
    /// Colonnes comparées, celles de la clé d'abord (ordre des valeurs de `diff`).
    pub columns: Vec<String>,
    pub key_columns: usize,
    /// Colonnes d'un seul côté, laissées de côté.
    pub only_a: Vec<String>,
    pub only_b: Vec<String>,
    pub diff: DataDiff,
}

/// Rapproche les lignes de deux résultats déjà lus. `key` : colonnes qui identifient une
/// ligne (dans cet ordre) ; vide ou sans colonne commune, toutes les colonnes communes (les
/// lignes sont alors présentes ou absentes, jamais modifiées).
pub fn compare_result_rows(
    a: (&[ColumnMeta], &[Row]),
    b: (&[ColumnMeta], &[Row]),
    key: &[String],
    max_differences: usize,
) -> ResultDiff {
    let started = Instant::now();
    let find = |columns: &[ColumnMeta], name: &str| {
        columns
            .iter()
            .position(|c| c.name.eq_ignore_ascii_case(name))
    };
    let common: Vec<(usize, usize)> =
        a.0.iter()
            .enumerate()
            .filter(|(i, c)| find(a.0, &c.name) == Some(*i))
            .filter_map(|(i, c)| find(b.0, &c.name).map(|j| (i, j)))
            .collect();
    let only = |mine: &[ColumnMeta], other: &[ColumnMeta]| {
        mine.iter()
            .filter(|c| find(other, &c.name).is_none())
            .map(|c| c.name.clone())
            .collect::<Vec<_>>()
    };
    let mut out = ResultDiff {
        only_a: only(a.0, b.0),
        only_b: only(b.0, a.0),
        ..ResultDiff::default()
    };
    if common.is_empty() {
        out.diff.rows_a = a.1.len() as u64;
        out.diff.rows_b = b.1.len() as u64;
        return out;
    }
    let mut keyed: Vec<(usize, usize)> = key
        .iter()
        .filter_map(|name| {
            common
                .iter()
                .copied()
                .find(|(i, _)| a.0[*i].name.eq_ignore_ascii_case(name))
        })
        .collect();
    keyed.dedup();
    if keyed.is_empty() {
        keyed = common.clone();
    }
    let order: Vec<(usize, usize)> = keyed
        .iter()
        .copied()
        .chain(common.iter().copied().filter(|p| !keyed.contains(p)))
        .collect();
    let project = |columns: &[ColumnMeta], side: fn(&(usize, usize)) -> usize| {
        order
            .iter()
            .map(|p| columns[side(p)].clone())
            .collect::<Vec<_>>()
    };
    let columns_a = project(a.0, |p| p.0);
    let columns_b = project(b.0, |p| p.1);
    let mut matcher = Matcher::new(&columns_a, &columns_b, keyed.len(), max_differences);
    let row = |values: &Row, side: fn(&(usize, usize)) -> usize| -> Row {
        order
            .iter()
            .map(|p| values.get(side(p)).cloned().unwrap_or(Value::Null))
            .collect()
    };
    for values in a.1 {
        matcher.push_a(row(values, |p| p.0));
    }
    for values in b.1 {
        matcher.push_b(row(values, |p| p.1));
    }
    out.columns = columns_a.into_iter().map(|c| c.name).collect();
    out.key_columns = keyed.len();
    out.diff = matcher.finish();
    out.diff.elapsed = started.elapsed().as_millis() as u64;
    out
}

/// Lit les deux côtés en même temps (`Driver::scan`) et rapproche leurs lignes. `progress`
/// reçoit les lignes lues de chaque côté après chaque lot ; `cancel` arrête la lecture.
pub async fn compare_rows(
    driver_a: &mut dyn Driver,
    driver_b: &mut dyn Driver,
    request: &DataRequest,
    masker: Option<&crate::masking::Masker>,
    cancel: &AtomicBool,
    progress: &mut (dyn FnMut(u64, u64) + Send),
) -> Result<DataDiff> {
    let mut columns: Vec<ColumnMeta> = Vec::new();
    let started = Instant::now();
    let (tx_a, mut rx_a) = tokio::sync::mpsc::channel(2);
    let (tx_b, mut rx_b) = tokio::sync::mpsc::channel(2);
    let consume = async {
        // Colonnes d'abord ; un côté qui s'arrête avant a échoué (son erreur est rendue
        // par sa lecture).
        let (Some(ScanItem::Columns(columns_a)), Some(ScanItem::Columns(columns_b))) =
            (rx_a.recv().await, rx_b.recv().await)
        else {
            return Ok(None);
        };
        let mut matcher = Matcher::new(
            &columns_a,
            &columns_b,
            request.key_columns,
            request.max_differences,
        );
        let (mut a_open, mut b_open) = (true, true);
        // Un lot de chaque côté à tour de rôle : deux tables triées pareil se rapprochent
        // au fil de la lecture.
        while a_open || b_open {
            if cancel.load(Ordering::Relaxed) {
                return Err(err!(Cancelled));
            }
            if a_open {
                match rx_a.recv().await {
                    Some(ScanItem::Rows(rows)) => rows.into_iter().for_each(|r| matcher.push_a(r)),
                    Some(ScanItem::Columns(cols)) => columns = cols,
                    None => a_open = false,
                }
            }
            if b_open {
                match rx_b.recv().await {
                    Some(ScanItem::Rows(rows)) => rows.into_iter().for_each(|r| matcher.push_b(r)),
                    Some(ScanItem::Columns(_)) => {}
                    None => b_open = false,
                }
            }
            let (a, b) = matcher.rows();
            progress(a, b);
        }
        Ok(Some(matcher.finish()))
    };
    let (read_a, read_b, outcome) = tokio::join!(
        driver_a.scan(&request.sql_a, tx_a),
        driver_b.scan(&request.sql_b, tx_b),
        consume
    );
    read_a?;
    read_b?;
    let mut diff = outcome?.ok_or_else(|| err!(Cancelled))?;
    diff.elapsed = started.elapsed().as_millis() as u64;
    if let Some(masker) = masker {
        mask_differences(masker, &mut columns, &mut diff);
    }
    Ok(diff)
}

/// Différences masquées (connexion à données masquées) : plan établi sur les noms des colonnes
/// et les valeurs des lignes gardées.
fn mask_differences(
    masker: &crate::masking::Masker,
    columns: &mut [ColumnMeta],
    diff: &mut DataDiff,
) {
    let sample: Vec<Row> = diff
        .differences
        .iter()
        .filter_map(|d| d.a.clone().or_else(|| d.b.clone()))
        .collect();
    let plan = masker.plan(columns, &sample);
    for d in &mut diff.differences {
        for row in [d.a.as_mut(), d.b.as_mut()].into_iter().flatten() {
            crate::masking::apply_plan(&plan, columns, std::slice::from_mut(row));
        }
    }
}

/* ── Annulation ───────────────────────────────────────────────────────────── */

/// Comparaisons en cours, annulables par leur identifiant.
#[derive(Default)]
pub struct Jobs(Mutex<HashMap<String, Arc<AtomicBool>>>);

impl Jobs {
    pub fn start(&self, op_id: &str) -> Arc<AtomicBool> {
        let flag = Arc::new(AtomicBool::new(false));
        if let Ok(mut jobs) = self.0.lock() {
            jobs.insert(op_id.to_string(), flag.clone());
        }
        flag
    }

    pub fn finish(&self, op_id: &str) {
        if let Ok(mut jobs) = self.0.lock() {
            jobs.remove(op_id);
        }
    }

    pub fn cancel(&self, op_id: &str) {
        if let Some(flag) = self.0.lock().ok().and_then(|jobs| jobs.get(op_id).cloned()) {
            flag.store(true, Ordering::Relaxed);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn meta(kinds: &[ValueKind]) -> Vec<ColumnMeta> {
        kinds
            .iter()
            .enumerate()
            .map(|(i, k)| ColumnMeta::new(format!("c{i}"), "t", *k))
            .collect()
    }

    fn text(s: &str) -> Value {
        Value::Text(s.into())
    }

    #[test]
    fn nombres_ecrits_autrement() {
        assert_eq!(decimal("+012.500"), "12.5");
        assert_eq!(decimal("-0.00"), "0");
        assert_eq!(decimal("10"), "10");
        assert_eq!(decimal(".5"), "0.5");
        assert_eq!(decimal("abc"), "abc");
        assert_eq!(decimal("1e5"), "1e5");
        let mut a = String::new();
        let mut b = String::new();
        canonical(&Value::Float(3.0), true, &mut a);
        canonical(&text("3.00"), true, &mut b);
        assert_eq!(a, b);
    }

    #[test]
    fn lignes_rapprochees_dans_le_meme_ordre() {
        use ValueKind::*;
        let mut m = Matcher::new(&meta(&[Number, Text]), &meta(&[Number, Text]), 1, 10);
        for (id, name) in [(1, "a"), (2, "b"), (3, "c"), (5, "e")] {
            m.push_a(vec![Value::Int(id), text(name)]);
        }
        for (id, name) in [(1, "a"), (2, "B"), (4, "d"), (5, "e")] {
            m.push_b(vec![Value::Int(id), text(name)]);
        }
        let d = m.finish();
        assert_eq!((d.rows_a, d.rows_b), (4, 4));
        assert_eq!((d.same, d.changed, d.only_a, d.only_b), (2, 1, 1, 1));
        assert_eq!(d.differences[0].kind, RowDiffKind::Changed);
        assert_eq!(d.differences[0].changed, vec![1]);
        assert_eq!(d.differences[1].a, Some(vec![Value::Int(3), text("c")]));
        assert_eq!(d.differences[2].b, Some(vec![Value::Int(4), text("d")]));
    }

    #[test]
    fn ordres_differents_et_cles_ecrites_autrement() {
        use ValueKind::*;
        // Clé texte triée autrement de chaque côté, nombre lu en texte d'un côté (DECIMAL).
        let mut m = Matcher::new(&meta(&[Text, Number]), &meta(&[Text, Number]), 1, 10);
        for (k, v) in [("B", "1.50"), ("a", "2"), ("c", "3")] {
            m.push_a(vec![text(k), text(v)]);
        }
        for (k, v) in [("a", "2.0"), ("B", "1.5"), ("c", "4")] {
            m.push_b(vec![text(k), text(v)]);
        }
        let d = m.finish();
        assert_eq!((d.same, d.changed, d.only_a, d.only_b), (2, 1, 0, 0));
    }

    #[test]
    fn differences_limitees_et_doublons() {
        use ValueKind::*;
        let mut m = Matcher::new(&meta(&[Number]), &meta(&[Number]), 1, 2);
        for id in 0..5 {
            m.push_a(vec![Value::Int(id)]);
        }
        m.push_a(vec![Value::Int(0)]);
        let d = m.finish();
        assert_eq!(d.only_a, 5);
        assert_eq!(d.duplicates, 1);
        assert_eq!(d.differences.len(), 2);
        assert!(d.truncated);
    }
}
