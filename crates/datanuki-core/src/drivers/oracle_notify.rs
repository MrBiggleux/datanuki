//! Notifications Oracle (`notifications.rs`) : alertes DBMS_ALERT, tubes DBMS_PIPE, files
//! Advanced Queuing (API AQ de la crate `oracle`) et notifications de changement (CQN / DCN),
//! ces dernières par ODPI-C directement (`odpic-sys`, la bibliothèque que la crate `oracle`
//! compile déjà) : la crate n'expose pas les abonnements.
//!
//! Toutes les écoutes tournent dans un fil bloquant, sur une connexion réservée à l'écoute ;
//! l'attente côté serveur est courte (une seconde au plus) pour voir l'arrêt demandé.

use std::sync::atomic::AtomicBool;
use std::sync::Arc;
use std::time::Duration;

use oracle::sql_type::{Object, OracleType};
use oracle::Connection;
use tokio::sync::mpsc::UnboundedSender;

use super::oracle::{blocking, sql_error, Login};
use crate::notifications::{self, hex, ListenKind, Notification, NotificationField, NotifyMessage};
use crate::types::{ConnectionConfig, OraclePrivilege};
use crate::{err, Error, ErrorCode, Result};

/// Attente côté serveur d'un tour de boucle, en secondes (DBMS_ALERT, DBMS_PIPE, AQ).
const WAIT_SECONDS: u32 = 1;

/* Alertes (DBMS_ALERT) */

/// Écoute des alertes nommées : `DBMS_ALERT.REGISTER` puis `WAITANY` en boucle.
pub(super) fn listen_alerts(
    conn: &Connection,
    names: &[String],
    tx: &UnboundedSender<Notification>,
    stop: &AtomicBool,
) -> Result<()> {
    for name in names {
        conn.execute("BEGIN DBMS_ALERT.REGISTER(:1); END;", &[name])
            .map_err(sql_error)?;
    }
    let result = wait_alerts(conn, tx, stop);
    // Désinscription (validée : l'inscription vit dans la session jusque-là).
    let _ = conn.execute("BEGIN DBMS_ALERT.REMOVEALL; END;", &[]);
    let _ = conn.commit();
    result
}

fn wait_alerts(
    conn: &Connection,
    tx: &UnboundedSender<Notification>,
    stop: &AtomicBool,
) -> Result<()> {
    let mut stmt = conn
        .statement("BEGIN DBMS_ALERT.WAITANY(:1, :2, :3, :4); END;")
        .build()
        .map_err(sql_error)?;
    while !notifications::stopped(stop) {
        stmt.execute(&[
            &OracleType::Varchar2(128),
            &OracleType::Varchar2(1800),
            &OracleType::Int64,
            &WAIT_SECONDS,
        ])
        .map_err(sql_error)?;
        // 0 : alerte reçue ; 1 : délai écoulé.
        let status: i64 = stmt.bind_value(3).map_err(sql_error)?;
        if status == 0 {
            let name: String = stmt.bind_value(1).map_err(sql_error)?;
            let message: Option<String> = stmt.bind_value(2).map_err(sql_error)?;
            let _ = tx.send(Notification::new(
                ListenKind::OracleAlert,
                name,
                message.filter(|m| !m.is_empty()),
            ));
        }
    }
    Ok(())
}

/* Tubes (DBMS_PIPE) */

/// Bloc qui reçoit un message d'un tube et déballe tous ses éléments en texte, un par ligne
/// (types de `DBMS_PIPE.NEXT_ITEM_TYPE` : 9 VARCHAR2, 6 NUMBER, 12 DATE, 23 RAW, 11 ROWID).
const PIPE_RECEIVE: &str = "DECLARE
  s INTEGER; t INTEGER; v VARCHAR2(32767); n NUMBER; d DATE; r RAW(32767); i ROWID;
  m VARCHAR2(32767);
BEGIN
  s := DBMS_PIPE.RECEIVE_MESSAGE(:1, :2);
  IF s = 0 THEN
    LOOP
      t := DBMS_PIPE.NEXT_ITEM_TYPE;
      EXIT WHEN t = 0;
      IF t = 9 THEN DBMS_PIPE.UNPACK_MESSAGE(v);
      ELSIF t = 6 THEN DBMS_PIPE.UNPACK_MESSAGE(n); v := TO_CHAR(n);
      ELSIF t = 12 THEN DBMS_PIPE.UNPACK_MESSAGE(d); v := TO_CHAR(d, 'YYYY-MM-DD HH24:MI:SS');
      ELSIF t = 23 THEN DBMS_PIPE.UNPACK_MESSAGE_RAW(r); v := '0x' || RAWTOHEX(r);
      ELSIF t = 11 THEN DBMS_PIPE.UNPACK_MESSAGE_ROWID(i); v := ROWIDTOCHAR(i);
      ELSE EXIT;
      END IF;
      m := CASE WHEN m IS NULL THEN v ELSE SUBSTR(m || CHR(10) || v, 1, 32767) END;
    END LOOP;
  END IF;
  :3 := s;
  :4 := m;
END;";

/// Écoute de tubes nommés : `DBMS_PIPE.RECEIVE_MESSAGE` sur chacun à tour de rôle.
pub(super) fn listen_pipes(
    conn: &Connection,
    names: &[String],
    tx: &UnboundedSender<Notification>,
    stop: &AtomicBool,
) -> Result<()> {
    let mut stmt = conn.statement(PIPE_RECEIVE).build().map_err(sql_error)?;
    // Un seul tube : l'attente se fait côté serveur ; plusieurs : chacun lu sans attendre,
    // pause entre deux tours vides.
    let wait = if names.len() == 1 { WAIT_SECONDS } else { 0 };
    while !notifications::stopped(stop) {
        let mut received = false;
        for name in names {
            stmt.execute(&[
                name,
                &wait,
                &OracleType::Int64,
                &OracleType::Varchar2(32767),
            ])
            .map_err(sql_error)?;
            // 0 : message reçu ; 1 : délai écoulé ; 2 : message trop long ; 3 : interruption.
            let status: i64 = stmt.bind_value(3).map_err(sql_error)?;
            if status == 0 {
                received = true;
                let message: Option<String> = stmt.bind_value(4).map_err(sql_error)?;
                let _ = tx.send(Notification::new(ListenKind::OraclePipe, name, message));
            }
        }
        if !received && wait == 0 {
            std::thread::sleep(notifications::POLL);
        }
    }
    Ok(())
}

/* Files Advanced Queuing */

/// Nom d'une file en parties (`PROPRIETAIRE.FILE`), en majuscules sauf entre guillemets.
fn queue_parts(name: &str) -> (Option<String>, String) {
    let norm = |p: &str| {
        let p = p.trim();
        if p.len() >= 2 && p.starts_with('"') && p.ends_with('"') {
            p[1..p.len() - 1].to_string()
        } else {
            p.to_ascii_uppercase()
        }
    };
    match name.split_once('.') {
        Some((owner, queue)) => (Some(norm(owner)), norm(queue)),
        None => (None, norm(name)),
    }
}

/// Type de la charge d'une file (`None` : RAW) lu dans le dictionnaire.
fn queue_payload_type(conn: &Connection, name: &str) -> Result<Option<String>> {
    let (owner, queue) = queue_parts(name);
    let row = conn
        .query_row_as::<Option<String>>(
            "SELECT qt.object_type FROM all_queues q
             JOIN all_queue_tables qt ON qt.owner = q.owner AND qt.queue_table = q.queue_table
             WHERE q.name = :1 AND q.owner = NVL(:2, SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA'))",
            &[&queue, &owner],
        )
        .map_err(|e| match e.kind() {
            oracle::ErrorKind::NoDataFound => err!(ObjectNotFound).subject(name),
            _ => sql_error(e),
        })?;
    Ok(row.filter(|t| {
        let t = t.to_ascii_uppercase();
        t != "RAW" && t != "SYS.RAW"
    }))
}

/// Charge objet en texte : un attribut par ligne (`NOM = valeur`).
fn object_text(object: &Object) -> String {
    object
        .object_type()
        .attributes()
        .iter()
        .map(|attr| {
            let value = object
                .get::<Option<String>>(attr.name())
                .map(|v| v.unwrap_or_else(|| "NULL".into()))
                .unwrap_or_else(|_| "…".into());
            format!("{} = {value}", attr.name())
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// Écoute d'une file : messages retirés (ou parcourus sans les retirer), un abonné pour une
/// file multi-consommateurs.
pub(super) fn listen_queue(
    conn: &Connection,
    name: &str,
    consumer: Option<&str>,
    browse: bool,
    tx: &UnboundedSender<Notification>,
    stop: &AtomicBool,
) -> Result<()> {
    use oracle::aq::{DeqMode, Queue};
    let set_options = |options: &mut oracle::aq::DeqOptions| -> Result<()> {
        options
            .set_wait(&Duration::from_secs(WAIT_SECONDS.into()))
            .map_err(sql_error)?;
        if browse {
            options.set_mode(&DeqMode::Browse).map_err(sql_error)?;
        }
        if let Some(consumer) = consumer.map(str::trim).filter(|c| !c.is_empty()) {
            options.set_consumer_name(consumer).map_err(sql_error)?;
        }
        Ok(())
    };
    match queue_payload_type(conn, name)? {
        None => {
            let mut queue = Queue::<[u8]>::new(conn, name, &()).map_err(sql_error)?;
            set_options(queue.deq_options().map_err(sql_error)?)?;
            while !notifications::stopped(stop) {
                for message in queue.dequeue_many(20).map_err(sql_error)? {
                    let payload = message.payload().map_err(sql_error)?;
                    let text = notifications::body_text(&payload).unwrap_or_else(|| hex(&payload));
                    send_message(tx, name, Some(text), "RAW", &message);
                }
                if !browse {
                    conn.commit().map_err(sql_error)?;
                }
            }
        }
        Some(type_name) => {
            let object_type = conn.object_type(&type_name).map_err(sql_error)?;
            let mut queue = Queue::<Object>::new(conn, name, &object_type).map_err(sql_error)?;
            set_options(queue.deq_options().map_err(sql_error)?)?;
            while !notifications::stopped(stop) {
                for message in queue.dequeue_many(20).map_err(sql_error)? {
                    let payload = message.payload().map(|o| object_text(&o)).ok();
                    send_message(tx, name, payload, &type_name, &message);
                }
                if !browse {
                    conn.commit().map_err(sql_error)?;
                }
            }
        }
    }
    Ok(())
}

fn send_message<T>(
    tx: &UnboundedSender<Notification>,
    queue: &str,
    payload: Option<String>,
    payload_type: &str,
    message: &oracle::aq::MsgProps<T>,
) where
    T: oracle::aq::Payload + ?Sized,
{
    let _ = tx.send(
        Notification::new(ListenKind::OracleQueue, queue, payload)
            .with(NotificationField::MessageType, payload_type)
            .with(
                NotificationField::MessageId,
                message.message_id().map(|id| hex(&id)).unwrap_or_default(),
            )
            .with(
                NotificationField::Correlation,
                message.correlation().unwrap_or_default(),
            )
            .with(
                NotificationField::Priority,
                message
                    .priority()
                    .map(|p| p.to_string())
                    .unwrap_or_default(),
            )
            .with(
                NotificationField::Attempts,
                message
                    .num_attempts()
                    .map(|n| n.to_string())
                    .unwrap_or_default(),
            ),
    );
}

/* Envoi d'essai */

/// Notification d'essai : alerte signalée et validée, message déposé dans un tube, ou
/// message RAW (texte en UTF-8) placé dans une file.
pub(super) fn send(conn: &Connection, message: &NotifyMessage) -> Result<()> {
    let target = message.target.trim();
    match message.kind {
        ListenKind::OracleAlert => {
            conn.execute(
                "BEGIN DBMS_ALERT.SIGNAL(:1, :2); END;",
                &[&target, &message.payload],
            )
            .map_err(sql_error)?;
        }
        ListenKind::OraclePipe => {
            let mut stmt = conn
                .statement(
                    "BEGIN DBMS_PIPE.PACK_MESSAGE(:2); :3 := DBMS_PIPE.SEND_MESSAGE(:1, 5); END;",
                )
                .build()
                .map_err(sql_error)?;
            stmt.execute(&[&target, &message.payload, &OracleType::Int64])
                .map_err(sql_error)?;
            let status: i64 = stmt.bind_value(3).map_err(sql_error)?;
            if status != 0 {
                return Err(err!(Sql).detail(format!("DBMS_PIPE.SEND_MESSAGE : {status}")));
            }
        }
        ListenKind::OracleQueue => {
            if queue_payload_type(conn, target)?.is_some() {
                return Err(err!(Unsupported).subject("notifications"));
            }
            let queue = oracle::aq::Queue::<[u8]>::new(conn, target, &()).map_err(sql_error)?;
            let mut props = oracle::aq::MsgProps::<[u8]>::new(conn).map_err(sql_error)?;
            props
                .set_payload(message.payload.as_bytes())
                .map_err(sql_error)?;
            queue.enqueue(&props).map_err(sql_error)?;
        }
        _ => return Err(err!(Unsupported).subject("notifications")),
    }
    conn.commit().map_err(sql_error)
}

/// Écoute (alertes, tubes, file) sur la connexion d'un pilote, dans un fil bloquant.
pub(super) async fn listen(
    conn: Arc<Connection>,
    kind: ListenKind,
    sources: Vec<String>,
    consumer: Option<String>,
    browse: bool,
    tx: UnboundedSender<Notification>,
    stop: Arc<AtomicBool>,
) -> Result<()> {
    blocking(move || match kind {
        ListenKind::OracleAlert => listen_alerts(&conn, &sources, &tx, &stop),
        ListenKind::OraclePipe => listen_pipes(&conn, &sources, &tx, &stop),
        ListenKind::OracleQueue => listen_queue(
            &conn,
            sources.first().map(String::as_str).unwrap_or_default(),
            consumer.as_deref(),
            browse,
            &tx,
            &stop,
        ),
        _ => Err(err!(Unsupported).subject("notifications")),
    })
    .await
}

/* Notifications de changement (CQN / DCN), par ODPI-C */

/// Écoute des changements des tables lues par `queries` : abonnement ouvert sur une connexion
/// ODPI-C à part, demandé par le client (Oracle 19.4 et suivants : aucun port à ouvrir sur le
/// poste), sinon classique (le serveur rappelle le poste).
pub async fn listen_changes(
    config: &ConnectionConfig,
    password: Option<&str>,
    queries: &[String],
    tx: UnboundedSender<Notification>,
    stop: Arc<AtomicBool>,
) -> Result<()> {
    let login = Login::new(config, password.unwrap_or_default())?;
    let queries = queries.to_vec();
    // Client chargé d'abord depuis le dossier des réglages : le contexte ODPI-C de
    // l'abonnement reprend la même bibliothèque.
    blocking(crate::oracle_client::load).await?;
    blocking(move || cqn::run(&login, &queries, tx, &stop)).await
}

mod cqn {
    use std::ffi::c_void;
    use std::ptr;

    use odpic_sys::*;

    use super::*;

    /// Erreur ODPI-C (message de la base ou du client), en erreur du moteur.
    fn error(context: *const dpiContext, connecting: bool) -> Error {
        let mut info: dpiErrorInfo = unsafe { std::mem::zeroed() };
        unsafe { dpiContext_getError(context, &mut info) };
        let message = if info.message.is_null() {
            String::new()
        } else {
            let bytes = unsafe {
                std::slice::from_raw_parts(info.message as *const u8, info.messageLength as usize)
            };
            String::from_utf8_lossy(bytes).into_owned()
        };
        let code = match (connecting, info.code) {
            (true, 1017) => ErrorCode::AuthFailed,
            (true, 12514 | 12505) => ErrorCode::DatabaseNotFound,
            (true, 12154 | 12541 | 12543 | 12545 | 12170) => ErrorCode::Unreachable,
            _ if message.contains("DPI-1047") => ErrorCode::OracleClientMissing,
            _ => ErrorCode::Sql,
        };
        Error::new(code).detail(message)
    }

    fn check(ok: i32, context: *const dpiContext, connecting: bool) -> Result<()> {
        if ok == DPI_SUCCESS as i32 {
            Ok(())
        } else {
            Err(error(context, connecting))
        }
    }

    fn text(ptr: *const std::os::raw::c_char, len: u32) -> String {
        if ptr.is_null() || len == 0 {
            return String::new();
        }
        let bytes = unsafe { std::slice::from_raw_parts(ptr as *const u8, len as usize) };
        String::from_utf8_lossy(bytes).into_owned()
    }

    fn operation(op: u32) -> &'static str {
        if op & DPI_OPCODE_INSERT != 0 {
            "INSERT"
        } else if op & DPI_OPCODE_UPDATE != 0 {
            "UPDATE"
        } else if op & DPI_OPCODE_DELETE != 0 {
            "DELETE"
        } else if op & DPI_OPCODE_ALTER != 0 {
            "ALTER"
        } else if op & DPI_OPCODE_DROP != 0 {
            "DROP"
        } else {
            "ALL_ROWS"
        }
    }

    /// Rappel d'ODPI-C (fil du client Oracle) : une notification par ligne touchée, ou par
    /// table si les ROWID ne sont pas donnés (trop de lignes), ou par évènement de la base.
    unsafe extern "C" fn callback(context: *mut c_void, message: *mut dpiSubscrMessage) {
        let (Some(tx), Some(message)) = (
            (context as *const UnboundedSender<Notification>).as_ref(),
            message.as_ref(),
        ) else {
            return;
        };
        let event = message.eventType;
        if event == DPI_EVENT_OBJCHANGE {
            let tables = if message.tables.is_null() {
                &[][..]
            } else {
                std::slice::from_raw_parts(message.tables, message.numTables as usize)
            };
            for table in tables {
                let name = text(table.name, table.nameLength);
                let rows = if table.rows.is_null() {
                    &[][..]
                } else {
                    std::slice::from_raw_parts(table.rows, table.numRows as usize)
                };
                if rows.is_empty() {
                    let _ = tx.send(
                        Notification::new(ListenKind::OracleChange, &name, None)
                            .with(NotificationField::Operation, operation(table.operation)),
                    );
                }
                for row in rows {
                    let _ = tx.send(
                        Notification::new(ListenKind::OracleChange, &name, None)
                            .with(NotificationField::Operation, operation(row.operation))
                            .with(NotificationField::Rowid, text(row.rowid, row.rowidLength)),
                    );
                }
            }
        } else {
            let name = match event {
                DPI_EVENT_STARTUP => "STARTUP",
                DPI_EVENT_SHUTDOWN | DPI_EVENT_SHUTDOWN_ANY => "SHUTDOWN",
                DPI_EVENT_DEREG => "DEREGISTER",
                _ => "EVENT",
            };
            let _ = tx.send(
                Notification::new(
                    ListenKind::OracleChange,
                    text(message.dbName, message.dbNameLength),
                    None,
                )
                .with(NotificationField::Event, name),
            );
        }
    }

    /// Ressources ODPI-C libérées dans l'ordre inverse, quoi qu'il arrive.
    struct Handles {
        context: *mut dpiContext,
        conn: *mut dpiConn,
        subscr: *mut dpiSubscr,
        sink: *mut UnboundedSender<Notification>,
    }

    impl Drop for Handles {
        fn drop(&mut self) {
            unsafe {
                if !self.subscr.is_null() {
                    dpiConn_unsubscribe(self.conn, self.subscr);
                }
                if !self.conn.is_null() {
                    dpiConn_release(self.conn);
                }
                if !self.context.is_null() {
                    dpiContext_destroy(self.context);
                }
                // Plus aucun rappel possible : l'émetteur peut partir.
                if !self.sink.is_null() {
                    drop(Box::from_raw(self.sink));
                }
            }
        }
    }

    fn auth_mode(privilege: Option<OraclePrivilege>) -> u32 {
        match privilege {
            None => DPI_MODE_AUTH_DEFAULT,
            Some(OraclePrivilege::Sysdba) => DPI_MODE_AUTH_SYSDBA,
            Some(OraclePrivilege::Sysoper) => DPI_MODE_AUTH_SYSOPER,
            Some(OraclePrivilege::Sysbackup) => DPI_MODE_AUTH_SYSBKP,
            Some(OraclePrivilege::Sysdg) => DPI_MODE_AUTH_SYSDGD,
            Some(OraclePrivilege::Syskm) => DPI_MODE_AUTH_SYSKMT,
            Some(OraclePrivilege::Sysrac) => DPI_MODE_AUTH_SYSRAC,
            Some(OraclePrivilege::Sysasm) => DPI_MODE_AUTH_SYSASM,
        }
    }

    pub(super) fn run(
        login: &Login,
        queries: &[String],
        tx: UnboundedSender<Notification>,
        stop: &AtomicBool,
    ) -> Result<()> {
        let mut handles = Handles {
            context: ptr::null_mut(),
            conn: ptr::null_mut(),
            subscr: ptr::null_mut(),
            sink: Box::into_raw(Box::new(tx)),
        };
        let utf8 = c"UTF-8";
        unsafe {
            let mut info: dpiErrorInfo = std::mem::zeroed();
            if dpiContext_createWithParams(
                DPI_MAJOR_VERSION,
                DPI_MINOR_VERSION,
                ptr::null_mut(),
                &mut handles.context,
                &mut info,
            ) != DPI_SUCCESS as i32
            {
                let message = text(info.message, info.messageLength);
                let code = if message.contains("DPI-1047") {
                    ErrorCode::OracleClientMissing
                } else {
                    ErrorCode::Sql
                };
                return Err(Error::new(code).detail(message));
            }
            let context = handles.context;

            // Connexion avec évènements (exigés par les abonnements), textes en UTF-8.
            let mut common: dpiCommonCreateParams = std::mem::zeroed();
            check(
                dpiContext_initCommonCreateParams(context, &mut common),
                context,
                true,
            )?;
            common.createMode |= DPI_MODE_CREATE_EVENTS;
            common.encoding = utf8.as_ptr();
            common.nencoding = utf8.as_ptr();
            let mut create: dpiConnCreateParams = std::mem::zeroed();
            check(
                dpiContext_initConnCreateParams(context, &mut create),
                context,
                true,
            )?;
            create.authMode = auth_mode(login.privilege);
            create.externalAuth = login.external.into();
            check(
                dpiConn_create(
                    context,
                    login.user.as_ptr().cast(),
                    login.user.len() as u32,
                    login.password.as_ptr().cast(),
                    login.password.len() as u32,
                    login.connect_string.as_ptr().cast(),
                    login.connect_string.len() as u32,
                    &common,
                    &mut create,
                    &mut handles.conn,
                ),
                context,
                true,
            )?;

            // Abonnement : demandé par le client d'abord, classique ensuite.
            let mut first_error = None;
            for client_initiated in [1, 0] {
                let mut params: dpiSubscrCreateParams = std::mem::zeroed();
                check(
                    dpiContext_initSubscrCreateParams(context, &mut params),
                    context,
                    false,
                )?;
                params.subscrNamespace = DPI_SUBSCR_NAMESPACE_DBCHANGE;
                params.protocol = DPI_SUBSCR_PROTO_CALLBACK;
                params.qos = DPI_SUBSCR_QOS_ROWIDS | DPI_SUBSCR_QOS_RELIABLE;
                params.operations = DPI_OPCODE_ALL_OPS;
                params.callback = Some(callback);
                params.callbackContext = handles.sink.cast();
                params.clientInitiated = client_initiated;
                let ok = dpiConn_subscribe(handles.conn, &mut params, &mut handles.subscr);
                if ok == DPI_SUCCESS as i32 {
                    break;
                }
                handles.subscr = ptr::null_mut();
                let e = error(context, false);
                first_error.get_or_insert(e);
            }
            if handles.subscr.is_null() {
                return Err(first_error.unwrap_or_else(|| err!(Sql)));
            }

            // Requêtes enregistrées : leurs tables sont suivies.
            for query in queries {
                let query = query.trim().trim_end_matches(';');
                let mut stmt: *mut dpiStmt = ptr::null_mut();
                check(
                    dpiSubscr_prepareStmt(
                        handles.subscr,
                        query.as_ptr().cast(),
                        query.len() as u32,
                        &mut stmt,
                    ),
                    context,
                    false,
                )?;
                let mut columns = 0u32;
                let executed = dpiStmt_execute(stmt, DPI_MODE_EXEC_DEFAULT, &mut columns);
                dpiStmt_release(stmt);
                check(executed, context, false)?;
            }
        }
        while !notifications::stopped(stop) {
            std::thread::sleep(notifications::POLL);
        }
        drop(handles);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn queue_names() {
        assert_eq!(
            queue_parts("hr.commandes_q"),
            (Some("HR".into()), "COMMANDES_Q".into())
        );
        assert_eq!(queue_parts("\"MaFile\""), (None, "MaFile".into()));
        assert_eq!(queue_parts("ma_file"), (None, "MA_FILE".into()));
    }

    #[test]
    fn pipe_block_unpacks_every_type() {
        for item in [
            "UNPACK_MESSAGE(v)",
            "UNPACK_MESSAGE_RAW(r)",
            "UNPACK_MESSAGE_ROWID(i)",
        ] {
            assert!(PIPE_RECEIVE.contains(item), "{item}");
        }
    }
}
