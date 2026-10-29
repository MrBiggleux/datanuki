//! Écoute des notifications envoyées par la base (façon « push ») : un même modèle pour les
//! mécanismes de chaque moteur. PostgreSQL : LISTEN / NOTIFY ; Oracle : alertes DBMS_ALERT,
//! tubes DBMS_PIPE, files Advanced Queuing et notifications de changement (CQN) ; SQL Server :
//! files Service Broker. MySQL, MariaDB, SQLite et DuckDB n'ont pas d'équivalent.
//!
//! Une écoute tourne sur sa propre connexion (`Sessions::listen`), jusqu'à son arrêt ; chaque
//! notification part vers l'interface au fil de l'eau.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::types::Provider;

/// Mécanisme de notification écouté.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ListenKind {
    /// PostgreSQL : `LISTEN canal` / `NOTIFY canal, 'message'`.
    PgNotify,
    /// Oracle : `DBMS_ALERT.REGISTER` / `DBMS_ALERT.SIGNAL` (envoyée à la validation).
    OracleAlert,
    /// Oracle : `DBMS_PIPE.RECEIVE_MESSAGE` / `DBMS_PIPE.SEND_MESSAGE`.
    OraclePipe,
    /// Oracle : messages retirés (ou parcourus) d'une file Advanced Queuing.
    OracleQueue,
    /// Oracle : notifications de changement des tables lues par des requêtes (CQN / DCN).
    OracleChange,
    /// SQL Server : messages reçus d'une file Service Broker (`WAITFOR (RECEIVE …)`).
    SqlServerQueue,
}

impl ListenKind {
    /// Mécanismes d'un moteur (miroir `listenKinds` de `lib/notifications.ts`).
    pub fn for_provider(provider: Provider) -> &'static [ListenKind] {
        match provider {
            Provider::Postgres => &[ListenKind::PgNotify],
            Provider::Oracle => &[
                ListenKind::OracleAlert,
                ListenKind::OraclePipe,
                ListenKind::OracleQueue,
                ListenKind::OracleChange,
            ],
            Provider::SqlServer => &[ListenKind::SqlServerQueue],
            _ => &[],
        }
    }

    /// Une seule source par écoute (une file) ; les autres en acceptent plusieurs.
    pub fn single_source(self) -> bool {
        matches!(self, ListenKind::OracleQueue | ListenKind::SqlServerQueue)
    }
}

/// Écoute demandée par l'interface.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListenRequest {
    pub session_id: String,
    pub kind: ListenKind,
    /// Canaux, alertes, tubes, file (une seule) ou, pour CQN, requêtes enregistrées.
    pub sources: Vec<String>,
    /// File Advanced Queuing multi-consommateurs : abonné qui lit les messages.
    #[serde(default)]
    pub consumer: Option<String>,
    /// File Advanced Queuing : parcourir les messages sans les retirer.
    #[serde(default)]
    pub browse: bool,
}

impl ListenRequest {
    /// Sources non vides, sans espaces autour.
    pub fn sources(&self) -> Vec<String> {
        self.sources
            .iter()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect()
    }
}

/// Information d'une notification (expéditeur, type de message, opération, ROWID…).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NotificationDetail {
    pub name: NotificationField,
    pub value: String,
}

/// Nom d'une information, traduit par l'interface.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum NotificationField {
    /// Processus serveur qui a envoyé la notification (PostgreSQL).
    Sender,
    /// Type de message (Service Broker), type de charge (AQ).
    MessageType,
    /// Conversation Service Broker.
    Conversation,
    /// Identifiant du message (AQ).
    MessageId,
    /// Corrélation, priorité, nombre de tentatives (AQ).
    Correlation,
    Priority,
    Attempts,
    /// Opération sur une table (INSERT, UPDATE…) et ligne touchée (CQN).
    Operation,
    Rowid,
    /// Évènement de la base (arrêt, démarrage, désinscription : CQN).
    Event,
    /// Requête enregistrée concernée (CQN).
    Query,
}

/// Notification reçue.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Notification {
    pub kind: ListenKind,
    /// Canal, alerte, tube, file ou table d'où elle vient.
    pub source: String,
    /// Contenu (message, charge en texte) ; absent pour un simple signal.
    pub payload: Option<String>,
    pub details: Vec<NotificationDetail>,
}

impl Notification {
    pub fn new(kind: ListenKind, source: impl Into<String>, payload: Option<String>) -> Self {
        Self {
            kind,
            source: source.into(),
            payload,
            details: Vec::new(),
        }
    }

    pub fn with(mut self, name: NotificationField, value: impl Into<String>) -> Self {
        let value = value.into();
        if !value.is_empty() {
            self.details.push(NotificationDetail { name, value });
        }
        self
    }
}

/// Notification d'essai envoyée depuis l'interface.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotifyMessage {
    pub session_id: String,
    pub kind: ListenKind,
    /// Canal, alerte, tube ou file.
    pub target: String,
    pub payload: String,
}

/// Attente au plus d'un tour de boucle d'écoute : l'arrêt est vu dans ce délai.
pub const POLL: Duration = Duration::from_millis(500);

/// Arrêt demandé ?
pub fn stopped(stop: &AtomicBool) -> bool {
    stop.load(Ordering::Relaxed)
}

/// Identifiant PostgreSQL entre guillemets (`LISTEN "Mon canal"`), guillemets doublés.
pub fn pg_identifier(name: &str) -> String {
    format!("\"{}\"", name.replace('"', "\"\""))
}

/// Nom d'objet SQL Server en parties délimitées (`dbo.File` → `[dbo].[File]`) ; une partie
/// déjà entre crochets est gardée telle quelle.
pub fn sqlserver_object(name: &str) -> String {
    let mut parts = Vec::new();
    let mut current = String::new();
    let mut bracketed = false;
    for c in name.trim().chars() {
        match c {
            '[' if current.is_empty() => {
                bracketed = true;
                current.push(c);
            }
            ']' if bracketed => {
                bracketed = false;
                current.push(c);
            }
            '.' if !bracketed => parts.push(std::mem::take(&mut current)),
            _ => current.push(c),
        }
    }
    parts.push(current);
    parts
        .iter()
        .map(|p| {
            let p = p.trim();
            if p.starts_with('[') && p.ends_with(']') && p.len() >= 2 {
                p.to_string()
            } else {
                format!("[{}]", p.replace(']', "]]"))
            }
        })
        .collect::<Vec<_>>()
        .join(".")
}

/// Corps d'un message binaire en texte : UTF-16 (texte `N'…'` ou XML de SQL Server, marque
/// d'ordre des octets ou un octet nul sur deux), sinon UTF-8 ; `None` s'il n'est pas lisible.
pub fn body_text(bytes: &[u8]) -> Option<String> {
    if bytes.is_empty() {
        return None;
    }
    let utf16 = |data: &[u8]| {
        let units: Vec<u16> = data
            .chunks(2)
            .map(|c| u16::from_le_bytes([c[0], *c.get(1).unwrap_or(&0)]))
            .collect();
        String::from_utf16_lossy(&units)
    };
    if let Some(rest) = bytes.strip_prefix(&[0xff, 0xfe]) {
        return Some(utf16(rest));
    }
    let odd_zeros = bytes.iter().skip(1).step_by(2).filter(|b| **b == 0).count();
    if bytes.len() >= 2 && bytes.len().is_multiple_of(2) && odd_zeros * 2 >= bytes.len() / 2 {
        return Some(utf16(bytes));
    }
    let text = String::from_utf8(bytes.to_vec()).ok()?;
    let control = text
        .chars()
        .filter(|c| c.is_control() && !matches!(c, '\n' | '\r' | '\t'))
        .count();
    (control * 50 <= text.chars().count()).then_some(text)
}

/// Octets en hexadécimal (`0x…`), pour une charge qui ne se lit pas en texte.
pub fn hex(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(2 + bytes.len() * 2);
    out.push_str("0x");
    for b in bytes {
        out.push_str(&format!("{b:02X}"));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kinds_by_provider() {
        assert_eq!(
            ListenKind::for_provider(Provider::Postgres),
            &[ListenKind::PgNotify]
        );
        assert_eq!(ListenKind::for_provider(Provider::Oracle).len(), 4);
        assert!(ListenKind::for_provider(Provider::Mysql).is_empty());
        assert!(ListenKind::SqlServerQueue.single_source());
        assert!(!ListenKind::OracleAlert.single_source());
    }

    #[test]
    fn identifiers() {
        assert_eq!(pg_identifier("commandes"), "\"commandes\"");
        assert_eq!(pg_identifier("a\"b"), "\"a\"\"b\"");
        assert_eq!(sqlserver_object("dbo.Commandes"), "[dbo].[Commandes]");
        assert_eq!(sqlserver_object("[dbo].[Ma.File]"), "[dbo].[Ma.File]");
        assert_eq!(sqlserver_object("File]x"), "[File]]x]");
        assert_eq!(sqlserver_object(" File "), "[File]");
    }

    #[test]
    fn message_bodies() {
        assert_eq!(body_text(b"bonjour").as_deref(), Some("bonjour"));
        let utf16: Vec<u8> = "Été".encode_utf16().flat_map(u16::to_le_bytes).collect();
        assert_eq!(body_text(&utf16).as_deref(), Some("Été"));
        let mut bom = vec![0xff, 0xfe];
        bom.extend(&utf16);
        assert_eq!(body_text(&bom).as_deref(), Some("Été"));
        assert_eq!(body_text(&[0x01, 0x02, 0x03, 0xff]), None);
        assert_eq!(body_text(&[]), None);
        assert_eq!(hex(&[0xde, 0xad]), "0xDEAD");
    }

    #[test]
    fn sources_and_details() {
        let request = ListenRequest {
            session_id: "s".into(),
            kind: ListenKind::PgNotify,
            sources: vec![" a ".into(), "".into(), "b".into()],
            consumer: None,
            browse: false,
        };
        assert_eq!(request.sources(), ["a", "b"]);
        let n = Notification::new(ListenKind::PgNotify, "a", None)
            .with(NotificationField::Sender, "42")
            .with(NotificationField::Rowid, "");
        assert_eq!(n.details.len(), 1);
    }
}
