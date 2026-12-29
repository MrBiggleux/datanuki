//! Collection d'équipe : connexions partagées dans un dossier (clone d'un dépôt Git, partage
//! réseau, dossier synchronisé), comme la bibliothèque de snippets (`library.rs`), mais
//! chiffrées. Datanuki lit et écrit les fichiers ; leur transport reste à l'utilisateur.
//!
//! Sous-dossier `datanuki-connections` du dossier choisi : `collection.json` (sel, et clés de
//! chiffrement elles-mêmes chiffrées par la phrase de passe de l'équipe : PBKDF2-HMAC-SHA256,
//! 600 000 itérations), et un fichier `<identifiant>.dnkc` par connexion (AES-256-GCM), pour que
//! deux collègues qui en publient chacun une ne se gênent pas. Un nom de fichier ne dit rien de
//! la connexion, et l'identifiant est authentifié : un fichier ne prend pas la place d'un autre.
//!
//! Changer la phrase de passe tire aussi une nouvelle clé : qui ne connaît que l'ancienne ne lit
//! plus ce qui est publié ensuite. L'ancienne clé reste dans `collection.json`, sous la nouvelle
//! phrase, tant qu'une connexion chiffrée avec elle subsiste (arrêt en cours de route, fichier
//! d'un collègue pas encore à jour).

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};

use base64::Engine;
use datanuki_core::types::ConnectionConfig;
use datanuki_core::{err, Error};
use ring::aead::{Aad, LessSafeKey, Nonce, UnboundKey, AES_256_GCM, NONCE_LEN};
use ring::rand::{SecureRandom, SystemRandom};
use serde::{Deserialize, Serialize};

use crate::environment::{key as derive, ITERATIONS};
use crate::files::{self, FileEncoding};
use crate::secrets::{collection_key, SecretStore};
use crate::share::MIN_PASSPHRASE;

/// Sous-dossier du dossier choisi : la bibliothèque de snippets peut vivre à côté.
const FOLDER: &str = "datanuki-connections";
const MANIFEST: &str = "collection.json";
const FORMAT: &str = "datanuki-connections";
const EXTENSION: &str = "dnkc";
/// Préfixe d'une connexion chiffrée (format et version).
const PREFIX: &str = "DNKC1";
/// Un dossier mal choisi ne fige rien.
const MAX_FILES: usize = 2000;
const MAX_SIZE: u64 = 256 * 1024;
const KEY_LEN: usize = 32;

/// Connexion de la collection.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub config: ConnectionConfig,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub password: Option<String>,
    /// Date de publication (millisecondes) : la version de la connexion.
    pub updated_at: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct WrappedKey {
    id: String,
    /// Nonce et clé chiffrée par la phrase de passe.
    key: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Manifest {
    format: String,
    version: u32,
    /// Identifiant de la collection (authentifié avec chaque connexion, clé du trousseau).
    id: String,
    iterations: u32,
    salt: String,
    /// La dernière sert à chiffrer, les autres à lire ce qui n'a pas encore été repris.
    keys: Vec<WrappedKey>,
}

/// Collection ouverte : ses clés restent dans le moteur.
pub struct Collection {
    dir: PathBuf,
    manifest: Manifest,
    keys: Vec<(String, [u8; KEY_LEN])>,
}

/// Contenu lu : connexions par identifiant, et fichiers illisibles (abîmés, conflit de fusion).
pub struct Contents {
    pub entries: Vec<(String, Entry)>,
    pub unreadable: usize,
}

fn b64() -> base64::engine::GeneralPurpose {
    base64::engine::general_purpose::URL_SAFE_NO_PAD
}

fn random<const N: usize>() -> Result<[u8; N], Error> {
    let mut bytes = [0u8; N];
    SystemRandom::new()
        .fill(&mut bytes)
        .map_err(|_| err!(Task))?;
    Ok(bytes)
}

fn cipher(key: &[u8]) -> Result<LessSafeKey, Error> {
    let unbound = UnboundKey::new(&AES_256_GCM, key).map_err(|_| err!(Task))?;
    Ok(LessSafeKey::new(unbound))
}

/// Nonce tiré au hasard, puis le chiffré.
fn encrypt(key: &LessSafeKey, aad: &str, plain: &[u8]) -> Result<String, Error> {
    let nonce: [u8; NONCE_LEN] = random()?;
    let mut data = plain.to_vec();
    key.seal_in_place_append_tag(
        Nonce::assume_unique_for_key(nonce),
        Aad::from(aad.as_bytes()),
        &mut data,
    )
    .map_err(|_| err!(Task))?;
    Ok(b64().encode([nonce.as_slice(), &data].concat()))
}

fn decrypt(key: &LessSafeKey, aad: &str, text: &str) -> Result<Vec<u8>, Error> {
    let bytes = b64().decode(text).map_err(|_| err!(WrongPassword))?;
    let (nonce, data) = bytes
        .split_at_checked(NONCE_LEN)
        .ok_or_else(|| err!(WrongPassword))?;
    let nonce: [u8; NONCE_LEN] = nonce.try_into().map_err(|_| err!(WrongPassword))?;
    let mut data = data.to_vec();
    let plain = key
        .open_in_place(
            Nonce::assume_unique_for_key(nonce),
            Aad::from(aad.as_bytes()),
            &mut data,
        )
        .map_err(|_| err!(WrongPassword))?;
    Ok(plain.to_vec())
}

fn key_aad(collection: &str, key: &str) -> String {
    format!("{FORMAT}|key|{collection}|{key}")
}

fn entry_aad(collection: &str, entry: &str) -> String {
    format!("{FORMAT}|entry|{collection}|{entry}")
}

/// Identifiant utilisable comme nom de fichier (jamais un chemin).
pub fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

/// Manifeste du dossier ; `None` : pas (encore) de collection.
fn manifest(dir: &Path) -> Result<Option<Manifest>, Error> {
    if !dir.is_dir() {
        return Err(err!(FileNotFound).subject(dir.display().to_string()));
    }
    let path = dir.join(FOLDER).join(MANIFEST);
    let Ok(meta) = std::fs::symlink_metadata(&path) else {
        return Ok(None);
    };
    let unsupported = || err!(Unsupported).subject(MANIFEST);
    if !meta.is_file() || meta.len() > MAX_SIZE {
        return Err(unsupported());
    }
    let found: Manifest = serde_json::from_str(&std::fs::read_to_string(&path)?)
        .map_err(|e| unsupported().detail(e))?;
    let known = found.format == FORMAT && found.version == 1 && valid_id(&found.id);
    // Garde-fou : une valeur absurde ne doit pas bloquer l'application.
    if !known || found.iterations == 0 || found.iterations > 10 * ITERATIONS {
        return Err(unsupported());
    }
    Ok(Some(found))
}

/// Identifiant de la collection du dossier, sans l'ouvrir.
pub fn id_of(dir: &Path) -> Result<Option<String>, Error> {
    Ok(manifest(dir)?.map(|m| m.id))
}

/// Enveloppe les clés de la collection avec une phrase de passe (sel neuf à chaque fois).
fn wrap(
    id: &str,
    keys: &[(String, [u8; KEY_LEN])],
    passphrase: &str,
    iterations: u32,
) -> Result<Manifest, Error> {
    if passphrase.chars().count() < MIN_PASSPHRASE {
        return Err(err!(MissingParameter).subject("passphrase"));
    }
    let salt: [u8; 16] = random()?;
    let wrapping = derive(passphrase, &salt, iterations)?;
    Ok(Manifest {
        format: FORMAT.into(),
        version: 1,
        id: id.into(),
        iterations,
        salt: b64().encode(salt),
        keys: keys
            .iter()
            .map(|(name, key)| {
                Ok(WrappedKey {
                    id: name.clone(),
                    key: encrypt(&wrapping, &key_aad(id, name), key)?,
                })
            })
            .collect::<Result<_, Error>>()?,
    })
}

fn new_key() -> Result<(String, [u8; KEY_LEN]), Error> {
    Ok((uuid::Uuid::new_v4().simple().to_string(), random()?))
}

/// Crée une collection vide ; `Conflict` s'il y en a déjà une dans le dossier.
pub fn create(dir: &Path, passphrase: &str, iterations: u32) -> Result<Collection, Error> {
    if manifest(dir)?.is_some() {
        return Err(err!(Conflict));
    }
    let id = uuid::Uuid::new_v4().to_string();
    let keys = vec![new_key()?];
    let collection = Collection {
        dir: dir.join(FOLDER),
        manifest: wrap(&id, &keys, passphrase, iterations)?,
        keys,
    };
    std::fs::create_dir_all(&collection.dir)?;
    collection.write_manifest()?;
    Ok(collection)
}

/// Ouvre la collection du dossier : `WrongPassword` si la phrase n'est pas la bonne.
pub fn open(dir: &Path, passphrase: &str) -> Result<Collection, Error> {
    let manifest = manifest(dir)?
        .ok_or_else(|| err!(FileNotFound).subject(dir.join(FOLDER).display().to_string()))?;
    let salt = b64()
        .decode(&manifest.salt)
        .map_err(|_| err!(Unsupported).subject(MANIFEST))?;
    let wrapping = derive(passphrase, &salt, manifest.iterations)?;
    let keys = manifest
        .keys
        .iter()
        .map(|k| {
            let key = decrypt(&wrapping, &key_aad(&manifest.id, &k.id), &k.key)?;
            let key = key.try_into().map_err(|_| err!(WrongPassword))?;
            Ok((k.id.clone(), key))
        })
        .collect::<Result<Vec<_>, Error>>()?;
    if keys.is_empty() {
        return Err(err!(Unsupported).subject(MANIFEST));
    }
    Ok(Collection {
        dir: dir.join(FOLDER),
        manifest,
        keys,
    })
}

impl Collection {
    pub fn id(&self) -> &str {
        &self.manifest.id
    }

    /// Les clés gardées en mémoire valent-elles encore pour ce dossier ? Non si un collègue a
    /// changé la phrase de passe, ou si le dossier porte une autre collection.
    pub fn is_current(&self, dir: &Path) -> bool {
        self.dir == dir.join(FOLDER)
            && manifest(dir).is_ok_and(|m| m.as_ref() == Some(&self.manifest))
    }

    fn write_manifest(&self) -> Result<(), Error> {
        let text = serde_json::to_string_pretty(&self.manifest).map_err(|e| err!(Io).detail(e))?;
        files::write(
            &self.dir.join(MANIFEST),
            &format!("{text}\n"),
            FileEncoding::Utf8,
        )?;
        Ok(())
    }

    fn path(&self, id: &str) -> Result<PathBuf, Error> {
        if !valid_id(id) {
            return Err(err!(FileNotFound).subject(id));
        }
        Ok(self.dir.join(format!("{id}.{EXTENSION}")))
    }

    /// Clé dont se sert un fichier, et sa connexion.
    fn read_file(&self, id: &str) -> Result<(String, Entry), Error> {
        let path = self.path(id)?;
        // Liens symboliques refusés, comme dans la bibliothèque de snippets.
        let meta = std::fs::symlink_metadata(&path).map_err(|_| err!(FileNotFound).subject(id))?;
        if !meta.is_file() || meta.len() > MAX_SIZE {
            return Err(err!(Unsupported).subject(id));
        }
        let text = std::fs::read_to_string(&path)?;
        let mut parts = text.trim().splitn(3, '.');
        let (Some(PREFIX), Some(key), Some(data)) = (parts.next(), parts.next(), parts.next())
        else {
            return Err(err!(Unsupported).subject(id));
        };
        let (_, secret) = self
            .keys
            .iter()
            .find(|(name, _)| name == key)
            .ok_or_else(|| err!(WrongPassword))?;
        let plain = decrypt(&cipher(secret)?, &entry_aad(self.id(), id), data)?;
        let entry = serde_json::from_slice(&plain).map_err(|e| err!(Unsupported).detail(e))?;
        Ok((key.to_string(), entry))
    }

    pub fn get(&self, id: &str) -> Result<Entry, Error> {
        self.read_file(id).map(|(_, entry)| entry)
    }

    /// Identifiants des connexions présentes, triés.
    fn ids(&self) -> Result<Vec<String>, Error> {
        let mut ids: Vec<String> = std::fs::read_dir(&self.dir)?
            .flatten()
            .filter_map(|entry| {
                let name = entry.file_name().to_string_lossy().into_owned();
                let id = name.strip_suffix(&format!(".{EXTENSION}"))?;
                valid_id(id).then(|| id.to_string())
            })
            .take(MAX_FILES)
            .collect();
        ids.sort();
        Ok(ids)
    }

    /// Toutes les connexions ; un fichier illisible n'empêche pas de lire les autres.
    pub fn read(&self) -> Result<Contents, Error> {
        let mut contents = Contents {
            entries: Vec::new(),
            unreadable: 0,
        };
        for id in self.ids()? {
            match self.get(&id) {
                Ok(entry) => contents.entries.push((id, entry)),
                Err(_) => contents.unreadable += 1,
            }
        }
        Ok(contents)
    }

    fn write(&self, id: &str, entry: &Entry) -> Result<(), Error> {
        let path = self.path(id)?;
        let plain = serde_json::to_vec(entry).map_err(|e| err!(Export).detail(e))?;
        let (name, secret) = self.keys.last().ok_or_else(|| err!(Task))?;
        let data = encrypt(&cipher(secret)?, &entry_aad(self.id(), id), &plain)?;
        files::write(
            &path,
            &format!("{PREFIX}.{name}.{data}\n"),
            FileEncoding::Utf8,
        )?;
        Ok(())
    }

    /// Publie une connexion. `expected` : la version que l'utilisateur avait sous les yeux
    /// (`None` : pas encore dans la collection) ; une autre est arrivée entre-temps : `Conflict`.
    /// Sans mot de passe, celui déjà publié pour le même serveur reste (`keep_password`).
    pub fn publish(
        &self,
        id: &str,
        mut entry: Entry,
        expected: Option<i64>,
        keep_password: impl Fn(&ConnectionConfig, &ConnectionConfig) -> bool,
    ) -> Result<Entry, Error> {
        let present = self.path(id)?.exists();
        let previous = present.then(|| self.get(id)).transpose()?;
        if previous.as_ref().map(|p| p.updated_at) != expected {
            return Err(err!(Conflict).subject(&entry.config.name));
        }
        if let Some(previous) = previous {
            if entry.password.is_none() && keep_password(&previous.config, &entry.config) {
                entry.password = previous.password;
            }
            // Deux publications dans la même milliseconde restent deux versions.
            entry.updated_at = entry.updated_at.max(previous.updated_at + 1);
        }
        self.write(id, &entry)?;
        Ok(entry)
    }

    /// Retire une connexion de la collection (déjà absente : rien à faire).
    pub fn remove(&self, id: &str) -> Result<(), Error> {
        match std::fs::remove_file(self.path(id)?) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
            _ => Ok(()),
        }
    }

    /// Change la phrase de passe et la clé : le manifeste d'abord (les deux clés, sous la
    /// nouvelle phrase), puis chaque connexion reprise avec la nouvelle clé, enfin l'ancienne
    /// clé retirée si plus rien ne s'en sert. Un arrêt au milieu laisse tout lisible.
    pub fn change_passphrase(&mut self, passphrase: &str, iterations: u32) -> Result<(), Error> {
        let mut keys = self.keys.clone();
        keys.push(new_key()?);
        self.manifest = wrap(self.id(), &keys, passphrase, iterations)?;
        self.keys = keys;
        self.write_manifest()?;
        let mut unreadable = false;
        for id in self.ids()? {
            match self.get(&id) {
                Ok(entry) => self.write(&id, &entry)?,
                Err(_) => unreadable = true,
            }
        }
        if !unreadable {
            let last = self.keys.split_off(self.keys.len() - 1);
            self.keys = last;
            let name = &self.keys[0].0;
            self.manifest.keys.retain(|k| &k.id == name);
            self.write_manifest()?;
        }
        Ok(())
    }
}

/// Collection ouverte pendant la session, et phrases de passe retenues dans le trousseau.
#[derive(Clone)]
pub struct CollectionState {
    secrets: Arc<dyn SecretStore>,
    opened: Arc<Mutex<Option<Collection>>>,
}

impl CollectionState {
    pub fn new(secrets: Arc<dyn SecretStore>) -> Self {
        Self {
            secrets,
            opened: Arc::default(),
        }
    }

    fn lock(&self) -> MutexGuard<'_, Option<Collection>> {
        self.opened.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Travaille sur la collection du dossier, ouverte au besoin avec la phrase retenue ;
    /// `WrongPassword` : la phrase est à demander (jamais donnée ici, ou changée depuis).
    pub fn with<T>(
        &self,
        dir: &Path,
        work: impl FnOnce(&mut Collection) -> Result<T, Error>,
    ) -> Result<T, Error> {
        let mut opened = self.lock();
        if !opened.as_ref().is_some_and(|c| c.is_current(dir)) {
            *opened = None;
            let id =
                id_of(dir)?.ok_or_else(|| err!(FileNotFound).subject(dir.display().to_string()))?;
            let passphrase = self
                .secrets
                .get(&collection_key(&id))?
                .ok_or_else(|| err!(WrongPassword))?;
            *opened = Some(open(dir, &passphrase)?);
        }
        work(opened.as_mut().ok_or_else(|| err!(Task))?)
    }

    /// Retient une collection créée ou ouverte, et sa phrase de passe au trousseau.
    pub fn remember(&self, collection: Collection, passphrase: &str) -> Result<(), Error> {
        self.secrets
            .set(&collection_key(collection.id()), passphrase)?;
        *self.lock() = Some(collection);
        Ok(())
    }

    /// Change la phrase de passe de l'équipe, et celle retenue ici.
    pub fn change_passphrase(&self, dir: &Path, passphrase: &str) -> Result<(), Error> {
        self.with(dir, |collection| {
            collection.change_passphrase(passphrase, ITERATIONS)?;
            self.secrets
                .set(&collection_key(collection.id()), passphrase)
        })
    }

    /// Oublie la collection du dossier sur ce poste ; ses fichiers restent.
    pub fn forget(&self, dir: &Path) -> Result<(), Error> {
        *self.lock() = None;
        match id_of(dir) {
            Ok(Some(id)) => self.secrets.delete(&collection_key(&id)),
            // Dossier disparu ou illisible : rien d'autre à oublier.
            _ => Ok(()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use datanuki_core::ErrorCode;

    /// Peu d'itérations : le test porte sur le format, pas sur la lenteur de PBKDF2.
    const FAST: u32 = 1_000;

    fn phrase() -> String {
        uuid::Uuid::new_v4().to_string()
    }

    fn entry(name: &str, password: Option<&str>, updated_at: i64) -> Entry {
        Entry {
            config: serde_json::from_value(serde_json::json!({
                "id": "", "name": name, "provider": "postgres", "host": "db.exemple.fr",
                "port": 5432, "database": "ventes", "username": "lecture",
            }))
            .unwrap(),
            password: password.map(Into::into),
            updated_at,
        }
    }

    fn code<T>(result: Result<T, Error>) -> ErrorCode {
        result.err().expect("une erreur").code
    }

    fn files_of(dir: &Path) -> Vec<(String, String)> {
        let mut files: Vec<_> = std::fs::read_dir(dir.join(FOLDER))
            .unwrap()
            .flatten()
            .map(|e| {
                (
                    e.file_name().to_string_lossy().into_owned(),
                    std::fs::read_to_string(e.path()).unwrap(),
                )
            })
            .collect();
        files.sort();
        files
    }

    #[test]
    fn publishes_and_reads() {
        let root = tempfile::tempdir().unwrap();
        let (dir, secret) = (root.path(), phrase());
        assert_eq!(id_of(dir).unwrap(), None);
        assert_eq!(code(open(dir, &secret)), ErrorCode::FileNotFound);
        assert_eq!(
            code(create(dir, "court", FAST)),
            ErrorCode::MissingParameter
        );
        let mine = create(dir, &secret, FAST).unwrap();
        assert_eq!(code(create(dir, &secret, FAST)), ErrorCode::Conflict);
        assert_eq!(id_of(dir).unwrap().as_deref(), Some(mine.id()));

        let same = |_: &ConnectionConfig, _: &ConnectionConfig| true;
        mine.publish("a1", entry("Ventes", Some("s3cret!"), 10), None, same)
            .unwrap();
        mine.publish("b2", entry("Achats", None, 10), None, same)
            .unwrap();
        // Rien de lisible dans le dossier : ni nom, ni serveur, ni mot de passe.
        for (name, text) in files_of(dir) {
            for hidden in ["Ventes", "exemple", "lecture", "s3cret"] {
                assert!(!name.contains(hidden) && !text.contains(hidden), "{name}");
            }
        }

        // Un collègue, avec la phrase.
        assert_eq!(code(open(dir, &phrase())), ErrorCode::WrongPassword);
        let theirs = open(dir, &secret).unwrap();
        let read = theirs.read().unwrap();
        let names: Vec<_> = read
            .entries
            .iter()
            .map(|(id, e)| (id.as_str(), e.config.name.as_str(), e.password.is_some()))
            .collect();
        assert_eq!(names, [("a1", "Ventes", true), ("b2", "Achats", false)]);
        assert_eq!(read.unreadable, 0);

        // Il publie une version ; la mienne, faite sur l'ancienne, est refusée.
        let second = theirs
            .publish("a1", entry("Ventes 2", None, 5), Some(10), same)
            .unwrap();
        assert_eq!(
            (second.updated_at, second.password.as_deref()),
            (11, Some("s3cret!"))
        );
        assert_eq!(
            code(mine.publish("a1", entry("Ventes 3", None, 20), Some(10), same)),
            ErrorCode::Conflict
        );
        // Autre serveur : le mot de passe publié n'y suit pas.
        let moved = mine
            .publish("a1", entry("Ventes 3", None, 20), Some(11), |_, _| false)
            .unwrap();
        assert_eq!(moved.password, None);

        mine.remove("a1").unwrap();
        mine.remove("a1").unwrap();
        assert_eq!(theirs.read().unwrap().entries.len(), 1);
    }

    #[test]
    fn refuses_foreign_files() {
        let root = tempfile::tempdir().unwrap();
        let (dir, secret) = (root.path(), phrase());
        let collection = create(dir, &secret, FAST).unwrap();
        let publish = |id: &str| collection.publish(id, entry(id, None, 1), None, |_, _| false);
        publish("a1").unwrap();
        for id in ["", "../a1", "a/b", "a.b", "é"] {
            assert_eq!(code(publish(id)), ErrorCode::FileNotFound, "{id}");
        }
        let folder = dir.join(FOLDER);
        // Une connexion copiée sous le nom d'une autre, un conflit de fusion, un intrus.
        std::fs::copy(folder.join("a1.dnkc"), folder.join("b2.dnkc")).unwrap();
        std::fs::write(folder.join("c3.dnkc"), "<<<<<<< HEAD\nDNKC1").unwrap();
        std::fs::write(folder.join("LISEZMOI.md"), "bonjour").unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink("/dev/zero", folder.join("d4.dnkc")).unwrap();
        let read = collection.read().unwrap();
        assert_eq!(read.entries.len(), 1);
        assert_eq!(read.unreadable, if cfg!(unix) { 3 } else { 2 });
        // Manifeste d'une version inconnue, ou aux itérations absurdes.
        let text = std::fs::read_to_string(folder.join(MANIFEST)).unwrap();
        for (from, to) in [
            ("\"version\": 1", "\"version\": 2".to_string()),
            (
                "\"iterations\": 1000",
                format!("\"iterations\": {}", u32::MAX),
            ),
        ] {
            let forged = text.replace(from, &to);
            assert_ne!(forged, text);
            std::fs::write(folder.join(MANIFEST), forged).unwrap();
            assert_eq!(code(open(dir, &secret)), ErrorCode::Unsupported);
        }
    }

    #[test]
    fn changes_the_passphrase() {
        let root = tempfile::tempdir().unwrap();
        let (dir, old, new) = (root.path(), phrase(), phrase());
        let mut mine = create(dir, &old, FAST).unwrap();
        mine.publish("a1", entry("Ventes", Some("s3cret!"), 1), None, |_, _| true)
            .unwrap();
        let theirs = open(dir, &old).unwrap();
        assert!(theirs.is_current(dir) && mine.is_current(dir));

        mine.change_passphrase(&new, FAST).unwrap();
        assert!(mine.is_current(dir) && !theirs.is_current(dir));
        assert_eq!(code(open(dir, &old)), ErrorCode::WrongPassword);
        assert_eq!(open(dir, &new).unwrap().keys.len(), 1);
        // Les anciennes clés, gardées par un collègue parti, ne lisent plus rien.
        assert_eq!(theirs.read().unwrap().unreadable, 1);
        assert_eq!(mine.get("a1").unwrap().password.as_deref(), Some("s3cret!"));

        // Fichier illisible au moment du changement : l'ancienne clé est gardée pour lui.
        let folder = dir.join(FOLDER);
        std::fs::write(folder.join("z9.dnkc"), "abîmé").unwrap();
        mine.change_passphrase(&old, FAST).unwrap();
        let reopened = open(dir, &old).unwrap();
        assert_eq!(
            (reopened.keys.len(), reopened.read().unwrap().entries.len()),
            (2, 1)
        );
    }

    #[test]
    fn remembers_the_passphrase() {
        use crate::secrets::MemoryStore;
        let root = tempfile::tempdir().unwrap();
        let (dir, secret) = (root.path(), phrase());
        let secrets = Arc::new(MemoryStore::default());
        let state = CollectionState::new(secrets.clone());
        let count = |s: &CollectionState| s.with(dir, |c| Ok(c.read()?.entries.len()));
        assert_eq!(code(count(&state)), ErrorCode::FileNotFound);
        state
            .remember(create(dir, &secret, FAST).unwrap(), &secret)
            .unwrap();
        assert_eq!(count(&state).unwrap(), 0);
        // Au prochain lancement : rouverte sans rien demander.
        assert_eq!(count(&CollectionState::new(secrets.clone())).unwrap(), 0);
        // Un collègue change la phrase : elle est redemandée.
        let next = phrase();
        open(dir, &secret)
            .unwrap()
            .change_passphrase(&next, FAST)
            .unwrap();
        assert_eq!(code(count(&state)), ErrorCode::WrongPassword);
        state.remember(open(dir, &next).unwrap(), &next).unwrap();
        assert_eq!(count(&state).unwrap(), 0);
        state.forget(dir).unwrap();
        assert_eq!(code(count(&state)), ErrorCode::WrongPassword);
        assert!(dir.join(FOLDER).join(MANIFEST).exists());
    }
}
