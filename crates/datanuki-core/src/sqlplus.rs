//! SQL*Plus dans le panneau Terminal (#112) : arguments de la ligne de commande, script de
//! départ et jeu de caractères du client. Le programme est lancé par l'application
//! (`src-tauri/src/terminal.rs`) ; ici, rien que du texte, testable seul.
//!
//! Le mot de passe n'est **jamais** sur la ligne de commande (lisible par les autres comptes du
//! poste, gardé par l'historique) : `sqlplus -L compte@"adresse"` le demande à l'invite
//! « Enter password: » (« Entrez le mot de passe : » selon la langue de `NLS_LANG`,
//! `password_prompt`), où l'application l'écrit (`password_answer`), une fois l'écho coupé.

use crate::drivers::oracle::Login;
use crate::types::{ConnectionConfig, OraclePrivilege, Provider};
use crate::{err, Result};

/// Invite de SQL*Plus qui attend le mot de passe (casse ignorée), sans traduction.
pub const PASSWORD_PROMPT: &str = "enter password:";

/// Invites traduites : langue de `NLS_LANG`, suffixe du fichier de messages (`sp2f.msb`), texte
/// (sans l'espace de fin). Relevées en lançant SQL*Plus 23.26 dans chaque langue (coréen et chinois
/// traditionnel : lues dans son fichier de messages) ; les langues absentes gardent l'anglais.
const PASSWORD_PROMPTS: &[(&str, &str, &str)] = &[
    ("FRENCH", "f", "Entrez le mot de passe :"),
    ("CANADIAN FRENCH", "f", "Entrez le mot de passe :"),
    ("GERMAN", "d", "Kennwort eingeben:"),
    ("GERMAN DIN", "d", "Kennwort eingeben:"),
    ("SPANISH", "e", "Introduzca la contraseña:"),
    ("LATIN AMERICAN SPANISH", "e", "Introduzca la contraseña:"),
    ("MEXICAN SPANISH", "e", "Introduzca la contraseña:"),
    ("ITALIAN", "i", "Immettere la password:"),
    ("PORTUGUESE", "pt", "Introduzir senha:"),
    ("BRAZILIAN PORTUGUESE", "ptb", "Informe a senha:"),
    ("DUTCH", "nl", "Voer wachtwoord in:"),
    ("DANISH", "dk", "Angiv password   :"),
    ("NORWEGIAN", "n", "Angi passord:"),
    ("SWEDISH", "s", "Ange lösenord:"),
    ("FINNISH", "sf", "Anna tunnussana:"),
    ("POLISH", "pl", "Proszę podać hasło:"),
    ("CZECH", "cs", "Zadejte heslo:"),
    ("SLOVAK", "sk", "Zadajte heslo:"),
    ("HUNGARIAN", "hu", "Adja meg a jelszót:"),
    ("ROMANIAN", "ro", "Introduceţi parola:"),
    ("GREEK", "el", "Δώστε τον κωδικό πρόσβασης:"),
    ("TURKISH", "tr", "Parolayı girin:"),
    ("RUSSIAN", "ru", "Введите пароль:"),
    ("ARABIC", "ar", "أدخل كلمة السر:"),
    ("EGYPTIAN", "ar", "أدخل كلمة السر:"),
    ("HEBREW", "iw", "רשום סיסמה:"),
    ("JAPANESE", "ja", "パスワードを入力してください:"),
    ("KOREAN", "ko", "비밀번호 입력:"),
    ("SIMPLIFIED CHINESE", "zhs", "输入口令:"),
    ("TRADITIONAL CHINESE", "zht", "輸入密碼:"),
    ("THAI", "th", "ป้อนรหัสผ่าน:"),
];

/// Invite du mot de passe d'un SQL*Plus lancé avec ce `NLS_LANG`. `translated(suffixe)` : ce
/// SQL*Plus a-t-il les messages de cette langue (choisies à l'installation d'un client complet) ?
/// Sinon, il parle anglais.
pub fn password_prompt(nls_lang: Option<&str>, translated: impl Fn(&str) -> bool) -> &'static str {
    let language = nls_lang
        .unwrap_or_default()
        .split(['_', '.'])
        .next()
        .unwrap_or_default()
        .trim();
    PASSWORD_PROMPTS
        .iter()
        .find(|(name, _, _)| name.eq_ignore_ascii_case(language))
        .filter(|(_, suffix, _)| translated(suffix))
        .map_or(PASSWORD_PROMPT, |(_, _, prompt)| prompt)
}

/// Fin d'une invite après son dernier accent (« contraseña: » : « a: »), pour une console qui n'est
/// pas encore sur la page de code de SQL*Plus (`ConsoleCharset::switch`, changée une fois connecté) :
/// les accents y arrivent déformés (« contrase±a: », vérifié sous Windows). Invite rendue
/// entière si cette fin n'a pas de lettre (alphabets non latins).
pub fn prompt_end(prompt: &'static str) -> &'static str {
    let end = prompt
        .char_indices()
        .rev()
        .find(|(_, c)| !c.is_ascii())
        .map_or(prompt, |(i, c)| &prompt[i + c.len_utf8()..]);
    if end.contains(|c: char| c.is_ascii_alphabetic()) {
        end
    } else {
        prompt
    }
}

/// Mot de passe tel que SQL*Plus le lit à son invite. Il y cherche la syntaxe de `CONNECT` :
/// `@` y commence une adresse, `/` ou une espace une option (« ORA-12154 », « SP2-0306 ») ;
/// entre guillemets, le mot de passe est pris en entier (vérifié avec SQL*Plus 23.26). Un
/// guillemet, qu'Oracle interdit dans un mot de passe : l'utilisateur les a déjà mis.
pub fn password_answer(password: &str) -> String {
    let simple = password
        .chars()
        .all(|c| c.is_alphanumeric() || matches!(c, '_' | '$' | '#'));
    if simple || password.contains('"') {
        password.to_string()
    } else {
        format!("\"{password}\"")
    }
}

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

/// Console de SQL*Plus sous Windows : page de code et jeu de caractères Oracle qui vont ensemble.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ConsoleCharset {
    pub code_page: u32,
    pub charset: &'static str,
    /// La console n'est pas sur cette page : `code_page_command` en tête du script de départ.
    pub switch: bool,
}

/// Jeu de caractères de SQL*Plus pour une console sur la page OEM `oem`. Instant Client Basic
/// Light n'accepte qu'US7ASCII, WE8DEC, WE8ISO8859P1, WE8MSWIN1252 et l'Unicode ; toute page
/// OEM lui fait refuser la connexion (« ORA-12735: Instant Client Light: unsupported client
/// character set »). La console passe alors en Windows-1252 (Europe de l'Ouest, Amériques : la
/// saisie des accents y est sûre), ailleurs en UTF-8. `None` : page inconnue, `NLS_LANG` laissé
/// tel quel.
pub fn console_charset(oem: u32, light: bool) -> Option<ConsoleCharset> {
    let known = charset_of_code_page(oem);
    if !light || matches!(oem, 1252 | 65001) {
        return known.map(|charset| ConsoleCharset {
            code_page: oem,
            charset,
            switch: false,
        });
    }
    let (code_page, charset) = match oem {
        437 | 850 | 858 | 860 | 861 | 863 | 865 => (1252, "WE8MSWIN1252"),
        _ => (65001, "AL32UTF8"),
    };
    Some(ConsoleCharset {
        code_page,
        charset,
        switch: true,
    })
}

/// Commande SQL*Plus qui change la page de code de sa console (partagée avec le programme
/// `chcp` lancé par `HOST`) ; refusée (compte limité), seuls les accents s'affichent mal.
pub fn code_page_command(code_page: u32) -> String {
    format!("HOST chcp {code_page} >nul\n")
}

/// Le dossier d'Instant Client est-il celui d'un client « Basic Light » ? Ses données de
/// langue sont dans `oraociicus*.dll` (`libociicus.*`), celles du client complet dans
/// `oraociei*.dll` (`libociei.*`).
pub fn is_light_client<'a>(files: impl IntoIterator<Item = &'a str>) -> bool {
    let (mut light, mut full) = (false, false);
    for file in files {
        let name = file.to_ascii_lowercase();
        light |= name.starts_with("oraociicus") || name.starts_with("libociicus");
        full |= name.starts_with("oraociei") || name.starts_with("libociei");
    }
    light && !full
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
    fn invite_selon_la_langue() {
        let all = |_: &str| true;
        assert_eq!(password_prompt(None, all), PASSWORD_PROMPT);
        assert_eq!(password_prompt(Some(".AL32UTF8"), all), PASSWORD_PROMPT);
        assert_eq!(
            password_prompt(Some("AMERICAN_AMERICA.WE8PC850"), all),
            PASSWORD_PROMPT
        );
        for lang in [
            "FRENCH_FRANCE.WE8PC850",
            "french",
            "Canadian French_Canada",
            "FRENCH.AL32UTF8",
        ] {
            assert_eq!(password_prompt(Some(lang), all), "Entrez le mot de passe :");
        }
        // Client installé sans cette langue : messages en anglais.
        assert_eq!(
            password_prompt(Some("FRENCH_FRANCE.WE8PC850"), |suffix| suffix != "f"),
            PASSWORD_PROMPT
        );
    }

    #[test]
    fn fin_d_invite_sans_accent() {
        assert_eq!(prompt_end(PASSWORD_PROMPT), PASSWORD_PROMPT);
        assert_eq!(
            prompt_end("Entrez le mot de passe :"),
            "Entrez le mot de passe :"
        );
        assert_eq!(prompt_end("Introduzca la contraseña:"), "a:");
        assert_eq!(prompt_end("Ange lösenord:"), "senord:");
        assert_eq!(prompt_end("Введите пароль:"), "Введите пароль:");
    }

    #[test]
    fn mot_de_passe_a_l_invite() {
        for plain in ["tiger", "1Abc", "été1", "a$b_c#1"] {
            assert_eq!(password_answer(plain), plain);
        }
        assert_eq!(password_answer("p@ss"), "\"p@ss\"");
        assert_eq!(password_answer("a/b"), "\"a/b\"");
        assert_eq!(password_answer("a as b"), "\"a as b\"");
        assert_eq!(password_answer("\"p@ss\""), "\"p@ss\"");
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

    #[test]
    fn console_du_client_light() {
        let of =
            |oem, light| console_charset(oem, light).map(|c| (c.code_page, c.charset, c.switch));
        // Client complet : la page de la console, telle quelle.
        assert_eq!(of(437, false), Some((437, "US8PC437", false)));
        assert_eq!(of(12345, false), None);
        // Client Light : ORA-12735 avec toute page OEM.
        assert_eq!(of(437, true), Some((1252, "WE8MSWIN1252", true)));
        assert_eq!(of(850, true), Some((1252, "WE8MSWIN1252", true)));
        assert_eq!(of(852, true), Some((65001, "AL32UTF8", true)));
        assert_eq!(of(12345, true), Some((65001, "AL32UTF8", true)));
        assert_eq!(of(1252, true), Some((1252, "WE8MSWIN1252", false)));
        assert_eq!(of(65001, true), Some((65001, "AL32UTF8", false)));
        // Quelle que soit la page, un jeu que le client Light accepte (vérifié avec le vrai).
        for oem in 0..=65001 {
            let charset = console_charset(oem, true).unwrap().charset;
            assert!(matches!(charset, "WE8MSWIN1252" | "AL32UTF8"), "{oem}");
        }
        assert_eq!(code_page_command(1252), "HOST chcp 1252 >nul\n");

        assert!(is_light_client(["oci.dll", "oraociicus.dll"]));
        assert!(is_light_client(["libclntsh.so.19.1", "libociicus.so"]));
        assert!(!is_light_client(["oci.dll", "oraociei19.dll"]));
        assert!(!is_light_client(["oraociicus.dll", "oraociei.dll"]));
        assert!(!is_light_client(["oci.dll"]));
    }
}
