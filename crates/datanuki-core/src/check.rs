//! Vérification des connexions enregistrées (accueil) : chacune est ouverte puis refermée,
//! en parallèle (quelques-unes à la fois) et avec un délai, pour dire celles qui répondent
//! (temps, version), celles en erreur (code du motif) et celles sans mot de passe.
//!
//! Sans mot de passe enregistré, une base qui en demande un n'est pas essayée : une tentative
//! sans mot de passe compterait comme un échec de connexion (comptes verrouillés au bout de
//! quelques échecs sous Oracle ou SQL Server).

use std::sync::Arc;
use std::time::{Duration, Instant};

use serde::Serialize;
use tokio::sync::Semaphore;

use crate::types::ConnectionConfig;
use crate::{err, Error};

/// Connexions essayées en même temps.
const PARALLEL: usize = 6;

/// Résultat de la vérification d'une connexion.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionCheck {
    pub id: String,
    pub status: CheckStatus,
    /// Durée de l'ouverture (ms), connexion et première requête comprises.
    pub ms: Option<u64>,
    /// Produit et version annoncés par le serveur.
    pub version: Option<String>,
    pub error: Option<Error>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum CheckStatus {
    /// Le serveur (ou le fichier) répond.
    Ok,
    /// Erreur : serveur injoignable, identifiants refusés, base inconnue, délai dépassé…
    Failed,
    /// Mot de passe demandé mais absent du trousseau : pas essayé.
    MissingPassword,
}

/// Connexion à vérifier : configuration et mot de passe du trousseau (s'il y en a un).
pub struct CheckItem {
    pub config: ConnectionConfig,
    pub password: Option<String>,
}

/// La connexion a-t-elle besoin d'un mot de passe ? Pas pour un fichier (sauf SQLite chiffré :
/// sa clé) ni en authentification Windows (champ ou chaîne de connexion).
pub fn needs_password(config: &ConnectionConfig) -> bool {
    if config.is_encrypted_file() {
        return true;
    }
    if config.provider.is_file() || config.integrated {
        return false;
    }
    // Entra ID par Azure CLI : la session du poste, pas de secret (le principal de service a
    // son secret client à la place du mot de passe).
    if config
        .entra
        .as_ref()
        .is_some_and(|e| e.method == crate::entra::EntraMethod::AzureCli)
    {
        return false;
    }
    let raw = config
        .raw_connection_string()
        .unwrap_or_default()
        .to_ascii_lowercase();
    // `Authentication=Active Directory Default` (ou Interactive, Integrated) : session du poste.
    let compact: String = raw.chars().filter(|c| !c.is_whitespace()).collect();
    if ["default", "interactive", "integrated"]
        .iter()
        .any(|m| compact.contains(&format!("authentication=activedirectory{m}")))
    {
        return false;
    }
    !(raw.contains("integrated security=true")
        || raw.contains("integrated security=sspi")
        || raw.contains("trusted_connection=yes")
        || raw.contains("trusted_connection=true")
        || raw.contains("integratedsecurity=true"))
}

/// Vérifie une connexion (au plus `timeout`).
pub async fn check(item: CheckItem, timeout: Duration) -> ConnectionCheck {
    let id = item.config.id.clone();
    let missing = item.password.as_deref().is_none_or(str::is_empty);
    if missing && needs_password(&item.config) {
        return ConnectionCheck {
            id,
            status: CheckStatus::MissingPassword,
            ms: None,
            version: None,
            error: None,
        };
    }
    let started = Instant::now();
    let attempt = crate::session::test_connection(&item.config, item.password.as_deref());
    let outcome = match tokio::time::timeout(timeout, attempt).await {
        Ok(result) => result,
        Err(_) => Err(err!(Unreachable).detail(format!("{} s", timeout.as_secs()))),
    };
    let ms = Some(started.elapsed().as_millis() as u64);
    match outcome {
        Ok(info) => ConnectionCheck {
            id,
            status: CheckStatus::Ok,
            ms,
            version: Some(info.version),
            error: None,
        },
        Err(error) => ConnectionCheck {
            id,
            status: CheckStatus::Failed,
            ms,
            version: None,
            error: Some(error),
        },
    }
}

/// Vérifie toutes les connexions, quelques-unes à la fois ; `on_result` reçoit chaque
/// résultat dès qu'il est connu (ordre d'arrivée).
pub async fn check_all(
    items: Vec<CheckItem>,
    timeout: Duration,
    on_result: impl Fn(ConnectionCheck) + Send + Sync + 'static,
) {
    let on_result = Arc::new(on_result);
    let permits = Arc::new(Semaphore::new(PARALLEL));
    let mut tasks = tokio::task::JoinSet::new();
    for item in items {
        let permits = permits.clone();
        let on_result = on_result.clone();
        tasks.spawn(async move {
            let Ok(_permit) = permits.acquire_owned().await else {
                return;
            };
            on_result(check(item, timeout).await);
        });
    }
    while tasks.join_next().await.is_some() {}
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::{Provider, SslMode};
    use std::sync::Mutex;

    fn config(id: &str, provider: Provider) -> ConnectionConfig {
        ConnectionConfig {
            id: id.into(),
            name: id.into(),
            provider,
            host: "127.0.0.1".into(),
            port: Some(9),
            database: String::new(),
            username: "app".into(),
            file: String::new(),
            ssl: SslMode::Disable,
            integrated: false,
            color: None,
            folder: None,
            schema_filter: None,
            schema: None,
            privilege: None,
            tags: Vec::new(),
            connection_string: None,
            client_id: None,
            sid: false,
            environment: None,
            read_only: false,
            diagnostics_pack: false,
            encrypted: false,
            masking: None,
            ssh: None,
            entra: None,
        }
    }

    #[test]
    fn mot_de_passe_demande() {
        assert!(needs_password(&config("pg", Provider::Postgres)));
        assert!(!needs_password(&config("lite", Provider::Sqlite)));
        let mut encrypted = config("lite", Provider::Sqlite);
        encrypted.encrypted = true;
        assert!(needs_password(&encrypted));
        // Choix resté d'un autre type de base : sans effet.
        encrypted.provider = Provider::Duckdb;
        assert!(!needs_password(&encrypted));
        let windows = ConnectionConfig {
            connection_string: Some("Server=sql;Integrated Security=SSPI".into()),
            client_id: None,
            sid: false,
            ..config("ms", Provider::SqlServer)
        };
        assert!(!needs_password(&windows));
        // Entra ID : la session d'Azure CLI ne demande rien ; le principal de service, son
        // secret client.
        use crate::entra::{EntraAuth, EntraMethod};
        let entra = |method| ConnectionConfig {
            entra: Some(EntraAuth {
                method,
                tenant: None,
            }),
            ..config("az", Provider::SqlServer)
        };
        assert!(!needs_password(&entra(EntraMethod::AzureCli)));
        assert!(needs_password(&entra(EntraMethod::ServicePrincipal)));
        let default = ConnectionConfig {
            connection_string: Some("Server=srv;Authentication=Active Directory Default".into()),
            ..config("az", Provider::SqlServer)
        };
        assert!(!needs_password(&default));
    }

    #[tokio::test]
    async fn verifie_en_parallele() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("base.db");
        std::fs::write(&file, b"").unwrap();
        let sqlite = ConnectionConfig {
            file: file.display().to_string(),
            ..config("lite", Provider::Sqlite)
        };
        let absent = ConnectionConfig {
            file: dir.path().join("absente.db").display().to_string(),
            ..config("absente", Provider::Sqlite)
        };
        let results = Arc::new(Mutex::new(Vec::new()));
        let sink = results.clone();
        check_all(
            vec![
                CheckItem {
                    config: sqlite,
                    password: None,
                },
                CheckItem {
                    config: absent,
                    password: None,
                },
                // Pas de mot de passe : pas essayée.
                CheckItem {
                    config: config("pg", Provider::Postgres),
                    password: None,
                },
                // Port fermé : refusée (ou délai dépassé).
                CheckItem {
                    config: config("pg2", Provider::Postgres),
                    password: Some("x".into()),
                },
            ],
            Duration::from_secs(5),
            move |r| sink.lock().unwrap().push(r),
        )
        .await;
        let mut results = results.lock().unwrap().clone();
        results.sort_by(|a, b| a.id.cmp(&b.id));
        let summary: Vec<(&str, CheckStatus)> =
            results.iter().map(|r| (r.id.as_str(), r.status)).collect();
        assert_eq!(
            summary,
            [
                ("absente", CheckStatus::Failed),
                ("lite", CheckStatus::Ok),
                ("pg", CheckStatus::MissingPassword),
                ("pg2", CheckStatus::Failed),
            ]
        );
        assert!(results[1].version.as_deref().unwrap().starts_with("SQLite"));
        assert!(results[1].ms.is_some());
    }
}
