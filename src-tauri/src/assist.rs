//! Commandes des aides IA (`ai.rs`, `copilot.rs`, reprises de Makeneko ; point d'accès
//! compatible OpenAI repris de Kodama) : clés d'API dans le trousseau du système
//! (`ai:<fournisseur>`, jamais renvoyées à l'interface), état des fournisseurs, demandes en
//! flux (évènement [`AI`]) et annulation.
//!
//! `DATANUKI_AI=off` (postes d'entreprise) désactive toute demande, quels que soient les
//! réglages ; `DATANUKI_AI=local` n'autorise que le modèle local (rien ne quitte le réseau :
//! le point d'accès compatible, en ligne, est refusé) ; `DATANUKI_AI=nodata` interdit
//! l'échantillon de données (la structure seulement). Valeurs combinables : `local,nodata`.

use std::sync::Arc;

use datanuki_core::{err, Error};
use serde::Serialize;
use tauri::ipc::Channel;
use tauri::{AppHandle, Emitter, State};

use crate::ai::{self, AiOptions, AiText, Provider};
use crate::secrets::{KeyringStore, SecretStore};

/// Évènement des aides IA : morceau de texte reçu pour la demande `op_id`.
pub const AI: &str = "datanuki://ai";

type CmdResult<T> = Result<T, Error>;

/// Demandes en cours, clients HTTP (Internet, point d'accès compatible compris, et sans proxy
/// pour le modèle local) et trousseau des clés d'API.
pub struct AiState {
    jobs: ai::AiJobs,
    http: reqwest::Client,
    local_http: reqwest::Client,
    keys: Arc<dyn SecretStore>,
}

impl AiState {
    /// Trousseau des clés d'API (environnement exporté ou importé).
    pub fn keys(&self) -> Arc<dyn SecretStore> {
        self.keys.clone()
    }

    pub fn new() -> Self {
        ai::install_tls();
        Self {
            jobs: ai::AiJobs::default(),
            http: datanuki_core::drivers::tls::http_client()
                .user_agent(concat!("Datanuki/", env!("CARGO_PKG_VERSION")))
                .connect_timeout(std::time::Duration::from_secs(15))
                .timeout(std::time::Duration::from_secs(30))
                .build()
                .unwrap_or_default(),
            local_http: ai::local_client(),
            keys: Arc::new(KeyringStore::new()),
        }
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct AiChunk {
    op_id: String,
    text: String,
}

/// Règle du poste (`DATANUKI_AI`).
#[derive(Debug, Clone, Copy, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiPolicy {
    /// Aucune aide IA, quels que soient les réglages.
    pub disabled: bool,
    /// Seul le modèle local est permis.
    pub local_only: bool,
    /// Jamais d'échantillon de données : la structure seulement, quel que soit le réglage.
    pub no_data: bool,
}

/// Règle lue dans `DATANUKI_AI` : une ou plusieurs valeurs séparées par des virgules ou des
/// espaces (`local,nodata`), casse ignorée ; une valeur inconnue est sans effet.
fn policy_of(value: Option<&str>) -> AiPolicy {
    let mut rule = AiPolicy::default();
    let text = value.unwrap_or_default().to_ascii_lowercase();
    for word in text.split([',', ';', ' ']).map(str::trim) {
        match word {
            "off" | "0" | "false" | "no" | "disabled" => rule.disabled = true,
            "local" => rule.local_only = true,
            "nodata" | "no-data" | "no_data" | "structure" => rule.no_data = true,
            _ => {}
        }
    }
    if rule.disabled {
        rule.local_only = false;
    }
    rule
}

/// Demande telle qu'elle peut partir sous la règle du poste : sans échantillon de données
/// quand il est interdit, même si l'interface en a joint un.
fn within_policy(rule: AiPolicy, mut request: ai::SqlRequest) -> ai::SqlRequest {
    if rule.no_data {
        request.samples.clear();
    }
    request
}

fn policy() -> AiPolicy {
    policy_of(std::env::var("DATANUKI_AI").ok().as_deref())
}

/// Fournisseur permis par la règle du poste (`local` : le modèle local seulement).
fn allowed(rule: AiPolicy, provider: Provider) -> bool {
    !rule.disabled && (!rule.local_only || provider == Provider::Local)
}

/// Règle du poste, pour masquer l'interface des aides IA.
#[tauri::command]
pub fn ai_policy() -> AiPolicy {
    policy()
}

/// Fournisseurs configurés : clés présentes (sans jamais renvoyer les clés elles-mêmes).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiStatus {
    pub anthropic_key: bool,
    pub openai_key: bool,
    pub gemini_key: bool,
    pub compatible_key: bool,
}

async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, Error> + Send + 'static,
) -> Result<T, Error> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| err!(Task).detail(e))?
}

/// Clé d'API d'un fournisseur, dans le trousseau (`None` : absente, Copilot ou local).
async fn ai_key(keys: &Arc<dyn SecretStore>, provider: Provider) -> Result<Option<String>, Error> {
    let Some(name) = provider.key_name() else {
        return Ok(None);
    };
    let keys = keys.clone();
    blocking(move || keys.get(name)).await
}

#[tauri::command]
pub async fn ai_status(ai_state: State<'_, AiState>) -> CmdResult<AiStatus> {
    let keys = &ai_state.keys;
    let has = |provider| async move { ai_key(keys, provider).await.map(|k| k.is_some()) };
    Ok(AiStatus {
        anthropic_key: has(Provider::Anthropic).await?,
        openai_key: has(Provider::Openai).await?,
        gemini_key: has(Provider::Gemini).await?,
        compatible_key: has(Provider::Compatible).await?,
    })
}

/// Enregistre la clé d'API d'un fournisseur dans le trousseau (vide ou `None` : la supprime).
#[tauri::command]
pub async fn set_ai_key(
    ai_state: State<'_, AiState>,
    provider: Provider,
    key: Option<String>,
) -> CmdResult<()> {
    let name = provider
        .key_name()
        .ok_or_else(|| err!(AiProvider).subject(provider.label()))?;
    let key = key.map(|k| k.trim().to_string()).filter(|k| !k.is_empty());
    let keys = ai_state.keys.clone();
    blocking(move || match key {
        Some(key) => keys.set(name, &key),
        None => keys.delete(name),
    })
    .await
}

/// Vérifie la clé saisie (`key`) ou, à défaut, celle du trousseau (fournisseurs en ligne
/// seulement : la clé du point d'accès compatible se vérifie par `ai_local_models`).
#[tauri::command]
pub async fn ai_check(
    ai_state: State<'_, AiState>,
    provider: Provider,
    key: Option<String>,
) -> CmdResult<()> {
    let key = match key.map(|k| k.trim().to_string()).filter(|k| !k.is_empty()) {
        Some(key) => key,
        None => ai_key(&ai_state.keys, provider)
            .await?
            .ok_or_else(|| err!(AiKeyMissing).subject(provider.label()))?,
    };
    ai::check_key(&ai_state.http, provider, &key).await
}

/// Modèles du serveur local `endpoint`, ou d'un point d'accès compatible OpenAI (`provider`,
/// avec la clé saisie, sinon celle du trousseau) : sert aussi à vérifier qu'il répond (et que
/// la clé est acceptée).
#[tauri::command]
pub async fn ai_local_models(
    ai_state: State<'_, AiState>,
    endpoint: String,
    provider: Option<Provider>,
    key: Option<String>,
) -> CmdResult<Vec<String>> {
    let endpoint = ai::local_endpoint(Some(&endpoint))?;
    if provider == Some(Provider::Compatible) {
        let key = match key.map(|k| k.trim().to_string()).filter(|k| !k.is_empty()) {
            Some(key) => Some(key),
            None => ai_key(&ai_state.keys, Provider::Compatible).await?,
        };
        // Client ordinaire (proxy du système) : le point d'accès est en ligne.
        return ai::local_models(&ai_state.http, &endpoint, key.as_deref()).await;
    }
    ai::local_models(&ai_state.local_http, &endpoint, None).await
}

/// Envoie une demande au modèle : le texte part en flux vers l'interface ([`AI`]), la
/// demande s'annule par `ai_cancel`.
async fn ai_stream(
    app: &AppHandle,
    ai_state: &AiState,
    options: &AiOptions,
    prompt: &ai::Prompt,
    op_id: String,
) -> Result<AiText, Error> {
    let rule = policy();
    let provider = options.provider;
    if !allowed(rule, provider) {
        return Err(err!(AiDisabled).subject("(DATANUKI_AI)"));
    }
    let job = op_id.clone();
    let emit = {
        let app = app.clone();
        move |text: &str| {
            let _ = app.emit(
                AI,
                AiChunk {
                    op_id: op_id.clone(),
                    text: text.to_string(),
                },
            );
        }
    };
    let model = options.model.as_str();
    match provider {
        Provider::Copilot => {
            let model = model.to_string();
            let prompt = prompt.clone();
            ai_state
                .jobs
                .run(&job, |cancel| async move {
                    tauri::async_runtime::spawn_blocking(move || {
                        crate::copilot::complete(&model, &prompt, cancel, emit)
                    })
                    .await
                    .map_err(|e| err!(Task).detail(e))?
                })
                .await
        }
        Provider::Local | Provider::Compatible => {
            let endpoint = ai::local_endpoint(options.endpoint.as_deref())?;
            // Point d'accès compatible : sa clé, et le client ordinaire (proxy du système).
            let (client, key) = if provider == Provider::Compatible {
                let key = ai_key(&ai_state.keys, provider)
                    .await?
                    .ok_or_else(|| err!(AiKeyMissing).subject(provider.label()))?;
                (&ai_state.http, Some(key))
            } else {
                (&ai_state.local_http, None)
            };
            ai_state
                .jobs
                .run(&job, |cancel| async move {
                    ai::complete_local(
                        client,
                        &endpoint,
                        key.as_deref(),
                        model,
                        prompt,
                        &cancel,
                        emit,
                    )
                    .await
                })
                .await
        }
        _ => {
            let key = ai_key(&ai_state.keys, provider)
                .await?
                .ok_or_else(|| err!(AiKeyMissing).subject(provider.label()))?;
            ai_state
                .jobs
                .run(&job, |cancel| async move {
                    ai::complete(&ai_state.http, provider, &key, model, prompt, &cancel, emit).await
                })
                .await
        }
    }
}

/// Demande SQL (écrire, expliquer une erreur, une requête ou un plan, optimiser) ; le texte
/// arrive aussi par l'évènement [`AI`]. Rien n'est exécuté : l'interface propose la réponse.
#[tauri::command]
pub async fn ai_sql(
    app: AppHandle,
    ai_state: State<'_, AiState>,
    request: ai::SqlRequest,
    op_id: String,
) -> CmdResult<AiText> {
    let request = within_policy(policy(), request);
    let prompt = ai::sql_prompt(&request);
    ai_stream(&app, &ai_state, &request.options, &prompt, op_id).await
}

/// GitHub Copilot CLI : installée ou non, et sa version.
#[tauri::command]
pub async fn copilot_status() -> crate::copilot::CopilotStatus {
    tauri::async_runtime::spawn_blocking(crate::copilot::status)
        .await
        .unwrap_or_default()
}

/// Modèles que l'abonnement Copilot propose, demandés à la CLI (aucune demande à un modèle).
#[tauri::command]
pub async fn copilot_models() -> CmdResult<Vec<String>> {
    if !allowed(policy(), Provider::Copilot) {
        return Err(err!(AiDisabled).subject("(DATANUKI_AI)"));
    }
    blocking(crate::copilot::models).await
}

/// Connecte GitHub Copilot CLI au compte GitHub : le code à saisir sur github.com arrive
/// par `on_code` dès que la CLI l'affiche, la commande se termine une fois l'accès autorisé.
#[tauri::command]
pub async fn copilot_login(on_code: Channel<crate::copilot::DeviceCode>) -> CmdResult<()> {
    blocking(move || {
        crate::copilot::login(move |code| {
            let _ = on_code.send(code);
        })
    })
    .await
}

/// Arrête la connexion de Copilot CLI en cours (bouton « Annuler »).
#[tauri::command]
pub fn copilot_login_cancel() {
    crate::copilot::cancel_login();
}

/// Interrompt une demande IA en cours (le texte déjà reçu est gardé).
#[tauri::command]
pub fn ai_cancel(ai_state: State<'_, AiState>, op_id: String) {
    ai_state.jobs.cancel(&op_id);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn regle_du_poste() {
        assert_eq!(policy_of(None), AiPolicy::default());
        assert!(policy_of(Some(" OFF ")).disabled);
        assert!(policy_of(Some("0")).disabled);
        let local = policy_of(Some("local"));
        assert!(local.local_only && !local.disabled);
        assert_eq!(policy_of(Some("on")), AiPolicy::default());
        // `local` : le point d'accès compatible (en ligne) est refusé comme les autres.
        assert!(allowed(local, Provider::Local));
        assert!(!allowed(local, Provider::Compatible));
        assert!(!allowed(local, Provider::Anthropic));
        assert!(allowed(AiPolicy::default(), Provider::Compatible));
        assert!(!allowed(policy_of(Some("off")), Provider::Local));
        // Valeurs combinées ; `nodata` seul laisse tous les fournisseurs.
        let both = policy_of(Some(" Local, NoData "));
        assert!(both.local_only && both.no_data && !both.disabled);
        let structure = policy_of(Some("nodata"));
        assert!(structure.no_data && !structure.local_only);
        assert!(allowed(structure, Provider::Anthropic));
        assert!(policy_of(Some("off,local")).disabled);
        assert!(!policy_of(Some("off,local")).local_only);
    }

    #[test]
    fn echantillon_interdit_par_le_poste() {
        let request: ai::SqlRequest = serde_json::from_value(serde_json::json!({
            "provider": "anthropic", "model": "m", "language": "French",
            "database": "PostgreSQL 17", "tables": "orders(id integer PK)",
            "task": { "kind": "explain-query", "sql": "SELECT 1" },
            "samples": "orders (1 row)\nid\n1"
        }))
        .unwrap();
        let kept = within_policy(AiPolicy::default(), request.clone());
        assert!(!kept.samples.is_empty());
        let removed = within_policy(policy_of(Some("nodata")), request);
        assert!(removed.samples.is_empty());
        assert!(!ai::sql_prompt(&removed).user.contains("<samples>"));
    }
}
