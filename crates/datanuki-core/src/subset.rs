//! Extraction d'un sous-ensemble cohérent de données (issue #13) : quelques lignes d'une
//! table, celles qu'elles désignent par leurs clés étrangères (toujours, sinon rien ne
//! s'insère), et sur demande celles qui les désignent, de proche en proche. Écrites ensuite,
//! anonymisées (`anonymize.rs`), dans un script SQL ou une autre connexion, dans l'ordre des
//! clés étrangères.
//!
//! Deux temps : `collect` parcourt les clés et ne garde en mémoire que les clés primaires des
//! lignes trouvées ; `write` relit ces lignes en flux, par lots, et les écrit au fil de l'eau.
//! Les vraies valeurs ne quittent jamais la mémoire : le fichier produit est déjà anonymisé.
//!
//! L'interface connaît la structure (`lib/subset.ts`) : elle donne les tables déjà nommées
//! pour la base, dans leur ordre d'insertion, et les colonnes à remplacer.

use std::collections::{HashMap, HashSet};
use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};

use serde::{Deserialize, Serialize};
use tokio::sync::mpsc::Sender;

use crate::anonymize::{Anonymizer, FakeColumn};
use crate::copy::{commits_ddl, identity_insert, value_literal, Batch, CopyColumn, CopyKind};
use crate::driver::{Driver, ScanItem};
use crate::masking::{value_shape, Masker, ValueShape};
use crate::types::*;
use crate::{err, Result};

/// Valeurs par condition `IN (…)` : sous la limite d'Oracle (1000), et loin de celles de la
/// taille d'une instruction.
const KEYS: usize = 500;
/// Lignes lues pour reconnaître les données personnelles à leur forme.
const SAMPLE: usize = 50;

/* ── Demande ─────────────────────────────────────────────────────────────── */

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubsetColumn {
    /// Nom tel qu'il s'écrit dans la requête (délimiteurs compris).
    pub name: String,
    /// Nom dans la base (règles de masquage).
    pub label: String,
    pub kind: CopyKind,
    /// Texte court à examiner pour y reconnaître une donnée personnelle.
    #[serde(default)]
    pub sample: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubsetTable {
    /// Table telle qu'elle s'écrit dans la requête (`schéma.table`).
    pub name: String,
    pub columns: Vec<SubsetColumn>,
    /// Colonnes qui désignent une ligne : clé primaire ou index unique.
    pub key: Vec<usize>,
}

/// Clé étrangère : `columns` de `table` désignent `ref_columns` de `ref_table`.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubsetRelation {
    pub table: usize,
    pub columns: Vec<usize>,
    pub ref_table: usize,
    pub ref_columns: Vec<usize>,
    /// Aussi suivie dans l'autre sens : les lignes qui désignent celles déjà retenues.
    pub down: bool,
}

impl SubsetRelation {
    /// Table qui se désigne elle-même par sa clé (`parent_id`) : ses lignes se rangent.
    fn own_key(&self, request: &SubsetRequest) -> bool {
        self.table == self.ref_table && request.tables[self.table].key == self.ref_columns
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubsetRequest {
    /// Session de l'onglet, où tout est lu.
    pub session_id: String,
    pub tables: Vec<SubsetTable>,
    pub relations: Vec<SubsetRelation>,
    pub start: usize,
    /// Requête qui donne les clés des lignes de départ (colonnes de la clé, dans l'ordre).
    pub query: String,
    /// Lignes liées gardées au plus par table (celles que d'autres désignent n'y comptent pas :
    /// les refuser laisserait des clés sans ligne).
    #[serde(default)]
    pub max_rows: Option<usize>,
}

/// Donnée personnelle reconnue à la forme des valeurs, ou colonne masquée de la connexion.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Detected {
    pub table: usize,
    pub column: usize,
    /// Absent : colonne protégée par le masquage, jamais écrite en clair.
    pub shape: Option<ValueShape>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SubsetFound {
    pub id: String,
    /// Lignes trouvées, par table de la demande.
    pub rows: Vec<usize>,
    /// Tables où la limite a été atteinte.
    pub truncated: Vec<usize>,
    pub detected: Vec<Detected>,
}

/// Sous-ensemble trouvé : les clés des lignes, prêtes à écrire dans une condition.
pub struct Subset {
    pub session_id: String,
    tables: Vec<SubsetTable>,
    keys: Vec<Vec<String>>,
    /// Débuts des générations d'une table qui se désigne elle-même : chacune ne désigne que des
    /// lignes des précédentes.
    levels: Vec<Vec<usize>>,
    /// Lignes qui se désignent en rond : leur clé étrangère est remplie à la fin.
    looped: Vec<HashSet<String>>,
}

impl Subset {
    /// Clés d'une table par lots, sans mélanger deux générations.
    fn lots(&self, table: usize) -> impl Iterator<Item = &[String]> + Send {
        let keys = &self.keys[table];
        let levels = &self.levels[table];
        let ends = levels.iter().skip(1).copied().chain([keys.len()]);
        levels
            .iter()
            .zip(ends)
            .flat_map(move |(start, end)| keys[*start..end].chunks(KEYS))
    }
}

/// Range les lignes d'une table par générations : celles que d'autres désignent d'abord. Rend
/// les clés rangées, les débuts des générations et les lignes prises dans une boucle.
fn generations(
    mut keys: Vec<String>,
    links: &[(String, String)],
) -> (Vec<String>, Vec<usize>, HashSet<String>) {
    // Lignes voisines lues ensemble, et un script stable d'une fois sur l'autre.
    keys.sort_unstable_by(|a, b| (a.len(), a).cmp(&(b.len(), b)));
    if links.is_empty() || keys.is_empty() {
        return (keys, vec![0], HashSet::new());
    }
    let index: HashMap<&str, usize> = keys
        .iter()
        .enumerate()
        .map(|(i, k)| (k.as_str(), i))
        .collect();
    let mut waits = vec![0usize; keys.len()];
    let mut children: HashMap<usize, Vec<usize>> = HashMap::new();
    for (child, parent) in links {
        if let (Some(c), Some(p)) = (index.get(child.as_str()), index.get(parent.as_str())) {
            waits[*c] += 1;
            children.entry(*p).or_default().push(*c);
        }
    }
    let mut order = Vec::with_capacity(keys.len());
    let mut levels = Vec::new();
    let mut current: Vec<usize> = (0..keys.len()).filter(|i| waits[*i] == 0).collect();
    while !current.is_empty() {
        levels.push(order.len());
        let mut next = Vec::new();
        for i in &current {
            for child in children.get(i).into_iter().flatten() {
                waits[*child] -= 1;
                if waits[*child] == 0 {
                    next.push(*child);
                }
            }
        }
        next.sort_unstable();
        order.append(&mut current);
        current = next;
    }
    let rest: Vec<usize> = (0..keys.len()).filter(|i| waits[*i] > 0).collect();
    let looped = rest.iter().map(|i| keys[*i].clone()).collect();
    if !rest.is_empty() {
        levels.push(order.len());
        order.extend(rest);
    }
    let keys = order
        .into_iter()
        .map(|i| std::mem::take(&mut keys[i]))
        .collect();
    (keys, levels, looped)
}

/* ── Clés et conditions ──────────────────────────────────────────────────── */

/// Valeur d'une clé dans une condition. SQL Server : sans `N` quand le texte est en ASCII, sinon
/// une colonne `varchar` est convertie ligne à ligne et son index ne sert plus.
fn key_literal(provider: Provider, kind: CopyKind, value: &Value) -> String {
    let column = CopyColumn {
        name: String::new(),
        kind,
        source: 0,
        fraction: None,
    };
    let text = value_literal(provider, &column, value);
    match text.strip_prefix('N') {
        Some(rest)
            if provider == Provider::SqlServer && rest.starts_with('\'') && text.is_ascii() =>
        {
            rest.to_string()
        }
        _ => text,
    }
}

/// Clé d'une ligne : une valeur, ou un tuple. `None` si l'une est NULL (elle ne désigne rien).
fn tuple(provider: Provider, columns: &[(&str, CopyKind)], values: &[&Value]) -> Option<String> {
    if values.iter().any(|v| matches!(v, Value::Null)) {
        return None;
    }
    let parts: Vec<String> = columns
        .iter()
        .zip(values)
        .map(|((_, kind), v)| key_literal(provider, *kind, v))
        .collect();
    Some(match parts.as_slice() {
        [one] => one.clone(),
        // SQL Server n'a pas de comparaison de tuples.
        _ if provider == Provider::SqlServer => {
            let all: Vec<String> = columns
                .iter()
                .zip(&parts)
                .map(|((name, _), v)| format!("{name} = {v}"))
                .collect();
            format!("({})", all.join(" AND "))
        }
        _ => format!("({})", parts.join(", ")),
    })
}

/// Lignes dont les colonnes valent l'une des clés données.
fn condition(provider: Provider, columns: &[(&str, CopyKind)], keys: &[String]) -> String {
    let list = keys.join(", ");
    match columns {
        [(name, _)] => format!("{name} IN ({list})"),
        _ if provider == Provider::SqlServer => keys.join(" OR "),
        _ => {
            let names: Vec<&str> = columns.iter().map(|(n, _)| *n).collect();
            let values = if provider == Provider::Sqlite {
                format!("VALUES {list}")
            } else {
                list
            };
            format!("({}) IN ({values})", names.join(", "))
        }
    }
}

fn described<'a>(table: &'a SubsetTable, columns: &[usize]) -> Vec<(&'a str, CopyKind)> {
    columns
        .iter()
        .map(|c| (table.columns[*c].name.as_str(), table.columns[*c].kind))
        .collect()
}

fn select(
    provider: Provider,
    table: &SubsetTable,
    columns: &[usize],
    by: &[usize],
    keys: &[String],
) -> String {
    let list: Vec<&str> = columns
        .iter()
        .map(|c| table.columns[*c].name.as_str())
        .collect();
    format!(
        "SELECT {} FROM {} WHERE {}",
        list.join(", "),
        table.name,
        condition(provider, &described(table, by), keys)
    )
}

fn cancelled(cancel: &AtomicBool) -> Result<()> {
    if cancel.load(Ordering::Relaxed) {
        return Err(err!(Cancelled));
    }
    Ok(())
}

/// La demande vient de l'interface : des indices faux ne doivent pas faire paniquer le moteur.
fn check(request: &SubsetRequest) -> Result<()> {
    let columns = |table: usize, list: &[usize]| {
        !list.is_empty()
            && request
                .tables
                .get(table)
                .is_some_and(|t| list.iter().all(|c| *c < t.columns.len()))
    };
    let tables = (0..request.tables.len()).all(|i| columns(i, &request.tables[i].key));
    let relations = request.relations.iter().all(|r| {
        columns(r.table, &r.columns)
            && columns(r.ref_table, &r.ref_columns)
            && r.columns.len() == r.ref_columns.len()
    });
    if tables && relations && request.start < request.tables.len() {
        Ok(())
    } else {
        Err(err!(MissingParameter).subject("columns"))
    }
}

/* ── Parcours ────────────────────────────────────────────────────────────── */

/// Lignes à chercher dans une table, par les valeurs de certaines colonnes.
struct Step {
    table: usize,
    by: Vec<usize>,
    /// Vers les lignes liées (`true`), ou vers celles que d'autres désignent.
    down: bool,
    wanted: Vec<String>,
}

struct Walk<'a> {
    provider: Provider,
    request: &'a SubsetRequest,
    /// Lignes trouvées par table ; `true` : ses lignes liées sont cherchées aussi.
    found: Vec<HashMap<String, bool>>,
    /// Lignes trouvées par table en suivant les clés à rebours.
    linked: Vec<usize>,
    truncated: Vec<bool>,
    steps: Vec<Step>,
    /// Lignes désignées déjà demandées, par étape (table et colonnes).
    asked: HashMap<(usize, Vec<usize>), HashSet<String>>,
    total: usize,
    /// Par table, les lignes qui en désignent une autre de la même table.
    links: Vec<Vec<(String, String)>>,
    /// Lignes de départ en cours de lecture : choisies une à une, hors limite.
    starting: bool,
}

impl Walk<'_> {
    fn want(&mut self, table: usize, by: &[usize], down: bool, key: String) {
        if down {
            if self.truncated[table] {
                return;
            }
        } else {
            // Déjà trouvée par sa clé, ou déjà demandée.
            if self.request.tables[table].key == by && self.found[table].contains_key(&key) {
                return;
            }
            if !self
                .asked
                .entry((table, by.to_vec()))
                .or_default()
                .insert(key.clone())
            {
                return;
            }
        }
        match self
            .steps
            .iter_mut()
            .find(|s| s.table == table && s.down == down && s.by == by)
        {
            Some(step) => step.wanted.push(key),
            None => self.steps.push(Step {
                table,
                by: by.to_vec(),
                down,
                wanted: vec![key],
            }),
        }
    }

    /// Colonnes lues d'une table : sa clé, celles de ses clés étrangères, celles que d'autres
    /// tables désignent.
    fn columns(&self, table: usize) -> Vec<usize> {
        let mut columns = self.request.tables[table].key.clone();
        for r in &self.request.relations {
            if r.table == table {
                columns.extend(&r.columns);
            }
            if r.ref_table == table && r.down {
                columns.extend(&r.ref_columns);
            }
        }
        let mut seen = HashSet::new();
        columns.retain(|c| seen.insert(*c));
        columns
    }

    /// Une ligne lue ; `false` quand la table n'en veut plus.
    fn row(&mut self, table: usize, columns: &[usize], row: &Row, down: bool) -> bool {
        let request = self.request;
        let provider = self.provider;
        // Valeurs de `wanted`, écrites selon le type des colonnes auxquelles elles seront
        // comparées.
        let key_of = |wanted: &[usize], to: usize, by: &[usize]| {
            let values: Vec<&Value> = wanted
                .iter()
                .map(|c| {
                    let at = columns.iter().position(|x| x == c);
                    at.and_then(|at| row.get(at)).unwrap_or(&Value::Null)
                })
                .collect();
            tuple(provider, &described(&request.tables[to], by), &values)
        };
        let own = &request.tables[table].key;
        let Some(key) = key_of(own, table, own) else {
            return true;
        };
        let known = self.found[table].get(&key).copied();
        if known.is_some_and(|followed| followed || !down) {
            return true;
        }
        if known.is_none() {
            if down && !self.starting {
                if request
                    .max_rows
                    .is_some_and(|max| self.linked[table] >= max)
                {
                    self.truncated[table] = true;
                    return false;
                }
                self.linked[table] += 1;
            }
            self.total += 1;
        }
        self.found[table].insert(key.clone(), down);
        for r in &request.relations {
            if r.table == table && known.is_none() {
                if let Some(wanted) = key_of(&r.columns, r.ref_table, &r.ref_columns) {
                    if r.own_key(request) {
                        self.links[table].push((key.clone(), wanted.clone()));
                    }
                    self.want(r.ref_table, &r.ref_columns, false, wanted);
                }
            }
            if r.ref_table == table && r.down && down {
                if let Some(wanted) = key_of(&r.ref_columns, r.table, &r.columns) {
                    self.want(r.table, &r.columns, true, wanted);
                }
            }
        }
        true
    }
}

/// Envoie au fil de l'eau les lignes de plusieurs requêtes de mêmes colonnes ; s'arrête quand
/// plus personne n'écoute.
async fn read(
    source: &mut dyn Driver,
    queries: impl Iterator<Item = String> + Send,
    tx: Sender<ScanItem>,
) -> Result<()> {
    for sql in queries {
        if tx.is_closed() {
            break;
        }
        source.scan(&sql, tx.clone()).await?;
    }
    Ok(())
}

/// Parcourt les clés étrangères depuis les lignes de départ ; `progress` reçoit le nombre de
/// lignes trouvées. Rien n'est écrit.
pub async fn collect(
    source: &mut dyn Driver,
    request: &SubsetRequest,
    masker: Option<&Masker>,
    cancel: &AtomicBool,
    progress: &mut (dyn FnMut(usize) + Send),
) -> Result<(Subset, SubsetFound)> {
    check(request)?;
    let provider = source.provider();
    let count = request.tables.len();
    let mut walk = Walk {
        provider,
        request,
        found: vec![HashMap::new(); count],
        linked: vec![0; count],
        truncated: vec![false; count],
        steps: Vec::new(),
        asked: HashMap::new(),
        total: 0,
        links: vec![Vec::new(); count],
        starting: true,
    };
    // Lignes de départ : leurs clés d'abord, puis comme les autres.
    let start = &request.tables[request.start];
    let mut first = Vec::new();
    {
        let (tx, rx) = tokio::sync::mpsc::channel(2);
        let by = described(start, &start.key);
        let take = async {
            // Déplacé ici, donc fermé avec cette lecture : une annulation arrête aussi `scan`,
            // qui attendrait sinon une place dans le canal.
            let mut rx = rx;
            while let Some(item) = rx.recv().await {
                cancelled(cancel)?;
                if let ScanItem::Rows(rows) = item {
                    first.extend(rows.iter().filter_map(|row| {
                        let values: Vec<&Value> = row.iter().take(by.len()).collect();
                        tuple(provider, &by, &values)
                    }));
                }
            }
            Ok(())
        };
        let (scanned, taken) = tokio::join!(source.scan(&request.query, tx), take);
        taken.and(scanned)?;
    }
    if !first.is_empty() {
        walk.steps.push(Step {
            table: request.start,
            by: start.key.clone(),
            down: true,
            wanted: first,
        });
    }
    while let Some(at) = walk.steps.iter().position(|s| !s.wanted.is_empty()) {
        cancelled(cancel)?;
        let step = &mut walk.steps[at];
        let (table, by, down) = (step.table, step.by.clone(), step.down);
        let rest = step.wanted.len().saturating_sub(KEYS);
        let keys = step.wanted.split_off(rest);
        let columns = walk.columns(table);
        let sql = select(provider, &request.tables[table], &columns, &by, &keys);
        let (tx, rx) = tokio::sync::mpsc::channel(2);
        let mut full = false;
        let consume = async {
            // Fermé dès que la table n'en veut plus : la lecture s'arrête aussi.
            let mut rx = rx;
            while let Some(item) = rx.recv().await {
                cancelled(cancel)?;
                if let ScanItem::Rows(rows) = item {
                    for row in &rows {
                        if !walk.row(table, &columns, row, down) {
                            full = true;
                            return Ok(());
                        }
                    }
                    progress(walk.total);
                }
            }
            Ok(())
        };
        let (scanned, consumed) = tokio::join!(source.scan(&sql, tx), consume);
        consumed.and(scanned)?;
        if full {
            for step in walk.steps.iter_mut().filter(|s| s.table == table && s.down) {
                step.wanted.clear();
            }
        }
        // Les lignes de départ forment la première étape.
        walk.starting &= !walk.steps[0].wanted.is_empty();
        progress(walk.total);
    }
    let mut keys = Vec::with_capacity(count);
    let mut levels = Vec::with_capacity(count);
    let mut looped = Vec::with_capacity(count);
    for (rows, links) in walk.found.into_iter().zip(&walk.links) {
        let (sorted, starts, circle) = generations(rows.into_keys().collect(), links);
        keys.push(sorted);
        levels.push(starts);
        looped.push(circle);
    }
    let detected = detect(source, request, &keys, masker, cancel).await?;
    let found = SubsetFound {
        id: uuid::Uuid::new_v4().to_string(),
        rows: keys.iter().map(Vec::len).collect(),
        truncated: (0..count).filter(|i| walk.truncated[*i]).collect(),
        detected,
    };
    let subset = Subset {
        session_id: request.session_id.clone(),
        tables: request.tables.clone(),
        keys,
        levels,
        looped,
    };
    Ok((subset, found))
}

/// Données personnelles des lignes trouvées, reconnues à leur forme sur un échantillon ; la
/// forme seule est rendue, jamais une valeur. Une table illisible ainsi n'empêche rien.
async fn detect(
    source: &mut dyn Driver,
    request: &SubsetRequest,
    keys: &[Vec<String>],
    masker: Option<&Masker>,
    cancel: &AtomicBool,
) -> Result<Vec<Detected>> {
    let provider = source.provider();
    let mut out = Vec::new();
    for (i, table) in request.tables.iter().enumerate() {
        if keys[i].is_empty() {
            continue;
        }
        cancelled(cancel)?;
        let columns: Vec<usize> = (0..table.columns.len())
            .filter(|c| table.columns[*c].sample)
            .collect();
        let sample = &keys[i][..keys[i].len().min(SAMPLE)];
        let rows = if columns.is_empty() {
            Vec::new()
        } else {
            source
                .execute(
                    &select(provider, table, &columns, &table.key, sample),
                    SAMPLE,
                )
                .await?
                .rows
        };
        let mut metas = metas(table);
        if let Some(masker) = masker {
            // Lignes remises en face de toutes les colonnes de la table.
            let full: Vec<Row> = rows
                .iter()
                .map(|row| {
                    let mut out = vec![Value::Null; metas.len()];
                    for (c, v) in columns.iter().zip(row) {
                        out[*c] = v.clone();
                    }
                    out
                })
                .collect();
            for (c, method) in masker.plan(&metas, &full).into_iter().enumerate() {
                if method.is_some() {
                    metas[c].masked = true;
                    out.push(Detected {
                        table: i,
                        column: c,
                        shape: None,
                    });
                }
            }
        }
        for (at, column) in columns.iter().enumerate() {
            if metas[*column].masked {
                continue;
            }
            if let Some(shape) = value_shape(&rows, at) {
                out.push(Detected {
                    table: i,
                    column: *column,
                    shape: Some(shape),
                });
            }
        }
    }
    Ok(out)
}

fn metas(table: &SubsetTable) -> Vec<ColumnMeta> {
    table
        .columns
        .iter()
        .map(|c| ColumnMeta::new(&c.label, "", ValueKind::Text))
        .collect()
}

/* ── Écriture ────────────────────────────────────────────────────────────── */

/// Table à écrire, dans l'ordre d'insertion.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteTable {
    /// Rang de la table dans la demande de `collect`.
    pub index: usize,
    /// Table cible telle qu'elle s'écrit.
    pub table: String,
    pub columns: Vec<CopyColumn>,
    /// Une entrée par colonne de la source.
    pub fakes: Vec<FakeColumn>,
    #[serde(default)]
    pub identity: bool,
    /// Clés étrangères d'une boucle : colonnes laissées à NULL, remplies à la fin.
    #[serde(default)]
    pub deferred: Vec<Vec<usize>>,
    /// Clés étrangères vers la table elle-même : ses lignes sont rangées par générations, et
    /// seules celles qui se désignent en rond sont remplies à la fin.
    #[serde(default)]
    pub own: Vec<Vec<usize>>,
    /// Création de la table, avec ses index et ses clés étrangères.
    #[serde(default)]
    pub prepare: Vec<String>,
    /// Après les lignes : suite d'une numérotation.
    #[serde(default)]
    pub finish: Vec<String>,
    #[serde(default)]
    pub undo: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteRequest {
    /// Identifiant rendu par `collect`.
    pub subset: String,
    /// Session ouverte sur la connexion cible ; absente : un fichier.
    #[serde(default)]
    pub target_session: Option<String>,
    #[serde(default)]
    pub path: Option<PathBuf>,
    pub tables: Vec<WriteTable>,
    /// Lignes déjà dans la cible (même clé) laissées telles quelles.
    #[serde(default)]
    pub skip_existing: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SubsetWritten {
    /// Lignes écrites et lignes déjà là, par table de la demande d'écriture.
    pub rows: Vec<usize>,
    pub skipped: Vec<usize>,
    /// Colonnes remplacées d'office, parce que le masquage de la connexion les protège.
    pub protected: Vec<String>,
}

/// Destination : une session, ou un script en cours d'écriture.
pub enum Sink<'a> {
    Session(&'a mut dyn Driver),
    File(Provider, std::io::BufWriter<std::fs::File>),
}

impl Sink<'_> {
    fn provider(&self) -> Provider {
        match self {
            Sink::Session(driver) => driver.provider(),
            Sink::File(provider, _) => *provider,
        }
    }

    async fn run(&mut self, sql: &str) -> Result<()> {
        match self {
            Sink::Session(driver) => driver.execute(sql, 1).await.map(|_| ()),
            Sink::File(provider, file) => {
                let text = sql.trim_end();
                // Bloc PL/SQL : terminé par `/`, comme SQL*Plus l'attend.
                let block = *provider == Provider::Oracle && text.ends_with("END;");
                let end = if block { "\n/" } else { ";" };
                writeln!(file, "{text}{end}\n").map_err(|e| err!(Export).detail(e))
            }
        }
    }
}

/// État d'une écriture, partagé par ses tables.
struct Writer<'a> {
    subset: &'a Subset,
    masker: Option<&'a Masker>,
    anonymizer: Anonymizer,
    /// Domaines remplacés d'office (une clé masquée et tout ce qui la désigne).
    forced: HashSet<usize>,
    cancel: &'a AtomicBool,
    protected: Vec<String>,
    done: usize,
}

impl Writer<'_> {
    /// Colonnes que le masquage de la connexion protège et que rien ne remplace : remplacées
    /// d'office, avec toutes celles du même domaine.
    fn protect(&mut self, table: &SubsetTable, fakes: &mut [FakeColumn], rows: &[Row]) {
        let Some(masker) = self.masker else { return };
        let plan = masker.plan(&metas(table), rows);
        for (i, fake) in fakes.iter_mut().enumerate() {
            let hidden = plan.get(i).is_some_and(Option::is_some)
                || fake.domain.is_some_and(|d| self.forced.contains(&d));
            if hidden && fake.method.is_none() {
                fake.method = Some(fake.protective());
                self.forced.extend(fake.domain);
                let name = table.columns.get(i).map_or("", |c| c.label.as_str());
                self.protected.push(format!("{}.{name}", table.name));
            }
        }
    }

    fn replace(
        &mut self,
        fakes: &[FakeColumn],
        columns: impl Iterator<Item = usize>,
        row: &mut Row,
    ) {
        for (value, column) in row.iter_mut().zip(columns) {
            if let Some(fake) = fakes.get(column) {
                if let Some(method) = fake.method {
                    *value = self.anonymizer.replace(fake, method, value);
                }
            }
        }
    }
}

/// Clés déjà présentes dans la table cible, parmi celles données.
async fn existing(
    target: &mut dyn Driver,
    table: &str,
    key: &[(&str, CopyKind)],
    keys: &[String],
) -> Result<HashSet<String>> {
    let provider = target.provider();
    let names: Vec<&str> = key.iter().map(|(n, _)| *n).collect();
    let mut out = HashSet::new();
    for keys in keys.chunks(KEYS) {
        let sql = format!(
            "SELECT {} FROM {table} WHERE {}",
            names.join(", "),
            condition(provider, key, keys)
        );
        for row in target.execute(&sql, usize::MAX).await?.rows {
            let values: Vec<&Value> = row.iter().collect();
            out.extend(tuple(provider, key, &values).map(|k| normal(&k)));
        }
    }
    Ok(out)
}

/// Clé comparée d'une base à l'autre : `1.00` et `1` désignent la même ligne, et des espaces de
/// remplissage (CHAR) n'y changent rien.
fn normal(key: &str) -> String {
    let number = |k: &str| {
        k.contains('.')
            && k.bytes()
                .all(|b| b.is_ascii_digit() || b == b'.' || b == b'-')
    };
    if number(key) {
        return key.trim_end_matches('0').trim_end_matches('.').to_string();
    }
    match key.strip_suffix('\'') {
        Some(text) => format!("{}'", text.trim_end()),
        None => key.to_string(),
    }
}

/// Colonnes de la clé dans la table cible.
fn target_key<'a>(source: &SubsetTable, table: &'a WriteTable) -> Result<Vec<&'a CopyColumn>> {
    source
        .key
        .iter()
        .map(|k| {
            table
                .columns
                .iter()
                .find(|c| c.source == *k)
                .ok_or_else(|| err!(MissingParameter).subject(&source.columns[*k].label))
        })
        .collect()
}

/// Écrit le sous-ensemble ; `progress` reçoit le nombre de lignes traitées. Tout ou rien.
#[allow(clippy::too_many_arguments)]
pub async fn write(
    source: &mut dyn Driver,
    sink: &mut Sink<'_>,
    manual: bool,
    subset: &Subset,
    request: &WriteRequest,
    masker: Option<&Masker>,
    cancel: &AtomicBool,
    progress: &mut (dyn FnMut(usize) + Send),
) -> Result<SubsetWritten> {
    let valid = request.tables.iter().all(|t| {
        subset.tables.get(t.index).is_some_and(|s| {
            let count = s.columns.len();
            t.fakes.len() == count
                && t.columns.iter().all(|c| c.source < count)
                && t.deferred
                    .iter()
                    .chain(&t.own)
                    .flatten()
                    .all(|c| *c < count)
        }) && !t.columns.is_empty()
    });
    if !valid || request.tables.is_empty() {
        return Err(err!(MissingParameter).subject("columns"));
    }
    let provider = sink.provider();
    if provider == Provider::Salesforce {
        return Err(err!(Unsupported));
    }
    let mut writer = Writer {
        subset,
        masker,
        anonymizer: Anonymizer::new()?,
        forced: HashSet::new(),
        cancel,
        protected: Vec::new(),
        done: 0,
    };
    let mut tables = request.tables.clone();
    // Deux passes : un domaine protégé par une table lue plus loin l'est aussi dans les premières.
    for _ in 0..2 {
        for table in &mut tables {
            writer.protect(&subset.tables[table.index], &mut table.fakes, &[]);
        }
    }
    if let Sink::Session(target) = sink {
        if !manual {
            target.set_auto_commit(false).await?;
        }
    }
    let mut created = 0;
    let mut outcome = run(
        source,
        sink,
        &mut writer,
        &mut tables,
        request,
        progress,
        &mut created,
    )
    .await;
    if let Sink::Session(target) = sink {
        if outcome.is_ok() {
            if let Err(e) = target.commit().await {
                outcome = Err(e);
            }
        }
        if outcome.is_err() {
            let _ = target.rollback().await;
            for table in &tables {
                if table.identity && provider == Provider::SqlServer {
                    let _ = target
                        .execute(&identity_insert(&table.table, false), 1)
                        .await;
                }
            }
            if commits_ddl(provider) {
                for sql in tables[..created].iter().rev().flat_map(|t| &t.undo) {
                    let _ = target.execute(sql, 1).await;
                }
            }
        }
        if !manual {
            let _ = target.set_auto_commit(true).await;
        }
    }
    outcome
}

async fn run(
    source: &mut dyn Driver,
    sink: &mut Sink<'_>,
    writer: &mut Writer<'_>,
    tables: &mut [WriteTable],
    request: &WriteRequest,
    progress: &mut (dyn FnMut(usize) + Send),
    created: &mut usize,
) -> Result<SubsetWritten> {
    let provider = sink.provider();
    let file = matches!(sink, Sink::File(..));
    if file {
        match provider {
            Provider::SqlServer => sink.run("SET XACT_ABORT ON").await?,
            // `&` dans un texte : pas une variable de SQL*Plus.
            Provider::Oracle => {
                if let Sink::File(_, out) = sink {
                    writeln!(out, "SET DEFINE OFF\n").map_err(|e| err!(Export).detail(e))?;
                }
            }
            _ => {}
        }
        match provider {
            Provider::Oracle => {}
            Provider::SqlServer => sink.run("BEGIN TRANSACTION").await?,
            Provider::Mysql | Provider::Mariadb => sink.run("START TRANSACTION").await?,
            _ => sink.run("BEGIN").await?,
        }
    }
    // Tables créées d'abord : là où le DDL valide la transaction, aucune ligne n'est encore
    // écrite dans une table qui existait.
    for (i, table) in tables.iter().enumerate() {
        for sql in &table.prepare {
            cancelled(writer.cancel)?;
            sink.run(sql).await?;
            *created = i + 1;
        }
    }
    let mut rows = Vec::with_capacity(tables.len());
    let mut skipped = Vec::with_capacity(tables.len());
    let mut kept = Vec::with_capacity(tables.len());
    for table in tables.iter_mut() {
        let identity = table.identity && provider == Provider::SqlServer;
        if identity {
            sink.run(&identity_insert(&table.table, true)).await?;
        }
        let (count, present) =
            insert(source, sink, writer, table, request.skip_existing, progress).await?;
        if identity {
            sink.run(&identity_insert(&table.table, false)).await?;
        }
        rows.push(count);
        skipped.push(present.len());
        kept.push(present);
    }
    for (table, present) in tables.iter().zip(&kept) {
        for columns in &table.deferred {
            update(source, sink, writer, table, columns, present, false).await?;
        }
        if !writer.subset.looped[table.index].is_empty() {
            for columns in &table.own {
                update(source, sink, writer, table, columns, present, true).await?;
            }
        }
    }
    for sql in tables.iter().flat_map(|t| &t.finish) {
        cancelled(writer.cancel)?;
        sink.run(sql).await?;
    }
    if let Sink::File(_, out) = sink {
        let end = if provider == Provider::SqlServer {
            "COMMIT TRANSACTION"
        } else {
            "COMMIT"
        };
        writeln!(out, "{end};")
            .and_then(|()| out.flush())
            .map_err(|e| err!(Export).detail(e))?;
    }
    writer.protected.sort();
    writer.protected.dedup();
    Ok(SubsetWritten {
        rows,
        skipped,
        protected: std::mem::take(&mut writer.protected),
    })
}

/// Clé d'une ligne entière de la source.
fn source_key(provider: Provider, table: &SubsetTable, row: &Row) -> Option<String> {
    let values: Vec<&Value> = table
        .key
        .iter()
        .map(|c| row.get(*c).unwrap_or(&Value::Null))
        .collect();
    tuple(provider, &described(table, &table.key), &values)
}

/// Lignes d'une table, relues par lots de clés et écrites au fil de l'eau. Rend leur nombre, et
/// les clés de celles que la cible avait déjà.
async fn insert(
    source: &mut dyn Driver,
    sink: &mut Sink<'_>,
    writer: &mut Writer<'_>,
    table: &mut WriteTable,
    skip_existing: bool,
    progress: &mut (dyn FnMut(usize) + Send),
) -> Result<(usize, HashSet<String>)> {
    let subset = writer.subset;
    let from = &subset.tables[table.index];
    let keys = &subset.keys[table.index];
    let mut present = HashSet::new();
    let mut count = 0;
    if keys.is_empty() {
        return Ok((0, present));
    }
    let all: Vec<usize> = (0..from.columns.len()).collect();
    let reading = source.provider();
    let writing = sink.provider();
    let queries = subset
        .lots(table.index)
        .map(|keys| select(reading, from, &all, &from.key, keys));
    let looped = &subset.looped[table.index];
    let layered = subset.levels[table.index].len() > 1;
    let WriteTable {
        table: name,
        columns,
        fakes,
        identity,
        deferred,
        own,
        ..
    } = table;
    let nulls: HashSet<usize> = deferred.iter().flatten().copied().collect();
    let key: Vec<&CopyColumn> = columns
        .iter()
        .filter(|c| from.key.contains(&c.source))
        .collect();
    let described: Vec<(&str, CopyKind)> = key.iter().map(|c| (c.name.as_str(), c.kind)).collect();
    // Sans toute la clé dans la cible, rien ne dit qu'une ligne y est déjà.
    let skip = skip_existing && key.len() == from.key.len();
    let (tx, rx) = tokio::sync::mpsc::channel(2);
    let consume = async {
        let mut rx = rx;
        let mut batch = Batch::new(writing, name, columns, *identity);
        let mut first = true;
        while let Some(item) = rx.recv().await {
            cancelled(writer.cancel)?;
            let ScanItem::Rows(mut rows) = item else {
                // Lot suivant, peut-être d'une autre génération : la précédente doit être
                // écrite, certaines bases vérifient les clés ligne à ligne.
                if layered {
                    for sql in batch.take().0 {
                        sink.run(&sql).await?;
                    }
                }
                continue;
            };
            if std::mem::take(&mut first) {
                writer.protect(from, fakes, &rows);
            }
            for row in &mut rows {
                if !looped.is_empty()
                    && source_key(reading, from, row).is_some_and(|k| looped.contains(&k))
                {
                    for c in own.iter().flatten() {
                        if let Some(value) = row.get_mut(*c) {
                            *value = Value::Null;
                        }
                    }
                }
                writer.replace(fakes, 0..from.columns.len(), row);
                for c in &nulls {
                    if let Some(value) = row.get_mut(*c) {
                        *value = Value::Null;
                    }
                }
            }
            let read = rows.len();
            if let (true, Sink::Session(target)) = (skip, &mut *sink) {
                let own = |row: &Row| {
                    let values: Vec<&Value> = key
                        .iter()
                        .map(|c| row.get(c.source).unwrap_or(&Value::Null))
                        .collect();
                    tuple(writing, &described, &values)
                };
                let wanted: Vec<String> = rows.iter().filter_map(own).collect();
                let there = existing(&mut **target, name, &described, &wanted).await?;
                rows.retain(|row| own(row).is_none_or(|k| !there.contains(&normal(&k))));
                present.extend(there);
            }
            count += rows.len();
            for row in &rows {
                if batch.push(row, &[]) {
                    for sql in batch.take().0 {
                        cancelled(writer.cancel)?;
                        sink.run(&sql).await?;
                    }
                }
            }
            writer.done += read;
            progress(writer.done);
        }
        for sql in batch.take().0 {
            sink.run(&sql).await?;
        }
        cancelled(writer.cancel)
    };
    let (read, written) = tokio::join!(self::read(source, queries, tx), consume);
    // Écriture en échec : la lecture s'est arrêtée sans erreur.
    written.and(read).map_err(|mut e| {
        e.subject.get_or_insert_with(|| name.clone());
        e
    })?;
    Ok((count, present))
}

/// Remplit une clé étrangère laissée à NULL (boucle entre tables, ou ligne qui en désigne une
/// autre de la même table), une fois toutes les lignes écrites.
async fn update(
    source: &mut dyn Driver,
    sink: &mut Sink<'_>,
    writer: &mut Writer<'_>,
    table: &WriteTable,
    columns: &[usize],
    present: &HashSet<String>,
    looped: bool,
) -> Result<()> {
    let subset = writer.subset;
    let from = &subset.tables[table.index];
    let key = target_key(from, table)?;
    let described: Vec<(&str, CopyKind)> = key.iter().map(|c| (c.name.as_str(), c.kind)).collect();
    let set: Vec<&CopyColumn> = columns
        .iter()
        .filter_map(|c| table.columns.iter().find(|t| t.source == *c))
        .collect();
    if set.is_empty() {
        return Ok(());
    }
    let read: Vec<usize> = from.key.iter().chain(columns).copied().collect();
    let provider = sink.provider();
    let keys: Vec<String> = subset.keys[table.index]
        .iter()
        .filter(|k| !looped || subset.looped[table.index].contains(*k))
        .cloned()
        .collect();
    for keys in keys.chunks(KEYS) {
        cancelled(writer.cancel)?;
        let sql = select(source.provider(), from, &read, &from.key, keys);
        // Lignes qui reçoivent la même valeur : une seule instruction.
        let mut groups: Vec<(String, Vec<String>)> = Vec::new();
        let mut at: HashMap<String, usize> = HashMap::new();
        for mut row in source.execute(&sql, usize::MAX).await?.rows {
            writer.replace(&table.fakes, read.iter().copied(), &mut row);
            let value = |c: usize| {
                let at = read.iter().position(|r| *r == c);
                at.and_then(|at| row.get(at)).unwrap_or(&Value::Null)
            };
            let own: Vec<&Value> = from.key.iter().map(|k| value(*k)).collect();
            let Some(own) = tuple(provider, &described, &own) else {
                continue;
            };
            if present.contains(&normal(&own))
                || columns.iter().any(|c| matches!(value(*c), Value::Null))
            {
                continue;
            }
            let assign: Vec<String> = set
                .iter()
                .map(|c| {
                    format!(
                        "{} = {}",
                        c.name,
                        value_literal(provider, c, value(c.source))
                    )
                })
                .collect();
            let assign = assign.join(", ");
            let group = *at.entry(assign.clone()).or_insert_with(|| {
                groups.push((assign, Vec::new()));
                groups.len() - 1
            });
            groups[group].1.push(own);
        }
        for (assign, keys) in groups {
            sink.run(&format!(
                "UPDATE {} SET {assign} WHERE {}",
                table.table,
                condition(provider, &described, &keys)
            ))
            .await?;
        }
    }
    Ok(())
}

/// Écrit le sous-ensemble dans un script ; rien ne reste d'une écriture interrompue.
pub async fn write_file(
    source: &mut dyn Driver,
    subset: &Subset,
    request: &WriteRequest,
    masker: Option<&Masker>,
    cancel: &AtomicBool,
    progress: &mut (dyn FnMut(usize) + Send),
) -> Result<SubsetWritten> {
    let path = request
        .path
        .as_deref()
        .ok_or_else(|| err!(MissingParameter).subject("path"))?;
    let file = std::fs::File::create(path)
        .map_err(|e| err!(Export).subject(path.display().to_string()).detail(e))?;
    let mut sink = Sink::File(source.provider(), std::io::BufWriter::new(file));
    let outcome = write(
        source, &mut sink, true, subset, request, masker, cancel, progress,
    )
    .await;
    drop(sink);
    if outcome.is_err() {
        let _ = std::fs::remove_file(path);
    }
    outcome
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cles_et_conditions() {
        use CopyKind::*;
        let one = [("id", Number)];
        let two = [("a", Number), ("b", Text)];
        let values = [Value::Int(1), Value::Text("l'été".into())];
        let row: Vec<&Value> = values.iter().collect();
        assert_eq!(tuple(Provider::Oracle, &one, &row[..1]).unwrap(), "1");
        assert_eq!(tuple(Provider::Postgres, &one, &[&Value::Null]), None);
        for (provider, expected) in [
            (Provider::Oracle, "(a, b) IN ((1, 'l''été'))"),
            (Provider::Sqlite, "(a, b) IN (VALUES (1, 'l''été'))"),
            (Provider::SqlServer, "(a = 1 AND b = N'l''été')"),
        ] {
            let key = tuple(provider, &two, &row).unwrap();
            assert_eq!(condition(provider, &two, &[key]), expected);
        }
        // Colonne `varchar` : son index sert encore.
        let ascii = key_literal(Provider::SqlServer, Text, &Value::Text("FR".into()));
        assert_eq!(ascii, "'FR'");
        assert_eq!(normal("12.50"), "12.5");
        assert_eq!(normal("7.00"), "7");
        assert_eq!(normal("'FR  '"), "'FR'");
    }

    #[test]
    fn generations_d_une_table() {
        let keys = |list: &[&str]| list.iter().map(|k| k.to_string()).collect::<Vec<_>>();
        let link = |a: &str, b: &str| (a.to_string(), b.to_string());
        let (order, levels, looped) = generations(keys(&["10", "2", "1"]), &[]);
        assert_eq!(
            (order, levels.len(), looped.len()),
            (keys(&["1", "2", "10"]), 1, 0)
        );
        // 1 ← 9 ← 3, 5 seule ; 7 et 8 se désignent, 6 désigne 7, 4 se désigne elle-même.
        let links = [
            link("9", "1"),
            link("3", "9"),
            link("7", "8"),
            link("8", "7"),
            link("6", "7"),
            link("4", "4"),
        ];
        let (order, levels, looped) =
            generations(keys(&["1", "3", "4", "5", "6", "7", "8", "9"]), &links);
        assert_eq!(order, keys(&["1", "5", "9", "3", "4", "6", "7", "8"]));
        assert_eq!(levels, [0, 2, 3, 4]);
        assert_eq!(looped, keys(&["4", "6", "7", "8"]).into_iter().collect());
    }
}
