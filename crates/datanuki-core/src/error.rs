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
    /// Base à créer dans un fichier qui contient déjà quelque chose : jamais remplacé
    /// (`subject` : le fichier).
    FileExists,
    /// Fichier SQLite chiffré (SQLCipher), ouvert sans sa clé, ou qui n'est pas une base SQLite
    /// (`subject` : le fichier). Rien dans un fichier chiffré ne permet de trancher.
    DatabaseEncrypted,
    /// Clé ou phrase secrète refusée : aucune version de SQLCipher ne lit le fichier avec elle.
    DatabaseKeyRejected,
    /// Fichier déclaré chiffré alors qu'il est en clair (`subject` : le fichier).
    DatabaseNotEncrypted,
    /// Client Oracle (Instant Client) introuvable sur ce poste.
    OracleClientMissing,
    /// Oracle sur iOS ou Android : pas d'Instant Client pour ces systèmes.
    OracleMobile,
    /// Session fermée ou inconnue (application relancée, connexion perdue).
    SessionNotFound,
    /// Connexion coupée pendant l'instruction (réseau, passerelle d'Azure SQL, bascule du
    /// serveur) : elle est rouverte avant l'instruction suivante.
    ConnectionLost,
    /// Connexion coupée puis rouverte : la transaction ouverte a été annulée par le serveur.
    TransactionLost,
    /// Paramètre de connexion manquant (hôte, fichier…).
    MissingParameter,
    /// Chaîne de connexion illisible par le pilote (détail : son message).
    InvalidConnectionString,
    /* Tunnel SSH (`ssh.rs`) ; sujet : `hôte:port` du serveur SSH */
    /// Serveur SSH injoignable (nom, port, pare-feu) ou connexion SSH coupée.
    SshUnreachable,
    /// Compte SSH refusé (identifiant, mot de passe ou clé).
    SshAuthFailed,
    /// Clé privée illisible (fichier absent, format inconnu, phrase de passe absente ou
    /// fausse) ; sujet : le chemin du fichier.
    SshKeyFile,
    /// Clé du serveur SSH inconnue : à approuver (détail : son empreinte SHA256).
    SshUnknownHost,
    /// Clé du serveur SSH différente de celle connue : connexion refusée (détail : empreinte).
    SshHostKeyChanged,
    /// Le serveur SSH refuse d'ouvrir la redirection vers la base (sujet : `hôte:port` de la
    /// base, injoignable depuis le serveur SSH ou redirection interdite).
    SshForwardRefused,
    /// Tunnel SSH impossible avec une chaîne de connexion gardée telle quelle.
    SshConnectionString,
    /// Certificat vérifié par son nom impossible à travers un tunnel SSH (`verify-full`).
    SshVerifyFull,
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
    /// Enregistrement modifié ou supprimé entre-temps par quelqu'un d'autre (bibliothèque
    /// d'équipe partagée dans une base) : à relire avant d'enregistrer.
    Conflict,
    /* Aides IA (application : src-tauri/src/ai.rs) */
    /// Fonctions IA désactivées sur ce poste (`DATANUKI_AI=off`) ou dans les réglages.
    AiDisabled,
    /// Aucune clé d'API enregistrée pour le fournisseur choisi.
    AiKeyMissing,
    /// Clé d'API refusée par le fournisseur.
    AiKeyRejected,
    /// Fournisseur saturé ou limite de requêtes atteinte.
    AiBusy,
    /// Le modèle a refusé de répondre (filtre de sécurité).
    AiRefused,
    /// Réponse inattendue du fournisseur (statut HTTP, flux illisible).
    AiProvider,
    /// Fournisseur injoignable (réseau, proxy).
    AiNetwork,
    /// Pas de réponse du fournisseur dans le délai.
    AiTimeout,
    /// Serveur de modèles local injoignable (arrêté, mauvaise adresse).
    AiServerUnreachable,
    /// Modèle absent du serveur local (non téléchargé, non chargé).
    AiModelMissing,
    /// Demande trop longue pour la fenêtre de contexte du modèle local.
    AiContextExceeded,
    /// GitHub Copilot CLI introuvable.
    CopilotMissing,
    /// GitHub Copilot CLI sans connexion valide (`copilot login`).
    CopilotLogin,
    /* Azure (application : src-tauri/src/azure.rs) */
    /// Azure CLI introuvable sur le poste.
    AzureCliMissing,
    /// Azure CLI sans session valide (`az login` à faire).
    AzureLogin,
    /// Serveur Azure SQL absent des abonnements du compte (`subject` : serveur).
    AzureServerNotFound,
    /// Droits insuffisants pour modifier le pare-feu du serveur.
    AzureForbidden,
    /// Réponse inattendue d'Azure ou de la CLI (`subject` : service).
    AzureRequest,
    /* Terminal (application : src-tauri/src/terminal.rs) */
    /// Terminaux interdits sur ce poste (`DATANUKI_TERMINAL=off`).
    TerminalDisabled,
    /// Profil de terminal inconnu ou introuvable sur ce poste (`subject` : le profil).
    TerminalProfile,
    /// Programme du terminal impossible à lancer (`subject` : le programme).
    TerminalSpawn,
    /// Terminal déjà fermé (programme terminé).
    TerminalClosed,
    /// SQL*Plus introuvable sur ce poste (ni dans Instant Client, ni dans le PATH).
    SqlplusMissing,
    /// Outil de la base (psql, sqlcmd, mysql, sqlite3) introuvable sur ce poste (`subject` :
    /// l'outil).
    TerminalToolMissing,
    /// Authentification de la connexion pas encore proposée par l'outil du terminal
    /// (Microsoft Entra ID pour sqlcmd ; `subject` : l'outil).
    TerminalAuth,
    /// Terminal connecté refusé : connexion en lecture seule (l'outil peut tout modifier).
    TerminalReadOnly,
    /// Terminal connecté refusé : données masquées (l'outil les montrerait en clair).
    TerminalMasked,
    /// Terminal connecté refusé : fichier SQLite chiffré, que `sqlite3` ne sait pas ouvrir.
    TerminalEncrypted,
    /// Terminal connecté à une base de production sans confirmation de l'utilisateur.
    TerminalConfirm,
    /* Mises à jour (application : src-tauri/src/updates.rs) */
    /// Mises à jour automatiques interdites sur ce poste (`DATANUKI_UPDATES=off`).
    UpdatesDisabled,
    /// Vérification impossible : réseau, réponse illisible (`subject` : le site).
    UpdateCheck,
    /// La dernière release ne propose pas de mise à jour automatique pour ce type
    /// d'installation (publiée sans `latest.json`, ou sans paquet pour ce système).
    UpdateUnavailable,
    /// Paquet téléchargé qui ne correspond pas à sa signature : jamais installé.
    UpdateSignature,
    /// Installation annulée (mot de passe administrateur refusé ou fenêtre fermée).
    UpdateCancelled,
    /// Téléchargement ou installation impossible.
    UpdateInstall,
    /* Bases attachées à DuckDB (`attach.rs`) */
    /// Extension DuckDB absente du poste : téléchargée seulement avec l'accord de
    /// l'utilisateur (`subject` : l'extension, `postgres`, `mysql` ou `sqlite`).
    ExtensionMissing,
    /// Connexion aux données masquées : jamais attachée, DuckDB les lirait en clair
    /// (`subject` : la connexion).
    AttachMasked,
    /// Fichier SQLite chiffré : DuckDB ne sait pas l'ouvrir (`subject` : la connexion).
    AttachEncrypted,
    /* Génériques */
    Io,
    Export,
    Keyring,
    /// Fichier chiffré : mot de passe faux, ou fichier abîmé.
    WrongPassword,
    /// Fichier que l'utilisateur n'a pas choisi (sélecteur, glisser-déposer) : le moteur
    /// refuse de le lire pour l'interface (`subject` : le chemin).
    FileNotAllowed,
    /// Document lu à la demande : sa ligne n'est plus là (supprimée, ou clé modifiée).
    DocumentGone,
    /// Partage de connexion arrivé à expiration.
    ShareExpired,
    /// Dossier qui n'est pas un schéma exporté par Datanuki : `datanuki-schema.json` absent
    /// ou illisible, ou chemin de fichier refusé (`subject` : le chemin).
    SchemaFolder,
    /// Archive ou dossier sans les sources d'utPLSQL (`subject` : le chemin).
    UtplsqlNotFound,
    /// Téléchargement d'utPLSQL impossible (`subject` : le site).
    UtplsqlDownload,
    /// Archive d'utPLSQL téléchargée abîmée : sa somme SHA-256 ne correspond pas.
    UtplsqlChecksum,
    /// Téléchargement d'Oracle Instant Client impossible (`subject` : le site).
    OracleClientDownload,
    /// Archive d'Instant Client abîmée (taille ou somme SHA-256) ou qui n'en est pas une
    /// (`subject` : le fichier).
    OracleClientArchive,
    /// Copie refusée : la connexion cible est en lecture seule.
    CopyReadOnly,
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
