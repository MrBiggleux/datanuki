//! Erreurs du moteur. Plutôt qu'un message dans une langue donnée, une erreur porte un
//! code stable que l'interface traduit (français, anglais, serbe), le sujet concerné
//! (connexion, objet, fichier…) et un détail technique éventuel (message du serveur).
//! Sérialisée telle quelle pour Tauri : `{ code, subject?, detail? }`.

use std::fmt;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ErrorCode {
    /* Connexions */
    /// Le serveur refuse l'identifiant ou le mot de passe.
    AuthFailed,
    /// Serveur injoignable (nom, port, pare-feu).
    Unreachable,
    /// Échec TLS (certificat refusé, chiffrement exigé…).
    Tls,
    /// Base inconnue sur ce serveur.
    DatabaseNotFound,
    /// Fichier SQLite absent.
    FileNotFound,
    /// Client Oracle (Instant Client) introuvable sur ce poste.
    OracleClientMissing,
    /// Session fermée ou inconnue (application relancée, connexion perdue).
    SessionNotFound,
    /// Paramètre de connexion manquant (hôte, fichier…).
    MissingParameter,
    /* Exécution */
    /// Erreur renvoyée par le serveur pour la requête (syntaxe, contrainte, droits…).
    Sql,
    /// Requête annulée par l'utilisateur.
    Cancelled,
    /// Annulation non prise en charge par ce pilote.
    CancelUnsupported,
    /// Résultat expiré (libéré par l'interface ou le moteur).
    ResultNotFound,
    /// Plan d'exécution indisponible pour cette requête.
    ExplainUnsupported,
    /// Plan réel (EXPLAIN ANALYZE d'une modification) impossible dans une transaction
    /// ouverte (DuckDB : pas de point de sauvegarde pour l'annuler ensuite).
    ExplainInTransaction,
    /// Plan d'exécution illisible (format inattendu).
    PlanParse,
    /// Objet absent de la base (table supprimée entre-temps…).
    ObjectNotFound,
    /* Génériques */
    Io,
    Export,
    Keyring,
    Task,
    Unsupported,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Error {
    pub code: ErrorCode,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subject: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

pub type Result<T, E = Error> = std::result::Result<T, E>;

impl Error {
    pub fn new(code: ErrorCode) -> Self {
        Self {
            code,
            subject: None,
            detail: None,
        }
    }

    pub fn subject(mut self, subject: impl Into<String>) -> Self {
        self.subject = Some(subject.into());
        self
    }

    pub fn detail(mut self, detail: impl fmt::Display) -> Self {
        let text = detail.to_string();
        if !text.trim().is_empty() {
            self.detail = Some(text.trim().to_string());
        }
        self
    }
}

impl From<ErrorCode> for Error {
    fn from(code: ErrorCode) -> Self {
        Self::new(code)
    }
}

impl From<std::io::Error> for Error {
    fn from(e: std::io::Error) -> Self {
        Error::new(ErrorCode::Io).detail(e)
    }
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{:?}", self.code)?;
        if let Some(subject) = &self.subject {
            write!(f, " ({subject})")?;
        }
        if let Some(detail) = &self.detail {
            write!(f, " : {detail}")?;
        }
        Ok(())
    }
}

impl std::error::Error for Error {}

/// `err!(Sql)` : raccourci pour `Error::new(ErrorCode::Sql)`.
#[macro_export]
macro_rules! err {
    ($code:ident) => {
        $crate::Error::new($crate::ErrorCode::$code)
    };
}
