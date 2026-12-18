//! Tunnel SSH (issue #16) : une base joignable seulement depuis un serveur de rebond est
//! atteinte par une redirection de port locale, comme `ssh -L`. Le pilote se connecte à
//! `127.0.0.1:<port local>` ; chaque connexion TCP reçue sur ce port ouvre un canal
//! `direct-tcpip` vers la base sur la session SSH.
//!
//! Un tunnel (serveur SSH, compte, base visée) est ouvert une fois et partagé par toutes les
//! connexions qui le demandent (feuille, catalogue, connexions de plus, vérifications) ; son
//! port local ne change plus, et la session SSH est rouverte à la demande si elle a été coupée :
//! un pilote qui rouvre sa connexion (SQL Server, Oracle) retrouve le même port.
//!
//! Clé du serveur vérifiée par `known_hosts` (celui de Datanuki, puis `~/.ssh/known_hosts`) :
//! inconnue, elle est refusée tant que l'utilisateur ne l'a pas approuvée (`trust_host`) ;
//! différente de celle connue, la connexion est refusée.

use std::collections::HashMap;
use std::fmt;
use std::path::PathBuf;
use std::sync::{Arc, LazyLock, Mutex};
use std::time::Duration;

use russh::client;
use russh::keys::{self, HashAlg, PrivateKeyWithHashAlg, PublicKey, PublicKeyOrCertificate};
use serde::{Deserialize, Serialize};
use tokio::net::{TcpListener, TcpStream};

use crate::types::{ConnectionConfig, Provider, SslMode};
use crate::{err, Result};

/// Port SSH par défaut.
pub const DEFAULT_PORT: u16 = 22;

/// Délai pour joindre le serveur SSH.
const CONNECT_TIMEOUT: Duration = Duration::from_secs(15);

/// Paramètres du tunnel d'une connexion enregistrée.
#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SshTunnel {
    /// Serveur SSH (de rebond).
    pub host: String,
    #[serde(default)]
    pub port: Option<u16>,
    #[serde(default)]
    pub username: String,
    #[serde(default)]
    pub auth: SshAuth,
    /// Clé privée (format OpenSSH ou PEM) ; `~` : dossier de l'utilisateur.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub key_file: Option<String>,
    /// Mot de passe SSH, ou phrase de passe de la clé : lu du trousseau par l'application,
    /// jamais écrit dans `connections.json` ni envoyé à l'interface.
    #[serde(skip)]
    pub secret: Option<String>,
}

impl fmt::Debug for SshTunnel {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("SshTunnel")
            .field("host", &self.host)
            .field("port", &self.port)
            .field("username", &self.username)
            .field("auth", &self.auth)
            .field("key_file", &self.key_file)
            .field("secret", &self.secret.as_ref().map(|_| "…"))
            .finish()
    }
}

impl SshTunnel {
    fn port(&self) -> u16 {
        self.port.unwrap_or(DEFAULT_PORT)
    }

    /// `hôte:port` du serveur SSH (sujet des erreurs, approbation de sa clé).
    pub fn label(&self) -> String {
        format!("{}:{}", self.host.trim(), self.port())
    }
}

/// Authentification auprès du serveur SSH.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum SshAuth {
    #[default]
    Password,
    /// Clé privée (fichier), phrase de passe éventuelle dans `secret`.
    Key,
}

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

/// `known_hosts` de Datanuki (dossier de configuration), où sont écrites les clés approuvées.
static KNOWN_HOSTS: Mutex<Option<PathBuf>> = Mutex::new(None);

/// Fichier `known_hosts` de Datanuki (appelé au démarrage par l'application).
pub fn set_known_hosts(path: PathBuf) {
    *lock(&KNOWN_HOSTS) = Some(path);
}

/// Fichiers lus pour vérifier une clé : celui de Datanuki, puis celui de l'utilisateur.
fn known_hosts_files() -> Vec<PathBuf> {
    let mut files: Vec<PathBuf> = lock(&KNOWN_HOSTS).iter().cloned().collect();
    if let Some(home) = home_dir() {
        files.push(home.join(".ssh").join("known_hosts"));
    }
    files
}

fn home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
}

/// Chemin de la clé privée, `~` remplacé par le dossier de l'utilisateur.
fn expand_home(path: &str) -> PathBuf {
    let path = path.trim();
    match path.strip_prefix("~/").or_else(|| path.strip_prefix("~\\")) {
        Some(rest) => home_dir().map_or_else(|| PathBuf::from(path), |home| home.join(rest)),
        None => PathBuf::from(path),
    }
}

/// Empreinte d'une clé, écrite comme `ssh-keygen -l` (`SHA256:…`).
pub fn fingerprint(key: &PublicKey) -> String {
    key.fingerprint(HashAlg::Sha256).to_string()
}

/// Clés inconnues vues à la dernière connexion, par `hôte:port`, en attente d'approbation.
static PENDING: LazyLock<Mutex<HashMap<String, PublicKey>>> = LazyLock::new(Default::default);

/// Clé du serveur SSH approuvée par l'utilisateur : écrite dans le `known_hosts` de Datanuki.
/// L'empreinte doit être celle montrée (clé vue à la dernière connexion).
pub fn trust_host(label: &str, fingerprint_shown: &str) -> Result<()> {
    let key = lock(&PENDING)
        .get(label)
        .cloned()
        .ok_or_else(|| err!(SshUnknownHost).subject(label))?;
    if fingerprint(&key) != fingerprint_shown {
        return Err(err!(SshHostKeyChanged)
            .subject(label)
            .detail(fingerprint(&key)));
    }
    let path = lock(&KNOWN_HOSTS)
        .clone()
        .ok_or_else(|| err!(MissingParameter).subject("known_hosts"))?;
    let (host, port) = split_label(label)?;
    keys::known_hosts::learn_known_hosts_path(&host, port, &key, &path)
        .map_err(|e| err!(Io).detail(e))?;
    lock(&PENDING).remove(label);
    Ok(())
}

fn split_label(label: &str) -> Result<(String, u16)> {
    let (host, port) = label
        .rsplit_once(':')
        .ok_or_else(|| err!(MissingParameter).subject("port"))?;
    let port = port
        .parse()
        .map_err(|_| err!(MissingParameter).subject("port"))?;
    Ok((host.to_string(), port))
}

/// Problème de clé relevé pendant la négociation, rendu en erreur après coup.
enum HostKeyProblem {
    Unknown(PublicKey),
    Changed(PublicKey),
}

/// Vérification de la clé du serveur SSH.
struct Checker {
    host: String,
    port: u16,
    problem: Arc<Mutex<Option<HostKeyProblem>>>,
}

impl client::Handler for Checker {
    type Error = russh::Error;

    async fn check_server_key(
        &mut self,
        server_key: &PublicKeyOrCertificate,
    ) -> std::result::Result<bool, Self::Error> {
        let key = match server_key {
            PublicKeyOrCertificate::PublicKey { key, .. } => key.clone(),
            // Certificat d'hôte : sa clé, vérifiée comme une autre (pas d'autorité de
            // certification lue ici).
            PublicKeyOrCertificate::Certificate(cert) => {
                PublicKey::new(cert.public_key().clone(), "")
            }
        };
        Ok(match host_key_status(&self.host, self.port, &key) {
            Some(true) => true,
            Some(false) => {
                *lock(&self.problem) = Some(HostKeyProblem::Changed(key));
                false
            }
            None => {
                *lock(&self.problem) = Some(HostKeyProblem::Unknown(key));
                false
            }
        })
    }
}

/// Clé connue (`Some(true)`), différente de celle enregistrée (`Some(false)`), inconnue
/// (`None`) dans les `known_hosts` lus.
fn host_key_status(host: &str, port: u16, key: &PublicKey) -> Option<bool> {
    for file in known_hosts_files().iter().filter(|f| f.is_file()) {
        match keys::check_known_hosts_path(host, port, key, file) {
            Ok(true) => return Some(true),
            Ok(false) => {}
            Err(keys::Error::KeyChanged { .. }) => return Some(false),
            // Fichier illisible : le suivant.
            Err(e) => log::warn!("known_hosts illisible ({}) : {e}", file.display()),
        }
    }
    None
}

/// Session SSH ouverte et authentifiée.
async fn open_session(spec: &SshTunnel) -> Result<client::Handle<Checker>> {
    let label = spec.label();
    let host = spec.host.trim().to_string();
    let port = spec.port();
    if host.is_empty() {
        return Err(err!(MissingParameter).subject("ssh.host"));
    }
    let problem = Arc::new(Mutex::new(None));
    let checker = Checker {
        host: host.clone(),
        port,
        problem: problem.clone(),
    };
    let config = Arc::new(client::Config {
        // Session gardée ouverte (pare-feux qui coupent les connexions inactives).
        keepalive_interval: Some(Duration::from_secs(30)),
        keepalive_max: 3,
        inactivity_timeout: None,
        ..Default::default()
    });
    let connected = tokio::time::timeout(
        CONNECT_TIMEOUT,
        client::connect(config, (host, port), checker),
    )
    .await;
    let mut handle = match connected {
        Err(_) => return Err(err!(SshUnreachable).subject(&label).detail("timeout")),
        Ok(Ok(handle)) => handle,
        Ok(Err(e)) => {
            let found = lock(&problem).take();
            return Err(match found {
                Some(HostKeyProblem::Unknown(key)) => {
                    let shown = fingerprint(&key);
                    lock(&PENDING).insert(label.clone(), key);
                    err!(SshUnknownHost).subject(&label).detail(shown)
                }
                Some(HostKeyProblem::Changed(key)) => err!(SshHostKeyChanged)
                    .subject(&label)
                    .detail(fingerprint(&key)),
                None => err!(SshUnreachable).subject(&label).detail(e),
            });
        }
    };
    let user = spec.username.trim().to_string();
    let auth = match spec.auth {
        SshAuth::Password => {
            handle
                .authenticate_password(user, spec.secret.clone().unwrap_or_default())
                .await
        }
        SshAuth::Key => {
            let path = expand_home(spec.key_file.as_deref().unwrap_or_default());
            let shown = path.display().to_string();
            if shown.is_empty() {
                return Err(err!(MissingParameter).subject("ssh.keyFile"));
            }
            let secret = spec.secret.as_deref().filter(|s| !s.is_empty());
            let key = keys::load_secret_key(&path, secret)
                .map_err(|e| err!(SshKeyFile).subject(&shown).detail(e))?;
            // RSA : SHA-2 si le serveur le permet (SHA-1 refusé par les serveurs récents).
            let hash = handle
                .best_supported_rsa_hash()
                .await
                .map_err(|e| err!(SshUnreachable).subject(&label).detail(e))?
                .flatten();
            handle
                .authenticate_publickey(user, PrivateKeyWithHashAlg::new(Arc::new(key), hash))
                .await
        }
    }
    .map_err(|e| err!(SshUnreachable).subject(&label).detail(e))?;
    if !auth.success() {
        return Err(err!(SshAuthFailed).subject(&label));
    }
    Ok(handle)
}

/// Tunnel ouvert : port local fixe, session SSH rouverte à la demande.
struct Tunnel {
    local_port: u16,
    target_host: String,
    target_port: u16,
    /// Derniers paramètres reçus (secret compris) : ceux d'une réouverture.
    spec: Mutex<SshTunnel>,
    session: tokio::sync::Mutex<Option<Arc<client::Handle<Checker>>>>,
}

impl Tunnel {
    /// Session SSH en état, rouverte si elle a été coupée.
    async fn session(&self) -> Result<Arc<client::Handle<Checker>>> {
        let mut current = self.session.lock().await;
        if let Some(handle) = current.as_ref().filter(|h| !h.is_closed()) {
            return Ok(handle.clone());
        }
        let spec = lock(&self.spec).clone();
        let handle = Arc::new(open_session(&spec).await?);
        *current = Some(handle.clone());
        Ok(handle)
    }

    /// Connexion locale reçue : relayée vers la base par un canal de la session SSH.
    async fn relay(&self, mut socket: TcpStream, origin_port: u16) {
        let session = match self.session().await {
            Ok(session) => session,
            Err(e) => {
                log::warn!("tunnel SSH : session indisponible : {e}");
                return;
            }
        };
        let channel = match session
            .channel_open_direct_tcpip(
                self.target_host.clone(),
                u32::from(self.target_port),
                "127.0.0.1",
                u32::from(origin_port),
            )
            .await
        {
            Ok(channel) => channel,
            Err(e) => {
                log::warn!(
                    "tunnel SSH : redirection vers {}:{} refusée : {e}",
                    self.target_host,
                    self.target_port
                );
                return;
            }
        };
        let mut stream = channel.into_stream();
        if let Err(e) = tokio::io::copy_bidirectional(&mut socket, &mut stream).await {
            log::debug!("tunnel SSH : connexion relayée terminée : {e}");
        }
    }
}

/// Tunnels ouverts, par compte SSH et base visée.
static TUNNELS: LazyLock<Mutex<HashMap<String, Arc<Tunnel>>>> = LazyLock::new(Default::default);

/// Port local d'un tunnel vers `target_host:target_port`, ouvert si besoin. La session SSH est
/// vérifiée (ou rouverte) ici : une erreur SSH (serveur, compte, clé) est rendue tout de suite,
/// pas cachée derrière l'échec de connexion du pilote.
pub async fn forward(spec: &SshTunnel, target_host: &str, target_port: u16) -> Result<u16> {
    let key = format!(
        "{}@{}#{:?}>{}:{}",
        spec.username.trim(),
        spec.label(),
        spec.auth,
        target_host,
        target_port
    );
    let existing = lock(&TUNNELS).get(&key).cloned();
    if let Some(tunnel) = existing {
        *lock(&tunnel.spec) = spec.clone();
        tunnel.session().await?;
        return Ok(tunnel.local_port);
    }
    let listener = TcpListener::bind(("127.0.0.1", 0)).await?;
    let local_port = listener.local_addr()?.port();
    let tunnel = Arc::new(Tunnel {
        local_port,
        target_host: target_host.to_string(),
        target_port,
        spec: Mutex::new(spec.clone()),
        session: tokio::sync::Mutex::new(None),
    });
    // Session et redirection essayées avant de garder le tunnel : erreurs dites tout de suite.
    let session = tunnel.session().await?;
    let probe = session
        .channel_open_direct_tcpip(target_host, u32::from(target_port), "127.0.0.1", 0)
        .await
        .map_err(|e| {
            err!(SshForwardRefused)
                .subject(format!("{target_host}:{target_port}"))
                .detail(e)
        })?;
    drop(probe);
    let serving = tunnel.clone();
    tokio::spawn(async move {
        loop {
            match listener.accept().await {
                Ok((socket, origin)) => {
                    let tunnel = serving.clone();
                    tokio::spawn(async move { tunnel.relay(socket, origin.port()).await });
                }
                Err(e) => {
                    log::warn!("tunnel SSH : connexion locale refusée : {e}");
                    tokio::time::sleep(Duration::from_millis(200)).await;
                }
            }
        }
    });
    lock(&TUNNELS).insert(key, tunnel);
    Ok(local_port)
}

/// Base visée par le tunnel : hôte (sans nom d'instance SQL Server) et port de la connexion.
fn target(config: &ConnectionConfig) -> Result<(String, u16)> {
    let host = config.host.trim();
    // `serveur\INSTANCE` : le port de l'instance (lu d'ordinaire par SQL Browser, en UDP, que
    // le tunnel ne transporte pas) doit être donné.
    let (host, instance) = match host.split_once('\\') {
        Some((host, _)) => (host, true),
        None => (host, false),
    };
    if host.is_empty() {
        return Err(err!(MissingParameter).subject("host"));
    }
    let port = match (config.port, instance) {
        (Some(port), _) => port,
        (None, true) => return Err(err!(MissingParameter).subject("port")),
        (None, false) => config
            .provider
            .default_port()
            .ok_or_else(|| err!(MissingParameter).subject("port"))?,
    };
    Ok((host.to_string(), port))
}

/// Connexion à ouvrir à travers le tunnel de `config` (s'il en a un) : même connexion, vers le
/// port local du tunnel ; `None` : connexion directe.
pub async fn tunneled(config: &ConnectionConfig) -> Result<Option<ConnectionConfig>> {
    let Some(spec) = config.ssh.as_ref() else {
        return Ok(None);
    };
    if !matches!(
        config.provider,
        Provider::Postgres
            | Provider::SqlServer
            | Provider::Oracle
            | Provider::Mysql
            | Provider::Mariadb
    ) {
        return Ok(None);
    }
    if config.raw_connection_string().is_some() {
        return Err(err!(SshConnectionString));
    }
    if config.ssl == SslMode::VerifyFull {
        return Err(err!(SshVerifyFull));
    }
    let (host, port) = target(config)?;
    let local = forward(spec, &host, port).await?;
    Ok(Some(ConnectionConfig {
        host: "127.0.0.1".into(),
        port: Some(local),
        ssh: None,
        ..config.clone()
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn config(provider: Provider, host: &str, port: Option<u16>) -> ConnectionConfig {
        let mut config: ConnectionConfig = serde_json::from_value(serde_json::json!({
            "id": "c",
            "name": "c",
            "provider": provider,
        }))
        .unwrap();
        config.host = host.into();
        config.port = port;
        config
    }

    #[test]
    fn target_of_the_tunnel() {
        let pg = config(Provider::Postgres, " db.internal ", None);
        assert_eq!(target(&pg).unwrap(), ("db.internal".into(), 5432));
        let ms = config(Provider::SqlServer, r"sql01\PROD", Some(1500));
        assert_eq!(target(&ms).unwrap(), ("sql01".into(), 1500));
        // Instance nommée sans port : SQL Browser (UDP) ne passe pas par le tunnel.
        let named = config(Provider::SqlServer, r"sql01\PROD", None);
        assert_eq!(
            target(&named).unwrap_err().code,
            crate::ErrorCode::MissingParameter
        );
        let ora = config(Provider::Oracle, "ora", None);
        assert_eq!(target(&ora).unwrap().1, 1521);
    }

    #[tokio::test]
    async fn tunnel_refused_with_a_connection_string_or_verify_full() {
        let ssh = SshTunnel {
            host: "bastion".into(),
            port: None,
            username: "me".into(),
            auth: SshAuth::Password,
            key_file: None,
            secret: None,
        };
        let mut pg = config(Provider::Postgres, "db", None);
        pg.ssh = Some(ssh);
        pg.connection_string = Some("postgres://db/app".into());
        assert_eq!(
            tunneled(&pg).await.unwrap_err().code,
            crate::ErrorCode::SshConnectionString
        );
        pg.connection_string = None;
        pg.ssl = SslMode::VerifyFull;
        assert_eq!(
            tunneled(&pg).await.unwrap_err().code,
            crate::ErrorCode::SshVerifyFull
        );
        // Base locale : pas de tunnel.
        let mut lite = config(Provider::Sqlite, "", None);
        lite.ssh = pg.ssh.clone();
        assert!(tunneled(&lite).await.unwrap().is_none());
    }

    #[test]
    fn secret_never_written_nor_shown() {
        let ssh = SshTunnel {
            host: "bastion".into(),
            port: Some(2222),
            username: "me".into(),
            auth: SshAuth::Key,
            key_file: Some("~/.ssh/id_ed25519".into()),
            secret: Some("phrase".into()),
        };
        let json = serde_json::to_string(&ssh).unwrap();
        assert!(!json.contains("phrase"));
        assert!(json.contains(r#""auth":"key""#));
        assert!(!format!("{ssh:?}").contains("phrase"));
        assert_eq!(ssh.label(), "bastion:2222");
        let back: SshTunnel = serde_json::from_str(&json).unwrap();
        assert_eq!(back.secret, None);
        assert!(expand_home("~/.ssh/id_ed25519").ends_with(".ssh/id_ed25519"));
    }

    /// Les capacités de russh sont des features (0.66) : en perdre une compile encore, mais
    /// coupe des serveurs, des clés, ou fait passer une clé changée pour inconnue.
    #[test]
    fn algorithms_offered() {
        let offered = russh::Preferred::DEFAULT;
        let kex: Vec<&str> = offered.kex.iter().map(|n| n.as_ref()).collect();
        for name in [
            "mlkem768x25519-sha256",
            "curve25519-sha256",
            "diffie-hellman-group-exchange-sha256",
            "diffie-hellman-group14-sha256",
        ] {
            assert!(kex.contains(&name), "{name} absent de {kex:?}");
        }
        let ciphers: Vec<&str> = offered.cipher.iter().map(|n| n.as_ref()).collect();
        for name in [
            "chacha20-poly1305@openssh.com",
            "aes256-gcm@openssh.com",
            "aes256-ctr",
            "aes128-ctr",
        ] {
            assert!(ciphers.contains(&name), "{name} absent de {ciphers:?}");
        }
        let keys: Vec<String> = offered.key.iter().map(|k| k.to_string()).collect();
        for name in ["ssh-ed25519", "ecdsa-sha2-nistp256", "rsa-sha2-512"] {
            assert!(keys.iter().any(|k| k == name), "{name} absent de {keys:?}");
        }
    }

    /// Ligne hachée de `known_hosts` (réglage `HashKnownHosts` de Debian et d'Ubuntu) : clé
    /// reconnue, et clé différente signalée comme changée, pas comme inconnue.
    #[test]
    fn hashed_known_hosts() {
        let known = "AAAAC3NzaC1lZDI1NTE5AAAAIP1O2AcMzQlYlti55lITmnwiCwFSjEQD//60eT3WKUcm";
        let other = "AAAAC3NzaC1lZDI1NTE5AAAAIEBp5vDVply7T+THoE3sDY+9OryxtP5pGjvX02JsNsqu";
        // Écrite par `ssh-keygen -H` pour « example.com ».
        let hash = "|1|LGCu4tSgKZhRPXrwCzOoOETESm4=|HJz2HTREhI4dXLCJY7bWZA6hYys=";
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("known_hosts");
        std::fs::write(&path, format!("{hash} ssh-ed25519 {known}\n")).unwrap();
        let check = |key: &str| {
            let key = keys::parse_public_key_base64(key).unwrap();
            keys::check_known_hosts_path("example.com", 22, &key, &path)
        };
        assert!(check(known).unwrap());
        assert!(matches!(check(other), Err(keys::Error::KeyChanged { .. })));
    }

    /// Clé privée protégée par une phrase de passe (format OpenSSH : bcrypt et AES).
    #[test]
    fn encrypted_private_key() {
        let mut rng = keys::key::safe_rng();
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("id_ed25519");
        keys::PrivateKey::random(&mut rng, keys::Algorithm::Ed25519)
            .unwrap()
            .encrypt(&mut rng, "phrase")
            .unwrap()
            .write_openssh_file(&path, keys::ssh_key::LineEnding::LF)
            .unwrap();
        assert!(keys::load_secret_key(&path, None).is_err());
        assert!(keys::load_secret_key(&path, Some("faux")).is_err());
        assert!(keys::load_secret_key(&path, Some("phrase")).is_ok());
    }

    #[test]
    fn trusting_needs_the_key_seen() {
        assert_eq!(
            trust_host("inconnu:22", "SHA256:x").unwrap_err().code,
            crate::ErrorCode::SshUnknownHost
        );
        assert_eq!(split_label("h:2222").unwrap(), ("h".into(), 2222));
        assert!(split_label("h").is_err());
    }
}
