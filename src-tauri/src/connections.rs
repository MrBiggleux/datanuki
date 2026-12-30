//! Connexions enregistrées : paramètres dans `connections.json` (dossier de configuration de
//! l'application), mots de passe dans le trousseau du système.

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use datanuki_core::types::ConnectionConfig;
use datanuki_core::{err, Error};
use serde::{Deserialize, Serialize};

use crate::secrets::{password_key, ssh_key, SecretStore};

/// Connexion telle que l'interface la voit : paramètres, et présence d'un mot de passe
/// enregistré (jamais le mot de passe lui-même).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SavedConnection {
    #[serde(flatten)]
    pub config: ConnectionConfig,
    #[serde(default)]
    pub has_password: bool,
    /// Secret du tunnel SSH enregistré (mot de passe ou phrase de passe de la clé).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub has_ssh_secret: bool,
    /// D'où vient la connexion (partage reçu, collection d'équipe) ; tenue par le moteur : une
    /// modification dans l'interface la garde.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub origin: Option<Origin>,
}

/// Provenance d'une connexion : reconnue quand elle est reçue de nouveau, même renommée.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Origin {
    /// Identifiant de la connexion chez qui l'a partagée, repris par la collection d'équipe.
    pub id: String,
    /// Version prise dans la collection d'équipe, ou publiée (`Entry::updated_at`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub at: Option<i64>,
}

impl SavedConnection {
    /// Identifiant sous lequel la connexion voyage : celui d'origine, sinon le sien.
    pub fn shared_id(&self) -> &str {
        self.origin.as_ref().map_or(&self.config.id, |o| &o.id)
    }
}

/// Même serveur, même compte, même niveau de chiffrement : un secret enregistré pour l'une vaut
/// pour l'autre. Au moindre écart, il ne doit pas partir vers un autre serveur.
pub(crate) fn same_server(a: &ConnectionConfig, b: &ConnectionConfig) -> bool {
    a.provider == b.provider
        && a.host.trim().eq_ignore_ascii_case(b.host.trim())
        && a.port == b.port
        && a.file == b.file
        && a.raw_connection_string() == b.raw_connection_string()
        && a.username == b.username
        && a.ssl == b.ssl
        && a.entra == b.entra
        && a.client_id == b.client_id
        && same_tunnel(a, b)
}

fn same_tunnel(a: &ConnectionConfig, b: &ConnectionConfig) -> bool {
    match (&a.ssh, &b.ssh) {
        (None, None) => true,
        (Some(a), Some(b)) => {
            (&a.host, a.port, &a.username, a.auth) == (&b.host, b.port, &b.username, b.auth)
        }
        _ => false,
    }
}

/// Connexion du poste mise à jour par celle reçue : comment se connecter vient de la reçue ; le
/// rangement (nom, dossier, étiquettes, couleur, schémas affichés) reste celui du poste, et ses
/// protections (lecture seule, masquage, environnement signalé) ne sont jamais levées. Sans mot
/// de passe partagé, chacun a son compte : celui du poste est gardé.
fn updated(local: &ConnectionConfig, received: ConnectionConfig, shared: bool) -> ConnectionConfig {
    let keep_account = !shared && !local.username.trim().is_empty();
    let mut ssh = received.ssh;
    // La clé privée est un fichier du poste : son chemin n'a de sens qu'ici.
    if let (Some(ssh), Some(own)) = (ssh.as_mut(), &local.ssh) {
        ssh.key_file = own.key_file.clone().or(ssh.key_file.take());
    }
    ConnectionConfig {
        ssh,
        id: local.id.clone(),
        name: local.name.clone(),
        folder: local.folder.clone(),
        tags: local.tags.clone(),
        color: local.color.clone(),
        schema_filter: local.schema_filter.clone().or(received.schema_filter),
        username: if keep_account {
            local.username.clone()
        } else {
            received.username
        },
        read_only: local.read_only || received.read_only,
        masking: local.masking.clone().or(received.masking),
        environment: received.environment.or(local.environment),
        ..received
    }
}

pub struct ConnectionStore {
    path: PathBuf,
    secrets: Arc<dyn SecretStore>,
    list: Mutex<Vec<SavedConnection>>,
}

impl ConnectionStore {
    pub fn load(path: PathBuf, secrets: Arc<dyn SecretStore>) -> Self {
        let list = std::fs::read_to_string(&path)
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default();
        Self {
            path,
            secrets,
            list: Mutex::new(list),
        }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Vec<SavedConnection>> {
        self.list.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn persist(&self, list: &[SavedConnection]) -> Result<(), Error> {
        if let Some(dir) = self.path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let text = serde_json::to_string_pretty(list).map_err(|e| err!(Io).detail(e))?;
        // Écriture atomique : un fichier temporaire renommé, jamais un fichier à moitié écrit.
        let tmp = self.path.with_extension("json.tmp");
        std::fs::write(&tmp, text)?;
        std::fs::rename(&tmp, &self.path)?;
        Ok(())
    }

    pub fn list(&self) -> Vec<SavedConnection> {
        self.lock().clone()
    }

    /// Connexion enregistrée, avec le secret de son tunnel SSH lu du trousseau (gardé en
    /// mémoire par le moteur, jamais sérialisé : `SshTunnel::secret`).
    pub fn get(&self, id: &str) -> Result<SavedConnection, Error> {
        let mut saved = self
            .lock()
            .iter()
            .find(|c| c.config.id == id)
            .cloned()
            .ok_or_else(|| err!(SessionNotFound).subject(id))?;
        if let Some(ssh) = saved.config.ssh.as_mut() {
            // Trousseau illisible : comme sans secret (le serveur SSH le dira).
            ssh.secret = self.ssh_secret(id).ok().flatten();
        }
        Ok(saved)
    }

    /// Secret SSH enregistré d'une connexion.
    pub fn ssh_secret(&self, id: &str) -> Result<Option<String>, Error> {
        self.secrets.get(&ssh_key(id))
    }

    /// Secret SSH d'une connexion : `None` inchangé, vide : supprimé (aussi quand la connexion
    /// n'a plus de tunnel).
    pub fn set_ssh_secret(
        &self,
        id: &str,
        secret: Option<String>,
    ) -> Result<SavedConnection, Error> {
        let mut list = self.lock();
        let saved = list
            .iter_mut()
            .find(|c| c.config.id == id)
            .ok_or_else(|| err!(SessionNotFound).subject(id))?;
        let secret = if saved.config.ssh.is_none() {
            Some(String::new())
        } else {
            secret
        };
        match secret.as_deref() {
            Some("") => {
                self.secrets.delete(&ssh_key(id))?;
                saved.has_ssh_secret = false;
            }
            Some(value) => {
                self.secrets.set(&ssh_key(id), value)?;
                saved.has_ssh_secret = true;
            }
            None => {}
        }
        let result = saved.clone();
        self.persist(&list)?;
        Ok(result)
    }

    /// Ajoute ou remplace une connexion. `password` : `None` inchangé, vide : supprimé.
    pub fn save(
        &self,
        mut config: ConnectionConfig,
        password: Option<String>,
    ) -> Result<SavedConnection, Error> {
        if config.id.is_empty() {
            config.id = uuid::Uuid::new_v4().to_string();
        }
        let key = password_key(&config.id);
        match password.as_deref() {
            Some("") => self.secrets.delete(&key)?,
            Some(value) => self.secrets.set(&key, value)?,
            None => {}
        }
        let mut list = self.lock();
        let has_password = match password {
            Some(value) => !value.is_empty(),
            None => list
                .iter()
                .find(|c| c.config.id == config.id)
                .is_some_and(|c| c.has_password),
        };
        let has_ssh_secret = config.ssh.is_some()
            && list
                .iter()
                .find(|c| c.config.id == config.id)
                .is_some_and(|c| c.has_ssh_secret);
        // Le secret n'est jamais écrit dans connections.json (`#[serde(skip)]`).
        if let Some(ssh) = config.ssh.as_mut() {
            ssh.secret = None;
        }
        let origin = list
            .iter()
            .find(|c| c.config.id == config.id)
            .and_then(|c| c.origin.clone());
        let saved = SavedConnection {
            config,
            has_password,
            has_ssh_secret,
            origin,
        };
        match list.iter_mut().find(|c| c.config.id == saved.config.id) {
            Some(existing) => *existing = saved.clone(),
            None => list.push(saved.clone()),
        }
        self.persist(&list)?;
        Ok(saved)
    }

    /// Note la provenance d'une connexion (`None` : la connexion est née ici).
    pub fn set_origin(&self, id: &str, origin: Option<Origin>) -> Result<SavedConnection, Error> {
        let mut list = self.lock();
        let saved = list
            .iter_mut()
            .find(|c| c.config.id == id)
            .ok_or_else(|| err!(SessionNotFound).subject(id))?;
        saved.origin = origin;
        let result = saved.clone();
        self.persist(&list)?;
        Ok(result)
    }

    /// Enregistre une connexion reçue (partage, collection d'équipe) : une nouvelle, ou la mise à
    /// jour de `replace` (voir `updated`). Les secrets déjà au trousseau ne sont gardés que si le
    /// serveur et le compte n'ont pas changé.
    pub fn receive(
        &self,
        mut config: ConnectionConfig,
        password: Option<String>,
        origin: Option<Origin>,
        replace: Option<&str>,
    ) -> Result<SavedConnection, Error> {
        let password = password.filter(|p| !p.is_empty());
        let Some(id) = replace else {
            config.id = String::new();
            let saved = self.save(config, password)?;
            return self.set_origin(&saved.config.id, origin);
        };
        let local = self
            .lock()
            .iter()
            .find(|c| c.config.id == id)
            .cloned()
            .ok_or_else(|| err!(SessionNotFound).subject(id))?;
        let config = updated(&local.config, config, password.is_some());
        let password = match password {
            None if !same_server(&local.config, &config) => Some(String::new()),
            other => other,
        };
        if local.has_ssh_secret && !same_tunnel(&local.config, &config) {
            self.set_ssh_secret(id, Some(String::new()))?;
        }
        self.save(config, password)?;
        self.set_origin(id, origin.or(local.origin))
    }

    /// Connexion à une autre base du même serveur, créée à l'instant (`newdb.rs`) : le compte et
    /// ses secrets, repris du trousseau sans passer par l'interface, ne changent pas de serveur.
    pub fn derive(
        &self,
        id: &str,
        database: &str,
        name: &str,
        folder: Option<String>,
    ) -> Result<SavedConnection, Error> {
        let source = self.get(id)?;
        let ssh_secret = self.ssh_secret(id)?;
        let config = ConnectionConfig {
            id: String::new(),
            name: name.trim().to_string(),
            folder,
            ..datanuki_core::newdb::with_database(&source.config, database)?
        };
        let saved = self.save(config, self.password(id)?)?;
        match ssh_secret {
            Some(secret) => self.set_ssh_secret(&saved.config.id, Some(secret)),
            None => Ok(saved),
        }
    }

    pub fn delete(&self, id: &str) -> Result<(), Error> {
        self.secrets.delete(&password_key(id))?;
        self.secrets.delete(&ssh_key(id))?;
        let mut list = self.lock();
        list.retain(|c| c.config.id != id);
        self.persist(&list)
    }

    /// Mot de passe enregistré d'une connexion.
    pub fn password(&self, id: &str) -> Result<Option<String>, Error> {
        self.secrets.get(&password_key(id))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::secrets::MemoryStore;
    use datanuki_core::types::{Provider, SchemaFilter, SslMode};

    fn config(id: &str) -> ConnectionConfig {
        ConnectionConfig {
            id: id.into(),
            name: "Prod".into(),
            provider: Provider::Postgres,
            host: "db.local".into(),
            port: None,
            database: "shop".into(),
            username: "app".into(),
            file: String::new(),
            ssl: SslMode::Prefer,
            integrated: false,
            color: Some("red".into()),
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
    fn save_load_and_passwords() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("connections.json");
        let secrets = Arc::new(MemoryStore::default());
        let store = ConnectionStore::load(path.clone(), secrets.clone());

        let saved = store.save(config(""), Some("s3cret".into())).unwrap();
        assert!(!saved.config.id.is_empty());
        assert!(saved.has_password);
        assert_eq!(
            store.password(&saved.config.id).unwrap().as_deref(),
            Some("s3cret")
        );
        // Le mot de passe n'est jamais écrit dans le fichier.
        let text = std::fs::read_to_string(&path).unwrap();
        assert!(!text.contains("s3cret"));

        // Mot de passe inchangé à la modification, puis supprimé.
        let id = saved.config.id.clone();
        let mut renamed = saved.config.clone();
        renamed.name = "Production".into();
        assert!(store.save(renamed.clone(), None).unwrap().has_password);
        assert!(
            !store
                .save(renamed, Some(String::new()))
                .unwrap()
                .has_password
        );
        assert_eq!(store.password(&id).unwrap(), None);

        let reloaded = ConnectionStore::load(path, secrets);
        assert_eq!(reloaded.list()[0].config.name, "Production");
        reloaded.delete(&id).unwrap();
        assert!(reloaded.list().is_empty());
    }

    #[test]
    fn ssh_secret_in_the_keyring_only() {
        use datanuki_core::ssh::{SshAuth, SshTunnel};
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("connections.json");
        let secrets = Arc::new(MemoryStore::default());
        let store = ConnectionStore::load(path.clone(), secrets.clone());
        let mut with_ssh = config("");
        with_ssh.ssh = Some(SshTunnel {
            host: "bastion".into(),
            port: None,
            username: "me".into(),
            auth: SshAuth::Password,
            key_file: None,
            // Jamais écrit, même si l'interface le passait avec la connexion.
            secret: Some("fuite".into()),
        });
        let id = store.save(with_ssh, None).unwrap().config.id;
        let saved = store.set_ssh_secret(&id, Some("p4ss".into())).unwrap();
        assert!(saved.has_ssh_secret);
        let text = std::fs::read_to_string(&path).unwrap();
        assert!(!text.contains("p4ss") && !text.contains("fuite"));
        // Lu avec la connexion pour le moteur, jamais dans la liste de l'interface.
        let got = store.get(&id).unwrap();
        assert_eq!(got.config.ssh.unwrap().secret.as_deref(), Some("p4ss"));
        assert!(store.list()[0]
            .config
            .ssh
            .as_ref()
            .unwrap()
            .secret
            .is_none());
        // Enregistrée de nouveau sans secret : gardé ; tunnel retiré : supprimé.
        let mut again = store.list()[0].config.clone();
        assert!(store.save(again.clone(), None).unwrap().has_ssh_secret);
        again.ssh = None;
        store.save(again, None).unwrap();
        assert!(!store.set_ssh_secret(&id, None).unwrap().has_ssh_secret);
        assert_eq!(store.ssh_secret(&id).unwrap(), None);
    }

    #[test]
    fn neighbour_database_keeps_the_account() {
        let dir = tempfile::tempdir().unwrap();
        let store = ConnectionStore::load(
            dir.path().join("connections.json"),
            Arc::new(MemoryStore::default()),
        );
        let source = store.save(config(""), Some("s3cret".into())).unwrap();
        let made = store
            .derive(&source.config.id, "neuve", " Neuve ", Some("Essais".into()))
            .unwrap();
        assert_ne!(made.config.id, source.config.id);
        assert_eq!(made.config.name, "Neuve");
        assert_eq!(made.config.database, "neuve");
        assert_eq!(made.config.folder.as_deref(), Some("Essais"));
        assert!(same_server(&made.config, &source.config));
        assert_eq!(
            store.password(&made.config.id).unwrap().as_deref(),
            Some("s3cret")
        );
        // La connexion d'origine n'a pas bougé.
        assert_eq!(
            store.get(&source.config.id).unwrap().config.database,
            "shop"
        );
        assert!(store.derive("inconnue", "x", "x", None).is_err());
    }

    #[test]
    fn received_over_an_existing_connection() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("connections.json");
        let store = ConnectionStore::load(path.clone(), Arc::new(MemoryStore::default()));
        let origin = |at| {
            Some(Origin {
                id: "chez-lea".into(),
                at,
            })
        };
        let first = store
            .receive(config("ignoré"), Some("s3cret".into()), origin(None), None)
            .unwrap();
        let id = first.config.id.clone();
        assert_ne!(id, "ignoré");
        assert_eq!(
            (first.origin.clone(), first.shared_id()),
            (origin(None), "chez-lea")
        );

        // Rangée et protégée ici ; la provenance survit à une modification dans l'interface.
        let mut mine = first.config.clone();
        mine.name = "Ma prod".into();
        mine.folder = Some("Clients".into());
        mine.username = "moi".into();
        mine.read_only = true;
        assert_eq!(store.save(mine, None).unwrap().origin, origin(None));

        // Reçue de nouveau, sans mot de passe : même serveur, rien n'est perdu.
        let mut again = config("");
        again.database = "shop2".into();
        let saved = store
            .receive(again.clone(), None, origin(Some(5)), Some(&id))
            .unwrap();
        assert_eq!(store.list().len(), 1);
        assert_eq!(saved.config.database, "shop2");
        assert_eq!(
            (saved.config.name.as_str(), saved.config.username.as_str()),
            ("Ma prod", "moi")
        );
        assert_eq!(saved.config.folder.as_deref(), Some("Clients"));
        assert!(saved.config.read_only && saved.has_password);
        assert_eq!(saved.origin, origin(Some(5)));

        // Autre serveur : le mot de passe d'ici ne partira pas chez lui.
        again.host = "ailleurs.local".into();
        let moved = store.receive(again.clone(), None, None, Some(&id)).unwrap();
        assert!(!moved.has_password);
        assert_eq!(store.password(&id).unwrap(), None);
        assert_eq!(moved.origin, origin(Some(5)));

        // Avec un mot de passe : le compte partagé va avec lui.
        let shared = store
            .receive(again, Some("autre".into()), None, Some(&id))
            .unwrap();
        assert_eq!(shared.config.username, "app");
        assert_eq!(store.password(&id).unwrap().as_deref(), Some("autre"));
        assert!(store
            .receive(config(""), None, None, Some("absente"))
            .is_err());
        let text = std::fs::read_to_string(&path).unwrap();
        assert!(!text.contains("autre\"") && text.contains("chez-lea"));
    }

    #[test]
    fn schema_filter_kept_and_optional() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("connections.json");
        let secrets = Arc::new(MemoryStore::default());
        // Fichier d'une version précédente : pas de filtre, tous les schémas.
        std::fs::write(
            &path,
            r#"[{"id":"a","name":"Ancienne","provider":"oracle","host":"ora","database":"XE"}]"#,
        )
        .unwrap();
        let store = ConnectionStore::load(path.clone(), secrets.clone());
        assert_eq!(store.list()[0].config.schema_filter, None);

        let mut config = store.list()[0].config.clone();
        config.schema_filter = Some(SchemaFilter {
            current: true,
            names: vec!["RH_COMMUN".into()],
        });
        store.save(config.clone(), None).unwrap();
        let text = std::fs::read_to_string(&path).unwrap();
        assert!(text.contains("\"schemaFilter\""), "{text}");
        let reloaded = ConnectionStore::load(path, secrets);
        assert_eq!(
            reloaded.list()[0].config.schema_filter,
            config.schema_filter
        );
    }
}
