//! Débogueur PL/SQL (Oracle, #35) par DBMS_DEBUG, comme SQL Developer en mode « DBMS_DEBUG » :
//! deux connexions ouvertes pour lui, jamais celle de la feuille.
//!
//! - la session **cible** exécute le bloc lancé (`DBMS_DEBUG.INITIALIZE` puis `DEBUG_ON`),
//!   sur un fil à part : l'appel reste bloqué tant que le débogueur ne la laisse pas avancer ;
//! - la session de **débogage** s'y attache (`ATTACH_SESSION`), pose les points d'arrêt
//!   (`SET_BREAKPOINT`), la fait avancer (`SYNCHRONIZE`, `CONTINUE` et ses drapeaux de pas à
//!   pas), lit la pile (`PRINT_BACKTRACE`) et les variables (`GET_VALUE`).
//!
//! Les enregistrements de DBMS_DEBUG ne se lient pas depuis OCI : chaque appel passe par un
//! bloc PL/SQL qui renvoie des scalaires, et les constantes du paquet y sont nommées (jamais
//! leur valeur). Prérequis : droits DEBUG CONNECT SESSION et DEBUG (ou propriétaire), unités
//! compilées avec DEBUG pour voir leurs variables. Les modifications non validées par le
//! programme sont annulées à la fin (session cible fermée par un ROLLBACK).

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use oracle::sql_type::OracleType;
use oracle::Connection;

use super::oracle::{blocking, open, output_lines, sql_error, Login};
use crate::types::*;
use crate::{err, Result};

/// Attente du démarrage du programme dans la session cible (bloc invalide : il ne démarre
/// jamais, et SYNCHRONIZE attendrait une heure).
const START_TIMEOUT: Duration = Duration::from_secs(30);
/// Attente de la fin de la session cible après la dernière commande.
const END_TIMEOUT: Duration = Duration::from_secs(10);

/// Informations demandées à chaque arrêt : ligne, point d'arrêt, profondeur de la pile.
const INFO: &str =
    "dbms_debug.info_getstackdepth + dbms_debug.info_getbreakpoint + dbms_debug.info_getlineinfo";

/// Bloc qui fait avancer la cible (`{CALL}`) puis renvoie l'état : raison, ligne, unité, pile.
const STATE: &str = "DECLARE
  ri dbms_debug.runtime_info;
  bt dbms_debug.backtrace_table;
  r BINARY_INTEGER;
  i BINARY_INTEGER;
  s VARCHAR2(32767);
  FUNCTION kind(t BINARY_INTEGER) RETURN VARCHAR2 IS
  BEGIN
    RETURN CASE t
      WHEN dbms_debug.libunittype_procedure THEN 'PROCEDURE'
      WHEN dbms_debug.libunittype_function THEN 'FUNCTION'
      WHEN dbms_debug.libunittype_package THEN 'PACKAGE'
      WHEN dbms_debug.libunittype_package_body THEN 'PACKAGE BODY'
      WHEN dbms_debug.libunittype_trigger THEN 'TRIGGER'
      ELSE NULL END;
  END;
BEGIN
  r := {CALL};
  :status := CASE r
    WHEN dbms_debug.success THEN 'ok'
    WHEN dbms_debug.error_timeout THEN 'timeout'
    WHEN dbms_debug.error_communication THEN 'communication'
    ELSE TO_CHAR(r) END;
  :terminated := ri.terminated;
  :reason := CASE ri.reason
    WHEN dbms_debug.reason_breakpoint THEN 'breakpoint'
    WHEN dbms_debug.reason_line THEN 'line'
    WHEN dbms_debug.reason_enter THEN 'enter'
    WHEN dbms_debug.reason_return THEN 'return'
    WHEN dbms_debug.reason_finish THEN 'finish'
    WHEN dbms_debug.reason_exception THEN 'exception'
    WHEN dbms_debug.reason_handler THEN 'handler'
    WHEN dbms_debug.reason_interpreter_starting THEN 'starting'
    WHEN dbms_debug.reason_exit THEN 'exit'
    WHEN dbms_debug.reason_knl_exit THEN 'exit'
    WHEN dbms_debug.reason_timeout THEN 'timeout'
    WHEN dbms_debug.reason_abort THEN 'abort'
    ELSE TO_CHAR(ri.reason) END;
  :line := ri.line#;
  :owner := ri.program.owner;
  :name := ri.program.name;
  :kind := kind(ri.program.libunittype);
  IF NVL(ri.terminated, 0) = 0 THEN
    dbms_debug.print_backtrace(bt);
    i := bt.FIRST;
    WHILE i IS NOT NULL LOOP
      s := s || bt(i).owner || '|' || bt(i).name || '|' || kind(bt(i).libunittype) || '|'
        || bt(i).line# || CHR(10);
      i := bt.NEXT(i);
    END LOOP;
  END IF;
  :stack := s;
END;";

/// Drapeaux de `CONTINUE` d'une commande (constantes de DBMS_DEBUG).
pub fn break_flags(action: DebugAction) -> &'static str {
    match action {
        // Aucun drapeau : jusqu'au prochain point d'arrêt.
        DebugAction::Continue => "0",
        DebugAction::StepOver => "dbms_debug.break_next_line",
        DebugAction::StepInto => "dbms_debug.break_next_line + dbms_debug.break_any_call",
        DebugAction::StepOut => "dbms_debug.break_any_return",
    }
}

/// Espace de noms et type d'unité de DBMS_DEBUG pour un type d'ALL_SOURCE.
pub fn unit_constants(kind: &str) -> Option<(&'static str, &'static str)> {
    let toplevel = "dbms_debug.namespace_pkgspec_or_toplevel";
    let body = "dbms_debug.namespace_pkg_body";
    Some(match kind.to_ascii_uppercase().as_str() {
        "PROCEDURE" => (toplevel, "dbms_debug.libunittype_procedure"),
        "FUNCTION" => (toplevel, "dbms_debug.libunittype_function"),
        "PACKAGE" => (toplevel, "dbms_debug.libunittype_package"),
        "PACKAGE BODY" | "TYPE BODY" => (body, "dbms_debug.libunittype_package_body"),
        "TRIGGER" => (
            "dbms_debug.namespace_trigger",
            "dbms_debug.libunittype_trigger",
        ),
        _ => return None,
    })
}

/// Unité d'une ligne de pile ou de l'arrêt : `None` pour le bloc anonyme (sans nom).
fn unit_of(owner: Option<&str>, name: Option<&str>, kind: Option<&str>) -> Option<DebugUnit> {
    let name = name.map(str::trim).filter(|n| !n.is_empty())?;
    Some(DebugUnit {
        owner: owner.unwrap_or_default().trim().to_string(),
        name: name.to_string(),
        kind: kind.unwrap_or_default().trim().to_string(),
    })
}

/// Pile lue (`propriétaire|nom|type|ligne` par ligne), la plus récente d'abord : DBMS_DEBUG ne
/// précise pas son ordre, celui-ci est retourné quand le niveau courant (`current`) est en
/// dernier.
pub fn parse_backtrace(text: &str, current: &DebugFrame) -> Vec<DebugFrame> {
    let mut frames: Vec<DebugFrame> = text
        .lines()
        .filter(|l| !l.trim().is_empty())
        .filter_map(|l| {
            let parts: Vec<&str> = l.split('|').collect();
            let line = parts.get(3)?.trim().parse().ok()?;
            Some(DebugFrame {
                unit: unit_of(
                    parts.first().copied(),
                    parts.get(1).copied(),
                    parts.get(2).copied(),
                ),
                line,
            })
        })
        .collect();
    if frames.is_empty() {
        return vec![current.clone()];
    }
    let same = |f: &DebugFrame| f.unit == current.unit && f.line == current.line;
    if frames.len() > 1 && !same(&frames[0]) && frames.last().is_some_and(same) {
        frames.reverse();
    }
    frames
}

/// Fin de la session cible : erreur du programme et lignes de DBMS_OUTPUT.
#[derive(Default)]
struct TargetEnd {
    done: bool,
    error: Option<String>,
    output: Vec<String>,
}

pub struct OracleDebugger {
    debugger: Arc<Connection>,
    target: Arc<Mutex<TargetEnd>>,
    thread: Mutex<Option<JoinHandle<()>>>,
    terminated: AtomicBool,
}

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

/// Message d'une erreur Oracle (celui de la base s'il y en a un).
fn message(e: &oracle::Error) -> String {
    e.db_error()
        .map_or_else(|| e.to_string(), |db| db.message().to_string())
}

impl Drop for OracleDebugger {
    fn drop(&mut self) {
        // Déconnexion hors du fil appelant (elle peut attendre le réseau).
        crate::session::release_later(self.debugger.clone());
    }
}

impl OracleDebugger {
    /// Ouvre les deux sessions, lance le bloc dans la cible et attend son démarrage ; les
    /// points d'arrêt sont posés avant le premier pas.
    pub async fn start(
        config: &ConnectionConfig,
        password: Option<&str>,
        block: String,
        breakpoints: Vec<DebugBreakpoint>,
    ) -> Result<(Arc<Self>, DebugState)> {
        let login = Login::new(config, password.unwrap_or_default())?;
        blocking(move || Self::start_blocking(&login, block, &breakpoints)).await
    }

    fn start_blocking(
        login: &Login,
        block: String,
        breakpoints: &[DebugBreakpoint],
    ) -> Result<(Arc<Self>, DebugState)> {
        let target = open(login)?;
        let debugger = open(login)?;
        // Cible : sortie DBMS_OUTPUT, blocs anonymes compilés avec les informations de
        // débogage, puis session de débogage créée (son identifiant pour l'attachement).
        let _ = target.execute("BEGIN DBMS_OUTPUT.ENABLE(NULL); END;", &[]);
        let _ = target.execute("ALTER SESSION SET PLSQL_DEBUG = TRUE", &[]);
        let mut init = target
            .statement("BEGIN :id := DBMS_DEBUG.INITIALIZE(NULL, 0); DBMS_DEBUG.DEBUG_ON(TRUE, FALSE); END;")
            .build()
            .map_err(sql_error)?;
        init.bind("id", &OracleType::Varchar2(128))
            .map_err(sql_error)?;
        init.execute(&[]).map_err(sql_error)?;
        let id: String = init.bind_value("id").map_err(sql_error)?;
        drop(init);
        debugger
            .execute("BEGIN DBMS_DEBUG.ATTACH_SESSION(:1, 0); END;", &[&id])
            .map_err(sql_error)?;

        // Le programme, sur un fil à part : bloqué tant que le débogueur ne l'avance pas.
        let end = Arc::new(Mutex::new(TargetEnd::default()));
        let shared = end.clone();
        let thread = std::thread::Builder::new()
            .name("datanuki-debug-target".into())
            .spawn(move || {
                let result = target.execute(&block, &[]);
                let _ = target.execute("BEGIN DBMS_DEBUG.DEBUG_OFF; END;", &[]);
                let output = output_lines(&target);
                // Rien de ce que le programme n'a pas validé ne reste.
                let _ = target.rollback();
                *lock(&shared) = TargetEnd {
                    done: true,
                    error: result.err().map(|e| message(&e)),
                    output,
                };
            })
            .map_err(|e| err!(Task).detail(e))?;
        let this = Arc::new(Self {
            debugger: Arc::new(debugger),
            target: end,
            thread: Mutex::new(Some(thread)),
            terminated: AtomicBool::new(false),
        });
        // Bloc invalide (erreur de compilation) : la cible a déjà fini, sans démarrer.
        std::thread::sleep(Duration::from_millis(150));
        if lock(&this.target).done {
            return Ok((this.clone(), this.finish("exit".into())));
        }
        let limited = this.debugger.set_call_timeout(Some(START_TIMEOUT)).is_ok();
        let started = this.call(&format!("dbms_debug.synchronize(ri, {INFO})"));
        if limited {
            let _ = this.debugger.set_call_timeout(None);
        }
        let mut state = started?;
        if !state.terminated {
            state.rejected = breakpoints
                .iter()
                .filter(|b| !this.set_breakpoint(b))
                .cloned()
                .collect();
        }
        Ok((this, state))
    }

    /// Exécute un bloc de `STATE` (appel donné) et lit l'état.
    fn call(&self, call: &str) -> Result<DebugState> {
        let sql = STATE.replace("{CALL}", call);
        let mut stmt = self.debugger.statement(&sql).build().map_err(sql_error)?;
        for name in ["status", "reason", "owner", "name", "kind"] {
            stmt.bind(name, &OracleType::Varchar2(128))
                .map_err(sql_error)?;
        }
        for name in ["terminated", "line"] {
            stmt.bind(name, &OracleType::Int64).map_err(sql_error)?;
        }
        stmt.bind("stack", &OracleType::Varchar2(32767))
            .map_err(sql_error)?;
        stmt.execute(&[]).map_err(sql_error)?;
        let text = |name: &str| -> Result<Option<String>> {
            stmt.bind_value::<_, Option<String>>(name)
                .map_err(sql_error)
        };
        let number = |name: &str| -> Result<Option<i64>> {
            stmt.bind_value::<_, Option<i64>>(name).map_err(sql_error)
        };
        let status = text("status")?.unwrap_or_default();
        if status != "ok" {
            return Err(err!(Sql).detail(format!("DBMS_DEBUG : {status}")));
        }
        let reason = text("reason")?.unwrap_or_default();
        if number("terminated")?.unwrap_or(0) != 0 {
            return Ok(self.finish(reason));
        }
        let current = DebugFrame {
            unit: unit_of(
                text("owner")?.as_deref(),
                text("name")?.as_deref(),
                text("kind")?.as_deref(),
            ),
            line: number("line")?.unwrap_or(0).max(0) as u32,
        };
        let frames = parse_backtrace(&text("stack")?.unwrap_or_default(), &current);
        Ok(DebugState {
            terminated: false,
            reason,
            frames,
            ..DebugState::default()
        })
    }

    /// Programme terminé : attend la fin de la cible (bornée), puis sa sortie et son erreur.
    fn finish(&self, reason: String) -> DebugState {
        self.terminated.store(true, Ordering::SeqCst);
        let deadline = Instant::now() + END_TIMEOUT;
        while !lock(&self.target).done && Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(50));
        }
        if lock(&self.target).done {
            if let Some(thread) = lock(&self.thread).take() {
                let _ = thread.join();
            }
        }
        let mut end = lock(&self.target);
        DebugState {
            terminated: true,
            reason,
            frames: Vec::new(),
            output: std::mem::take(&mut end.output),
            error: end.error.take(),
            rejected: Vec::new(),
        }
    }

    /// Pose un point d'arrêt (ligne exécutable la plus proche) ; `false` s'il est refusé.
    fn set_breakpoint(&self, breakpoint: &DebugBreakpoint) -> bool {
        let Some((namespace, kind)) = unit_constants(&breakpoint.unit.kind) else {
            return false;
        };
        let sql = format!(
            "DECLARE pi dbms_debug.program_info; bp BINARY_INTEGER; r BINARY_INTEGER;
             BEGIN
               pi.owner := :owner; pi.name := :name; pi.dblink := NULL;
               pi.namespace := {namespace}; pi.libunittype := {kind}; pi.entrypointname := NULL;
               r := dbms_debug.set_breakpoint(pi, :line, bp, 1, 0);
               :ok := CASE WHEN r = dbms_debug.success THEN 1 ELSE 0 END;
             END;"
        );
        let run = || -> std::result::Result<bool, oracle::Error> {
            let mut stmt = self.debugger.statement(&sql).build()?;
            stmt.bind("owner", &breakpoint.unit.owner)?;
            stmt.bind("name", &breakpoint.unit.name)?;
            stmt.bind("line", &(breakpoint.line as i64))?;
            stmt.bind("ok", &OracleType::Int64)?;
            stmt.execute(&[])?;
            Ok(stmt.bind_value::<_, Option<i64>>("ok")? == Some(1))
        };
        run().unwrap_or(false)
    }

    pub async fn step(self: &Arc<Self>, action: DebugAction) -> Result<DebugState> {
        if self.terminated.load(Ordering::SeqCst) {
            return Err(err!(Unsupported).subject("debugger-ended"));
        }
        let this = self.clone();
        blocking(move || {
            this.call(&format!(
                "dbms_debug.continue(ri, {}, {INFO})",
                break_flags(action)
            ))
        })
        .await
    }

    /// Pose des points d'arrêt en cours de débogage ; renvoie ceux refusés.
    pub async fn add_breakpoints(
        self: &Arc<Self>,
        breakpoints: Vec<DebugBreakpoint>,
    ) -> Result<Vec<DebugBreakpoint>> {
        let this = self.clone();
        blocking(move || {
            Ok(breakpoints
                .into_iter()
                .filter(|b| !this.set_breakpoint(b))
                .collect())
        })
        .await
    }

    /// Valeurs de variables (paramètres, variables locales) d'un niveau de la pile.
    pub async fn values(
        self: &Arc<Self>,
        frame: u32,
        names: Vec<String>,
    ) -> Result<Vec<DebugValue>> {
        let this = self.clone();
        blocking(move || {
            let sql = "DECLARE v VARCHAR2(4000); r BINARY_INTEGER;
                 BEGIN
                   r := dbms_debug.get_value(:name, :frame, v, NULL);
                   :value := v;
                   :status := CASE r
                     WHEN dbms_debug.success THEN 'ok'
                     WHEN dbms_debug.error_nullvalue THEN 'null'
                     WHEN dbms_debug.error_no_debug_info THEN 'no-debug-info'
                     WHEN dbms_debug.error_no_such_object THEN 'unknown'
                     WHEN dbms_debug.error_bogus_frame THEN 'bad-frame'
                     ELSE TO_CHAR(r) END;
                 END;";
            let mut out = Vec::new();
            for name in names {
                let mut stmt = this.debugger.statement(sql).build().map_err(sql_error)?;
                // Nom tel que la base l'enregistre : en majuscules, sauf entre guillemets.
                let wanted = if name.starts_with('"') {
                    name.trim_matches('"').to_string()
                } else {
                    name.to_uppercase()
                };
                stmt.bind("name", &wanted).map_err(sql_error)?;
                stmt.bind("frame", &(frame as i64)).map_err(sql_error)?;
                stmt.bind("value", &OracleType::Varchar2(4000))
                    .map_err(sql_error)?;
                stmt.bind("status", &OracleType::Varchar2(64))
                    .map_err(sql_error)?;
                stmt.execute(&[]).map_err(sql_error)?;
                out.push(DebugValue {
                    name,
                    value: stmt.bind_value("value").map_err(sql_error)?,
                    status: stmt
                        .bind_value::<_, Option<String>>("status")
                        .map_err(sql_error)?
                        .unwrap_or_default(),
                });
            }
            Ok(out)
        })
        .await
    }

    /// Arrête le programme (s'il tourne encore) et détache le débogueur.
    pub async fn stop(self: &Arc<Self>) -> Result<DebugState> {
        let this = self.clone();
        blocking(move || {
            if !this.terminated.load(Ordering::SeqCst) {
                let _ = this.call("dbms_debug.continue(ri, dbms_debug.abort_execution, 0)");
            }
            let _ = this
                .debugger
                .execute("BEGIN DBMS_DEBUG.DETACH_SESSION; END;", &[]);
            Ok(this.finish("abort".into()))
        })
        .await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn unit(name: &str, kind: &str) -> Option<DebugUnit> {
        Some(DebugUnit {
            owner: "HR".into(),
            name: name.into(),
            kind: kind.into(),
        })
    }

    #[test]
    fn pile_la_plus_recente_d_abord() {
        let current = DebugFrame {
            unit: unit("RAISE_SALARY", "PROCEDURE"),
            line: 12,
        };
        // Ordre de DBMS_DEBUG : du bloc anonyme vers l'arrêt ; retourné.
        let text = "||| 3\nHR|PAYROLL|PACKAGE BODY|40\nHR|RAISE_SALARY|PROCEDURE|12\n";
        let frames = parse_backtrace(&text.replace("| 3", "|3"), &current);
        assert_eq!(frames[0], current);
        assert_eq!(frames[1].unit, unit("PAYROLL", "PACKAGE BODY"));
        assert_eq!(
            frames[2],
            DebugFrame {
                unit: None,
                line: 3
            }
        );
        // Déjà dans le bon ordre : gardé.
        let text = "HR|RAISE_SALARY|PROCEDURE|12\n|||3\n";
        assert_eq!(parse_backtrace(text, &current)[0], current);
        // Pile vide : l'arrêt seul.
        assert_eq!(parse_backtrace("", &current), vec![current]);
    }

    #[test]
    fn constantes_de_dbms_debug() {
        assert_eq!(
            unit_constants("package body"),
            Some((
                "dbms_debug.namespace_pkg_body",
                "dbms_debug.libunittype_package_body"
            ))
        );
        assert!(unit_constants("VIEW").is_none());
        assert_eq!(break_flags(DebugAction::Continue), "0");
        assert!(break_flags(DebugAction::StepInto).contains("break_any_call"));
        // Le bloc d'état ne garde aucun gabarit non remplacé.
        assert!(!STATE.replace("{CALL}", "x").contains('{'));
    }
}
