//! Salesforce, en lecture seule, par son API REST : objets (sObjects) et leurs champs
//! (describe), requêtes SOQL paginées, relations (champs de référence) pour les diagrammes.
//! Pas de SQL : `SELECT` seulement, sans `*` (FIELDS(ALL) à la place), relations parcourues
//! par les noms (`Account.Name`) plutôt que par des jointures.
//!
//! Connexion : OAuth 2.0 d'une application connectée (« Connected App » ou « External Client
//! App », clé du client dans `ConnectionConfig::client_id`). L'autorisation se donne une fois
//! dans le navigateur (flux « device » : `device_start`, puis `device_poll`) ; le jeton
//! d'actualisation obtenu est rangé au trousseau comme le mot de passe d'une connexion, et
//! échangé à chaque ouverture contre un jeton d'accès.

use std::collections::HashMap;
use std::time::Duration;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use serde_json::Value as Json;

use crate::driver::{first_keyword, Driver};
use crate::plan::{self, Plan};
use crate::types::*;
use crate::{err, Error, Result};

/// Schéma unique d'une connexion Salesforce (les objets n'ont pas de schéma).
pub const SCHEMA: &str = "Salesforce";
/// Hôte de connexion par défaut (production ; `test.salesforce.com` pour un bac à sable, ou
/// le « My Domain » de l'organisation).
pub const DEFAULT_HOST: &str = "login.salesforce.com";
/// Objets décrits d'un coup pour l'auto-complétion, les diagrammes et l'index de l'IA :
/// les objets personnalisés et les objets standard les plus employés, sans dépasser ce nombre.
const DESCRIBED: usize = 250;
/// Requêtes par appel « composite batch ».
const BATCH: usize = 25;

/// Objets standard décrits d'emblée (s'ils existent dans l'organisation).
const CORE_OBJECTS: &[&str] = &[
    "Account",
    "Contact",
    "Lead",
    "Opportunity",
    "OpportunityLineItem",
    "Case",
    "Task",
    "Event",
    "User",
    "Campaign",
    "CampaignMember",
    "Product2",
    "Pricebook2",
    "PricebookEntry",
    "Order",
    "OrderItem",
    "Contract",
    "Asset",
    "Quote",
    "QuoteLineItem",
    "Note",
    "Attachment",
    "ContentDocument",
    "ContentVersion",
    "RecordType",
    "Profile",
    "UserRole",
    "Group",
    "Organization",
];

/* ── Connexion OAuth ───────────────────────────────────────────────────────── */

/// URL de connexion d'après l'hôte saisi (avec ou sans `https://`, ou vide : production).
/// `http://` explicite gardé tel quel (serveur local de test).
pub fn login_url(host: &str) -> String {
    let host = host.trim().trim_end_matches('/');
    if host.starts_with("http://") {
        return host.to_string();
    }
    let host = host.strip_prefix("https://").unwrap_or(host);
    format!(
        "https://{}",
        if host.is_empty() { DEFAULT_HOST } else { host }
    )
}

fn client() -> Result<reqwest::Client> {
    reqwest::Client::builder()
        .tls_backend_preconfigured(super::tls::client_config(true))
        .connect_timeout(Duration::from_secs(20))
        .timeout(Duration::from_secs(180))
        .build()
        .map_err(|e| err!(Unreachable).detail(e))
}

fn network(e: reqwest::Error) -> Error {
    err!(Unreachable).detail(e)
}

/// Code à saisir dans le navigateur (flux « device »).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DeviceCode {
    pub user_code: String,
    pub verification_uri: String,
    pub device_code: String,
    /// Secondes entre deux interrogations.
    pub interval: u64,
}

/// Réponse d'une interrogation du flux « device ».
#[derive(Debug, Clone, PartialEq)]
pub enum DevicePoll {
    /// Autorisation pas encore donnée (réessayer après l'intervalle).
    Pending,
    /// Trop d'interrogations : ralentir.
    SlowDown,
    /// Autorisation donnée : jeton d'actualisation et compte.
    Done {
        refresh_token: String,
        username: String,
        instance_url: String,
    },
}

/// Erreur OAuth (`{"error": "...", "error_description": "..."}`).
fn oauth_error(body: &Json) -> Error {
    let code = body["error"].as_str().unwrap_or("oauth");
    let text = body["error_description"].as_str().unwrap_or(code);
    match code {
        "invalid_client_id" | "invalid_client" => err!(AuthFailed).subject("clientId").detail(text),
        "invalid_grant" | "access_denied" | "expired_token" => err!(AuthFailed).detail(text),
        _ => err!(AuthFailed).detail(format!("{code} : {text}")),
    }
}

async fn token_request(host: &str, form: &[(&str, &str)]) -> Result<Json> {
    let response = client()?
        .post(format!("{}/services/oauth2/token", login_url(host)))
        .form(form)
        .send()
        .await
        .map_err(network)?;
    let ok = response.status().is_success();
    let body: Json = response.json().await.map_err(network)?;
    if ok {
        Ok(body)
    } else {
        Err(oauth_error(&body))
    }
}

/// Commence l'autorisation : code à saisir sur la page `verification_uri`.
pub async fn device_start(host: &str, client_id: &str) -> Result<DeviceCode> {
    if client_id.trim().is_empty() {
        return Err(err!(MissingParameter).subject("clientId"));
    }
    let body = token_request(
        host,
        &[
            ("response_type", "device_code"),
            ("client_id", client_id.trim()),
            ("scope", "api refresh_token"),
        ],
    )
    .await?;
    let text = |key: &str| body[key].as_str().unwrap_or_default().to_string();
    Ok(DeviceCode {
        user_code: text("user_code"),
        verification_uri: text("verification_uri"),
        device_code: text("device_code"),
        interval: body["interval"].as_u64().unwrap_or(5).max(1),
    })
}

/// Interroge l'autorisation commencée par `device_start`.
pub async fn device_poll(host: &str, client_id: &str, device_code: &str) -> Result<DevicePoll> {
    let response = client()?
        .post(format!("{}/services/oauth2/token", login_url(host)))
        .form(&[
            ("grant_type", "device"),
            ("client_id", client_id.trim()),
            ("code", device_code),
        ])
        .send()
        .await
        .map_err(network)?;
    let ok = response.status().is_success();
    let body: Json = response.json().await.map_err(network)?;
    if !ok {
        return match body["error"].as_str() {
            Some("authorization_pending") => Ok(DevicePoll::Pending),
            Some("slow_down") => Ok(DevicePoll::SlowDown),
            _ => Err(oauth_error(&body)),
        };
    }
    let token = body["access_token"].as_str().unwrap_or_default();
    let username = match body["id"].as_str() {
        Some(id) => identity(id, token).await.unwrap_or_default(),
        None => String::new(),
    };
    Ok(DevicePoll::Done {
        refresh_token: body["refresh_token"]
            .as_str()
            .ok_or_else(|| err!(AuthFailed).detail("refresh_token"))?
            .to_string(),
        username,
        instance_url: body["instance_url"]
            .as_str()
            .unwrap_or_default()
            .to_string(),
    })
}

/// Nom d'utilisateur du compte autorisé (service d'identité).
async fn identity(id_url: &str, token: &str) -> Result<String> {
    let body: Json = client()?
        .get(id_url)
        .bearer_auth(token)
        .send()
        .await
        .map_err(network)?
        .json()
        .await
        .map_err(network)?;
    Ok(body["username"].as_str().unwrap_or_default().to_string())
}

/* ── Pilote ────────────────────────────────────────────────────────────────── */

pub struct SalesforceDriver {
    http: reqwest::Client,
    host: String,
    client_id: String,
    refresh_token: String,
    instance: String,
    token: String,
    /// Chemin de l'API (`/services/data/v62.0`).
    api: String,
    version: String,
    /// Objets de l'organisation (describe global), lus une fois.
    objects: Option<Vec<GlobalObject>>,
    /// Descriptions des objets déjà lues, par nom en minuscules.
    describes: HashMap<String, Describe>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GlobalObject {
    name: String,
    label: String,
    #[serde(default)]
    custom: bool,
    #[serde(default)]
    queryable: bool,
    #[serde(default)]
    deprecated_and_hidden: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Describe {
    name: String,
    label: String,
    fields: Vec<Field>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Field {
    name: String,
    label: String,
    #[serde(rename = "type")]
    kind: String,
    #[serde(default)]
    length: u64,
    #[serde(default)]
    precision: u64,
    #[serde(default)]
    scale: u64,
    #[serde(default)]
    nillable: bool,
    #[serde(default)]
    auto_number: bool,
    #[serde(default)]
    calculated: bool,
    #[serde(default)]
    reference_to: Vec<String>,
    #[serde(default)]
    relationship_name: Option<String>,
    #[serde(default)]
    default_value_formula: Option<String>,
}

impl SalesforceDriver {
    /// Ouvre une session : le jeton d'actualisation (`secret`, du trousseau) donne un jeton
    /// d'accès et l'adresse de l'organisation ; la dernière version de l'API est retenue.
    pub async fn connect(config: &ConnectionConfig, secret: &str) -> Result<Self> {
        let client_id = config.client_id.clone().unwrap_or_default();
        if client_id.trim().is_empty() {
            return Err(err!(MissingParameter).subject("clientId"));
        }
        if secret.is_empty() {
            return Err(err!(AuthFailed).detail("refresh_token"));
        }
        let mut driver = Self {
            http: client()?,
            host: config.host.clone(),
            client_id,
            refresh_token: secret.to_string(),
            instance: String::new(),
            token: String::new(),
            api: String::new(),
            version: String::new(),
            objects: None,
            describes: HashMap::new(),
        };
        driver.refresh().await?;
        let versions = driver
            .get(&format!("{}/services/data/", driver.instance))
            .await?;
        let last = versions
            .as_array()
            .and_then(|list| list.last())
            .ok_or_else(|| err!(Unsupported).subject("Salesforce API"))?;
        driver.version = last["version"].as_str().unwrap_or_default().to_string();
        driver.api = last["url"].as_str().unwrap_or_default().to_string();
        Ok(driver)
    }

    /// Nouveau jeton d'accès (ouverture, ou jeton expiré).
    async fn refresh(&mut self) -> Result<()> {
        let body = token_request(
            &self.host,
            &[
                ("grant_type", "refresh_token"),
                ("client_id", self.client_id.trim()),
                ("refresh_token", &self.refresh_token),
            ],
        )
        .await?;
        self.token = body["access_token"]
            .as_str()
            .unwrap_or_default()
            .to_string();
        self.instance = body["instance_url"]
            .as_str()
            .unwrap_or_default()
            .trim_end_matches('/')
            .to_string();
        Ok(())
    }

    fn url(&self, path: &str) -> String {
        format!("{}{}{}", self.instance, self.api, path)
    }

    /// Envoie une demande ; jeton expiré (401) : renouvelé, puis demande refaite une fois.
    async fn send(
        &mut self,
        build: impl Fn(&reqwest::Client, &str) -> reqwest::RequestBuilder,
    ) -> Result<Json> {
        for attempt in 0..2 {
            let response = build(&self.http, &self.token)
                .send()
                .await
                .map_err(network)?;
            let status = response.status();
            if status == reqwest::StatusCode::UNAUTHORIZED && attempt == 0 {
                self.refresh().await?;
                continue;
            }
            let body: Json = response.json().await.unwrap_or(Json::Null);
            if status.is_success() {
                return Ok(body);
            }
            return Err(api_error(status, &body));
        }
        Err(err!(AuthFailed))
    }

    async fn get(&mut self, url: &str) -> Result<Json> {
        let url = url.to_string();
        self.send(move |http, token| http.get(&url).bearer_auth(token))
            .await
    }

    /// Objets de l'organisation qui peuvent être lus (describe global, une fois).
    async fn global(&mut self) -> Result<Vec<GlobalObject>> {
        if let Some(objects) = &self.objects {
            return Ok(objects.clone());
        }
        let body = self.get(&self.url("/sobjects")).await?;
        let mut objects: Vec<GlobalObject> =
            serde_json::from_value(body["sobjects"].clone()).map_err(|e| err!(Sql).detail(e))?;
        objects.retain(|o| o.queryable && !o.deprecated_and_hidden);
        objects.sort_by_key(|o| o.name.to_lowercase());
        self.objects = Some(objects.clone());
        Ok(objects)
    }

    async fn describe(&mut self, object: &str) -> Result<Describe> {
        if let Some(found) = self.describes.get(&object.to_lowercase()) {
            return Ok(found.clone());
        }
        let body = self
            .get(&self.url(&format!("/sobjects/{object}/describe")))
            .await?;
        let describe: Describe = serde_json::from_value(body).map_err(|e| err!(Sql).detail(e))?;
        self.describes
            .insert(describe.name.to_lowercase(), describe.clone());
        Ok(describe)
    }

    /// Décrit plusieurs objets, par lots de `BATCH` (API « composite batch »).
    async fn describe_many(&mut self, names: &[String]) -> Result<Vec<Describe>> {
        let missing: Vec<String> = names
            .iter()
            .filter(|n| !self.describes.contains_key(&n.to_lowercase()))
            .cloned()
            .collect();
        let version = format!("v{}", self.version);
        for chunk in missing.chunks(BATCH) {
            let requests: Vec<Json> = chunk
                .iter()
                .map(|name| {
                    serde_json::json!({
                        "method": "GET",
                        "url": format!("{version}/sobjects/{name}/describe"),
                    })
                })
                .collect();
            let url = self.url("/composite/batch");
            let payload = serde_json::json!({ "batchRequests": requests });
            let body = self
                .send(move |http, token| http.post(&url).bearer_auth(token).json(&payload))
                .await?;
            for result in body["results"].as_array().into_iter().flatten() {
                if result["statusCode"].as_u64() != Some(200) {
                    continue;
                }
                if let Ok(describe) = serde_json::from_value::<Describe>(result["result"].clone()) {
                    self.describes
                        .insert(describe.name.to_lowercase(), describe);
                }
            }
        }
        Ok(names
            .iter()
            .filter_map(|n| self.describes.get(&n.to_lowercase()).cloned())
            .collect())
    }

    /// Objets décrits d'emblée : personnalisés, puis standard courants (`DESCRIBED` au plus).
    async fn described(&mut self) -> Result<Vec<Describe>> {
        let objects = self.global().await?;
        let mut names: Vec<String> = objects
            .iter()
            .filter(|o| o.custom && o.name.ends_with("__c"))
            .map(|o| o.name.clone())
            .collect();
        for core in CORE_OBJECTS {
            if objects.iter().any(|o| o.name == *core) {
                names.push((*core).to_string());
            }
        }
        names.truncate(DESCRIBED);
        self.describe_many(&names).await
    }

    /// Lit une requête SOQL, page après page, jusqu'à `max_rows` lignes.
    async fn query(&mut self, soql: &str, max_rows: usize) -> Result<StatementResult> {
        let items = select_items(soql);
        let root = from_object(soql);
        let root_describe = match &root {
            Some(name) => self.describe(name).await.ok(),
            None => None,
        };
        let mut url = format!(
            "{}?q={}",
            self.url("/query"),
            encode_query(soql.trim().trim_end_matches(';'))
        );
        let mut records: Vec<Json> = Vec::new();
        let mut total = 0u64;
        let mut truncated = false;
        loop {
            let page = self.get(&url).await?;
            total = page["totalSize"].as_u64().unwrap_or(total);
            records.extend(page["records"].as_array().cloned().unwrap_or_default());
            let next = page["nextRecordsUrl"].as_str().map(str::to_string);
            if records.len() >= max_rows {
                truncated = next.is_some() || records.len() > max_rows;
                records.truncate(max_rows);
                break;
            }
            match next {
                Some(next) if !page["done"].as_bool().unwrap_or(true) => {
                    url = format!("{}{next}", self.instance);
                }
                _ => break,
            }
        }
        // SELECT COUNT() FROM … : le nombre seul, sans enregistrement.
        if items.len() == 1 && items[0] == SelectItem::CountAll {
            return Ok(StatementResult {
                columns: vec![ColumnMeta::new("COUNT()", "int", ValueKind::Number)],
                rows: vec![vec![Value::Int(total as i64)]],
                ..Default::default()
            });
        }
        let fields = root_describe
            .as_ref()
            .map(|d| d.fields.as_slice())
            .unwrap_or(&[]);
        let columns = result_columns(&items, fields, records.first());
        let rows = records
            .iter()
            .map(|record| {
                columns
                    .iter()
                    .map(|c| cell(lookup(record, &c.path, c.aggregate)))
                    .collect()
            })
            .collect();
        Ok(StatementResult {
            columns: columns
                .into_iter()
                .map(|c| ColumnMeta::new(c.label, c.type_name, c.kind))
                .collect(),
            rows,
            truncated,
            ..Default::default()
        })
    }
}

/// Erreur de l'API : `[{"message": "...", "errorCode": "..."}]`.
fn api_error(status: reqwest::StatusCode, body: &Json) -> Error {
    let first = body.as_array().and_then(|a| a.first()).unwrap_or(body);
    let code = first["errorCode"].as_str().unwrap_or("");
    let message = first["message"].as_str().unwrap_or("");
    let detail = if code.is_empty() && message.is_empty() {
        status.to_string()
    } else {
        format!("{code} : {message}")
    };
    match status.as_u16() {
        401 | 403 => err!(AuthFailed).detail(detail),
        404 => err!(ObjectNotFound).detail(detail),
        _ => err!(Sql).detail(detail),
    }
}

/// Requête encodée pour une URL (`application/x-www-form-urlencoded` sans `+`).
fn encode_query(text: &str) -> String {
    let mut out = String::with_capacity(text.len() * 3 / 2);
    for b in text.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char)
            }
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

/* ── Analyse du SOQL et lecture des enregistrements ───────────────────────── */

/// Élément de la liste d'un `SELECT` SOQL.
#[derive(Debug, Clone, PartialEq)]
pub enum SelectItem {
    /// Champ, éventuellement par une relation (`Account.Owner.Name`).
    Field(Vec<String>),
    /// Expression (agrégat…) : clé de sa valeur dans l'enregistrement (`expr0` ou l'alias).
    Expr { key: String, label: String },
    /// `FIELDS(ALL)`, `FIELDS(STANDARD)`, `FIELDS(CUSTOM)` : champs de l'objet interrogé.
    Fields,
    /// Sous-requête sur une relation enfant (`(SELECT … FROM Contacts)`).
    Child(String),
    /// `COUNT()` seul : le nombre d'enregistrements, sans liste.
    CountAll,
}

/// Position du premier mot-clé `word` au premier niveau (hors parenthèses et chaînes).
fn top_level(text: &str, word: &str) -> Option<usize> {
    let upper = text.to_ascii_uppercase();
    let bytes = upper.as_bytes();
    let mut depth = 0i32;
    let mut quoted = false;
    let mut i = 0;
    while i < bytes.len() {
        let c = bytes[i];
        if quoted {
            if c == b'\\' {
                i += 1;
            } else if c == b'\'' {
                quoted = false;
            }
        } else if c == b'\'' {
            quoted = true;
        } else if c == b'(' {
            depth += 1;
        } else if c == b')' {
            depth -= 1;
        } else if depth == 0
            && upper[i..].starts_with(word)
            && (i == 0 || !bytes[i - 1].is_ascii_alphanumeric() && bytes[i - 1] != b'_')
            && bytes
                .get(i + word.len())
                .is_none_or(|n| !n.is_ascii_alphanumeric() && *n != b'_')
        {
            return Some(i);
        }
        i += 1;
    }
    None
}

/// Morceaux séparés par les virgules de premier niveau.
fn split_top(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut depth = 0i32;
    let mut quoted = false;
    let mut current = String::new();
    for c in text.chars() {
        match c {
            '\'' => quoted = !quoted,
            '(' if !quoted => depth += 1,
            ')' if !quoted => depth -= 1,
            ',' if !quoted && depth == 0 => {
                out.push(std::mem::take(&mut current).trim().to_string());
                continue;
            }
            _ => {}
        }
        current.push(c);
    }
    if !current.trim().is_empty() {
        out.push(current.trim().to_string());
    }
    out
}

/// Fonctions qui renvoient la valeur d'un champ sous son nom (et non `exprN`).
const FIELD_FUNCTIONS: &[&str] = &["TOLABEL", "FORMAT", "CONVERTCURRENCY"];

/// Liste du `SELECT` d'une requête SOQL, dans l'ordre.
pub fn select_items(soql: &str) -> Vec<SelectItem> {
    let text = soql.trim();
    let Some(select) = top_level(text, "SELECT") else {
        return Vec::new();
    };
    let start = select + "SELECT".len();
    let end = top_level(&text[start..], "FROM").map_or(text.len(), |e| start + e);
    let mut exprs = 0;
    split_top(&text[start..end])
        .into_iter()
        .filter(|item| !item.is_empty())
        .map(|item| {
            let upper = item.to_ascii_uppercase();
            if upper.replace(' ', "") == "COUNT()" {
                return SelectItem::CountAll;
            }
            if item.starts_with('(') {
                let inner = item.trim_start_matches('(').trim_end_matches(')');
                let from = top_level(inner, "FROM").map_or("", |f| &inner[f + 4..]);
                let name = from.split_whitespace().next().unwrap_or("").to_string();
                return SelectItem::Child(name);
            }
            if upper.starts_with("FIELDS(") || upper.starts_with("FIELDS (") {
                return SelectItem::Fields;
            }
            if upper.starts_with("TYPEOF ") {
                let name = item.split_whitespace().nth(1).unwrap_or("").to_string();
                return SelectItem::Field(vec![name]);
            }
            if let Some(open) = item.find('(') {
                let function = upper[..open].trim();
                let close = item.rfind(')').unwrap_or(item.len());
                let alias = item[close + 1..]
                    .split_whitespace()
                    .last()
                    .map(str::to_string);
                if FIELD_FUNCTIONS.contains(&function) && alias.is_none() {
                    let inner = item[open + 1..close].trim();
                    return SelectItem::Field(inner.split('.').map(str::to_string).collect());
                }
                let key = alias.clone().unwrap_or_else(|| {
                    let key = format!("expr{exprs}");
                    exprs += 1;
                    key
                });
                return SelectItem::Expr {
                    label: alias.unwrap_or_else(|| item.clone()),
                    key,
                };
            }
            SelectItem::Field(item.split('.').map(|s| s.trim().to_string()).collect())
        })
        .collect()
}

/// Objet interrogé (`FROM Account`).
pub fn from_object(soql: &str) -> Option<String> {
    let from = top_level(soql, "FROM")?;
    soql[from + 4..]
        .split_whitespace()
        .next()
        .map(|s| s.trim_end_matches(';').to_string())
}

/// Colonne d'un résultat : clé dans l'enregistrement, nom affiché, type.
#[derive(Debug, Clone, PartialEq)]
pub struct ResultColumn {
    pub path: Vec<String>,
    pub label: String,
    pub type_name: String,
    pub kind: ValueKind,
    /// Requête d'agrégat : un champ groupé par une relation y est rangé sous son dernier nom.
    pub aggregate: bool,
}

/// Type d'un champ (`string(80)`, `reference(Account)`, `currency(16,2)`…) et sa famille.
fn field_type(field: &Field) -> (String, ValueKind) {
    let kind = match field.kind.as_str() {
        "boolean" => ValueKind::Bool,
        "int" | "double" | "currency" | "percent" | "long" => ValueKind::Number,
        "date" | "datetime" | "time" => ValueKind::Date,
        "base64" => ValueKind::Binary,
        "address" | "location" | "complexvalue" => ValueKind::Json,
        "anyType" => ValueKind::Other,
        _ => ValueKind::Text,
    };
    let name = match field.kind.as_str() {
        "reference" if !field.reference_to.is_empty() => {
            format!("reference({})", field.reference_to.join("|"))
        }
        "string" | "textarea" | "email" | "phone" | "url" | "picklist" | "multipicklist"
        | "encryptedstring"
            if field.length > 0 =>
        {
            format!("{}({})", field.kind, field.length)
        }
        "double" | "currency" | "percent" if field.precision > 0 => {
            format!("{}({},{})", field.kind, field.precision, field.scale)
        }
        other => other.to_string(),
    };
    (name, kind)
}

/// Famille d'une valeur, faute de description du champ.
fn json_kind(value: Option<&Json>) -> ValueKind {
    match value {
        Some(Json::Bool(_)) => ValueKind::Bool,
        Some(Json::Number(_)) => ValueKind::Number,
        Some(Json::Object(_)) | Some(Json::Array(_)) => ValueKind::Json,
        _ => ValueKind::Text,
    }
}

/// Colonnes du résultat : la liste du `SELECT` (FIELDS(…) remplacé par les champs de
/// l'objet présents dans le premier enregistrement), types tirés de la description de l'objet
/// interrogé, sinon des valeurs.
pub fn result_columns(
    items: &[SelectItem],
    fields: &[impl FieldLike],
    first: Option<&Json>,
) -> Vec<ResultColumn> {
    let aggregate = items.iter().any(|i| matches!(i, SelectItem::Expr { .. }));
    let mut out = Vec::new();
    for item in items {
        match item {
            SelectItem::Field(path) => {
                let described = (path.len() == 1)
                    .then(|| {
                        fields
                            .iter()
                            .find(|f| f.name().eq_ignore_ascii_case(&path[0]))
                    })
                    .flatten();
                let (type_name, kind) = match described {
                    Some(f) => f.type_and_kind(),
                    None => {
                        let kind = json_kind(first.and_then(|r| lookup_ref(r, path, aggregate)));
                        (String::new(), kind)
                    }
                };
                out.push(ResultColumn {
                    label: described.map_or_else(|| path.join("."), |f| f.name().to_string()),
                    path: path.clone(),
                    type_name,
                    kind,
                    aggregate,
                });
            }
            SelectItem::Expr { key, label } => out.push(ResultColumn {
                path: vec![key.clone()],
                label: label.clone(),
                type_name: String::new(),
                kind: json_kind(
                    first.and_then(|r| lookup_ref(r, std::slice::from_ref(key), false)),
                ),
                aggregate,
            }),
            SelectItem::Child(name) => out.push(ResultColumn {
                path: vec![name.clone()],
                label: name.clone(),
                type_name: "relationship".into(),
                kind: ValueKind::Json,
                aggregate,
            }),
            SelectItem::Fields => {
                let present = |name: &str| {
                    first.is_none_or(|r| {
                        r.as_object()
                            .is_some_and(|o| o.keys().any(|k| k.eq_ignore_ascii_case(name)))
                    })
                };
                for f in fields.iter().filter(|f| present(f.name())) {
                    let (type_name, kind) = f.type_and_kind();
                    out.push(ResultColumn {
                        path: vec![f.name().to_string()],
                        label: f.name().to_string(),
                        type_name,
                        kind,
                        aggregate,
                    });
                }
            }
            SelectItem::CountAll => {}
        }
    }
    out
}

/// Ce que `result_columns` lit d'un champ décrit (testable sans l'API).
pub trait FieldLike {
    fn name(&self) -> &str;
    fn type_and_kind(&self) -> (String, ValueKind);
}

impl FieldLike for Field {
    fn name(&self) -> &str {
        &self.name
    }
    fn type_and_kind(&self) -> (String, ValueKind) {
        field_type(self)
    }
}

/// Clé d'un objet JSON, casse indifférente.
fn key<'a>(object: &'a Json, name: &str) -> Option<&'a Json> {
    let map = object.as_object()?;
    map.get(name).or_else(|| {
        map.iter()
            .find(|(k, _)| k.eq_ignore_ascii_case(name))
            .map(|(_, v)| v)
    })
}

fn lookup_ref<'a>(record: &'a Json, path: &[String], aggregate: bool) -> Option<&'a Json> {
    let mut current = record;
    for part in path {
        match key(current, part) {
            Some(next) => current = next,
            // Agrégat groupé sur `Account.Name` : rangé sous `Name`.
            None if aggregate && path.len() > 1 => {
                return key(record, path.last().map(String::as_str).unwrap_or_default())
            }
            None => return None,
        }
        if current.is_null() {
            return Some(current);
        }
    }
    Some(current)
}

/// Valeur d'une colonne dans un enregistrement (relations suivies).
pub fn lookup(record: &Json, path: &[String], aggregate: bool) -> Json {
    lookup_ref(record, path, aggregate)
        .cloned()
        .unwrap_or(Json::Null)
}

/// Valeur JSON → cellule : relation enfant (sous-requête) en JSON de ses enregistrements, sans
/// les attributs techniques.
pub fn cell(value: Json) -> Value {
    match value {
        Json::Null => Value::Null,
        Json::Bool(b) => Value::Bool(b),
        Json::Number(n) => n
            .as_i64()
            .map(Value::Int)
            .unwrap_or_else(|| Value::Float(n.as_f64().unwrap_or_default())),
        Json::String(s) => Value::Text(s),
        Json::Object(mut map) => {
            if let Some(records) = map.remove("records") {
                return cell_json(records);
            }
            map.remove("attributes");
            cell_json(Json::Object(map))
        }
        other => cell_json(other),
    }
}

fn cell_json(value: Json) -> Value {
    fn clean(value: Json) -> Json {
        match value {
            Json::Object(map) => Json::Object(
                map.into_iter()
                    .filter(|(k, _)| k != "attributes")
                    .map(|(k, v)| (k, clean(v)))
                    .collect(),
            ),
            Json::Array(list) => Json::Array(list.into_iter().map(clean).collect()),
            other => other,
        }
    }
    Value::Text(clean(value).to_string())
}

#[async_trait]
impl Driver for SalesforceDriver {
    fn provider(&self) -> Provider {
        Provider::Salesforce
    }

    async fn server_info(&mut self) -> Result<ServerInfo> {
        let org = self
            .query("SELECT Name FROM Organization", 1)
            .await
            .ok()
            .and_then(|r| r.rows.into_iter().next())
            .and_then(|row| row.into_iter().next())
            .and_then(|v| v.as_text())
            .unwrap_or_default();
        Ok(ServerInfo {
            version: format!("Salesforce · API v{}", self.version),
            default_schema: SCHEMA.into(),
            database: org,
        })
    }

    async fn execute(&mut self, sql: &str, max_rows: usize) -> Result<StatementResult> {
        // Lecture seule : SOQL `SELECT` uniquement.
        if first_keyword(sql) != "select" {
            return Err(err!(Unsupported).subject("SOQL : SELECT"));
        }
        self.query(sql, max_rows).await
    }

    /// *Query Plan* (`/query?explain=`) : plans candidats de l'optimiseur, sans exécuter la
    /// requête ni consommer d'enregistrements. Pas de plan réel : `analyze` est ignoré.
    async fn explain(&mut self, sql: &str, _analyze: bool) -> Result<Plan> {
        if first_keyword(sql) != "select" {
            return Err(err!(ExplainUnsupported));
        }
        let url = format!(
            "{}?explain={}",
            self.url("/query"),
            encode_query(sql.trim().trim_end_matches(';'))
        );
        let body = self.get(&url).await?;
        let raw = serde_json::to_string_pretty(&body).map_err(|e| err!(PlanParse).detail(e))?;
        plan::parse_salesforce(&raw)
    }

    async fn schemas(&mut self) -> Result<Vec<SchemaInfo>> {
        Ok(vec![SchemaInfo {
            name: SCHEMA.into(),
            is_default: true,
            is_system: false,
        }])
    }

    async fn objects(&mut self, schema: &str, kind: ObjectKind) -> Result<Vec<DbObject>> {
        if kind != ObjectKind::Table {
            return Ok(Vec::new());
        }
        Ok(self
            .global()
            .await?
            .into_iter()
            .map(|o| DbObject::new(schema, o.name, ObjectKind::Table).detail(o.label))
            .collect())
    }

    async fn columns(&mut self, _schema: &str, table: &str) -> Result<Vec<ColumnInfo>> {
        Ok(self
            .describe(table)
            .await?
            .fields
            .iter()
            .map(column_info)
            .collect())
    }

    async fn schema_columns(&mut self, _schema: &str) -> Result<Vec<TableColumnInfo>> {
        Ok(self
            .described()
            .await?
            .into_iter()
            .map(|d| TableColumnInfo {
                columns: d.fields.iter().map(column_info).collect(),
                comment: Some(d.label),
                table: d.name,
            })
            .collect())
    }

    async fn table_objects(
        &mut self,
        _schema: &str,
        _table: &str,
        _kind: ObjectKind,
    ) -> Result<Vec<DbObject>> {
        Ok(Vec::new())
    }

    async fn completion(&mut self, _schema: &str) -> Result<Vec<TableColumns>> {
        // Tous les objets par leur nom ; les champs de ceux décrits d'emblée.
        let described = self.described().await?;
        let objects = self.global().await?;
        Ok(objects
            .into_iter()
            .map(|o| TableColumns {
                columns: described
                    .iter()
                    .find(|d| d.name == o.name)
                    .map(|d| d.fields.iter().map(|f| f.name.clone()).collect())
                    .unwrap_or_default(),
                table: o.name,
                kind: ObjectKind::Table,
                system: false,
            })
            .collect())
    }

    async fn routines(&mut self, _schema: &str) -> Result<Vec<RoutineName>> {
        Ok(Vec::new())
    }

    async fn source(&mut self, object: &DbObject) -> Result<String> {
        Err(err!(Unsupported).subject(&object.name))
    }

    async fn relations(&mut self, schema: &str) -> Result<Vec<Relation>> {
        Ok(self
            .described()
            .await?
            .iter()
            .flat_map(|d| {
                d.fields
                    .iter()
                    .filter(|f| f.kind == "reference" && !f.reference_to.is_empty())
                    .map(|f| Relation {
                        name: f
                            .relationship_name
                            .clone()
                            .unwrap_or_else(|| f.name.clone()),
                        schema: schema.to_string(),
                        table: d.name.clone(),
                        columns: vec![f.name.clone()],
                        ref_schema: schema.to_string(),
                        ref_table: f.reference_to[0].clone(),
                        ref_columns: vec!["Id".into()],
                    })
                    .collect::<Vec<_>>()
            })
            .collect())
    }

    async fn table_design(&mut self, _schema: &str, table: &str) -> Result<TableDesign> {
        Err(err!(Unsupported).subject(table))
    }

    async fn comment(&mut self, object: &DbObject) -> Result<Option<String>> {
        if object.kind != ObjectKind::Table {
            return Ok(None);
        }
        Ok(Some(self.describe(&object.name).await?.label))
    }

    async fn set_auto_commit(&mut self, _on: bool) -> Result<()> {
        Ok(())
    }
    async fn in_transaction(&mut self) -> Result<bool> {
        Ok(false)
    }
    async fn commit(&mut self) -> Result<()> {
        Ok(())
    }
    async fn rollback(&mut self) -> Result<()> {
        Ok(())
    }
}

/// Champ décrit → colonne (libellé en commentaire, `Id` en clé).
fn column_info(field: &Field) -> ColumnInfo {
    let (data_type, _) = field_type(field);
    ColumnInfo {
        on_update: None,
        name: field.name.clone(),
        data_type,
        nullable: field.nillable,
        primary_key: field.kind == "id",
        default: field.default_value_formula.clone(),
        auto_increment: field.auto_number || field.calculated,
        comment: Some(field.label.clone()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    struct F(&'static str, &'static str);
    impl FieldLike for F {
        fn name(&self) -> &str {
            self.0
        }
        fn type_and_kind(&self) -> (String, ValueKind) {
            (
                self.1.into(),
                if self.1 == "currency" {
                    ValueKind::Number
                } else {
                    ValueKind::Text
                },
            )
        }
    }

    #[test]
    fn select_list() {
        use SelectItem::*;
        let path = |p: &str| Field(p.split('.').map(String::from).collect());
        assert_eq!(
            select_items(
                "SELECT Id, Account.Name, toLabel(StageName), COUNT(Id) total, MAX(Amount), \
                 (SELECT LastName FROM Contacts), FIELDS(STANDARD) FROM Opportunity WHERE Name = 'a, b'"
            ),
            vec![
                path("Id"),
                path("Account.Name"),
                path("StageName"),
                Expr { key: "total".into(), label: "total".into() },
                Expr { key: "expr0".into(), label: "MAX(Amount)".into() },
                Child("Contacts".into()),
                Fields,
            ]
        );
        assert_eq!(select_items("select count() from Account"), vec![CountAll]);
        assert_eq!(
            from_object("SELECT Id FROM Account WHERE x = 1").as_deref(),
            Some("Account")
        );
        assert_eq!(
            from_object("SELECT (SELECT Id FROM Contacts) FROM Account;").as_deref(),
            Some("Account")
        );
    }

    #[test]
    fn records_read() {
        let record: Json = serde_json::json!({
            "attributes": { "type": "Opportunity" },
            "Id": "006A",
            "Amount": 1200.5,
            "Account": { "attributes": {}, "Name": "Acme", "Owner": null },
            "Contacts": { "totalSize": 1, "done": true, "records": [
                { "attributes": { "type": "Contact" }, "LastName": "Doe" }
            ] },
        });
        let p = |s: &str| s.split('.').map(String::from).collect::<Vec<_>>();
        assert_eq!(
            cell(lookup(&record, &p("account.name"), false)),
            Value::Text("Acme".into())
        );
        assert_eq!(
            cell(lookup(&record, &p("Account.Owner.Name"), false)),
            Value::Null
        );
        assert_eq!(
            cell(lookup(&record, &p("Amount"), false)),
            Value::Float(1200.5)
        );
        assert_eq!(
            cell(lookup(&record, &p("Contacts"), false)),
            Value::Text("[{\"LastName\":\"Doe\"}]".into())
        );
        // Agrégat groupé sur une relation : la valeur est sous le dernier nom.
        let grouped = serde_json::json!({ "Name": "Acme", "expr0": 3 });
        assert_eq!(
            cell(lookup(&grouped, &p("Account.Name"), true)),
            Value::Text("Acme".into())
        );
    }

    #[test]
    fn columns_from_describe() {
        let items = select_items("SELECT Id, Amount, Account.Name, FIELDS(ALL) FROM Opportunity");
        let fields = [
            F("Id", "id"),
            F("Amount", "currency"),
            F("Name", "string(120)"),
            F("Secret__c", "string"),
        ];
        let first =
            serde_json::json!({ "Id": "1", "Amount": 3, "Account": { "Name": "A" }, "Name": "x" });
        let columns = result_columns(&items, &fields, Some(&first));
        let summary: Vec<_> = columns.iter().map(|c| (c.label.as_str(), c.kind)).collect();
        assert_eq!(
            summary,
            vec![
                ("Id", ValueKind::Text),
                ("Amount", ValueKind::Number),
                ("Account.Name", ValueKind::Text),
                // FIELDS(ALL) : champs de l'objet présents dans l'enregistrement.
                ("Id", ValueKind::Text),
                ("Amount", ValueKind::Number),
                ("Name", ValueKind::Text),
            ]
        );
    }

    #[test]
    fn urls_and_encoding() {
        assert_eq!(login_url(""), "https://login.salesforce.com");
        assert_eq!(
            login_url("https://acme.my.salesforce.com/"),
            "https://acme.my.salesforce.com"
        );
        assert_eq!(
            login_url("test.salesforce.com"),
            "https://test.salesforce.com"
        );
        assert_eq!(
            encode_query("SELECT Id FROM A WHERE N = 'é'"),
            "SELECT%20Id%20FROM%20A%20WHERE%20N%20%3D%20%27%C3%A9%27"
        );
    }
    /// Serveur HTTP local qui imite l'API : jeton, versions, objets, describe, requête en
    /// deux pages (la première demande refusée en 401 : jeton renouvelé), composite batch.
    async fn fake_salesforce() -> (String, Arc<AtomicUsize>) {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let tokens = Arc::new(AtomicUsize::new(0));
        let queries = Arc::new(AtomicUsize::new(0));
        let (url, count) = (base.clone(), tokens.clone());
        tokio::spawn(async move {
            loop {
                let Ok((socket, _)) = listener.accept().await else {
                    return;
                };
                tokio::spawn(answer(socket, url.clone(), count.clone(), queries.clone()));
            }
        });
        (base, tokens)
    }

    async fn answer(
        mut socket: tokio::net::TcpStream,
        url: String,
        tokens: Arc<AtomicUsize>,
        queries: Arc<AtomicUsize>,
    ) {
        let mut buffer = vec![0u8; 65536];
        let mut read = 0;
        loop {
            let n = socket.read(&mut buffer[read..]).await.unwrap_or(0);
            if n == 0 {
                return;
            }
            read += n;
            let text = String::from_utf8_lossy(&buffer[..read]).to_string();
            if let Some(end) = text.find("\r\n\r\n") {
                let length = text
                    .lines()
                    .find_map(|l| {
                        l.to_ascii_lowercase()
                            .strip_prefix("content-length:")
                            .map(|v| v.trim().parse::<usize>().unwrap_or(0))
                    })
                    .unwrap_or(0);
                if read >= end + 4 + length {
                    break;
                }
            }
        }
        let request = String::from_utf8_lossy(&buffer[..read]).to_string();
        let line = request.lines().next().unwrap_or("").to_string();
        let expired = r#"[{"errorCode":"INVALID_SESSION_ID","message":"expired"}]"#.to_string();
        let (status, body) = if line.starts_with("POST /services/oauth2/token") {
            let n = tokens.fetch_add(1, Ordering::SeqCst) + 1;
            let body = serde_json::json!({ "access_token": format!("T{n}"), "instance_url": url });
            (200, body.to_string())
        } else if !request.contains("Bearer T") {
            (401, expired)
        } else if line.starts_with("GET /services/data/ ") {
            (200, r#"[{"version":"61.0","url":"/services/data/v61.0"},{"version":"62.0","url":"/services/data/v62.0"}]"#.to_string())
        } else if line.starts_with("GET /services/data/v62.0/sobjects ") {
            (200, r#"{"sobjects":[{"name":"Account","label":"Compte","custom":false,"queryable":true},{"name":"Facture__c","label":"Facture","custom":true,"queryable":true},{"name":"Hidden","label":"x","queryable":false}]}"#.to_string())
        } else if line.starts_with("GET /services/data/v62.0/sobjects/Account/describe") {
            (200, r#"{"name":"Account","label":"Compte","fields":[{"name":"Id","label":"ID","type":"id","length":18},{"name":"Name","label":"Nom","type":"string","length":255},{"name":"AnnualRevenue","label":"CA","type":"currency","precision":18,"scale":0,"nillable":true}]}"#.to_string())
        } else if line.starts_with("GET /services/data/v62.0/query?q=") {
            // Première requête avec le premier jeton : expiré, à renouveler.
            if queries.fetch_add(1, Ordering::SeqCst) == 0 && request.contains("Bearer T1") {
                (401, expired)
            } else if line.contains("Organization") {
                (
                    200,
                    r#"{"totalSize":1,"done":true,"records":[{"attributes":{},"Name":"Acme SA"}]}"#
                        .to_string(),
                )
            } else if line.contains("COUNT%28%29") {
                (
                    200,
                    r#"{"totalSize":42,"done":true,"records":[]}"#.to_string(),
                )
            } else {
                (200, r#"{"totalSize":3,"done":false,"nextRecordsUrl":"/services/data/v62.0/query/01g-2","records":[{"attributes":{},"Id":"001A","Name":"Alpha","AnnualRevenue":10},{"attributes":{},"Id":"001B","Name":"Beta","AnnualRevenue":null}]}"#.to_string())
            }
        } else if line.starts_with("GET /services/data/v62.0/query?explain=") {
            (200, r#"{"plans":[{"cardinality":1,"fields":["Name"],"leadingOperationType":"Index","notes":[],"relativeCost":0.2,"sobjectCardinality":3,"sobjectType":"Account"}],"sourceQuery":"SELECT Id FROM Account WHERE Name = 'Alpha'"}"#.to_string())
        } else if line.starts_with("GET /services/data/v62.0/query/01g-2") {
            (200, r#"{"totalSize":3,"done":true,"records":[{"attributes":{},"Id":"001C","Name":"Gamma","AnnualRevenue":30.5}]}"#.to_string())
        } else if line.starts_with("POST /services/data/v62.0/composite/batch") {
            (200, r#"{"hasErrors":false,"results":[{"statusCode":200,"result":{"name":"Facture__c","label":"Facture","fields":[{"name":"Id","label":"ID","type":"id"},{"name":"Compte__c","label":"Compte","type":"reference","referenceTo":["Account"],"relationshipName":"Compte__r"}]}}]}"#.to_string())
        } else {
            (
                404,
                r#"[{"errorCode":"NOT_FOUND","message":"?"}]"#.to_string(),
            )
        };
        let response = format!(
            "HTTP/1.1 {status} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
            body.len()
        );
        let _ = socket.write_all(response.as_bytes()).await;
    }

    #[tokio::test]
    async fn reads_through_the_rest_api() {
        let (base, tokens) = fake_salesforce().await;
        let config: ConnectionConfig = serde_json::from_value(serde_json::json!({
            "id": "sf", "name": "SF", "provider": "salesforce", "host": base, "clientId": "KEY",
        }))
        .unwrap();
        let mut driver = SalesforceDriver::connect(&config, "REFRESH").await.unwrap();
        assert_eq!(driver.version, "62.0");
        // Jeton refusé une fois (401) : renouvelé, la requête aboutit, deux pages lues.
        let result = driver
            .execute("SELECT Id, Name, AnnualRevenue FROM Account", 1000)
            .await
            .unwrap();
        assert_eq!(tokens.load(Ordering::SeqCst), 2);
        assert_eq!(result.rows.len(), 3);
        assert!(!result.truncated);
        assert_eq!(result.columns[2].kind, ValueKind::Number);
        assert_eq!(result.columns[2].type_name, "currency(18,0)");
        assert_eq!(result.rows[2][2], Value::Float(30.5));
        let limited = driver
            .execute("SELECT Id, Name FROM Account", 2)
            .await
            .unwrap();
        assert_eq!(limited.rows.len(), 2);
        assert!(limited.truncated);
        let count = driver
            .execute("SELECT COUNT() FROM Account", 10)
            .await
            .unwrap();
        assert_eq!(count.rows, vec![vec![Value::Int(42)]]);
        assert_eq!(driver.server_info().await.unwrap().database, "Acme SA");
        // Query Plan : plans candidats, sans exécuter la requête.
        let plan = driver
            .explain("SELECT Id FROM Account WHERE Name = 'Alpha'", true)
            .await
            .unwrap();
        assert!(!plan.analyzed);
        assert_eq!(plan.root.children[0].operation, "Index");
        assert_eq!(
            plan.root.children[0].object.as_deref(),
            Some("Account · Name")
        );
        let no_plan = driver.explain("DELETE FROM Account", false).await;
        assert_eq!(
            no_plan.unwrap_err().code,
            crate::ErrorCode::ExplainUnsupported
        );
        // Lecture seule.
        let refused = driver.execute("DELETE FROM Account", 10).await.unwrap_err();
        assert_eq!(refused.code, crate::ErrorCode::Unsupported);
        let objects = driver.objects(SCHEMA, ObjectKind::Table).await.unwrap();
        let names: Vec<_> = objects.iter().map(|o| o.name.as_str()).collect();
        assert_eq!(names, ["Account", "Facture__c"]);
        let columns = driver.columns(SCHEMA, "Account").await.unwrap();
        assert!(columns[0].primary_key && columns[1].comment.as_deref() == Some("Nom"));
        let completion = driver.completion(SCHEMA).await.unwrap();
        let facture = completion.iter().find(|t| t.table == "Facture__c").unwrap();
        assert_eq!(facture.columns, ["Id", "Compte__c"]);
        let relations = driver.relations(SCHEMA).await.unwrap();
        assert_eq!(relations[0].ref_table, "Account");
        assert_eq!(relations[0].name, "Compte__r");
    }
}
