//! Authentification Microsoft Entra ID (Azure AD) des connexions SQL Server / Azure SQL
//! (issue #56) : un jeton d'accès pour Azure SQL, donné au serveur à la place d'un compte SQL
//! (`AuthMethod::AADToken` de tiberius).
//!
//! - **Azure CLI** : la session de `az login` du poste (`az account get-access-token`), comme
//!   « Active Directory Default » de SSMS ; aucun secret dans Datanuki.
//! - **Principal de service** : identifiant d'application (champ Utilisateur), locataire, et
//!   secret client (au trousseau, comme un mot de passe) ; flux « client credentials ».
//!
//! Les jetons sont gardés en mémoire jusqu'à quelques minutes de leur expiration, et redemandés
//! à chaque connexion ou réouverture (un jeton dure environ une heure).

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use crate::{err, Result};

/// Ressource Azure SQL (Azure CLI) et portée équivalente (plateforme d'identités v2).
pub const SQL_RESOURCE: &str = "https://database.windows.net/";
const SQL_SCOPE: &str = "https://database.windows.net/.default";

/// Autorité d'Entra ID (cloud public).
pub const AUTHORITY: &str = "https://login.microsoftonline.com";

/// Marge avant l'expiration d'un jeton : redemandé avant (connexion longue à ouvrir).
const MARGIN: Duration = Duration::from_secs(5 * 60);

/// Méthode Entra ID choisie pour une connexion.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntraAuth {
    pub method: EntraMethod,
    /// Locataire (identifiant ou domaine) : obligatoire pour un principal de service, facultatif
    /// pour Azure CLI (sinon celui de la session).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tenant: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum EntraMethod {
    /// Session d'Azure CLI (`az login`).
    AzureCli,
    /// Application (identifiant client) et secret client.
    ServicePrincipal,
}

/// De quoi obtenir un jeton : gardé par le pilote pour ses réouvertures.
#[derive(Clone)]
pub struct TokenSource {
    method: EntraMethod,
    tenant: Option<String>,
    client_id: String,
    secret: String,
}

impl std::fmt::Debug for TokenSource {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("TokenSource")
            .field("method", &self.method)
            .field("tenant", &self.tenant)
            .field("client_id", &self.client_id)
            .finish_non_exhaustive()
    }
}

/// Jetons obtenus, par source (méthode, locataire, application), avec leur expiration.
static CACHE: LazyLock<Mutex<HashMap<String, (String, Instant)>>> = LazyLock::new(Default::default);

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

impl TokenSource {
    /// Source d'une connexion : `client_id` (champ Utilisateur) et `secret` (mot de passe du
    /// trousseau) servent au principal de service.
    pub fn new(auth: &EntraAuth, client_id: &str, secret: &str) -> Self {
        Self {
            method: auth.method,
            tenant: auth
                .tenant
                .as_deref()
                .map(str::trim)
                .filter(|t| !t.is_empty())
                .map(str::to_string),
            client_id: client_id.trim().to_string(),
            secret: secret.to_string(),
        }
    }

    fn key(&self) -> String {
        format!(
            "{:?}|{}|{}",
            self.method,
            self.tenant.as_deref().unwrap_or_default(),
            self.client_id
        )
    }

    /// Jeton d'Azure SQL valide encore au moins quelques minutes (gardé, sinon redemandé).
    pub async fn token(&self) -> Result<String> {
        let key = self.key();
        if let Some((token, expires)) = lock(&CACHE).get(&key) {
            if *expires > Instant::now() + MARGIN {
                return Ok(token.clone());
            }
        }
        let (token, lifetime) = match self.method {
            EntraMethod::AzureCli => {
                let tenant = self.tenant.clone();
                tokio::task::spawn_blocking(move || azure_cli_token(tenant.as_deref()))
                    .await
                    .map_err(|e| err!(Task).detail(e))??
            }
            EntraMethod::ServicePrincipal => {
                let tenant = self
                    .tenant
                    .as_deref()
                    .ok_or_else(|| err!(MissingParameter).subject("tenant"))?;
                if self.client_id.is_empty() {
                    return Err(err!(MissingParameter).subject("username"));
                }
                service_principal_token(AUTHORITY, tenant, &self.client_id, &self.secret).await?
            }
        };
        lock(&CACHE).insert(key, (token.clone(), Instant::now() + lifetime));
        Ok(token)
    }
}

/// Jeton d'Azure SQL de la session d'Azure CLI.
fn azure_cli_token(tenant: Option<&str>) -> Result<(String, Duration)> {
    let program = crate::azure_cli::program().ok_or_else(|| err!(AzureCliMissing))?;
    let mut args = vec!["account", "get-access-token", "--resource", SQL_RESOURCE];
    if let Some(tenant) = tenant {
        args.extend(["--tenant", tenant]);
    }
    let output = crate::azure_cli::run(&program, &args)?;
    if !output.status.success() {
        return Err(crate::azure_cli::cli_error(&output));
    }
    cli_token(&String::from_utf8_lossy(&output.stdout))
        .ok_or_else(|| err!(AzureRequest).subject("Azure CLI"))
}

/// Jeton et durée restante de `az account get-access-token` : `expires_on` (secondes depuis
/// 1970, CLI récentes) ; sans lui, 45 minutes par prudence (`expiresOn` est en heure locale).
pub fn cli_token(json: &str) -> Option<(String, Duration)> {
    let token = crate::azure_cli::access_token(json)?;
    let value: serde_json::Value = serde_json::from_str(json).ok()?;
    let expires_on = value["expires_on"]
        .as_i64()
        .or_else(|| value["expires_on"].as_str().and_then(|s| s.parse().ok()));
    let lifetime = expires_on
        .map(|at| {
            let now = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_secs() as i64)
                .unwrap_or_default();
            Duration::from_secs(at.saturating_sub(now).max(0) as u64)
        })
        .unwrap_or(Duration::from_secs(45 * 60));
    Some((token, lifetime))
}

/// Réponse du point de terminaison de jetons (succès ou erreur `AADSTS…`).
#[derive(Deserialize)]
struct TokenResponse {
    access_token: Option<String>,
    expires_in: Option<u64>,
    error: Option<String>,
    error_description: Option<String>,
}

/// Jeton d'un principal de service (flux « client credentials » de la plateforme v2).
pub async fn service_principal_token(
    authority: &str,
    tenant: &str,
    client_id: &str,
    secret: &str,
) -> Result<(String, Duration)> {
    let url = format!(
        "{}/{}/oauth2/v2.0/token",
        authority.trim_end_matches('/'),
        urlencode(tenant)
    );
    let client = reqwest::Client::builder()
        .tls_backend_preconfigured(crate::drivers::tls::client_config(true))
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| err!(Unreachable).detail(e))?;
    let response = client
        .post(url)
        .form(&[
            ("grant_type", "client_credentials"),
            ("client_id", client_id),
            ("client_secret", secret),
            ("scope", SQL_SCOPE),
        ])
        .send()
        .await
        .map_err(|e| {
            err!(Unreachable)
                .subject("login.microsoftonline.com")
                .detail(e)
        })?;
    let status = response.status();
    let body: TokenResponse = response
        .json()
        .await
        .map_err(|e| err!(AzureRequest).subject("Entra ID").detail(e))?;
    match body.access_token {
        Some(token) if status.is_success() => {
            Ok((token, Duration::from_secs(body.expires_in.unwrap_or(3600))))
        }
        _ => {
            let detail = body
                .error_description
                .or(body.error)
                .unwrap_or_else(|| status.to_string());
            // Application, secret ou locataire refusés : comme un mot de passe refusé.
            Err(if status.is_client_error() {
                err!(AuthFailed).subject("Entra ID").detail(detail)
            } else {
                err!(AzureRequest).subject("Entra ID").detail(detail)
            })
        }
    }
}

/// Locataire dans l'adresse : lettres, chiffres, `.`, `-` gardés, le reste encodé.
fn urlencode(text: &str) -> String {
    text.trim()
        .bytes()
        .map(|b| {
            if b.is_ascii_alphanumeric() || b"-._".contains(&b) {
                (b as char).to_string()
            } else {
                format!("%{b:02X}")
            }
        })
        .collect()
}

/// `Authentication=` d'une chaîne de connexion ADO.NET / JDBC : méthode Entra ID reconnue.
pub fn method_from_string(value: &str) -> Option<EntraMethod> {
    let compact: String = value
        .chars()
        .filter(|c| !c.is_whitespace())
        .collect::<String>()
        .to_ascii_lowercase();
    match compact.as_str() {
        "activedirectorydefault" | "activedirectoryinteractive" | "activedirectoryintegrated" => {
            Some(EntraMethod::AzureCli)
        }
        "activedirectoryserviceprincipal" => Some(EntraMethod::ServicePrincipal),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    #[test]
    fn azure_cli_response() {
        let at = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_secs()
            + 3000;
        let json = format!(
            r#"{{"accessToken":"eyJ0","expiresOn":"2026-11-22 10:00:00.000000","expires_on":{at},"tokenType":"Bearer"}}"#
        );
        let (token, lifetime) = cli_token(&json).unwrap();
        assert_eq!(token, "eyJ0");
        assert!(lifetime > Duration::from_secs(2900) && lifetime <= Duration::from_secs(3000));
        // CLI anciennes : sans `expires_on`, 45 minutes.
        let (_, old) = cli_token(r#"{"accessToken":"x","expiresOn":"…"}"#).unwrap();
        assert_eq!(old, Duration::from_secs(45 * 60));
        assert!(cli_token(r#"{"accessToken":""}"#).is_none());
    }

    #[test]
    fn connection_string_methods() {
        assert_eq!(
            method_from_string("Active Directory Default"),
            Some(EntraMethod::AzureCli)
        );
        assert_eq!(
            method_from_string("ActiveDirectoryServicePrincipal"),
            Some(EntraMethod::ServicePrincipal)
        );
        assert_eq!(method_from_string("SqlPassword"), None);
        assert_eq!(
            urlencode("contoso.onmicrosoft.com"),
            "contoso.onmicrosoft.com"
        );
        assert_eq!(urlencode("a/b"), "a%2Fb");
    }

    #[test]
    fn secret_never_shown() {
        let auth = EntraAuth {
            method: EntraMethod::ServicePrincipal,
            tenant: Some(" t ".into()),
        };
        let source = TokenSource::new(&auth, " app ", "s3cret");
        assert!(!format!("{source:?}").contains("s3cret"));
        assert_eq!(source.tenant.as_deref(), Some("t"));
        assert_eq!(source.client_id, "app");
    }

    /// Point de terminaison de jetons simulé : une réponse HTTP par connexion.
    async fn fake_authority(status: &'static str, body: &'static str) -> String {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        tokio::spawn(async move {
            while let Ok((mut socket, _)) = listener.accept().await {
                let mut request = vec![0u8; 4096];
                let read = socket.read(&mut request).await.unwrap_or(0);
                let text = String::from_utf8_lossy(&request[..read]).to_string();
                assert!(text.starts_with("POST /tenant-1/oauth2/v2.0/token"));
                assert!(text.contains("grant_type=client_credentials"));
                assert!(text.contains("scope=https%3A%2F%2Fdatabase.windows.net%2F.default"));
                let reply = format!(
                    "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = socket.write_all(reply.as_bytes()).await;
            }
        });
        format!("http://{address}")
    }

    #[tokio::test]
    async fn service_principal_token_and_refusal() {
        let ok = fake_authority(
            "200 OK",
            r#"{"token_type":"Bearer","expires_in":3599,"access_token":"jeton-sql"}"#,
        )
        .await;
        let (token, lifetime) = service_principal_token(&ok, "tenant-1", "app", "secret")
            .await
            .unwrap();
        assert_eq!(
            (token.as_str(), lifetime),
            ("jeton-sql", Duration::from_secs(3599))
        );

        let refused = fake_authority(
            "401 Unauthorized",
            r#"{"error":"invalid_client","error_description":"AADSTS7000215: Invalid client secret provided."}"#,
        )
        .await;
        let error = service_principal_token(&refused, "tenant-1", "app", "faux")
            .await
            .unwrap_err();
        assert_eq!(error.code, crate::ErrorCode::AuthFailed);
        assert!(error.detail.unwrap().contains("AADSTS7000215"));
    }
}
