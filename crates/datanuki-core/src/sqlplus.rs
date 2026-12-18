//! SQL*Plus dans le panneau Terminal (#112) : arguments de la ligne de commande, script de
//! départ et jeu de caractères du client. Le programme est lancé par l'application
//! (`src-tauri/src/terminal.rs`) ; ici, rien que du texte, testable seul.
//!
//! Le mot de passe n'est **jamais** sur la ligne de commande (lisible par les autres comptes du
//! poste, gardé par l'historique) : `sqlplus -L compte@"adresse"` le demande à l'invite
//! « Enter password: », où l'application l'écrit, une fois l'écho coupé.

use crate::drivers::oracle::Login;
use crate::types::{ConnectionConfig, OraclePrivilege, Provider};
use crate::{err, Result};

/// Invite de SQL*Plus qui attend le mot de passe (casse ignorée).
pub const PASSWORD_PROMPT: &str = "enter password:";

/// Lancement de SQL*Plus connecté à une base.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SqlPlusLogin {
    /// Arguments du programme (sans mot de passe).
    pub args: Vec<String>,
    /// SQL*Plus demandera un mot de passe (pas d'authentification par le système).
    pub password: bool,
    /// Script lancé une fois connecté (`@fichier`) : schéma courant de la connexion.
    pub start: Option<String>,
}

/// SQL*Plus sans connexion (`CONNECT` à taper soi-même).
pub fn generic_args() -> Vec<String> {
    vec!["/nolog".into()]
}

fn privilege_name(privilege: OraclePrivilege) -> &'static str {
    match privilege {
        OraclePrivilege::Sysdba => "sysdba",
        OraclePrivilege::Sysoper => "sysoper",
        OraclePrivilege::Sysbackup => "sysbackup",
        OraclePrivilege::Sysdg => "sysdg",
        OraclePrivilege::Syskm => "syskm",
        OraclePrivilege::Sysrac => "sysrac",
        OraclePrivilege::Sysasm => "sysasm",
    }
}

/// Nom d'objet Oracle : un nom simple désigne sa version en majuscules (« hr » : HR) ; un
/// autre est gardé tel quel, entre guillemets (comme `use_schema` du pilote).
pub fn oracle_name(name: &str) -> String {
    let simple = name
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '$' | '#'))
        && name.starts_with(|c: char| c.is_ascii_alphabetic());
    if simple {
        name.to_ascii_uppercase()
    } else {
        format!("\"{}\"", name.replace('"', "\"\""))
    }
}

/// Compte sur la ligne de commande de SQL*Plus : tel quel s'il est simple (SQL*Plus le met
/// en majuscules comme le pilote), sinon entre guillemets.
fn account(user: &str) -> String {
    if user
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '$' | '#'))
    {
        user.to_string()
    } else {
        format!("\"{}\"", user.replace('"', ""))
    }
}

/// SQL*Plus connecté à la base de `config` (déjà passée par son tunnel SSH s'il y en a un) :
/// même adresse que le pilote (descripteur, EZConnect, alias TNS résolu), même compte et
/// même privilège.
pub fn connected(config: &ConnectionConfig) -> Result<SqlPlusLogin> {
    if config.provider != Provider::Oracle {
        return Err(err!(TerminalProfile).subject("sqlplus"));
    }
    let login = Login::new(config, "")?;
    let address = login.connect_string.trim();
    // Guillemets : SQL*Plus lit l'adresse d'un bloc (descripteur avec parenthèses, `//hôte`).
    if address.contains('"') {
        return Err(err!(InvalidConnectionString).subject("sqlplus"));
    }
    let logon = if login.external {
        format!("/@\"{address}\"")
    } else {
        let user = login.user.trim();
        if user.is_empty() {
            return Err(err!(MissingParameter).subject("username"));
        }
        format!("{}@\"{address}\"", account(user))
    };
    let mut args = vec!["-L".to_string(), logon];
    if let Some(privilege) = login.privilege {
        args.push("as".into());
        args.push(privilege_name(privilege).into());
    }
    let start = config
        .schema
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|schema| {
            format!(
                "ALTER SESSION SET CURRENT_SCHEMA = {};\n",
                oracle_name(schema)
            )
        });
    Ok(SqlPlusLogin {
        args,
        password: !login.external,
        start,
    })
}

/// Script de départ sur la ligne de commande : `@chemin`, **sans** guillemets (un argument à
/// lui seul, espaces compris ; entre guillemets, SQL*Plus répond « SP2-0310: unable to open
/// file "" », vérifié avec SQL*Plus 23.26).
pub fn start_arg(path: &str) -> String {
    format!("@{path}")
}

/// Appel d'un script **dans** un script : `@"chemin"` (guillemets obligatoires s'il y a des
/// espaces).
fn script_call(path: &str) -> String {
    format!("@\"{path}\"")
}

/// Script lancé par « Exécuter dans SQL*Plus » : texte d'une feuille (lu par SQL*Plus avec ses
/// propres règles : `;` ou `/` terminent les instructions), ou fichier `.sql` appelé par `@`
/// (chemin, ou nom seul quand SQL*Plus est lancé dans son dossier : ses `@@` le suivent).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Script<'a> {
    Text(&'a str),
    File(&'a str),
}

/// Script de départ : schéma courant (`SqlPlusLogin::start`), puis le script demandé ;
/// `None` s'il n'y a rien à lancer. SQL*Plus reste ouvert à la fin, sauf `EXIT` du script.
pub fn start_script(start: Option<&str>, script: Option<Script>) -> Result<Option<String>> {
    let mut text = start.unwrap_or_default().to_string();
    match script {
        Some(Script::File(path)) => {
            // `@"…"` : un guillemet dans le chemin couperait l'argument.
            if path.contains('"') || path.trim().is_empty() {
                return Err(err!(FileNotAllowed).subject(path));
            }
            text.push_str(&script_call(path));
            text.push('\n');
        }
        Some(Script::Text(body)) => {
            let body = body.trim_end();
            if !body.is_empty() {
                text.push_str(body);
                text.push('\n');
            }
        }
        None => {}
    }
    Ok((!text.is_empty()).then_some(text))
}

/// `NLS_LANG` du client : langue et territoire de l'utilisateur gardés (messages, dates),
/// jeu de caractères remplacé par celui du terminal.
pub fn nls_lang(current: Option<&str>, charset: &str) -> String {
    let current = current.map(str::trim).unwrap_or_default();
    let language = current.split('.').next().unwrap_or_default().trim();
    format!("{language}.{charset}")
}

/// Jeu de caractères Oracle d'une page de code de la console Windows (celle du terminal
/// ouvert par ConPTY : la page OEM du système) ; `None` : inconnu, `NLS_LANG` laissé tel quel.
pub fn charset_of_code_page(code_page: u32) -> Option<&'static str> {
    Some(match code_page {
        65001 => "AL32UTF8",
        437 => "US8PC437",
        737 => "EL8PC737",
        775 => "BLT8PC775",
        850 => "WE8PC850",
        852 => "EE8PC852",
        857 => "TR8PC857",
        858 => "WE8PC858",
        866 => "RU8PC866",
        932 => "JA16SJIS",
        936 => "ZHS16GBK",
        949 => "KO16MSWIN949",
        950 => "ZHT16MSWIN950",
        1252 => "WE8MSWIN1252",
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn config(extra: serde_json::Value) -> ConnectionConfig {
        let mut base = serde_json::json!({
            "id": "c1",
            "name": "RH",
            "provider": "oracle",
            "host": "db.local",
            "port": 1521,
            "database": "ORCLPDB1",
            "username": "hr",
        });
        base.as_object_mut()
            .unwrap()
            .extend(extra.as_object().unwrap().clone());
        serde_json::from_value(base).unwrap()
    }

    #[test]
    fn connexion_par_les_champs() {
        let login = connected(&config(serde_json::json!({}))).unwrap();
        assert_eq!(login.args, ["-L", "hr@\"//db.local:1521/ORCLPDB1\""]);
        assert!(login.password);
        assert_eq!(login.start, None);
        // Jamais de mot de passe : aucun argument ne contient « / » après le compte.
        assert!(login.args.iter().all(|a| !a.contains("hr/")));
    }

    #[test]
    fn sid_privilege_et_schema() {
        let login = connected(&config(serde_json::json!({
            "sid": true,
            "username": "sys as sysdba",
            "schema": "app_owner",
        })))
        .unwrap();
        assert_eq!(
            login.args,
            [
                "-L",
                "sys@\"(DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=db.local)(PORT=1521))(CONNECT_DATA=(SID=ORCLPDB1)))\"",
                "as",
                "sysdba"
            ]
        );
        assert_eq!(
            login.start.as_deref(),
            Some("ALTER SESSION SET CURRENT_SCHEMA = APP_OWNER;\n")
        );
        let login = connected(&config(serde_json::json!({ "privilege": "sysoper" }))).unwrap();
        assert_eq!(login.args[2..], ["as", "sysoper"]);
    }

    #[test]
    fn chaine_gardee_et_systeme() {
        let login = connected(&config(serde_json::json!({
            "connectionString": "db.local:1522/PDB2",
            "username": "Compte Spécial",
        })))
        .unwrap();
        assert_eq!(login.args[1], "\"Compte Spécial\"@\"db.local:1522/PDB2\"");
        let login = connected(&config(serde_json::json!({ "integrated": true }))).unwrap();
        assert_eq!(login.args, ["-L", "/@\"//db.local:1521/ORCLPDB1\""]);
        assert!(!login.password);
    }

    #[test]
    fn refus() {
        let e = connected(&config(serde_json::json!({ "provider": "postgres" }))).unwrap_err();
        assert_eq!(e.code, crate::ErrorCode::TerminalProfile);
        let e = connected(&config(serde_json::json!({ "username": "" }))).unwrap_err();
        assert_eq!(e.code, crate::ErrorCode::MissingParameter);
        let e = connected(&config(serde_json::json!({ "connectionString": "a\"b" }))).unwrap_err();
        assert_eq!(e.code, crate::ErrorCode::InvalidConnectionString);
    }

    #[test]
    fn script_de_depart() {
        let schema = Some("ALTER SESSION SET CURRENT_SCHEMA = HR;\n");
        assert_eq!(start_script(None, None).unwrap(), None);
        assert_eq!(start_script(schema, None).unwrap().as_deref(), schema);
        assert_eq!(
            start_script(schema, Some(Script::Text("select 1 from dual;\n\n")))
                .unwrap()
                .as_deref(),
            Some("ALTER SESSION SET CURRENT_SCHEMA = HR;\nselect 1 from dual;\n")
        );
        assert_eq!(
            start_script(None, Some(Script::Text("  \n"))).unwrap(),
            None
        );
        assert_eq!(
            start_script(None, Some(Script::File("/srv/scripts/déploie v2.sql")))
                .unwrap()
                .as_deref(),
            Some("@\"/srv/scripts/déploie v2.sql\"\n")
        );
        let e = start_script(None, Some(Script::File("a\"b.sql"))).unwrap_err();
        assert_eq!(e.code, crate::ErrorCode::FileNotAllowed);
    }

    #[test]
    fn noms_et_jeu_de_caracteres() {
        assert_eq!(oracle_name("hr"), "HR");
        assert_eq!(oracle_name("Mixed Case"), "\"Mixed Case\"");
        assert_eq!(oracle_name("1abc"), "\"1abc\"");
        assert_eq!(start_arg("/tmp/a b.sql"), "@/tmp/a b.sql");
        assert_eq!(nls_lang(None, "AL32UTF8"), ".AL32UTF8");
        assert_eq!(
            nls_lang(Some("FRENCH_FRANCE.WE8MSWIN1252"), "AL32UTF8"),
            "FRENCH_FRANCE.AL32UTF8"
        );
        assert_eq!(
            nls_lang(Some("AMERICAN_AMERICA"), "WE8PC850"),
            "AMERICAN_AMERICA.WE8PC850"
        );
        assert_eq!(charset_of_code_page(850), Some("WE8PC850"));
        assert_eq!(charset_of_code_page(65001), Some("AL32UTF8"));
        assert_eq!(charset_of_code_page(12345), None);
        assert_eq!(generic_args(), ["/nolog"]);
    }
}
