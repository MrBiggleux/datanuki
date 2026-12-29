//! Oracle (crate `oracle`, ODPI-C compilé avec l'application). Le client Oracle (Instant
//! Client) est chargé à la première connexion : s'il manque, l'erreur le dit clairement.
//! Les messages DBMS_OUTPUT sont relevés après chaque instruction.

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use async_trait::async_trait;
use oracle::sql_type::OracleType;
use oracle::{Connection, Connector, Privilege, SqlValue};
use tokio::sync::mpsc::{Sender, UnboundedSender};

use crate::driver::{
    first_keyword, missing, next_cursor, pageable, Canceller, Driver, ScanItem, SCAN_BATCH,
};
use crate::notifications::{ListenRequest, Notification, NotifyMessage};
use crate::plan::{self, OraclePlanRow, Plan};
use crate::types::*;
use crate::{err, Error, ErrorCode, Result};

pub struct OracleDriver {
    link: Arc<Link>,
    /// Colonnes d'identité (GENERATED … AS IDENTITY) : Oracle 12c et suivants.
    identity_columns: bool,
    /// `all_tab_cols.virtual_column` (Oracle 11g et plus).
    virtual_columns: bool,
    /// Validation manuelle. OCI reste toujours sans validation automatique (la connexion,
    /// partagée avec l'annulation, ne peut plus en changer) : en automatique, le pilote
    /// valide lui-même après chaque modification.
    manual: bool,
    /// Vues du dictionnaire avec leurs colonnes, pour l'auto-complétion : lues une fois.
    dictionary: Option<Vec<TableColumns>>,
}

/// Inactivité après laquelle la connexion est vérifiée avant l'appel suivant (un pare-feu ou
/// un profil Oracle peut fermer une connexion restée longtemps sans servir).
const IDLE_CHECK: Duration = Duration::from_secs(60);

/// Délai de la vérification : une connexion morte sans avoir été fermée ne répond plus.
const PING_TIMEOUT: Duration = Duration::from_secs(5);

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

/// Connexion d'un pilote, partagée avec l'annulation (`OracleCanceller`) : rouverte avant
/// l'appel suivant quand elle a été coupée (pare-feu, délai d'inactivité du profil, serveur
/// redémarré), comme celle de SQL Server. Sans cela, tout appel suivant, COMMIT et ROLLBACK
/// compris, échouerait (DPI-1010) jusqu'à la déconnexion.
struct Link {
    /// Toujours présente : vidée seulement par `Drop`, qui la ferme hors du fil appelant.
    conn: Mutex<Option<Arc<Connection>>>,
    login: Login,
    /// Schéma courant posé par `use_schema`, reposé à la réouverture.
    schema: Mutex<Option<String>>,
    last_used: Mutex<Instant>,
    broken: AtomicBool,
    /// Modification exécutée en validation manuelle depuis le dernier COMMIT / ROLLBACK : une
    /// réouverture la perd (le serveur annule la transaction de la session coupée).
    in_tx: AtomicBool,
    /// Transaction perdue à la réouverture, pas encore signalée (l'appel qui a rouvert a pu
    /// être abandonné en route : délai de `Sessions::in_transaction`).
    lost: AtomicBool,
    /// Curseurs gardés ouverts, du plus ancien au plus récent (`MAX_CURSORS` au plus).
    cursors: Mutex<Vec<OracleCursor>>,
}

/// Requête dont la suite n'a pas encore été lue : un curseur Oracle n'occupe pas la connexion et
/// ne garde aucun verrou, il survit aux instructions suivantes.
struct OracleCursor {
    id: CursorId,
    rows: oracle::ResultSet<'static, oracle::Row>,
    types: Vec<OracleType>,
    /// Ligne lue en trop pour savoir s'il en restait.
    pending: Option<Row>,
}

impl OracleCursor {
    fn read(&mut self, max_rows: usize) -> std::result::Result<CursorRows, oracle::Error> {
        let mut rows: Vec<Row> = self.pending.take().into_iter().collect();
        while rows.len() <= max_rows {
            let Some(row) = self.rows.next() else {
                return Ok(CursorRows { rows, more: false });
            };
            rows.push(
                row?.sql_values()
                    .iter()
                    .zip(&self.types)
                    .map(|(v, ty)| value(ty, v))
                    .collect(),
            );
        }
        self.pending = rows.pop();
        Ok(CursorRows { rows, more: true })
    }
}

/// Curseurs gardés au plus par connexion (`OPEN_CURSORS` est souvent limité à 300 par session).
const MAX_CURSORS: usize = 10;

/// Curseur qui ne peut plus être lu, sans que la requête soit en cause : trop ancien (ORA-01555),
/// invalidé (ORA-01002), table changée (ORA-08103), heure avec fuseau (ORA-01805, voir `query`).
fn stale_cursor(e: &oracle::Error) -> bool {
    matches!(e.oci_code(), Some(1555 | 1002 | 8103 | 1805))
}

/// Fermeture de la connexion hors du fil qui relâche le pilote (fermeture de la feuille,
/// connexion de plus expirée, lecteur du catalogue) : OCI envoie la déconnexion et attend la
/// réponse, et une connexion coupée sans prévenir (pare-feu, mise en veille du poste) peut la
/// faire attendre des minutes. Fermée sur le fil de l'interface, elle figeait l'application.
impl Drop for Link {
    fn drop(&mut self) {
        let conn = self
            .conn
            .get_mut()
            .unwrap_or_else(|e| e.into_inner())
            .take();
        let cursors = std::mem::take(self.cursors.get_mut().unwrap_or_else(|e| e.into_inner()));
        if let Some(conn) = conn {
            crate::session::release_later((cursors, conn));
        }
    }
}

impl Link {
    fn current(&self) -> Arc<Connection> {
        lock(&self.conn)
            .clone()
            .expect("connexion Oracle présente tant que le lien existe")
    }

    /// Aller-retour borné (`PING_TIMEOUT`) : la connexion répond-elle encore ?
    async fn alive(&self) -> Result<bool> {
        let conn = self.current();
        blocking(move || {
            let limited = conn.set_call_timeout(Some(PING_TIMEOUT)).is_ok();
            let alive = conn.ping().is_ok();
            if limited {
                let _ = conn.set_call_timeout(None);
            }
            Ok(alive)
        })
        .await
    }

    /// Rouvre la connexion (schéma courant reposé) ; une transaction ouverte est perdue.
    async fn reopen(self: &Arc<Self>) -> Result<()> {
        let link = self.clone();
        // Tout dans le fil bloquant : l'ancienne connexion y est relâchée (sa fermeture
        // peut attendre le réseau), et l'état reste juste si l'appel est abandonné.
        blocking(move || {
            let conn = open(&link.login)?;
            let schema = lock(&link.schema).clone();
            if let Some(name) = schema {
                conn.execute(&format!("ALTER SESSION SET CURRENT_SCHEMA = {name}"), &[])
                    .map_err(sql_error)?;
            }
            let old = lock(&link.conn).replace(Arc::new(conn));
            let cursors = std::mem::take(&mut *lock(&link.cursors));
            drop((cursors, old));
            if link.in_tx.swap(false, Ordering::Relaxed) {
                link.lost.store(true, Ordering::Relaxed);
            }
            link.broken.store(false, Ordering::Relaxed);
            log::warn!("connexion Oracle coupée, rouverte");
            Ok(())
        })
        .await
    }

    /// Avant un appel : connexion vérifiée après une inactivité, rouverte si elle a été
    /// coupée ; une transaction ouverte est alors perdue, ce qui est dit plutôt que
    /// d'exécuter la suite hors d'elle.
    async fn ready(self: &Arc<Self>) -> Result<Arc<Connection>> {
        let idle = lock(&self.last_used).elapsed() >= IDLE_CHECK;
        if idle && !self.broken.load(Ordering::Relaxed) && !self.alive().await? {
            self.broken.store(true, Ordering::Relaxed);
        }
        if self.broken.load(Ordering::Relaxed) {
            self.reopen().await?;
        }
        *lock(&self.last_used) = Instant::now();
        if self.lost.swap(false, Ordering::Relaxed) {
            return Err(err!(TransactionLost));
        }
        Ok(self.current())
    }

    /// Vérification demandée (session inactive) : aller-retour même sans inactivité, et
    /// réouverture si la connexion est coupée ; la transaction perdue est dite tout de suite.
    async fn check(self: &Arc<Self>) -> Result<SessionHealth> {
        if !self.broken.load(Ordering::Relaxed) && !self.alive().await? {
            self.broken.store(true, Ordering::Relaxed);
        }
        let reopened = self.broken.load(Ordering::Relaxed);
        if reopened {
            self.reopen().await?;
        }
        *lock(&self.last_used) = Instant::now();
        Ok(SessionHealth {
            reopened,
            transaction_lost: self.lost.swap(false, Ordering::Relaxed),
        })
    }
}

/// Ouvre une connexion (fil bloquant).
pub(crate) fn open(login: &Login) -> Result<Connection> {
    // Client Oracle chargé depuis le dossier des réglages, s'il y en a un.
    crate::oracle_client::load()?;
    let mut connector = Connector::new(&login.user, &login.password, &login.connect_string);
    connector.external_auth(login.external);
    if let Some(privilege) = login.privilege {
        connector.privilege(match privilege {
            OraclePrivilege::Sysdba => Privilege::Sysdba,
            OraclePrivilege::Sysoper => Privilege::Sysoper,
            OraclePrivilege::Sysbackup => Privilege::Sysbackup,
            OraclePrivilege::Sysdg => Privilege::Sysdg,
            OraclePrivilege::Syskm => Privilege::Syskm,
            OraclePrivilege::Sysrac => Privilege::Sysrac,
            OraclePrivilege::Sysasm => Privilege::Sysasm,
        });
    }
    let conn = connector.connect().map_err(connect_error)?;
    // Messages de DBMS_OUTPUT.PUT_LINE, relevés après chaque instruction.
    conn.execute("BEGIN DBMS_OUTPUT.ENABLE(NULL); END;", &[])
        .map_err(sql_error)?;
    Ok(conn)
}

/// Transaction ouverte dans la session.
fn transaction_open(conn: &Connection) -> Result<bool> {
    // Délai d'appel (client Oracle 18 et plus) : sur une connexion morte, le fil rend la main
    // au lieu d'attendre la fin du délai TCP ; ignoré par les clients plus anciens.
    let limited = conn
        .set_call_timeout(Some(crate::session::TRANSACTION_CHECK))
        .is_ok();
    let id: Result<Option<String>> = conn
        .query_row_as(
            "SELECT dbms_transaction.local_transaction_id FROM dual",
            &[],
        )
        .map_err(sql_error);
    if limited {
        let _ = conn.set_call_timeout(None);
    }
    Ok(id?.is_some())
}

/// Lignes lues par aller-retour pour le catalogue (arborescence, auto-complétion).
const CATALOG_FETCH: u32 = 1_000;

/// Délai par appel pour les synonymes de l'auto-complétion (ALL_SYNONYMS, lente sur certains
/// dictionnaires) : passé ce délai, les tables et vues sont proposées sans eux.
const SYNONYMS_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(20);
/// Délai de lecture des statistiques d'une table (vues du dictionnaire parfois lentes).
const STATS_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(10);

/// Lignes DBMS_OUTPUT relevées au plus après une instruction.
const MAX_OUTPUT_LINES: usize = 10_000;

/// De quoi ouvrir une connexion : compte, mot de passe, chaîne de connexion, privilège
/// (aussi pour la connexion ODPI-C des notifications de changement, `oracle_notify.rs`).
#[derive(Clone)]
pub(crate) struct Login {
    pub user: String,
    pub password: String,
    pub connect_string: String,
    /// Authentification par le système : ni compte ni mot de passe (`/ AS SYSDBA`).
    pub external: bool,
    pub privilege: Option<OraclePrivilege>,
}

impl Login {
    pub(crate) fn new(config: &ConnectionConfig, password: &str) -> Result<Self> {
        // Chaîne gardée telle quelle (descripteur, EZConnect) ; alias TNS remplacé par son
        // descripteur du tnsnames.ora du poste (`tns.rs`), sinon laissé au client Oracle
        // (sa propre configuration, LDAP) ; sans chaîne, EZConnect : //hôte:port/service, ou
        // un descripteur pour un SID (EZConnect ne connaît que les noms de service).
        let connect_string = match config.raw_connection_string() {
            Some(text) if crate::tns::is_alias(text) => {
                crate::tns::resolve(text).unwrap_or_else(|| text.to_string())
            }
            Some(text) => text.to_string(),
            None if config.host.trim().is_empty() => {
                // Connexion importée par un alias TNS que le tnsnames.ora du poste ne
                // connaissait pas encore (Toad, SQL Developer) : l'alias est resté dans
                // « base ». Résolu maintenant que le fichier est trouvé (dossier des
                // réglages…), sinon laissé au client Oracle.
                let alias = config.database.trim();
                if !crate::tns::is_alias(alias) {
                    return Err(missing("host"));
                }
                crate::tns::resolve(alias).unwrap_or_else(|| alias.to_string())
            }
            None => address(config),
        };
        let external = config.integrated;
        let (user, privilege) = config.oracle_account();
        let (user, password) = if external {
            (String::new(), String::new())
        } else {
            (user, password.to_string())
        };
        Ok(Self {
            user,
            password,
            connect_string,
            external,
            privilege,
        })
    }
}

/// Adresse d'une connexion saisie par champs : EZConnect `//hôte:port/service`, ou
/// descripteur `(CONNECT_DATA=(SID=…))` quand la base est désignée par son SID.
fn address(config: &ConnectionConfig) -> String {
    let host = config.host.trim();
    let port = config.port.unwrap_or(1521);
    let target = config.database.trim();
    if config.sid {
        format!(
            "(DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST={host})(PORT={port}))(CONNECT_DATA=(SID={target})))"
        )
    } else {
        format!("//{host}:{port}/{target}")
    }
}

impl OracleDriver {
    /// Code PL/SQL d'un objet (ALL_SOURCE) : les unités demandées, chacune en CREATE OR REPLACE
    /// terminé par `/`.
    async fn plsql_source(&mut self, object: &DbObject, types: &[&str]) -> Result<String> {
        let (schema, name) = (object.schema.clone(), object.name.clone());
        let types: Vec<String> = types.iter().map(|s| s.to_string()).collect();
        self.with(move |conn| {
            let mut parts = Vec::new();
            for source_type in types {
                let rows = conn
                    .query(
                        "SELECT text FROM all_source WHERE owner = :1 AND name = :2
                         AND type = :3 ORDER BY line",
                        &[&schema, &name, &source_type],
                    )
                    .map_err(sql_error)?;
                let text: String = rows
                    .filter_map(|r| {
                        r.ok()
                            .and_then(|r| r.get::<_, Option<String>>(0).ok().flatten())
                    })
                    .collect();
                if !text.is_empty() {
                    parts.push(format!("CREATE OR REPLACE {}\n/\n", text.trim_end()));
                }
            }
            if parts.is_empty() {
                return Err(err!(ObjectNotFound).subject(name));
            }
            Ok(parts.join("\n"))
        })
        .await
    }

    /// Dépendances d'un objet dans les sens demandés : une requête par appel, les branches
    /// de l'autre sens retirées (« Emploie » et « Employé par » sont lus en parallèle, chacun
    /// sur sa connexion).
    async fn dependency_rows(
        &mut self,
        object: &DbObject,
        directions: &[DependencyDirection],
    ) -> Result<Dependencies> {
        let types = match object.kind {
            ObjectKind::Table => "'TABLE'",
            ObjectKind::View => "'VIEW'",
            ObjectKind::MaterializedView => "'MATERIALIZED VIEW', 'TABLE'",
            ObjectKind::Function => "'FUNCTION'",
            ObjectKind::Procedure => "'PROCEDURE'",
            ObjectKind::Package => "'PACKAGE', 'PACKAGE BODY'",
            ObjectKind::Trigger => "'TRIGGER'",
            ObjectKind::Sequence => "'SEQUENCE'",
            ObjectKind::Type => "'TYPE', 'TYPE BODY'",
            ObjectKind::Synonym => "'SYNONYM'",
            _ => return Ok(Dependencies::default()),
        };
        let table = object.kind == ObjectKind::Table;
        let mut branches = Vec::new();
        // Une marque par emplacement (liaison par position) : `{o}` le schéma, `{n}` le nom.
        if directions.contains(&DependencyDirection::Uses) {
            branches.push(format!(
                "SELECT 'uses', d.referenced_owner, d.referenced_name, d.referenced_type,
                   CASE d.type WHEN 'TRIGGER' THEN 'trigger' WHEN 'SYNONYM' THEN 'synonym'
                     ELSE 'code' END, NULL,
                   CASE WHEN d.referenced_type = 'TRIGGER' THEN (SELECT t.table_name
                     FROM all_triggers t WHERE t.owner = d.referenced_owner
                      AND t.trigger_name = d.referenced_name) END
                 FROM all_dependencies d
                 WHERE d.owner = {{o}} AND d.name = {{n}} AND d.type IN ({types})
                   AND d.referenced_owner NOT IN ('SYS', 'PUBLIC')
                   AND NOT (d.referenced_owner = {{o}} AND d.referenced_name = {{n}})"
            ));
            // Clés étrangères : seulement pour une table (ALL_CONSTRAINTS est lente).
            if table {
                branches.push(
                    "SELECT 'uses', p.owner, p.table_name, 'TABLE', 'foreign-key', c.constraint_name, NULL
                     FROM all_constraints c JOIN all_constraints p
                       ON p.owner = c.r_owner AND p.constraint_name = c.r_constraint_name
                     WHERE c.constraint_type = 'R' AND c.owner = {o} AND c.table_name = {n}
                       AND NOT (p.owner = {o} AND p.table_name = {n})"
                        .to_string(),
                );
            }
        }
        if directions.contains(&DependencyDirection::UsedBy) {
            branches.push(format!(
                "SELECT 'used-by', d.owner, d.name, d.type,
                   CASE d.type WHEN 'TRIGGER' THEN 'trigger' WHEN 'SYNONYM' THEN 'synonym'
                     ELSE 'code' END, NULL,
                   CASE WHEN d.type = 'TRIGGER' THEN (SELECT t.table_name FROM all_triggers t
                     WHERE t.owner = d.owner AND t.trigger_name = d.name) END
                 FROM all_dependencies d
                 WHERE d.referenced_owner = {{o}} AND d.referenced_name = {{n}}
                   AND d.referenced_type IN ({types})
                   AND NOT (d.owner = {{o}} AND d.name = {{n}})"
            ));
            if table {
                // `c.r_owner` filtré aussi : sans lui, l'optimiseur parcourt toutes les clés
                // étrangères de la base avant la jointure.
                branches.push(
                    "SELECT 'used-by', c.owner, c.table_name, 'TABLE', 'foreign-key', c.constraint_name, NULL
                     FROM all_constraints c JOIN all_constraints p
                       ON p.owner = c.r_owner AND p.constraint_name = c.r_constraint_name
                     WHERE c.constraint_type = 'R' AND c.r_owner = {o}
                       AND p.owner = {o} AND p.table_name = {n}
                       AND NOT (c.owner = {o} AND c.table_name = {n})"
                        .to_string(),
                );
            }
        }
        let template = branches.join("\n UNION ALL ");
        let mut sql = String::with_capacity(template.len());
        let mut params = Vec::new();
        let mut rest = template.as_str();
        while let Some(at) = rest.find("{o}").into_iter().chain(rest.find("{n}")).min() {
            sql.push_str(&rest[..at]);
            params.push(if &rest[at..at + 3] == "{o}" {
                object.schema.clone()
            } else {
                object.name.clone()
            });
            sql.push_str(&format!(":{}", params.len()));
            rest = &rest[at + 3..];
        }
        sql.push_str(rest);
        let rows = self.rows(sql, params).await?;
        Ok(crate::dependencies::dependency_rows(rows, |kind| {
            Some(match kind {
                "TABLE" => ObjectKind::Table,
                "VIEW" => ObjectKind::View,
                "MATERIALIZED VIEW" => ObjectKind::MaterializedView,
                "FUNCTION" => ObjectKind::Function,
                "PROCEDURE" => ObjectKind::Procedure,
                "PACKAGE" | "PACKAGE BODY" => ObjectKind::Package,
                "TRIGGER" => ObjectKind::Trigger,
                "SEQUENCE" => ObjectKind::Sequence,
                "TYPE" | "TYPE BODY" => ObjectKind::Type,
                "SYNONYM" => ObjectKind::Synonym,
                _ => return None,
            })
        }))
    }

    /// Index, clés étrangères et contraintes CHECK d'une table, seulement les parties
    /// demandées (le concepteur les lit en parallèle, chacune sur sa connexion).
    async fn design(
        &mut self,
        schema: &str,
        table: &str,
        parts: &[DesignPart],
    ) -> Result<TableDesign> {
        let params = vec![schema.to_string(), table.to_string()];
        let text =
            |r: &Vec<Option<String>>, i: usize| r.get(i).cloned().flatten().unwrap_or_default();
        let indexes = if parts.contains(&DesignPart::Indexes) {
            // Hors index de la clé primaire ; ceux d'une contrainte UNIQUE se suppriment avec elle.
            let rows = self
                .rows(
                    "SELECT i.index_name, ic.column_name, i.uniqueness,
                   CASE WHEN EXISTS (SELECT 1 FROM all_constraints k WHERE k.owner = i.table_owner
                     AND k.table_name = i.table_name AND k.index_name = i.index_name
                     AND k.constraint_type = 'U') THEN 'Y' ELSE 'N' END, ic.descend,
                   ie.column_expression
                 FROM all_indexes i
                 JOIN all_ind_columns ic ON ic.index_owner = i.owner
                   AND ic.index_name = i.index_name
                 LEFT JOIN all_ind_expressions ie ON ie.index_owner = i.owner
                   AND ie.index_name = i.index_name AND ie.column_position = ic.column_position
                 WHERE i.table_owner = :1 AND i.table_name = :2 AND i.index_type <> 'LOB'
                   AND NOT EXISTS (SELECT 1 FROM all_constraints k WHERE k.owner = i.table_owner
                     AND k.table_name = i.table_name AND k.index_name = i.index_name
                     AND k.constraint_type = 'P')
                 ORDER BY i.index_name, ic.column_position",
                    params.clone(),
                )
                .await?;
            super::group_indexes(rows.iter().map(|r| {
                let column = index_column(&text(r, 1), &text(r, 5), &text(r, 4));
                (
                    text(r, 0),
                    column,
                    text(r, 2) == "UNIQUE",
                    text(r, 3) == "Y",
                )
            }))
        } else {
            Vec::new()
        };
        let foreign_keys = if parts.contains(&DesignPart::ForeignKeys) {
            // Oracle n'a pas d'action à la modification (ON UPDATE).
            let rows = self
            .rows(
                "SELECT c.constraint_name, cc.column_name, r.owner, r.table_name, rc.column_name,
                   c.delete_rule, 'NO ACTION'
                 FROM all_constraints c
                 JOIN all_cons_columns cc ON cc.owner = c.owner
                   AND cc.constraint_name = c.constraint_name
                 JOIN all_constraints r ON r.owner = c.r_owner
                   AND r.constraint_name = c.r_constraint_name
                 JOIN all_cons_columns rc ON rc.owner = r.owner
                   AND rc.constraint_name = r.constraint_name AND rc.position = cc.position
                 WHERE c.constraint_type = 'R' AND c.owner = :1 AND c.table_name = :2
                 ORDER BY c.constraint_name, cc.position",
                params.clone(),
            )
            .await?;
            super::group_foreign_keys(rows.iter().map(|r| std::array::from_fn(|i| text(r, i))))
        } else {
            Vec::new()
        };
        let checks = if parts.contains(&DesignPart::Checks) {
            // search_condition est un LONG ; les NOT NULL nommés par le système sont des colonnes.
            let rows = self
                .rows(
                    "SELECT constraint_name, search_condition, generated FROM all_constraints
                 WHERE constraint_type = 'C' AND owner = :1 AND table_name = :2
                 ORDER BY constraint_name",
                    params,
                )
                .await?;
            rows.iter()
                .filter(|r| {
                    !(text(r, 2) == "GENERATED NAME"
                        && text(r, 1)
                            .trim_end()
                            .to_ascii_uppercase()
                            .ends_with("IS NOT NULL"))
                })
                .map(|r| CheckInfo {
                    name: text(r, 0),
                    expression: text(r, 1),
                })
                .collect()
        } else {
            Vec::new()
        };
        Ok(TableDesign {
            indexes,
            foreign_keys,
            checks,
            triggers: Vec::new(),
        })
    }

    pub async fn connect(config: &ConnectionConfig, password: &str) -> Result<Self> {
        let login = Login::new(config, password)?;
        let opened = login.clone();
        let conn = blocking(move || open(&opened)).await?;
        let major = conn
            .server_version()
            .map(|(version, _)| version.major())
            .unwrap_or(0);
        let identity_columns = major >= 12;
        let virtual_columns = major >= 11;
        Ok(Self {
            link: Arc::new(Link {
                conn: Mutex::new(Some(Arc::new(conn))),
                login,
                schema: Mutex::new(None),
                last_used: Mutex::new(Instant::now()),
                broken: AtomicBool::new(false),
                in_tx: AtomicBool::new(false),
                lost: AtomicBool::new(false),
                cursors: Mutex::new(Vec::new()),
            }),
            identity_columns,
            virtual_columns,
            manual: false,
            dictionary: None,
        })
    }

    /// Colonne virtuelle (YES / NO) : son expression est dans `data_default`, ce n'est pas une
    /// valeur par défaut. `all_tab_columns` n'a pas `virtual_column` : lue dans
    /// `all_tab_cols` (Oracle 11g et plus), seulement pour les colonnes virtuelles.
    fn virtual_expr(&self) -> &'static str {
        if self.virtual_columns {
            "CASE WHEN v.column_name IS NULL THEN 'NO' ELSE 'YES' END"
        } else {
            "'NO'"
        }
    }

    /// Jointure des colonnes virtuelles du propriétaire `owner` (paramètre), `filter` en plus.
    fn virtual_join(&self, owner: &str, filter: &str) -> String {
        if self.virtual_columns {
            format!(
                "LEFT JOIN (SELECT v.table_name, v.column_name FROM all_tab_cols v
                   WHERE v.owner = {owner} {filter} AND v.virtual_column = 'YES') v
                   ON v.table_name = c.table_name AND v.column_name = c.column_name"
            )
        } else {
            String::new()
        }
    }

    /// Paramètres d'une requête, et ceux de `virtual_join` s'il y en a une.
    fn virtual_params(&self, mut params: Vec<String>, join: &[&str]) -> Vec<String> {
        if self.virtual_columns {
            params.extend(join.iter().map(|p| p.to_string()));
        }
        params
    }

    /// Colonne d'identité (YES / NO) : `identity_column` n'existe pas avant Oracle 12c.
    fn identity_expr(&self) -> &'static str {
        if self.identity_columns {
            "c.identity_column"
        } else {
            "'NO'"
        }
    }

    async fn with<T, F>(&self, work: F) -> Result<T>
    where
        T: Send + 'static,
        F: FnOnce(&Connection) -> Result<T> + Send + 'static,
    {
        let conn = self.link.ready().await?;
        let link = self.link.clone();
        blocking(move || {
            let outcome = work(&conn);
            // Connexion coupée : rouverte avant l'appel suivant.
            if matches!(&outcome, Err(e) if e.code == ErrorCode::ConnectionLost) {
                link.broken.store(true, Ordering::Relaxed);
            }
            outcome
        })
        .await
    }

    /// Modification en validation manuelle : une transaction est (peut-être) ouverte.
    fn track(&self, sql: &str) {
        if self.manual && !crate::session::read_only(sql) {
            self.link.in_tx.store(true, Ordering::Relaxed);
        }
    }

    /// Instruction de la feuille : en cas de connexion trouvée coupée, relancée une fois sur
    /// une connexion rouverte quand c'est sans risque (l'appel n'a pas atteint le serveur,
    /// DPI-1010 / DPI-1080, ou l'instruction ne modifie rien) et qu'aucune transaction n'est
    /// perdue avec elle (dit par `TransactionLost`).
    async fn retrying<F>(&self, sql: &str, work: F) -> Result<StatementResult>
    where
        F: Fn(&Connection) -> Result<StatementResult> + Send + Sync + 'static,
    {
        let open_before = self.link.in_tx.load(Ordering::Relaxed);
        self.track(sql);
        let work = Arc::new(work);
        let first = {
            let work = work.clone();
            self.with(move |conn| work(conn)).await
        };
        match first {
            Err(e)
                if e.code == ErrorCode::ConnectionLost
                    && (not_sent(&e) || crate::session::read_only(sql)) =>
            {
                // Instruction qui ouvrait la transaction : rien de perdu avec elle.
                if !open_before {
                    self.link.in_tx.store(false, Ordering::Relaxed);
                }
                self.link.ready().await?;
                self.track(sql);
                let mut result = self.with(move |conn| work(conn)).await?;
                result.reconnected = true;
                Ok(result)
            }
            other => other,
        }
    }

    /// `execute`, avec un curseur gardé ouvert si `paged` et si la requête s'y prête.
    async fn execute_with(
        &mut self,
        sql: &str,
        max_rows: usize,
        paged: bool,
    ) -> Result<StatementResult> {
        let sql = match sqlplus(sql) {
            Some(SqlPlus::Prompt(text)) => {
                return Ok(StatementResult {
                    messages: vec![text],
                    ..StatementResult::default()
                })
            }
            Some(SqlPlus::Ignored) => return Ok(StatementResult::default()),
            Some(SqlPlus::Exec(block)) => block,
            None => normalize(sql),
        };
        let auto = !self.manual;
        let link = (paged && pageable(&sql)).then(|| self.link.clone());
        self.retrying(&sql.clone(), move |conn| {
            run_statement(conn, &sql, max_rows, auto, link.as_deref())
        })
        .await
    }

    /// Lignes d'une requête de métadonnées, chaque colonne en texte.
    async fn rows(
        &self,
        sql: impl Into<String>,
        params: Vec<String>,
    ) -> Result<Vec<Vec<Option<String>>>> {
        self.rows_within(sql, params, None).await
    }

    /// Distingue, parmi les objets invalides, ceux qui ont des erreurs de compilation (à
    /// corriger) de ceux qu'il suffit de recompiler. ALL_ERRORS n'est lue que s'il y en a ;
    /// illisible ou trop lente, ils restent « invalides ».
    async fn mark_errors(&self, schema: &str, object_type: &str, objects: &mut [DbObject]) {
        if !objects.iter().any(|o| o.invalid) {
            return;
        }
        let rows = self
            .rows_within(
                "SELECT DISTINCT name FROM all_errors
                 WHERE owner = :1 AND type IN (:2, :3) AND attribute = 'ERROR'",
                vec![
                    schema.into(),
                    object_type.into(),
                    format!("{object_type} BODY"),
                ],
                Some(Duration::from_secs(5)),
            )
            .await
            .unwrap_or_default();
        set_errors(objects, &rows);
    }

    /// Tâches de DBMS_SCHEDULER d'un schéma, celles que le compte peut voir (ALL_…). Une tâche
    /// désactivée peut aussi avoir échoué : les deux états sont gardés.
    async fn jobs(&self, schema: &str) -> Result<Vec<DbObject>> {
        let rows = self.rows(JOBS, vec![schema.into()]).await?;
        Ok(rows
            .into_iter()
            .map(|r| {
                DbObject::new(schema, r[0].clone().unwrap_or_default(), ObjectKind::Job)
                    .detail(r[1].clone().unwrap_or_default())
                    .comment(r[2].clone())
                    .state(r[3].as_deref())
                    .state(r[4].as_deref())
            })
            .collect())
    }

    /// Comme `rows`, avec un délai par appel au serveur (client Oracle 18 et plus ; ignoré
    /// par les plus anciens) : une vue du dictionnaire lente ne bloque pas le reste.
    async fn rows_within(
        &self,
        sql: impl Into<String>,
        params: Vec<String>,
        timeout: Option<std::time::Duration>,
    ) -> Result<Vec<Vec<Option<String>>>> {
        let sql: String = sql.into();
        self.with(move |conn| {
            let limited = timeout.is_some() && conn.set_call_timeout(timeout).is_ok();
            let read = || {
                let binds: Vec<&dyn oracle::sql_type::ToSql> = params
                    .iter()
                    .map(|p| p as &dyn oracle::sql_type::ToSql)
                    .collect();
                // Lignes lues par lots de 1 000 (100 par défaut) : les colonnes d'un gros
                // schéma (des dizaines de milliers de lignes) en dix fois moins
                // d'allers-retours, ce qui compte à travers un VPN.
                let mut stmt = conn
                    .statement(&sql)
                    .fetch_array_size(CATALOG_FETCH)
                    .prefetch_rows(CATALOG_FETCH)
                    .build()
                    .map_err(sql_error)?;
                let rows = stmt.query(&binds).map_err(sql_error)?;
                let mut out = Vec::new();
                for row in rows {
                    let row = row.map_err(sql_error)?;
                    out.push(
                        row.sql_values()
                            .iter()
                            .map(|v| v.get::<Option<String>>().ok().flatten())
                            .collect(),
                    );
                }
                Ok(out)
            };
            let out = read();
            if limited {
                let _ = conn.set_call_timeout(None);
            }
            out
        })
        .await
    }

    /// Colonnes (table, colonne) des tables et vues d'un schéma, dans l'ordre des tables.
    /// Vues du dictionnaire accessibles au compte (DICTIONARY) et leurs colonnes
    /// (DICT_COLUMNS), lues une fois par connexion ; sans GV$ ni CDB_ (doublons de V$ et de
    /// DBA_ pour un cluster ou un conteneur). Lentes ou refusées : rien.
    async fn dictionary_views(&mut self) -> Vec<TableColumns> {
        if let Some(views) = &self.dictionary {
            return views.clone();
        }
        let rows = self
            .rows_within(
                "SELECT table_name, column_name FROM dict_columns
                 WHERE table_name NOT LIKE 'GV$%' AND table_name NOT LIKE 'CDB\\_%' ESCAPE '\\'
                 ORDER BY table_name",
                Vec::new(),
                Some(SYNONYMS_TIMEOUT),
            )
            .await;
        // Échec (délai, droits) : rien cette fois, relu à la lecture suivante.
        let Ok(rows) = rows else {
            return Vec::new();
        };
        let views = super::group_columns(rows.into_iter().map(|r| {
            let mut r = r.into_iter();
            (
                r.next().flatten().unwrap_or_default(),
                ObjectKind::View,
                r.next().flatten().unwrap_or_default(),
            )
        }));
        let views: Vec<TableColumns> = views
            .into_iter()
            .map(|view| TableColumns {
                system: true,
                ..view
            })
            .collect();
        self.dictionary = Some(views.clone());
        views
    }

    async fn completion_columns(&self, owner: &str) -> Result<Vec<(String, String)>> {
        Ok(self
            .rows(
                "SELECT table_name, column_name FROM all_tab_columns
                 WHERE owner = :1 AND table_name NOT LIKE 'BIN$%'
                 ORDER BY table_name, column_id",
                vec![owner.to_string()],
            )
            .await?
            .into_iter()
            .map(|r| {
                let mut r = r.into_iter();
                (
                    r.next().flatten().unwrap_or_default(),
                    r.next().flatten().unwrap_or_default(),
                )
            })
            .collect())
    }
}

pub(crate) async fn blocking<T, F>(work: F) -> Result<T>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T> + Send + 'static,
{
    tokio::task::spawn_blocking(work)
        .await
        .map_err(|e| err!(Task).detail(e))?
}

pub(crate) fn connect_error(e: oracle::Error) -> Error {
    // DPI-1047 : bibliothèque du client Oracle introuvable.
    if e.dpi_code() == Some(1047) || e.to_string().contains("DPI-1047") {
        return err!(OracleClientMissing).detail(e);
    }
    let code = match e.oci_code() {
        Some(1017) => ErrorCode::AuthFailed,
        Some(12514 | 12505) => ErrorCode::DatabaseNotFound,
        Some(12154 | 12541 | 12543 | 12545 | 12170) => ErrorCode::Unreachable,
        _ => ErrorCode::Sql,
    };
    Error::new(code).detail(e)
}

/// Vue absente ou interdite pour ce compte : ORA-00942 (aussi renvoyée par Oracle quand le
/// droit de lecture manque) ou ORA-01031.
fn missing_privilege(e: &Error) -> bool {
    e.detail
        .as_deref()
        .is_some_and(|d| d.contains("ORA-00942") || d.contains("ORA-01031"))
}

/// Connexion coupée : fin de communication (ORA-03113, ORA-03114, ORA-03135, ORA-12537,
/// ORA-12547, ORA-12570), délai d'inactivité du profil (ORA-02396), session fermée ou tuée
/// (ORA-01012, ORA-00028), connexion fermée ou rendue inutilisable par le client (DPI-1010,
/// DPI-1080 ; DPI-1067 : délai d'appel dépassé, la connexion est alors fermée).
fn lost_connection(e: &oracle::Error) -> bool {
    matches!(
        e.oci_code(),
        Some(3113 | 3114 | 3135 | 12537 | 12547 | 12570 | 2396 | 1012 | 28)
    ) || matches!(e.dpi_code(), Some(1010 | 1067 | 1080))
}

/// Appel refusé par le client sur une connexion déjà coupée (DPI-1010 : non connecté,
/// DPI-1080 : fermée par une erreur précédente) : rien n'a atteint le serveur.
fn not_sent(e: &Error) -> bool {
    e.detail
        .as_deref()
        .is_some_and(|d| d.contains("DPI-1010") || d.contains("DPI-1080"))
}

pub(crate) fn sql_error(e: oracle::Error) -> Error {
    if lost_connection(&e) {
        return err!(ConnectionLost).detail(e);
    }
    match e.oci_code() {
        Some(1013) => err!(Cancelled),
        _ => err!(Sql).detail(
            e.db_error()
                .map_or_else(|| e.to_string(), |db| db.message().to_string()),
        ),
    }
}

/// Commande SQL*Plus d'un script (une ligne, sans `;`). L'interface les traite elle-même
/// (`parseSqlPlus` de `src/lib/sql/sqlplus.ts` : scripts appelés, messages traduits) ; le
/// pilote, si on les lui envoie, affiche PROMPT, exécute EXEC et ignore les autres plutôt
/// que de les soumettre à Oracle (ORA-00900) ; DESCRIBE est traduit par l'interface en
/// requêtes sur le dictionnaire (`describe.ts`). Même liste que `sqlplusCommand` de
/// `src/lib/sql/split.ts`.
#[derive(Debug, PartialEq)]
enum SqlPlus {
    /// PROMPT : texte affiché dans la console.
    Prompt(String),
    /// EXEC procédure(…) : bloc PL/SQL.
    Exec(String),
    /// @script, REM, SET, SPOOL, EXIT… : sans effet ici.
    Ignored,
}

fn sqlplus(sql: &str) -> Option<SqlPlus> {
    let line = sql.trim();
    // @script, et `$ commande` / `! commande` (HOST abrégé) : sans effet ici.
    if line.starts_with('@') || line.starts_with('$') || line.starts_with('!') {
        return Some(SqlPlus::Ignored);
    }
    let (word, rest) = line
        .split_once(char::is_whitespace)
        .map_or((line, ""), |(w, r)| (w, r.trim()));
    let next = rest
        .split_whitespace()
        .next()
        .unwrap_or_default()
        .to_ascii_lowercase();
    match word.to_ascii_lowercase().as_str() {
        "prompt" | "pro" => Some(SqlPlus::Prompt(rest.to_string())),
        "exec" | "execute" => Some(SqlPlus::Exec(format!(
            "BEGIN {}; END;",
            rest.trim_end_matches(';').trim_end()
        ))),
        // SET TRANSACTION, SET ROLE, SET CONSTRAINTS : du SQL.
        "set"
            if matches!(
                next.as_str(),
                "transaction" | "role" | "constraint" | "constraints"
            ) =>
        {
            None
        }
        "rem" | "remark" | "set" | "spool" | "spo" | "show" | "sho" | "define" | "def"
        | "undefine" | "undef" | "whenever" | "column" | "col" | "ttitle" | "btitle" | "break"
        | "compute" | "clear" | "cl" | "pause" | "host" | "connect" | "conn" | "disconnect"
        | "disc" | "accept" | "acc" | "variable" | "var" | "print" | "timing" | "start" | "sta"
        | "exit" | "quit" | "desc" | "descr" | "descri" | "describ" | "describe" => {
            Some(SqlPlus::Ignored)
        }
        _ => None,
    }
}

/// Objet PL/SQL ou vue créé par l'instruction : propriétaire (s'il est nommé), nom et type
/// tels que les écrit `ALL_ERRORS`.
fn compiled_object(sql: &str) -> Option<(Option<String>, String, String)> {
    let mut words = sql.split_whitespace().peekable();
    if !words.next()?.eq_ignore_ascii_case("create") {
        return None;
    }
    let mut kind = String::new();
    for word in words.by_ref() {
        let lower = word.to_ascii_lowercase();
        match lower.as_str() {
            "or" | "replace" | "editionable" | "noneditionable" | "editioning" | "force"
            | "noforce" | "and" | "compile" => continue,
            "procedure" | "function" | "trigger" | "view" | "package" | "type" => {
                kind = lower.to_uppercase();
                break;
            }
            _ => return None,
        }
    }
    if kind.is_empty() {
        return None;
    }
    if (kind == "PACKAGE" || kind == "TYPE")
        && words.peek().is_some_and(|w| w.eq_ignore_ascii_case("body"))
    {
        words.next();
        kind.push_str(" BODY");
    }
    // Nom, éventuellement qualifié et entre guillemets, jusqu'à une parenthèse ou un espace.
    let rest: String = words.collect::<Vec<_>>().join(" ");
    let mut parts: Vec<String> = Vec::new();
    let mut current = String::new();
    let mut quoted = false;
    let mut was_quoted = false;
    for c in rest.chars() {
        match c {
            '"' => {
                quoted = !quoted;
                was_quoted = true;
            }
            '.' if !quoted => {
                parts.push(name_part(&current, was_quoted));
                current.clear();
                was_quoted = false;
            }
            c if !quoted && (c.is_whitespace() || c == '(' || c == ';') => break,
            c => current.push(c),
        }
    }
    parts.push(name_part(&current, was_quoted));
    let name = parts.pop().filter(|n| !n.is_empty())?;
    Some((parts.pop(), name, kind))
}

/// Nom Oracle : en majuscules sauf entre guillemets.
fn name_part(text: &str, quoted: bool) -> String {
    if quoted {
        text.to_string()
    } else {
        text.to_uppercase()
    }
}

/// Instruction qui recompile un objet Oracle d'après son type (liste fermée : rien d'autre
/// n'est jamais écrit dans l'instruction que les noms, entre guillemets).
pub(crate) fn compile_statement(schema: &str, name: &str, object_type: &str) -> Option<String> {
    let quote = |s: &str| format!("\"{}\"", s.replace('"', "\"\""));
    let object = format!("{}.{}", quote(schema), quote(name));
    let sql = match object_type {
        "PACKAGE" => format!("ALTER PACKAGE {object} COMPILE"),
        "PACKAGE BODY" => format!("ALTER PACKAGE {object} COMPILE BODY"),
        "TYPE" => format!("ALTER TYPE {object} COMPILE"),
        "TYPE BODY" => format!("ALTER TYPE {object} COMPILE BODY"),
        "PROCEDURE" | "FUNCTION" | "TRIGGER" | "VIEW" | "MATERIALIZED VIEW" | "DIMENSION" => {
            format!("ALTER {object_type} {object} COMPILE")
        }
        "SYNONYM" if schema == "PUBLIC" => format!("ALTER PUBLIC SYNONYM {} COMPILE", quote(name)),
        "SYNONYM" => format!("ALTER SYNONYM {object} COMPILE"),
        _ => return None,
    };
    Some(sql)
}

/// État d'un index `i` d'ALL_INDEXES : ALL_OBJECTS le dit VALID même inutilisable. L'état d'un
/// index partitionné (« N/A ») est celui de ses partitions.
const INDEX_STATE: &str = "CASE
    WHEN i.status = 'UNUSABLE' THEN 'unusable'
    WHEN i.status = 'N/A' AND (EXISTS (SELECT 1 FROM all_ind_partitions ip
           WHERE ip.index_owner = i.owner AND ip.index_name = i.index_name AND ip.status = 'UNUSABLE')
         OR EXISTS (SELECT 1 FROM all_ind_subpartitions sp
           WHERE sp.index_owner = i.owner AND sp.index_name = i.index_name AND sp.status = 'UNUSABLE'))
      THEN 'unusable'
    WHEN i.funcidx_status = 'DISABLED' THEN 'disabled' END";

/// État d'une contrainte `k` d'ALL_CONSTRAINTS (désactivée, elle n'est jamais validée).
const CONSTRAINT_STATE: &str = "CASE WHEN k.status = 'DISABLED' THEN 'disabled'
    WHEN k.validated = 'NOT VALIDATED' THEN 'not-validated' END";

/// Genre d'objet de l'arborescence pour un type Oracle recompilable.
fn invalid_kind(object_type: &str) -> Option<ObjectKind> {
    Some(match object_type {
        "PACKAGE" | "PACKAGE BODY" => ObjectKind::Package,
        "TYPE" | "TYPE BODY" => ObjectKind::Type,
        "PROCEDURE" => ObjectKind::Procedure,
        "FUNCTION" => ObjectKind::Function,
        "TRIGGER" => ObjectKind::Trigger,
        "VIEW" => ObjectKind::View,
        "MATERIALIZED VIEW" => ObjectKind::MaterializedView,
        "SYNONYM" => ObjectKind::Synonym,
        _ => return None,
    })
}

/// Erreur d'ALL_ERRORS : ligne, position, texte, nature (« ERROR » ou « WARNING »).
fn compile_error(r: &[Option<String>]) -> CompileError {
    let number = |v: &Option<String>| v.as_deref().and_then(|v| v.parse().ok()).unwrap_or(0);
    CompileError {
        line: number(&r[0]),
        position: number(&r[1]),
        text: r[2].as_deref().unwrap_or_default().trim().to_string(),
        warning: r[3].as_deref() == Some("WARNING"),
    }
}

/// Package ou type d'une ligne (nom, état de la spécification, état du corps ou NULL) :
/// invalide si l'une de ses parties l'est.
fn object_with_body(schema: &str, kind: ObjectKind, r: &[Option<String>]) -> DbObject {
    let invalid = |i: usize| r[i].as_deref() == Some("INVALID");
    let mut object = DbObject::new(schema, r[0].clone().unwrap_or_default(), kind);
    object.invalid = invalid(1) || invalid(2);
    // Corps sans spécification visible (droits) ou l'inverse : une seule partie, sans sous-niveau.
    if r[1].is_some() && r[2].is_some() {
        object.parts = [(SourcePart::Spec, 1), (SourcePart::Body, 2)]
            .map(|(part, i)| ObjectPart {
                part,
                invalid: invalid(i),
            })
            .to_vec();
    }
    object
}

/// Marque en erreur les objets invalides nommés dans `errors` (une ligne par nom).
fn set_errors(objects: &mut [DbObject], errors: &[Vec<Option<String>>]) {
    let names: HashSet<&str> = errors.iter().filter_map(|r| r[0].as_deref()).collect();
    for object in objects {
        if object.invalid
            && names.contains(object.name.as_str())
            && !object.states.contains(&ObjectState::Error)
        {
            object.states.insert(0, ObjectState::Error);
        }
    }
}

/// Unités d'un objet (type, état) dans l'ordre de `types`, chacune avec ses erreurs (type,
/// ligne, position, texte, nature) ; les homonymes d'un autre type sont laissés de côté.
fn compiled_units(
    types: &[&str],
    units: &[Vec<Option<String>>],
    errors: &[Vec<Option<String>>],
) -> Vec<CompiledUnit> {
    types
        .iter()
        .filter_map(|t| {
            let unit = units.iter().find(|r| r[0].as_deref() == Some(t))?;
            Some(CompiledUnit {
                object_type: t.to_string(),
                valid: unit[1].as_deref() != Some("INVALID"),
                errors: errors
                    .iter()
                    .filter(|e| e[0].as_deref() == Some(t))
                    .map(|e| compile_error(&e[1..]))
                    .collect(),
            })
        })
        .collect()
}

/// Objets invalides (nom, type) avec leurs erreurs (nom, type, ligne, position, texte,
/// nature) ; les types qui ne se recompilent pas sont laissés de côté.
pub(crate) fn invalid_rows(
    schema: &str,
    objects: Vec<Vec<Option<String>>>,
    errors: Vec<Vec<Option<String>>>,
) -> Vec<InvalidObject> {
    objects
        .into_iter()
        .filter_map(|r| {
            let name = r[0].clone().unwrap_or_default();
            let object_type = r[1].clone().unwrap_or_default();
            let kind = invalid_kind(&object_type)?;
            let mut object = DbObject::new(schema, name.clone(), kind);
            object.invalid = true;
            let errors = errors
                .iter()
                .filter(|e| e[0].as_deref() == Some(&name) && e[1].as_deref() == Some(&object_type))
                .map(|e| compile_error(&e[2..]))
                .collect();
            Some(InvalidObject {
                object,
                object_type,
                errors,
            })
        })
        .collect()
}

/// Instruction exécutée sur la connexion (requête lue, sinon exécutée et validée en
/// validation automatique), avec les messages DBMS_OUTPUT.
fn run_statement(
    conn: &Connection,
    sql: &str,
    max_rows: usize,
    auto: bool,
    keep: Option<&Link>,
) -> Result<StatementResult> {
    let mut stmt = conn
        .statement(sql)
        .fetch_array_size(500)
        .build()
        .map_err(sql_error)?;
    let mut result = StatementResult::default();
    // Validation automatique : après une modification, un bloc PL/SQL ou un SELECT …
    // FOR UPDATE (verrous) ; une simple requête n'ouvre pas de transaction.
    let commit = auto && (!stmt.is_query() || sql.to_ascii_lowercase().contains(" for update"));
    if stmt.is_query() {
        drop(stmt);
        query(conn, sql, max_rows, &mut result, keep)?;
    } else {
        stmt.execute(&[]).map_err(sql_error)?;
        if stmt.is_dml() {
            result.affected = Some(stmt.row_count().map_err(sql_error)?);
        }
        // Créé avec des erreurs de compilation (objet INVALID) : signalé comme une
        // erreur, avec celles d'ALL_ERRORS.
        if let Some(warning) = conn.last_warning() {
            if warning.oci_code() == Some(24344) {
                return Err(compilation_error(conn, sql, &warning));
            }
        }
    }
    if commit {
        conn.commit().map_err(sql_error)?;
    }
    result.messages = output_lines(conn);
    Ok(result)
}

/// Erreurs de compilation de l'objet créé par `sql` (ORA-24344), comme SHOW ERRORS de
/// SQL*Plus : « ligne/colonne message ».
fn compilation_error(conn: &Connection, sql: &str, warning: &oracle::Error) -> Error {
    let message = warning
        .db_error()
        .map_or_else(|| warning.to_string(), |db| db.message().to_string());
    let Some((owner, name, kind)) = compiled_object(sql) else {
        return err!(Sql).detail(message);
    };
    let owner = owner.unwrap_or_default();
    let lines: Vec<String> = conn
        .query_as::<(i64, i64, String)>(
            "SELECT line, position, text FROM all_errors
             WHERE owner = NVL(:1, SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA'))
               AND name = :2 AND type = :3
             ORDER BY sequence",
            &[&owner, &name, &kind],
        )
        .map(|rows| {
            rows.filter_map(|r| r.ok())
                .map(|(line, position, text)| format!("{line}/{position} {}", text.trim()))
                .collect()
        })
        .unwrap_or_default();
    err!(Sql).detail(if lines.is_empty() {
        message
    } else {
        format!("{message}\n{kind} {name}:\n{}", lines.join("\n"))
    })
}

/// Type Oracle d'une variable de liaison (texte sans longueur : 4000).
fn bind_type(bind: &BindVariable) -> OracleType {
    let size = bind.size.unwrap_or(4000);
    match bind.kind {
        BindKind::Number => OracleType::Number(0, -127),
        BindKind::BinaryFloat => OracleType::BinaryFloat,
        BindKind::BinaryDouble => OracleType::BinaryDouble,
        BindKind::Varchar2 => OracleType::Varchar2(size),
        BindKind::Nvarchar2 => OracleType::NVarchar2(size),
        BindKind::Char => OracleType::Char(size),
        BindKind::Nchar => OracleType::NChar(size),
        BindKind::Clob => OracleType::CLOB,
        BindKind::Nclob => OracleType::NCLOB,
        BindKind::Refcursor => OracleType::RefCursor,
    }
}

/// Instruction avec variables de liaison : celles qu'elle cite (`bind_names`) sont liées
/// avec leur valeur, puis relues après l'exécution ; un REFCURSOR ouvert est lu (au plus
/// `max_rows` lignes), comme le ferait PRINT de SQL*Plus.
fn execute_bound(
    conn: &Connection,
    sql: &str,
    max_rows: usize,
    binds: &[BindVariable],
    auto: bool,
) -> Result<StatementResult> {
    let mut stmt = conn
        .statement(sql)
        .fetch_array_size(500)
        .build()
        .map_err(sql_error)?;
    let names: Vec<String> = stmt.bind_names().iter().map(|n| n.to_uppercase()).collect();
    let used: Vec<&BindVariable> = binds
        .iter()
        .filter(|b| names.contains(&b.name.to_uppercase()))
        .collect();
    for bind in &used {
        let ty = bind_type(bind);
        let name = bind.name.as_str();
        match &bind.value {
            Some(value) if bind.kind != BindKind::Refcursor => {
                stmt.bind(name, &(&value.as_str(), &ty))
            }
            _ => stmt.bind(name, &ty),
        }
        .map_err(sql_error)?;
    }
    let mut result = StatementResult::default();
    let commit = auto && (!stmt.is_query() || sql.to_ascii_lowercase().contains(" for update"));
    if stmt.is_query() {
        let rows = stmt.query(&[]).map_err(sql_error)?;
        let columns = columns_of(&rows);
        result.columns = column_metas(&columns);
        let types: Vec<OracleType> = columns.into_iter().map(|(_, ty)| ty).collect();
        fetch(rows, &types, max_rows, &mut result).map_err(sql_error)?;
    } else {
        stmt.execute(&[]).map_err(sql_error)?;
        if stmt.is_dml() {
            result.affected = Some(stmt.row_count().map_err(sql_error)?);
        }
        if let Some(warning) = conn.last_warning() {
            if warning.oci_code() == Some(24344) {
                return Err(compilation_error(conn, sql, &warning));
            }
        }
        for bind in &used {
            let name = bind.name.as_str();
            let mut bound = BoundValue {
                name: bind.name.clone(),
                ..BoundValue::default()
            };
            if bind.kind == BindKind::Refcursor {
                // Curseur non ouvert par l'instruction : rien à lire.
                if let Ok(Some(mut cursor)) =
                    stmt.bind_value::<_, Option<oracle::sql_type::RefCursor>>(name)
                {
                    let mut set = StatementResult::default();
                    let rows = cursor.query().map_err(sql_error)?;
                    let columns = columns_of(&rows);
                    set.columns = column_metas(&columns);
                    let types: Vec<OracleType> = columns.into_iter().map(|(_, ty)| ty).collect();
                    fetch(rows, &types, max_rows, &mut set).map_err(sql_error)?;
                    bound.cursor = Some(Box::new(set));
                }
            } else {
                bound.value = stmt
                    .bind_value::<_, Option<String>>(name)
                    .map_err(sql_error)?;
            }
            result.binds.push(bound);
        }
    }
    if commit {
        conn.commit().map_err(sql_error)?;
    }
    result.messages = output_lines(conn);
    Ok(result)
}

/// Bloc PL/SQL (gardé tel quel) ou instruction SQL (sans `;` final, refusé par Oracle).
/// Plan réel d'une requête : exécutée avec STATISTICS_LEVEL = ALL (toutes ses lignes lues,
/// puis ignorées), puis lecture de V$SQL_PLAN_STATISTICS_ALL pour son curseur (V$SESSION :
/// dernier curseur de la session). `None` pour une instruction qui n'est pas une requête, ou
/// sans droit de lecture sur ces vues (SELECT_CATALOG_ROLE, ou grants sur V_$…).
fn real_plan(conn: &Connection, sql: &str) -> Option<Plan> {
    let stmt = conn.statement(sql).build().ok()?;
    if !stmt.is_query() {
        return None;
    }
    drop(stmt);
    conn.execute("ALTER SESSION SET STATISTICS_LEVEL = ALL", &[])
        .ok()?;
    // Relevé deux fois : le premier paie l'analyse de cette requête, qui compterait sinon.
    let _ = session_counters(conn);
    let before = session_counters(conn);
    let mut after = None;
    let mut run = || -> std::result::Result<(String, i64), oracle::Error> {
        let mut stmt = conn.statement(sql).fetch_array_size(1000).build()?;
        for row in stmt.query(&[])? {
            row?;
        }
        let row = conn.query_row(
            "SELECT prev_sql_id, prev_child_number FROM v$session \
             WHERE sid = SYS_CONTEXT('USERENV', 'SID')",
            &[],
        )?;
        let cursor = (row.get(0)?, row.get(1)?);
        after = session_counters(conn);
        Ok(cursor)
    };
    let cursor = run();
    let _ = conn.execute("ALTER SESSION SET STATISTICS_LEVEL = TYPICAL", &[]);
    let (sql_id, child) = cursor.ok()?;
    let rows = conn
        .query(
            "SELECT id, parent_id, operation, options, object_owner, object_name, cost,
                    cardinality, access_predicates, filter_predicates, last_starts,
                    last_output_rows, last_elapsed_time,
                    NVL(last_cr_buffer_gets, 0) + NVL(last_cu_buffer_gets, 0), last_disk_reads,
                    last_memory_used, last_tempseg_size
             FROM v$sql_plan_statistics_all
             WHERE sql_id = :1 AND child_number = :2 ORDER BY id",
            &[&sql_id, &child],
        )
        .ok()?;
    let mut plan_rows = Vec::new();
    for row in rows {
        let row = row.ok()?;
        plan_rows.push(OraclePlanRow {
            id: row.get(0).ok()?,
            parent_id: row.get(1).ok()?,
            operation: row.get::<_, Option<String>>(2).ok()?.unwrap_or_default(),
            options: row.get(3).ok()?,
            object_owner: row.get(4).ok()?,
            object_name: row.get(5).ok()?,
            cost: row.get(6).ok()?,
            cardinality: row.get(7).ok()?,
            access_predicates: row.get(8).ok()?,
            filter_predicates: row.get(9).ok()?,
            starts: row.get(10).ok()?,
            output_rows: row.get(11).ok()?,
            elapsed_us: row.get(12).ok()?,
            buffer_gets: row.get(13).ok()?,
            disk_reads: row.get(14).ok()?,
            memory_used: row.get(15).ok()?,
            temp_space: row.get(16).ok()?,
        });
    }
    if plan_rows.is_empty() {
        return None;
    }
    let raw = conn
        .query(
            "SELECT plan_table_output FROM TABLE(DBMS_XPLAN.DISPLAY_CURSOR(:1, :2, 'ALLSTATS LAST'))",
            &[&sql_id, &child],
        )
        .map(|rows| {
            rows.filter_map(|r| r.ok().and_then(|r| r.get::<_, Option<String>>(0).ok().flatten()))
                .collect::<Vec<_>>()
                .join("\n")
        })
        .unwrap_or_default();
    let mut plan = plan::from_oracle_rows(&plan_rows, raw).ok()?;
    if let (Some(before), Some(after)) = (before, after) {
        plan.statistics = plan::oracle_statistics(&before, &after, &plan_rows);
    }
    Some(plan)
}

/// Compteurs de la session (autotrace) ; `None` sans droit de lecture sur V$MYSTAT.
fn session_counters(conn: &Connection) -> Option<HashMap<String, f64>> {
    let names: Vec<String> = plan::ORACLE_COUNTERS
        .iter()
        .map(|(name, _)| format!("'{name}'"))
        .collect();
    let rows = conn
        .query(
            &format!(
                "SELECT n.name, s.value FROM v$mystat s JOIN v$statname n \
                 ON n.statistic# = s.statistic# WHERE n.name IN ({})",
                names.join(", ")
            ),
            &[],
        )
        .ok()?;
    rows.map(|row| {
        let row = row.ok()?;
        Some((row.get(0).ok()?, row.get(1).ok()?))
    })
    .collect()
}

fn normalize(sql: &str) -> String {
    let trimmed = sql.trim().trim_end_matches('/').trim_end();
    let keyword = first_keyword(trimmed);
    let upper = trimmed.to_uppercase();
    let plsql = matches!(keyword.as_str(), "begin" | "declare")
        || (keyword == "create"
            && [
                "PROCEDURE",
                "FUNCTION",
                "PACKAGE",
                "TRIGGER",
                "TYPE BODY",
                "TYPE ",
            ]
            .iter()
            .any(|k| {
                upper
                    .split_whitespace()
                    .take(6)
                    .collect::<Vec<_>>()
                    .join(" ")
                    .contains(k.trim())
            }));
    if plsql {
        trimmed.to_string()
    } else {
        trimmed.trim_end_matches(';').trim_end().to_string()
    }
}

fn kind_of(ty: &OracleType) -> ValueKind {
    match ty {
        OracleType::Number(_, _)
        | OracleType::Float(_)
        | OracleType::BinaryFloat
        | OracleType::BinaryDouble
        | OracleType::Int64
        | OracleType::UInt64 => ValueKind::Number,
        OracleType::Date
        | OracleType::Timestamp(_)
        | OracleType::TimestampTZ(_)
        | OracleType::TimestampLTZ(_)
        | OracleType::IntervalDS(_, _)
        | OracleType::IntervalYM(_) => ValueKind::Date,
        OracleType::Varchar2(_)
        | OracleType::NVarchar2(_)
        | OracleType::Char(_)
        | OracleType::NChar(_)
        | OracleType::CLOB
        | OracleType::NCLOB
        | OracleType::Long
        | OracleType::Rowid => ValueKind::Text,
        OracleType::Raw(_) | OracleType::BLOB | OracleType::LongRaw | OracleType::BFILE => {
            ValueKind::Binary
        }
        OracleType::Boolean => ValueKind::Bool,
        OracleType::Json => ValueKind::Json,
        _ => ValueKind::Other,
    }
}

fn value(ty: &OracleType, v: &SqlValue) -> Value {
    if v.is_null().unwrap_or(false) {
        return Value::Null;
    }
    let text = || {
        v.get::<String>()
            .map(Value::Text)
            .unwrap_or_else(|e| Value::Text(format!("<{e}>")))
    };
    match ty {
        OracleType::Number(p, 0) if *p > 0 && *p <= 18 => {
            v.get::<i64>().map(Value::Int).unwrap_or_else(|_| text())
        }
        OracleType::BinaryFloat | OracleType::BinaryDouble => {
            v.get::<f64>().map(Value::Float).unwrap_or_else(|_| text())
        }
        OracleType::Boolean => v.get::<bool>().map(Value::Bool).unwrap_or_else(|_| text()),
        OracleType::Raw(_) | OracleType::BLOB | OracleType::LongRaw => v
            .get::<Vec<u8>>()
            .map(Value::Bytes)
            .unwrap_or_else(|_| text()),
        OracleType::Date => v
            .get::<oracle::sql_type::Timestamp>()
            .map(|t| {
                Value::Text(format!(
                    "{:04}-{:02}-{:02} {:02}:{:02}:{:02}",
                    t.year(),
                    t.month(),
                    t.day(),
                    t.hour(),
                    t.minute(),
                    t.second()
                ))
            })
            .unwrap_or_else(|_| text()),
        _ => text(),
    }
}

/// Schéma courant de la session, demandé au serveur : l'attribut OCI (`current_schema()`)
/// reste vide tant que le client ne l'a pas lui-même défini, ce qui laissait l'onglet sans
/// schéma (auto-complétion et IA sans tables).
fn current_schema(conn: &Connection) -> Result<String> {
    conn.query_row_as::<String>(
        "SELECT SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') FROM dual",
        &[],
    )
    .map_err(sql_error)
}

type Columns = Vec<(String, OracleType)>;

fn columns_of(rows: &oracle::ResultSet<'_, oracle::Row>) -> Columns {
    rows.column_info()
        .iter()
        .map(|c| (c.name().to_string(), c.oracle_type().clone()))
        .collect()
}

fn column_metas(columns: &Columns) -> Vec<ColumnMeta> {
    columns
        .iter()
        .map(|(name, ty)| ColumnMeta::new(name, ty.to_string(), kind_of(ty)))
        .collect()
}

/// Résultat d'une requête. ORA-01805 : le client Oracle ne sait pas convertir une heure avec
/// fuseau (fichiers de fuseaux horaires du client et du serveur de versions différentes) ;
/// relancée avec ces colonnes converties en texte par le serveur.
fn query(
    conn: &Connection,
    sql: &str,
    max_rows: usize,
    result: &mut StatementResult,
    keep: Option<&Link>,
) -> Result<()> {
    let mut columns = Columns::new();
    match run_query(conn, sql, max_rows, result, &mut columns, keep) {
        Err(e) if e.oci_code() == Some(1805) => {
            // Erreur dès l'exécution : colonnes décrites sans ramener de ligne.
            if columns.is_empty() {
                let mut stmt = conn
                    .statement(&format!("SELECT * FROM ({sql}) q WHERE 1 = 0"))
                    .build()
                    .map_err(sql_error)?;
                columns = columns_of(&stmt.query(&[]).map_err(sql_error)?);
            }
            let Some(retry) = zoned_as_text(sql, &columns) else {
                return Err(sql_error(e));
            };
            result.rows.clear();
            result.truncated = false;
            run_query(conn, &retry, max_rows, result, &mut Columns::new(), keep)
                .map_err(sql_error)?;
            // Types d'origine affichés (TIMESTAMP WITH TIME ZONE…), valeurs en texte.
            result.columns = column_metas(&columns);
            Ok(())
        }
        other => other.map_err(sql_error),
    }
}

/// Instruction préparée, lignes ramenées par lots de 500.
fn statement(conn: &Connection, sql: &str) -> Result<oracle::Statement> {
    conn.statement(sql)
        .fetch_array_size(500)
        .build()
        .map_err(sql_error)
}

/// `keep` : lien où garder le curseur s'il reste des lignes à lire.
fn run_query(
    conn: &Connection,
    sql: &str,
    max_rows: usize,
    result: &mut StatementResult,
    columns: &mut Columns,
    keep: Option<&Link>,
) -> std::result::Result<(), oracle::Error> {
    let stmt = conn.statement(sql).fetch_array_size(500).build()?;
    let rows = stmt.into_result_set::<oracle::Row>(&[])?;
    *columns = columns_of(&rows);
    result.columns = column_metas(columns);
    let mut cursor = OracleCursor {
        id: next_cursor(),
        rows,
        types: columns.iter().map(|(_, ty)| ty.clone()).collect(),
        pending: None,
    };
    let page = cursor.read(max_rows)?;
    result.rows = page.rows;
    result.truncated = page.more;
    if let (true, Some(link)) = (page.more, keep) {
        result.cursor = Some(cursor.id);
        let mut cursors = lock(&link.cursors);
        if cursors.len() >= MAX_CURSORS {
            cursors.remove(0);
        }
        cursors.push(cursor);
    }
    Ok(())
}

/// Lignes d'une requête, au plus `max_rows` (au-delà : `truncated`).
fn fetch(
    rows: oracle::ResultSet<'_, oracle::Row>,
    types: &[OracleType],
    max_rows: usize,
    result: &mut StatementResult,
) -> std::result::Result<(), oracle::Error> {
    for row in rows {
        if result.rows.len() >= max_rows {
            result.truncated = true;
            break;
        }
        let row = row?;
        result.rows.push(
            row.sql_values()
                .iter()
                .zip(types)
                .map(|(v, ty)| value(ty, v))
                .collect(),
        );
    }
    Ok(())
}

/// Requête relancée avec ses colonnes TIMESTAMP WITH (LOCAL) TIME ZONE converties en texte
/// par le serveur (TO_CHAR), qui connaît ses propres fuseaux horaires. `None` sans telle
/// colonne, ou si des colonnes portent le même nom (impossibles à désigner).
fn zoned_as_text(sql: &str, columns: &Columns) -> Option<String> {
    let zoned =
        |ty: &OracleType| matches!(ty, OracleType::TimestampTZ(_) | OracleType::TimestampLTZ(_));
    if !columns.iter().any(|(_, ty)| zoned(ty)) {
        return None;
    }
    let mut names = std::collections::HashSet::new();
    if !columns.iter().all(|(name, _)| names.insert(name.as_str())) {
        return None;
    }
    let list: Vec<String> = columns
        .iter()
        .map(|(name, ty)| {
            let quoted = format!("\"{}\"", name.replace('"', "\"\""));
            // Décalage explicite (« +02:00 », jamais un nom de région) : l'interface affiche
            // l'instant dans le fuseau du poste. Fuseau local : celui de la session.
            let value = match ty {
                OracleType::TimestampTZ(_) => format!("q.{quoted}"),
                OracleType::TimestampLTZ(_) => {
                    format!("CAST(q.{quoted} AS TIMESTAMP WITH TIME ZONE)")
                }
                _ => return format!("q.{quoted}"),
            };
            format!("TO_CHAR({value}, 'YYYY-MM-DD HH24:MI:SS.FF TZH:TZM') AS {quoted}")
        })
        .collect();
    Some(format!("SELECT {} FROM ({sql}) q", list.join(", ")))
}

/// Lignes écrites par DBMS_OUTPUT.PUT_LINE depuis le dernier relevé.
pub(crate) fn output_lines(conn: &Connection) -> Vec<String> {
    let mut lines = Vec::new();
    let Ok(mut stmt) = conn
        .statement("BEGIN DBMS_OUTPUT.GET_LINE(:1, :2); END;")
        .build()
    else {
        return lines;
    };
    while lines.len() < MAX_OUTPUT_LINES {
        let ok = stmt.bind(1, &OracleType::Varchar2(32767)).is_ok()
            && stmt.bind(2, &OracleType::Number(0, 0)).is_ok()
            && stmt.execute(&[]).is_ok();
        if !ok || stmt.bind_value::<_, i32>(2).unwrap_or(1) != 0 {
            break;
        }
        lines.push(
            stmt.bind_value::<_, Option<String>>(1)
                .ok()
                .flatten()
                .unwrap_or_default(),
        );
    }
    lines
}

/// Tâches planifiées d'un schéma : planification, commentaire, activité, dernière exécution
/// (ou reprise après des échecs) ratée. Une tâche arrêtée volontairement n'a pas échoué.
const JOBS: &str = "SELECT j.job_name, NVL(j.repeat_interval, j.schedule_name), j.comments,
       CASE WHEN j.state = 'RUNNING' THEN 'running' WHEN j.enabled = 'FALSE' THEN 'disabled' END,
       CASE WHEN j.state = 'RUNNING' THEN NULL
         WHEN j.state IN ('BROKEN', 'FAILED', 'RETRY SCHEDULED', 'CHAIN_STALLED') THEN 'failed'
         WHEN (SELECT MAX(d.status) KEEP (DENSE_RANK LAST ORDER BY d.log_id)
                 FROM all_scheduler_job_run_details d
                WHERE d.owner = j.owner AND d.job_name = j.job_name) = 'FAILED' THEN 'failed' END
     FROM all_scheduler_jobs j WHERE j.owner = :1 ORDER BY j.job_name";

const OBJECT_TYPES: &[(ObjectKind, &str)] = &[
    (ObjectKind::Table, "TABLE"),
    (ObjectKind::View, "VIEW"),
    (ObjectKind::MaterializedView, "MATERIALIZED VIEW"),
    (ObjectKind::Package, "PACKAGE"),
    (ObjectKind::Procedure, "PROCEDURE"),
    (ObjectKind::Function, "FUNCTION"),
    (ObjectKind::Trigger, "TRIGGER"),
    (ObjectKind::Sequence, "SEQUENCE"),
    (ObjectKind::Synonym, "SYNONYM"),
    (ObjectKind::Type, "TYPE"),
    (ObjectKind::Index, "INDEX"),
    (ObjectKind::Job, "JOB"),
];

/// Valeur par défaut d'une colonne, `data_default` (un LONG, lu tel quel) : sans les blancs
/// et retours à la ligne qu'Oracle garde après l'expression. `DEFAULT NULL` (ce qu'écrit
/// Oracle quand la valeur par défaut est retirée) n'en est pas une ; une colonne virtuelle
/// garde son expression dans `data_default`, ce n'est pas non plus une valeur par défaut.
fn column_default(data_default: Option<&str>, virtual_column: bool) -> Option<String> {
    let text = data_default?.trim();
    (!virtual_column && !text.is_empty() && !text.eq_ignore_ascii_case("NULL"))
        .then(|| text.to_string())
}

/// Colonne d'un index telle qu'elle s'écrit dans CREATE INDEX. Descendante ou calculée, Oracle
/// l'indexe par une colonne cachée (`SYS_NC00011$`) : son expression (ALL_IND_EXPRESSIONS) la
/// remplace, sans les guillemets d'une simple colonne (`"TOTAL"`).
fn index_column(column: &str, expression: &str, descend: &str) -> String {
    let expression = expression.trim();
    let name = expression
        .strip_prefix('"')
        .and_then(|e| e.strip_suffix('"'))
        .filter(|e| !e.contains('"'))
        .unwrap_or(expression);
    let shown = if name.is_empty() { column } else { name };
    if descend == "DESC" {
        format!("{shown} DESC")
    } else {
        shown.to_string()
    }
}

fn object_type(kind: ObjectKind) -> Option<&'static str> {
    OBJECT_TYPES
        .iter()
        .find(|(k, _)| *k == kind)
        .map(|(_, t)| *t)
}

#[async_trait]
impl Driver for OracleDriver {
    fn provider(&self) -> Provider {
        Provider::Oracle
    }

    async fn server_info(&mut self) -> Result<ServerInfo> {
        self.with(|conn| {
            let (version, banner) = conn.server_version().map_err(sql_error)?;
            let schema = current_schema(conn)?;
            let edition = banner.lines().next().unwrap_or_default().to_string();
            Ok(ServerInfo {
                version: if edition.is_empty() {
                    format!("Oracle {version}")
                } else {
                    edition
                },
                default_schema: schema,
                database: String::new(),
            })
        })
        .await
    }

    async fn execute(&mut self, sql: &str, max_rows: usize) -> Result<StatementResult> {
        self.execute_with(sql, max_rows, false).await
    }

    async fn execute_paged(&mut self, sql: &str, max_rows: usize) -> Result<StatementResult> {
        self.execute_with(sql, max_rows, true).await
    }

    fn has_cursor(&self, id: CursorId) -> bool {
        lock(&self.link.cursors).iter().any(|c| c.id == id)
    }

    async fn fetch_cursor(&mut self, id: CursorId, max_rows: usize) -> Result<Option<CursorRows>> {
        // Connexion trouvée coupée : rouverte, ses curseurs sont perdus.
        let link = self.link.clone();
        self.with(move |_| {
            let mut cursor = {
                let mut cursors = lock(&link.cursors);
                let Some(at) = cursors.iter().position(|c| c.id == id) else {
                    return Ok(None);
                };
                cursors.remove(at)
            };
            match cursor.read(max_rows) {
                Ok(page) => {
                    if page.more {
                        lock(&link.cursors).push(cursor);
                    }
                    Ok(Some(page))
                }
                Err(e) if stale_cursor(&e) => Ok(None),
                Err(e) => match sql_error(e) {
                    e if e.code == ErrorCode::ConnectionLost => {
                        link.broken.store(true, Ordering::Relaxed);
                        Ok(None)
                    }
                    e => Err(e),
                },
            }
        })
        .await
    }

    async fn close_cursor(&mut self, id: CursorId) {
        let cursor = {
            let mut cursors = lock(&self.link.cursors);
            let at = cursors.iter().position(|c| c.id == id);
            at.map(|at| cursors.remove(at))
        };
        if let Some(cursor) = cursor {
            crate::session::release_later(cursor);
        }
    }

    /// Aucun verrou, connexion libre : le curseur peut attendre longtemps.
    fn cursor_idle(&self) -> Duration {
        Duration::from_secs(15 * 60)
    }

    /// Requête lue par lots de `SCAN_BATCH` lignes, envoyés au fil de l'eau : une grande table
    /// copiée ou exportée ne tient jamais entière en mémoire. Colonnes TIMESTAMP WITH TIME ZONE
    /// converties en texte par le serveur, d'office : ORA-01805 au milieu de la lecture
    /// arriverait après des lignes déjà envoyées.
    async fn scan(&mut self, sql: &str, tx: Sender<ScanItem>) -> Result<()> {
        let sql = normalize(sql);
        self.with(move |conn| {
            let mut columns = Columns::new();
            let mut query = sql.clone();
            let mut stmt = statement(conn, &query)?;
            if !stmt.is_query() {
                return Err(err!(Export).detail("no result set"));
            }
            let mut rows = match stmt.query(&[]) {
                Ok(rows) => {
                    columns = columns_of(&rows);
                    Some(rows)
                }
                Err(e) if e.oci_code() == Some(1805) => None,
                Err(e) => return Err(sql_error(e)),
            };
            if columns.is_empty() {
                let mut empty = statement(conn, &format!("SELECT * FROM ({sql}) q WHERE 1 = 0"))?;
                columns = columns_of(&empty.query(&[]).map_err(sql_error)?);
            }
            let metas = column_metas(&columns);
            let mut retry;
            if let Some(text) = zoned_as_text(&sql, &columns) {
                query = text;
                drop(rows.take());
                retry = statement(conn, &query)?;
                let again = retry.query(&[]).map_err(sql_error)?;
                columns = columns_of(&again);
                rows = Some(again);
            }
            let Some(rows) = rows else {
                return Err(err!(Sql).detail("ORA-01805"));
            };
            if tx.blocking_send(ScanItem::Columns(metas)).is_err() {
                return Ok(());
            }
            let mut batch = Vec::with_capacity(SCAN_BATCH);
            for row in rows {
                let row = row.map_err(sql_error)?;
                batch.push(
                    row.sql_values()
                        .iter()
                        .zip(&columns)
                        .map(|(v, (_, ty))| value(ty, v))
                        .collect(),
                );
                if batch.len() == SCAN_BATCH
                    && tx
                        .blocking_send(ScanItem::Rows(std::mem::take(&mut batch)))
                        .is_err()
                {
                    return Ok(());
                }
            }
            if !batch.is_empty() {
                let _ = tx.blocking_send(ScanItem::Rows(batch));
            }
            Ok(())
        })
        .await
    }

    async fn execute_binds(
        &mut self,
        sql: &str,
        max_rows: usize,
        binds: &[BindVariable],
    ) -> Result<StatementResult> {
        let sql = match sqlplus(sql) {
            Some(SqlPlus::Exec(block)) if !binds.is_empty() => block,
            None if !binds.is_empty() => normalize(sql),
            _ => return self.execute(sql, max_rows).await,
        };
        let binds = binds.to_vec();
        let auto = !self.manual;
        self.retrying(&sql.clone(), move |conn| {
            execute_bound(conn, &sql, max_rows, &binds, auto)
        })
        .await
    }

    async fn explain(&mut self, sql: &str, analyze: bool) -> Result<Plan> {
        let sql = normalize(sql);
        let id = format!("dnk-{}", &uuid::Uuid::new_v4().simple().to_string()[..12]);
        let auto = !self.manual;
        self.with(move |conn| {
            // Plan réel d'une requête (comme l'autotrace de SQL Developer) : exécutée, lignes
            // lues puis ignorées, statistiques relues dans V$SQL_PLAN_STATISTICS_ALL. Faute de
            // droits sur ces vues (ou pour une modification) : plan estimé.
            if analyze {
                if let Some(plan) = real_plan(conn, &sql) {
                    return Ok(plan);
                }
            }
            // EXPLAIN PLAN écrit dans PLAN_TABLE : validé ensuite, sauf dans une transaction
            // ouverte par l'utilisateur en validation manuelle (lignes supprimées à la fin).
            let commit = auto || !transaction_open(conn)?;
            conn.execute(&format!("EXPLAIN PLAN SET STATEMENT_ID = '{id}' FOR {sql}"), &[])
                .map_err(sql_error)?;
            let rows = conn
                .query(
                    "SELECT id, parent_id, operation, options, object_owner, object_name, cost,
                            cardinality, access_predicates, filter_predicates
                     FROM plan_table WHERE statement_id = :1 ORDER BY id",
                    &[&id],
                )
                .map_err(sql_error)?;
            let mut plan_rows = Vec::new();
            for row in rows {
                let row = row.map_err(sql_error)?;
                plan_rows.push(OraclePlanRow {
                    id: row.get(0).map_err(sql_error)?,
                    parent_id: row.get(1).map_err(sql_error)?,
                    operation: row.get::<_, Option<String>>(2).map_err(sql_error)?.unwrap_or_default(),
                    options: row.get(3).map_err(sql_error)?,
                    object_owner: row.get(4).map_err(sql_error)?,
                    object_name: row.get(5).map_err(sql_error)?,
                    cost: row.get(6).map_err(sql_error)?,
                    cardinality: row.get(7).map_err(sql_error)?,
                    access_predicates: row.get(8).map_err(sql_error)?,
                    filter_predicates: row.get(9).map_err(sql_error)?,
                    ..OraclePlanRow::default()
                });
            }
            // Plan au format texte de DBMS_XPLAN, pour copie.
            let raw = conn
                .query(
                    "SELECT plan_table_output FROM TABLE(DBMS_XPLAN.DISPLAY('PLAN_TABLE', :1, 'TYPICAL'))",
                    &[&id],
                )
                .map(|rows| {
                    rows.filter_map(|r| r.ok().and_then(|r| r.get::<_, Option<String>>(0).ok().flatten()))
                        .collect::<Vec<_>>()
                        .join("\n")
                })
                .unwrap_or_default();
            let _ = conn.execute("DELETE FROM plan_table WHERE statement_id = :1", &[&id]);
            if commit {
                conn.commit().map_err(sql_error)?;
            }
            plan::from_oracle_rows(&plan_rows, raw)
        })
        .await
    }

    async fn schemas(&mut self) -> Result<Vec<SchemaInfo>> {
        let current = self.with(current_schema).await?;
        // ALL_USERS liste tous les comptes : seuls ceux dont un objet est visible (droits
        // accordés), plus le compte et le schéma courant, même vides.
        let accessible = "FROM all_users u
             WHERE u.username IN (USER, SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA'))
                OR EXISTS (SELECT 1 FROM all_objects o WHERE o.owner = u.username)
             ORDER BY u.username";
        let rows = match self
            .rows(
                format!("SELECT u.username, u.oracle_maintained {accessible}"),
                vec![],
            )
            .await
        {
            Ok(rows) => rows,
            // Avant 12c : pas de colonne oracle_maintained.
            Err(_) => {
                self.rows(format!("SELECT u.username, 'N' {accessible}"), vec![])
                    .await?
            }
        };
        Ok(rows
            .into_iter()
            .map(|r| {
                let name = r[0].clone().unwrap_or_default();
                SchemaInfo {
                    is_default: name == current,
                    is_system: r[1].as_deref() == Some("Y"),
                    name,
                }
            })
            .collect())
    }

    async fn invalid_objects(&mut self, schema: &str) -> Result<Vec<InvalidObject>> {
        let objects = self
            .rows(
                "SELECT object_name, object_type FROM all_objects
                 WHERE owner = :1 AND status = 'INVALID' ORDER BY object_type, object_name",
                vec![schema.into()],
            )
            .await?;
        let errors = self
            .rows(
                "SELECT name, type, line, position, text, attribute FROM all_errors
                 WHERE owner = :1 ORDER BY name, type, sequence",
                vec![schema.into()],
            )
            .await?;
        Ok(invalid_rows(schema, objects, errors))
    }

    async fn recompile(
        &mut self,
        schema: &str,
        name: &str,
        object_type: &str,
    ) -> Result<CompileOutcome> {
        let sql = compile_statement(schema, name, object_type)
            .ok_or_else(|| err!(Unsupported).subject(object_type))?;
        // Compilé avec des erreurs : avertissement ORA-24344, l'état et les erreurs sont relus.
        self.with(move |conn| conn.execute(&sql, &[]).map(drop).map_err(sql_error))
            .await?;
        let params = vec![
            schema.to_string(),
            name.to_string(),
            object_type.to_string(),
        ];
        let status = self
            .rows(
                "SELECT status FROM all_objects WHERE owner = :1 AND object_name = :2 AND object_type = :3",
                params.clone(),
            )
            .await?;
        let errors = self
            .rows(
                "SELECT line, position, text, attribute FROM all_errors
                 WHERE owner = :1 AND name = :2 AND type = :3 ORDER BY sequence",
                params,
            )
            .await?;
        Ok(CompileOutcome {
            valid: status.first().and_then(|r| r[0].as_deref()) == Some("VALID"),
            errors: errors.iter().map(|r| compile_error(&r[0..])).collect(),
        })
    }

    async fn listen(
        &mut self,
        request: &ListenRequest,
        tx: UnboundedSender<Notification>,
        stop: Arc<AtomicBool>,
    ) -> Result<()> {
        super::oracle_notify::listen(
            self.link.ready().await?,
            request.kind,
            request.sources(),
            request.consumer.clone(),
            request.browse,
            tx,
            stop,
        )
        .await
    }

    async fn notify(&mut self, message: &NotifyMessage) -> Result<()> {
        let message = message.clone();
        self.with(move |conn| super::oracle_notify::send(conn, &message))
            .await
    }

    async fn activity(&mut self) -> Result<Activity> {
        // V$SESSION seule : un compte qui n'a reçu que ce droit (GRANT SELECT ON v_$session)
        // ne lit pas forcément V$SQL, et une jointure échouerait en entier (ORA-00942).
        let rows = self
            .rows(
                "SELECT TO_CHAR(s.sid), s.sid || ',' || s.serial#, s.username, s.program,
                   s.machine, s.schemaname, s.status, s.sql_id,
                   TO_CHAR(s.last_call_et * 1000), s.event, TO_CHAR(s.blocking_session),
                   CASE WHEN s.sid = SYS_CONTEXT('USERENV', 'SID') THEN '1' ELSE '0' END
                 FROM v$session s
                 WHERE s.type = 'USER'
                 ORDER BY CASE s.status WHEN 'ACTIVE' THEN 0 ELSE 1 END, s.sid",
                vec![],
            )
            .await;
        // Sans droit sur V$SESSION (ORA-00942, ORA-01031), Oracle ne montre aucune autre
        // session : liste vide, signalée comme limitée plutôt qu'en erreur.
        let mut rows = match rows {
            Err(e) if missing_privilege(&e) => {
                return Ok(Activity {
                    sessions: Vec::new(),
                    limited: true,
                })
            }
            other => other?,
        };
        // Texte des requêtes en cours, si V$SQL est lisible ; sinon l'identifiant SQL_ID.
        let texts: HashMap<String, String> = self
            .rows(
                "SELECT q.sql_id, MIN(q.sql_text) FROM v$sql q
                 WHERE q.sql_id IN (SELECT sql_id FROM v$session WHERE type = 'USER')
                 GROUP BY q.sql_id",
                vec![],
            )
            .await
            .map(|list| {
                list.into_iter()
                    .filter_map(|r| {
                        let mut r = r.into_iter();
                        Some((r.next()??, r.next()??))
                    })
                    .collect()
            })
            .unwrap_or_default();
        for row in &mut rows {
            if let Some(cell) = row.get_mut(7) {
                if let Some(id) = cell.take() {
                    *cell = Some(texts.get(&id).cloned().unwrap_or(format!("SQL_ID {id}")));
                }
            }
        }
        Ok(Activity {
            sessions: super::activity_rows(rows, |state| state == "ACTIVE"),
            limited: false,
        })
    }

    async fn end_session(&mut self, kill_id: &str, query_only: bool) -> Result<()> {
        if !kill_id.bytes().all(|b| b.is_ascii_digit() || b == b',') {
            return Err(err!(Unsupported).subject(kill_id));
        }
        let sql = if query_only {
            format!("ALTER SYSTEM CANCEL SQL '{kill_id}'")
        } else {
            format!("ALTER SYSTEM KILL SESSION '{kill_id}' IMMEDIATE")
        };
        self.with(move |conn| conn.execute(&sql, &[]).map(drop).map_err(sql_error))
            .await
    }

    async fn use_schema(&mut self, schema: &str) -> Result<()> {
        // Nom simple : majuscules d'Oracle (« hr » désigne HR) ; sinon tel quel, entre
        // guillemets (même règle pour SQL*Plus).
        let name = crate::sqlplus::oracle_name(schema);
        *lock(&self.link.schema) = Some(name.clone());
        self.with(move |conn| {
            conn.execute(&format!("ALTER SESSION SET CURRENT_SCHEMA = {name}"), &[])
                .map(drop)
                .map_err(sql_error)
        })
        .await
    }

    async fn objects(&mut self, schema: &str, kind: ObjectKind) -> Result<Vec<DbObject>> {
        if kind == ObjectKind::Job {
            return self.jobs(schema).await;
        }
        let Some(object_type) = object_type(kind) else {
            return Ok(Vec::new());
        };
        let sql = match kind {
            ObjectKind::Trigger => {
                "SELECT o.object_name, o.status, t.table_name,
                   CASE WHEN t.status = 'DISABLED' THEN 'disabled' END FROM all_objects o
                 JOIN all_triggers t ON t.owner = o.owner AND t.trigger_name = o.object_name
                 WHERE o.owner = :1 AND o.object_type = :2 ORDER BY o.object_name"
                    .to_string()
            }
            ObjectKind::Index => {
                format!(
                    "SELECT o.object_name, o.status, i.table_name, {INDEX_STATE} FROM all_objects o
                     JOIN all_indexes i ON i.owner = o.owner AND i.index_name = o.object_name
                     WHERE o.owner = :1 AND o.object_type = :2 ORDER BY o.object_name"
                )
            }
            ObjectKind::Synonym => {
                "SELECT o.object_name, o.status, s.table_owner || '.' || s.table_name, NULL FROM all_objects o
                 JOIN all_synonyms s ON s.owner = o.owner AND s.synonym_name = o.object_name
                 WHERE o.owner = :1 AND o.object_type = :2 ORDER BY o.object_name"
                    .to_string()
            }
            // Tables et vues : avec leur commentaire.
            ObjectKind::Table | ObjectKind::View => {
                "SELECT o.object_name, o.status, c.comments, NULL FROM all_objects o
                 LEFT JOIN all_tab_comments c ON c.owner = o.owner AND c.table_name = o.object_name
                 WHERE o.owner = :1 AND o.object_type = :2 AND o.object_name NOT LIKE 'BIN$%'
                 ORDER BY o.object_name"
                    .to_string()
            }
            // Erreur de compilation d'une vue matérialisée : absente d'ALL_ERRORS.
            ObjectKind::MaterializedView => {
                "SELECT o.object_name, o.status, c.comments,
                   CASE WHEN v.compile_state = 'COMPILATION_ERROR' THEN 'error'
                     WHEN v.staleness = 'UNUSABLE' THEN 'unusable'
                     WHEN v.staleness = 'STALE' THEN 'stale' END
                 FROM all_objects o
                 LEFT JOIN all_mviews v ON v.owner = o.owner AND v.mview_name = o.object_name
                 LEFT JOIN all_mview_comments c ON c.owner = o.owner AND c.mview_name = o.object_name
                 WHERE o.owner = :1 AND o.object_type = :2 ORDER BY o.object_name"
                    .to_string()
            }
            // Packages et types : avec l'état de leur corps, une autre ligne d'ALL_OBJECTS.
            ObjectKind::Package | ObjectKind::Type => {
                let rows = self
                    .rows(
                        "SELECT object_name,
                           MAX(CASE WHEN object_type NOT LIKE '% BODY' THEN status END),
                           MAX(CASE WHEN object_type LIKE '% BODY' THEN status END)
                         FROM all_objects
                         WHERE owner = :1 AND object_type IN (:2, :3)
                           AND object_name NOT LIKE 'BIN$%'
                         GROUP BY object_name ORDER BY object_name",
                        vec![
                            schema.into(),
                            object_type.into(),
                            format!("{object_type} BODY"),
                        ],
                    )
                    .await?;
                let mut objects: Vec<DbObject> = rows
                    .iter()
                    .map(|r| object_with_body(schema, kind, r))
                    .collect();
                self.mark_errors(schema, object_type, &mut objects).await;
                return Ok(objects);
            }
            _ => {
                "SELECT object_name, status, NULL, NULL FROM all_objects
                 WHERE owner = :1 AND object_type = :2 AND object_name NOT LIKE 'BIN$%'
                 ORDER BY object_name"
                    .to_string()
            }
        };
        let rows = self
            .rows(sql, vec![schema.into(), object_type.into()])
            .await?;
        let mut objects: Vec<DbObject> = rows
            .into_iter()
            .map(|r| {
                let mut object = DbObject::new(schema, r[0].clone().unwrap_or_default(), kind)
                    .state(r[3].as_deref());
                object.invalid = r[1].as_deref() == Some("INVALID");
                match kind {
                    ObjectKind::Trigger | ObjectKind::Index => {
                        object.parent(r[2].clone().unwrap_or_default())
                    }
                    ObjectKind::Table | ObjectKind::View | ObjectKind::MaterializedView => {
                        object.comment(r[2].clone())
                    }
                    _ => object.detail(r[2].clone().unwrap_or_default()),
                }
            })
            .collect();
        self.mark_errors(schema, object_type, &mut objects).await;
        Ok(objects)
    }

    async fn table_states(&mut self, schema: &str) -> Result<Vec<DbObject>> {
        // Une clé primaire désactivée n'a plus d'index : montrée comme une contrainte. Les
        // CHECK sans nom choisi sont les NOT NULL des colonnes, laissés de côté.
        let rows = self
            .rows(
                format!(
                    "SELECT k.constraint_name, k.constraint_type, k.table_name, {CONSTRAINT_STATE},
                       r.owner || '.' || r.table_name
                     FROM all_constraints k
                     LEFT JOIN all_constraints r
                       ON r.owner = k.r_owner AND r.constraint_name = k.r_constraint_name
                     WHERE k.owner = :1 AND k.constraint_type IN ('P', 'U', 'R', 'C')
                       AND (k.status = 'DISABLED' OR k.validated = 'NOT VALIDATED')
                       AND k.table_name NOT LIKE 'BIN$%'
                       AND NOT (k.constraint_type = 'C' AND k.constraint_name LIKE 'SYS_C%')
                     ORDER BY k.table_name, k.constraint_name"
                ),
                vec![schema.into()],
            )
            .await?;
        Ok(rows
            .into_iter()
            .map(|r| {
                let (kind, detail) = match r[1].as_deref() {
                    Some("R") => (
                        ObjectKind::ForeignKey,
                        format!("→ {}", r[4].as_deref().unwrap_or_default()),
                    ),
                    Some("P") => (ObjectKind::Constraint, "PRIMARY KEY".into()),
                    Some("U") => (ObjectKind::Constraint, "UNIQUE".into()),
                    _ => (ObjectKind::Constraint, "CHECK".into()),
                };
                DbObject::new(schema, r[0].clone().unwrap_or_default(), kind)
                    .parent(r[2].clone().unwrap_or_default())
                    .detail(detail)
                    .state(r[3].as_deref())
            })
            .collect())
    }

    async fn columns(&mut self, schema: &str, table: &str) -> Result<Vec<ColumnInfo>> {
        let rows = self
            .rows(
                format!(
                    "SELECT c.column_name,
                   c.data_type || CASE
                     WHEN c.data_type IN ('VARCHAR2', 'NVARCHAR2', 'CHAR', 'NCHAR', 'RAW')
                       THEN '(' || c.char_length || ')'
                     WHEN c.data_type = 'NUMBER' AND c.data_precision IS NOT NULL
                       THEN '(' || c.data_precision || ',' || c.data_scale || ')'
                     ELSE '' END,
                   c.nullable,
                   CASE WHEN EXISTS (SELECT 1 FROM all_constraints k
                     JOIN all_cons_columns kc ON kc.owner = k.owner AND kc.constraint_name = k.constraint_name
                     WHERE k.owner = c.owner AND k.table_name = c.table_name AND k.constraint_type = 'P'
                       AND kc.column_name = c.column_name) THEN 'Y' ELSE 'N' END,
                   {},
                   cc.comments, c.data_default, {}
                 FROM all_tab_columns c
                 LEFT JOIN all_col_comments cc ON cc.owner = c.owner
                   AND cc.table_name = c.table_name AND cc.column_name = c.column_name
                 {}
                 WHERE c.owner = :1 AND c.table_name = :2
                 ORDER BY c.column_id",
                    self.identity_expr(),
                    self.virtual_expr(),
                    self.virtual_join(":3", "AND v.table_name = :4"),
                ),
                self.virtual_params(vec![schema.into(), table.into()], &[schema, table]),
            )
            .await?;
        Ok(rows
            .into_iter()
            .map(|r| ColumnInfo {
                on_update: None,
                name: r[0].clone().unwrap_or_default(),
                data_type: r[1].clone().unwrap_or_default(),
                nullable: r[2].as_deref() == Some("Y"),
                primary_key: r[3].as_deref() == Some("Y"),
                default: column_default(r[6].as_deref(), r[7].as_deref() == Some("YES")),
                auto_increment: r[4].as_deref() == Some("YES"),
                comment: super::comment(r[5].clone()),
            })
            .collect())
    }

    async fn schema_columns(&mut self, schema: &str) -> Result<Vec<TableColumnInfo>> {
        // Colonnes des clés primaires lues une fois pour le schéma (jointure), pas par colonne.
        let rows = self
            .rows(
                format!(
                    "SELECT c.table_name, c.column_name,
                   c.data_type || CASE
                     WHEN c.data_type IN ('VARCHAR2', 'NVARCHAR2', 'CHAR', 'NCHAR', 'RAW')
                       THEN '(' || c.char_length || ')'
                     WHEN c.data_type = 'NUMBER' AND c.data_precision IS NOT NULL
                       THEN '(' || c.data_precision || ',' || c.data_scale || ')'
                     ELSE '' END,
                   c.nullable,
                   CASE WHEN pk.column_name IS NULL THEN 'N' ELSE 'Y' END,
                   {},
                   cc.comments, tc.comments, c.data_default, {}
                 FROM all_tab_columns c
                 LEFT JOIN all_col_comments cc ON cc.owner = c.owner
                   AND cc.table_name = c.table_name AND cc.column_name = c.column_name
                 LEFT JOIN all_tab_comments tc ON tc.owner = c.owner AND tc.table_name = c.table_name
                 LEFT JOIN (SELECT kc.table_name, kc.column_name FROM all_constraints k
                   JOIN all_cons_columns kc ON kc.owner = k.owner AND kc.constraint_name = k.constraint_name
                   WHERE k.owner = :1 AND k.constraint_type = 'P') pk
                   ON pk.table_name = c.table_name AND pk.column_name = c.column_name
                 {}
                 WHERE c.owner = :2 AND c.table_name NOT LIKE 'BIN$%'
                 ORDER BY c.table_name, c.column_id",
                    self.identity_expr(),
                    self.virtual_expr(),
                    self.virtual_join(":3", ""),
                ),
                self.virtual_params(vec![schema.into(), schema.into()], &[schema]),
            )
            .await?;
        Ok(super::group_table_columns(rows.into_iter().map(|r| {
            (
                r[0].clone().unwrap_or_default(),
                super::comment(r[7].clone()),
                ColumnInfo {
                    on_update: None,
                    name: r[1].clone().unwrap_or_default(),
                    data_type: r[2].clone().unwrap_or_default(),
                    nullable: r[3].as_deref() == Some("Y"),
                    primary_key: r[4].as_deref() == Some("Y"),
                    default: column_default(r[8].as_deref(), r[9].as_deref() == Some("YES")),
                    auto_increment: r[5].as_deref() == Some("YES"),
                    comment: super::comment(r[6].clone()),
                },
            )
        })))
    }

    async fn table_objects(
        &mut self,
        schema: &str,
        table: &str,
        kind: ObjectKind,
    ) -> Result<Vec<DbObject>> {
        let sql = match kind {
            ObjectKind::Index => format!(
                "SELECT i.index_name,
                   CASE WHEN EXISTS (SELECT 1 FROM all_constraints k WHERE k.owner = i.owner
                     AND k.index_name = i.index_name AND k.constraint_type = 'P') THEN 'P'
                   WHEN i.uniqueness = 'UNIQUE' THEN 'U' ELSE 'N' END,
                   (SELECT LISTAGG(ic.column_name, ', ') WITHIN GROUP (ORDER BY ic.column_position)
                    FROM all_ind_columns ic WHERE ic.index_owner = i.owner AND ic.index_name = i.index_name),
                   {INDEX_STATE}
                 FROM all_indexes i WHERE i.table_owner = :1 AND i.table_name = :2
                 ORDER BY 2, i.index_name"
            ),
            ObjectKind::ForeignKey => format!(
                "SELECT k.constraint_name, 'N', r.owner || '.' || r.table_name, {CONSTRAINT_STATE}
                 FROM all_constraints k JOIN all_constraints r
                   ON r.owner = k.r_owner AND r.constraint_name = k.r_constraint_name
                 WHERE k.owner = :1 AND k.table_name = :2 AND k.constraint_type = 'R'
                 ORDER BY k.constraint_name"
            ),
            ObjectKind::Constraint => format!(
                "SELECT k.constraint_name, k.constraint_type, NULL, {CONSTRAINT_STATE}
                 FROM all_constraints k
                 WHERE k.owner = :1 AND k.table_name = :2 AND k.constraint_type IN ('C', 'U')
                   AND k.constraint_name NOT LIKE 'SYS_C%' ORDER BY k.constraint_name"
            ),
            ObjectKind::Trigger => {
                "SELECT trigger_name, 'N', triggering_event,
                   CASE WHEN status = 'DISABLED' THEN 'disabled' END FROM all_triggers
                 WHERE table_owner = :1 AND table_name = :2 ORDER BY trigger_name"
                    .to_string()
            }
            _ => return Ok(Vec::new()),
        };
        let mut rows = self.rows(sql, vec![schema.into(), table.into()]).await?;
        // Clé primaire d'abord.
        if kind == ObjectKind::Index {
            rows.sort_by_key(|r| r[1].as_deref() != Some("P"));
        }
        // Index sur une expression : LISTAGG ne sait pas lire ALL_IND_EXPRESSIONS (un LONG).
        let hidden = kind == ObjectKind::Index
            && rows
                .iter()
                .any(|r| r[2].as_deref().is_some_and(|c| c.contains("SYS_NC")));
        let expressions: HashMap<String, String> = if hidden {
            self.design(schema, table, &[DesignPart::Indexes])
                .await?
                .indexes
                .into_iter()
                .map(|i| (i.name, i.columns.join(", ")))
                .collect()
        } else {
            HashMap::new()
        };
        Ok(rows
            .into_iter()
            .map(|r| {
                let flag = r[1].clone().unwrap_or_default();
                let extra = r[0]
                    .as_ref()
                    .and_then(|name| expressions.get(name))
                    .or(r[2].as_ref())
                    .cloned()
                    .unwrap_or_default();
                let object_kind = if kind == ObjectKind::Index && flag == "P" {
                    ObjectKind::PrimaryKey
                } else {
                    kind
                };
                let detail = match kind {
                    ObjectKind::Index if flag == "U" => format!("UNIQUE ({extra})"),
                    ObjectKind::Index => format!("({extra})"),
                    ObjectKind::ForeignKey => format!("→ {extra}"),
                    ObjectKind::Constraint if flag == "U" => "UNIQUE".into(),
                    ObjectKind::Constraint => "CHECK".into(),
                    _ => extra,
                };
                DbObject::new(schema, r[0].clone().unwrap_or_default(), object_kind)
                    .parent(table)
                    .detail(detail)
                    .state(r[3].as_deref())
            })
            .collect())
    }

    async fn completion(&mut self, schema: &str) -> Result<Vec<TableColumns>> {
        // Trois requêtes simples plutôt qu'une jointure des vues du dictionnaire : sur une
        // base aux statistiques du dictionnaire absentes ou anciennes, ALL_TAB_COLUMNS jointe
        // à ALL_VIEWS ou ALL_SYNONYMS peut prendre des minutes, et rien n'était proposé
        // avant la fin. Colonnes des tables et vues d'abord (ALL_TAB_COLUMNS seule).
        let mut owner = schema.to_string();
        let mut columns = self.completion_columns(&owner).await?;
        // Nom simple écrit en minuscules (« hr ») : Oracle le range en majuscules.
        if columns.is_empty() && owner != owner.to_uppercase() {
            let upper = owner.to_uppercase();
            let retried = self.completion_columns(&upper).await?;
            if !retried.is_empty() {
                owner = upper;
                columns = retried;
            }
        }
        // Vues : leurs noms seulement (une liste courte) ; illisibles, elles restent des tables.
        let views: HashSet<String> = self
            .rows(
                "SELECT view_name FROM all_views WHERE owner = :1",
                vec![owner.clone()],
            )
            .await
            .unwrap_or_default()
            .into_iter()
            .filter_map(|r| r.into_iter().next().flatten())
            .collect();
        // Synonymes privés vers une table ou une vue (compte applicatif qui lit les objets
        // d'un autre schéma), avec les colonnes de leur cible ; lents ou refusés : ignorés.
        let synonyms = self
            .rows_within(
                "SELECT s.synonym_name, c.column_name
                 FROM all_synonyms s
                 JOIN all_tab_columns c ON c.owner = s.table_owner AND c.table_name = s.table_name
                 WHERE s.owner = :1 AND s.db_link IS NULL
                 ORDER BY s.synonym_name, c.column_id",
                vec![owner],
                Some(SYNONYMS_TIMEOUT),
            )
            .await
            .unwrap_or_default();
        let mut tables = super::group_columns(columns.into_iter().map(|(table, column)| {
            let kind = if views.contains(&table) {
                ObjectKind::View
            } else {
                ObjectKind::Table
            };
            (table, kind, column)
        }));
        tables.extend(super::group_columns(synonyms.into_iter().map(|r| {
            let mut r = r.into_iter();
            (
                r.next().flatten().unwrap_or_default(),
                ObjectKind::Synonym,
                r.next().flatten().unwrap_or_default(),
            )
        })));
        // Vues du dictionnaire (USER_TABLES, ALL_OBJECTS, DBA_USERS, V$SESSION…) : écrites
        // sans schéma, proposées partout.
        tables.extend(self.dictionary_views().await);
        tables.sort_by(|a, b| a.table.cmp(&b.table));
        Ok(tables)
    }

    async fn routines(&mut self, schema: &str) -> Result<Vec<RoutineName>> {
        // Packages (ceux qui n'ont que des constantes compris) : ALL_PROCEDURES, une ligne par
        // package sans sous-programme nommé. Fonctions, procédures et membres des packages,
        // wrappés compris : ALL_ARGUMENTS (paramètres de premier niveau, position 0 = valeur
        // renvoyée d'une fonction).
        let packages = self
            .rows(
                "SELECT object_name FROM all_procedures
                 WHERE owner = :1 AND object_type = 'PACKAGE' AND procedure_name IS NULL
                 ORDER BY object_name",
                vec![schema.into()],
            )
            .await?;
        let arguments = self
            .rows(
                "SELECT package_name, object_name, overload, position, argument_name
                 FROM all_arguments
                 WHERE owner = :1 AND data_level = 0
                 ORDER BY package_name NULLS FIRST, object_name, overload, sequence",
                vec![schema.into()],
            )
            .await?;
        Ok(routine_rows(packages, arguments))
    }

    async fn comment(&mut self, object: &DbObject) -> Result<Option<String>> {
        let sql = match object.kind {
            ObjectKind::Table | ObjectKind::View => {
                "SELECT comments FROM all_tab_comments WHERE owner = :1 AND table_name = :2"
            }
            ObjectKind::MaterializedView => {
                "SELECT comments FROM all_mview_comments WHERE owner = :1 AND mview_name = :2"
            }
            _ => return Ok(None),
        };
        let rows = self
            .rows(sql, vec![object.schema.clone(), object.name.clone()])
            .await?;
        Ok(super::comment(
            rows.into_iter()
                .next()
                .and_then(|r| r.into_iter().next().flatten()),
        ))
    }

    async fn unit_source(&mut self, unit: &DebugUnit) -> Result<Vec<String>> {
        let rows = self
            .rows(
                "SELECT text FROM all_source WHERE owner = :1 AND name = :2 AND type = :3 ORDER BY line",
                vec![unit.owner.clone(), unit.name.clone(), unit.kind.to_uppercase()],
            )
            .await?;
        Ok(rows
            .into_iter()
            .map(|r| {
                r.into_iter()
                    .next()
                    .flatten()
                    .unwrap_or_default()
                    .trim_end_matches(['\r', '\n'])
                    .to_string()
            })
            .collect())
    }

    async fn table_stats(&mut self, schema: &str, table: &str) -> Result<Option<TableStats>> {
        // ALL_TAB_STATISTICS (10g et plus) : date, lignes, péremption et verrou ; les
        // modifications suivies par la base (ALL_TAB_MODIFICATIONS) sont vidées vers le
        // dictionnaire régulièrement : une estimation.
        let rows = self
            .rows_within(
                "SELECT TO_CHAR(s.last_analyzed, 'YYYY-MM-DD HH24:MI:SS'), s.num_rows, \
                        s.stale_stats, s.stattype_locked, \
                        (SELECT m.inserts + m.updates + m.deletes FROM all_tab_modifications m \
                          WHERE m.table_owner = s.owner AND m.table_name = s.table_name \
                            AND m.partition_name IS NULL AND ROWNUM = 1) \
                 FROM all_tab_statistics s \
                 WHERE s.owner = :1 AND s.table_name = :2 AND s.object_type = 'TABLE'",
                vec![schema.to_string(), table.to_string()],
                Some(STATS_TIMEOUT),
            )
            .await?;
        Ok(rows.into_iter().next().map(|r| {
            let at = |i: usize| r.get(i).cloned().flatten();
            TableStats {
                analyzed: at(0),
                auto_analyzed: None,
                rows: at(1).and_then(|v| v.parse().ok()),
                modified: at(4).and_then(|v| v.parse().ok()),
                stale: at(2).map(|v| v == "YES"),
                locked: Some(at(3).is_some()),
            }
        }))
    }

    async fn dependencies(&mut self, object: &DbObject) -> Result<Dependencies> {
        self.dependency_rows(
            object,
            &[DependencyDirection::Uses, DependencyDirection::UsedBy],
        )
        .await
    }

    async fn dependencies_part(
        &mut self,
        object: &DbObject,
        direction: DependencyDirection,
    ) -> Result<Dependencies> {
        self.dependency_rows(object, &[direction]).await
    }

    async fn table_design(&mut self, schema: &str, table: &str) -> Result<TableDesign> {
        self.design(schema, table, &DesignPart::ALL).await
    }

    async fn table_design_part(
        &mut self,
        schema: &str,
        table: &str,
        part: DesignPart,
    ) -> Result<TableDesign> {
        if part == DesignPart::Triggers {
            return Ok(TableDesign {
                triggers: self.table_triggers(schema, table).await?,
                ..TableDesign::default()
            });
        }
        self.design(schema, table, &[part]).await
    }

    async fn table_triggers(&mut self, schema: &str, table: &str) -> Result<Vec<TriggerInfo>> {
        let params = vec![schema.to_string(), table.to_string()];
        let triggers = self
            .rows(
                "SELECT owner, trigger_name, trigger_type, triggering_event, status
                 FROM all_triggers WHERE table_owner = :1 AND table_name = :2
                 ORDER BY trigger_name",
                params.clone(),
            )
            .await?;
        // Code : ALL_SOURCE (lisible sans privilège particulier), comme `source`.
        let lines = self
            .rows(
                "SELECT s.owner, s.name, s.text FROM all_source s
                 JOIN all_triggers t ON t.owner = s.owner AND t.trigger_name = s.name
                 WHERE s.type = 'TRIGGER' AND t.table_owner = :1 AND t.table_name = :2
                 ORDER BY s.owner, s.name, s.line",
                params,
            )
            .await
            .unwrap_or_default();
        let text =
            |r: &Vec<Option<String>>, i: usize| r.get(i).cloned().flatten().unwrap_or_default();
        let mut sources: HashMap<(String, String), String> = HashMap::new();
        for r in &lines {
            sources
                .entry((text(r, 0), text(r, 1)))
                .or_default()
                .push_str(&text(r, 2));
        }
        Ok(triggers
            .iter()
            .map(|r| {
                let (timing, for_each_row) = super::oracle_trigger_type(&text(r, 2));
                TriggerInfo {
                    name: text(r, 1),
                    timing,
                    events: super::trigger_events(&text(r, 3)),
                    for_each_row,
                    enabled: text(r, 4) == "ENABLED",
                    definition: sources
                        .get(&(text(r, 0), text(r, 1)))
                        .map(|code| format!("CREATE OR REPLACE {}\n/\n", code.trim_end())),
                }
            })
            .collect())
    }

    async fn schema_design(
        &mut self,
        schema: &str,
        tables: &[String],
    ) -> Result<Vec<Option<TableDesign>>> {
        // Mêmes requêtes que `table_design`, pour toutes les tables du schéma à la fois.
        let params = vec![schema.to_string()];
        let text =
            |r: &Vec<Option<String>>, i: usize| r.get(i).cloned().flatten().unwrap_or_default();
        let rows = self
            .rows(
                "SELECT i.table_name, i.index_name, ic.column_name, i.uniqueness,
                   CASE WHEN EXISTS (SELECT 1 FROM all_constraints k WHERE k.owner = i.table_owner
                     AND k.table_name = i.table_name AND k.index_name = i.index_name
                     AND k.constraint_type = 'U') THEN 'Y' ELSE 'N' END, ic.descend,
                   ie.column_expression
                 FROM all_indexes i
                 JOIN all_ind_columns ic ON ic.index_owner = i.owner
                   AND ic.index_name = i.index_name
                 LEFT JOIN all_ind_expressions ie ON ie.index_owner = i.owner
                   AND ie.index_name = i.index_name AND ie.column_position = ic.column_position
                 WHERE i.table_owner = :1 AND i.index_type <> 'LOB'
                   AND NOT EXISTS (SELECT 1 FROM all_constraints k WHERE k.owner = i.table_owner
                     AND k.table_name = i.table_name AND k.index_name = i.index_name
                     AND k.constraint_type = 'P')
                 ORDER BY i.table_name, i.index_name, ic.column_position",
                params.clone(),
            )
            .await?;
        let indexes = super::by_table(rows.iter().map(|r| {
            let column = index_column(&text(r, 2), &text(r, 6), &text(r, 5));
            (
                text(r, 0),
                (
                    text(r, 1),
                    column,
                    text(r, 3) == "UNIQUE",
                    text(r, 4) == "Y",
                ),
            )
        }));
        let rows = self
            .rows(
                "SELECT c.table_name, c.constraint_name, cc.column_name, r.owner, r.table_name,
                   rc.column_name, c.delete_rule, 'NO ACTION'
                 FROM all_constraints c
                 JOIN all_cons_columns cc ON cc.owner = c.owner
                   AND cc.constraint_name = c.constraint_name
                 JOIN all_constraints r ON r.owner = c.r_owner
                   AND r.constraint_name = c.r_constraint_name
                 JOIN all_cons_columns rc ON rc.owner = r.owner
                   AND rc.constraint_name = r.constraint_name AND rc.position = cc.position
                 WHERE c.constraint_type = 'R' AND c.owner = :1
                 ORDER BY c.table_name, c.constraint_name, cc.position",
                params.clone(),
            )
            .await?;
        let keys = super::by_table(
            rows.iter()
                .map(|r| (text(r, 0), std::array::from_fn(|i| text(r, i + 1)))),
        );
        // search_condition est un LONG ; les NOT NULL nommés par le système sont des colonnes.
        let rows = self
            .rows(
                "SELECT table_name, constraint_name, search_condition, generated
                 FROM all_constraints
                 WHERE constraint_type = 'C' AND owner = :1
                 ORDER BY table_name, constraint_name",
                params,
            )
            .await?;
        let checks = super::by_table(
            rows.iter()
                .filter(|r| {
                    !(text(r, 3) == "GENERATED NAME"
                        && text(r, 2)
                            .trim_end()
                            .to_ascii_uppercase()
                            .ends_with("IS NOT NULL"))
                })
                .map(|r| {
                    (
                        text(r, 0),
                        CheckInfo {
                            name: text(r, 1),
                            expression: text(r, 2),
                        },
                    )
                }),
        );
        Ok(super::designs(tables, indexes, keys, checks))
    }

    async fn schema_sources(&mut self, objects: &[DbObject]) -> Result<Vec<Option<String>>> {
        // Code PL/SQL : tout ALL_SOURCE du schéma en une requête ; vues, séquences… :
        // DBMS_METADATA pour toute une sorte d'objets à la fois (objet par objet si elle
        // échoue). Même format que `source`.
        let mut plsql: HashMap<(String, String), String> = HashMap::new();
        let mut ddl: HashMap<(ObjectKind, String), String> = HashMap::new();
        let schemas: HashSet<&str> = objects.iter().map(|o| o.schema.as_str()).collect();
        for schema in schemas {
            let own: Vec<&DbObject> = objects.iter().filter(|o| o.schema == schema).collect();
            if own.iter().any(|o| !plsql_types(o.kind).is_empty()) {
                let rows = self
                    .rows(
                        "SELECT name, type, text FROM all_source WHERE owner = :1
                         ORDER BY name, type, line",
                        vec![schema.to_string()],
                    )
                    .await?;
                for row in rows {
                    let mut row = row.into_iter();
                    let (Some(Some(name)), Some(Some(kind))) = (row.next(), row.next()) else {
                        continue;
                    };
                    let line = row.next().flatten().unwrap_or_default();
                    plsql.entry((name, kind)).or_default().push_str(&line);
                }
            }
            let kinds: HashSet<ObjectKind> = own
                .iter()
                .filter(|o| plsql_types(o.kind).is_empty())
                .map(|o| o.kind)
                .collect();
            for kind in kinds {
                let Some(object_type) = object_type(kind) else {
                    continue;
                };
                let rows = self
                    .rows(
                        "SELECT object_name, DBMS_METADATA.GET_DDL(:2, object_name, owner)
                         FROM all_objects WHERE owner = :1 AND object_type = :3",
                        vec![
                            schema.to_string(),
                            object_type.replace(' ', "_"),
                            object_type.to_string(),
                        ],
                    )
                    .await;
                for row in rows.unwrap_or_default() {
                    if let [Some(name), Some(text)] = row.as_slice() {
                        ddl.insert(
                            (kind, name.clone()),
                            format!("{};\n", text.trim().trim_end_matches(';')),
                        );
                    }
                }
            }
        }
        let mut out = Vec::with_capacity(objects.len());
        for object in objects {
            let types = plsql_types(object.kind);
            if !types.is_empty() {
                let parts: Vec<String> = types
                    .iter()
                    .filter_map(|t| plsql.get(&(object.name.clone(), t.to_string())))
                    .filter(|text| !text.is_empty())
                    .map(|text| format!("CREATE OR REPLACE {}\n/\n", text.trim_end()))
                    .collect();
                out.push((!parts.is_empty()).then(|| parts.join("\n")));
                continue;
            }
            match ddl.remove(&(object.kind, object.name.clone())) {
                Some(text) => out.push(Some(text)),
                None => out.push(self.source(object).await.ok()),
            }
        }
        Ok(out)
    }

    async fn relations(&mut self, schema: &str) -> Result<Vec<Relation>> {
        let rows = self
            .rows(
                "SELECT c.constraint_name, c.owner, c.table_name, cc.column_name,
                   r.owner, r.table_name, rc.column_name
                 FROM all_constraints c
                 JOIN all_cons_columns cc ON cc.owner = c.owner
                   AND cc.constraint_name = c.constraint_name
                 JOIN all_constraints r ON r.owner = c.r_owner
                   AND r.constraint_name = c.r_constraint_name
                 JOIN all_cons_columns rc ON rc.owner = r.owner
                   AND rc.constraint_name = r.constraint_name AND rc.position = cc.position
                 WHERE c.constraint_type = 'R' AND c.owner = :1
                 ORDER BY c.table_name, c.constraint_name, cc.position",
                vec![schema.to_string()],
            )
            .await?;
        Ok(super::group_relations(rows.into_iter().map(|r| {
            std::array::from_fn(|i| r.get(i).cloned().flatten().unwrap_or_default())
        })))
    }

    async fn parameters(&mut self, object: &DbObject) -> Result<Vec<RoutineParameter>> {
        // Première surcharge seulement ; une procédure sans paramètre a une ligne sans type.
        let rows = self
            .rows(
                "SELECT argument_name, data_type, in_out FROM all_arguments
                 WHERE owner = :1 AND object_name = :2 AND package_name IS NULL
                   AND data_level = 0 AND data_type IS NOT NULL
                   AND NVL(overload, '0') = (SELECT NVL(MIN(overload), '0') FROM all_arguments
                     WHERE owner = :3 AND object_name = :4 AND package_name IS NULL)
                 ORDER BY position",
                vec![
                    object.schema.clone(),
                    object.name.clone(),
                    object.schema.clone(),
                    object.name.clone(),
                ],
            )
            .await?;
        Ok(rows
            .into_iter()
            .map(|r| {
                let name = r.first().cloned().flatten().unwrap_or_default();
                let mode = r.get(2).cloned().flatten().unwrap_or_default();
                RoutineParameter {
                    mode: if name.is_empty() {
                        ParameterMode::Return
                    } else {
                        match mode.as_str() {
                            "OUT" => ParameterMode::Out,
                            "IN/OUT" => ParameterMode::InOut,
                            _ => ParameterMode::In,
                        }
                    },
                    name,
                    data_type: r.get(1).cloned().flatten().unwrap_or_default(),
                }
            })
            .collect())
    }

    async fn source_part(&mut self, object: &DbObject, part: SourcePart) -> Result<String> {
        match (plsql_types(object.kind), part) {
            ([_, body], SourcePart::Body) => self.plsql_source(object, &[body]).await,
            ([spec, _], SourcePart::Spec) => self.plsql_source(object, &[spec]).await,
            _ => self.source(object).await,
        }
    }

    async fn compile_state(&mut self, object: &DbObject) -> Result<Vec<CompiledUnit>> {
        let types = match object.kind {
            ObjectKind::View => &["VIEW"][..],
            ObjectKind::MaterializedView => &["MATERIALIZED VIEW"][..],
            kind => plsql_types(kind),
        };
        if types.is_empty() {
            return Ok(Vec::new());
        }
        let params = vec![object.schema.clone(), object.name.clone()];
        let units = self
            .rows(
                "SELECT object_type, status FROM all_objects WHERE owner = :1 AND object_name = :2",
                params.clone(),
            )
            .await?;
        let errors = self
            .rows(
                "SELECT type, line, position, text, attribute FROM all_errors
                 WHERE owner = :1 AND name = :2 ORDER BY type, sequence",
                params,
            )
            .await?;
        Ok(compiled_units(types, &units, &errors))
    }

    async fn source(&mut self, object: &DbObject) -> Result<String> {
        let (schema, name) = (object.schema.clone(), object.name.clone());
        // Code PL/SQL : ALL_SOURCE (lisible sans privilège particulier) ; un package est
        // affiché avec sa spécification et son corps.
        let source_types = plsql_types(object.kind);
        if !source_types.is_empty() {
            return self.plsql_source(object, source_types).await;
        }
        let Some(object_type) =
            object_type(object.kind).or((object.kind == ObjectKind::PrimaryKey).then_some("INDEX"))
        else {
            return Err(err!(Unsupported).subject(&object.name));
        };
        // Tâche planifiée : un « objet procédural », rendu comme un bloc PL/SQL qui la recrée.
        let job = object.kind == ObjectKind::Job;
        let object_type = if job {
            "PROCOBJ".to_string()
        } else {
            object_type.replace(' ', "_")
        };
        self.with(move |conn| {
            let ddl: Option<String> = conn
                .query_row_as(
                    "SELECT DBMS_METADATA.GET_DDL(:1, :2, :3) FROM dual",
                    &[&object_type, &name, &schema],
                )
                .map_err(sql_error)?;
            ddl.map(|d| match job {
                true => format!("{}\n/\n", d.trim().trim_end_matches('/').trim_end()),
                false => format!("{};\n", d.trim().trim_end_matches(';')),
            })
            .ok_or_else(|| err!(ObjectNotFound).subject(name))
        })
        .await
    }

    async fn set_auto_commit(&mut self, on: bool) -> Result<()> {
        self.manual = !on;
        self.link.in_tx.store(false, Ordering::Relaxed);
        Ok(())
    }

    async fn in_transaction(&mut self) -> Result<bool> {
        self.with(transaction_open).await
    }

    async fn check_alive(&mut self) -> Result<SessionHealth> {
        self.link.check().await
    }

    async fn commit(&mut self) -> Result<()> {
        self.with(|conn| conn.commit().map_err(sql_error)).await?;
        self.link.in_tx.store(false, Ordering::Relaxed);
        Ok(())
    }

    async fn rollback(&mut self) -> Result<()> {
        self.with(|conn| conn.rollback().map_err(sql_error)).await?;
        self.link.in_tx.store(false, Ordering::Relaxed);
        Ok(())
    }

    fn canceller(&self) -> Option<Arc<dyn Canceller>> {
        Some(Arc::new(OracleCanceller(self.link.clone())))
    }
}

/// Types d'ALL_SOURCE du code d'un objet PL/SQL (un package : spécification et corps) ;
/// vide pour un objet sans code PL/SQL.
fn plsql_types(kind: ObjectKind) -> &'static [&'static str] {
    match kind {
        ObjectKind::Package => &["PACKAGE", "PACKAGE BODY"],
        ObjectKind::Procedure => &["PROCEDURE"],
        ObjectKind::Function => &["FUNCTION"],
        ObjectKind::Trigger => &["TRIGGER"],
        ObjectKind::Type => &["TYPE", "TYPE BODY"],
        _ => &[],
    }
}

/// Annulation sur la connexion du moment (rouverte depuis, le cas échéant).
struct OracleCanceller(Arc<Link>);

#[async_trait]
impl Canceller for OracleCanceller {
    async fn cancel(&self) -> Result<()> {
        let conn = self.0.current();
        blocking(move || conn.break_execution().map_err(sql_error)).await
    }
}

/// Routines lues dans ALL_PROCEDURES (packages) et ALL_ARGUMENTS (`package_name`,
/// `object_name`, `overload`, `position`, `argument_name`, triées) : une entrée par surcharge.
fn routine_rows(
    packages: Vec<Vec<Option<String>>>,
    arguments: Vec<Vec<Option<String>>>,
) -> Vec<RoutineName> {
    let mut out: Vec<RoutineName> = packages
        .into_iter()
        .filter_map(|r| r.into_iter().next().flatten())
        .map(|name| RoutineName {
            name,
            package: None,
            kind: ObjectKind::Package,
            arguments: Vec::new(),
        })
        .collect();
    let mut key: Option<(Option<String>, String, Option<String>)> = None;
    for r in arguments {
        let cell = |i: usize| r.get(i).cloned().flatten();
        let Some(name) = cell(1) else { continue };
        let this = (cell(0), name.clone(), cell(2));
        if key.as_ref() != Some(&this) {
            out.push(RoutineName {
                name,
                package: this.0.clone(),
                kind: ObjectKind::Procedure,
                arguments: Vec::new(),
            });
            key = Some(this);
        }
        let routine = out.last_mut().expect("routine ajoutée");
        match (cell(3).as_deref(), cell(4)) {
            (Some("0"), _) => routine.kind = ObjectKind::Function,
            (_, Some(argument)) => routine.arguments.push(argument),
            _ => {}
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn colonnes_d_index() {
        assert_eq!(index_column("NOM", "", "ASC"), "NOM");
        assert_eq!(
            index_column("SYS_NC00011$", "\"TOTAL\"", "DESC"),
            "TOTAL DESC"
        );
        assert_eq!(
            index_column("SYS_NC00012$", "LOWER(\"NOM\")", "ASC"),
            "LOWER(\"NOM\")"
        );
        assert_eq!(
            index_column("SYS_NC00013$", "\"A\"||\"B\"", "ASC"),
            "\"A\"||\"B\""
        );
    }

    #[test]
    fn column_defaults() {
        assert_eq!(column_default(Some("0 "), false).as_deref(), Some("0"));
        assert_eq!(
            column_default(Some("'EN COURS'\n"), false).as_deref(),
            Some("'EN COURS'")
        );
        assert_eq!(
            column_default(Some("SYSDATE\n  "), false).as_deref(),
            Some("SYSDATE")
        );
        // Identité : la séquence est gardée, le script DDL la reconnaît.
        assert_eq!(
            column_default(Some("\"HR\".\"ISEQ$$_7342\".nextval"), false).as_deref(),
            Some("\"HR\".\"ISEQ$$_7342\".nextval")
        );
        assert_eq!(column_default(Some("NULL "), false), None);
        assert_eq!(column_default(Some("null"), false), None);
        assert_eq!(column_default(Some("  "), false), None);
        assert_eq!(column_default(None, false), None);
        // Colonne virtuelle : son expression n'est pas une valeur par défaut.
        assert_eq!(column_default(Some("\"PRIX\"*1.2"), true), None);
    }

    #[test]
    fn calls_refused_before_reaching_the_server() {
        let lost = |detail: &str| err!(ConnectionLost).detail(detail);
        assert!(not_sent(&lost(
            "DPI-1080: connection was closed by ORA-3113"
        )));
        assert!(not_sent(&lost("DPI-1010: not connected")));
        // Coupée pendant l'appel : l'instruction a pu passer.
        assert!(!not_sent(&lost(
            "ORA-03113: end-of-file on communication channel"
        )));
        assert!(!not_sent(&err!(ConnectionLost)));
    }

    #[test]
    fn address_by_service_or_sid() {
        let mut config: ConnectionConfig = serde_json::from_value(serde_json::json!({
            "id": "c",
            "name": "Compta",
            "provider": "oracle",
            "host": " srv-compta ",
            "database": "COMPTA",
        }))
        .unwrap();
        assert!(!config.sid);
        assert_eq!(address(&config), "//srv-compta:1521/COMPTA");
        config.sid = true;
        config.port = Some(1522);
        assert_eq!(
            address(&config),
            "(DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=srv-compta)(PORT=1522))(CONNECT_DATA=(SID=COMPTA)))"
        );
        let login = Login::new(&config, "secret").unwrap();
        assert_eq!(login.connect_string, address(&config));
        // Alias TNS d'un import resté dans « base », sans hôte : passé comme alias (au
        // client Oracle, faute de tnsnames.ora sur la machine de test).
        let imported: ConnectionConfig = serde_json::from_value(serde_json::json!({
            "id": "t",
            "name": "Toad",
            "provider": "oracle",
            "database": " COMPTA_PRD.world ",
        }))
        .unwrap();
        let login = Login::new(&imported, "secret").unwrap();
        if crate::tns::resolve("COMPTA_PRD.world").is_none() {
            assert_eq!(login.connect_string, "COMPTA_PRD.world");
        }
        let empty = ConnectionConfig {
            database: "//?".into(),
            ..imported
        };
        assert!(Login::new(&empty, "secret").is_err());
        // Champ absent du fichier enregistré quand il est faux.
        config.sid = false;
        assert!(serde_json::to_value(&config).unwrap().get("sid").is_none());
    }

    #[test]
    fn routines_from_the_dictionary() {
        let row = |cells: &[Option<&str>]| cells.iter().map(|c| c.map(String::from)).collect();
        let packages = vec![row(&[Some("CONSTANTS")]), row(&[Some("EMP_PKG")])];
        let arguments = vec![
            // Procédure autonome sans paramètre : une ligne sans nom.
            row(&[None, Some("SECURE_DML"), None, Some("1"), None]),
            row(&[
                Some("EMP_PKG"),
                Some("ANNUAL_SALARY"),
                None,
                Some("0"),
                None,
            ]),
            row(&[
                Some("EMP_PKG"),
                Some("ANNUAL_SALARY"),
                None,
                Some("1"),
                Some("P_ID"),
            ]),
            row(&[
                Some("EMP_PKG"),
                Some("RAISE"),
                Some("1"),
                Some("1"),
                Some("P_ID"),
            ]),
            row(&[
                Some("EMP_PKG"),
                Some("RAISE"),
                Some("2"),
                Some("1"),
                Some("P_ID"),
            ]),
            row(&[
                Some("EMP_PKG"),
                Some("RAISE"),
                Some("2"),
                Some("2"),
                Some("P_PCT"),
            ]),
        ];
        let routines = routine_rows(packages, arguments);
        let summary: Vec<_> = routines
            .iter()
            .map(|r| {
                (
                    r.package.as_deref(),
                    r.name.as_str(),
                    r.kind,
                    r.arguments.join(","),
                )
            })
            .collect();
        assert_eq!(
            summary,
            vec![
                (None, "CONSTANTS", ObjectKind::Package, String::new()),
                (None, "EMP_PKG", ObjectKind::Package, String::new()),
                (None, "SECURE_DML", ObjectKind::Procedure, String::new()),
                (
                    Some("EMP_PKG"),
                    "ANNUAL_SALARY",
                    ObjectKind::Function,
                    "P_ID".into()
                ),
                (
                    Some("EMP_PKG"),
                    "RAISE",
                    ObjectKind::Procedure,
                    "P_ID".into()
                ),
                (
                    Some("EMP_PKG"),
                    "RAISE",
                    ObjectKind::Procedure,
                    "P_ID,P_PCT".into()
                ),
            ]
        );
    }

    #[test]
    fn packages_with_their_body() {
        let s = |v: &str| Some(v.to_string());
        let pkg = object_with_body(
            "HR",
            ObjectKind::Package,
            &[s("PAY"), s("VALID"), s("INVALID")],
        );
        assert!(pkg.invalid);
        assert_eq!(
            serde_json::to_value(&pkg.parts).unwrap(),
            serde_json::json!([{ "part": "spec" }, { "part": "body", "invalid": true }])
        );
        // Package de constantes : pas de corps, pas de sous-niveau.
        let constants = object_with_body("HR", ObjectKind::Package, &[s("K"), s("VALID"), None]);
        assert!(!constants.invalid && constants.parts.is_empty());
        // En erreur : invalide et cité par ALL_ERRORS (qui garde aussi des avertissements levés).
        let names = [pkg.name.clone(), constants.name.clone()].map(|name| vec![Some(name)]);
        let mut objects = [pkg, constants];
        set_errors(&mut objects, &names);
        assert_eq!(objects[0].states, [ObjectState::Error]);
        assert!(objects[1].states.is_empty());

        let units = compiled_units(
            &["PACKAGE", "PACKAGE BODY"],
            &[
                vec![s("PACKAGE BODY"), s("INVALID")],
                vec![s("SYNONYM"), s("VALID")],
                vec![s("PACKAGE"), s("VALID")],
            ],
            &[vec![
                s("PACKAGE BODY"),
                s("5"),
                s("19"),
                s("PL/SQL: ORA-00942 "),
                s("ERROR"),
            ]],
        );
        assert_eq!(units.len(), 2);
        assert!(units[0].valid && units[0].errors.is_empty());
        assert!(!units[1].valid);
        assert_eq!(
            (units[1].errors[0].line, units[1].errors[0].position),
            (5, 19)
        );
        assert_eq!(units[1].errors[0].text, "PL/SQL: ORA-00942");
    }

    #[test]
    fn invalid_objects_and_their_compilation() {
        assert_eq!(
            compile_statement("HR", "PKG", "PACKAGE BODY").as_deref(),
            Some("ALTER PACKAGE \"HR\".\"PKG\" COMPILE BODY")
        );
        assert_eq!(
            compile_statement("HR", "V\"X", "VIEW").as_deref(),
            Some("ALTER VIEW \"HR\".\"V\"\"X\" COMPILE")
        );
        assert_eq!(
            compile_statement("PUBLIC", "DUAL2", "SYNONYM").as_deref(),
            Some("ALTER PUBLIC SYNONYM \"DUAL2\" COMPILE")
        );
        // Type inconnu ou injection : rien n'est produit.
        assert_eq!(compile_statement("HR", "T", "TABLE; DROP USER X"), None);
        assert_eq!(compile_statement("HR", "T", "TABLE"), None);
        let s = |v: &str| Some(v.to_string());
        let found = invalid_rows(
            "HR",
            vec![
                vec![s("PKG"), s("PACKAGE BODY")],
                vec![s("V_EMP"), s("VIEW")],
                vec![s("CLS"), s("JAVA CLASS")],
            ],
            vec![
                vec![
                    s("PKG"),
                    s("PACKAGE BODY"),
                    s("12"),
                    s("5"),
                    s("PLS-00201: identifier 'X' must be declared "),
                    s("ERROR"),
                ],
                vec![
                    s("PKG"),
                    s("PACKAGE"),
                    s("1"),
                    s("1"),
                    s("autre type"),
                    s("ERROR"),
                ],
                vec![
                    s("V_EMP"),
                    s("VIEW"),
                    s("0"),
                    s("0"),
                    s("ORA-00942"),
                    s("WARNING"),
                ],
            ],
        );
        assert_eq!(found.len(), 2);
        assert_eq!(found[0].object.kind, ObjectKind::Package);
        assert!(found[0].object.invalid);
        assert_eq!(
            found[0].errors,
            vec![CompileError {
                line: 12,
                position: 5,
                text: "PLS-00201: identifier 'X' must be declared".into(),
                warning: false,
            }]
        );
        assert!(found[1].errors[0].warning);
    }

    #[test]
    fn zoned_columns_converted_by_the_server() {
        let columns = vec![
            ("ID".to_string(), OracleType::Number(10, 0)),
            ("CREATED_AT".to_string(), OracleType::TimestampTZ(6)),
            ("SEEN".to_string(), OracleType::TimestampLTZ(3)),
        ];
        assert_eq!(
            zoned_as_text("SELECT * FROM events", &columns).as_deref(),
            Some(
                "SELECT q.\"ID\", \
                 TO_CHAR(q.\"CREATED_AT\", 'YYYY-MM-DD HH24:MI:SS.FF TZH:TZM') AS \"CREATED_AT\", \
                 TO_CHAR(CAST(q.\"SEEN\" AS TIMESTAMP WITH TIME ZONE), \
                 'YYYY-MM-DD HH24:MI:SS.FF TZH:TZM') AS \"SEEN\" \
                 FROM (SELECT * FROM events) q"
            )
        );
        // Sans colonne à fuseau, ou noms en double : pas de nouvelle tentative.
        assert_eq!(
            zoned_as_text("SELECT 1 FROM dual", &columns[..1].to_vec()),
            None
        );
        let twice = vec![columns[1].clone(), columns[1].clone()];
        assert_eq!(zoned_as_text("SELECT a.d, b.d FROM a, b", &twice), None);
    }

    #[test]
    fn sqlplus_commands() {
        assert_eq!(
            sqlplus("PROMPT Release AA.BB.CCCC"),
            Some(SqlPlus::Prompt("Release AA.BB.CCCC".into()))
        );
        assert_eq!(sqlplus("prompt"), Some(SqlPlus::Prompt(String::new())));
        assert_eq!(
            sqlplus("EXEC hr.p(1, 'a');"),
            Some(SqlPlus::Exec("BEGIN hr.p(1, 'a'); END;".into()))
        );
        for command in [
            "SET DEFINE OFF",
            "set serveroutput on",
            "SHOW ERRORS",
            "REM commentaire",
            "@install.sql",
            "@@sous/script",
            "START install",
            "$ del params.sql.tmp",
            "! rm params.sql.tmp",
            "EXIT",
            "DESC employees",
        ] {
            assert_eq!(sqlplus(command), Some(SqlPlus::Ignored), "{command}");
        }
        assert_eq!(sqlplus("SET TRANSACTION READ ONLY"), None);
        assert_eq!(sqlplus("SELECT 1 FROM dual"), None);
        assert_eq!(
            sqlplus("CREATE OR REPLACE PROCEDURE p IS BEGIN NULL; END;"),
            None
        );
    }

    #[test]
    fn compiled_objects() {
        let object = |o: Option<&str>, n: &str, k: &str| {
            Some((o.map(str::to_string), n.to_string(), k.to_string()))
        };
        assert_eq!(
            compiled_object(
                "CREATE OR REPLACE PROCEDURE IHUB_RemoveOnboardingQueue (\n p IN INTEGER) IS"
            ),
            object(None, "IHUB_REMOVEONBOARDINGQUEUE", "PROCEDURE")
        );
        assert_eq!(
            compiled_object("create or replace editionable package body hr.emp_pkg as"),
            object(Some("HR"), "EMP_PKG", "PACKAGE BODY")
        );
        assert_eq!(
            compiled_object("CREATE FUNCTION \"Hr\".\"Get Age\"(d DATE) RETURN NUMBER"),
            object(Some("Hr"), "Get Age", "FUNCTION")
        );
        assert_eq!(
            compiled_object("CREATE OR REPLACE FORCE VIEW v AS SELECT 1 FROM dual"),
            object(None, "V", "VIEW")
        );
        assert_eq!(compiled_object("CREATE TABLE t (a INT)"), None);
        assert_eq!(compiled_object("SELECT 1 FROM dual"), None);
    }

    #[test]
    fn normalize_statements() {
        assert_eq!(normalize("SELECT * FROM dual;"), "SELECT * FROM dual");
        assert_eq!(normalize("BEGIN\n  NULL;\nEND;\n/"), "BEGIN\n  NULL;\nEND;");
        assert_eq!(
            normalize("CREATE OR REPLACE PROCEDURE p AS BEGIN NULL; END;"),
            "CREATE OR REPLACE PROCEDURE p AS BEGIN NULL; END;"
        );
        assert_eq!(
            normalize("create table t (a number);"),
            "create table t (a number)"
        );
    }
}
