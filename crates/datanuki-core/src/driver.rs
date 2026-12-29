//! Contrat commun des pilotes : une connexion ouverte sait exécuter une instruction, donner
//! son plan d'exécution et décrire la base (schémas, objets, colonnes, sources).

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use async_trait::async_trait;
use tokio::sync::mpsc::{Sender, UnboundedSender};

use crate::notifications::{ListenRequest, Notification, NotifyMessage};
use crate::plan::Plan;
use crate::types::*;
use crate::{drivers, err, Result};

#[async_trait]
pub trait Driver: Send {
    fn provider(&self) -> Provider;
    async fn server_info(&mut self) -> Result<ServerInfo>;

    /// Exécute une instruction (le découpage d'un script est fait par l'interface).
    /// Au plus `max_rows` lignes sont gardées ; `truncated` signale qu'il y en avait plus.
    async fn execute(&mut self, sql: &str, max_rows: usize) -> Result<StatementResult>;

    /// `execute` avec des variables de liaison (VARIABLE de SQL*Plus) : celles que
    /// l'instruction cite sont liées, leurs valeurs relues ensuite (`StatementResult::binds`).
    /// Oracle seulement.
    async fn execute_binds(
        &mut self,
        sql: &str,
        max_rows: usize,
        binds: &[BindVariable],
    ) -> Result<StatementResult> {
        if binds.is_empty() {
            self.execute(sql, max_rows).await
        } else {
            Err(err!(Unsupported))
        }
    }

    /// `execute`, mais une requête limitée par `max_rows` garde son curseur ouvert quand le
    /// pilote sait le faire (`StatementResult::cursor`) : la suite est lue par `fetch_cursor`,
    /// sans relancer la requête. Par défaut `execute`, sans curseur.
    async fn execute_paged(&mut self, sql: &str, max_rows: usize) -> Result<StatementResult> {
        self.execute(sql, max_rows).await
    }

    /// Ce curseur est-il ouvert sur cette connexion ?
    fn has_cursor(&self, _id: CursorId) -> bool {
        false
    }

    /// Au plus `max_rows` lignes de plus d'un curseur ; `None` : il n'est plus ouvert, ou ne peut
    /// plus être lu (la requête est alors à relancer).
    async fn fetch_cursor(
        &mut self,
        _id: CursorId,
        _max_rows: usize,
    ) -> Result<Option<CursorRows>> {
        Ok(None)
    }

    /// Ferme un curseur (sans effet s'il ne l'est pas déjà).
    async fn close_cursor(&mut self, _id: CursorId) {}

    /// Ferme les curseurs qui gênent les autres : ceux qui occupent la connexion (SQL Server) ou
    /// sa transaction (PostgreSQL), et gardent des verrous dans la base. Avant tout autre
    /// emploi de la connexion, et avant une modification faite sur une autre.
    async fn make_way(&mut self) {}

    /// Temps pendant lequel un curseur inutilisé reste ouvert.
    fn cursor_idle(&self) -> Duration {
        CURSOR_IDLE
    }

    /// Lit toutes les lignes d'une requête et les envoie au fil de l'eau (comparaison des
    /// données) : les colonnes, puis des lots de `SCAN_BATCH` lignes, sans les garder. Un
    /// destinataire qui ne veut plus rien (annulation) arrête la lecture, sans erreur. Par
    /// défaut, `execute` puis envoi par lots (les lignes tiennent en mémoire le temps de
    /// l'envoi) ; les pilotes réseau lisent vraiment en flux.
    async fn scan(&mut self, sql: &str, tx: Sender<ScanItem>) -> Result<()> {
        let result = self.execute(sql, usize::MAX).await?;
        if tx.send(ScanItem::Columns(result.columns)).await.is_err() {
            return Ok(());
        }
        let mut rows = result.rows.into_iter();
        loop {
            let batch: Vec<Row> = rows.by_ref().take(SCAN_BATCH).collect();
            if batch.is_empty() || tx.send(ScanItem::Rows(batch)).await.is_err() {
                return Ok(());
            }
        }
    }

    /// Plan d'exécution ; avec `analyze`, la requête est réellement exécutée (dans une
    /// transaction annulée ensuite quand la base le permet) pour mesurer temps et lignes.
    async fn explain(&mut self, sql: &str, analyze: bool) -> Result<Plan>;

    async fn schemas(&mut self) -> Result<Vec<SchemaInfo>>;
    /// Objets d'un schéma d'une catégorie (`Provider::categories`).
    async fn objects(&mut self, schema: &str, kind: ObjectKind) -> Result<Vec<DbObject>>;
    async fn columns(&mut self, schema: &str, table: &str) -> Result<Vec<ColumnInfo>>;
    /// Colonnes de toutes les tables et vues d'un schéma, en une requête (diagrammes de
    /// centaines de tables : une requête par table serait bien trop lente).
    async fn schema_columns(&mut self, schema: &str) -> Result<Vec<TableColumnInfo>>;
    /// Index, déclencheurs, clés d'une table.
    async fn table_objects(
        &mut self,
        schema: &str,
        table: &str,
        kind: ObjectKind,
    ) -> Result<Vec<DbObject>>;
    /// Contraintes, clés étrangères et index des tables d'un schéma qui ont un état à signaler
    /// (désactivé, non validé, invalide), leur table en `parent` : filtre par état de
    /// l'arborescence, sans lire les tables une à une. Les index et déclencheurs qui ont leur
    /// propre catégorie n'y sont pas. Par défaut, aucun (base sans ces états).
    async fn table_states(&mut self, _schema: &str) -> Result<Vec<DbObject>> {
        Ok(Vec::new())
    }
    /// Tables et vues d'un schéma avec leurs colonnes (auto-complétion).
    async fn completion(&mut self, schema: &str) -> Result<Vec<TableColumns>>;
    /// Fonctions, procédures et packages d'un schéma (auto-complétion) ; par défaut, les
    /// fonctions et procédures de l'arborescence, sans leurs paramètres.
    async fn routines(&mut self, schema: &str) -> Result<Vec<RoutineName>> {
        let mut out = Vec::new();
        for kind in [ObjectKind::Function, ObjectKind::Procedure] {
            let Ok(objects) = self.objects(schema, kind).await else {
                continue;
            };
            out.extend(objects.into_iter().map(|o| RoutineName {
                name: o.name,
                package: None,
                kind,
                arguments: Vec::new(),
            }));
        }
        Ok(out)
    }
    /// Code source ou définition (vue, fonction, procédure, package, déclencheur…).
    async fn source(&mut self, object: &DbObject) -> Result<String>;
    /// Une partie seulement du code d'un package ou d'un type (Oracle : spécification ou
    /// corps) ; ailleurs, le code est d'un seul tenant.
    async fn source_part(&mut self, object: &DbObject, _part: SourcePart) -> Result<String> {
        self.source(object).await
    }
    /// État de compilation d'un objet et ses erreurs, une entrée par unité (Oracle) ; vide pour
    /// une base qui ne garde pas d'objets invalides.
    async fn compile_state(&mut self, _object: &DbObject) -> Result<Vec<CompiledUnit>> {
        Ok(Vec::new())
    }
    /// Clés étrangères des tables d'un schéma (diagrammes, modèle Entity Framework).
    async fn relations(&mut self, schema: &str) -> Result<Vec<Relation>>;
    /// Index (hors clé primaire), clés étrangères et contraintes CHECK d'une table, pour la
    /// fenêtre de conception.
    async fn table_design(&mut self, schema: &str, table: &str) -> Result<TableDesign>;
    /// Une partie de `table_design` seulement (index, clés étrangères ou CHECK) : le concepteur
    /// affiche chacune dès qu'elle arrive. Par défaut la conception entière, filtrée ; les
    /// pilotes réseau ne lisent que la partie demandée.
    async fn table_design_part(
        &mut self,
        schema: &str,
        table: &str,
        part: DesignPart,
    ) -> Result<TableDesign> {
        if part == DesignPart::Triggers {
            return Ok(TableDesign {
                triggers: self.table_triggers(schema, table).await?,
                ..TableDesign::default()
            });
        }
        let design = self.table_design(schema, table).await?;
        Ok(TableDesign {
            indexes: if part == DesignPart::Indexes {
                design.indexes
            } else {
                Vec::new()
            },
            foreign_keys: if part == DesignPart::ForeignKeys {
                design.foreign_keys
            } else {
                Vec::new()
            },
            checks: if part == DesignPart::Checks {
                design.checks
            } else {
                Vec::new()
            },
            triggers: Vec::new(),
        })
    }
    /// Déclencheurs d'une table, avec leur script (fenêtre de conception) ; par défaut aucun
    /// (DuckDB, Salesforce).
    async fn table_triggers(&mut self, _schema: &str, _table: &str) -> Result<Vec<TriggerInfo>> {
        Ok(Vec::new())
    }
    /// `table_design` de plusieurs tables d'un schéma, dans l'ordre de `tables` (comparaison
    /// de schémas) ; `None` pour une table illisible. Par défaut une lecture par table ; les
    /// pilotes réseau lisent tout le schéma en quelques requêtes.
    async fn schema_design(
        &mut self,
        schema: &str,
        tables: &[String],
    ) -> Result<Vec<Option<TableDesign>>> {
        let mut out = Vec::with_capacity(tables.len());
        for table in tables {
            out.push(self.table_design(schema, table).await.ok());
        }
        Ok(out)
    }

    /// `source` de plusieurs objets, dans l'ordre de `objects` (comparaison de schémas) ;
    /// `None` pour un objet illisible. Par défaut une lecture par objet ; les pilotes réseau
    /// regroupent ce qu'ils peuvent.
    async fn schema_sources(&mut self, objects: &[DbObject]) -> Result<Vec<Option<String>>> {
        let mut out = Vec::with_capacity(objects.len());
        for object in objects {
            out.push(self.source(object).await.ok());
        }
        Ok(out)
    }

    /// Paramètres d'une fonction ou d'une procédure, valeur renvoyée comprise.
    async fn parameters(&mut self, object: &DbObject) -> Result<Vec<RoutineParameter>> {
        Err(err!(Unsupported).subject(&object.name))
    }

    /// Colonnes des lignes renvoyées par une fonction (table) ou une procédure (premier jeu
    /// de résultats), quand la base sait les décrire ; vide sinon (modèle Entity Framework).
    async fn routine_columns(&mut self, _object: &DbObject) -> Result<Vec<ColumnInfo>> {
        Ok(Vec::new())
    }

    /// Commentaire d'une table, d'une vue ou d'une vue matérialisée (COMMENT ON,
    /// MS_Description de SQL Server, COMMENT de MySQL) ; `None` sans commentaire ou pour une
    /// base qui n'en a pas (SQLite).
    async fn comment(&mut self, _object: &DbObject) -> Result<Option<String>> {
        Ok(None)
    }
    /// Texte d'une unité PL/SQL stockée, ligne par ligne (débogueur Oracle).
    async fn unit_source(&mut self, _unit: &DebugUnit) -> Result<Vec<String>> {
        Err(err!(Unsupported).subject("debugger"))
    }
    /// Statistiques de l'optimiseur d'une table (date du dernier calcul, lignes estimées) ;
    /// `None` pour une base qui n'en date pas (SQLite, DuckDB).
    async fn table_stats(&mut self, _schema: &str, _table: &str) -> Result<Option<TableStats>> {
        Ok(None)
    }
    /// Dépendances d'un objet : ce qu'il emploie et ce qui l'emploie. Par défaut relevées par
    /// le texte (clés étrangères, code du schéma) ; les bases qui en gardent la trace les
    /// lisent dans leur catalogue.
    async fn dependencies(&mut self, object: &DbObject) -> Result<Dependencies> {
        crate::dependencies::by_text(self, object).await
    }
    /// Objets invalides d'un schéma et leurs erreurs de compilation (Oracle).
    async fn invalid_objects(&mut self, _schema: &str) -> Result<Vec<InvalidObject>> {
        Err(err!(Unsupported).subject("invalid-objects"))
    }
    /// Rattache un fichier de données (CSV, JSON, Parquet : une vue ; classeur : une table par
    /// feuille), DuckDB seulement (`datafile.rs`).
    async fn attach_data_file(&mut self, _path: &str) -> Result<crate::datafile::AttachedFile> {
        Err(err!(Unsupported).subject("data-files"))
    }
    /// Attache une autre base en lecture seule (DuckDB : `ATTACH`, `attach.rs`) sous un nom
    /// tiré de `base` ; rend ce nom. Extension absente du poste : `ExtensionMissing`, sauf avec
    /// `install` (l'utilisateur a accepté son téléchargement).
    async fn attach_database(
        &mut self,
        _base: &str,
        _target: &crate::attach::AttachTarget,
        _install: bool,
    ) -> Result<String> {
        Err(err!(Unsupported).subject("attach"))
    }
    /// Détache une base attachée par `attach_database`.
    async fn detach_database(&mut self, _alias: &str) -> Result<()> {
        Err(err!(Unsupported).subject("attach"))
    }
    /// Recompile un objet (`object_type` : celui d'`InvalidObject`).
    async fn recompile(
        &mut self,
        _schema: &str,
        _name: &str,
        _object_type: &str,
    ) -> Result<CompileOutcome> {
        Err(err!(Unsupported).subject("invalid-objects"))
    }
    /// Un seul sens des dépendances (la fenêtre affiche chacun dès qu'il arrive). Par défaut
    /// `dependencies`, filtré ; Oracle ne lit que le sens demandé.
    async fn dependencies_part(
        &mut self,
        object: &DbObject,
        direction: DependencyDirection,
    ) -> Result<Dependencies> {
        let all = self.dependencies(object).await?;
        Ok(match direction {
            DependencyDirection::Uses => Dependencies {
                uses: all.uses,
                used_by: Vec::new(),
            },
            DependencyDirection::UsedBy => Dependencies {
                uses: Vec::new(),
                used_by: all.used_by,
            },
        })
    }
    /// Sessions du serveur (panneau « Activité ») ; non prise en charge pour une base locale.
    async fn activity(&mut self) -> Result<Activity> {
        Err(err!(Unsupported).subject("activity"))
    }
    /// Arrête une session du serveur, ou seulement sa requête en cours (`query_only`).
    async fn end_session(&mut self, _kill_id: &str, _query_only: bool) -> Result<()> {
        Err(err!(Unsupported).subject("activity"))
    }
    /// Écoute des notifications de la base (`notifications.rs`) sur cette connexion, réservée
    /// à l'écoute, jusqu'à `stop` (vu au moins toutes les `notifications::POLL`) ; chaque
    /// notification part dans `tx`.
    async fn listen(
        &mut self,
        _request: &ListenRequest,
        _tx: UnboundedSender<Notification>,
        _stop: Arc<AtomicBool>,
    ) -> Result<()> {
        Err(err!(Unsupported))
    }

    /// Envoie une notification d'essai (validée aussitôt).
    async fn notify(&mut self, _message: &NotifyMessage) -> Result<()> {
        Err(err!(Unsupported))
    }

    /// Schéma courant de la session (`ConnectionConfig::schema`), appliqué à l'ouverture ;
    /// sans effet là où la base n'en a pas (SQL Server : schéma de l'onglet seulement).
    async fn use_schema(&mut self, _schema: &str) -> Result<()> {
        Ok(())
    }

    /// Session en lecture seule (`ConnectionConfig::read_only`) : toute modification refusée
    /// par la base elle-même, en plus du contrôle de l'interface. Sans effet là où la base n'a
    /// pas de réglage de session (SQL Server, Oracle, DuckDB) : l'interface seule protège.
    async fn set_read_only(&mut self, _on: bool) -> Result<()> {
        Ok(())
    }
    /// Annule la requête en cours depuis un autre fil, si le pilote le permet.
    fn canceller(&self) -> Option<Arc<dyn Canceller>> {
        None
    }

    /// Validation automatique de chaque instruction (par défaut), ou manuelle : les
    /// modifications restent dans une transaction jusqu'à `commit` ou `rollback`. Repasser en
    /// automatique ne valide ni n'annule une transaction ouverte (l'interface le demande avant).
    async fn set_auto_commit(&mut self, on: bool) -> Result<()>;
    /// Transaction ouverte : modifications à valider ou annuler.
    async fn in_transaction(&mut self) -> Result<bool>;
    /// Connexion vérifiée (aller-retour borné) et rouverte si elle a été coupée ; par défaut
    /// rien (pilotes sans réouverture : la prochaine instruction dira l'erreur).
    async fn check_alive(&mut self) -> Result<SessionHealth> {
        Ok(SessionHealth::default())
    }
    /// Valide la transaction ouverte (sans effet s'il n'y en a pas).
    async fn commit(&mut self) -> Result<()>;
    /// Annule la transaction ouverte (sans effet s'il n'y en a pas).
    async fn rollback(&mut self) -> Result<()>;
}

/// Curseur inutilisé fermé après ce délai, court : pendant ce temps, il garde des verrous de
/// lecture (ALTER TABLE attendrait, et avec lui tout ce qui suit sur la table).
pub const CURSOR_IDLE: Duration = Duration::from_secs(60);

pub fn next_cursor() -> CursorId {
    static NEXT: AtomicU64 = AtomicU64::new(1);
    NEXT.fetch_add(1, Ordering::Relaxed)
}

/// Lignes envoyées ensemble par `scan`.
pub const SCAN_BATCH: usize = 2000;

/// Ce que `scan` envoie : les colonnes du résultat, puis les lignes par lots.
#[derive(Debug)]
pub enum ScanItem {
    Columns(Vec<ColumnMeta>),
    Rows(Vec<Row>),
}

/// Annulation d'une requête en cours, utilisable pendant que la connexion est occupée.
#[async_trait]
pub trait Canceller: Send + Sync {
    async fn cancel(&self) -> Result<()>;
}

/// Ouvre une connexion. `password` vient du trousseau (ou de la saisie) : jamais stocké ici.
pub async fn connect(config: &ConnectionConfig, password: Option<&str>) -> Result<Box<dyn Driver>> {
    // Tunnel SSH : même connexion, vers le port local du tunnel (ouvert ou repris).
    let tunneled = crate::ssh::tunneled(config).await?;
    let config = tunneled.as_ref().unwrap_or(config);
    let mut driver = open(config, password.unwrap_or_default()).await?;
    if let Some(schema) = config.default_schema() {
        driver.use_schema(schema).await?;
    }
    if config.read_only {
        driver.set_read_only(true).await?;
    }
    Ok(driver)
}

/// Connexion du pilote, avant le schéma courant.
async fn open(config: &ConnectionConfig, password: &str) -> Result<Box<dyn Driver>> {
    Ok(match config.provider {
        Provider::Sqlite => Box::new(drivers::sqlite::SqliteDriver::open(config, password).await?),
        Provider::Postgres => {
            Box::new(drivers::postgres::PostgresDriver::connect(config, password).await?)
        }
        Provider::SqlServer => {
            Box::new(drivers::sqlserver::SqlServerDriver::connect(config, password).await?)
        }
        Provider::Oracle => {
            Box::new(drivers::oracle::OracleDriver::connect(config, password).await?)
        }
        Provider::Mysql | Provider::Mariadb => {
            Box::new(drivers::mysql::MySqlDriver::connect(config, password).await?)
        }
        Provider::Duckdb => Box::new(drivers::duckdb::DuckDbDriver::open(config).await?),
        Provider::Salesforce => {
            Box::new(drivers::salesforce::SalesforceDriver::connect(config, password).await?)
        }
    })
}

/// Premier mot-clé d'une instruction, en minuscules (commentaires et parenthèses ignorés).
pub fn first_keyword(sql: &str) -> String {
    let mut rest = sql.trim_start();
    loop {
        if let Some(stripped) = rest.strip_prefix("--") {
            rest = stripped
                .split_once('\n')
                .map(|(_, r)| r)
                .unwrap_or_default()
                .trim_start();
        } else if let Some(stripped) = rest.strip_prefix("/*") {
            rest = stripped
                .split_once("*/")
                .map(|(_, r)| r)
                .unwrap_or_default()
                .trim_start();
        } else if let Some(stripped) = rest.strip_prefix('(') {
            rest = stripped.trim_start();
        } else {
            break;
        }
    }
    rest.chars()
        .take_while(|c| c.is_alphanumeric() || *c == '_')
        .collect::<String>()
        .to_lowercase()
}

/// Premiers mots d'une instruction, en minuscules (commentaires ignorés).
pub fn leading_words(sql: &str, count: usize) -> Vec<String> {
    let first = first_keyword(sql);
    // Minuscules ASCII : mêmes positions en octets que le texte d'origine.
    let Some(start) = sql
        .to_ascii_lowercase()
        .find(&first)
        .filter(|_| !first.is_empty())
    else {
        return Vec::new();
    };
    sql[start..]
        .split(|c: char| !(c.is_alphanumeric() || c == '_'))
        .filter(|w| !w.is_empty())
        .take(count)
        .map(str::to_lowercase)
        .collect()
}

/// Effet d'une instruction de gestion des transactions : `Some(true)` en ouvre une (BEGIN,
/// START TRANSACTION), `Some(false)` la ferme (COMMIT, END, ROLLBACK sauf vers un point de
/// sauvegarde, ABORT, PREPARE TRANSACTION).
pub fn transaction_keyword(sql: &str) -> Option<bool> {
    let words = leading_words(sql, 3);
    let word = |i: usize| words.get(i).map(String::as_str).unwrap_or_default();
    match word(0) {
        "start" if word(1) == "transaction" => Some(true),
        "begin" if is_begin_transaction(&words) => Some(true),
        "commit" | "end" | "abort" => Some(false),
        "rollback" if word(1) != "to" && word(2) != "to" => Some(false),
        "prepare" if word(1) == "transaction" => Some(false),
        _ => None,
    }
}

/// BEGIN qui ouvre une transaction (PostgreSQL, SQLite, DuckDB, `BEGIN TRAN` de SQL Server),
/// pas un bloc BEGIN … END (T-SQL, PL/SQL).
fn is_begin_transaction(words: &[String]) -> bool {
    matches!(
        words.get(1).map(String::as_str),
        None | Some(
            "tran"
                | "transaction"
                | "work"
                | "isolation"
                | "read"
                | "not"
                | "deferred"
                | "immediate"
                | "exclusive"
                | "distributed"
        )
    )
}

/// Validation manuelle émulée (PostgreSQL, SQL Server, SQLite, DuckDB : pas de transaction
/// implicite) : instruction qui ouvre une transaction si aucune ne l'est, comme psql avec
/// AUTOCOMMIT off. Pas les lectures (SELECT sans verrou, SHOW, EXPLAIN…), ni la gestion des
/// transactions elle-même, ni ce qui ne s'exécute pas dans une transaction (VACUUM, CREATE
/// DATABASE, CREATE INDEX CONCURRENTLY…).
pub fn opens_transaction(sql: &str) -> bool {
    let words = leading_words(sql, 4);
    let word = |i: usize| words.get(i).map(String::as_str).unwrap_or_default();
    let lower = sql.to_lowercase();
    match word(0) {
        "" => false,
        // SELECT … FOR UPDATE (verrous gardés jusqu'à la fin) ou SELECT … INTO (table créée).
        "select" => [
            " for update",
            " for no key update",
            " for share",
            " for key share",
            " into ",
        ]
        .iter()
        .any(|k| lower.contains(k)),
        // EXPLAIN ANALYZE exécute l'instruction.
        "explain" => {
            lower.contains("analyze")
                && ["insert ", "update ", "delete ", "merge "]
                    .iter()
                    .any(|k| lower.contains(k))
        }
        "begin" => !is_begin_transaction(&words),
        "show" | "values" | "table" | "describe" | "desc" | "pragma" | "summarize" | "from"
        | "start" | "commit" | "end" | "rollback" | "abort" | "savepoint" | "release"
        | "prepare" | "set" | "reset" | "use" | "print" | "vacuum" | "checkpoint" | "discard"
        | "reindex" | "cluster" | "load" | "install" | "attach" | "detach" | "backup"
        | "restore" | "dbcc" | "listen" | "unlisten" => false,
        "create" | "drop" => {
            let concurrent_index = (word(1) == "index" && word(2) == "concurrently")
                || (word(1) == "unique" && word(2) == "index" && word(3) == "concurrently");
            !(matches!(word(1), "database" | "tablespace" | "subscription") || concurrent_index)
        }
        "alter" => !matches!(word(1), "system" | "database"),
        _ => true,
    }
}

/// Instruction qui renvoie (en principe) des lignes.
pub fn returns_rows(sql: &str) -> bool {
    matches!(
        first_keyword(sql).as_str(),
        "select"
            | "with"
            | "values"
            | "table"
            | "show"
            | "pragma"
            | "explain"
            | "exec"
            | "execute"
            | "describe"
            | "desc"
            | "summarize"
            | "from"
    )
}

/// Une seule requête qui ne fait que lire, dont la suite peut être lue plus tard par un curseur :
/// un SELECT ou un WITH sans INTO, sans verrou (FOR UPDATE, FOR SHARE) ni modification, et sans
/// une deuxième instruction derrière (SQL Server accepte un lot sans `;`).
pub fn pageable(sql: &str) -> bool {
    if !matches!(first_keyword(sql).as_str(), "select" | "with") {
        return false;
    }
    let words = words(sql);
    let has = |w: &str| words.iter().any(|(word, _)| word == w);
    let forbidden = [
        "into", "insert", "update", "delete", "merge", "exec", "execute", "declare", "begin", "set",
    ];
    if forbidden.iter().any(|w| has(w)) {
        return false;
    }
    if words
        .windows(2)
        .any(|w| w[0].0 == "for" && matches!(w[1].0.as_str(), "share" | "key" | "no"))
    {
        return false;
    }
    // SELECT de premier niveau : un, plus un par UNION, EXCEPT, INTERSECT ou MINUS.
    let top = |names: &[&str]| {
        words
            .iter()
            .filter(|(word, depth)| *depth == 0 && names.contains(&word.as_str()))
            .count()
    };
    let sets = top(&["union", "except", "intersect", "minus"]);
    top(&["select"]) <= sets + 1
}

/// Mots de `sql` en minuscules et leur profondeur de parenthèses, hors textes, noms entre
/// guillemets ou crochets et commentaires.
fn words(sql: &str) -> Vec<(String, usize)> {
    let mut out = Vec::new();
    let mut depth = 0usize;
    let mut chars = sql.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '\'' | '"' | '`' => {
                chars.by_ref().find(|n| *n == c);
            }
            '[' => {
                chars.by_ref().find(|n| *n == ']');
            }
            '-' if chars.peek() == Some(&'-') => {
                chars.by_ref().find(|n| *n == '\n');
            }
            '/' if chars.peek() == Some(&'*') => {
                chars.next();
                let mut last = ' ';
                for n in chars.by_ref() {
                    if last == '*' && n == '/' {
                        break;
                    }
                    last = n;
                }
            }
            '(' => depth += 1,
            ')' => depth = depth.saturating_sub(1),
            c if c.is_alphanumeric() || matches!(c, '_' | '@' | '#' | '$') => {
                let mut word = c.to_lowercase().to_string();
                while let Some(n) = chars.peek() {
                    if !(n.is_alphanumeric() || matches!(n, '_' | '@' | '#' | '$')) {
                        break;
                    }
                    word.extend(n.to_lowercase());
                    chars.next();
                }
                out.push((word, depth));
            }
            _ => {}
        }
    }
    out
}

/// Noms de `sql` suivis d'une parenthèse : les fonctions appelées, entre autres.
pub(crate) fn called_names(sql: &str) -> Vec<String> {
    let mut names: Vec<String> = sql
        .match_indices('(')
        .filter_map(|(at, _)| {
            let before = sql[..at].trim_end();
            let name = before
                .rsplit(|c: char| !(c.is_alphanumeric() || matches!(c, '_' | '$')))
                .next()
                .unwrap_or_default();
            // Nom entre guillemets : tel qu'il est écrit.
            let quoted = before.ends_with('"').then(|| {
                before[..before.len() - 1]
                    .rsplit('"')
                    .next()
                    .unwrap_or_default()
            });
            let name = quoted.map_or_else(|| name.to_lowercase(), str::to_string);
            (!name.is_empty()).then_some(name)
        })
        .collect();
    names.sort();
    names.dedup();
    names
}

/// Erreur de session perdue ou de paramètre manquant, avec le nom du paramètre.
pub(crate) fn missing(parameter: &str) -> crate::Error {
    err!(MissingParameter).subject(parameter)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keywords() {
        assert_eq!(
            first_keyword("  -- commentaire\n /* bloc */ SELECT 1"),
            "select"
        );
        assert_eq!(first_keyword("(select 1) union (select 2)"), "select");
        assert_eq!(first_keyword("update t set a = 1"), "update");
        assert!(returns_rows("WITH x AS (SELECT 1) SELECT * FROM x"));
        assert!(!returns_rows("insert into t values (1)"));
    }

    #[test]
    fn requetes_a_curseur() {
        for sql in [
            "SELECT * FROM t",
            "-- update\nselect 'insert into' as \"delete\" from [into]",
            "WITH x AS (SELECT 1) SELECT * FROM x",
            "SELECT a FROM t UNION ALL SELECT b FROM u",
            "SELECT (SELECT 1), * FROM t WHERE EXISTS (SELECT 1 FROM u) /* ; exec p */",
            "SELECT updated_at, for_update FROM t",
        ] {
            assert!(pageable(sql), "{sql}");
        }
        for sql in [
            "UPDATE t SET a = 1",
            "SELECT * INTO copie FROM t",
            "SELECT * FROM t FOR UPDATE",
            "SELECT * FROM t FOR NO KEY UPDATE",
            "SELECT * FROM t FOR SHARE",
            "WITH x AS (DELETE FROM t RETURNING *) SELECT * FROM x",
            "SELECT 1 SELECT 2",
            "SELECT 1; EXEC dbo.p",
            "SHOW search_path",
        ] {
            assert!(!pageable(sql), "{sql}");
        }
        assert_eq!(
            called_names("SELECT Lower(a), s.\"Ma Fonction\" (1), count (*) FROM t WHERE x IN (1)"),
            ["Ma Fonction", "count", "in", "lower"]
        );
    }

    #[test]
    fn transactions() {
        assert_eq!(transaction_keyword("BEGIN"), Some(true));
        assert_eq!(transaction_keyword("begin transaction"), Some(true));
        assert_eq!(transaction_keyword("BEGIN TRAN"), Some(true));
        assert_eq!(
            transaction_keyword("START TRANSACTION READ ONLY"),
            Some(true)
        );
        assert_eq!(transaction_keyword("BEGIN\n  hr.p(1);\nEND;"), None);
        assert_eq!(transaction_keyword("commit"), Some(false));
        assert_eq!(transaction_keyword("ROLLBACK"), Some(false));
        assert_eq!(transaction_keyword("ROLLBACK TO SAVEPOINT a"), None);
        assert_eq!(transaction_keyword("rollback work to a"), None);
        assert_eq!(transaction_keyword("SELECT 1"), None);

        assert!(opens_transaction("UPDATE t SET a = 1"));
        assert!(opens_transaction("-- note\ninsert into t values (1)"));
        assert!(opens_transaction("CREATE TABLE t (a int)"));
        assert!(opens_transaction(
            "WITH x AS (DELETE FROM t RETURNING *) SELECT * FROM x"
        ));
        assert!(opens_transaction("EXEC dbo.p"));
        assert!(opens_transaction("SELECT * FROM t WHERE id = 1 FOR UPDATE"));
        assert!(opens_transaction("BEGIN\n  UPDATE t SET a = 1;\nEND"));
        assert!(!opens_transaction("SELECT * FROM t"));
        assert!(!opens_transaction("BEGIN"));
        assert!(!opens_transaction("COMMIT"));
        assert!(!opens_transaction("SHOW search_path"));
        assert!(!opens_transaction("VACUUM t"));
        assert!(!opens_transaction("CREATE DATABASE d"));
        assert!(!opens_transaction("CREATE INDEX CONCURRENTLY i ON t (a)"));
        assert!(!opens_transaction("EXPLAIN SELECT 1"));
        assert!(opens_transaction("EXPLAIN ANALYZE UPDATE t SET a = 1"));
        assert!(!opens_transaction("EXPLAIN ANALYZE SELECT 1"));
        assert_eq!(
            leading_words("/* x */ Create  Index\tConcurrently i", 3),
            ["create", "index", "concurrently"]
        );
    }
}
