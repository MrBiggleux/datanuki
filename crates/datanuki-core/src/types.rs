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
            Provider::Duckdb => None,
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
            ],
            Provider::Mysql => &[Table, View, Procedure, Function, Trigger, Event],
            Provider::Mariadb => &[Table, View, Procedure, Function, Trigger, Event, Sequence],
            Provider::Duckdb => &[Table, View, Function, Sequence, Type, Index],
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
    /// Base (PostgreSQL, SQL Server) ou nom de service (Oracle).
    #[serde(default)]
    pub database: String,
    #[serde(default)]
    pub username: String,
    /// Fichier de la base (SQLite).
    #[serde(default)]
    pub file: String,
    #[serde(default)]
    pub ssl: SslMode,
    /// SQL Server : authentification Windows (compte de la session) au lieu d'un identifiant.
    #[serde(default)]
    pub integrated: bool,
    /// Couleur de la connexion (onglets, arborescence) : production en rouge, etc.
    #[serde(default)]
    pub color: Option<String>,
    /// Dossier de rangement dans la liste des connexions.
    #[serde(default)]
    pub folder: Option<String>,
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

/// Index, clés étrangères et contraintes CHECK d'une table (fenêtre de conception).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TableDesign {
    pub indexes: Vec<IndexInfo>,
    pub foreign_keys: Vec<ForeignKeyInfo>,
    pub checks: Vec<CheckInfo>,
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
        }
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
}

/// Colonnes détaillées d'une table ou d'une vue (diagrammes : tout un schéma en une requête).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TableColumnInfo {
    pub table: String,
    pub columns: Vec<ColumnInfo>,
}

/// Colonnes d'une table ou d'une vue, pour l'auto-complétion.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TableColumns {
    pub table: String,
    pub kind: ObjectKind,
    pub columns: Vec<String>,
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
}

impl ColumnMeta {
    pub fn new(name: impl Into<String>, type_name: impl Into<String>, kind: ValueKind) -> Self {
        Self {
            name: name.into(),
            type_name: type_name.into(),
            kind,
        }
    }
}

/// Valeur d'une cellule. Les décimaux exacts et les grands entiers restent en texte pour ne
/// rien perdre de leur précision ; les dates sont en texte ISO 8601.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Value {
    Null,
    Bool(bool),
    Int(i64),
    Float(f64),
    Text(String),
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
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ExportFormat {
    Csv,
    Xlsx,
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
}

fn default_delimiter() -> char {
    ';'
}

fn yes() -> bool {
    true
}
