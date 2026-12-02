//! Raccourcis de lancement : Jump List de la barre des tâches (Windows) et menu du Dock
//! (macOS). L'interface envoie les entrées déjà traduites (tâches, connexions épinglées et
//! récentes, `set_launcher`) ; le moteur les inscrit auprès du système.
//!
//! Windows lance un second processus avec l'argument de l'entrée (`--launch=…`) : l'instance
//! unique le transmet à la fenêtre ouverte (évènement `datanuki://launch`), ou, au premier lancement,
//! l'action attend que l'interface la demande (`take_launch`). Sur macOS, un clic dans le menu
//! du Dock émet directement le même évènement. Ailleurs (Linux, iPad), rien n'est inscrit.

use std::sync::Mutex;

use serde::{Deserialize, Serialize};
#[cfg(desktop)]
use tauri::{AppHandle, Emitter};

/// Ce que fait une entrée. Sérialisée `{ "kind": "connect", "id": "…" }`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum LaunchAction {
    /// Feuille SQL sans connexion (onglet « Fichiers »).
    NewSheet,
    /// Sélecteur de fichiers .sql.
    OpenFile,
    /// Fenêtre « Nouvelle connexion ».
    NewConnection,
    /// Onglet d'une connexion enregistrée.
    Connect { id: String },
}

/// Évènement reçu par l'interface (`lib/launcherActions.ts`).
pub const LAUNCH_EVENT: &str = "datanuki://launch";

const PREFIX: &str = "--launch=";
const CONNECT: &str = "connect:";

/// Identifiant de connexion accepté sur la ligne de commande : lettres, chiffres, `-`, `_`,
/// `.` (UUID, identifiants des imports) ; rien à échapper dans les arguments d'un raccourci.
fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 128
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
}

impl LaunchAction {
    /// Argument de ligne de commande de l'entrée ; `None` pour un identifiant refusé.
    pub fn argument(&self) -> Option<String> {
        let value = match self {
            Self::NewSheet => "new-sheet".to_owned(),
            Self::OpenFile => "open-file".to_owned(),
            Self::NewConnection => "new-connection".to_owned(),
            Self::Connect { id } if valid_id(id) => format!("{CONNECT}{id}"),
            Self::Connect { .. } => return None,
        };
        Some(format!("{PREFIX}{value}"))
    }

    /// Action d'un argument (`--launch=…`), ou `None`.
    pub fn parse(argument: &str) -> Option<Self> {
        let value = argument.strip_prefix(PREFIX)?;
        match value {
            "new-sheet" => Some(Self::NewSheet),
            "open-file" => Some(Self::OpenFile),
            "new-connection" => Some(Self::NewConnection),
            _ => {
                let id = value.strip_prefix(CONNECT)?;
                valid_id(id).then(|| Self::Connect { id: id.to_owned() })
            }
        }
    }

    /// Première action trouvée dans les arguments d'un lancement (le programme compris).
    pub fn from_args<I, S>(args: I) -> Option<Self>
    where
        I: IntoIterator<Item = S>,
        S: AsRef<str>,
    {
        args.into_iter().find_map(|a| Self::parse(a.as_ref()))
    }
}

/// Une entrée : action, titre affiché, info-bulle (Windows).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchItem {
    pub action: LaunchAction,
    pub title: String,
    #[serde(default)]
    pub hint: Option<String>,
}

/// Groupe d'entrées sous un titre (« Connexions épinglées », « Connexions récentes »).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchGroup {
    pub title: String,
    pub items: Vec<LaunchItem>,
}

/// Contenu complet : tâches (section « Tâches » de Windows, bas du menu du Dock) et groupes.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Launcher {
    pub tasks: Vec<LaunchItem>,
    pub groups: Vec<LaunchGroup>,
}

/// Bornes : Windows n'affiche qu'une dizaine d'entrées par défaut, un titre reste court.
const MAX_ITEMS: usize = 12;
const MAX_TITLE: usize = 80;
const MAX_HINT: usize = 260;

fn clip(text: &str, max: usize) -> String {
    let text = text.trim();
    if text.chars().count() <= max {
        return text.to_owned();
    }
    let mut out: String = text.chars().take(max - 1).collect();
    out.push('…');
    out
}

fn clean_item(item: &LaunchItem) -> Option<LaunchItem> {
    item.action.argument()?;
    let title = clip(&item.title, MAX_TITLE);
    if title.is_empty() {
        return None;
    }
    Some(LaunchItem {
        action: item.action.clone(),
        title,
        hint: item
            .hint
            .as_deref()
            .map(|h| clip(h, MAX_HINT))
            .filter(|h| !h.is_empty()),
    })
}

impl Launcher {
    /// Entrées valides seulement (identifiant accepté, titre non vide), bornées ; groupes
    /// vides retirés.
    pub fn cleaned(&self) -> Self {
        let items = |list: &[LaunchItem]| -> Vec<LaunchItem> {
            list.iter().filter_map(clean_item).take(MAX_ITEMS).collect()
        };
        Self {
            tasks: items(&self.tasks),
            groups: self
                .groups
                .iter()
                .map(|g| LaunchGroup {
                    title: clip(&g.title, MAX_TITLE),
                    items: items(&g.items),
                })
                .filter(|g| !g.items.is_empty() && !g.title.is_empty())
                .collect(),
        }
    }
}

/// Action du premier lancement (arguments du processus), rendue une fois à l'interface.
#[derive(Default)]
pub struct PendingLaunch(Mutex<Option<LaunchAction>>);

impl PendingLaunch {
    /// Lue dans les arguments du processus (`args_os` : un argument mal encodé est ignoré).
    pub fn from_process() -> Self {
        let args = std::env::args_os().map(|a| a.to_string_lossy().into_owned());
        Self(Mutex::new(LaunchAction::from_args(args)))
    }

    pub fn take(&self) -> Option<LaunchAction> {
        self.0.lock().ok()?.take()
    }
}

/// Action reçue alors que la fenêtre est ouverte (second lancement, menu du Dock) :
/// évènement `datanuki://launch` pour l'interface.
#[cfg(desktop)]
pub fn deliver(app: &AppHandle, action: LaunchAction) {
    if let Err(error) = app.emit(LAUNCH_EVENT, action) {
        log::warn!("Action de lancement non transmise : {error}");
    }
}

/// Inscrit les entrées auprès du système (Jump List, menu du Dock) ; ailleurs, rien.
pub fn apply(launcher: &Launcher) {
    #[cfg(windows)]
    if let Err(error) = crate::jumplist::apply(launcher) {
        log::warn!("Jump List non mise à jour : {error}");
    }
    #[cfg(target_os = "macos")]
    crate::dock::set(launcher);
    #[cfg(not(any(windows, target_os = "macos")))]
    let _ = launcher;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn arguments_aller_retour() {
        for action in [
            LaunchAction::NewSheet,
            LaunchAction::OpenFile,
            LaunchAction::NewConnection,
            LaunchAction::Connect {
                id: "3f2a9c1e-0b7d-4c1e-9a55-6d1f0e2b8c41".into(),
            },
        ] {
            let arg = action.argument().unwrap();
            assert_eq!(LaunchAction::parse(&arg), Some(action));
        }
        assert_eq!(
            LaunchAction::NewSheet.argument().as_deref(),
            Some("--launch=new-sheet")
        );
    }

    #[test]
    fn identifiants_refuses() {
        for id in ["", "a b", "a\"b", "../x", "a;b", &"x".repeat(129)] {
            let action = LaunchAction::Connect { id: id.to_owned() };
            assert_eq!(action.argument(), None, "{id}");
            assert_eq!(LaunchAction::parse(&format!("--launch=connect:{id}")), None);
        }
        assert_eq!(LaunchAction::parse("--launch=format-c"), None);
        assert_eq!(LaunchAction::parse("new-sheet"), None);
    }

    #[test]
    fn premiere_action_des_arguments() {
        let args = [
            "Datanuki.exe",
            "--verbose",
            "--launch=connect:demo-pg",
            "--launch=new-sheet",
        ];
        assert_eq!(
            LaunchAction::from_args(args),
            Some(LaunchAction::Connect {
                id: "demo-pg".into()
            })
        );
        assert_eq!(LaunchAction::from_args(["Datanuki.exe"]), None);
    }

    #[test]
    fn serialisation_pour_l_interface() {
        let json = serde_json::to_string(&LaunchAction::Connect { id: "a".into() }).unwrap();
        assert_eq!(json, r#"{"kind":"connect","id":"a"}"#);
        let json = serde_json::to_string(&LaunchAction::NewSheet).unwrap();
        assert_eq!(json, r#"{"kind":"new-sheet"}"#);
    }

    #[test]
    fn contenu_nettoye() {
        let item = |id: &str, title: &str| LaunchItem {
            action: LaunchAction::Connect { id: id.into() },
            title: title.into(),
            hint: Some("  ".into()),
        };
        let launcher = Launcher {
            tasks: vec![LaunchItem {
                action: LaunchAction::NewSheet,
                title: "Nouvelle feuille".into(),
                hint: None,
            }],
            groups: vec![
                LaunchGroup {
                    title: "Épinglées".into(),
                    items: vec![item("a", "Prod"), item("b c", "Refusée"), item("d", "  ")],
                },
                LaunchGroup {
                    title: "Récentes".into(),
                    items: (0..20)
                        .map(|i| item(&format!("r{i}"), &"x".repeat(100)))
                        .collect(),
                },
                LaunchGroup {
                    title: "Vide".into(),
                    items: vec![],
                },
            ],
        }
        .cleaned();
        assert_eq!(launcher.tasks.len(), 1);
        assert_eq!(launcher.groups.len(), 2);
        assert_eq!(launcher.groups[0].items.len(), 1);
        assert_eq!(launcher.groups[0].items[0].hint, None);
        assert_eq!(launcher.groups[1].items.len(), MAX_ITEMS);
        assert_eq!(launcher.groups[1].items[0].title.chars().count(), MAX_TITLE);
    }
}
