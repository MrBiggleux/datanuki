//! Plans d'exécution : un arbre commun à tous les pilotes (opération, objet, coût, lignes
//! estimées et réelles, temps), lu depuis le format de chaque base (JSON de PostgreSQL,
//! XML de SQL Server, lignes de PLAN_TABLE pour Oracle, EXPLAIN QUERY PLAN pour SQLite,
//! arbre ou JSON de MySQL et MariaDB, JSON de DuckDB, *Query Plan* de Salesforce),
//! puis analysé : part de chaque nœud dans le coût total et points d'attention (parcours
//! complets, nœuds les plus coûteux, estimations très éloignées de la réalité).

use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use serde_json::Value as Json;

use crate::{err, Result};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PlanFormat {
    Json,
    Xml,
    Text,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum WarningKind {
    /// Lecture complète d'une table (Seq Scan, TABLE ACCESS FULL, Table Scan, SCAN).
    FullScan,
    /// Nœud qui porte une grande part du coût (ou du temps) total.
    Hotspot,
    /// Lignes réelles très éloignées de l'estimation : statistiques à rafraîchir.
    Misestimate,
    /// Tri ou hachage écrit sur disque (mémoire de travail insuffisante).
    Spill,
    /// Requête non sélective (Salesforce : coût relatif au-delà du seuil de l'optimiseur).
    NonSelective,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanWarning {
    pub kind: WarningKind,
    /// Part (Hotspot, 0–1) ou facteur d'écart (Misestimate).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub value: Option<f64>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanNode {
    pub id: usize,
    /// Opération (« Seq Scan », « TABLE ACCESS FULL », « Clustered Index Seek »…).
    pub operation: String,
    /// Table ou index concerné.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub object: Option<String>,
    /// Conditions, prédicats, clés de tri ou de jointure.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub details: Vec<String>,
    /// Coût estimé du sous-arbre (unités propres à chaque base).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cost: Option<f64>,
    /// Lignes estimées (par exécution du nœud).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rows: Option<f64>,
    /// Lignes réelles (par exécution), avec ANALYZE.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub actual_rows: Option<f64>,
    /// Temps réel du sous-arbre, toutes exécutions comprises (ms), avec ANALYZE.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub actual_ms: Option<f64>,
    /// Nombre d'exécutions du nœud (boucle imbriquée…).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub loops: Option<f64>,
    /// Part propre du nœud dans le total (temps si connu, sinon coût), de 0 à 1.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub share: Option<f64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub warnings: Vec<PlanWarning>,
    /// Plan retenu par la base parmi des plans candidats (Salesforce).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub chosen: bool,
    /// Lectures du sous-arbre (plan réel) : en mémoire et sur disque.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub buffers: Option<PlanBuffers>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub children: Vec<PlanNode>,
}

/// Lectures d'un sous-arbre du plan réel, en blocs (ou pages) : ceux que la requête a demandés,
/// en mémoire ou non (PostgreSQL « hit + read », Oracle « buffer gets », SQL Server « logical
/// reads »), et ceux qu'il a fallu lire sur disque.
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanBuffers {
    pub logical: f64,
    pub physical: f64,
}

impl std::ops::Add for PlanBuffers {
    type Output = Self;
    fn add(self, other: Self) -> Self {
        Self {
            logical: self.logical + other.logical,
            physical: self.physical + other.physical,
        }
    }
}

/// Index manquant signalé par la base (SQL Server : `MissingIndexGroup` du plan).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MissingIndex {
    pub schema: String,
    pub table: String,
    /// Colonnes comparées par égalité.
    pub equality: Vec<String>,
    /// Colonnes comparées par inégalité (plage).
    pub inequality: Vec<String>,
    /// Colonnes à inclure (INCLUDE).
    pub include: Vec<String>,
    /// Gain estimé par la base (%).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub impact: Option<f64>,
}

/// Mesure d'une exécution (plan réel), au vocabulaire de la base. Unités, côté interface
/// (`lib/planStats.ts`) : lectures en blocs (pages), tailles en octets, durées en millisecondes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum StatKind {
    /// Blocs lus, en mémoire ou non (SQL Server « logical reads », PostgreSQL hit + read).
    LogicalReads,
    /// Oracle : lectures cohérentes (« consistent gets ») et de la version courante.
    ConsistentGets,
    CurrentGets,
    /// Blocs lus sur disque.
    PhysicalReads,
    /// SQL Server : pages lues d'avance, et pages de valeurs longues.
    ReadAhead,
    LobReads,
    /// Blocs modifiés, puis blocs temporaires lus et écrits (PostgreSQL).
    BlocksDirtied,
    TempRead,
    TempWritten,
    /// Journal produit (Oracle « redo size », PostgreSQL WAL).
    RedoSize,
    WalSize,
    /// Mémoire employée par les tris et hachages, mémoire accordée (SQL Server).
    WorkMemory,
    GrantedMemory,
    /// DuckDB : mémoire la plus haute du moteur, octets lus dans les fichiers.
    PeakMemory,
    BytesRead,
    /// Espace temporaire occupé sur disque.
    TempSpace,
    CpuTime,
    /// Temps passé à lire et écrire (PostgreSQL, `track_io_timing`).
    IoTime,
    /// Oracle : appels récursifs, tris en mémoire et sur disque.
    RecursiveCalls,
    SortsMemory,
    SortsDisk,
    /// Degré de parallélisme.
    Parallelism,
    /// MySQL, MariaDB : lignes lues à la suite, par un index, triées ; passes de fusion des
    /// tris, tables temporaires (dont celles sur disque).
    RowsScanned,
    RowsIndexed,
    RowsSorted,
    SortPasses,
    TempTables,
    TempDiskTables,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanStat {
    pub kind: StatKind,
    pub value: f64,
}

/// Mesures connues : les lectures toujours (zéro compris : tout était en mémoire), les autres
/// seulement si elles disent quelque chose.
fn stats(values: impl IntoIterator<Item = (StatKind, Option<f64>)>) -> Vec<PlanStat> {
    values
        .into_iter()
        .filter_map(|(kind, value)| {
            Some(PlanStat {
                kind,
                value: value?,
            })
        })
        .filter(|s| {
            s.value > 0.0
                || matches!(
                    s.kind,
                    StatKind::LogicalReads | StatKind::ConsistentGets | StatKind::PhysicalReads
                )
        })
        .collect()
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    pub root: PlanNode,
    /// Plan tel que la base l'a renvoyé (JSON, XML, texte), pour copie ou outil externe.
    pub raw: String,
    pub format: PlanFormat,
    /// Requête réellement exécutée (ANALYZE, plan réel) : temps et lignes réels connus.
    pub analyzed: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub planning_ms: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub execution_ms: Option<f64>,
    /// Index manquants signalés par la base (SQL Server).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub missing_indexes: Vec<MissingIndex>,
    /// Mesures de l'exécution (plan réel), dans l'ordre d'affichage.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub statistics: Vec<PlanStat>,
}

impl Plan {
    pub fn new(root: PlanNode, raw: String, format: PlanFormat, analyzed: bool) -> Self {
        let mut plan = Self {
            root,
            raw,
            format,
            analyzed,
            planning_ms: None,
            execution_ms: None,
            missing_indexes: Vec::new(),
            statistics: Vec::new(),
        };
        analyze(&mut plan);
        plan
    }
}

/* ── Analyse ─────────────────────────────────────────────────────────────── */

/// Seuil de part du total au-delà duquel un nœud est signalé comme point chaud.
const HOTSPOT_SHARE: f64 = 0.3;
/// Écart estimation / réalité au-delà duquel les statistiques sont suspectes.
const MISESTIMATE_FACTOR: f64 = 10.0;
/// En dessous, un parcours complet n'est pas signalé (petites tables de référence).
const FULL_SCAN_MIN_ROWS: f64 = 1000.0;

/// Numérote les nœuds, calcule leur part propre et les points d'attention.
pub fn analyze(plan: &mut Plan) {
    let mut next = 0;
    number(&mut plan.root, &mut next);
    let by_time = plan.root.actual_ms.is_some();
    let total = if by_time {
        plan.root.actual_ms
    } else {
        plan.root.cost
    };
    let several = next > 1;
    annotate(&mut plan.root, total.filter(|t| *t > 0.0), by_time, several);
}

fn number(node: &mut PlanNode, next: &mut usize) {
    node.id = *next;
    *next += 1;
    for child in &mut node.children {
        number(child, next);
    }
}

fn annotate(node: &mut PlanNode, total: Option<f64>, by_time: bool, several: bool) {
    let measure = |n: &PlanNode| if by_time { n.actual_ms } else { n.cost };
    if let (Some(total), Some(own)) = (total, measure(node)) {
        let children: f64 = node.children.iter().filter_map(measure).sum();
        let share = ((own - children).max(0.0) / total).min(1.0);
        node.share = Some(share);
        if several && share >= HOTSPOT_SHARE {
            node.warnings.push(PlanWarning {
                kind: WarningKind::Hotspot,
                value: Some(share),
            });
        }
    }
    if is_full_scan(&node.operation) {
        let rows = node.actual_rows.or(node.rows);
        if rows.is_none_or(|r| r >= FULL_SCAN_MIN_ROWS) {
            node.warnings.push(PlanWarning {
                kind: WarningKind::FullScan,
                value: None,
            });
        }
    }
    if let (Some(estimated), Some(actual)) = (node.rows, node.actual_rows) {
        let (low, high) = if estimated < actual {
            (estimated.max(1.0), actual)
        } else {
            (actual.max(1.0), estimated)
        };
        let factor = high / low;
        if factor >= MISESTIMATE_FACTOR && high >= 100.0 {
            node.warnings.push(PlanWarning {
                kind: WarningKind::Misestimate,
                value: Some(factor.round()),
            });
        }
    }
    for child in &mut node.children {
        annotate(child, total, by_time, several);
    }
}

fn is_full_scan(operation: &str) -> bool {
    let op = operation.to_ascii_lowercase();
    op == "seq scan"
        || op == "parallel seq scan"
        || op.starts_with("table access full")
        || op == "table scan"
        || op == "clustered index scan"
        || op == "scan"
        || (op.starts_with("scan ") && !op.contains("using") && !op.contains("subquery"))
}

/* ── PostgreSQL : EXPLAIN (FORMAT JSON) ──────────────────────────────────── */

pub fn parse_postgres(raw: &str) -> Result<Plan> {
    let json: Json = serde_json::from_str(raw).map_err(|e| err!(PlanParse).detail(e))?;
    let top = json
        .as_array()
        .and_then(|a| a.first())
        .ok_or_else(|| err!(PlanParse).detail("tableau JSON attendu"))?;
    let root = top
        .get("Plan")
        .ok_or_else(|| err!(PlanParse).detail("clé « Plan » absente"))?;
    let analyzed = root.get("Actual Total Time").is_some();
    let mut plan = Plan {
        root: pg_node(root),
        raw: serde_json::to_string_pretty(&json).unwrap_or_else(|_| raw.to_string()),
        format: PlanFormat::Json,
        analyzed,
        planning_ms: top.get("Planning Time").and_then(Json::as_f64),
        execution_ms: top.get("Execution Time").and_then(Json::as_f64),
        missing_indexes: Vec::new(),
        statistics: if analyzed {
            pg_statistics(top, root)
        } else {
            Vec::new()
        },
    };
    analyze(&mut plan);
    Ok(plan)
}

/// Mesures de l'exécution : compteurs de la racine (PostgreSQL les cumule sur le sous-arbre) et
/// mémoire de chaque tri et hachage.
fn pg_statistics(top: &Json, root: &Json) -> Vec<PlanStat> {
    fn walk(node: &Json, visit: &mut impl FnMut(&Json)) {
        visit(node);
        for child in node
            .get("Plans")
            .and_then(Json::as_array)
            .into_iter()
            .flatten()
        {
            walk(child, visit);
        }
    }
    let number = |key: &str| root.get(key).and_then(Json::as_f64);
    let sum = |keys: [&str; 2]| match (number(keys[0]), number(keys[1])) {
        (None, None) => None,
        (a, b) => Some(a.unwrap_or(0.0) + b.unwrap_or(0.0)),
    };
    let (mut memory, mut disk) = (0.0, 0.0);
    walk(root, &mut |node| {
        let kb = |key: &str| node.get(key).and_then(Json::as_f64).unwrap_or(0.0);
        if node.get("Sort Space Type").and_then(Json::as_str) == Some("Disk") {
            disk += kb("Sort Space Used");
        } else {
            memory += kb("Sort Space Used");
        }
        memory += kb("Peak Memory Usage");
        disk += kb("Disk Usage");
    });
    // « I/O Read Time » jusqu'à PostgreSQL 16, « Shared I/O Read Time » ensuite.
    let io = sum(["I/O Read Time", "I/O Write Time"])
        .or_else(|| sum(["Shared I/O Read Time", "Shared I/O Write Time"]));
    let workers = {
        let mut workers = 0.0;
        walk(top.get("Plan").unwrap_or(&Json::Null), &mut |node| {
            workers += node
                .get("Workers Launched")
                .and_then(Json::as_f64)
                .unwrap_or(0.0);
        });
        workers
    };
    stats([
        (
            StatKind::LogicalReads,
            sum(["Shared Hit Blocks", "Shared Read Blocks"]),
        ),
        (StatKind::PhysicalReads, number("Shared Read Blocks")),
        (StatKind::BlocksDirtied, number("Shared Dirtied Blocks")),
        (StatKind::TempRead, number("Temp Read Blocks")),
        (StatKind::TempWritten, number("Temp Written Blocks")),
        (StatKind::WorkMemory, Some(memory * 1024.0)),
        (StatKind::TempSpace, Some(disk * 1024.0)),
        (StatKind::WalSize, number("WAL Bytes")),
        (StatKind::IoTime, io),
        // Le processus principal compte avec ses aides.
        (
            StatKind::Parallelism,
            (workers > 0.0).then_some(workers + 1.0),
        ),
    ])
}

fn pg_node(node: &Json) -> PlanNode {
    let text = |key: &str| node.get(key).and_then(Json::as_str).map(str::to_string);
    let number = |key: &str| node.get(key).and_then(Json::as_f64);

    let mut operation = text("Node Type").unwrap_or_default();
    if let Some(strategy) = text("Strategy").filter(|s| s != "Plain") {
        operation = format!("{operation} ({strategy})");
    }
    if let Some(join) = text("Join Type").filter(|j| j != "Inner") {
        operation = format!("{operation} — {join}");
    }
    let relation = text("Relation Name").map(|r| match text("Schema") {
        Some(schema) => format!("{schema}.{r}"),
        None => r,
    });
    let object = match (relation, text("Index Name")) {
        (Some(r), Some(i)) => Some(format!("{r} · {i}")),
        (r, i) => r.or(i).or_else(|| text("CTE Name")),
    };

    let mut details = Vec::new();
    for key in [
        "Index Cond",
        "Recheck Cond",
        "Hash Cond",
        "Merge Cond",
        "Join Filter",
        "Filter",
    ] {
        if let Some(value) = text(key) {
            details.push(format!("{key}: {value}"));
        }
    }
    if let Some(keys) = node.get("Sort Key").and_then(Json::as_array) {
        let keys: Vec<_> = keys.iter().filter_map(Json::as_str).collect();
        details.push(format!("Sort Key: {}", keys.join(", ")));
    }
    if let Some(keys) = node.get("Group Key").and_then(Json::as_array) {
        let keys: Vec<_> = keys.iter().filter_map(Json::as_str).collect();
        details.push(format!("Group Key: {}", keys.join(", ")));
    }
    if let Some(removed) = number("Rows Removed by Filter").filter(|r| *r > 0.0) {
        details.push(format!("Rows Removed by Filter: {removed}"));
    }

    let loops = number("Actual Loops");
    let mut warnings = Vec::new();
    let spilled = text("Sort Space Type").is_some_and(|s| s == "Disk")
        || number("Hash Batches").is_some_and(|b| b > 1.0)
        || number("Disk Usage").is_some_and(|kb| kb > 0.0);
    if spilled {
        warnings.push(PlanWarning {
            kind: WarningKind::Spill,
            value: None,
        });
    }
    PlanNode {
        operation,
        object,
        details,
        cost: number("Total Cost"),
        rows: number("Plan Rows"),
        actual_rows: number("Actual Rows"),
        // Le temps de PostgreSQL est par exécution : multiplié par le nombre de boucles.
        actual_ms: number("Actual Total Time").map(|t| t * loops.unwrap_or(1.0)),
        loops,
        warnings,
        // BUFFERS : blocs partagés du sous-arbre (déjà cumulés par PostgreSQL).
        buffers: (node.get("Shared Hit Blocks").is_some()
            || node.get("Shared Read Blocks").is_some())
        .then(|| PlanBuffers {
            logical: number("Shared Hit Blocks").unwrap_or(0.0)
                + number("Shared Read Blocks").unwrap_or(0.0),
            physical: number("Shared Read Blocks").unwrap_or(0.0),
        }),
        children: node
            .get("Plans")
            .and_then(Json::as_array)
            .map(|plans| plans.iter().map(pg_node).collect())
            .unwrap_or_default(),
        ..PlanNode::default()
    }
}

/* ── SQL Server : SHOWPLAN_XML / STATISTICS XML ──────────────────────────── */

pub fn parse_sqlserver(raw: &str) -> Result<Plan> {
    let doc = roxmltree::Document::parse(raw).map_err(|e| err!(PlanParse).detail(e))?;
    let statement = doc
        .descendants()
        .find(|n| n.has_tag_name("StmtSimple"))
        .ok_or_else(|| err!(PlanParse).detail("élément « StmtSimple » absent"))?;
    let query_plan = statement
        .descendants()
        .find(|n| n.has_tag_name("QueryPlan"));
    let first_op = query_plan.and_then(|qp| qp.children().find(|n| n.has_tag_name("RelOp")));

    let statement_cost = statement
        .attribute("StatementSubTreeCost")
        .and_then(|c| c.parse().ok());
    let mut root = PlanNode {
        operation: statement
            .attribute("StatementType")
            .unwrap_or("STATEMENT")
            .to_string(),
        cost: statement_cost,
        rows: statement
            .attribute("StatementEstRows")
            .and_then(|r| r.parse().ok()),
        ..PlanNode::default()
    };
    if let Some(op) = first_op {
        let child = ss_node(op);
        root.actual_ms = child.actual_ms;
        root.actual_rows = child.actual_rows;
        root.children.push(child);
    }
    if let Some(qp) = query_plan {
        for warning in qp.children().filter(|n| n.has_tag_name("Warnings")) {
            for w in warning.children().filter(|n| n.is_element()) {
                root.details
                    .push(format!("Warning: {}", w.tag_name().name()));
            }
        }
        if let Some(missing) = qp
            .descendants()
            .find(|n| n.has_tag_name("MissingIndexGroup"))
        {
            let impact = missing.attribute("Impact").unwrap_or("?");
            root.details
                .push(format!("Missing index (impact {impact} %)"));
        }
    }
    let analyzed = root.actual_rows.is_some();
    accumulate_buffers(&mut root);
    let mut plan = Plan::new(root, raw.to_string(), PlanFormat::Xml, analyzed);
    if let Some(qp) = query_plan {
        plan.missing_indexes = ss_missing_indexes(qp);
        plan.planning_ms = qp.attribute("CompileTime").and_then(|v| v.parse().ok());
        if analyzed {
            plan.statistics = ss_statistics(qp);
            plan.execution_ms = ss_attribute(qp, "QueryTimeStats", "ElapsedTime");
        }
    }
    Ok(plan)
}

/// Attribut numérique d'un élément enfant direct du plan.
fn ss_attribute(query_plan: roxmltree::Node, element: &str, name: &str) -> Option<f64> {
    query_plan
        .children()
        .find(|n| n.has_tag_name(element))
        .and_then(|n| n.attribute(name))
        .and_then(|v| v.parse().ok())
}

/// Mesures de l'exécution, celles de STATISTICS IO et TIME : lectures de tous les opérateurs
/// (SQL Server 2016 SP1 et suivants ; absentes avant), mémoire accordée et employée, processeur.
fn ss_statistics(query_plan: roxmltree::Node) -> Vec<PlanStat> {
    let sum = |name: &str| {
        query_plan
            .descendants()
            .filter(|n| n.has_tag_name("RunTimeCountersPerThread"))
            .filter_map(|n| n.attribute(name)?.parse::<f64>().ok())
            .reduce(|a, b| a + b)
    };
    let memory =
        |name: &str| ss_attribute(query_plan, "MemoryGrantInfo", name).map(|kb| kb * 1024.0);
    stats([
        (StatKind::LogicalReads, sum("ActualLogicalReads")),
        (StatKind::PhysicalReads, sum("ActualPhysicalReads")),
        (StatKind::ReadAhead, sum("ActualReadAheads")),
        (StatKind::LobReads, sum("ActualLobLogicalReads")),
        (StatKind::WorkMemory, memory("MaxUsedMemory")),
        (StatKind::GrantedMemory, memory("GrantedMemory")),
        (
            StatKind::CpuTime,
            ss_attribute(query_plan, "QueryTimeStats", "CpuTime"),
        ),
        (
            StatKind::Parallelism,
            query_plan
                .attribute("DegreeOfParallelism")
                .and_then(|v| v.parse().ok())
                .filter(|degree| *degree > 1.0),
        ),
    ])
}

fn ss_node(op: roxmltree::Node) -> PlanNode {
    let attr = |name: &str| op.attribute(name).map(str::to_string);
    let number = |name: &str| op.attribute(name).and_then(|v| v.parse::<f64>().ok());
    let physical = attr("PhysicalOp").unwrap_or_default();
    let logical = attr("LogicalOp").unwrap_or_default();
    let operation = if logical.is_empty() || logical == physical {
        physical
    } else {
        format!("{physical} ({logical})")
    };

    // L'élément propre à l'opérateur (IndexScan, NestedLoops…) est le premier enfant
    // qui n'est pas un élément commun.
    let common = [
        "OutputList",
        "RunTimeInformation",
        "Warnings",
        "MemoryFractions",
        "RunTimePartitionSummary",
        "InternalInfo",
    ];
    let specific = op
        .children()
        .find(|n| n.is_element() && !common.contains(&n.tag_name().name()));

    let mut object = None;
    let mut details = Vec::new();
    let mut children = Vec::new();
    if let Some(specific) = specific {
        if let Some(obj) = specific.children().find(|n| n.has_tag_name("Object")) {
            let part = |name| obj.attribute(name).map(|v| v.trim_matches(['[', ']']));
            let table = [part("Schema"), part("Table")]
                .into_iter()
                .flatten()
                .collect::<Vec<_>>()
                .join(".");
            object = Some(match part("Index") {
                Some(index) => format!("{table} · {index}"),
                None => table,
            });
        }
        for predicate in specific.children().filter(|n| {
            n.is_element()
                && matches!(
                    n.tag_name().name(),
                    "Predicate" | "SeekPredicates" | "Residual" | "ProbeResidual"
                )
        }) {
            if let Some(text) = predicate
                .descendants()
                .find_map(|n| n.attribute("ScalarString"))
            {
                details.push(format!("{}: {text}", predicate.tag_name().name()));
            }
        }
        children = specific
            .descendants()
            .filter(|n| n.has_tag_name("RelOp"))
            .filter(|n| {
                // Seulement les opérateurs enfants directs (pas les petits-enfants).
                n.ancestors()
                    .skip(1)
                    .find(|a| a.has_tag_name("RelOp"))
                    .is_some_and(|a| a == op)
            })
            .map(ss_node)
            .collect();
    }

    let mut warnings = Vec::new();
    if op.children().any(|n| {
        n.has_tag_name("Warnings") && n.children().any(|w| w.tag_name().name().contains("Spill"))
    }) {
        warnings.push(PlanWarning {
            kind: WarningKind::Spill,
            value: None,
        });
    }

    // Plan réel : lignes et temps cumulés sur les fils d'exécution.
    let runtime: Vec<_> = op
        .children()
        .filter(|n| n.has_tag_name("RunTimeInformation"))
        .flat_map(|n| {
            n.children()
                .filter(|c| c.has_tag_name("RunTimeCountersPerThread"))
        })
        .collect();
    let sum = |name: &str| -> Option<f64> {
        let values: Vec<f64> = runtime
            .iter()
            .filter_map(|n| n.attribute(name).and_then(|v| v.parse().ok()))
            .collect();
        (!values.is_empty()).then(|| values.iter().sum())
    };
    let max = |name: &str| -> Option<f64> {
        runtime
            .iter()
            .filter_map(|n| n.attribute(name).and_then(|v| v.parse::<f64>().ok()))
            .reduce(f64::max)
    };
    let executions = sum("ActualExecutions");
    let actual_rows = sum("ActualRows").map(|rows| rows / executions.unwrap_or(1.0).max(1.0));

    PlanNode {
        operation,
        object,
        details,
        cost: number("EstimatedTotalSubtreeCost"),
        rows: number("EstimateRows"),
        actual_rows,
        actual_ms: max("ActualElapsedms"),
        loops: executions,
        warnings,
        // Lectures propres à l'opérateur, cumulées ensuite avec celles de ses enfants.
        buffers: sum("ActualLogicalReads").map(|logical| PlanBuffers {
            logical,
            physical: sum("ActualPhysicalReads").unwrap_or(0.0)
                + sum("ActualReadAheads").unwrap_or(0.0),
        }),
        children,
        ..PlanNode::default()
    }
}

/// Lectures d'un sous-arbre : celles du nœud et de ses descendants (SQL Server donne celles de
/// chaque opérateur seul).
fn accumulate_buffers(node: &mut PlanNode) -> Option<PlanBuffers> {
    let mut total = node.buffers;
    for child in &mut node.children {
        if let Some(b) = accumulate_buffers(child) {
            total = Some(total.unwrap_or_default() + b);
        }
    }
    node.buffers = total;
    total
}

/// Nom SQL Server sans crochets (`[dbo]` → `dbo`).
fn unbracket(name: &str) -> String {
    name.trim()
        .strip_prefix('[')
        .and_then(|n| n.strip_suffix(']'))
        .unwrap_or(name.trim())
        .replace("]]", "]")
}

/// Index manquants d'un plan SQL Server (`MissingIndexGroup` › `MissingIndex` › `ColumnGroup`).
fn ss_missing_indexes(query_plan: roxmltree::Node) -> Vec<MissingIndex> {
    let mut out = Vec::new();
    for group in query_plan
        .descendants()
        .filter(|n| n.has_tag_name("MissingIndexGroup"))
    {
        let impact = group.attribute("Impact").and_then(|v| v.parse().ok());
        for index in group.children().filter(|n| n.has_tag_name("MissingIndex")) {
            let mut missing = MissingIndex {
                schema: index.attribute("Schema").map(unbracket).unwrap_or_default(),
                table: index.attribute("Table").map(unbracket).unwrap_or_default(),
                impact,
                ..MissingIndex::default()
            };
            for columns in index.children().filter(|n| n.has_tag_name("ColumnGroup")) {
                let names: Vec<String> = columns
                    .children()
                    .filter(|n| n.has_tag_name("Column"))
                    .filter_map(|c| c.attribute("Name").map(unbracket))
                    .collect();
                match columns.attribute("Usage") {
                    Some("EQUALITY") => missing.equality.extend(names),
                    Some("INEQUALITY") => missing.inequality.extend(names),
                    Some("INCLUDE") => missing.include.extend(names),
                    _ => {}
                }
            }
            if !missing.table.is_empty() {
                out.push(missing);
            }
        }
    }
    out
}

/* ── Oracle : PLAN_TABLE ─────────────────────────────────────────────────── */

/// Ligne de PLAN_TABLE (EXPLAIN PLAN FOR …).
#[derive(Debug, Clone, Default)]
pub struct OraclePlanRow {
    pub id: i64,
    pub parent_id: Option<i64>,
    pub operation: String,
    pub options: Option<String>,
    pub object_owner: Option<String>,
    pub object_name: Option<String>,
    pub cost: Option<f64>,
    pub cardinality: Option<f64>,
    pub access_predicates: Option<String>,
    pub filter_predicates: Option<String>,
    /// Plan réel (V$SQL_PLAN_STATISTICS_ALL, dernière exécution) : exécutions du nœud.
    pub starts: Option<f64>,
    /// Lignes produites, toutes exécutions comprises.
    pub output_rows: Option<f64>,
    /// Temps du sous-arbre (microsecondes).
    pub elapsed_us: Option<f64>,
    /// Lectures logiques (consistent + current gets) et physiques du sous-arbre.
    pub buffer_gets: Option<f64>,
    pub disk_reads: Option<f64>,
    /// Mémoire du tri ou du hachage et espace temporaire occupé (octets).
    pub memory_used: Option<f64>,
    pub temp_space: Option<f64>,
}

/// Compteurs de la session relevés avant et après la requête (V$MYSTAT), par nom Oracle.
pub const ORACLE_COUNTERS: [(&str, StatKind); 8] = [
    ("consistent gets", StatKind::ConsistentGets),
    ("db block gets", StatKind::CurrentGets),
    ("physical reads", StatKind::PhysicalReads),
    ("redo size", StatKind::RedoSize),
    ("recursive calls", StatKind::RecursiveCalls),
    ("sorts (memory)", StatKind::SortsMemory),
    ("sorts (disk)", StatKind::SortsDisk),
    ("CPU used by this session", StatKind::CpuTime),
];

/// Mesures d'une exécution Oracle, comme l'autotrace : écart des compteurs de la session, puis
/// mémoire et espace temporaire des opérations.
pub fn oracle_statistics(
    before: &HashMap<String, f64>,
    after: &HashMap<String, f64>,
    rows: &[OraclePlanRow],
) -> Vec<PlanStat> {
    let total =
        |value: fn(&OraclePlanRow) -> Option<f64>| rows.iter().filter_map(value).sum::<f64>();
    let delta = |name: &str| Some(after.get(name)? - before.get(name)?);
    stats(
        ORACLE_COUNTERS
            .iter()
            .map(|(name, kind)| match kind {
                // Compté en centièmes de seconde.
                StatKind::CpuTime => (*kind, delta(name).map(|cs| cs * 10.0)),
                _ => (*kind, delta(name)),
            })
            .chain([
                (StatKind::WorkMemory, Some(total(|r| r.memory_used))),
                (StatKind::TempSpace, Some(total(|r| r.temp_space))),
            ]),
    )
}

/// Compteurs de session de MySQL et MariaDB (SHOW SESSION STATUS) et mesure à laquelle chacun
/// s'ajoute.
pub const MYSQL_COUNTERS: [(&str, StatKind); 11] = [
    ("Handler_read_rnd_next", StatKind::RowsScanned),
    ("Handler_read_first", StatKind::RowsIndexed),
    ("Handler_read_last", StatKind::RowsIndexed),
    ("Handler_read_key", StatKind::RowsIndexed),
    ("Handler_read_next", StatKind::RowsIndexed),
    ("Handler_read_prev", StatKind::RowsIndexed),
    ("Sort_rows", StatKind::RowsSorted),
    ("Sort_merge_passes", StatKind::SortPasses),
    ("Created_tmp_tables", StatKind::TempTables),
    ("Created_tmp_disk_tables", StatKind::TempDiskTables),
    ("Handler_read_rnd", StatKind::RowsIndexed),
];

/// Écart des compteurs de session de MySQL et MariaDB, par mesure.
pub fn mysql_statistics(
    before: &HashMap<String, f64>,
    after: &HashMap<String, f64>,
) -> Vec<PlanStat> {
    let mut out: Vec<(StatKind, Option<f64>)> = Vec::new();
    for (name, kind) in MYSQL_COUNTERS {
        let (Some(a), Some(b)) = (before.get(name), after.get(name)) else {
            continue;
        };
        match out.iter_mut().find(|(k, _)| *k == kind) {
            Some((_, value)) => *value = value.map(|v| v + b - a),
            None => out.push((kind, Some(b - a))),
        }
    }
    stats(out)
}

pub fn from_oracle_rows(rows: &[OraclePlanRow], raw: String) -> Result<Plan> {
    fn build(rows: &[OraclePlanRow], row: &OraclePlanRow) -> PlanNode {
        let operation = match &row.options {
            Some(options) => format!("{} {}", row.operation, options),
            None => row.operation.clone(),
        };
        let object = row
            .object_name
            .as_ref()
            .map(|name| match &row.object_owner {
                Some(owner) => format!("{owner}.{name}"),
                None => name.clone(),
            });
        let mut details = Vec::new();
        if let Some(access) = &row.access_predicates {
            details.push(format!("Access: {access}"));
        }
        if let Some(filter) = &row.filter_predicates {
            details.push(format!("Filter: {filter}"));
        }
        let mut warnings = Vec::new();
        if row.temp_space.is_some_and(|bytes| bytes > 0.0) {
            warnings.push(PlanWarning {
                kind: WarningKind::Spill,
                value: None,
            });
        }
        // Plan réel : lignes par exécution, comme les autres bases (estimation comparable).
        let starts = row.starts.filter(|s| *s > 0.0);
        PlanNode {
            operation,
            object,
            details,
            cost: row.cost,
            rows: row.cardinality,
            actual_rows: row.output_rows.map(|r| r / starts.unwrap_or(1.0)),
            actual_ms: row.elapsed_us.map(|us| us / 1000.0),
            loops: starts,
            buffers: row.buffer_gets.map(|logical| PlanBuffers {
                logical,
                physical: row.disk_reads.unwrap_or(0.0),
            }),
            warnings,
            children: rows
                .iter()
                .filter(|r| r.parent_id == Some(row.id))
                .map(|r| build(rows, r))
                .collect(),
            ..PlanNode::default()
        }
    }
    let root = rows
        .iter()
        .find(|r| r.parent_id.is_none())
        .ok_or_else(|| err!(PlanParse).detail("PLAN_TABLE vide"))?;
    let analyzed = rows.iter().any(|r| r.output_rows.is_some());
    let mut plan = Plan::new(build(rows, root), raw, PlanFormat::Text, analyzed);
    if analyzed {
        plan.execution_ms = plan.root.actual_ms;
    }
    Ok(plan)
}

/* ── SQLite : EXPLAIN QUERY PLAN ─────────────────────────────────────────── */

/// Lignes (id, parent, détail) d'EXPLAIN QUERY PLAN.
pub fn from_sqlite_rows(rows: &[(i64, i64, String)]) -> Plan {
    fn build(rows: &[(i64, i64, String)], id: i64, detail: &str) -> PlanNode {
        let (operation, object) = split_sqlite(detail);
        PlanNode {
            operation,
            object,
            children: rows
                .iter()
                .filter(|(_, parent, _)| *parent == id)
                .map(|(child, _, d)| build(rows, *child, d))
                .collect(),
            ..PlanNode::default()
        }
    }
    let raw = rows
        .iter()
        .map(|(id, parent, detail)| format!("{id}|{parent}|{detail}"))
        .collect::<Vec<_>>()
        .join("\n");
    let root = PlanNode {
        operation: "QUERY PLAN".into(),
        children: rows
            .iter()
            .filter(|(_, parent, _)| *parent == 0)
            .map(|(id, _, detail)| build(rows, *id, detail))
            .collect(),
        ..PlanNode::default()
    };
    Plan::new(root, raw, PlanFormat::Text, false)
}

/// « SEARCH orders USING INDEX idx_orders_customer (customer_id=?) » →
/// (« SEARCH USING INDEX (customer_id=?) », « orders · idx_orders_customer »).
fn split_sqlite(detail: &str) -> (String, Option<String>) {
    let mut words = detail.split_whitespace();
    let verb = words.next().unwrap_or_default();
    if !matches!(verb, "SCAN" | "SEARCH") {
        return (detail.to_string(), None);
    }
    let rest: Vec<&str> = words.collect();
    let Some(table) = rest.first() else {
        return (detail.to_string(), None);
    };
    if *table == "TABLE" || *table == "SUBQUERY" || *table == "CONSTANT" {
        return (detail.to_string(), None);
    }
    let tail = rest[1..].join(" ");
    let mut object = table.to_string();
    let mut operation = verb.to_string();
    if let Some(index_pos) = rest.iter().position(|w| *w == "INDEX") {
        if let Some(index) = rest.get(index_pos + 1) {
            object = format!("{table} · {index}");
            let before = rest[1..index_pos].join(" ");
            let after = rest[index_pos + 2..].join(" ");
            operation = [verb, &before, "INDEX", &after]
                .iter()
                .filter(|s| !s.is_empty())
                .copied()
                .collect::<Vec<_>>()
                .join(" ");
        }
    } else if !tail.is_empty() {
        operation = format!("{verb} {tail}");
    }
    (operation, Some(object))
}

/* ── MySQL : EXPLAIN FORMAT=TREE et EXPLAIN ANALYZE ──────────────────────── */

/// Arbre de MySQL 8 : une ligne par nœud, indentée de 4 espaces par niveau.
/// « -> Index lookup on o using idx (customer_id=c.id)  (cost=0.31 rows=1)
///      (actual time=0.014..0.014 rows=1 loops=9) »
pub fn parse_mysql_tree(raw: &str, analyzed: bool) -> Result<Plan> {
    let mut stack: Vec<(usize, PlanNode)> = Vec::new();
    let mut roots: Vec<PlanNode> = Vec::new();
    let attach =
        |node: PlanNode, stack: &mut Vec<(usize, PlanNode)>, roots: &mut Vec<PlanNode>| match stack
            .last_mut()
        {
            Some((_, parent)) => parent.children.push(node),
            None => roots.push(node),
        };
    for line in raw.lines() {
        let Some(arrow) = line.find("-> ") else {
            continue;
        };
        let depth = arrow / 4;
        while stack.last().is_some_and(|(d, _)| *d >= depth) {
            let (_, node) = stack.pop().expect("nœud");
            attach(node, &mut stack, &mut roots);
        }
        stack.push((depth, mysql_tree_node(&line[arrow + 3..])));
    }
    while let Some((_, node)) = stack.pop() {
        attach(node, &mut stack, &mut roots);
    }
    let root = match roots.len() {
        0 => return Err(err!(PlanParse).detail("plan vide")),
        1 => roots.remove(0),
        _ => PlanNode {
            operation: "QUERY PLAN".into(),
            children: roots,
            ..PlanNode::default()
        },
    };
    Ok(Plan::new(root, raw.to_string(), PlanFormat::Text, analyzed))
}

fn mysql_tree_node(text: &str) -> PlanNode {
    let mut node = PlanNode::default();
    let mut description = text.trim_end();
    // Mesures en fin de ligne : « (cost=… rows=…) », « (actual time=a..b rows=… loops=…) ».
    while let Some(open) = description.rfind(" (") {
        let measures = &description[open + 2..];
        if !measures.ends_with(')')
            || !(measures.starts_with("cost=")
                || measures.starts_with("actual")
                || measures.starts_with("never executed")
                || measures.starts_with("rows="))
        {
            break;
        }
        for pair in measures.trim_end_matches(')').split_whitespace() {
            let Some((key, value)) = pair.split_once('=') else {
                continue;
            };
            let number = |v: &str| v.parse::<f64>().ok();
            match key {
                "cost" => node.cost = number(value.rsplit("..").next().unwrap_or(value)),
                "rows" if measures.starts_with("actual") => node.actual_rows = number(value),
                "rows" => node.rows = number(value),
                "loops" => node.loops = number(value),
                "time" => node.actual_ms = number(value.rsplit("..").next().unwrap_or(value)),
                _ => {}
            }
        }
        description = description[..open].trim_end();
    }
    // Temps moyen par exécution : total = temps × exécutions.
    if let (Some(ms), Some(loops)) = (node.actual_ms, node.loops) {
        node.actual_ms = Some(ms * loops);
    }
    let (operation, object, detail) = split_mysql(description);
    node.operation = operation;
    node.object = object;
    node.details = detail.into_iter().collect();
    node
}

/// « Table scan on c » → (« Table scan », c) ; « Filter: (x > 1) » → (« Filter », —, x > 1) ;
/// « Index lookup on o using idx (a=b) » → (« Index lookup », « o · idx », a=b).
fn split_mysql(text: &str) -> (String, Option<String>, Option<String>) {
    if let Some((operation, detail)) = text.split_once(": ") {
        return (operation.to_string(), None, Some(detail.to_string()));
    }
    let (head, condition) = match text.find(" (") {
        Some(open) if text.ends_with(')') => (
            &text[..open],
            Some(text[open + 2..text.len() - 1].to_string()),
        ),
        _ => (text, None),
    };
    let Some((operation, target)) = head.split_once(" on ") else {
        return (head.to_string(), None, condition);
    };
    let object = match target.split_once(" using ") {
        Some((table, index)) => format!("{table} · {index}"),
        None => target.to_string(),
    };
    (operation.to_string(), Some(object), condition)
}

/* ── MySQL et MariaDB : EXPLAIN FORMAT=JSON, ANALYZE FORMAT=JSON ─────────── */

/// Plan JSON de MySQL (coûts) ou de MariaDB (`r_rows`, `r_total_time_ms` avec ANALYZE).
pub fn parse_mysql_json(raw: &str, analyzed: bool) -> Result<Plan> {
    let json: Json = serde_json::from_str(raw).map_err(|e| err!(PlanParse).detail(e))?;
    let mut roots = mysql_json_nodes("", &json);
    let root = match roots.len() {
        0 => return Err(err!(PlanParse).detail("plan vide")),
        1 => roots.remove(0),
        _ => PlanNode {
            operation: "QUERY PLAN".into(),
            children: roots,
            ..PlanNode::default()
        },
    };
    Ok(Plan::new(root, raw.to_string(), PlanFormat::Json, analyzed))
}

/// Libellé des nœuds intermédiaires du plan JSON.
fn mysql_json_label(key: &str) -> Option<&'static str> {
    Some(match key {
        "query_block" => "Query block",
        "nested_loop" => "Nested loop",
        "ordering_operation" => "Ordering",
        "grouping_operation" => "Group",
        "duplicates_removal" => "Distinct",
        "filesort" => "Sort",
        "temporary_table" => "Temporary table",
        "read_sorted_file" => "Read sorted file",
        "union_result" => "Union",
        "materialized_from_subquery" | "materialized" => "Materialized subquery",
        "attached_subqueries" | "subqueries" | "subquery" => "Subquery",
        "block-nl-join" => "Block nested loop",
        "window_functions_computation" => "Window",
        "buffer_result" => "Buffer",
        _ => return None,
    })
}

fn mysql_json_nodes(key: &str, value: &Json) -> Vec<PlanNode> {
    match value {
        Json::Array(items) => items
            .iter()
            .flat_map(|item| mysql_json_nodes(key, item))
            .collect(),
        Json::Object(map) if key == "table" => vec![mysql_json_table(map)],
        Json::Object(map) => {
            let children: Vec<PlanNode> = map
                .iter()
                .filter(|(k, _)| {
                    *k == "table" || mysql_json_label(k).is_some() || k.ends_with("specifications")
                })
                .flat_map(|(k, v)| mysql_json_nodes(k, v))
                .collect();
            match mysql_json_label(key) {
                // Simple liste d'éléments (nested_loop) : ses enfants directement.
                Some(_) if key == "nested_loop" && children.len() == 1 => children,
                Some(label) => {
                    let number = |k: &str| map.get(k).and_then(json_number);
                    let mut node = PlanNode {
                        operation: match (key, map.get("select_id")) {
                            ("query_block", Some(id)) => format!("{label} #{id}"),
                            ("ordering_operation", _)
                                if map.get("using_filesort") == Some(&Json::Bool(true)) =>
                            {
                                "Sort".into()
                            }
                            _ => label.into(),
                        },
                        cost: map
                            .get("cost_info")
                            .and_then(|c| c.get("query_cost").or_else(|| c.get("sort_cost")))
                            .and_then(json_number)
                            .or_else(|| number("cost")),
                        actual_ms: number("r_total_time_ms"),
                        loops: number("r_loops"),
                        children,
                        ..PlanNode::default()
                    };
                    for detail in ["sort_key", "attached_condition"] {
                        if let Some(text) = map.get(detail).and_then(Json::as_str) {
                            node.details.push(text.to_string());
                        }
                    }
                    vec![node]
                }
                // Clé sans nœud propre (racine, « query_specifications »…) : transparente.
                None => children,
            }
        }
        _ => Vec::new(),
    }
}

fn mysql_json_table(map: &serde_json::Map<String, Json>) -> PlanNode {
    let text = |k: &str| map.get(k).and_then(Json::as_str);
    let number = |k: &str| map.get(k).and_then(json_number);
    let access = text("access_type").unwrap_or_default();
    let operation = match access.trim_start_matches("hash_") {
        "ALL" => "Table scan",
        "index" => "Full index scan",
        "range" => "Index range scan",
        "ref" | "ref_or_null" => "Index lookup",
        "eq_ref" => "Unique index lookup",
        "const" | "system" => "Constant lookup",
        "fulltext" => "Full-text search",
        "index_merge" => "Index merge",
        "" => "Table",
        other => other,
    };
    let table = text("table_name").unwrap_or_default();
    let object = match text("key") {
        Some(key) => format!("{table} · {key}"),
        None => table.to_string(),
    };
    let mut details = Vec::new();
    if let Some(condition) = text("attached_condition") {
        details.push(condition.to_string());
    }
    if let Some(Json::Array(refs)) = map.get("ref") {
        let refs: Vec<&str> = refs.iter().filter_map(Json::as_str).collect();
        if !refs.is_empty() {
            details.push(format!("ref: {}", refs.join(", ")));
        }
    }
    let cost = map.get("cost_info").and_then(|c| {
        let part = |k: &str| c.get(k).and_then(json_number);
        part("prefix_cost").or_else(|| Some(part("read_cost")? + part("eval_cost").unwrap_or(0.0)))
    });
    let mut children: Vec<PlanNode> = map
        .iter()
        .filter(|(k, _)| mysql_json_label(k).is_some())
        .flat_map(|(k, v)| mysql_json_nodes(k, v))
        .collect();
    children.retain(|c| !c.operation.is_empty());
    PlanNode {
        operation: operation.into(),
        object: (!object.is_empty()).then_some(object),
        details,
        cost: cost.or_else(|| number("cost")),
        rows: number("rows_examined_per_scan").or_else(|| number("rows")),
        actual_rows: number("r_rows"),
        actual_ms: number("r_total_time_ms").or_else(|| number("r_table_time_ms")),
        loops: number("r_loops"),
        children,
        ..PlanNode::default()
    }
}

/// Nombre JSON, ou texte numérique (MySQL écrit les coûts entre guillemets).
fn json_number(value: &Json) -> Option<f64> {
    value
        .as_f64()
        .or_else(|| value.as_str().and_then(|s| s.parse().ok()))
}

/* ── DuckDB : EXPLAIN (FORMAT JSON), EXPLAIN (ANALYZE, FORMAT JSON) ──────── */

/* ── Salesforce : GET /query?explain= ─────────────────────────────────────── */

/// Coût relatif au-delà duquel Salesforce juge une requête non sélective.
const SELECTIVITY_THRESHOLD: f64 = 1.0;

/// *Query Plan* de Salesforce (`/query?explain=`) : plans candidats triés par coût relatif,
/// le premier retenu. Chaque plan : opération de tête (`Index`, `TableScan`, `Sharing`,
/// `Other`), objet et champs d'index, enregistrements attendus (`cardinality`) sur le total
/// de l'objet (`sobjectCardinality`), coût relatif au seuil de sélectivité (au-delà de 1, la
/// requête n'est pas sélective) et notes de l'optimiseur (filtres non retenus et pourquoi).
pub fn parse_salesforce(raw: &str) -> Result<Plan> {
    let json: Json = serde_json::from_str(raw).map_err(|e| err!(PlanParse).detail(e))?;
    let plans = json
        .get("plans")
        .and_then(Json::as_array)
        .filter(|plans| !plans.is_empty())
        .ok_or_else(|| err!(PlanParse).detail("plans"))?;
    let mut children: Vec<PlanNode> = plans.iter().map(salesforce_node).collect();
    let chosen = &mut children[0];
    chosen.chosen = true;
    if chosen.cost.is_some_and(|cost| cost > SELECTIVITY_THRESHOLD) {
        chosen.warnings.push(PlanWarning {
            kind: WarningKind::NonSelective,
            value: chosen.cost,
        });
    }
    let total = plans[0].get("sobjectCardinality").and_then(json_number);
    if chosen.operation.eq_ignore_ascii_case("TableScan")
        && total.is_none_or(|rows| rows >= FULL_SCAN_MIN_ROWS)
    {
        chosen.warnings.push(PlanWarning {
            kind: WarningKind::FullScan,
            value: None,
        });
    }
    let object = plans[0]
        .get("sobjectType")
        .and_then(Json::as_str)
        .map(str::to_string);
    let root = PlanNode {
        operation: "Query Plan".into(),
        object,
        children,
        ..PlanNode::default()
    };
    Ok(Plan::new(root, raw.to_string(), PlanFormat::Json, false))
}

fn salesforce_node(plan: &Json) -> PlanNode {
    let text = |key: &str| plan.get(key).and_then(Json::as_str).unwrap_or_default();
    let strings = |value: Option<&Json>| -> Vec<String> {
        value
            .and_then(Json::as_array)
            .map(|items| {
                items
                    .iter()
                    .filter_map(Json::as_str)
                    .map(str::to_string)
                    .collect()
            })
            .unwrap_or_default()
    };
    let object = text("sobjectType");
    let fields = strings(plan.get("fields"));
    let mut details = Vec::new();
    if let Some(total) = plan.get("sobjectCardinality").and_then(json_number) {
        details.push(format!("sObject Cardinality: {total}"));
    }
    for note in plan
        .get("notes")
        .and_then(Json::as_array)
        .into_iter()
        .flatten()
    {
        let description = note
            .get("description")
            .and_then(Json::as_str)
            .unwrap_or_default();
        let table = note
            .get("tableEnumOrId")
            .and_then(Json::as_str)
            .unwrap_or(object);
        let fields = strings(note.get("fields"));
        details.push(if fields.is_empty() {
            format!("{description} ({table})")
        } else {
            format!("{description} ({table}.{})", fields.join(", "))
        });
    }
    PlanNode {
        operation: match text("leadingOperationType") {
            "" => "Other".into(),
            op => op.to_string(),
        },
        object: match (object, fields.is_empty()) {
            ("", _) => None,
            (object, true) => Some(object.to_string()),
            (object, false) => Some(format!("{object} · {}", fields.join(", "))),
        },
        details,
        cost: plan.get("relativeCost").and_then(json_number),
        rows: plan.get("cardinality").and_then(json_number),
        ..PlanNode::default()
    }
}

/// Plan JSON de DuckDB : opérateurs (`name` ou `operator_name`), informations annexes
/// (`extra_info` : table, filtres, cardinalité estimée) ; avec ANALYZE, temps propre de
/// chaque opérateur (`operator_timing`, en secondes) et lignes produites.
pub fn parse_duckdb(raw: &str, analyzed: bool) -> Result<Plan> {
    let json: Json = serde_json::from_str(raw).map_err(|e| err!(PlanParse).detail(e))?;
    let root = match &json {
        // Profilage (ANALYZE) : un objet avec la latence totale et les opérateurs.
        Json::Object(map) if !map.contains_key("name") && !map.contains_key("operator_name") => {
            let children = map
                .get("children")
                .and_then(Json::as_array)
                .map(|c| c.iter().map(duckdb_node).collect::<Vec<_>>())
                .unwrap_or_default();
            let latency = map.get("latency").and_then(json_number).map(|s| s * 1000.0);
            let mut root = match children.len() {
                1 => children.into_iter().next().expect("un enfant"),
                _ => PlanNode {
                    operation: "QUERY".into(),
                    children,
                    ..PlanNode::default()
                },
            };
            if latency.is_some_and(|l| root.actual_ms.is_none_or(|ms| l > ms)) {
                root.actual_ms = latency;
            }
            root
        }
        Json::Array(items) => {
            let mut nodes: Vec<PlanNode> = items.iter().map(duckdb_node).collect();
            match nodes.len() {
                0 => return Err(err!(PlanParse).detail("plan vide")),
                1 => nodes.remove(0),
                _ => PlanNode {
                    operation: "QUERY PLAN".into(),
                    children: nodes,
                    ..PlanNode::default()
                },
            }
        }
        other => duckdb_node(other),
    };
    let mut plan = Plan::new(root, raw.to_string(), PlanFormat::Json, analyzed);
    if analyzed {
        // Selon la version : clés à plat (`total_bytes_read`) ou par groupe (`io`, `system`…).
        let metric = |group: &str, flat: &str, name: &str| {
            json.get(flat)
                .or_else(|| json.get(group)?.get(name))
                .and_then(json_number)
        };
        plan.statistics = stats([
            (
                StatKind::BytesRead,
                metric("io", "total_bytes_read", "total_bytes_read"),
            ),
            (
                StatKind::PeakMemory,
                metric("system", "system_peak_buffer_memory", "peak_buffer_memory"),
            ),
            (
                StatKind::TempSpace,
                metric("system", "system_peak_temp_dir_size", "peak_temp_dir_size"),
            ),
            (
                StatKind::CpuTime,
                metric("query", "cpu_time", "cpu_time").map(|s| s * 1000.0),
            ),
        ]);
    }
    Ok(plan)
}

fn duckdb_node(json: &Json) -> PlanNode {
    let text = |k: &str| json.get(k).and_then(Json::as_str).map(str::trim);
    let operation = text("operator_name")
        .or_else(|| text("name"))
        .or_else(|| text("operator_type"))
        .unwrap_or("?")
        .to_string();
    let children: Vec<PlanNode> = json
        .get("children")
        .and_then(Json::as_array)
        .map(|c| c.iter().map(duckdb_node).collect())
        .unwrap_or_default();
    let mut node = PlanNode {
        operation,
        actual_rows: json
            .get("operator_cardinality")
            .or_else(|| json.get("cardinality"))
            .and_then(json_number),
        ..PlanNode::default()
    };
    // Temps propre de l'opérateur : le sous-arbre l'additionne à celui des enfants.
    if let Some(seconds) = json
        .get("operator_timing")
        .or_else(|| json.get("timing"))
        .and_then(json_number)
    {
        let below: f64 = children.iter().filter_map(|c| c.actual_ms).sum();
        node.actual_ms = Some(seconds * 1000.0 + below);
    }
    if let Some(Json::Object(extra)) = json.get("extra_info") {
        for (key, value) in extra {
            let value = match value {
                Json::Array(items) => items
                    .iter()
                    .map(|i| i.as_str().map_or_else(|| i.to_string(), str::to_string))
                    .collect::<Vec<_>>()
                    .join(", "),
                Json::String(s) => s.clone(),
                other => other.to_string(),
            };
            match key.as_str() {
                "Table" => node.object = Some(value),
                "Estimated Cardinality" => {
                    node.rows = value.trim_start_matches('~').trim().parse().ok();
                }
                _ if !value.trim().is_empty() => node.details.push(format!("{key}: {value}")),
                _ => {}
            }
        }
    }
    node.children = children;
    node
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn duckdb_plans() {
        let raw = r#"[{"name":"PROJECTION","children":[{"name":"SEQ_SCAN ","children":[],
            "extra_info":{"Table":"villes","Projections":"nom","Filters":"pop>1.00",
            "Estimated Cardinality":"1"}}],"extra_info":{"Projections":"nom",
            "Estimated Cardinality":"1"}}]"#;
        let plan = parse_duckdb(raw, false).unwrap();
        assert_eq!(plan.root.operation, "PROJECTION");
        let scan = &plan.root.children[0];
        assert_eq!(scan.operation, "SEQ_SCAN");
        assert_eq!(scan.object.as_deref(), Some("villes"));
        assert_eq!(scan.rows, Some(1.0));
        assert!(scan.details.contains(&"Filters: pop>1.00".to_string()));

        let analyzed = r#"{"latency":0.004,"children":[{"operator_name":"PROJECTION",
            "operator_timing":0.0005,"operator_cardinality":2,"children":[
            {"operator_name":"TABLE_SCAN","operator_timing":0.003,"operator_cardinality":2,
             "extra_info":{"Table":"villes"},"children":[]}]}]}"#;
        let plan = parse_duckdb(analyzed, true).unwrap();
        assert_eq!(plan.root.operation, "PROJECTION");
        assert_eq!(plan.root.actual_ms, Some(4.0));
        assert_eq!(plan.root.children[0].actual_ms, Some(3.0));
        assert_eq!(plan.root.children[0].actual_rows, Some(2.0));
        assert!(plan.statistics.is_empty());

        let measured = r#"{"latency":0.004,"cpu_time":0.012,"system_peak_buffer_memory":262144,
            "system_peak_temp_dir_size":0,"io":{"total_bytes_read":4096},"children":[]}"#;
        assert_eq!(
            measures(&parse_duckdb(measured, true).unwrap().statistics),
            [
                (StatKind::BytesRead, 4096.0),
                (StatKind::PeakMemory, 262144.0),
                (StatKind::CpuTime, 12.0),
            ]
        );
    }

    #[test]
    fn mysql_tree_with_analyze() {
        let raw = "-> Sort: chiffre DESC  (actual time=5.2..5.3 rows=12 loops=1)
    -> Table scan on <temporary>  (actual time=5.1..5.1 rows=12 loops=1)
        -> Aggregate using temporary table  (actual time=5.0..5.0 rows=12 loops=1)
            -> Nested loop inner join  (cost=4.95 rows=9) (actual time=0.15..4.2 rows=5000 loops=1)
                -> Table scan on o  (cost=1.15 rows=5000) (actual time=0.04..2.5 rows=5000 loops=1)
                -> Single-row index lookup on c using PRIMARY (id=o.customer_id)  (cost=0.25 rows=1) (actual time=0.0002..0.0002 rows=1 loops=5000)
";
        let plan = parse_mysql_tree(raw, true).unwrap();
        assert_eq!(plan.root.operation, "Sort");
        assert_eq!(plan.root.details, vec!["chiffre DESC"]);
        let join = &plan.root.children[0].children[0].children[0];
        assert_eq!(join.operation, "Nested loop inner join");
        assert_eq!(join.cost, Some(4.95));
        let scan = &join.children[0];
        assert_eq!(scan.operation, "Table scan");
        assert_eq!(scan.object.as_deref(), Some("o"));
        assert_eq!(scan.rows, Some(5000.0));
        assert!(scan
            .warnings
            .iter()
            .any(|w| w.kind == WarningKind::FullScan));
        let lookup = &join.children[1];
        assert_eq!(lookup.operation, "Single-row index lookup");
        assert_eq!(lookup.object.as_deref(), Some("c · PRIMARY"));
        assert_eq!(lookup.details, vec!["id=o.customer_id"]);
        // Temps total = temps moyen × exécutions.
        assert!((lookup.actual_ms.unwrap() - 1.0).abs() < 1e-9);
    }

    #[test]
    fn mariadb_analyze_json() {
        let raw = r#"{"query_block":{"select_id":1,"r_loops":1,"r_total_time_ms":3.5,
            "filesort":{"sort_key":"count(0) desc","r_loops":1,"r_total_time_ms":0.2,
              "temporary_table":{"nested_loop":[
                {"table":{"table_name":"o","access_type":"ALL","rows":4800,"r_rows":5000,
                  "r_loops":1,"r_total_time_ms":2.1,"filtered":100}},
                {"table":{"table_name":"c","access_type":"eq_ref","key":"PRIMARY",
                  "ref":["boutique.o.customer_id"],"rows":1,"r_rows":1,"r_loops":5000,
                  "r_total_time_ms":0.9,"attached_condition":"c.city is not null"}}]}}}}"#;
        let plan = parse_mysql_json(raw, true).unwrap();
        assert_eq!(plan.root.operation, "Query block #1");
        assert_eq!(plan.root.actual_ms, Some(3.5));
        let sort = &plan.root.children[0];
        assert_eq!(sort.operation, "Sort");
        assert_eq!(sort.details, vec!["count(0) desc"]);
        let tables = &sort.children[0].children;
        assert_eq!(tables.len(), 2);
        assert_eq!(tables[0].operation, "Table scan");
        assert_eq!(tables[0].actual_rows, Some(5000.0));
        assert!(tables[0]
            .warnings
            .iter()
            .any(|w| w.kind == WarningKind::FullScan));
        assert_eq!(tables[1].object.as_deref(), Some("c · PRIMARY"));
        assert_eq!(
            tables[1].details,
            vec!["c.city is not null", "ref: boutique.o.customer_id"]
        );
    }

    #[test]
    fn mysql_json_costs() {
        let raw = r#"{"query_block":{"select_id":1,"cost_info":{"query_cost":"503.25"},
            "table":{"table_name":"orders","access_type":"ALL","rows_examined_per_scan":4985,
              "cost_info":{"read_cost":"4.75","eval_cost":"498.50","prefix_cost":"503.25"},
              "attached_condition":"(orders.total > 100)"}}}"#;
        let plan = parse_mysql_json(raw, false).unwrap();
        assert_eq!(plan.root.cost, Some(503.25));
        let table = &plan.root.children[0];
        assert_eq!(table.rows, Some(4985.0));
        assert_eq!(table.cost, Some(503.25));
    }

    #[test]
    fn postgres_plan_with_analyze() {
        let raw = r#"[{"Plan":{"Node Type":"Hash Join","Join Type":"Inner","Total Cost":250.5,
            "Plan Rows":100,"Actual Total Time":12.0,"Actual Rows":5000,"Actual Loops":1,
            "Hash Cond":"(o.customer_id = c.id)","Plans":[
              {"Node Type":"Seq Scan","Relation Name":"orders","Schema":"public","Total Cost":200.0,
               "Plan Rows":10000,"Actual Total Time":9.0,"Actual Rows":10000,"Actual Loops":1,
               "Filter":"(total > 10)","Rows Removed by Filter":42},
              {"Node Type":"Hash","Total Cost":20.0,"Plan Rows":50,"Actual Total Time":1.0,
               "Actual Rows":50,"Actual Loops":1,"Hash Batches":1,"Plans":[
                 {"Node Type":"Index Scan","Relation Name":"customers","Index Name":"customers_pkey",
                  "Total Cost":20.0,"Plan Rows":50,"Actual Total Time":0.8,"Actual Rows":50,
                  "Actual Loops":1}]}]},
            "Planning Time":0.3,"Execution Time":12.4}]"#;
        let plan = parse_postgres(raw).unwrap();
        assert!(plan.analyzed);
        assert_eq!(plan.execution_ms, Some(12.4));
        let root = &plan.root;
        assert_eq!(root.operation, "Hash Join");
        assert_eq!(root.details, vec!["Hash Cond: (o.customer_id = c.id)"]);
        // Estimation de 100 lignes pour 5 000 réelles.
        assert!(root
            .warnings
            .iter()
            .any(|w| w.kind == WarningKind::Misestimate && w.value == Some(50.0)));
        let scan = &root.children[0];
        assert_eq!(scan.object.as_deref(), Some("public.orders"));
        assert!(scan
            .warnings
            .iter()
            .any(|w| w.kind == WarningKind::FullScan));
        // 9 ms sur 12 : point chaud, calculé sur le temps réel.
        assert!((scan.share.unwrap() - 0.75).abs() < 1e-9);
        assert!(scan.warnings.iter().any(|w| w.kind == WarningKind::Hotspot));
        let index = &root.children[1].children[0];
        assert_eq!(index.object.as_deref(), Some("customers · customers_pkey"));
        assert_eq!(index.id, 3);
    }

    #[test]
    fn postgres_plan_estimated_only_uses_cost() {
        let raw = r#"[{"Plan":{"Node Type":"Sort","Total Cost":100,"Plan Rows":10,
            "Sort Key":["name"],"Plans":[{"Node Type":"Seq Scan","Relation Name":"small",
            "Total Cost":40,"Plan Rows":10}]}}]"#;
        let plan = parse_postgres(raw).unwrap();
        assert!(!plan.analyzed);
        assert_eq!(plan.root.share, Some(0.6));
        assert_eq!(plan.root.details, vec!["Sort Key: name"]);
        // Petite table : pas d'alerte de parcours complet.
        assert!(!plan.root.children[0]
            .warnings
            .iter()
            .any(|w| w.kind == WarningKind::FullScan));
    }

    #[test]
    fn sqlserver_showplan() {
        let raw = r#"<?xml version="1.0" encoding="utf-16"?>
<ShowPlanXML xmlns="http://schemas.microsoft.com/sqlserver/2004/07/showplan" Version="1.6">
 <BatchSequence><Batch><Statements>
  <StmtSimple StatementText="SELECT * FROM dbo.Orders WHERE Total &gt; 10" StatementType="SELECT"
              StatementSubTreeCost="0.5" StatementEstRows="300">
   <QueryPlan>
    <MissingIndexes><MissingIndexGroup Impact="87.5"/></MissingIndexes>
    <RelOp NodeId="0" PhysicalOp="Nested Loops" LogicalOp="Inner Join" EstimateRows="300"
           EstimatedTotalSubtreeCost="0.5">
     <OutputList/>
     <NestedLoops Optimized="0">
      <RelOp NodeId="1" PhysicalOp="Clustered Index Scan" LogicalOp="Clustered Index Scan"
             EstimateRows="3000" EstimatedTotalSubtreeCost="0.4">
       <OutputList/>
       <IndexScan><Object Database="[Shop]" Schema="[dbo]" Table="[Orders]" Index="[PK_Orders]"/>
        <Predicate><ScalarOperator ScalarString="[Total]&gt;(10)"/></Predicate>
       </IndexScan>
      </RelOp>
      <RelOp NodeId="2" PhysicalOp="Index Seek" LogicalOp="Index Seek" EstimateRows="1"
             EstimatedTotalSubtreeCost="0.05">
       <OutputList/>
       <IndexScan><Object Schema="[dbo]" Table="[Customers]" Index="[IX_Customers]"/></IndexScan>
      </RelOp>
     </NestedLoops>
    </RelOp>
   </QueryPlan>
  </StmtSimple>
 </Statements></Batch></BatchSequence>
</ShowPlanXML>"#;
        let plan = parse_sqlserver(raw).unwrap();
        assert!(!plan.analyzed);
        assert_eq!(plan.root.operation, "SELECT");
        assert_eq!(plan.root.details, vec!["Missing index (impact 87.5 %)"]);
        let join = &plan.root.children[0];
        assert_eq!(join.operation, "Nested Loops (Inner Join)");
        assert_eq!(join.children.len(), 2);
        let scan = &join.children[0];
        assert_eq!(scan.object.as_deref(), Some("dbo.Orders · PK_Orders"));
        assert_eq!(scan.details, vec!["Predicate: [Total]>(10)"]);
        assert!(scan
            .warnings
            .iter()
            .any(|w| w.kind == WarningKind::FullScan));
        assert!(scan.warnings.iter().any(|w| w.kind == WarningKind::Hotspot));
        assert_eq!(
            join.children[1].object.as_deref(),
            Some("dbo.Customers · IX_Customers")
        );
    }

    #[test]
    fn oracle_plan_table() {
        let row = |id, parent, operation: &str, options: Option<&str>, name: Option<&str>| {
            OraclePlanRow {
                id,
                parent_id: parent,
                operation: operation.into(),
                options: options.map(Into::into),
                object_owner: name.map(|_| "HR".into()),
                object_name: name.map(Into::into),
                cost: Some(10.0 - id as f64),
                cardinality: Some(5000.0),
                ..OraclePlanRow::default()
            }
        };
        let rows = vec![
            row(0, None, "SELECT STATEMENT", None, None),
            row(1, Some(0), "HASH JOIN", None, None),
            row(2, Some(1), "TABLE ACCESS", Some("FULL"), Some("EMPLOYEES")),
            row(3, Some(1), "INDEX", Some("FAST FULL SCAN"), Some("DEPT_PK")),
        ];
        let plan = from_oracle_rows(&rows, String::new()).unwrap();
        let join = &plan.root.children[0];
        assert_eq!(join.operation, "HASH JOIN");
        let full = &join.children[0];
        assert_eq!(full.operation, "TABLE ACCESS FULL");
        assert_eq!(full.object.as_deref(), Some("HR.EMPLOYEES"));
        assert!(full
            .warnings
            .iter()
            .any(|w| w.kind == WarningKind::FullScan));
    }

    #[test]
    fn oracle_plan_reel() {
        let rows = vec![
            OraclePlanRow {
                id: 0,
                operation: "SELECT STATEMENT".into(),
                starts: Some(1.0),
                output_rows: Some(40.0),
                elapsed_us: Some(2500.0),
                buffer_gets: Some(120.0),
                disk_reads: Some(4.0),
                ..OraclePlanRow::default()
            },
            OraclePlanRow {
                id: 1,
                parent_id: Some(0),
                operation: "INDEX".into(),
                options: Some("RANGE SCAN".into()),
                cardinality: Some(5.0),
                starts: Some(4.0),
                output_rows: Some(40.0),
                elapsed_us: Some(800.0),
                buffer_gets: Some(12.0),
                ..OraclePlanRow::default()
            },
        ];
        let plan = from_oracle_rows(&rows, String::new()).unwrap();
        assert!(plan.analyzed);
        assert_eq!(plan.execution_ms, Some(2.5));
        let index = &plan.root.children[0];
        // Lignes par exécution : 40 lignes sur 4 exécutions.
        assert_eq!(index.actual_rows, Some(10.0));
        assert_eq!(index.loops, Some(4.0));
        assert_eq!(index.actual_ms, Some(0.8));
        assert_eq!(
            plan.root.buffers,
            Some(PlanBuffers {
                logical: 120.0,
                physical: 4.0
            })
        );
    }

    #[test]
    fn sqlite_query_plan() {
        let rows = vec![
            (2, 0, "SCAN o".to_string()),
            (
                5,
                0,
                "SEARCH c USING INTEGER PRIMARY KEY (rowid=?)".to_string(),
            ),
            (
                9,
                0,
                "SEARCH i USING INDEX idx_items_order (order_id=?)".to_string(),
            ),
            (12, 0, "USE TEMP B-TREE FOR ORDER BY".to_string()),
        ];
        let plan = from_sqlite_rows(&rows);
        let children = &plan.root.children;
        assert_eq!(children.len(), 4);
        assert_eq!(children[0].operation, "SCAN");
        assert_eq!(children[0].object.as_deref(), Some("o"));
        assert!(children[0]
            .warnings
            .iter()
            .any(|w| w.kind == WarningKind::FullScan));
        assert_eq!(
            children[1].operation,
            "SEARCH USING INTEGER PRIMARY KEY (rowid=?)"
        );
        assert_eq!(children[2].operation, "SEARCH USING INDEX (order_id=?)");
        assert_eq!(children[2].object.as_deref(), Some("i · idx_items_order"));
        assert!(children[2].warnings.is_empty());
        assert_eq!(children[3].operation, "USE TEMP B-TREE FOR ORDER BY");
    }

    #[test]
    fn salesforce_query_plan() {
        let raw = r#"{"plans":[
          {"cardinality":2843,"fields":[],"leadingOperationType":"TableScan",
           "notes":[{"description":"Not considering filter for optimization because unindexed",
                     "fields":["IsDeleted"],"tableEnumOrId":"Account"}],
           "relativeCost":2.37,"sobjectCardinality":28430,"sobjectType":"Account"},
          {"cardinality":1200,"fields":["CreatedDate"],"leadingOperationType":"Index",
           "notes":[],"relativeCost":3.1,"sobjectCardinality":28430,"sobjectType":"Account"}
        ],"sourceQuery":"SELECT Id FROM Account WHERE CreatedDate = LAST_N_DAYS:30"}"#;
        let plan = parse_salesforce(raw).unwrap();
        assert_eq!(plan.root.operation, "Query Plan");
        assert_eq!(plan.root.object.as_deref(), Some("Account"));
        let [scan, index] = &plan.root.children[..] else {
            panic!("deux plans candidats");
        };
        assert!(scan.chosen && !index.chosen);
        assert_eq!(scan.operation, "TableScan");
        assert_eq!(scan.cost, Some(2.37));
        assert_eq!(scan.rows, Some(2843.0));
        assert_eq!(
            scan.details,
            [
                "sObject Cardinality: 28430",
                "Not considering filter for optimization because unindexed (Account.IsDeleted)"
            ]
        );
        let kinds: Vec<_> = scan.warnings.iter().map(|w| w.kind).collect();
        assert_eq!(kinds, [WarningKind::NonSelective, WarningKind::FullScan]);
        assert_eq!(index.object.as_deref(), Some("Account · CreatedDate"));
        // Plan candidat non retenu : rien à signaler.
        assert!(index.warnings.is_empty());
        assert!(parse_salesforce(r#"{"plans":[]}"#).is_err());
    }

    #[test]
    fn lectures_postgres_par_sous_arbre() {
        let raw = r#"[{"Plan": {"Node Type": "Seq Scan", "Relation Name": "orders", "Total Cost": 10,
            "Plan Rows": 5, "Actual Rows": 5, "Actual Total Time": 0.5, "Actual Loops": 1,
            "Shared Hit Blocks": 12, "Shared Read Blocks": 3}, "Execution Time": 0.6}]"#;
        let plan = parse_postgres(raw).unwrap();
        assert_eq!(
            plan.root.buffers,
            Some(PlanBuffers {
                logical: 15.0,
                physical: 3.0
            })
        );
        let json = serde_json::to_string(&plan.root).unwrap();
        assert!(json.contains(r#""buffers":{"logical":15.0,"physical":3.0}"#));
    }

    #[test]
    fn sqlserver_index_manquants_et_lectures() {
        let raw = r#"<ShowPlanXML xmlns="http://schemas.microsoft.com/sqlserver/2004/07/showplan">
 <BatchSequence><Batch><Statements>
  <StmtSimple StatementType="SELECT" StatementSubTreeCost="0.5" StatementEstRows="3">
   <QueryPlan>
    <MissingIndexes>
     <MissingIndexGroup Impact="91.2">
      <MissingIndex Database="[Shop]" Schema="[dbo]" Table="[Orders]">
       <ColumnGroup Usage="EQUALITY"><Column Name="[Status]" ColumnId="3"/></ColumnGroup>
       <ColumnGroup Usage="INEQUALITY"><Column Name="[Total]" ColumnId="4"/></ColumnGroup>
       <ColumnGroup Usage="INCLUDE"><Column Name="[CustomerId]" ColumnId="2"/></ColumnGroup>
      </MissingIndex>
     </MissingIndexGroup>
    </MissingIndexes>
    <RelOp NodeId="0" PhysicalOp="Nested Loops" LogicalOp="Inner Join" EstimateRows="3"
           EstimatedTotalSubtreeCost="0.5">
     <RunTimeInformation><RunTimeCountersPerThread Thread="0" ActualRows="3" ActualExecutions="1"
       ActualLogicalReads="0" ActualPhysicalReads="0"/></RunTimeInformation>
     <NestedLoops Optimized="0">
      <RelOp NodeId="1" PhysicalOp="Clustered Index Scan" LogicalOp="Clustered Index Scan"
             EstimateRows="3" EstimatedTotalSubtreeCost="0.4">
       <RunTimeInformation><RunTimeCountersPerThread Thread="0" ActualRows="3" ActualExecutions="1"
         ActualLogicalReads="40" ActualPhysicalReads="2" ActualReadAheads="5"/></RunTimeInformation>
       <IndexScan><Object Schema="[dbo]" Table="[Orders]"/></IndexScan>
      </RelOp>
      <RelOp NodeId="2" PhysicalOp="Index Seek" LogicalOp="Index Seek" EstimateRows="1"
             EstimatedTotalSubtreeCost="0.05">
       <RunTimeInformation><RunTimeCountersPerThread Thread="0" ActualRows="1" ActualExecutions="3"
         ActualLogicalReads="6" ActualPhysicalReads="0"/></RunTimeInformation>
       <IndexScan><Object Schema="[dbo]" Table="[Customers]"/></IndexScan>
      </RelOp>
     </NestedLoops>
    </RelOp>
   </QueryPlan>
  </StmtSimple>
 </Statements></Batch></BatchSequence>
</ShowPlanXML>"#;
        let plan = parse_sqlserver(raw).unwrap();
        assert_eq!(
            plan.missing_indexes,
            vec![MissingIndex {
                schema: "dbo".into(),
                table: "Orders".into(),
                equality: vec!["Status".into()],
                inequality: vec!["Total".into()],
                include: vec!["CustomerId".into()],
                impact: Some(91.2),
            }]
        );
        let join = &plan.root.children[0];
        assert_eq!(
            join.buffers,
            Some(PlanBuffers {
                logical: 46.0,
                physical: 7.0
            })
        );
        assert_eq!(join.children[0].buffers.unwrap().logical, 40.0);
        assert_eq!(plan.root.buffers.unwrap().logical, 46.0);
        assert_eq!(unbracket("[a]]b]"), "a]b");
    }

    /// Mesures sous la forme (nature, valeur).
    fn measures(stats: &[PlanStat]) -> Vec<(StatKind, f64)> {
        stats.iter().map(|s| (s.kind, s.value)).collect()
    }

    #[test]
    fn mesures_postgres() {
        let raw = r#"[{"Plan": {"Node Type": "Sort", "Total Cost": 10, "Plan Rows": 5,
            "Actual Rows": 5, "Actual Total Time": 0.5, "Actual Loops": 1,
            "Sort Method": "external merge", "Sort Space Used": 2320, "Sort Space Type": "Disk",
            "Shared Hit Blocks": 12, "Shared Read Blocks": 3, "Shared Dirtied Blocks": 0,
            "Temp Read Blocks": 666, "Temp Written Blocks": 688, "WAL Bytes": 0,
            "Plans": [{"Node Type": "Gather", "Workers Launched": 2, "Plans": [
              {"Node Type": "Hash", "Peak Memory Usage": 9, "Hash Batches": 1}]}]},
            "Execution Time": 0.6}]"#;
        let plan = parse_postgres(raw).unwrap();
        assert_eq!(
            measures(&plan.statistics),
            [
                (StatKind::LogicalReads, 15.0),
                (StatKind::PhysicalReads, 3.0),
                (StatKind::TempRead, 666.0),
                (StatKind::TempWritten, 688.0),
                (StatKind::WorkMemory, 9.0 * 1024.0),
                (StatKind::TempSpace, 2320.0 * 1024.0),
                (StatKind::Parallelism, 3.0),
            ]
        );
        let json = serde_json::to_string(&plan).unwrap();
        assert!(json.contains(r#""statistics":[{"kind":"logical-reads","value":15.0}"#));
        // Plan estimé : aucune mesure.
        let raw = r#"[{"Plan": {"Node Type": "Seq Scan", "Total Cost": 10, "Plan Rows": 5}}]"#;
        assert!(parse_postgres(raw).unwrap().statistics.is_empty());
    }

    #[test]
    fn mesures_sqlserver() {
        let raw = r#"<ShowPlanXML xmlns="http://schemas.microsoft.com/sqlserver/2004/07/showplan">
 <BatchSequence><Batch><Statements>
  <StmtSimple StatementType="SELECT" StatementSubTreeCost="0.5" StatementEstRows="3">
   <QueryPlan DegreeOfParallelism="4" CompileTime="12">
    <MemoryGrantInfo GrantedMemory="69832" MaxUsedMemory="1664"/>
    <QueryTimeStats ElapsedTime="46" CpuTime="80"/>
    <RelOp NodeId="0" PhysicalOp="Sort" LogicalOp="Sort" EstimateRows="3"
           EstimatedTotalSubtreeCost="0.5">
     <RunTimeInformation>
      <RunTimeCountersPerThread Thread="1" ActualRows="3" ActualExecutions="1"
        ActualLogicalReads="40" ActualPhysicalReads="0" ActualReadAheads="5"/>
      <RunTimeCountersPerThread Thread="2" ActualRows="3" ActualExecutions="1"
        ActualLogicalReads="2" ActualPhysicalReads="0"/>
     </RunTimeInformation>
     <Warnings><SpillOccurred/></Warnings>
     <Sort/>
    </RelOp>
   </QueryPlan>
  </StmtSimple>
 </Statements></Batch></BatchSequence>
</ShowPlanXML>"#;
        let plan = parse_sqlserver(raw).unwrap();
        assert_eq!(
            measures(&plan.statistics),
            [
                (StatKind::LogicalReads, 42.0),
                (StatKind::PhysicalReads, 0.0),
                (StatKind::ReadAhead, 5.0),
                (StatKind::WorkMemory, 1664.0 * 1024.0),
                (StatKind::GrantedMemory, 69832.0 * 1024.0),
                (StatKind::CpuTime, 80.0),
                (StatKind::Parallelism, 4.0),
            ]
        );
        assert_eq!(plan.planning_ms, Some(12.0));
        assert_eq!(plan.execution_ms, Some(46.0));
        assert!(plan.root.children[0]
            .warnings
            .iter()
            .any(|w| w.kind == WarningKind::Spill));
    }

    #[test]
    fn mesures_oracle_et_mysql() {
        let counters = |values: &[(&str, f64)]| -> HashMap<String, f64> {
            values.iter().map(|(n, v)| (n.to_string(), *v)).collect()
        };
        let before = counters(&[
            ("consistent gets", 100.0),
            ("physical reads", 7.0),
            ("redo size", 500.0),
            ("sorts (memory)", 3.0),
            ("CPU used by this session", 10.0),
        ]);
        let after = counters(&[
            ("consistent gets", 1870.0),
            ("physical reads", 7.0),
            ("redo size", 500.0),
            ("sorts (memory)", 4.0),
            ("CPU used by this session", 12.0),
        ]);
        let rows = [OraclePlanRow {
            memory_used: Some(2048.0),
            temp_space: Some(1024.0),
            operation: "SORT".into(),
            ..Default::default()
        }];
        assert_eq!(
            measures(&oracle_statistics(&before, &after, &rows)),
            [
                (StatKind::ConsistentGets, 1770.0),
                (StatKind::PhysicalReads, 0.0),
                (StatKind::SortsMemory, 1.0),
                (StatKind::CpuTime, 20.0),
                (StatKind::WorkMemory, 2048.0),
                (StatKind::TempSpace, 1024.0),
            ]
        );
        let plan = from_oracle_rows(&rows, String::new()).unwrap();
        assert!(plan
            .root
            .warnings
            .iter()
            .any(|w| w.kind == WarningKind::Spill));

        let before = counters(&[
            ("Handler_read_rnd_next", 1801.0),
            ("Handler_read_key", 38.0),
        ]);
        let after = counters(&[
            ("Handler_read_rnd_next", 3603.0),
            ("Handler_read_key", 939.0),
        ]);
        assert_eq!(
            measures(&mysql_statistics(&before, &after)),
            [
                (StatKind::RowsScanned, 1802.0),
                (StatKind::RowsIndexed, 901.0)
            ]
        );
        assert!(mysql_statistics(&HashMap::new(), &after).is_empty());
    }
}
