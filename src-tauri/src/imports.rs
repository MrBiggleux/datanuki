//! Import des connexions d'autres outils : fichiers trouvés à leurs emplacements habituels
//! (SQL Developer, DBeaver, DataGrip, SSMS, Azure Data Studio, VS Code, pgAdmin, MySQL
//! Workbench, Toad for Oracle), lus avec leurs fichiers voisins utiles ; la base SQLite de pgAdmin est rendue
//! au format de son export (`servers.json`). Les formats sont lus par l'interface
//! (`src/lib/connectionImport/`). SQL Developer : mots de passe déchiffrés ici (clé du poste,
//! `db.system.id`, ou clé choisie à l'export) et `tnsnames.ora` joint pour les alias TNS.

use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use datanuki_core::types::{ConnectionConfig, Provider, SslMode, Value};
use datanuki_core::{err, Error};
use serde::Serialize;

use crate::files;

/// Fichier de connexions trouvé sur ce poste.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ImportSource {
    pub tool: &'static str,
    pub path: PathBuf,
    /// Dernière modification (ms).
    pub modified: u64,
}

/// Fichier voisin : identifiants chiffrés de DBeaver (octets), noms d'utilisateur de DataGrip.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Companion {
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bytes: Option<Vec<u8>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportFile {
    pub path: String,
    pub name: String,
    pub text: String,
    pub companions: Vec<Companion>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Os {
    Windows,
    Mac,
    Linux,
}

/// Dossiers de l'utilisateur où les outils rangent leurs réglages.
#[derive(Debug, Clone)]
pub struct Places {
    pub os: Os,
    pub home: Option<PathBuf>,
    /// Windows : `%APPDATA%` (profil itinérant).
    pub appdata: Option<PathBuf>,
    /// Linux : `$XDG_CONFIG_HOME` (`~/.config`).
    pub config: Option<PathBuf>,
    /// Linux : `$XDG_DATA_HOME` (`~/.local/share`).
    pub data: Option<PathBuf>,
}

impl Places {
    pub fn current() -> Self {
        let var = |name: &str| std::env::var_os(name).map(PathBuf::from);
        let os = if cfg!(windows) {
            Os::Windows
        } else if cfg!(target_os = "macos") {
            Os::Mac
        } else {
            Os::Linux
        };
        let home = if os == Os::Windows {
            var("USERPROFILE")
        } else {
            var("HOME")
        };
        Self {
            os,
            appdata: var("APPDATA"),
            config: var("XDG_CONFIG_HOME").or_else(|| home.as_ref().map(|h| h.join(".config"))),
            data: var("XDG_DATA_HOME")
                .or_else(|| home.as_ref().map(|h| h.join(".local").join("share"))),
            home,
        }
    }

    /// Dossier des réglages des applications : `%APPDATA%`, `~/Library/Application Support`
    /// ou `~/.config`.
    fn app_config(&self) -> Option<PathBuf> {
        match self.os {
            Os::Windows => self.appdata.clone(),
            Os::Mac => self
                .home
                .as_ref()
                .map(|h| h.join("Library").join("Application Support")),
            Os::Linux => self.config.clone(),
        }
    }
}

/// Sous-dossiers de `dir` dont le nom commence par `prefix`.
fn children(dir: &Path, prefix: &str) -> Vec<PathBuf> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut out: Vec<PathBuf> = entries
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            p.is_dir()
                && p.file_name()
                    .and_then(|n| n.to_str())
                    .is_some_and(|n| n.starts_with(prefix))
        })
        .collect();
    out.sort();
    out
}

/// Emplacements possibles des fichiers de connexions de chaque outil.
fn candidates(places: &Places) -> Vec<(&'static str, PathBuf)> {
    let mut out: Vec<(&'static str, PathBuf)> = Vec::new();
    let home = places.home.clone();
    let config = places.app_config();

    // SQL Developer : …/system<version>/o.jdeveloper.db.connection<version>/connections.json.
    let sqldev = match places.os {
        Os::Windows => places.appdata.as_ref().map(|a| a.join("SQL Developer")),
        _ => home.as_ref().map(|h| h.join(".sqldeveloper")),
    };
    if let Some(base) = sqldev {
        for system in children(&base, "system") {
            for dir in children(&system, "o.jdeveloper.db.connection") {
                let json = dir.join("connections.json");
                let path = if json.is_file() {
                    json
                } else {
                    dir.join("connections.xml")
                };
                out.push(("sql-developer", path));
            }
        }
    }

    // DBeaver : espace de travail par défaut.
    let dbeaver = match places.os {
        Os::Windows => places.appdata.as_ref().map(|a| a.join("DBeaverData")),
        Os::Mac => home.as_ref().map(|h| h.join("Library").join("DBeaverData")),
        Os::Linux => places.data.as_ref().map(|d| d.join("DBeaverData")),
    };
    if let Some(base) = dbeaver {
        let dir = base.join("workspace6").join("General").join(".dbeaver");
        if let Ok(entries) = std::fs::read_dir(&dir) {
            let mut files: Vec<PathBuf> = entries
                .flatten()
                .map(|e| e.path())
                .filter(|p| {
                    p.file_name()
                        .and_then(|n| n.to_str())
                        .is_some_and(|n| n.starts_with("data-sources") && n.ends_with(".json"))
                })
                .collect();
            files.sort();
            out.extend(files.into_iter().map(|p| ("dbeaver", p)));
        }
    }

    if let Some(config) = &config {
        // DataGrip et autres IDE JetBrains : sources de données globales.
        for product in children(&config.join("JetBrains"), "") {
            out.push(("datagrip", product.join("options").join("dataSources.xml")));
        }
        // Azure Data Studio et VS Code (extension mssql).
        out.push((
            "azure-data-studio",
            config
                .join("azuredatastudio")
                .join("User")
                .join("settings.json"),
        ));
        out.push((
            "vscode",
            config.join("Code").join("User").join("settings.json"),
        ));
    }

    // SSMS : serveurs enregistrés (Windows seulement).
    if let (Os::Windows, Some(appdata)) = (places.os, &places.appdata) {
        out.push((
            "ssms",
            appdata
                .join("Microsoft")
                .join("SQL Server Management Studio")
                .join("RegSrvr.xml"),
        ));
    }

    // Toad for Oracle (Windows) : un dossier par version (« 13.3 », « 16.1 »…), sous Quest
    // Software, ou Dell pour les versions 12.x publiées sous ce nom.
    if let (Os::Windows, Some(appdata)) = (places.os, &places.appdata) {
        for vendor in ["Quest Software", "Dell"] {
            for version in children(&appdata.join(vendor).join("Toad for Oracle"), "") {
                out.push(("toad", version.join("User Files").join("Connections.xml")));
            }
        }
    }

    // pgAdmin 4 : base SQLite de ses réglages.
    let pgadmin = match places.os {
        Os::Windows => places
            .appdata
            .as_ref()
            .map(|a| a.join("pgAdmin").join("pgadmin4.db")),
        _ => home
            .as_ref()
            .map(|h| h.join(".pgadmin").join("pgadmin4.db")),
    };
    out.extend(pgadmin.map(|p| ("pgadmin", p)));

    // MySQL Workbench.
    let workbench = match places.os {
        Os::Windows => places
            .appdata
            .as_ref()
            .map(|a| a.join("MySQL").join("Workbench")),
        Os::Mac => config.as_ref().map(|c| c.join("MySQL").join("Workbench")),
        Os::Linux => home.as_ref().map(|h| h.join(".mysql").join("workbench")),
    };
    out.extend(workbench.map(|w| ("mysql-workbench", w.join("connections.xml"))));
    // tnsnames.ora du client Oracle (dossier des réglages, TNS_ADMIN, ORACLE_HOME,
    // Instant Client), comme le moteur le lit à la connexion.
    out.extend(datanuki_core::tns::locate().map(|p| ("tnsnames", p)));
    out
}

/// Fichiers de connexions présents sur ce poste, les plus récents d'abord. Les réglages de
/// VS Code ne comptent que s'ils ont des connexions mssql.
pub fn find(places: &Places) -> Vec<ImportSource> {
    let mut out: Vec<ImportSource> = candidates(places)
        .into_iter()
        .filter(|(_, path)| path.is_file())
        .filter(|(tool, path)| {
            *tool != "vscode"
                || std::fs::read_to_string(path).is_ok_and(|t| t.contains("mssql.connections"))
        })
        .filter(|(tool, path)| {
            *tool != "datagrip"
                || std::fs::read_to_string(path).is_ok_and(|t| t.contains("<data-source"))
        })
        .map(|(tool, path)| ImportSource {
            tool,
            modified: std::fs::metadata(&path)
                .and_then(|m| m.modified())
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map_or(0, |d| d.as_millis() as u64),
            path,
        })
        .collect();
    out.sort_by_key(|s| std::cmp::Reverse(s.modified));
    out
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default()
}

/// Fichier de connexions et ses voisins utiles ; la base de pgAdmin est rendue en
/// `servers.json`. `key` : clé de chiffrement d'un export de SQL Developer.
pub async fn read(path: &Path, places: &Places, key: Option<&str>) -> Result<ImportFile, Error> {
    let name = file_name(path);
    if name.eq_ignore_ascii_case("pgadmin4.db") {
        return Ok(ImportFile {
            path: path.display().to_string(),
            name: "servers.json".into(),
            text: pgadmin_servers(path).await?,
            companions: pgpass_companion(places).into_iter().collect(),
        });
    }
    // Archive chiffrée de SQLcl / SQL Developer (CONNMGR EXPORT, .backup) : rendue au
    // format d'un export JSON de SQL Developer une fois la clé donnée.
    let bytes = std::fs::read(path).map_err(Error::from)?;
    if crate::sqlcl_archive::is_archive(&bytes) {
        // Chiffrement inconnu (autre version de SQLcl) : dit tel quel, pas « clé incorrecte ».
        if let Some(scheme) = crate::sqlcl_archive::unsupported_scheme(&bytes) {
            return Err(err!(Unsupported).detail(format!("SQLcl archive: {scheme}")));
        }
        return Ok(sqlcl_archive(path, &bytes, places, key));
    }
    let file = files::read(path)?;
    // tnsnames.ora : alias des fichiers inclus (IFILE) ajoutés, une ligne par alias.
    if name.to_ascii_lowercase().ends_with(".ora") {
        let text = datanuki_core::tns::load(path)
            .iter()
            .map(|a| format!("{} = {}\n", a.name, a.descriptor))
            .collect();
        return Ok(ImportFile {
            path: file.path,
            name: file.name,
            text,
            companions: Vec::new(),
        });
    }
    let dir = path.parent().unwrap_or(Path::new("."));
    let mut companions = Vec::new();
    if name.starts_with("data-sources") {
        if let Ok(bytes) = std::fs::read(dir.join("credentials-config.json")) {
            companions.push(Companion {
                name: "credentials-config.json".into(),
                text: None,
                bytes: Some(bytes),
            });
        }
    }
    // Fichier de SQL Developer, export et sauvegarde compris (format reconnu au contenu).
    let sql_developer_file = file.text.contains("RaptorConnectionType")
        || file.text.contains("StringRefAddr")
        || (file.text.contains("\"info\"") && file.text.contains("\"jdbc\""));
    if sql_developer_file {
        companions.extend(sql_developer(path, &file.text, places, key));
    }
    // SSMS : mots de passe chiffrés par DPAPI (Windows, même compte) ; MySQL Workbench : son
    // coffre, chiffré de même ; pour tous : `.pgpass` (connexions PostgreSQL).
    let text = |name: &str, text: String| Companion {
        name: name.into(),
        text: Some(text),
        bytes: None,
    };
    if file.text.contains("RegisteredServer") {
        companions.extend(
            crate::import_secrets::ssms_passwords(&file.text)
                .map(|t| text("ssms-passwords.json", t)),
        );
    }
    if file.text.contains("db.mgmt.Connection") {
        companions.extend(
            crate::import_secrets::workbench_passwords(path)
                .map(|t| text("workbench-passwords.json", t)),
        );
    }
    companions.extend(pgpass_companion(places));
    // Toad for Oracle : tnsnames.ora du poste pour ses connexions par alias (inclusions IFILE
    // comprises, comme à la connexion).
    if file.text.contains("<ConnectionType") || file.text.contains("<Connection type=\"Oracle\"") {
        if let Some(tns) = datanuki_core::tns::locate() {
            let aliases: String = datanuki_core::tns::load(&tns)
                .iter()
                .map(|a| format!("{} = {}\n", a.name, a.descriptor))
                .collect();
            companions.push(text("tnsnames.ora", aliases));
        }
    }
    if name.eq_ignore_ascii_case("dataSources.xml") {
        if let Ok(local) = files::read(&dir.join("dataSources.local.xml")) {
            companions.push(Companion {
                name: "dataSources.local.xml".into(),
                text: Some(local.text),
                bytes: None,
            });
        }
    }
    Ok(ImportFile {
        path: file.path,
        name: file.name,
        text: file.text,
        companions,
    })
}

/// `.pgpass` du poste, joint pour compléter les connexions PostgreSQL importées.
fn pgpass_companion(places: &Places) -> Option<Companion> {
    crate::import_secrets::pgpass(places).map(|text| Companion {
        name: "pgpass".into(),
        text: Some(text),
        bytes: None,
    })
}

/// Archive de SQLcl : connexions et mots de passe une fois la clé donnée, sinon liste vide
/// et clé demandée (`sqldeveloper-locked`, `sqlcl-archive`) ; `tnsnames.ora` pour les alias.
fn sqlcl_archive(path: &Path, bytes: &[u8], places: &Places, key: Option<&str>) -> ImportFile {
    let opened = key
        .filter(|k| !k.is_empty())
        .and_then(|k| crate::sqlcl_archive::open(bytes, k));
    let locked = opened.is_none();
    let (text, passwords) = opened.unwrap_or_else(|| {
        (
            serde_json::json!({ "archive": "sqlcl", "connections": [] }).to_string(),
            serde_json::Map::new(),
        )
    });
    let companion = |name: &str, text: String| Companion {
        name: name.into(),
        text: Some(text),
        bytes: None,
    };
    let mut companions = vec![
        companion(
            "sqldeveloper-passwords.json",
            serde_json::Value::Object(passwords).to_string(),
        ),
        companion("sqldeveloper-locked", u8::from(locked).to_string()),
        companion("sqlcl-archive", "1".into()),
    ];
    companions.extend(
        tnsnames(&sql_developer_preferences(path, places)).map(|t| companion("tnsnames.ora", t)),
    );
    ImportFile {
        path: path.display().to_string(),
        name: file_name(path),
        text,
        companions,
    }
}

/* ── SQL Developer ──────────────────────────────────────────────────────────── */

/// Dossiers `system<version>` de SQL Developer : celui du fichier lu, puis ceux du poste.
fn sql_developer_systems(path: &Path, places: &Places) -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> = path
        .ancestors()
        .filter(|p| {
            p.file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| n.starts_with("system"))
        })
        .map(Path::to_path_buf)
        .take(1)
        .collect();
    let base = match places.os {
        Os::Windows => places.appdata.as_ref().map(|a| a.join("SQL Developer")),
        _ => places.home.as_ref().map(|h| h.join(".sqldeveloper")),
    };
    // Les plus récents d'abord (`system23.1.0` après `system19.2.1` dans l'ordre des noms).
    let mut others = base.map(|b| children(&b, "system")).unwrap_or_default();
    others.reverse();
    for system in others {
        if !out.contains(&system) {
            out.push(system);
        }
    }
    out
}

/// Valeur d'une préférence (`<value n="nom" v="valeur"/>`) de `product-preferences.xml`.
fn preference(xml: &str, name: &str) -> Option<String> {
    let at = xml.find(&format!("n=\"{name}\""))?;
    let rest = &xml[at..xml[at..].find('>').map_or(xml.len(), |end| at + end)];
    let start = rest.find("v=\"")? + 3;
    let end = rest[start..].find('"')?;
    Some(unescape(&rest[start..start + end])).filter(|v| !v.is_empty())
}

fn unescape(text: &str) -> String {
    text.replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&amp;", "&")
}

/// Préférences des installations de SQL Developer (`o.sqldeveloper*/product-preferences.xml`).
fn sql_developer_preferences(path: &Path, places: &Places) -> Vec<String> {
    sql_developer_systems(path, places)
        .iter()
        .flat_map(|system| children(system, "o.sqldeveloper"))
        .filter_map(|dir| std::fs::read_to_string(dir.join("product-preferences.xml")).ok())
        .collect()
}

/// Sel et nombre de tours de PBEWithMD5AndDES, comme SQL Developer (version 4 et suivantes).
const SQLDEV_SALT: [u8; 8] = [0x05, 0x13, 0x99, 0x42, 0x93, 0x72, 0xe8, 0xad];
const SQLDEV_ROUNDS: usize = 42;

/// DES-CBC puis bourrage PKCS#5 vérifié : `None` si la clé n'est pas la bonne.
fn des_cbc(key: &[u8], iv: &[u8], data: &[u8]) -> Option<String> {
    use cbc::cipher::{block_padding::NoPadding, BlockModeDecrypt, KeyIvInit};
    if data.is_empty() || !data.len().is_multiple_of(8) {
        return None;
    }
    let mut buffer = data.to_vec();
    let plain = cbc::Decryptor::<des::Des>::new_from_slices(key, iv)
        .ok()?
        .decrypt_padded::<NoPadding>(&mut buffer)
        .ok()?;
    let pad = *plain.last()? as usize;
    if pad == 0
        || pad > 8
        || plain[plain.len() - pad..]
            .iter()
            .any(|&b| b as usize != pad)
    {
        return None;
    }
    String::from_utf8(plain[..plain.len() - pad].to_vec())
        .ok()
        .filter(|p| !p.chars().any(char::is_control))
}

/// Mot de passe chiffré par SQL Developer : version 4 et suivantes (Base64, clé dérivée de
/// `key` : `db.system.id` du poste ou clé de l'export), ou version 3 (hexadécimal commençant
/// par 05, clé incluse).
fn sql_developer_password(encrypted: &str, keys: &[String]) -> Option<String> {
    use base64::Engine;
    use md5::{Digest, Md5};
    let encrypted = encrypted.trim();
    if let Ok(data) = base64::engine::general_purpose::STANDARD.decode(encrypted) {
        for key in keys {
            let mut derived = [key.as_bytes(), &SQLDEV_SALT].concat();
            for _ in 0..SQLDEV_ROUNDS {
                derived = Md5::digest(&derived).to_vec();
            }
            if let Some(plain) = des_cbc(&derived[..8], &derived[8..16], &data) {
                return Some(plain);
            }
        }
    }
    let hex = encrypted.strip_prefix("05")?;
    let bytes: Option<Vec<u8>> = (0..hex.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(hex.get(i..i + 2)?, 16).ok())
        .collect();
    let bytes = bytes?;
    (bytes.len() > 8).then(|| des_cbc(&bytes[..8], &[0; 8], &bytes[8..]))?
}

/// Mots de passe chiffrés d'un fichier de connexions de SQL Developer, par nom de connexion.
fn sql_developer_encrypted(text: &str) -> Vec<(String, String)> {
    if text.trim_start().starts_with('<') {
        // connections.xml : <Reference name="…"> … addrType="password"><Contents>…</Contents>
        return text
            .split("<Reference ")
            .skip(1)
            .filter_map(|reference| {
                let start = reference.find("name=\"")? + 6;
                let name = unescape(&reference[start..start + reference[start..].find('"')?]);
                let at = reference.find("addrType=\"password\"")?;
                let start = at + reference[at..].find("<Contents>")? + 10;
                let end = start + reference[start..].find("</Contents>")?;
                let value = unescape(&reference[start..end]);
                (!value.is_empty()).then_some((name, value))
            })
            .collect();
    }
    let Ok(json) = serde_json::from_str::<serde_json::Value>(text) else {
        return Vec::new();
    };
    let field = |v: &serde_json::Value, key: &str| {
        v.get(key)
            .and_then(|s| s.as_str())
            .map(str::to_string)
            .filter(|s| !s.is_empty())
    };
    json.get("connections")
        .and_then(|c| c.as_array())
        .into_iter()
        .flatten()
        .filter_map(|c| {
            let info = c.get("info")?;
            let name = field(c, "name").or_else(|| field(info, "ConnName"))?;
            Some((name, field(info, "password")?))
        })
        .collect()
}

/// `tnsnames.ora` utilisé par SQL Developer : `TNS_ADMIN`, dossier choisi dans ses
/// préférences, puis `ORACLE_HOME/network/admin`.
fn tnsnames(preferences: &[String]) -> Option<String> {
    let mut dirs: Vec<PathBuf> = std::env::var_os("TNS_ADMIN")
        .map(PathBuf::from)
        .into_iter()
        .collect();
    dirs.extend(
        preferences
            .iter()
            .filter_map(|p| preference(p, "TNS_NAMES_DIRECTORY"))
            .map(PathBuf::from),
    );
    dirs.extend(
        std::env::var_os("ORACLE_HOME").map(|h| PathBuf::from(h).join("network").join("admin")),
    );
    dirs.iter()
        .find_map(|dir| files::read(&dir.join("tnsnames.ora")).ok())
        .map(|f| f.text)
}

/// Voisins d'un fichier de SQL Developer : `tnsnames.ora`, mots de passe déchiffrés (par nom
/// de connexion) et nombre de mots de passe restés chiffrés (clé d'export à demander).
fn sql_developer(path: &Path, text: &str, places: &Places, key: Option<&str>) -> Vec<Companion> {
    let preferences = sql_developer_preferences(path, places);
    let mut keys: Vec<String> = key.map(str::to_string).into_iter().collect();
    keys.extend(
        preferences
            .iter()
            .filter_map(|p| preference(p, "db.system.id")),
    );
    let mut passwords = serde_json::Map::new();
    let mut locked = 0;
    for (name, encrypted) in sql_developer_encrypted(text) {
        match sql_developer_password(&encrypted, &keys) {
            Some(password) => {
                passwords.insert(name, password.into());
            }
            None => locked += 1,
        }
    }
    let text = |name: &str, text: String| Companion {
        name: name.into(),
        text: Some(text),
        bytes: None,
    };
    let mut out = vec![
        text(
            "sqldeveloper-passwords.json",
            serde_json::Value::Object(passwords).to_string(),
        ),
        text("sqldeveloper-locked", locked.to_string()),
    ];
    out.extend(tnsnames(&preferences).map(|t| text("tnsnames.ora", t)));
    out
}

/// Serveurs enregistrés dans la base SQLite de pgAdmin 4, au format de son export.
async fn pgadmin_servers(path: &Path) -> Result<String, Error> {
    if !path.is_file() {
        return Err(err!(FileNotFound).subject(path.display().to_string()));
    }
    let config = ConnectionConfig {
        id: String::new(),
        name: "pgAdmin".into(),
        provider: Provider::Sqlite,
        host: String::new(),
        port: None,
        database: String::new(),
        username: String::new(),
        file: path.display().to_string(),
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
        ssh: None,
    };
    let mut driver = datanuki_core::driver::connect(&config, None).await?;
    const QUERY: &str = "SELECT s.id, s.name, s.host, s.port, s.maintenance_db, s.username, \
         g.name, {ssl} FROM server s LEFT JOIN servergroup g ON g.id = s.servergroup_id";
    // ssl_mode : colonne des anciennes versions (les récentes rangent les paramètres en JSON).
    let result = match driver
        .execute(&QUERY.replace("{ssl}", "s.ssl_mode"), 10_000)
        .await
    {
        Ok(result) => result,
        Err(_) => {
            driver
                .execute(&QUERY.replace("{ssl}", "NULL"), 10_000)
                .await?
        }
    };
    let text = |v: Option<&Value>| match v {
        Some(Value::Text(t)) => t.clone(),
        Some(Value::Int(i)) => i.to_string(),
        _ => String::new(),
    };
    let mut servers = serde_json::Map::new();
    for row in &result.rows {
        let mut server = serde_json::Map::new();
        for (i, key) in [
            (1, "Name"),
            (2, "Host"),
            (4, "MaintenanceDB"),
            (5, "Username"),
            (6, "Group"),
            (7, "SSLMode"),
        ] {
            server.insert(key.into(), text(row.get(i)).into());
        }
        if let Some(Value::Int(port)) = row.get(3) {
            server.insert("Port".into(), (*port).into());
        }
        servers.insert(text(row.first()), server.into());
    }
    Ok(serde_json::json!({ "Servers": servers }).to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn touch(path: &Path, text: &str) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }

    /// Poste Linux fictif dont le dossier personnel est `root/home`.
    fn places(root: &Path) -> Places {
        let home = root.join("home");
        Places {
            os: Os::Linux,
            home: Some(home.clone()),
            appdata: None,
            config: Some(home.join(".config")),
            data: Some(home.join(".local/share")),
        }
    }

    #[test]
    fn mots_de_passe_de_sql_developer() {
        // Exemples publiés de sqldeveloperpassworddecryptor (versions 3 et 4 et suivantes).
        assert_eq!(
            sql_developer_password("054D4844D8549C0DB78EE1A98FE4E085B8A484D20A81F7DCF8", &[])
                .as_deref(),
            Some("password")
        );
        let key = "6b2f64b2-e83e-49a5-9abf-cb2cd7e3a9ee".to_string();
        assert_eq!(
            sql_developer_password("Shz0tQgqkuAfLy65s21gTVD7wacDYwG6", &["autre".into(), key])
                .as_deref(),
            Some("s4gswagswaag!5465636MP")
        );
        // Mauvaise clé : rien plutôt qu'un mot de passe faux.
        assert_eq!(
            sql_developer_password("Shz0tQgqkuAfLy65s21gTVD7wacDYwG6", &["autre".into()]),
            None
        );
    }

    #[tokio::test]
    async fn sql_developer_cle_du_poste_et_tnsnames() {
        let root = tempfile::tempdir().unwrap();
        let system = root.path().join("home/.sqldeveloper/system23.1.0");
        let admin = root.path().join("oracle/network/admin");
        touch(
            &admin.join("tnsnames.ora"),
            "DWH = (DESCRIPTION = (ADDRESS = (HOST = dwh)))",
        );
        touch(
            &system.join("o.sqldeveloper/product-preferences.xml"),
            &format!(
                "<preferences><hash n=\"DBConfig\"><value n=\"TNS_NAMES_DIRECTORY\" v=\"{}\"/>\
                 </hash><value n=\"db.system.id\" v=\"6b2f64b2-e83e-49a5-9abf-cb2cd7e3a9ee\"/>\
                 </preferences>",
                admin.display()
            ),
        );
        let path = system.join("o.jdeveloper.db.connection.24.2.0/connections.json");
        touch(
            &path,
            r#"{"connections":[
                {"name":"RH","info":{"RaptorConnectionType":"Oracle","password":"Shz0tQgqkuAfLy65s21gTVD7wacDYwG6"}},
                {"name":"Export","info":{"RaptorConnectionType":"Oracle","password":"AAAAAAAAAAA="}},
                {"name":"Sans","info":{"RaptorConnectionType":"Oracle"}}]}"#,
        );
        let file = read(&path, &places(root.path()), None).await.unwrap();
        let companion = |name: &str| {
            file.companions
                .iter()
                .find(|c| c.name == name)
                .and_then(|c| c.text.clone())
                .unwrap_or_default()
        };
        assert_eq!(
            companion("sqldeveloper-passwords.json"),
            r#"{"RH":"s4gswagswaag!5465636MP"}"#
        );
        assert_eq!(companion("sqldeveloper-locked"), "1");
        if std::env::var_os("TNS_ADMIN").is_none() {
            assert!(companion("tnsnames.ora").starts_with("DWH ="));
        }

        // Export choisi à la main, hors de SQL Developer : mots de passe chiffrés par la clé
        // saisie à l'export (même algorithme, la clé tient lieu de db.system.id).
        let export = root.path().join("Documents/sauvegarde-connexions.json");
        touch(
            &export,
            r#"{"connections":[{"name":"RH","info":{"RaptorConnectionType":"Oracle","password":"Shz0tQgqkuAfLy65s21gTVD7wacDYwG6"}}]}"#,
        );
        let other = tempfile::tempdir().unwrap();
        let locked = read(&export, &places(other.path()), None).await.unwrap();
        assert!(locked
            .companions
            .iter()
            .any(|c| c.name == "sqldeveloper-locked" && c.text.as_deref() == Some("1")));
        let unlocked = read(
            &export,
            &places(other.path()),
            Some("6b2f64b2-e83e-49a5-9abf-cb2cd7e3a9ee"),
        )
        .await
        .unwrap();
        assert!(unlocked
            .companions
            .iter()
            .any(|c| c.name == "sqldeveloper-passwords.json"
                && c.text.as_deref() == Some(r#"{"RH":"s4gswagswaag!5465636MP"}"#)));

        // Ancien format XML : même lecture.
        let xml = r#"<References><Reference name="HR &amp; co" className="x">
            <RefAddresses><StringRefAddr addrType="password"><Contents>054D4844D8549C0DB78EE1A98FE4E085B8A484D20A81F7DCF8</Contents></StringRefAddr></RefAddresses>
            </Reference></References>"#;
        assert_eq!(
            sql_developer_encrypted(xml),
            [(
                "HR & co".to_string(),
                "054D4844D8549C0DB78EE1A98FE4E085B8A484D20A81F7DCF8".to_string()
            )]
        );
    }

    #[test]
    fn emplacements_linux_et_windows() {
        let root = tempfile::tempdir().unwrap();
        let home = root.path().join("home");
        let linux = Places {
            os: Os::Linux,
            home: Some(home.clone()),
            appdata: None,
            config: Some(home.join(".config")),
            data: Some(home.join(".local/share")),
        };
        touch(
            &home.join(
                ".sqldeveloper/system23.1.0/o.jdeveloper.db.connection.24.2.0/connections.json",
            ),
            "{}",
        );
        touch(
            &home.join(".local/share/DBeaverData/workspace6/General/.dbeaver/data-sources.json"),
            "{}",
        );
        touch(
            &home.join(".config/JetBrains/DataGrip2024.2/options/dataSources.xml"),
            "<data-source/>",
        );
        // Réglages de VS Code sans connexion mssql : ignorés.
        touch(&home.join(".config/Code/User/settings.json"), "{}");
        touch(&home.join(".pgadmin/pgadmin4.db"), "");
        // tnsnames.ora du client Oracle de la machine de test : hors de ce test.
        let mut tools: Vec<&str> = find(&linux)
            .iter()
            .map(|s| s.tool)
            .filter(|t| *t != "tnsnames")
            .collect();
        tools.sort();
        assert_eq!(tools, ["datagrip", "dbeaver", "pgadmin", "sql-developer"]);

        let appdata = root.path().join("AppData/Roaming");
        let windows = Places {
            os: Os::Windows,
            home: Some(root.path().join("user")),
            appdata: Some(appdata.clone()),
            config: None,
            data: None,
        };
        touch(
            &appdata.join("Microsoft/SQL Server Management Studio/RegSrvr.xml"),
            "<model/>",
        );
        touch(&appdata.join("MySQL/Workbench/connections.xml"), "<data/>");
        touch(
            &appdata.join("azuredatastudio/User/settings.json"),
            "{\"datasource.connections\": []}",
        );
        touch(
            &appdata.join("Quest Software/Toad for Oracle/16.1/User Files/Connections.xml"),
            "<Connections/>",
        );
        // tnsnames.ora du client Oracle de la machine de test : hors de ce test.
        let mut tools: Vec<&str> = find(&windows)
            .iter()
            .map(|s| s.tool)
            .filter(|t| *t != "tnsnames")
            .collect();
        tools.sort();
        assert_eq!(
            tools,
            ["azure-data-studio", "mysql-workbench", "ssms", "toad"]
        );
    }

    #[tokio::test]
    async fn archive_de_sqlcl_cle_demandee() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("connexions.backup");
        std::fs::write(&path, include_bytes!("../testdata/sqlcl-exemple.backup")).unwrap();
        let places = places(dir.path());
        let companion = |file: &ImportFile, name: &str| {
            file.companions
                .iter()
                .find(|c| c.name == name)
                .and_then(|c| c.text.clone())
                .unwrap_or_default()
        };
        // Sans clé, ou avec une mauvaise : liste vide, clé demandée.
        for key in [None, Some("mauvaise")] {
            let file = read(&path, &places, key).await.unwrap();
            assert!(file.text.contains("\"connections\":[]"));
            assert_eq!(companion(&file, "sqldeveloper-locked"), "1");
            assert_eq!(companion(&file, "sqlcl-archive"), "1");
        }
        let file = read(&path, &places, Some("Datanuki-Exemple-2026"))
            .await
            .unwrap();
        assert_eq!(companion(&file, "sqldeveloper-locked"), "0");
        assert!(file.text.contains("ora-admin.exemple.local"));
        assert!(companion(&file, "sqldeveloper-passwords.json").contains("Secret_RH1"));
    }

    #[tokio::test]
    async fn voisins_et_base_de_pgadmin() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join(".dbeaver");
        touch(&dir.join("data-sources.json"), "{\"connections\": {}}");
        std::fs::write(dir.join("credentials-config.json"), [1u8, 2, 3]).unwrap();
        let file = read(&dir.join("data-sources.json"), &places(root.path()), None)
            .await
            .unwrap();
        assert_eq!(file.companions[0].bytes.as_deref(), Some(&[1u8, 2, 3][..]));

        // Base de pgAdmin : tables `server` et `servergroup` (colonnes utiles seulement).
        let db = root.path().join("pgadmin4.db");
        let config = ConnectionConfig {
            id: String::new(),
            name: String::new(),
            provider: Provider::Sqlite,
            host: String::new(),
            port: None,
            database: String::new(),
            username: String::new(),
            file: db.display().to_string(),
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
            ssh: None,
        };
        std::fs::write(&db, b"").unwrap();
        let mut driver = datanuki_core::driver::connect(&config, None).await.unwrap();
        for sql in [
            "CREATE TABLE servergroup (id INTEGER PRIMARY KEY, name TEXT)",
            "CREATE TABLE server (id INTEGER PRIMARY KEY, servergroup_id INTEGER, name TEXT, \
             host TEXT, port INTEGER, maintenance_db TEXT, username TEXT)",
            "INSERT INTO servergroup VALUES (1, 'Recette')",
            "INSERT INTO server VALUES (7, 1, 'Boutique', 'pg-recette', 5433, 'boutique', 'app')",
        ] {
            driver.execute(sql, 1).await.unwrap();
        }
        drop(driver);
        let file = read(&db, &places(root.path()), None).await.unwrap();
        let json: serde_json::Value = serde_json::from_str(&file.text).unwrap();
        assert_eq!(json["Servers"]["7"]["Host"], "pg-recette");
        assert_eq!(json["Servers"]["7"]["Port"], 5433);
        assert_eq!(json["Servers"]["7"]["Group"], "Recette");
    }
}
