//! Anonymisation irréversible d'une extraction (`subset.rs`, issue #13) : chaque valeur
//! sensible est remplacée par une valeur inventée mais plausible (nom, e-mail, IBAN valide…).
//!
//! Le remplacement est tiré d'un HMAC-SHA-256 de la valeur, avec une clé tirée au hasard pour
//! l'extraction, jamais écrite ni rendue : la même valeur donne toujours le même remplacement
//! (jointures et regroupements gardent leur sens) et, l'extraction finie, rien ne permet de
//! revenir à l'original, ni même d'essayer les valeurs possibles. Valeurs inventées en ASCII :
//! une longueur en caractères y vaut une longueur en octets (VARCHAR2 d'Oracle).

use std::collections::HashMap;

use chrono::{Datelike, Duration, NaiveDate};
use ring::hmac;
use ring::rand::{SecureRandom, SystemRandom};
use serde::Deserialize;

use crate::copy::CopyKind;
use crate::types::Value;
use crate::{err, Result};

/// Sorte de valeur inventée.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum FakeMethod {
    FirstName,
    LastName,
    FullName,
    Company,
    Email,
    Phone,
    Address,
    City,
    /// IBAN valide (clé de contrôle), du même pays.
    Iban,
    /// Numéro de carte valide (Luhn).
    Card,
    /// Même forme : chiffre pour chiffre, lettre pour lettre ; un nombre garde son ordre de
    /// grandeur.
    Shape,
    /// Suite aléatoire de même longueur (jetons, mots de passe).
    Random,
    /// Faux texte de même longueur.
    Text,
    /// Date de naissance d'un adulte, au hasard.
    BirthDate,
    /// Autre jour de la même année.
    Date,
    /// NULL, ou une valeur neutre si la colonne l'interdit.
    Empty,
}

/// Remplacement d'une colonne.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FakeColumn {
    /// Absent : valeur gardée (sauf colonne protégée par le masquage de la connexion).
    #[serde(default)]
    pub method: Option<FakeMethod>,
    pub kind: CopyKind,
    /// Longueur acceptée par la colonne, en caractères.
    #[serde(default)]
    pub max: Option<usize>,
    /// Deux valeurs différentes ne donnent jamais le même remplacement (clé, index unique).
    #[serde(default)]
    pub unique: bool,
    /// Colonnes qui portent les mêmes valeurs (une clé et celles qui la désignent) : remplacées
    /// de la même façon. Nécessaire à `unique`.
    #[serde(default)]
    pub domain: Option<usize>,
    /// Valeur neutre d'une colonne obligatoire (`Empty`) ; absente : NULL.
    #[serde(default)]
    pub neutral: Option<String>,
}

impl FakeColumn {
    /// Méthode appliquée faute de choix, à une colonne qui ne doit pas sortir en clair.
    pub fn protective(&self) -> FakeMethod {
        match self.kind {
            CopyKind::Text | CopyKind::Number => FakeMethod::Shape,
            CopyKind::Date => FakeMethod::Date,
            CopyKind::Bool | CopyKind::Binary => FakeMethod::Empty,
        }
    }
}

/// Anonymisation d'une extraction, avec sa clé jetable.
pub struct Anonymizer {
    key: hmac::Key,
    /// Remplacements déjà donnés par domaine unique, et l'empreinte de leur original.
    taken: HashMap<usize, HashMap<String, u128>>,
}

/// Essais avant de renoncer à une valeur libre.
const ATTEMPTS: u32 = 2000;
/// Essais pour une valeur différente de l'original : certaines (0, une seule lettre) n'en ont
/// guère d'autre.
const RETRIES: u32 = 30;
/// Longueur d'un faux texte : au-delà, seul le volume changerait.
const MAX_TEXT: usize = 4000;

impl Anonymizer {
    pub fn new() -> Result<Self> {
        let mut secret = [0u8; 32];
        SystemRandom::new()
            .fill(&mut secret)
            .map_err(|_| err!(Task).detail("random"))?;
        Ok(Self {
            key: hmac::Key::new(hmac::HMAC_SHA256, &secret),
            taken: HashMap::new(),
        })
    }

    fn digest(&self, parts: &[&[u8]]) -> u128 {
        let mut context = hmac::Context::with_key(&self.key);
        for part in parts {
            context.update(&(part.len() as u64).to_le_bytes());
            context.update(part);
        }
        let tag = context.sign();
        u128::from_le_bytes(tag.as_ref()[..16].try_into().unwrap_or_default())
    }

    /// Remplacement d'une valeur (NULL reste NULL : son absence n'est pas une donnée).
    pub fn replace(&mut self, column: &FakeColumn, method: FakeMethod, value: &Value) -> Value {
        if matches!(value, Value::Null) {
            return Value::Null;
        }
        // Méthode sans rapport avec le type de la colonne : celle qui lui convient.
        let method = match (column.kind, method) {
            (_, FakeMethod::Empty) => FakeMethod::Empty,
            (CopyKind::Number, _) => FakeMethod::Shape,
            (CopyKind::Date, FakeMethod::BirthDate) => FakeMethod::BirthDate,
            (CopyKind::Date | CopyKind::Bool | CopyKind::Binary, _) => column.protective(),
            (CopyKind::Text, method) => method,
        };
        if method == FakeMethod::Empty {
            return column
                .neutral
                .as_ref()
                .map_or(Value::Null, |t| Value::Text(t.clone()));
        }
        let original = value.as_text().unwrap_or_default();
        // CHAR complété par des espaces : la même valeur qu'un VARCHAR.
        let text = original.trim_end();
        if text.is_empty() {
            return value.clone();
        }
        let tag = [method as u8];
        let own = self.digest(&[b"value", text.as_bytes()]);
        let domain = column.domain.filter(|_| column.unique);
        let mut last = String::new();
        for attempt in 0..ATTEMPTS {
            let seed = self.digest(&[&tag, text.as_bytes(), &attempt.to_le_bytes()]);
            let mut dice = Dice(seed as u64 ^ (seed >> 64) as u64);
            last = invent(method, column, text, attempt, &mut dice);
            if let Some(max) = column.max {
                if last.chars().count() > max {
                    last = last.chars().take(max).collect();
                }
                last.truncate(last.trim_end().len());
            }
            // La vraie valeur, tirée par hasard : un autre essai.
            if last == text && attempt < RETRIES {
                continue;
            }
            let Some(domain) = domain else { break };
            match self.taken.entry(domain).or_default().entry(last.clone()) {
                std::collections::hash_map::Entry::Occupied(e) if *e.get() == own => break,
                std::collections::hash_map::Entry::Occupied(_) => continue,
                std::collections::hash_map::Entry::Vacant(e) => {
                    e.insert(own);
                    break;
                }
            }
        }
        Value::Text(last)
    }
}

/// Suite pseudo-aléatoire (SplitMix64) tirée de l'empreinte.
struct Dice(u64);

impl Dice {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        z ^ (z >> 31)
    }

    /// Nombre de `0` à `n - 1`.
    fn below(&mut self, n: u64) -> u64 {
        self.next() % n.max(1)
    }

    fn pick<'a>(&mut self, list: &[&'a str]) -> &'a str {
        list[self.below(list.len() as u64) as usize]
    }

    fn digit(&mut self) -> char {
        char::from(b'0' + self.below(10) as u8)
    }

    fn of(&mut self, alphabet: &[u8], length: usize) -> String {
        (0..length)
            .map(|_| char::from(alphabet[self.below(alphabet.len() as u64) as usize]))
            .collect()
    }
}

const LOWER: &[u8] = b"abcdefghijklmnopqrstuvwxyz";
const UPPER: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const HEX: &[u8] = b"0123456789abcdef";
const ALPHANUMERIC: &[u8] = b"abcdefghijklmnopqrstuvwxyz0123456789";

const FIRST_NAMES: &[&str] = &[
    "Adele", "Agathe", "Alexis", "Alice", "Ana", "Anton", "Aurora", "Bastien", "Bella", "Camille",
    "Carla", "Cedric", "Charlie", "Clara", "Damien", "Daniel", "Dora", "Elena", "Eliott", "Emma",
    "Ethan", "Eva", "Fanny", "Felix", "Filip", "Gabriel", "Gaspard", "Grace", "Hana", "Hector",
    "Hugo", "Ines", "Iris", "Ivan", "Jade", "Jana", "Jonas", "Jules", "Karim", "Katia", "Lana",
    "Lea", "Leon", "Louise", "Lucas", "Luna", "Maja", "Marco", "Margot", "Marko", "Mathis", "Mila",
    "Milan", "Nadia", "Nikola", "Nina", "Noah", "Nora", "Olivia", "Oscar", "Paul", "Petra",
    "Quentin", "Rachel", "Remi", "Robin", "Rosa", "Sacha", "Samuel", "Sara", "Sofia", "Stefan",
    "Tara", "Theo", "Tom", "Valentin", "Vera", "Victor", "Yanis", "Zoe",
];

const LAST_NAMES: &[&str] = &[
    "Adler",
    "Andric",
    "Arnaud",
    "Bailey",
    "Barbier",
    "Beck",
    "Belmont",
    "Bertin",
    "Blanchard",
    "Brennan",
    "Carlier",
    "Carter",
    "Chevalier",
    "Colin",
    "Cooper",
    "Costa",
    "Delmas",
    "Dumont",
    "Durand",
    "Ellis",
    "Evrard",
    "Fabre",
    "Fischer",
    "Fleury",
    "Foster",
    "Garnier",
    "Gibson",
    "Girard",
    "Hansen",
    "Harper",
    "Hubert",
    "Ilic",
    "Jacquet",
    "Jansen",
    "Jovanovic",
    "Keller",
    "Kovac",
    "Lacroix",
    "Lambert",
    "Larsen",
    "Leclerc",
    "Lefort",
    "Lindberg",
    "Lopez",
    "Marchand",
    "Markovic",
    "Mercier",
    "Meyer",
    "Monnier",
    "Moreau",
    "Morgan",
    "Murphy",
    "Nikolic",
    "Novak",
    "Olsen",
    "Parker",
    "Pavlovic",
    "Perrin",
    "Petit",
    "Popovic",
    "Prevost",
    "Reed",
    "Renard",
    "Ricci",
    "Roussel",
    "Sanders",
    "Santos",
    "Schmidt",
    "Simic",
    "Stone",
    "Tessier",
    "Turner",
    "Vasseur",
    "Vidal",
    "Walker",
    "Weber",
    "Winter",
    "Wood",
    "Young",
    "Zimmer",
];

const CITIES: &[&str] = &[
    "Annecy", "Arles", "Auxerre", "Avignon", "Bath", "Bayonne", "Beauvais", "Bergen", "Besancon",
    "Bologna", "Bruges", "Cahors", "Chester", "Colmar", "Dijon", "Exeter", "Gap", "Ghent", "Graz",
    "Kotor", "Laval", "Leeds", "Lille", "Linz", "Lugano", "Mostar", "Nantes", "Nevers", "Nis",
    "Novi Sad", "Oxford", "Parma", "Pau", "Poitiers", "Porto", "Quimper", "Reims", "Rodez",
    "Rouen", "Saumur", "Siena", "Split", "Subotica", "Toledo", "Tours", "Troyes", "Uppsala",
    "Utrecht", "Vannes", "York",
];

const STREETS: &[&str] = &[
    "allee des Tilleuls",
    "avenue des Acacias",
    "avenue du Lac",
    "boulevard des Arts",
    "chemin des Vignes",
    "chemin du Moulin",
    "impasse des Cerisiers",
    "place du Marche",
    "quai des Brumes",
    "route de la Foret",
    "rue de la Fontaine",
    "rue des Lilas",
    "rue des Peupliers",
    "rue du Verger",
    "rue du Port",
    "square des Roses",
    "Birch Lane",
    "Bridge Street",
    "Cedar Avenue",
    "Church Road",
    "Garden Close",
    "Hill Street",
    "Lake View",
    "Maple Street",
    "Meadow Lane",
    "Mill Road",
    "Oak Avenue",
    "Park Row",
    "River Street",
    "Station Road",
];

const COMPANY_NAMES: &[&str] = &[
    "Altair", "Amarante", "Aurore", "Boreal", "Calypso", "Cobalt", "Delta", "Equinoxe", "Fjord",
    "Galene", "Helios", "Horizon", "Indigo", "Jasmin", "Kestrel", "Lumen", "Magellan", "Meridian",
    "Nova", "Orion", "Pegase", "Quartz", "Riviera", "Sequoia", "Sirius", "Tempo", "Topaze", "Vega",
    "Zephyr", "Zenith",
];

const COMPANY_KINDS: &[&str] = &[
    "Conseil",
    "Consulting",
    "Distribution",
    "Energie",
    "Group",
    "Industries",
    "Labs",
    "Logistics",
    "Mobility",
    "Partners",
    "Services",
    "Software",
    "Solutions",
    "Studio",
    "Systems",
    "Trading",
];

const WORDS: &[&str] = &[
    "lorem",
    "ipsum",
    "dolor",
    "sit",
    "amet",
    "consectetur",
    "adipiscing",
    "elit",
    "sed",
    "do",
    "eiusmod",
    "tempor",
    "incididunt",
    "ut",
    "labore",
    "et",
    "dolore",
    "magna",
    "aliqua",
    "enim",
    "ad",
    "minim",
    "veniam",
    "quis",
    "nostrud",
    "exercitation",
    "ullamco",
    "laboris",
    "nisi",
    "aliquip",
    "ex",
    "ea",
    "commodo",
    "consequat",
];

/// Tentatives après lesquelles un domaine unique (nom, ville) reçoit un numéro : les listes sont
/// courtes.
const NUMBERED: u32 = 40;

fn invent(
    method: FakeMethod,
    column: &FakeColumn,
    text: &str,
    attempt: u32,
    dice: &mut Dice,
) -> String {
    let named = |name: String, dice: &mut Dice| {
        let name = if attempt >= NUMBERED {
            format!("{name} {}", 2 + dice.below(99_998))
        } else {
            name
        };
        // Écrit tout en majuscules dans la base : le remplacement aussi.
        let capitals = text.chars().any(|c| c.is_uppercase())
            && !text.chars().any(|c| c.is_lowercase())
            && text.chars().filter(|c| c.is_alphabetic()).count() > 1;
        if capitals {
            name.to_uppercase()
        } else {
            name
        }
    };
    match method {
        FakeMethod::FirstName => named(dice.pick(FIRST_NAMES).into(), dice),
        FakeMethod::LastName => named(dice.pick(LAST_NAMES).into(), dice),
        FakeMethod::FullName => {
            let name = format!("{} {}", dice.pick(FIRST_NAMES), dice.pick(LAST_NAMES));
            named(name, dice)
        }
        FakeMethod::Company => {
            let name = format!("{} {}", dice.pick(COMPANY_NAMES), dice.pick(COMPANY_KINDS));
            named(name, dice)
        }
        FakeMethod::City => named(dice.pick(CITIES).into(), dice),
        FakeMethod::Address => {
            let street = format!("{} {}", 1 + dice.below(180), dice.pick(STREETS));
            named(street, dice)
        }
        FakeMethod::Email => email(column.max, dice),
        FakeMethod::Phone => phone(text, dice),
        FakeMethod::Iban => iban(text, dice),
        FakeMethod::Card => card(text, dice),
        FakeMethod::Shape if column.kind == CopyKind::Number => number(text, attempt, dice),
        FakeMethod::Shape => shape(text, dice),
        FakeMethod::Random => {
            let length = text.chars().count();
            let hex = text.chars().all(|c| c.is_ascii_hexdigit());
            dice.of(if hex { HEX } else { ALPHANUMERIC }, length)
        }
        FakeMethod::Text => filler(text.chars().count().min(MAX_TEXT), dice),
        FakeMethod::BirthDate => dated(text, dice, |_, dice| {
            // 1940-01-01 à 2004-12-31.
            NaiveDate::from_ymd_opt(1940, 1, 1)
                .map(|d| d + Duration::days(dice.below(23_742) as i64))
        }),
        FakeMethod::Date => dated(text, dice, |day, dice| {
            NaiveDate::from_yo_opt(day.year(), 1 + dice.below(365) as u32)
        }),
        FakeMethod::Empty => String::new(),
    }
}

/// Domaines réservés aux exemples (RFC 2606) : aucun message ne partira vers quelqu'un.
fn email(max: Option<usize>, dice: &mut Dice) -> String {
    let max = max.unwrap_or(usize::MAX);
    let host = dice.pick(&["example.com", "example.net", "example.org"]);
    let id = dice.of(ALPHANUMERIC, 6);
    let full = format!(
        "{}.{}.{id}@{host}",
        dice.pick(FIRST_NAMES).to_lowercase(),
        dice.pick(LAST_NAMES).to_lowercase()
    );
    if full.len() <= max {
        full
    } else if max >= host.len() + 4 {
        let room = (max - host.len() - 1).min(10);
        format!("{}@{host}", dice.of(ALPHANUMERIC, room))
    } else {
        dice.of(ALPHANUMERIC, max.min(6))
    }
}

/// Même écriture ; l'indicatif international (deux chiffres) ou le premier chiffre est gardé.
fn phone(text: &str, dice: &mut Dice) -> String {
    let kept = if text.trim_start().starts_with('+') {
        2
    } else {
        1
    };
    let mut seen = 0;
    text.chars()
        .map(|c| {
            if !c.is_ascii_digit() {
                return if c.is_ascii() { c } else { ' ' };
            }
            seen += 1;
            if seen <= kept {
                c
            } else {
                dice.digit()
            }
        })
        .collect()
}

/// Groupes de quatre caractères si l'original en avait.
fn grouped(compact: &str, text: &str) -> String {
    let Some(separator) = text.trim().chars().find(|c| !c.is_ascii_alphanumeric()) else {
        return compact.to_string();
    };
    let chars: Vec<char> = compact.chars().collect();
    let separator = if separator == '-' { "-" } else { " " };
    chars
        .chunks(4)
        .map(|c| c.iter().collect::<String>())
        .collect::<Vec<_>>()
        .join(separator)
}

fn iban(text: &str, dice: &mut Dice) -> String {
    let compact: String = text.chars().filter(char::is_ascii_alphanumeric).collect();
    let known = compact.len() >= 15 && compact[..2].chars().all(|c| c.is_ascii_uppercase());
    let model = if known {
        compact
    } else {
        "FR7612345678901234567890123".to_string()
    };
    let account = shape(&model[4..], dice);
    // Clé : 98 moins le reste par 97 de `compte + pays + 00`, lettres valant 10 à 35.
    let rest = format!("{account}{}00", &model[..2])
        .chars()
        .filter_map(|c| c.to_digit(36))
        .fold(0u32, |r, d| (r * if d > 9 { 100 } else { 10 } + d) % 97);
    grouped(&format!("{}{:02}{account}", &model[..2], 98 - rest), text)
}

fn card(text: &str, dice: &mut Dice) -> String {
    let count = text.chars().filter(char::is_ascii_digit).count();
    let count = if (13..=19).contains(&count) {
        count
    } else {
        16
    };
    let mut digits: String = "4".into();
    while digits.len() < count - 1 {
        digits.push(dice.digit());
    }
    for last in '0'..='9' {
        let candidate = format!("{digits}{last}");
        if crate::masking::luhn(&candidate) {
            return grouped(&candidate, text);
        }
    }
    digits
}

/// Chiffre pour chiffre, lettre pour lettre (casse gardée), le reste tel quel.
fn shape(text: &str, dice: &mut Dice) -> String {
    text.chars()
        .map(|c| match c {
            '0'..='9' => dice.digit(),
            c if c.is_uppercase() => dice.of(UPPER, 1).remove(0),
            c if c.is_alphabetic() => dice.of(LOWER, 1).remove(0),
            c if c.is_ascii() => c,
            _ => '-',
        })
        .collect()
}

/// Nombre entre la moitié et la totalité de l'original, mêmes décimales et même signe : jamais
/// plus grand, donc toujours accepté par la colonne. Un domaine unique trop serré (petits
/// entiers) élargit la plage.
fn number(text: &str, attempt: u32, dice: &mut Dice) -> String {
    let (sign, digits) = match text.strip_prefix('-') {
        Some(rest) => ("-", rest),
        None => ("", text),
    };
    let (whole, decimals) = digits.split_once('.').unwrap_or((digits, ""));
    let scaled = format!("{whole}{decimals}");
    let Some(value) = scaled
        .parse::<u128>()
        .ok()
        .filter(|_| scaled.len() <= 30 && scaled.bytes().all(|b| b.is_ascii_digit()))
    else {
        // Écriture avec exposant : un facteur au hasard.
        return match text.parse::<f64>() {
            Ok(f) if f.is_finite() => (f * (0.5 + dice.below(500) as f64 / 1000.0)).to_string(),
            _ => text.to_string(),
        };
    };
    let draw = |low: u128, high: u128, dice: &mut Dice| {
        let span = high.saturating_sub(low) + 1;
        low + (((dice.next() as u128) << 64) | dice.next() as u128) % span
    };
    let made = if attempt >= NUMBERED {
        draw(1, value.max(2_000_000_000), dice)
    } else {
        draw(value.div_ceil(2), value, dice)
    };
    let width = decimals.len() + 1;
    let made = format!("{made:0>width$}");
    let (whole, decimals) = made.split_at(made.len() - decimals.len());
    if decimals.is_empty() {
        format!("{sign}{whole}")
    } else {
        format!("{sign}{whole}.{decimals}")
    }
}

/// Faux latin d'au plus `length` caractères.
fn filler(length: usize, dice: &mut Dice) -> String {
    let mut out = String::new();
    let mut sentence = 0;
    while out.len() < length {
        let word = dice.pick(WORDS);
        if out.is_empty() || sentence == 0 {
            if !out.is_empty() {
                out.push_str(". ");
            }
            out.push_str(&word[..1].to_uppercase());
            out.push_str(&word[1..]);
            sentence = 5 + dice.below(8);
        } else {
            out.push(' ');
            out.push_str(word);
            sentence -= 1;
        }
    }
    out.truncate(length);
    out.truncate(out.trim_end_matches([' ', '.']).len().max(1));
    out
}

/// Date réécrite comme l'original : ISO (heure et décalage gardés en forme) ou
/// `jj/mm/aaaa` d'une colonne de texte ; autre chose : même forme.
fn dated(
    text: &str,
    dice: &mut Dice,
    choose: impl Fn(NaiveDate, &mut Dice) -> Option<NaiveDate>,
) -> String {
    let text = text.trim();
    let iso = text
        .get(..10)
        .and_then(|d| NaiveDate::parse_from_str(d, "%Y-%m-%d").ok());
    if let Some(day) = iso {
        let Some(new) = choose(day, dice) else {
            return shape(text, dice);
        };
        let rest = &text[10..];
        // Minuit : une date sans heure, à garder ainsi.
        let midnight = rest
            .trim_start_matches(['T', ' '])
            .get(..5)
            .is_none_or(|t| t == "00:00");
        if midnight {
            return format!("{}{rest}", new.format("%Y-%m-%d"));
        }
        let mut position = 0;
        let clock: String = rest
            .chars()
            .map(|c| {
                if !c.is_ascii_digit() || position < 0 {
                    // Décalage horaire : gardé tel quel.
                    if matches!(c, '+' | '-') {
                        position = -1;
                    }
                    return c;
                }
                position += 1;
                match position {
                    // Dizaines d'heures, puis de minutes et de secondes.
                    1 => char::from(b'0' + dice.below(2) as u8),
                    3 | 5 => char::from(b'0' + dice.below(6) as u8),
                    _ => dice.digit(),
                }
            })
            .collect();
        return format!("{}{clock}", new.format("%Y-%m-%d"));
    }
    for (separator, format) in [("/", "%d/%m/%Y"), (".", "%d.%m.%Y"), ("-", "%d-%m-%Y")] {
        if text.contains(separator) {
            if let Ok(day) = NaiveDate::parse_from_str(text, format) {
                if let Some(new) = choose(day, dice) {
                    return new.format(format).to_string();
                }
            }
        }
    }
    shape(text, dice)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn column(kind: CopyKind) -> FakeColumn {
        FakeColumn {
            method: None,
            kind,
            max: None,
            unique: false,
            domain: None,
            neutral: None,
        }
    }

    fn text(value: &Value) -> String {
        value.as_text().unwrap()
    }

    fn fake(a: &mut Anonymizer, method: FakeMethod, value: &str) -> String {
        text(&a.replace(&column(CopyKind::Text), method, &Value::Text(value.into())))
    }

    const TEXTS: &[FakeMethod] = &[
        FakeMethod::FirstName,
        FakeMethod::LastName,
        FakeMethod::FullName,
        FakeMethod::Company,
        FakeMethod::Email,
        FakeMethod::Phone,
        FakeMethod::Address,
        FakeMethod::City,
        FakeMethod::Iban,
        FakeMethod::Card,
        FakeMethod::Shape,
        FakeMethod::Random,
        FakeMethod::Text,
    ];

    #[test]
    fn stable_dans_une_extraction_et_pas_d_une_autre() {
        let mut a = Anonymizer::new().unwrap();
        let mut b = Anonymizer::new().unwrap();
        let mut differences = 0;
        for method in TEXTS {
            let first = fake(&mut a, *method, "Ref 12345 abc");
            assert_eq!(first, fake(&mut a, *method, "Ref 12345 abc"), "{method:?}");
            assert_eq!(
                first,
                fake(&mut a, *method, "Ref 12345 abc   "),
                "{method:?}"
            );
            assert_ne!(first, "Ref 12345 abc");
            assert!(first.is_ascii());
            differences += usize::from(first != fake(&mut b, *method, "Ref 12345 abc"));
        }
        assert!(differences >= TEXTS.len() - 2, "{differences}");
    }

    #[test]
    fn jamais_la_vraie_valeur() {
        let mut a = Anonymizer::new().unwrap();
        for name in FIRST_NAMES {
            assert_ne!(fake(&mut a, FakeMethod::FirstName, name), *name);
        }
        for city in CITIES {
            assert_ne!(fake(&mut a, FakeMethod::City, city), *city);
        }
    }

    #[test]
    fn formes_plausibles() {
        let mut a = Anonymizer::new().unwrap();
        let mail = fake(&mut a, FakeMethod::Email, "alice@exemple.fr");
        assert!(mail.contains("@example."), "{mail}");
        let phone = fake(&mut a, FakeMethod::Phone, "+33 6 12 34 56 78");
        assert!(phone.starts_with("+33 ") && phone.len() == 17, "{phone}");
        let phone = fake(&mut a, FakeMethod::Phone, "06.12.34.56.78");
        assert!(phone.starts_with('0') && phone.matches('.').count() == 4);
        let card = fake(&mut a, FakeMethod::Card, "4970 1012 3456 7890");
        assert!(crate::masking::luhn(&card) && card.len() == 19, "{card}");
        assert_eq!(
            fake(&mut a, FakeMethod::FullName, "MARIE CURIE").to_uppercase(),
            fake(&mut a, FakeMethod::FullName, "MARIE CURIE")
        );
        let shape = fake(&mut a, FakeMethod::Shape, "AB-12.x");
        let b = shape.as_bytes();
        assert!(b[0].is_ascii_uppercase() && b[2] == b'-' && b[3].is_ascii_digit());
        assert!(b[6].is_ascii_lowercase());
        assert_eq!(fake(&mut a, FakeMethod::Random, "deadbeef01").len(), 10);
        let note = fake(&mut a, FakeMethod::Text, &"client mécontent ".repeat(20));
        assert!((250..=340).contains(&note.len()), "{}", note.len());
        assert!(!note.contains("client"));
    }

    #[test]
    fn iban_valide() {
        let mut a = Anonymizer::new().unwrap();
        for original in [
            "FR76 3000 6000 0112 3456 7890 189",
            "DE89370400440532013000",
            "GB29 NWBK 6016 1331 9268 19",
            "inconnu",
        ] {
            let made = fake(&mut a, FakeMethod::Iban, original);
            let compact: String = made.chars().filter(|c| *c != ' ').collect();
            if original != "inconnu" {
                assert_eq!(made.len(), original.len());
                assert_eq!(made[..2], original[..2]);
            }
            let rest = format!("{}{}", &compact[4..], &compact[..4])
                .chars()
                .map(|c| c.to_digit(36).unwrap())
                .fold(0u32, |r, d| (r * if d > 9 { 100 } else { 10 } + d) % 97);
            assert_eq!(rest, 1, "{made}");
        }
    }

    #[test]
    fn nombres() {
        let mut a = Anonymizer::new().unwrap();
        let number = column(CopyKind::Number);
        let mut make = |v: Value| text(&a.replace(&number, FakeMethod::Shape, &v));
        for value in [2i64, 10, 1000, 32_767, i64::MAX] {
            let made: i64 = make(Value::Int(value)).parse().unwrap();
            assert!(made >= value / 2 && made < value, "{value} -> {made}");
        }
        let made = make(Value::Text("-1250.50".into()));
        assert!(
            made.starts_with('-') && made.split('.').nth(1).unwrap().len() == 2,
            "{made}"
        );
        let made = make(Value::Text("0.05".into()));
        assert!(made.starts_with("0.0"), "{made}");
        assert!(make(Value::Float(1e300)).parse::<f64>().unwrap() < 1e300);
    }

    #[test]
    fn dates() {
        let mut a = Anonymizer::new().unwrap();
        let date = column(CopyKind::Date);
        let mut make = |m, v: &str| text(&a.replace(&date, m, &Value::Text(v.into())));
        assert!(make(FakeMethod::Date, "1984-02-29").starts_with("1984-"));
        let made = make(FakeMethod::Date, "2024-05-06 10:20:30.5+02:00");
        assert!(
            made.starts_with("2024-") && made.ends_with("+02:00"),
            "{made}"
        );
        assert!(chrono::DateTime::parse_from_str(&made, "%Y-%m-%d %H:%M:%S%.f%:z").is_ok());
        assert!(make(FakeMethod::Date, "2024-05-06 00:00:00").ends_with(" 00:00:00"));
        let birth = make(FakeMethod::BirthDate, "2015-01-01");
        let year: i32 = birth[..4].parse().unwrap();
        assert!((1940..=2004).contains(&year));
        // Texte d'une base SQLite.
        let made = fake(&mut a, FakeMethod::BirthDate, "31/12/1980");
        assert!(
            NaiveDate::parse_from_str(&made, "%d/%m/%Y").is_ok(),
            "{made}"
        );
    }

    #[test]
    fn uniques_et_longueur() {
        let mut a = Anonymizer::new().unwrap();
        for (method, max) in [
            (FakeMethod::FirstName, 20),
            (FakeMethod::Email, 14),
            (FakeMethod::Shape, 4),
            (FakeMethod::City, 30),
        ] {
            let unique = FakeColumn {
                max: Some(max),
                unique: true,
                domain: Some(method as usize),
                ..column(CopyKind::Text)
            };
            let mut seen = std::collections::HashSet::new();
            let mut first = Vec::new();
            for i in 0..1500 {
                let made = text(&a.replace(&unique, method, &Value::Text(format!("{i:04}"))));
                assert!(
                    made.len() <= max && seen.insert(made.clone()),
                    "{method:?} {made}"
                );
                first.push(made);
            }
            // La même valeur retrouve son remplacement, dans une autre colonne du domaine.
            for i in [0usize, 700, 1499] {
                let again = a.replace(&unique, method, &Value::Text(format!("{i:04}")));
                assert_eq!(text(&again), first[i]);
            }
        }
        // Petits entiers uniques : la plage s'élargit.
        let key = FakeColumn {
            unique: true,
            domain: Some(99),
            ..column(CopyKind::Number)
        };
        let made: std::collections::HashSet<String> = (1..=1000)
            .map(|i| text(&a.replace(&key, FakeMethod::Shape, &Value::Int(i))))
            .collect();
        assert_eq!(made.len(), 1000);
    }

    #[test]
    fn valeur_neutre() {
        let mut a = Anonymizer::new().unwrap();
        let mut c = column(CopyKind::Binary);
        let bytes = Value::Bytes(vec![1, 2]);
        assert_eq!(a.replace(&c, FakeMethod::Shape, &bytes), Value::Null);
        c.neutral = Some("-".into());
        assert_eq!(
            a.replace(&c, FakeMethod::Empty, &bytes),
            Value::Text("-".into())
        );
        assert_eq!(a.replace(&c, FakeMethod::Empty, &Value::Null), Value::Null);
    }
}
