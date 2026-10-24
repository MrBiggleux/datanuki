//! Diagrammes : tables et vues d'une connexion placées sur un plan, avec leurs relations ;
//! rangés dans `diagrams.json` (dossier de configuration de l'application).

use datanuki_core::types::ObjectKind;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DiagramNode {
    pub schema: String,
    pub name: String,
    /// Table ou vue.
    pub kind: ObjectKind,
    /// Position du coin supérieur gauche, en pixels du plan.
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Diagram {
    /// Vide à la première sauvegarde : un identifiant est attribué.
    #[serde(default)]
    pub id: String,
    pub connection_id: String,
    pub name: String,
    #[serde(default)]
    pub nodes: Vec<DiagramNode>,
    /// Modèle Entity Framework (.edmx) attaché, mis à jour depuis le diagramme.
    #[serde(default)]
    pub edmx: Option<String>,
    /// Diagramme du concepteur de Visual Studio dans cet EDMX (sous-diagramme) : celui que
    /// le diagramme reflète.
    #[serde(default)]
    pub edmx_diagram: Option<String>,
    #[serde(default)]
    pub created_at: i64,
    #[serde(default)]
    pub updated_at: i64,
}

crate::store::record!(Diagram);

pub type DiagramStore = crate::store::RecordStore<Diagram>;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nodes_round_trip() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("diagrams.json");
        let store = DiagramStore::load(path.clone());
        let saved = store
            .save(Diagram {
                id: String::new(),
                connection_id: "pg".into(),
                name: "Ventes".into(),
                nodes: vec![DiagramNode {
                    schema: "public".into(),
                    name: "orders".into(),
                    kind: ObjectKind::Table,
                    x: 40.0,
                    y: 80.5,
                }],
                edmx: Some("/tmp/Ventes.edmx".into()),
                edmx_diagram: Some("Ventes".into()),
                created_at: 0,
                updated_at: 0,
            })
            .unwrap();
        let reloaded = DiagramStore::load(path);
        assert_eq!(reloaded.list(Some("pg")), vec![saved]);
    }
}
