//! Types échangés avec l'interface (sérialisés en camelCase, énumérations en kebab-case).
//! Le miroir TypeScript est `src/lib/types.ts`.

use serde::{Deserialize, Serialize};

/* ── Connexions ──────────────────────────────────────────────────────────── */

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Provider {
    Sqlite,
    Postgres,
    SqlServer,
    Oracle,
    Mysql,
    Mariadb,
    Duckdb,
    /// Salesforce (API REST, SOQL), en lecture seule.
    Salesforce,
}

impl Provider {
    /// Port par défaut du serveur (aucun pour SQLite).
    pub fn default_port(self) -> Option<u16> {
        match self {
            Provider::Sqlite => None,
            Provider::Postgres => Some(5432),
            Provider::SqlServer => Some(1433),
            Provider::Oracle => Some(1521),
            Provider::Mysql | Provider::Mariadb => Some(3306),
            Provider::Duckdb | Provider::Salesforce => None,
        }
    }

    /// Base dans un fichier local (SQLite, DuckDB) plutôt que sur un serveur.
    pub fn is_file(self) -> bool {
        matches!(self, Provider::Sqlite | Provider::Duckdb)
    }

    /// Catégories d'objets d'un schéma, dans l'ordre de l'arborescence.
    pub fn categories(self) -> &'static [ObjectKind] {
        use ObjectKind::*;
        match self {
            Provider::Sqlite => &[Table, View, Index, Trigger],
            Provider::Postgres => &[
                Table,
                View,
                MaterializedView,
                Function,
                Procedure,
                Sequence,
                Type,
                Trigger,
            ],
            Provider::SqlServer => &[
                Table, View, Procedure, Function, Trigger, Sequence, Synonym, Type,
            ],
            Provider::Oracle => &[
                Table,
                View,
                MaterializedView,
                Package,
                Procedure,
                Function,
                Trigger,
                Sequence,
                Synonym,
                Type,
                Index,
                Job,
            ],
            Provider::Mysql => &[Table, View, Procedure, Function, Trigger, Event],
            Provider::Mariadb => &[Table, View, Procedure, Function, Trigger, Event, Sequence],
            Provider::Duckdb => &[Table, View, Function, Sequence, Type, Index],
            Provider::Salesforce => &[Table],
        }
    }
}

/// Chiffrement de la connexion (PostgreSQL, SQL Server).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum SslMode {
    Disable,
    /// TLS si le serveur le propose (sans vérifier le certificat).
    #[default]
    Prefer,
    /// TLS exigé, certificat non vérifié (serveurs internes, certificats auto-signés).
    Require,
    /// TLS exigé, certificat vérifié (autorités du système).
    VerifyFull,
}

/// Privilège d'administration d'une connexion Oracle (`CONNECT … AS SYSDBA`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum OraclePrivilege {
    Sysdba,
    Sysoper,
    Sysbackup,
    Sysdg,
    Syskm,
    Sysrac,
    Sysasm,
}

impl OraclePrivilege {
    /// Privilège d'après son nom (« sysdba », « SYSOPER »…).
    pub fn parse(name: &str) -> Option<Self> {
        Some(match name.trim().to_ascii_lowercase().as_str() {
            "sysdba" => Self::Sysdba,
            "sysoper" => Self::Sysoper,
            "sysbackup" => Self::Sysbackup,
            "sysdg" => Self::Sysdg,
            "syskm" => Self::Syskm,
            "sysrac" => Self::Sysrac,
            "sysasm" => Self::Sysasm,
            _ => return None,
        })
    }
}

/// Paramètres d'une connexion enregistrée. Le mot de passe n'y figure jamais : il est rangé
/// dans le trousseau du système et passé à part à l'ouverture.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionConfig {
    pub id: String,
    pub name: String,
    pub provider: Provider,
    #[serde(default)]
    pub host: String,
    #[serde(default)]
    pub port: Option<u16>,
    /// Base (PostgreSQL, SQL Server) ou nom de service (Oracle ; SID avec `sid`).
    #[serde(default)]
    pub database: String,
    /// Oracle : `database` est le SID de l'instance, pas un nom de service (connexion par un
    /// descripteur `(CONNECT_DATA=(SID=…))`, EZConnect ne connaissant que les services).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub sid: bool,
    #[serde(default)]
    pub username: String,
    /// Fichier de la base (SQLite).
    #[serde(default)]
    pub file: String,
    /// SQLite : fichier chiffré par SQLCipher ; sa phrase secrète ou sa clé tient lieu de mot de
    /// passe (trousseau).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub encrypted: bool,
    #[serde(default)]
    pub ssl: SslMode,
    /// SQL Server : authentification Windows (compte de la session) ; Oracle : authentification
    /// par le système d'exploitation (`/ AS SYSDBA`, comptes OPS$) ; pas d'identifiant.
    #[serde(default)]
    pub integrated: bool,
    /// Oracle : connexion en SYSDBA, SYSOPER… ; absent : connexion normale.
    #[serde(default)]
    pub privilege: Option<OraclePrivilege>,
    /// Couleur de la connexion (onglets, arborescence) : production en rouge, etc.
    #[serde(default)]
    pub color: Option<String>,
    /// Dossier de rangement dans la liste des connexions ; sous-dossiers séparés par « / ».
    #[serde(default)]
    pub folder: Option<String>,
    /// Schémas affichés (arborescence, listes de schémas) ; absent : tous.
    #[serde(default)]
    pub schema_filter: Option<SchemaFilter>,
    /// Schéma courant à l'ouverture (compte applicatif dont les objets sont dans un autre
    /// schéma) : `ALTER SESSION SET CURRENT_SCHEMA` (Oracle), `search_path` (PostgreSQL),
    /// schéma de l'onglet ailleurs ; absent : celui du compte.
    #[serde(default)]
    pub schema: Option<String>,
    /// Étiquettes libres (« prod », « client X »…) pour filtrer les connexions.
    #[serde(default)]
    pub tags: Vec<String>,
    /// Chaîne de connexion gardée telle quelle (bases réseau), sans mot de passe : le pilote
    /// s'en sert à la place de l'hôte, du port et de la base, et y ajoute le mot de passe
    /// du trousseau. Formats : URL ou clé=valeur (PostgreSQL), ADO.NET ou JDBC (SQL Server),
    /// URL `mysql://` (MySQL, MariaDB), descripteur, EZConnect ou alias TNS (Oracle).
    #[serde(default)]
    pub connection_string: Option<String>,
    /// Salesforce : clé du client de l'application connectée (OAuth) ; le jeton
    /// d'actualisation est au trousseau, comme un mot de passe.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub client_id: Option<String>,
    /// Environnement de la base (développement, test, production) : la production est
    /// signalée partout (onglet, feuille) et ses instructions risquées demandent confirmation.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub environment: Option<ConnectionEnvironment>,
    /// Lecture seule : les modifications sont refusées par l'interface et, là où la base le
    /// permet, par la session elle-même (`Driver::set_read_only`) ; levée le temps d'une
    /// session au choix de l'utilisateur (`Sessions::set_writable`).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub read_only: bool,
    /// Oracle : Diagnostics Pack sous licence. Sans lui, Datanuki ne lit jamais les vues du pack
    /// (ASH, AWR), dont la seule lecture peut être relevée par un audit de licences.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub diagnostics_pack: bool,
    /// Masquage des données (bases de clients, démonstrations) : appliqué par le moteur à
    /// tout ce qui sort des résultats (`masking.rs`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub masking: Option<crate::masking::MaskingConfig>,
    /// SQL Server / Azure SQL : authentification Microsoft Entra ID (session d'Azure CLI, ou
    /// principal de service : application dans `username`, secret client au trousseau).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub entra: Option<crate::entra::EntraAuth>,
    /// Tunnel SSH vers la base (serveur de rebond) ; absent : connexion directe.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ssh: Option<crate::ssh::SshTunnel>,
}

/// Environnement d'une connexion enregistrée.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ConnectionEnvironment {
    Development,
    Test,
    Production,
}

impl ConnectionConfig {
    /// Schéma courant choisi pour la connexion, s'il est renseigné.
    pub fn default_schema(&self) -> Option<&str> {
        self.schema
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
    }

    /// Fichier SQLite déclaré chiffré (le choix ne vaut que pour SQLite).
    pub fn is_encrypted_file(&self) -> bool {
        self.encrypted && self.provider == Provider::Sqlite
    }

    /// Chaîne de connexion à utiliser telle quelle, si elle est renseignée.
    pub fn raw_connection_string(&self) -> Option<&str> {
        self.connection_string
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
    }

    /// Compte et privilège Oracle : le privilège choisi, sinon celui écrit dans le compte
    /// à la manière de SQL*Plus (« sys as sysdba »), retiré du nom.
    pub fn oracle_account(&self) -> (String, Option<OraclePrivilege>) {
        let user = self.username.trim();
        let lower = user.to_ascii_lowercase();
        if let Some(at) = lower.rfind(" as ") {
            if let Some(privilege) = OraclePrivilege::parse(&lower[at + 4..]) {
                return (
                    user[..at].trim().to_string(),
                    Some(self.privilege.unwrap_or(privilege)),
                );
            }
        }
        (user.to_string(), self.privilege)
    }
}

/// Schémas retenus pour une connexion (souvent un seul sous Oracle : un compte, un schéma).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SchemaFilter {
    /// Schéma courant après connexion (celui du compte), quel que soit son nom.
    #[serde(default)]
    pub current: bool,
    /// Noms retenus, casse ignorée.
    #[serde(default)]
    pub names: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerInfo {
    /// Produit et version tels que le serveur les annonce (« PostgreSQL 16.4 »…).
    pub version: String,
    /// Schéma courant après connexion (dbo, public, utilisateur Oracle, main).
    pub default_schema: String,
    /// Base courante (SQL Server, PostgreSQL), sinon vide.
    pub database: String,
}

/// Session ouverte : identifiant et informations du serveur.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionInfo {
    pub session_id: String,
    pub provider: Provider,
    pub server: ServerInfo,
}

/* ── Métadonnées ─────────────────────────────────────────────────────────── */

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ObjectKind {
    Table,
    View,
    MaterializedView,
    Column,
    Index,
    PrimaryKey,
    ForeignKey,
    Constraint,
    Trigger,
    Function,
    Procedure,
    Package,
    Sequence,
    Type,
    Synonym,
    /// Évènement planifié (MySQL, MariaDB).
    Event,
    /// Tâche planifiée de DBMS_SCHEDULER (Oracle).
    Job,
}

/// Clé étrangère : colonnes d'une table qui référencent celles d'une autre (diagrammes,
/// modèle Entity Framework).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Relation {
    pub name: String,
    pub schema: String,
    pub table: String,
    pub columns: Vec<String>,
    pub ref_schema: String,
    pub ref_table: String,
    pub ref_columns: Vec<String>,
}

/// Action d'une clé étrangère quand la ligne référencée est supprimée ou modifiée.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ReferentialAction {
    #[default]
    NoAction,
    Restrict,
    Cascade,
    SetNull,
    SetDefault,
}

impl ReferentialAction {
    /// Action lue dans un catalogue : « CASCADE », « SET_NULL », « set null » ou le code
    /// d'une lettre de PostgreSQL (a, r, c, n, d) ; inconnue : aucune action.
    pub fn parse(text: &str) -> Self {
        match text.trim().to_ascii_uppercase().replace('_', " ").as_str() {
            "RESTRICT" | "R" => Self::Restrict,
            "CASCADE" | "C" => Self::Cascade,
            "SET NULL" | "N" => Self::SetNull,
            "SET DEFAULT" | "D" => Self::SetDefault,
            _ => Self::NoAction,
        }
    }
}

/// Index d'une table (hors clé primaire).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexInfo {
    pub name: String,
    /// Colonnes dans l'ordre de l'index (ou expressions, avec DESC le cas échéant).
    pub columns: Vec<String>,
    pub unique: bool,
    /// Index d'une contrainte UNIQUE : supprimé par ALTER TABLE … DROP CONSTRAINT.
    pub constraint: bool,
}

/// Clé étrangère d'une table, avec ses actions.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ForeignKeyInfo {
    pub name: String,
    pub columns: Vec<String>,
    pub ref_schema: String,
    pub ref_table: String,
    pub ref_columns: Vec<String>,
    pub on_delete: ReferentialAction,
    pub on_update: ReferentialAction,
}

/// Contrainte CHECK d'une table.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckInfo {
    pub name: String,
    /// Condition, sans le mot-clé CHECK.
    pub expression: String,
}

/// Unité PL/SQL stockée (débogueur Oracle) : propriétaire, nom et type d'ALL_SOURCE
/// (`PROCEDURE`, `FUNCTION`, `PACKAGE`, `PACKAGE BODY`, `TRIGGER`, `TYPE BODY`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DebugUnit {
    pub owner: String,
    pub name: String,
    pub kind: String,
}

/// Point d'arrêt : une ligne d'une unité stockée.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DebugBreakpoint {
    pub unit: DebugUnit,
    pub line: u32,
}

/// Lancement d'un débogage : le bloc PL/SQL à exécuter et les points d'arrêt posés.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DebugRequest {
    pub session_id: String,
    pub block: String,
    pub breakpoints: Vec<DebugBreakpoint>,
}

/// Commande de pas à pas.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum DebugAction {
    /// Jusqu'au prochain point d'arrêt (ou la fin).
    Continue,
    /// Ligne suivante, sans entrer dans les appels.
    StepOver,
    /// Ligne suivante, en entrant dans les appels.
    StepInto,
    /// Jusqu'à la sortie de l'unité en cours.
    StepOut,
}

/// Niveau de la pile d'appels (0 : là où l'exécution est arrêtée).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DebugFrame {
    /// Unité stockée ; `None` pour le bloc anonyme lancé.
    pub unit: Option<DebugUnit>,
    pub line: u32,
}

/// État du programme débogué après une commande.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DebugState {
    /// Exécution terminée (fin du bloc, erreur ou arrêt demandé).
    pub terminated: bool,
    /// Raison de l'arrêt (`breakpoint`, `line`, `starting`, `exception`, `exit`…).
    pub reason: String,
    /// Pile d'appels, la plus récente d'abord.
    pub frames: Vec<DebugFrame>,
    /// Lignes de DBMS_OUTPUT, à la fin.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub output: Vec<String>,
    /// Erreur du programme (ou du lancement), à la fin.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    /// Points d'arrêt refusés (ligne non exécutable, unité sans information de débogage).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub rejected: Vec<DebugBreakpoint>,
}

/// Valeur d'une variable dans un niveau de la pile.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DebugValue {
    pub name: String,
    /// Valeur en texte ; `None` : NULL (ou illisible, voir `status`).
    pub value: Option<String>,
    /// `ok`, `null`, `no-debug-info` (unité compilée sans DEBUG), `unknown` (pas dans ce
    /// niveau), `bad-frame`, ou le code de DBMS_DEBUG.
    pub status: String,
}

/// Statistiques de l'optimiseur d'une table (fenêtre de conception) : date de leur dernier
/// calcul, lignes estimées. Dates en heure du serveur, `AAAA-MM-JJ HH:MM:SS`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TableStats {
    /// Dernier calcul (DBMS_STATS, ANALYZE, UPDATE STATISTICS) ; SQL Server : la plus
    /// récente des statistiques de la table.
    pub analyzed: Option<String>,
    /// Dernier calcul automatique, quand la base le distingue (autovacuum de PostgreSQL).
    pub auto_analyzed: Option<String>,
    /// Lignes estimées par les statistiques.
    pub rows: Option<i64>,
    /// Lignes modifiées depuis le dernier calcul (suivi de la base, approximatif).
    pub modified: Option<i64>,
    /// Statistiques périmées d'après la base (Oracle STALE_STATS).
    pub stale: Option<bool>,
    /// Statistiques verrouillées (Oracle STATTYPE_LOCKED) : jamais recalculées d'office.
    pub locked: Option<bool>,
}

/// Index, clés étrangères et contraintes CHECK d'une table (fenêtre de conception) ;
/// déclencheurs seulement sur demande (`DesignPart::Triggers`), jamais dans la comparaison.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TableDesign {
    pub indexes: Vec<IndexInfo>,
    pub foreign_keys: Vec<ForeignKeyInfo>,
    pub checks: Vec<CheckInfo>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub triggers: Vec<TriggerInfo>,
}

/// Moment où un déclencheur s'exécute.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum TriggerTiming {
    Before,
    After,
    InsteadOf,
    /// Oracle : déclencheur composé (plusieurs moments dans un même corps).
    Compound,
}

/// Opération qui déclenche.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum TriggerEvent {
    Insert,
    Update,
    Delete,
    Truncate,
}

/// Déclencheur d'une table (onglet « Déclencheurs » du concepteur).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TriggerInfo {
    pub name: String,
    /// `None` : moment non reconnu.
    pub timing: Option<TriggerTiming>,
    pub events: Vec<TriggerEvent>,
    /// Une fois par ligne (`FOR EACH ROW`) plutôt qu'une fois par instruction.
    pub for_each_row: bool,
    /// Désactivé (PostgreSQL, SQL Server, Oracle) : n'est plus déclenché.
    pub enabled: bool,
    /// Script de création (avec la fonction appelée sous PostgreSQL) ; `None` si illisible
    /// (SQL Server WITH ENCRYPTION).
    pub definition: Option<String>,
}

/// Sens des dépendances d'un objet, lus chacun à part (`dependencies_part`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum DependencyDirection {
    /// Ce que l'objet emploie.
    Uses,
    /// Ce qui l'emploie.
    UsedBy,
}

/// Partie de la conception d'une table, lue à part par le concepteur (`table_design_part`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum DesignPart {
    Indexes,
    ForeignKeys,
    Checks,
    /// Déclencheurs : seulement par `table_design_part`, hors de `ALL`.
    Triggers,
}

impl DesignPart {
    pub const ALL: [DesignPart; 3] = [Self::Indexes, Self::ForeignKeys, Self::Checks];
}

/// Sens d'un paramètre de fonction ou de procédure ; `Return` : valeur renvoyée.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ParameterMode {
    In,
    Out,
    InOut,
    Return,
}

/// Paramètre d'une fonction ou d'une procédure (fenêtre d'exécution).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoutineParameter {
    /// Vide pour la valeur renvoyée ou un paramètre sans nom.
    pub name: String,
    pub data_type: String,
    pub mode: ParameterMode,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SchemaInfo {
    pub name: String,
    /// Schéma courant de la session (déplié à l'ouverture).
    pub is_default: bool,
    /// Schéma du système (pg_catalog, sys, SYS…), replié dans un sous-dossier.
    pub is_system: bool,
}

/// Objet de l'arborescence (table, vue, fonction, index…).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DbObject {
    pub schema: String,
    pub name: String,
    pub kind: ObjectKind,
    /// Table parente (index, déclencheurs, contraintes).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent: Option<String>,
    /// Précision affichée en discret : colonnes d'un index, type d'un synonyme, « invalide »…
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
    /// Objet invalide (Oracle : package ou vue à recompiler).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub invalid: bool,
    /// Autres états à signaler, plusieurs à la fois (déclencheur désactivé et en erreur) ; vide
    /// pour un objet actif et valide.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub states: Vec<ObjectState>,
    /// Commentaire d'une table ou d'une vue (infobulle de l'arborescence).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub comment: Option<String>,
    /// Package ou type (Oracle) qui a un corps : sa spécification et son corps, avec l'état de
    /// chacun ; vide pour un objet dont le code est d'un seul tenant.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub parts: Vec<ObjectPart>,
}

/// État particulier d'un objet, lu dans le catalogue avec lui (icône et filtre de
/// l'arborescence) ; « invalide » est à part (`DbObject::invalid`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ObjectState {
    /// Erreurs de compilation (Oracle) : le recompiler ne suffit pas.
    Error,
    /// Déclencheur, contrainte, index, évènement ou tâche désactivé.
    Disabled,
    /// Index à reconstruire, vue matérialisée jamais remplie.
    Unusable,
    /// Contrainte active dont les lignes existantes n'ont pas été vérifiées.
    NotValidated,
    /// Vue matérialisée en retard sur ses tables.
    Stale,
    /// Tâche planifiée en cours d'exécution.
    Running,
    /// Tâche planifiée dont la dernière exécution a échoué.
    Failed,
}

impl ObjectState {
    /// État écrit par une requête du catalogue (mêmes noms que pour l'interface).
    fn parse(text: &str) -> Option<Self> {
        Some(match text {
            "error" => Self::Error,
            "disabled" => Self::Disabled,
            "unusable" => Self::Unusable,
            "not-validated" => Self::NotValidated,
            "stale" => Self::Stale,
            "running" => Self::Running,
            "failed" => Self::Failed,
            _ => return None,
        })
    }
}

/// Partie du code d'un package ou d'un type : spécification (en-tête) ou corps.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum SourcePart {
    Spec,
    Body,
}

/// État d'une partie d'un objet (sous-niveaux « Spec » et « Body » de l'arborescence).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ObjectPart {
    pub part: SourcePart,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub invalid: bool,
}

impl DbObject {
    pub fn new(schema: impl Into<String>, name: impl Into<String>, kind: ObjectKind) -> Self {
        Self {
            schema: schema.into(),
            name: name.into(),
            kind,
            parent: None,
            detail: None,
            invalid: false,
            states: Vec::new(),
            comment: None,
            parts: Vec::new(),
        }
    }

    /// État d'une ligne du catalogue (NULL : rien à signaler) ; « invalid » marque l'objet.
    pub fn state(mut self, state: Option<&str>) -> Self {
        match state {
            Some("invalid") => self.invalid = true,
            Some(text) => self.states.extend(ObjectState::parse(text)),
            None => {}
        }
        self
    }

    pub fn parent(mut self, parent: impl Into<String>) -> Self {
        self.parent = Some(parent.into());
        self
    }

    pub fn detail(mut self, detail: impl Into<String>) -> Self {
        let detail = detail.into();
        if !detail.is_empty() {
            self.detail = Some(detail);
        }
        self
    }

    /// Commentaire (vide ou blanc : aucun).
    pub fn comment(mut self, comment: Option<String>) -> Self {
        self.comment = comment.filter(|c| !c.trim().is_empty());
        self
    }
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ColumnInfo {
    pub name: String,
    /// Type tel que la base l'écrit (varchar(40), NUMBER(10,2)…).
    pub data_type: String,
    pub nullable: bool,
    pub primary_key: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default: Option<String>,
    /// Valeur attribuée par la base à l'insertion : IDENTITY, AUTO_INCREMENT, serial ou
    /// séquence par défaut, rowid de SQLite.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub auto_increment: bool,
    /// Commentaire de la colonne (COMMENT ON, MS_Description de SQL Server, COMMENT de MySQL).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub comment: Option<String>,
    /// Valeur reprise à chaque modification de la ligne (`ON UPDATE CURRENT_TIMESTAMP` de
    /// MySQL et MariaDB).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub on_update: Option<String>,
}

/// Colonnes détaillées d'une table ou d'une vue (diagrammes : tout un schéma en une requête).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TableColumnInfo {
    pub table: String,
    pub columns: Vec<ColumnInfo>,
    /// Commentaire de la table ou de la vue.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub comment: Option<String>,
}

/// Colonnes d'une table ou d'une vue, pour l'auto-complétion.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TableColumns {
    pub table: String,
    pub kind: ObjectKind,
    pub columns: Vec<String>,
    /// Vue du dictionnaire (Oracle : USER_TABLES, V$SESSION…), hors du schéma : proposée
    /// à l'écriture, jamais prise pour un objet du schéma.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub system: bool,
}

/// Fonction, procédure ou package d'un schéma, pour l'auto-complétion. Membre d'un package
/// (Oracle) : `package` le nomme ; une surcharge par entrée.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoutineName {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub package: Option<String>,
    /// `Function`, `Procedure` ou `Package`.
    pub kind: ObjectKind,
    /// Noms des paramètres, dans l'ordre (insérés comme champs à remplir).
    #[serde(default)]
    pub arguments: Vec<String>,
}

/* ── Résultats ───────────────────────────────────────────────────────────── */

/// Famille d'une colonne de résultat : alignement et couleur dans la grille, format d'export.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ValueKind {
    Number,
    Text,
    Bool,
    Date,
    Binary,
    Json,
    Other,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ColumnMeta {
    pub name: String,
    /// Type de la base (int4, NVARCHAR, NUMBER…).
    pub type_name: String,
    pub kind: ValueKind,
    /// Valeurs masquées par le moteur (`masking.rs`) : non modifiables.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub masked: bool,
}

impl ColumnMeta {
    pub fn new(name: impl Into<String>, type_name: impl Into<String>, kind: ValueKind) -> Self {
        Self {
            name: name.into(),
            type_name: type_name.into(),
            kind,
            masked: false,
        }
    }
}

/// Nature du lien entre deux objets (fenêtre « Dépendances »).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum DependencyKind {
    /// Clé étrangère d'une table vers une autre.
    ForeignKey,
    /// Nom employé dans le code d'une vue, d'une routine, d'un package.
    Code,
    /// Déclencheur posé sur la table, ou fonction qu'il appelle.
    Trigger,
    /// Valeur par défaut d'une colonne (séquence, fonction).
    Default,
    /// Contrainte CHECK, type d'une colonne…
    Constraint,
    /// Synonyme qui désigne l'objet.
    Synonym,
    /// Autre lien relevé par le catalogue (séquence d'une colonne, index…).
    Other,
}

/// Objet lié à un autre : celui dont il dépend, ou qui dépend de lui.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ObjectDependency {
    pub schema: String,
    pub name: String,
    pub kind: ObjectKind,
    /// Table d'un déclencheur.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent: Option<String>,
    pub via: DependencyKind,
    /// Nom de la clé étrangère, signature d'une fonction…
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

/// Dépendances d'un objet : ce qu'il emploie (`uses`) et ce qui l'emploie (`used_by`, ce qui
/// casse ou bloque à sa suppression).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Dependencies {
    pub uses: Vec<ObjectDependency>,
    pub used_by: Vec<ObjectDependency>,
}

/// État d'une exécution nommée (`Sessions::run_state`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum RunStatus {
    /// En attente d'une connexion : une autre feuille occupe celle de l'onglet.
    Waiting,
    Started,
    /// Finie, ou jamais lancée.
    Unknown,
}

/// Erreur (ou avertissement) de compilation d'un objet, comme SHOW ERRORS de SQL*Plus.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompileError {
    pub line: i64,
    pub position: i64,
    pub text: String,
    /// Avertissement (PLW-…) plutôt qu'erreur.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub warning: bool,
}

/// Objet invalide (Oracle : à recompiler) et ses erreurs de compilation.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InvalidObject {
    pub object: DbObject,
    /// Type de la base (« PACKAGE BODY », « VIEW »…), celui que `recompile` attend.
    pub object_type: String,
    pub errors: Vec<CompileError>,
}

/// Unité compilée d'un objet (la spécification et le corps d'un package en sont deux) : son
/// état et ses erreurs, pour les montrer dans le code affiché.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompiledUnit {
    /// Type de la base (« PACKAGE BODY », « VIEW »…).
    pub object_type: String,
    pub valid: bool,
    pub errors: Vec<CompileError>,
}

/// Résultat d'une recompilation : l'objet est-il valide, et sinon ses erreurs.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompileOutcome {
    pub valid: bool,
    pub errors: Vec<CompileError>,
}

/// Activité d'un serveur : ses sessions, et si la liste est limitée faute de droits (le
/// compte ne peut pas lire la vue des sessions : V$SESSION d'Oracle…).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Activity {
    pub sessions: Vec<ActivitySession>,
    #[serde(default)]
    pub limited: bool,
}

/// Session du serveur (panneau « Activité ») : qui est connecté, ce qui tourne, depuis quand,
/// ce qu'il attend et qui le bloque.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivitySession {
    /// Identifiant affiché et désigné par `blocked_by` (pid, spid, SID).
    pub id: String,
    /// Identifiant pour l'arrêter (`sid,serial#` pour Oracle, sinon `id`).
    pub kill_id: String,
    pub user: Option<String>,
    pub program: Option<String>,
    pub host: Option<String>,
    pub database: Option<String>,
    pub state: Option<String>,
    /// Requête en cours (sinon la session attend le client).
    pub active: bool,
    pub query: Option<String>,
    /// Durée de la requête en cours (ou de l'état), en millisecondes.
    pub elapsed_ms: Option<f64>,
    pub wait: Option<String>,
    /// Sessions qui la bloquent (verrous).
    pub blocked_by: Vec<String>,
    /// Connexion de Datanuki qui a lu cette liste.
    pub current: bool,
}

/// Valeur d'une cellule. Les décimaux exacts et les grands entiers restent en texte pour ne
/// rien perdre de leur précision ; les dates sont en texte ISO 8601.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(untagged)]
pub enum Value {
    Null,
    Bool(bool),
    Int(i64),
    Float(f64),
    Text(String),
    /// Contenu binaire complet (BLOB, RAW, bytea, varbinary…), gardé par le moteur pour la
    /// visionneuse (`Sessions::cell_bytes`) ; l'interface n'en reçoit que l'aperçu (`0x…`).
    #[serde(skip_deserializing)]
    Bytes(Vec<u8>),
    /// Document dont seuls le début et la taille sont lus (`documents.rs`) : le reste l'est à
    /// l'ouverture, au téléchargement ou à l'export.
    #[serde(skip_deserializing)]
    Partial {
        head: Vec<u8>,
        size: usize,
    },
}

impl Serialize for Value {
    fn serialize<S: serde::Serializer>(
        &self,
        serializer: S,
    ) -> std::result::Result<S::Ok, S::Error> {
        match self {
            Value::Null => serializer.serialize_none(),
            Value::Bool(b) => serializer.serialize_bool(*b),
            Value::Int(i) => serializer.serialize_i64(*i),
            Value::Float(f) => serializer.serialize_f64(*f),
            Value::Text(s) => serializer.serialize_str(s),
            // Jamais le contenu lui-même vers l'interface : l'aperçu hexadécimal.
            Value::Bytes(b) => serializer.serialize_str(&crate::blob::blob_preview(b)),
            Value::Partial { head, size } => {
                serializer.serialize_str(&crate::blob::partial_preview(head, *size))
            }
        }
    }
}

/// Aperçu hexadécimal d'une valeur binaire (les 64 premiers octets).
pub fn hex_preview(bytes: &[u8]) -> String {
    sized_preview(bytes, bytes.len())
}

/// `hex_preview` d'une valeur de `size` octets dont `bytes` est le début.
pub(crate) fn sized_preview(bytes: &[u8], size: usize) -> String {
    const MAX: usize = 64;
    let mut text = String::with_capacity(2 + bytes.len().min(MAX) * 2);
    text.push_str("0x");
    for b in bytes.iter().take(MAX) {
        text.push_str(&format!("{b:02X}"));
    }
    if size > MAX {
        text.push_str(&format!("… ({size} octets)"));
    }
    text
}

impl Value {
    /// Texte de la valeur (export CSV, copie) ; `None` pour NULL.
    pub fn as_text(&self) -> Option<String> {
        match self {
            Value::Null => None,
            Value::Bool(b) => Some(b.to_string()),
            Value::Int(i) => Some(i.to_string()),
            Value::Float(f) => Some(f.to_string()),
            Value::Text(s) => Some(s.clone()),
            Value::Partial { head, size } => Some(sized_preview(head, *size)),
            Value::Bytes(b) => {
                let mut text = String::with_capacity(2 + b.len() * 2);
                text.push_str("0x");
                for byte in b {
                    text.push_str(&format!("{byte:02X}"));
                }
                Some(text)
            }
        }
    }
}

pub type Row = Vec<Value>;

/// Résultat brut d'une instruction, tel que le pilote le produit.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct StatementResult {
    /// Colonnes : vide pour une instruction sans jeu de résultats (INSERT, DDL…).
    pub columns: Vec<ColumnMeta>,
    pub rows: Vec<Row>,
    /// Plus de lignes que la limite demandée : seules les premières sont gardées.
    pub truncated: bool,
    /// Lignes modifiées (INSERT, UPDATE, DELETE), si le pilote le sait.
    pub affected: Option<u64>,
    /// Messages du serveur (NOTICE, PRINT, DBMS_OUTPUT…).
    pub messages: Vec<String>,
    /// Jeux de résultats suivants (lot SQL Server, CALL MySQL d'une procédure qui en renvoie plusieurs) : leurs
    /// colonnes, lignes et `truncated` seulement.
    pub more: Vec<StatementResult>,
    /// Variables de liaison de l'instruction après son exécution (`execute_binds`).
    pub binds: Vec<BoundValue>,
    /// Connexion trouvée coupée et rouverte, l'instruction relancée dessus (elle n'avait pas
    /// atteint le serveur, ou ne modifiait rien).
    pub reconnected: bool,
    /// Curseur gardé ouvert par le pilote pour lire la suite (`Driver::execute_paged`).
    pub cursor: Option<CursorId>,
}

/// Curseur ouvert, unique dans l'application (`driver::next_cursor`).
pub type CursorId = u64;

/// Lignes suivantes d'un curseur (`Driver::fetch_cursor`) ; `more` : il en reste, le curseur est
/// toujours ouvert.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct CursorRows {
    pub rows: Vec<Row>,
    pub more: bool,
}

/// Résultat complété par la suite de son curseur (`Sessions::fetch_more`).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MoreRows {
    /// Lignes du résultat, celles-ci comprises.
    pub row_count: usize,
    pub truncated: bool,
    pub elapsed_ms: f64,
}

/// Session vérifiée (`Sessions::check`) : connexion rouverte parce qu'elle était coupée, et
/// transaction ouverte alors perdue (annulée par le serveur).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionHealth {
    pub reopened: bool,
    pub transaction_lost: bool,
}

/// Variable de liaison (VARIABLE de SQL*Plus), déclarée par l'interface et liée à chaque
/// instruction Oracle qui la cite (`:nom`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BindVariable {
    pub name: String,
    pub kind: BindKind,
    /// Longueur des types texte (VARCHAR2(n)…) ; 4000 sans précision.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub size: Option<u32>,
    /// Valeur courante en texte (`None` : NULL).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub value: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum BindKind {
    Number,
    BinaryFloat,
    BinaryDouble,
    Varchar2,
    Nvarchar2,
    Char,
    Nchar,
    Clob,
    Nclob,
    Refcursor,
}

/// Valeur d'une variable de liaison après une instruction : texte, ou lignes d'un curseur
/// ouvert (REFCURSOR).
#[derive(Debug, Clone, Default, PartialEq)]
pub struct BoundValue {
    pub name: String,
    pub value: Option<String>,
    pub cursor: Option<Box<StatementResult>>,
}

/// Valeur d'une variable de liaison renvoyée à l'interface (`ExecOutcome::binds`).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BindOutcome {
    pub name: String,
    pub value: Option<String>,
    /// Curseur ouvert : son jeu de résultats, gardé par le moteur jusqu'à PRINT.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cursor: Option<Box<ExecOutcome>>,
}

/// Résultat d'une exécution, renvoyé à l'interface. Les lignes restent dans le moteur :
/// l'interface lit la première page puis les suivantes à la demande (`result_page`).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExecOutcome {
    /// Identifiant du jeu de résultats (pages, export), si l'instruction en renvoie un.
    pub result_id: Option<String>,
    pub columns: Vec<ColumnMeta>,
    pub first_rows: Vec<Row>,
    pub row_count: usize,
    pub truncated: bool,
    pub affected: Option<u64>,
    pub messages: Vec<String>,
    /// Durée d'exécution côté moteur (réseau compris), en millisecondes.
    pub elapsed_ms: f64,
    /// Jeux de résultats suivants, chacun gardé à part (pages, export).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub more: Vec<ExecOutcome>,
    /// Variables de liaison après l'instruction (Oracle, VARIABLE de SQL*Plus).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub binds: Vec<BindOutcome>,
    /// Connexion coupée, rouverte, et instruction relancée dessus.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub reconnected: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ExportFormat {
    Csv,
    Xlsx,
    /// Tableau d'objets (une clé par colonne).
    Json,
    /// Une instruction `INSERT` par ligne, prête à rejouer (`ExportOptions::table`).
    Sql,
    /// Tableau Markdown (documentation, tickets).
    Markdown,
    /// Fichier Parquet typé, écrit par DuckDB (`parquet.rs`).
    Parquet,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportOptions {
    pub format: ExportFormat,
    /// Séparateur CSV (`;` par défaut pour Excel en français).
    #[serde(default = "default_delimiter")]
    pub delimiter: char,
    /// Ligne d'en-tête avec les noms des colonnes.
    #[serde(default = "yes")]
    pub header: bool,
    /// Nom de la feuille Excel.
    #[serde(default)]
    pub sheet_name: Option<String>,
    /// Texte d'une valeur NULL (CSV, Markdown) ; absent : vide.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub null_text: Option<String>,
    /// Table des `INSERT` (SQL), écrite telle quelle (déjà citée et qualifiée par l'interface).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub table: Option<String>,
    /// Base dont les `INSERT` suivent l'écriture (littéraux, noms de colonnes cités).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub provider: Option<Provider>,
}

/// Bilan d'un export : lignes écrites, et coupé à la limite d'Excel.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportSummary {
    pub rows: usize,
    pub truncated: bool,
}

fn default_delimiter() -> char {
    ';'
}

fn yes() -> bool {
    true
}
