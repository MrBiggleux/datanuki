//! Espace de travail : onglets ouverts et texte de leurs feuilles (enregistrées ou non),
//! gardés dans `workspace.json` (dossier de configuration de l'application) et rouverts au
//! démarrage. Le stockage local de la WebView, limité à quelques Mo et vidé avec ses données,
//! ne suffit pas : de gros scripts y étaient perdus sans un mot.

use std::path::PathBuf;
use std::sync::Mutex;

use datanuki_core::Error;

pub struct WorkspaceFile {
    path: PathBuf,
    /// Écritures l'une après l'autre (le texte arrive de l'interface toutes les 400 ms au plus).
    lock: Mutex<()>,
}

impl WorkspaceFile {
    pub fn new(path: PathBuf) -> Self {
        Self {
            path,
            lock: Mutex::new(()),
        }
    }

    /// Texte enregistré (JSON de l'interface), `None` au premier démarrage.
    pub fn load(&self) -> Option<String> {
        std::fs::read_to_string(&self.path).ok()
    }

    pub fn save(&self, text: &str) -> Result<(), Error> {
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(dir) = self.path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        // Écriture atomique : un fichier temporaire renommé, jamais un fichier à moitié écrit
        // (application arrêtée, coupure de courant).
        let tmp = self.path.with_extension("json.tmp");
        std::fs::write(&tmp, text)?;
        std::fs::rename(&tmp, &self.path)?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enregistre_et_relit() {
        let dir = tempfile::tempdir().unwrap();
        let file = WorkspaceFile::new(dir.path().join("sous-dossier").join("workspace.json"));
        assert_eq!(file.load(), None);
        file.save(r#"{"state":{"tabs":[]}}"#).unwrap();
        file.save(r#"{"state":{"tabs":[1]}}"#).unwrap();
        assert_eq!(file.load().as_deref(), Some(r#"{"state":{"tabs":[1]}}"#));
        assert!(!dir.path().join("sous-dossier/workspace.json.tmp").exists());
    }
}
