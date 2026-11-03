//! Pare-feu des serveurs Azure SQL : une connexion refusée par le pare-feu (erreur 40615,
//! adresse IP du poste non autorisée) peut être débloquée sans quitter Datanuki, comme dans
//! SSMS ou Azure Data Studio. L'identité est celle d'Azure CLI (`az login`, déjà connecté sur
//! le poste) : `az account get-access-token` donne un jeton pour Azure Resource Manager, qui
//! reste dans le moteur (jamais envoyé à l'interface). Le serveur est retrouvé dans les
//! abonnements du compte par Azure Resource Graph, puis la règle est créée par l'API REST
//! (`Microsoft.Sql/servers/firewallRules`). Les formats sont lus ici (testés) ; seuls les appels
//! réseau et la CLI ne le sont pas, faute d'abonnement Azure dans les tests.

use std::path::{Path, PathBuf};
use std::process::{Command, Output};
use std::time::Duration;

use base64::Engine;
use datanuki_core::{err, Error};
use serde::{Deserialize, Serialize};

const ARM: &str = "https://management.azure.com";
const SQL_API: &str = "2021-11-01";
const GRAPH_API: &str = "2021-03-01";

/* ── Azure CLI ─────────────────────────────────────────────────────────────── */

/// Noms de la CLI : script `az.cmd` sous Windows, `az` ailleurs.
const NAMES: &[&str] = if cfg!(windows) {
    &["az.cmd", "az.exe"]
} else {
    &["az"]
};

/// Dossiers d'installation usuels en plus du PATH (une application lancée depuis un
/// raccourci n'hérite pas toujours du PATH mis à jour par l'installateur).
fn extra_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if cfg!(windows) {
        for var in ["ProgramFiles", "ProgramFiles(x86)"] {
            if let Some(base) = std::env::var_os(var) {
                dirs.push(
                    Path::new(&base)
                        .join("Microsoft SDKs")
                        .join("Azure")
                        .join("CLI2")
                        .join("wbin"),
                );
            }
        }
    } else {
        dirs.push("/opt/homebrew/bin".into());
        dirs.push("/usr/local/bin".into());
        dirs.push("/usr/bin".into());
    }
    dirs
}

/// Chemin d'Azure CLI, si elle est installée.
pub fn program() -> Option<PathBuf> {
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).collect())
        .unwrap_or_default();
    dirs.extend(extra_dirs());
    dirs.into_iter()
        .flat_map(|dir| NAMES.iter().map(move |name| dir.join(name)))
        .find(|path| path.is_file())
}

fn run(program: &Path, args: &[&str]) -> Result<Output, Error> {
    let mut cmd = Command::new(program);
    cmd.args(args)
        .args(["--output", "json", "--only-show-errors"]);
    cmd.env("AZURE_CORE_NO_COLOR", "1");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW : pas de console qui s'affiche
    }
    cmd.output().map_err(|e| err!(AzureCliMissing).detail(e))
}

/// Message d'erreur de la CLI : connexion à faire (ou expirée), sinon erreur brute.
fn cli_error(output: &Output) -> Error {
    let message = String::from_utf8_lossy(&output.stderr).trim().to_string();
    if needs_login(&message) {
        err!(AzureLogin).detail(message)
    } else {
        err!(AzureRequest).subject("Azure CLI").detail(message)
    }
}

/// La CLI demande une (nouvelle) connexion : « Please run 'az login' », jeton expiré…
pub fn needs_login(message: &str) -> bool {
    let lower = message.to_lowercase();
    lower.contains("az login")
        || lower.contains("aadsts700082")
        || lower.contains("aadsts50173")
        || lower.contains("refresh token has expired")
        || lower.contains("interaction_required")
}

/// État d'Azure CLI pour l'interface : installée, et compte connecté s'il y en a un.
#[derive(Debug, Clone, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AzureStatus {
    pub installed: bool,
    /// Compte (adresse) de la session de la CLI ; `None` : `az login` à faire.
    pub account: Option<String>,
}

pub fn status() -> AzureStatus {
    let Some(program) = program() else {
        return AzureStatus::default();
    };
    let account = run(&program, &["account", "show"])
        .ok()
        .filter(|o| o.status.success())
        .and_then(|o| account_name(&String::from_utf8_lossy(&o.stdout)));
    AzureStatus {
        installed: true,
        account,
    }
}

/// Compte de `az account show` (`user.name`).
pub fn account_name(json: &str) -> Option<String> {
    let value: serde_json::Value = serde_json::from_str(json).ok()?;
    value["user"]["name"]
        .as_str()
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

/// `az login` : ouvre le navigateur du poste, se termine une fois la connexion faite.
pub fn login() -> Result<AzureStatus, Error> {
    let program = program().ok_or_else(|| err!(AzureCliMissing))?;
    let output = run(&program, &["login"])?;
    if !output.status.success() {
        return Err(cli_error(&output));
    }
    Ok(status())
}

/// Jeton d'Azure Resource Manager de la session de la CLI, et compte qu'il désigne.
fn token() -> Result<(String, Option<String>), Error> {
    let program = program().ok_or_else(|| err!(AzureCliMissing))?;
    let output = run(
        &program,
        &["account", "get-access-token", "--resource", ARM],
    )?;
    if !output.status.success() {
        return Err(cli_error(&output));
    }
    let json = String::from_utf8_lossy(&output.stdout);
    let token = access_token(&json).ok_or_else(|| err!(AzureRequest).subject("Azure CLI"))?;
    let account = token_account(&token);
    Ok((token, account))
}

/// `accessToken` de `az account get-access-token`.
pub fn access_token(json: &str) -> Option<String> {
    let value: serde_json::Value = serde_json::from_str(json).ok()?;
    value["accessToken"]
        .as_str()
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

/// Compte inscrit dans le jeton (JWT : `upn`, `unique_name`, `preferred_username`), lu sans
/// vérifier la signature (affichage seulement : c'est Azure qui vérifie le jeton).
pub fn token_account(token: &str) -> Option<String> {
    let payload = token.split('.').nth(1)?;
    let bytes = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(payload.trim_end_matches('='))
        .ok()?;
    let claims: serde_json::Value = serde_json::from_slice(&bytes).ok()?;
    ["upn", "unique_name", "preferred_username", "email"]
        .iter()
        .find_map(|k| claims[*k].as_str().filter(|s| !s.is_empty()))
        .map(str::to_string)
}

/* ── Serveur et règle ──────────────────────────────────────────────────────── */

/// Serveur Azure SQL retrouvé dans les abonnements du compte.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AzureServer {
    /// Identifiant de ressource (`/subscriptions/…/resourceGroups/…/providers/Microsoft.Sql/servers/…`).
    pub id: String,
    pub name: String,
    pub resource_group: String,
    pub subscription_id: String,
    pub subscription_name: Option<String>,
    /// Compte Azure utilisé (celui de la CLI).
    pub account: Option<String>,
}

/// Nom court du serveur : `nom.database.windows.net` (ou `tcp:nom…,1433`) → `nom`.
pub fn server_name(host: &str) -> String {
    let host = host.trim();
    let host = host.strip_prefix("tcp:").unwrap_or(host);
    let host = host.split([',', '\\']).next().unwrap_or(host);
    host.split('.').next().unwrap_or(host).to_lowercase()
}

/// Requête Resource Graph : le serveur, avec le nom de son abonnement.
pub fn graph_query(server: &str) -> serde_json::Value {
    let name = server_name(server).replace('\'', "");
    serde_json::json!({
        "query": format!(
            "resources | where type =~ 'microsoft.sql/servers' and name =~ '{name}' \
             | join kind=leftouter (resourcecontainers \
             | where type =~ 'microsoft.resources/subscriptions' \
             | project subscriptionId, subscriptionName = name) on subscriptionId \
             | project id, name, resourceGroup, subscriptionId, subscriptionName"
        ),
        "options": { "resultFormat": "objectArray" }
    })
}

/// Serveurs de la réponse de Resource Graph.
pub fn graph_servers(json: &serde_json::Value) -> Vec<AzureServer> {
    let text = |row: &serde_json::Value, key: &str| {
        row[key]
            .as_str()
            .filter(|s| !s.is_empty())
            .map(str::to_string)
    };
    json["data"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|row| {
            Some(AzureServer {
                id: text(row, "id")?,
                name: text(row, "name")?,
                resource_group: text(row, "resourceGroup").unwrap_or_default(),
                subscription_id: text(row, "subscriptionId").unwrap_or_default(),
                subscription_name: text(row, "subscriptionName"),
                account: None,
            })
        })
        .collect()
}

/// Adresse IPv4 écrite en clair (quatre nombres de 0 à 255).
pub fn ipv4(text: &str) -> Option<std::net::Ipv4Addr> {
    text.trim().parse().ok()
}

/// Nom de règle accepté par Azure : 1 à 128 caractères, sans `<>*%&:\/?`.
pub fn valid_rule_name(name: &str) -> bool {
    let name = name.trim();
    !name.is_empty()
        && name.len() <= 128
        && !name.contains(['<', '>', '*', '%', '&', ':', '\\', '/', '?'])
}

/// Adresse de la règle de pare-feu d'un serveur.
pub fn rule_url(base: &str, server_id: &str, name: &str) -> String {
    let encoded: String = name
        .trim()
        .chars()
        .map(|c| match c {
            ' ' => "%20".to_string(),
            '#' => "%23".to_string(),
            c => c.to_string(),
        })
        .collect();
    format!(
        "{base}{}/firewallRules/{encoded}?api-version={SQL_API}",
        server_id.trim_end_matches('/')
    )
}

fn client() -> reqwest::Client {
    crate::ai::install_tls();
    reqwest::Client::builder()
        .user_agent(concat!("Datanuki/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(60))
        .build()
        .unwrap_or_default()
}

/// Réponse d'Azure en erreur : droits insuffisants (403), sinon le message d'Azure.
async fn arm_error(response: reqwest::Response) -> Error {
    let status = response.status();
    let body = response.text().await.unwrap_or_default();
    let message = serde_json::from_str::<serde_json::Value>(&body)
        .ok()
        .and_then(|v| v["error"]["message"].as_str().map(str::to_string))
        .unwrap_or(body);
    if status == reqwest::StatusCode::FORBIDDEN || status == reqwest::StatusCode::UNAUTHORIZED {
        err!(AzureForbidden).detail(message)
    } else {
        err!(AzureRequest)
            .subject(format!("Azure ({status})"))
            .detail(message)
    }
}

/// Serveur Azure SQL d'après son nom d'hôte, cherché dans les abonnements du compte.
pub async fn find_server(host: &str) -> Result<AzureServer, Error> {
    let (token, account) = tauri::async_runtime::spawn_blocking(token)
        .await
        .map_err(|e| err!(Task).detail(e))??;
    let response = client()
        .post(format!(
            "{ARM}/providers/Microsoft.ResourceGraph/resources?api-version={GRAPH_API}"
        ))
        .bearer_auth(&token)
        .json(&graph_query(host))
        .send()
        .await
        .map_err(|e| err!(AzureRequest).subject("Azure").detail(e))?;
    if !response.status().is_success() {
        return Err(arm_error(response).await);
    }
    let json: serde_json::Value = response
        .json()
        .await
        .map_err(|e| err!(AzureRequest).subject("Azure").detail(e))?;
    let mut servers = graph_servers(&json);
    if servers.is_empty() {
        return Err(err!(AzureServerNotFound)
            .subject(server_name(host))
            .detail(account.clone().unwrap_or_default()));
    }
    let mut server = servers.remove(0);
    server.account = account;
    Ok(server)
}

/// Crée (ou remplace) une règle de pare-feu du serveur pour la plage d'adresses donnée.
pub async fn add_firewall_rule(
    server_id: &str,
    name: &str,
    start: &str,
    end: &str,
) -> Result<(), Error> {
    let (Some(start), Some(end)) = (ipv4(start), ipv4(end)) else {
        return Err(err!(MissingParameter).subject("IP"));
    };
    if !valid_rule_name(name) || !server_id.starts_with("/subscriptions/") {
        return Err(err!(MissingParameter).subject("name"));
    }
    let (token, _) = tauri::async_runtime::spawn_blocking(token)
        .await
        .map_err(|e| err!(Task).detail(e))??;
    let response = client()
        .put(rule_url(ARM, server_id, name))
        .bearer_auth(&token)
        .json(&serde_json::json!({
            "properties": { "startIpAddress": start.to_string(), "endIpAddress": end.to_string() }
        }))
        .send()
        .await
        .map_err(|e| err!(AzureRequest).subject("Azure").detail(e))?;
    if response.status().is_success() {
        Ok(())
    } else {
        Err(arm_error(response).await)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nom_du_serveur() {
        assert_eq!(
            server_name("sql-exemple-staging.database.windows.net"),
            "sql-exemple-staging"
        );
        assert_eq!(server_name("tcp:Srv1.database.windows.net,1433"), "srv1");
        assert_eq!(server_name("srv2"), "srv2");
    }

    #[test]
    fn requete_et_reponse_de_resource_graph() {
        let query = graph_query("o'brien.database.windows.net");
        let text = query["query"].as_str().unwrap();
        assert!(text.contains("name =~ 'obrien'"));
        assert!(text.contains("subscriptionName"));
        let json = serde_json::json!({
            "totalRecords": 1,
            "data": [{
                "id": "/subscriptions/1111/resourceGroups/rg-data/providers/Microsoft.Sql/servers/srv1",
                "name": "srv1",
                "resourceGroup": "rg-data",
                "subscriptionId": "1111",
                "subscriptionName": "MEMOTECH"
            }, { "name": "sans identifiant" }]
        });
        let servers = graph_servers(&json);
        assert_eq!(servers.len(), 1);
        assert_eq!(servers[0].resource_group, "rg-data");
        assert_eq!(servers[0].subscription_name.as_deref(), Some("MEMOTECH"));
        assert!(graph_servers(&serde_json::json!({})).is_empty());
    }

    #[test]
    fn jeton_et_compte() {
        // JWT fictif : en-tête et charge en Base64url, signature quelconque.
        let payload = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(
            r#"{"aud":"https://management.azure.com","upn":"ada@exemple.onmicrosoft.com"}"#,
        );
        let token = format!("eyJhbGciOiJSUzI1NiJ9.{payload}.c2ln");
        assert_eq!(
            token_account(&token).as_deref(),
            Some("ada@exemple.onmicrosoft.com")
        );
        assert_eq!(token_account("pas-un-jwt"), None);
        let json = format!(
            r#"{{"accessToken":"{token}","expiresOn":"2026-11-02 18:00:00","tokenType":"Bearer"}}"#
        );
        assert_eq!(access_token(&json).as_deref(), Some(token.as_str()));
        assert_eq!(
            account_name(r#"{"user":{"name":"ada@exemple.com","type":"user"}}"#).as_deref(),
            Some("ada@exemple.com")
        );
    }

    #[test]
    fn connexion_a_refaire() {
        assert!(needs_login(
            "ERROR: Please run 'az login' to setup account."
        ));
        assert!(needs_login(
            "AADSTS700082: The refresh token has expired due to inactivity."
        ));
        assert!(!needs_login(
            "ERROR: (ResourceNotFound) The Resource was not found."
        ));
    }

    #[test]
    fn regle_de_pare_feu() {
        assert!(valid_rule_name("ClientIPAddress_20261102044225"));
        assert!(!valid_rule_name("a/b"));
        assert!(!valid_rule_name("  "));
        assert!(ipv4("198.51.100.212").is_some());
        assert!(ipv4("198.51.100.256").is_none());
        assert_eq!(
            rule_url(ARM, "/subscriptions/1/resourceGroups/rg/providers/Microsoft.Sql/servers/s1", "Poste Ada"),
            "https://management.azure.com/subscriptions/1/resourceGroups/rg/providers/Microsoft.Sql/servers/s1/firewallRules/Poste%20Ada?api-version=2021-11-01"
        );
    }
}
