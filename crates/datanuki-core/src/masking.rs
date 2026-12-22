//! Masquage des données d'une connexion (démonstrations sur des données de clients, bases
//! sensibles) : appliqué par le moteur avant que les lignes ne quittent `Sessions` — résultats,
//! pages suivantes, exports, échantillons pour l'IA, valeurs proposées —, jamais seulement à
//! l'affichage. Activé par connexion (`ConnectionConfig::masking`) ou imposé sur un poste par
//! `DATANUKI_MASK=force`.
//!
//! Colonnes masquées : celles d'une règle (nom, `*` comme joker), et en détection automatique
//! celles dont le nom désigne une donnée personnelle ou secrète (e-mail, téléphone, IBAN,
//! carte, mot de passe, date de naissance, adresse, nom…) ou dont les valeurs en ont la forme
//! (e-mails, téléphones, IBAN, numéros de carte). Limite : une expression calculée sur une
//! colonne (CONCAT, SUBSTR…) sous un autre nom n'est reconnue que par la forme de ses valeurs.

use std::sync::OnceLock;

use serde::{Deserialize, Serialize};

use crate::types::{ColumnMeta, Row, Value};

/// Manière de masquer une valeur.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum MaskMethod {
    /// Remplacée entièrement (`••••••`).
    Hide,
    /// Derniers caractères gardés (`••••••1234`, `j•••@e•••.com`).
    Partial,
    /// Jeton stable le temps de la session (`#3fa91c02`) : regroupements et jointures restent
    /// possibles, sans la valeur.
    Hash,
}

/// Règle d'une colonne : son nom (`EMAIL`, `*_PHONE`, `CUSTOMER.NAME` : le préfixe de table
/// est ignoré, les résultats ne disent pas d'où vient une colonne).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MaskRule {
    pub column: String,
    pub method: MaskMethod,
}

/// Réglage de masquage d'une connexion.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MaskingConfig {
    pub enabled: bool,
    /// Détection automatique (noms et valeurs) en plus des règles.
    #[serde(default = "yes")]
    pub auto: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub rules: Vec<MaskRule>,
}

fn yes() -> bool {
    true
}

/// Masquage imposé à toutes les connexions du poste (`DATANUKI_MASK=force`).
pub fn forced() -> bool {
    std::env::var("DATANUKI_MASK")
        .map(|v| {
            matches!(
                v.trim().to_ascii_lowercase().as_str(),
                "force" | "on" | "1" | "true"
            )
        })
        .unwrap_or(false)
}

/// Masquage d'une session : règles et détection.
#[derive(Debug, Clone)]
pub struct Masker {
    auto: bool,
    rules: Vec<MaskRule>,
}

impl Masker {
    /// Masquage d'une connexion ; `None` s'il n'est ni activé ni imposé (`forced`).
    pub fn for_config(config: Option<&MaskingConfig>, forced: bool) -> Option<Self> {
        match config {
            Some(c) if c.enabled || forced => Some(Self {
                auto: c.auto || forced,
                rules: c.rules.clone(),
            }),
            None if forced => Some(Self {
                auto: true,
                rules: Vec::new(),
            }),
            _ => None,
        }
    }

    /// Méthode de chaque colonne d'un résultat (`None` : en clair), d'après les règles, les
    /// noms puis les valeurs des premières lignes.
    pub fn plan(&self, columns: &[ColumnMeta], rows: &[Row]) -> Vec<Option<MaskMethod>> {
        columns
            .iter()
            .enumerate()
            .map(|(i, c)| {
                if let Some(rule) = self.rules.iter().find(|r| rule_matches(&r.column, &c.name)) {
                    return Some(rule.method);
                }
                if !self.auto {
                    return None;
                }
                sensitive_name(&c.name).or_else(|| sensitive_values(rows, i))
            })
            .collect()
    }

    /// Masque les lignes selon le plan et marque les colonnes masquées.
    pub fn apply(&self, columns: &mut [ColumnMeta], rows: &mut [Row]) -> Vec<Option<MaskMethod>> {
        let plan = self.plan(columns, rows);
        apply_plan(&plan, columns, rows);
        plan
    }
}

/// Applique un plan déjà calculé (lignes suivantes d'un export).
pub fn apply_plan(plan: &[Option<MaskMethod>], columns: &mut [ColumnMeta], rows: &mut [Row]) {
    for (column, method) in columns.iter_mut().zip(plan) {
        if method.is_some() {
            column.masked = true;
        }
    }
    if plan.iter().all(Option::is_none) {
        return;
    }
    for row in rows {
        for (value, method) in row.iter_mut().zip(plan) {
            if let Some(method) = method {
                *value = mask_value(*method, value);
            }
        }
    }
}

/// Nom de colonne qui correspond à une règle (casse ignorée, `*` joker, préfixe de table ignoré).
pub fn rule_matches(pattern: &str, column: &str) -> bool {
    let pattern = pattern.trim();
    let pattern = pattern
        .rsplit('.')
        .next()
        .unwrap_or(pattern)
        .to_ascii_lowercase();
    let column = column.to_ascii_lowercase();
    if !pattern.contains('*') {
        return pattern == column;
    }
    let parts: Vec<&str> = pattern.split('*').collect();
    let mut rest = column.as_str();
    for (k, part) in parts.iter().enumerate() {
        if part.is_empty() {
            continue;
        }
        if k == 0 {
            let Some(after) = rest.strip_prefix(part) else {
                return false;
            };
            rest = after;
        } else if k == parts.len() - 1 {
            return rest.ends_with(part);
        } else {
            let Some(at) = rest.find(part) else {
                return false;
            };
            rest = &rest[at + part.len()..];
        }
    }
    true
}

/// Donnée personnelle ou secrète d'après le nom de la colonne.
pub fn sensitive_name(name: &str) -> Option<MaskMethod> {
    let n: String = name
        .to_ascii_lowercase()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect();
    let has = |words: &[&str]| words.iter().any(|w| n.contains(w));
    if has(&[
        "password", "passwd", "pwd", "secret", "token", "apikey", "salt", "hash", "otp",
    ]) {
        return Some(MaskMethod::Hide);
    }
    if has(&["email", "mail", "courriel"]) {
        return Some(MaskMethod::Hash);
    }
    // « tel » comme mot du nom (`NUM_TEL`, `tel1`), pas en fin de mot (`HOTEL`).
    let tel_word = name.split(|c: char| !c.is_ascii_alphanumeric()).any(|w| {
        let w = w.to_ascii_lowercase();
        w.strip_prefix("tel")
            .is_some_and(|rest| rest.len() <= 2 && rest.chars().all(|c| c.is_ascii_digit()))
    });
    if has(&["phone", "telephone", "mobile", "portable", "fax", "gsm"]) || tel_word {
        return Some(MaskMethod::Partial);
    }
    if has(&[
        "iban",
        "bic",
        "rib",
        "swift",
        "creditcard",
        "cardnumber",
        "cardno",
        "cvv",
        "cvc",
    ]) {
        return Some(MaskMethod::Partial);
    }
    if has(&[
        "ssn",
        "socialsecurity",
        "securitesociale",
        "nir",
        "passport",
        "passeport",
        "nationalid",
        "taxid",
        "siren",
        "siret",
    ]) {
        return Some(MaskMethod::Partial);
    }
    if has(&["birth", "naissance", "dob"]) {
        return Some(MaskMethod::Hide);
    }
    if has(&[
        "address",
        "adresse",
        "street",
        "rue",
        "zipcode",
        "postalcode",
        "codepostal",
    ]) {
        return Some(MaskMethod::Hide);
    }
    if matches!(
        n.as_str(),
        "lastname"
            | "firstname"
            | "surname"
            | "nom"
            | "prenom"
            | "fullname"
            | "nomcomplet"
            | "contactname"
            | "customername"
            | "username"
    ) || n.ends_with("lastname")
        || n.ends_with("firstname")
    {
        return Some(MaskMethod::Hash);
    }
    None
}

/// Lignes examinées pour reconnaître la forme des valeurs.
const SAMPLE: usize = 200;

/// Donnée personnelle d'après ses valeurs : au moins 80 % des valeurs non nulles examinées
/// ont la forme d'un e-mail, d'un téléphone, d'un IBAN ou d'un numéro de carte.
fn sensitive_values(rows: &[Row], column: usize) -> Option<MaskMethod> {
    Some(match value_shape(rows, column)? {
        ValueShape::Email => MaskMethod::Hash,
        _ => MaskMethod::Partial,
    })
}

/// Forme d'une donnée personnelle, reconnue aux valeurs.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum ValueShape {
    Email,
    Iban,
    Card,
    Phone,
}

/// Forme commune à au moins 80 % des valeurs non nulles examinées d'une colonne.
pub fn value_shape(rows: &[Row], column: usize) -> Option<ValueShape> {
    let values: Vec<&str> = rows
        .iter()
        .take(SAMPLE)
        .filter_map(|r| match r.get(column) {
            Some(Value::Text(t)) if !t.trim().is_empty() => Some(t.as_str()),
            _ => None,
        })
        .collect();
    if values.len() < 3 {
        return None;
    }
    let share =
        |test: fn(&str) -> bool| values.iter().filter(|v| test(v)).count() * 5 >= values.len() * 4;
    if share(is_email) {
        Some(ValueShape::Email)
    } else if share(is_iban) {
        Some(ValueShape::Iban)
    } else if share(is_card) {
        Some(ValueShape::Card)
    } else if share(is_phone) {
        Some(ValueShape::Phone)
    } else {
        None
    }
}

fn is_email(v: &str) -> bool {
    let v = v.trim();
    let Some((user, domain)) = v.split_once('@') else {
        return false;
    };
    !user.is_empty() && domain.contains('.') && !domain.starts_with('.') && !v.contains(' ')
}

fn digits(v: &str) -> usize {
    v.chars().filter(char::is_ascii_digit).count()
}

fn is_phone(v: &str) -> bool {
    let v = v.trim();
    let allowed = v
        .chars()
        .all(|c| c.is_ascii_digit() || " +-.()/".contains(c));
    let n = digits(v);
    // Au moins un séparateur ou un + : un nombre seul (identifiant) n'en est pas un.
    allowed && (8..=15).contains(&n) && (v.starts_with('+') || v.contains([' ', '.', '-', '(']))
}

fn is_iban(v: &str) -> bool {
    let compact: String = v.chars().filter(|c| !c.is_whitespace()).collect();
    compact.len() >= 15
        && compact.len() <= 34
        && compact.chars().take(2).all(|c| c.is_ascii_uppercase())
        && compact.chars().skip(2).take(2).all(|c| c.is_ascii_digit())
        && compact.chars().all(|c| c.is_ascii_alphanumeric())
}

fn is_card(v: &str) -> bool {
    let v = v.trim();
    let n = digits(v);
    v.chars()
        .all(|c| c.is_ascii_digit() || c == ' ' || c == '-')
        && (13..=19).contains(&n)
        && luhn(v)
}

pub(crate) fn luhn(v: &str) -> bool {
    let mut sum = 0;
    for (i, d) in v.chars().filter(char::is_ascii_digit).rev().enumerate() {
        let mut d = d.to_digit(10).unwrap_or(0);
        if i % 2 == 1 {
            d *= 2;
            if d > 9 {
                d -= 9;
            }
        }
        sum += d;
    }
    sum % 10 == 0
}

const DOTS: &str = "••••••";

/// Sel des jetons, tiré au hasard une fois par lancement : un jeton ne permet pas de
/// retrouver une valeur courte (téléphone) en essayant toutes les possibilités hors du poste.
fn salt() -> u64 {
    static SALT: OnceLock<u64> = OnceLock::new();
    *SALT.get_or_init(|| uuid::Uuid::new_v4().as_u128() as u64)
}

/// Jeton stable d'une valeur (FNV-1a salé).
fn token(text: &str) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325 ^ salt();
    for b in text.bytes() {
        hash ^= u64::from(b);
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    format!("#{:08x}", hash >> 32)
}

/// Valeur masquée (NULL reste NULL : sa présence n'est pas une donnée).
pub fn mask_value(method: MaskMethod, value: &Value) -> Value {
    let text = match value {
        Value::Null => return Value::Null,
        Value::Text(t) => t.clone(),
        Value::Int(i) => i.to_string(),
        Value::Float(f) => f.to_string(),
        Value::Bool(b) => b.to_string(),
        Value::Bytes(_) | Value::Partial { .. } => return Value::Text(DOTS.into()),
    };
    Value::Text(match method {
        MaskMethod::Hide => DOTS.into(),
        MaskMethod::Hash => token(&text),
        MaskMethod::Partial => partial(&text),
    })
}

/// Derniers caractères gardés ; un e-mail garde l'initiale et l'extension du domaine.
fn partial(text: &str) -> String {
    if let Some((user, domain)) = text.split_once('@') {
        let first = user.chars().next().map(String::from).unwrap_or_default();
        let tld = domain.rsplit('.').next().unwrap_or("");
        let host = domain.chars().next().map(String::from).unwrap_or_default();
        return format!("{first}•••@{host}•••.{tld}");
    }
    let chars: Vec<char> = text.chars().collect();
    if chars.len() <= 6 {
        return "••".into();
    }
    let kept: String = chars[chars.len() - 4..].iter().collect();
    format!("{DOTS}{kept}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::ValueKind;

    fn col(name: &str) -> ColumnMeta {
        ColumnMeta::new(name, "VARCHAR2", ValueKind::Text)
    }

    #[test]
    fn regles_et_jokers() {
        assert!(rule_matches("EMAIL", "email"));
        assert!(rule_matches("CUSTOMER.Email", "EMAIL"));
        assert!(rule_matches("*_phone", "home_phone"));
        assert!(rule_matches("cust*name", "customer_last_name"));
        assert!(!rule_matches("*_phone", "phone_count2"));
        assert!(!rule_matches("email", "email2"));
    }

    #[test]
    fn noms_sensibles() {
        assert_eq!(sensitive_name("EMAIL_ADDRESS"), Some(MaskMethod::Hash));
        assert_eq!(sensitive_name("PhoneNumber"), Some(MaskMethod::Partial));
        assert_eq!(sensitive_name("PASSWORD_HASH"), Some(MaskMethod::Hide));
        assert_eq!(sensitive_name("LAST_NAME"), Some(MaskMethod::Hash));
        assert_eq!(sensitive_name("date_naissance"), Some(MaskMethod::Hide));
        assert_eq!(sensitive_name("PRODUCT_NAME"), None);
        assert_eq!(sensitive_name("TOTAL"), None);
        assert_eq!(sensitive_name("HOTEL"), None);
        assert_eq!(sensitive_name("NUM_TEL"), Some(MaskMethod::Partial));
        assert_eq!(sensitive_name("tel2"), Some(MaskMethod::Partial));
    }

    #[test]
    fn valeurs_sensibles() {
        let rows: Vec<Row> = vec![
            vec![
                Value::Text("a@b.fr".into()),
                Value::Text("+33 6 12 34 56 78".into()),
                Value::Text("4111 1111 1111 1111".into()),
                Value::Text("12345".into()),
            ],
            vec![
                Value::Text("x.y@z.com".into()),
                Value::Text("06.12.34.56.78".into()),
                Value::Text("4012-8888-8888-1881".into()),
                Value::Text("67890".into()),
            ],
            vec![
                Value::Text("c@d.org".into()),
                Value::Text("(555) 123-4567".into()),
                Value::Text("5555 5555 5555 4444".into()),
                Value::Null,
            ],
        ];
        assert_eq!(sensitive_values(&rows, 0), Some(MaskMethod::Hash));
        assert_eq!(sensitive_values(&rows, 1), Some(MaskMethod::Partial));
        assert_eq!(sensitive_values(&rows, 2), Some(MaskMethod::Partial));
        assert_eq!(sensitive_values(&rows, 3), None);
        assert!(is_iban("FR76 3000 6000 0112 3456 7890 189"));
        assert!(!is_card("4111 1111 1111 1112"));
    }

    #[test]
    fn masque_les_resultats() {
        let masker = Masker::for_config(
            Some(&MaskingConfig {
                enabled: true,
                auto: true,
                rules: vec![MaskRule {
                    column: "salary".into(),
                    method: MaskMethod::Hide,
                }],
            }),
            false,
        )
        .unwrap();
        let mut columns = vec![col("ID"), col("EMAIL"), col("SALARY"), col("CITY")];
        let mut rows: Vec<Row> = vec![
            vec![
                Value::Int(1),
                Value::Text("ana@example.com".into()),
                Value::Float(4200.0),
                Value::Text("Lyon".into()),
            ],
            vec![
                Value::Int(2),
                Value::Text("ana@example.com".into()),
                Value::Null,
                Value::Text("Paris".into()),
            ],
        ];
        masker.apply(&mut columns, &mut rows);
        assert_eq!(
            columns.iter().map(|c| c.masked).collect::<Vec<_>>(),
            [false, true, true, false]
        );
        assert_eq!(rows[0][0], Value::Int(1));
        // Même valeur, même jeton ; NULL reste NULL.
        assert_eq!(rows[0][1], rows[1][1]);
        assert!(matches!(&rows[0][1], Value::Text(t) if t.starts_with('#') && t.len() == 9));
        assert_eq!(rows[0][2], Value::Text(DOTS.into()));
        assert_eq!(rows[1][2], Value::Null);
        assert_eq!(rows[0][3], Value::Text("Lyon".into()));
    }

    #[test]
    fn activation() {
        let off = MaskingConfig {
            enabled: false,
            auto: true,
            rules: Vec::new(),
        };
        assert!(Masker::for_config(Some(&off), false).is_none());
        assert!(Masker::for_config(None, false).is_none());
        // Imposé par le poste : même sans réglage, détection automatique.
        assert!(Masker::for_config(None, true).is_some_and(|m| m.auto));
        assert!(Masker::for_config(Some(&off), true).is_some());
        assert_eq!(partial("0612345678"), "••••••5678");
        assert_eq!(partial("jean.dupont@exemple.fr"), "j•••@e•••.fr");
        assert_eq!(partial("abc"), "••");
    }
}
