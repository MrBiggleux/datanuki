# Architecture de Datanuki

```
┌─────────────────────────── Interface (src/) ───────────────────────────┐
│ App ─ TabStrip (onglets de session)                                    │
│     ├ Home (connexions par dossier)                                    │
│     ├ Workspace ─ SheetBar · SqlEditor (CodeMirror) · DiagramView ;    │
│     │             DockZone (panneaux ancrables : ObjectTree, feuilles, │
│     │             diagrammes, ResultGrid, console, plan, historique)    │
│     └ Dialogs (connexion, mot de passe, réglages, confirmation,        │
│               conception de tables / vues, routines, EDMX)             │
│ store/ (zustand) : connections, tabs (feuilles, mémorisés), sessions,  │
│ tree, results, history, settings, ui, toasts, notifications, layout,   │
│ worksheets, recentFiles, diagrams, edmx                                │
│ lib/actions.ts : exécution, plans, export, sources ; lib/sql/split.ts  │
│ lib/worksheetActions.ts, lib/fileActions.ts : feuilles, fichiers .sql  │
│ lib/ddl (scripts DDL), lib/diagram (disposition), lib/edmx (EF6)       │
│ lib/backend : contrat `Backend` ─┬─ tauri.ts (moteur Rust)             │
│                                  └─ demo.ts  (sql.js, WebAssembly)     │
└──────────────────────────────────┬─────────────────────────────────────┘
                                invoke
┌──────────────────────────────────┴─────────────────────────────────────┐
│ src-tauri : commandes, connexions (connections.json), feuilles          │
│ enregistrées (worksheets.json), diagrammes (diagrams.json, store.rs),   │
│ fichiers .sql (files.rs : encodages), journal en fichiers (applog.rs)   │
│ et mots de passe (trousseau du système)                                 │
│ crates/datanuki-core : Sessions (une connexion par onglet, résultats    │
│ paginés), trait Driver ─ SQLite · PostgreSQL · SQL Server · Oracle ·    │
│ MySQL / MariaDB · DuckDB ; plans normalisés et analysés ; export        │
│ CSV / Excel                                                             │
└─────────────────────────────────────────────────────────────────────────┘
```

## Moteur

- **Un pilote par base** (`drivers/`), derrière le trait `Driver` : exécution d'une instruction
  (au plus N lignes gardées), plan d'exécution, métadonnées (schémas, objets par catégorie,
  colonnes, index, clés, déclencheurs, événements MySQL), auto-complétion, code source, clés
  étrangères d'un schéma (`relations`, pour les diagrammes et l'EDMX), paramètres des
  routines (`parameters` : nom, type, sens) et, pour la fenêtre des tables, index, clés
  étrangères (avec leurs actions) et contraintes CHECK d'une table (`table_design`).
  Colonnes auto-incrémentées (`ColumnInfo.auto_increment`) : identité ou serial (PostgreSQL),
  `is_identity` (SQL Server), `AUTO_INCREMENT` (MySQL, MariaDB), `identity_column` (Oracle
  12c+), alias du rowid (SQLite : clé primaire INTEGER seule, hors WITHOUT ROWID), séquence
  par défaut (DuckDB). Écrites par `lib/ddl/table.ts` dans la syntaxe de chaque base (un serial
  devient une identité, sa séquence n'existant pas ailleurs) et reprises par EF 6 et EF Core.
  Case « Auto » de la fenêtre des tables : ajout ou retrait sur une colonne existante quand la
  base le permet (PostgreSQL, MySQL, retrait sous Oracle), signalé sinon (`identity-change`).
  - **SQLite** : rusqlite, SQLite compilé avec l'application ; annulation par `interrupt`.
  - **PostgreSQL** : tokio-postgres ; valeurs lues au format binaire et décodées pour tous les
    types courants (décimaux exacts, dates, intervalles, tableaux, JSON, UUID, réseau) ; NOTICE
    recueillis ; annulation par le jeton du protocole ; TLS par rustls.
  - **SQL Server** : tiberius (TDS en Rust pur) ; instances nommées par SQL Browser, redirection
    d'Azure SQL, authentification Windows sous Windows.
  - **Oracle** : crate `oracle` (ODPI-C compilé avec l'application) ; Oracle Instant Client est
    chargé à la première connexion (erreur claire s'il manque) ; DBMS_OUTPUT relevé ; annulation
    par `break_execution`. Rôle d'administration : `ConnectionConfig.privilege` (SYSDBA…) ou
    « compte as sysdba » (`oracle_account`, miroir `splitOracleAccount` de `types.ts`),
    passé à `Connector::privilege` ; `integrated` : authentification du système
    (`external_auth`, sans compte ni mot de passe).
  - **MySQL et MariaDB** (`mysql.rs`) : mysql_async (Rust pur, TLS par rustls) ; protocole
    texte comme le client `mysql` (CALL, SHOW, plusieurs résultats), valeurs typées d'après
    les colonnes ; avertissements (SHOW WARNINGS) en messages ; les « schémas » sont les bases ;
    annulation par `KILL QUERY` depuis une autre connexion.
  - **DuckDB** (`duckdb.rs`) : crate `duckdb`, DuckDB compilé avec l'application ; fichier
    local ou `:memory:` ; valeurs imbriquées (listes, structures, maps) dans la syntaxe de
    DuckDB ; annulation par `interrupt`.
- **Sessions** (`session.rs`) : une session par onglet, une instruction à la fois (verrou), mais
  annulable pendant l'exécution. Les lignes restent dans le moteur : l'interface reçoit la
  première page, lit la suite par pages et exporte sans tout faire transiter. Le catalogue
  (schémas, objets, colonnes, auto-complétion, clés, structure pour l'IA, instantanés) est lu
  sur des connexions à part (`Catalog`, jusqu'à `CATALOG_CONNECTIONS`, la première ouverte
  dès la connexion, les autres à la demande) : l'arborescence n'attend pas une requête en
  cours, et ses catégories se lisent en parallèle. Exceptions : SQLite et DuckDB (locales,
  connexion de la feuille), et PostgreSQL / SQL Server en validation manuelle (une table
  créée et pas encore validée ne se voit que de la connexion de la feuille). Un serveur qui
  refuse une connexion de plus : catalogue lu par celle de la feuille.
- **Plans** (`plan.rs`) : JSON de PostgreSQL, XML de SQL Server (estimé ou réel), PLAN_TABLE
  d'Oracle, EXPLAIN QUERY PLAN de SQLite, arbre de MySQL (`EXPLAIN FORMAT=TREE`,
  `EXPLAIN ANALYZE`), JSON de MariaDB (`ANALYZE FORMAT=JSON`) et de DuckDB, ramenés à un arbre
  commun ; l'analyse calcule la part
  propre de chaque nœud (temps réel sinon coût) et signale parcours complets, points chauds,
  estimations erronées et débords. Avec ANALYZE, les effets de la requête sont annulés
  (transaction ou point de sauvegarde).
- **Comparaison** (`compare.rs`, testé, et sur un vrai PostgreSQL) : `snapshot` lit un schéma
  (objets, colonnes en une requête, `Driver::schema_design` pour les index, clés et CHECK de
  toutes les tables, `Driver::schema_sources` pour les définitions) ; les pilotes réseau
  remplacent les versions par défaut (une lecture par table ou par objet) par des requêtes sur
  tout le schéma (PostgreSQL, SQL Server, MySQL / MariaDB, Oracle : `ALL_SOURCE` d'un coup,
  `DBMS_METADATA` par sorte d'objets). Données : `Driver::scan` envoie les lignes d'une
  requête par lots dans un canal (vrai flux pour PostgreSQL, SQL Server et MySQL ; les autres
  lisent tout puis envoient) ; `compare_rows` lit les deux côtés en même temps
  (`tokio::join!`) et `Matcher` rapproche les lignes par clé : tant que les deux tris
  concordent, une ligne trouve sa jumelle aussitôt (mémoire minime) ; sinon (collations
  différentes) les lignes attendent, le résultat reste juste. Nombres comparés quelle que soit
  leur écriture (`canonical`), différences gardées en nombre limité, compteurs complets.
  Annulation : `Jobs` (drapeau par opération) et `cancel` des sessions.
- **Erreurs** : codes stables (`error.rs`) traduits par l'interface, avec le message du serveur.

## Interface

- **Auto-complétion** (`components/workspace/SqlEditor.tsx`, `lib/sql/complete.ts`, testé) :
  après un point, colonnes de la table ou de l'alias (`dotCompletion`) ; ailleurs, la clause
  sous le curseur (`clauseCompletion` : lexèmes sans chaînes ni commentaires, parenthèses
  suivies) propose les colonnes des tables de l'instruction (SELECT, WHERE, SET, ON, GROUP /
  ORDER BY, RETURNING ; table visée par INSERT INTO t ( … ) ou les tables (FROM, JOIN,
  UPDATE, INTO), devant les mots-clés de lang-sql. Juste après `JOIN table [alias]` ou son `ON`,
  `joinConditions` propose les égalités des clés étrangères avec les tables déjà nommées
  (clés lues avec l'auto-complétion : `TabSession.relations`). Mots-clés en majuscules à la
  frappe : filtre de transaction `lib/sql/keywordCase.ts` (nœuds `Keyword` et `Type` de
  lang-sql, même annulation que la frappe).
- **Comparaison de schémas** (`components/compare/`, `lib/compareActions.ts`,
  `store/compare.ts`) : onglet sans connexion (`SessionTab.compare` : côtés et réglages gardés),
  une session dédiée par côté (fermées avec l'onglet), instantanés lus en parallèle.
  `lib/compare/diff.ts` (testé) calcule les différences : objets rapprochés par sorte, nom (et
  arguments d'une routine surchargée), casse ignorée sur demande ; index et contraintes
  rapprochés par nom puis par définition (noms générés) ; définitions comparées sans le schéma
  qu'elles citent, la clause DEFINER de MySQL ni les espaces. `lib/compare/script.ts` (testé)
  écrit le script qui met B à l'image de A avec `lib/ddl` (`creationStatements`, `alterTable`
  sur un brouillon de B où seuls les champs différents changent), CREATE OR ALTER (SQL
  Server), OR REPLACE, ou DROP puis CREATE ; `lib/compare/data.ts` (testé) écrit les requêtes
  des deux côtés (clé primaire, sinon index unique, sinon la ligne entière) et le script des
  données (IDENTITY_INSERT pour SQL Server). Définitions côte à côte : `@codemirror/merge`
  (`SourceDiff`), rendu des feuilles partagé (`workspace/sqlTheme.ts`). Liste et lignes de
  données virtualisées. Démo : base « Boutique — production » (`shopProductionScript`),
  `demoCompare.ts`.
- **Chaînes de connexion** : `lib/connectionString.ts` (testé) reconnaît la base et le format
  (URL, JDBC, ADO.NET, libpq, Oracle, fichier), extrait les champs et retire le mot de passe
  (trousseau) ; `ConnectionConfig.connectionString` garde la chaîne quand le moteur sait la
  lire : `postgres::config_from_string` (tokio-postgres, `sslmode=verify-*` ramené à
  `require` + vérification), `sqlserver::config_from_string` (ADO.NET / JDBC de tiberius,
  compte et mot de passe fixés dans la configuration, sans réécrire la chaîne),
  `mysql::opts_from_string` (URL `mysql://`, `mariadb://`), Oracle (chaîne passée au client :
  descripteur, EZConnect, alias TNS). Liste des bases : `components/ProviderSelect.tsx`.
- **Recherche** : barre commune `components/SearchBar.tsx`. Éditeur : panneau de CodeMirror
  remplacé (`workspace/editorSearch.ts`, `search({ createPanel })`, panneau React
  `EditorSearchPanel.tsx` monté par `createRoot`) ; grille : `lib/gridSearch.ts` (testé :
  casse et accents ignorés lettre pour lettre pour garder les positions du surlignage),
  ouverture depuis l'en-tête des résultats par `store/gridSearch.ts`. Listes déroulantes :
  `components/Select.tsx` partout (règle ESLint contre `<select>` et `<datalist>`).
- **Accueil** (`components/home/`) : `lib/connectionList.ts` (testé) construit l'arborescence
  des dossiers (`folder` en chemin « a/b », dossiers créés vides dans `useConnections.folders`),
  filtre (texte, étiquettes `ConnectionConfig.tags`, toutes exigées), trie la vue liste et
  résume l'utilisation ; compteurs gardés sur le poste (`useConnections.opens`,
  `useHistory.stats` : toutes les instructions, l'historique dédoublonnant). Dossiers :
  `lib/folderActions.ts` (renommer ou déplacer réécrit le dossier des connexions concernées) ;
  glisser-déposer aux évènements du pointeur (`store/homeDrag.ts`, cibles
  `data-folder-drop`) ; présentation, tri et dossiers repliés : `store/home.ts`.
- **Vérification des connexions** : moteur `check.rs` (`check_all` : six à la fois, 15 s au
  plus chacune ; `needs_password` : sans mot de passe au trousseau, une base qui en demande un
  n'est pas essayée, statut `missing-password`), commande `check_connections` qui envoie
  chaque résultat par un `Channel` dès qu'il est connu ; interface `store/health.ts`
  (résultats en mémoire, oubliés quand la connexion est modifiée), `ConnectionCheckDialog`,
  pastilles `home/HealthDot.tsx` ; règle du mot de passe reprise côté interface
  (`needsPassword`, `types.ts`) pour la démo.
- **Schémas affichés** : `ConnectionConfig.schemaFilter` (schéma du compte, noms retenus),
  enregistré avec la connexion ; `lib/schemaFilter.ts` (testé) filtre les listes sans toucher
  au chargement (`store/tree.ts` garde tous les schémas, l'arborescence affiche le nombre de
  masqués), sélecteurs gardant le schéma en cours ; fenêtre `SchemaFilterDialog`.
- **Import des connexions** (`lib/connectionImport/`, testé sur des fichiers fictifs
  `samples.ts`) : `detectTool` reconnaît le format d'après le nom et le contenu, un lecteur par
  outil (`tools.ts` : JSON, XML par `@xmldom/xmldom`, URL JDBC et chaînes ADO dans
  `common.ts`) renvoie des `ImportedConnection` (configuration, notes, mot de passe éventuel) ;
  `duplicates` repère les connexions déjà présentes. Les identifiants de DBeaver
  (`credentials-config.json`, AES à clé publique) sont déchiffrés par WebCrypto. Le moteur
  (`src-tauri/src/imports.rs`) cherche les fichiers aux emplacements habituels de chaque
  système (`find_import_sources`) et les lit avec leurs voisins utiles (`read_import_source` ;
  la base SQLite de pgAdmin est rendue au format `servers.json` ; SQL Developer : mots de
  passe déchiffrés par le moteur, PBEWithMD5AndDES avec le `db.system.id` de
  `product-preferences.xml` ou la clé d'un export, `tnsnames.ora` joint et ses alias résolus
  par `tnsEntries` / `oracleDescriptor` ; archive chiffrée de SQLcl / SQL Developer,
  `.backup` de `CONNMGR EXPORT` : `sqlcl_archive.rs`, ZIP → portefeuille `ewallet.p12`
  (PKCS#12 en PBES2 : PBKDF2 par ring, AES-CBC) ouvert avec la clé → secret
  `connections.export.data` (ZIP en Base64) → un dossier par connexion (`dbtools.properties`,
  rôle dans `ojdbc.properties`, mot de passe dans le portefeuille « auto-login »
  `credentials.sso`), rendu au format JSON de SQL Developer ; testé sur une archive fictive
  produite par SQLcl, `src-tauri/testdata/sqlcl-exemple.backup`). Fenêtre
  `ImportConnectionsDialog` ; démo `demoImport.ts`.
- **Onglets et feuilles mémorisés** (`store/tabs.ts`) : enregistrement différé (pas à chaque
  frappe) dans le stockage local ; la session est rouverte à l'affichage de l'onglet.
- **Feuilles enregistrées** (`lib/worksheetActions.ts`, `store/worksheets.ts`) : rangées par le
  moteur dans `worksheets.json`, rattachées à leur connexion (supprimées avec elle) ; une feuille
  ouverte garde le lien (`savedId`) et le texte enregistré (`savedSql`) pour signaler les
  modifications.
- **Onglet « Fichiers »** (onglet sans connexion, `connectionId` nul) : les fichiers .sql s'y
  ouvrent pour eux-mêmes, avec le dialecte de leur feuille (`lib/sql/dialect.ts` : deviné par
  l'extension et des indices du texte) pour la coloration et le découpage ; « Associer à une
  connexion… » déplace la feuille dans l'onglet d'une connexion (`moveSheet`), « Ouvrir sans
  connexion » l'en sort.
- **Fichiers .sql** (`lib/fileActions.ts`, `src-tauri/src/files.rs`) : le moteur détecte
  l'encodage (BOM UTF-8 ou UTF-16, sinon UTF-8, Windows-1252 en dernier recours) et réécrit le
  fichier dans le même ; la feuille garde le lien (`file` : chemin, encodage, date de
  modification). Au retour sur la fenêtre, un fichier modifié ailleurs est rechargé (ou une
  confirmation est demandée si la feuille a des modifications) ; avant d'écraser un fichier
  changé depuis l'ouverture, l'interface demande. Glisser-déposer : évènements natifs de Tauri
  (chemins) ; en démonstration, `File` du navigateur et téléchargement à l'enregistrement.
- **Fenêtres de conception** (`components/designer/`) : l'état de la fenêtre (`TableDraft`,
  requête de la vue, paramètres) produit le script dans le dialecte de la base (`lib/ddl/` :
  `createTable`, `alterTable` par différence avec la table d'origine, `viewStatements`,
  `callStatements`, testés : arguments nommés pour Oracle, PostgreSQL et les procédures SQL
  Server, dans l'ordre ailleurs ; PostgreSQL : ni OUT pour une fonction, NULL pour une
  procédure, fonction de déclencheur non exécutable ; script mis en feuille par
  `joinStatements` de `lib/sql/split.ts`, bloc PL/SQL suivi de `/`, lot SQL Server à
  variables de sortie suivi de `GO`). En démonstration, les
  routines sont émulées dans SQLite (`run` de `demoData.ts`, `demoRoutines.ts`, testé) : une
  fonction qui renvoie une valeur devient une fonction SQLite (`create_function`), une fonction
  table sa requête dans le FROM, une procédure (CALL, EXEC, bloc BEGIN … END) ses
  instructions ; index, clés étrangères et CHECK sont comparés à ceux de la base
  (supprimés d'abord, recréés à la fin ; SQLite et DuckDB, qui ne modifient pas les contraintes
  d'une table existante, le signalent) ; le script est affiché, puis exécuté instruction par instruction
  (`lib/ddlActions.ts`, arrêt à la première erreur) et l'arborescence est rafraîchie.
  Commentaires : lus par le moteur (`ColumnInfo.comment`, `TableColumnInfo.comment`, méthode
  `Driver::comment` pour une table ou une vue ; COMMENT ON, `MS_Description`, COMMENT de
  MySQL), écrits par `lib/ddl/comment.ts` (une instruction par base ; MySQL les garde dans la
  définition des colonnes, redite par MODIFY COLUMN) ; en démonstration, interceptés et gardés
  en mémoire (`demoComments.ts`, commentaires de départ de la base RH).
- **Diagrammes** (`components/diagram/`, `store/diagrams.ts`, `lib/diagram/layout.ts`) : tables
  et positions enregistrées par le moteur dans `diagrams.json` ; colonnes et relations relues à
  l'ouverture ; dessin en SVG (liaisons en pattes d'oie) et en HTML (tables), disposition
  automatique par couches selon les clés étrangères. Export : image SVG autonome
  (`lib/diagram/svg.ts`, testé : formes et texte, couleurs du thème résolues par
  `components/diagram/exportImage.ts`), PNG tramé depuis ce SVG par un canevas et écrit par
  `write_binary_file` (contenu brut de l'appel Tauri, sans JSON). Script SQL de création
  (`lib/ddl/script.ts`, testé ; `exportCreationScript`) : structure relue dans la base
  (`columns`, `table_design`, source des vues), tables générées par `lib/ddl/table.ts` sans
  leurs clés étrangères, ajoutées ensuite par ALTER TABLE (SQLite et DuckDB : dans le CREATE
  TABLE, tables triées par dépendance), vues à la fin, lots séparés par `GO` pour SQL Server. Diagramme d'un EDMX :
  `edmxDiagram` (tables avec leurs colonnes, relations, positions du concepteur à l'échelle
  `DESIGNER_SCALE`, la même à l'écriture), l'EDMX attaché au diagramme ; à la mise à jour, ses
  tables sont proposées et les formes du concepteur suivent leurs positions. Colonnes et
  relations de l'EDMX gardées pour la session (`lib/diagramPreview.ts`) : affichées aussitôt,
  puis comparées à la base (colonnes `missing` / `added`, tables absentes, indicateur de la
  barre d'outils qui sélectionne les tables concernées). Grands diagrammes : à partir de dix
  tables d'un même schéma à lire, `schema_columns` (moteur, une requête pour tout le schéma)
  remplace une requête par table ; tables (`DiagramNodeView`, `NodeBody`) et liaisons
  (`EdgeView`) mémorisées, avec des gestionnaires stables : déplacer une table ne redessine
  qu'elle et ses liaisons. Relation dessinée : le rond d'une colonne se
  glisse (écouteurs du pointeur sur `window`, cible trouvée par `elementFromPoint` et
  `data-link-column` / `data-link-node`) vers une autre table ; au lâcher, la fenêtre de la table
  s'ouvre avec la clé étrangère pré-remplie (`foreignKey` du dialogue, nom proposé par
  `withAutoNames`). Après un script exécuté, `refreshSchema` (`lib/ddlActions.ts`) émet
  `emitSchemaChanged` (`lib/schemaEvents.ts`) : le diagramme relit les relations et colonnes du
  schéma. En démonstration, `ALTER TABLE … ADD CONSTRAINT … FOREIGN KEY` est retenu par
  `demo.ts` (SQLite ne sait pas l'ajouter) et rendu par `relations` et `tableDesign`.
  Suppressions : une liaison se sélectionne d'un clic (tracé large et transparent par-dessus) ;
  `dropRelation` et `dropTableFromDiagram` (`lib/diagramActions.ts`) confirment en affichant le
  script (`script` de la confirmation, `SqlPreview`) produit par `lib/ddl/drop.ts` (testé : les
  clés des autres tables qui référencent la table sont supprimées avant elle) ; une table
  supprimée est retirée des diagrammes de la connexion. Touches : `removeSelection` et
  `dropTable` de `lib/shortcuts.ts`. La démo simule `DROP CONSTRAINT` (clés masquées).
  Sélection multiple : clés des tables sélectionnées ; Ctrl (⌘) ou Maj + clic l'étend, un cadre
  se trace avec Maj ou Ctrl sur le fond (Ctrl : ajouté à la sélection), le glisser d'une table
  sélectionnée déplace le groupe ; `dropTables` supprime d'abord toutes les clés qui
  référencent les tables supprimées, entre elles comprises. Alignement : `lib/diagram/align.ts`
  (testé : bords, centres, répartition à espaces égaux). Annuler / rétablir
  (`store/diagramHistory.ts`, testé) : pile des tables du diagramme avant chaque modification
  (un déplacement compte pour une étape, au lâcher) ; une table supprimée de la base est
  retirée de toutes les étapes. Les touches du diagramme sont écoutées sur la fenêtre tant
  qu'il est affiché (hors saisie et dialogues).
- **Aides IA** (voir [AI.md](AI.md)) : `src-tauri/src/ai.rs` envoie la demande au
  fournisseur choisi (HTTP en flux, ou GitHub Copilot CLI) et diffuse le texte reçu
  (`datanuki://ai`) ; l'interface prépare le contexte (`lib/aiContext.ts` : structure du
  schéma, plan en texte ; jamais de données) et place la réponse : requête écrite dans
  l'éditeur (`SqlAiPanel`, `lib/aiInsert.ts`), explications dans le panneau ancrable
  « Assistant IA » (`AssistantPanel`, Markdown de `lib/markdown.ts`, SQL coloré par
  l'analyseur de l'éditeur). Modèles Entity Framework et diagrammes : objets choisis par l'IA
  (`AiPickForm`, réponse JSON lue par `lib/aiModel.ts`), relecture d'un EDMX d'après son
  résumé (`edmxSummary`), changements d'une mise à jour expliqués (`ModelAiAnswer`) et
  modifications du modèle conceptuel proposées, contrôlées et approuvées une à une
  (`ModelChangesPanel`, `lib/edmx/refactor.ts` : renommages suivis dans les références
  qualifiées, les correspondances et les diagrammes du concepteur). Documentation d'un
  schéma : commentaires proposés par lots (`CommentsDialog`, réponse lue par
  `lib/aiComments.ts`), relus et approuvés, puis script de `lib/ddl/documentation.ts`
  (`alterTable` pour une table, ce qui redit la colonne sous MySQL ; `commentStatement` pour
  une vue).
- **Panneaux ancrables** (`lib/docking.ts`, testé ; `store/layout.ts`, `store/dockDrag.ts`,
  `components/workspace/Dock.tsx` et `dockMenu.tsx`, repris de Makeneko) : chaque panneau est
  dans un groupe d'onglets d'une zone (gauche, droite, sous l'éditeur, tout en bas sur toute
  la largeur : `footer`, visée par le bord bas des guides) ; une zone a un ou plusieurs
  groupes (`DockGroup` : panneaux, onglet affiché, part de la place), superposés sur les côtés
  et côte à côte en bas ; parts ramenées à une moyenne de 1 (`balanced`, un groupe retiré
  rend sa place) et normalisées à l'affichage (`groupShare` : des `flex-grow` de somme
  inférieure à 1 laisseraient un vide), et se replie sans perdre ses panneaux. Opérations immuables
  (`movePanel` vers une zone, un groupe ou un nouveau groupe à côté — `DockTarget` —,
  `showPanel`, `togglePanel`, `hideGroup`, `resizeGroups`…) ; la disposition (groupes, panneaux
  fermés, tailles) est enregistrée et relue par `normalizeDocking` (ancienne disposition à une
  liste par zone, panneaux ajoutés depuis : à leur place d'origine). `Workspace` fournit
  le contenu de chaque panneau (`DockContent`) ; les panneaux des requêtes (`SQL_PANELS`)
  sont indisponibles quand un diagramme est affiché. Glisser un onglet (évènements du pointeur,
  comme l'arborescence) : surfaces `data-dock-surface` (barres d'onglets, guides de bord et
  boussole), aperçu de la zone visée.
- **Glisser-déposer depuis l'arborescence** (`store/objectDrag.ts`, `components/DragGhost.tsx`) :
  aux évènements du pointeur, car le glisser-déposer HTML5 est capté sous Windows par celui de
  Tauri (fichiers déposés). Une cible porte `data-drop-target` et se déclare avec
  `registerDropTarget` (diagramme : table ajoutée sous le pointeur ; éditeur SQL : nom inséré).
- **Entity Framework** (`lib/edmx/`, testé) : `generateEdmx` écrit un EDMX v3 (SSDL, CSDL,
  correspondances, positions du diagramme) ; `updateEdmx` relit un EDMX (`@xmldom/xmldom`),
  régénère le modèle de stockage et applique au modèle conceptuel les seules différences
  (entités, propriétés, clés, associations ajoutées ou retirées), en gardant les noms choisis
  dans Visual Studio. Diagrammes du concepteur (`designerDiagrams`) : dans l'EDMX, ou dans le
  fichier `.edmx.diagram` voisin (Visual Studio 2012+, l'EDMX garde alors des `<Diagrams>`
  vides), lu par `readDiagramFile` et réécrit à la mise à jour quand il les contient. Un
  diagramme de Datanuki retient le diagramme du concepteur qu'il reflète (`edmxDiagram`,
  enregistré par le moteur) ; `edmxDiagram(xml, { diagram })` n'en reprend que les tables, et
  `updateEdmx(…, { target, mirror })` le met à jour ou le crée : en reflet (sous-diagramme), ses
  formes et liaisons suivent exactement les tables du diagramme, les entités restant dans le
  modèle. Groupe d'un EDMX (`edmxGroup` : diagrammes d'une connexion attachés au même
  fichier, regroupés dans la liste par `diagramEntries`) : à la mise à jour, les tables des
  autres diagrammes du groupe restent dans le modèle et leurs diagrammes du concepteur sont
  mis à jour aussi ; ensuite (ou à la réouverture de l'EDMX, ou par « Mettre à jour depuis
  l'EDMX »), `syncEdmxGroup` réaligne chaque diagramme sur son diagramme du concepteur
  (`mergeEdmxNodes` : positions gardées, nouvelles tables à leur place du concepteur), crée
  ceux des nouveaux diagrammes du concepteur et signale ceux dont le diagramme a disparu. Fonctions et procédures (`routine_columns` du moteur : colonnes d'une
  fonction table ou du premier résultat d'une procédure) : fonction du stockage, import dans le
  conteneur et type complexe `X_Result` ; fonction table de SQL Server composable ; fonction
  scalaire gardée dans le stockage (EF 6 ne l'importe pas). Types du stockage aux noms du
  manifeste du fournisseur (`storeTypeFor` : `int4` pour Npgsql, `nvarchar(max)`). Les modèles
  T4 officiels (« EF 6.x DbContext Generator », `lib/edmx/templates/`) sont écrits à côté de
  l'EDMX. Validation par Entity Framework 6 : `tools/edmx-check` (.NET 8) sur les exemples de
  `edmx.samples.test.ts`. Le chemin de l'EDMX attaché est gardé par le diagramme, sinon par la
  connexion (`store/edmx.ts`).
- **EF Core** (`lib/efcore/`, testé) : `scaffoldEfCore` écrit le code que donnerait
  `dotnet ef dbcontext scaffold` (noms en PascalCase, classes au singulier, Fluent API, vues
  sans clé, navigations nommées d'après les clés étrangères), plus les fonctions et procédures en
  méthodes du contexte (requêtes interpolées, donc paramétrées). Types CLR par fournisseur
  (`clrType` : DateOnly, tableaux de PostgreSQL…). Vérification : `tools/efcore-check` compile
  les exemples de `efcore.samples.test.ts` (avertissements de nullabilité en erreurs), construit
  le modèle et, sur une vraie base, lit chaque entité et appelle chaque méthode.
- **Logos des bases** (`src/assets/providers/`, devicon, MIT) : posés sur une tuile aux couleurs
  du thème en grand, seuls en petit (`ProviderBadge`).
- **Exécution** (`lib/actions.ts`) : l'interface découpe le script selon le dialecte
  (`lib/sql/split.ts` : chaînes, commentaires, `$$`, `GO`, commandes SQL*Plus d'une ligne
  (`sqlplusCommand`), lot SQL Server ouvert par DECLARE
  gardé entier jusqu'au `GO` (ses variables n'existent que dans le lot), blocs PL/SQL et `/`,
  déclencheurs SQLite, `DELIMITER` et routines BEGIN … END de MySQL) et envoie les instructions
  une à une ; console, historique et résultats sont mis à jour au fil de l'eau. Une
  instruction qui renvoie plusieurs jeux de résultats (lot ou procédure SQL Server, CALL
  MySQL / MariaDB : `more` de `StatementResult` et d'`ExecOutcome`, chaque jeu gardé à part
  par le moteur) donne un résultat par jeu (`set` du `Run`). Chaque résultat est un onglet
  (`store/results.ts`, testé) : au début d'une exécution, les jeux de résultats précédents
  restent (`keptRuns`), la même requête d'une exécution précédente est remplacée à sa place
  (`withRun`), au plus `MAX_RUNS` ; les résultats retirés sont libérés dans le moteur. Une
  simple lecture (`isQuery`) garde sa requête (`query`) : « Toutes les lignes »
  (`fetchAllRows`) et l'export complet l'exécutent de nouveau avec `ALL_ROWS` comme limite. MySQL : `next` de mysql_async
  lit le jeu courant puis passe au suivant, jusqu'à `is_empty` ; sans jeu, les lignes
  modifiées du dernier paquet OK. SQL Server : un lot qui commence par DECLARE, BEGIN, IF,
  WHILE ou SET est lu comme une requête (`simple_query`) pour ne perdre aucun jeu, sans le
  nombre de lignes modifiées que tiberius ne donne que par `execute`.
- **Scripts Oracle et SQL\*Plus** (`lib/sql/sqlplus.ts`, `parseSqlPlus`) : `runStatements`
  traite lui-même les commandes SQL*Plus, comme SQL Developer, pour que leurs messages
  suivent la langue de l'interface : PROMPT écrit dans la console, EXEC devient un bloc
  `BEGIN …; END;`, `WHENEVER SQLERROR EXIT | CONTINUE` remplace le réglage « arrêter le
  script à la première erreur », EXIT / QUIT arrête l'exécution, SET, SPOOL, COLUMN… sont
  ignorées (signalées, sauf REM, SET SERVEROUTPUT, SET VERIFY, SET CONCAT et SHOW ERRORS,
  sans objet ici). Un script
  appelé (`@fichier`, `@@fichier`, `START fichier` ; `.sql` ajouté sans extension) est lu par
  `readSqlFile` (encodage détecté), découpé et ses instructions passent en tête de la file :
  `@@` est relatif au script appelant, `@` et START au fichier de la feuille (sinon au script
  appelant) ; 20 niveaux au plus ; ses arguments deviennent `&1`, `&2`…
- **Variables de substitution** (`lib/sql/substitution.ts`, Oracle) : avant d'être traitée,
  chaque instruction (commande SQL*Plus comprise, sauf REM) voit ses `&nom` remplacés,
  comme dans SQL*Plus y compris dans les chaînes, mais pas dans les commentaires ; un `.`
  termine le nom (`&schema..table`). Valeurs : DEFINE nom = valeur, ACCEPT (saisie avec
  son PROMPT et son DEFAULT), arguments d'un script appelé, `&&nom` (valeur demandée puis
  gardée) ; une variable non définie est demandée (`askText`, une fois par instruction),
  renoncer arrête l'exécution. DEFINE seul liste les variables, UNDEFINE les retire, SET
  DEFINE OFF / ON / caractère change ou coupe la substitution. État par session
  (`substitutionsOf`) : gardé d'une exécution à l'autre comme dans SQL*Plus, remis à zéro à
  la reconnexion.
- **Variables de liaison** (VARIABLE, PRINT ; Oracle) : déclarées par l'interface (état par
  session, `bindingsOf` de `lib/actions.ts`) et envoyées avec chaque instruction
  (`execute(…, binds)` → `execute_binds` du trait `Driver`, Oracle seulement). Le pilote
  lie celles que l'instruction cite (`bind_names`), avec leur type (NUMBER, BINARY_FLOAT /
  DOUBLE, VARCHAR2(n) / NVARCHAR2 / CHAR / NCHAR, 4000 par défaut, CLOB, NCLOB, REFCURSOR)
  et leur valeur en texte, puis les relit après l'exécution (`StatementResult::binds`) ; un
  REFCURSOR ouvert (`OPEN :rc FOR …`) est lu aussitôt et gardé par le moteur comme un
  résultat, que PRINT affiche dans la grille une seule fois (comme SQL*Plus, le curseur est
  alors consommé). PRINT d'une valeur, VARIABLE seul ou `VARIABLE nom` : console. Démo :
  `:nom := expression` et `OPEN :rc FOR` émulés dans les blocs, valeurs écrites dans les
  requêtes (`inlineBinds`).
- **SHOW ERRORS et SPOOL** : SHOW ERRORS [type [schéma.]nom] lit ALL_ERRORS
  (`showErrors` de `lib/actions.ts`) pour l'objet nommé, ou le dernier créé dans la
  session (`compiledObject` de `sqlplus.ts`, retenu même si la création a échoué), et écrit
  « ligne/colonne message » dans la console. SPOOL fichier [APPEND] (`.lst` ajouté sans
  extension, chemin relatif au fichier de la feuille) recopie la sortie de la console et
  les résultats des requêtes en texte aligné (`formatTable` de `lib/sql/spool.ts`, toutes
  les lignes du résultat) ; le fichier est écrit à SPOOL OFF, à un nouveau SPOOL et à la fin
  de chaque exécution (la démonstration le télécharge à SPOOL OFF seulement). SPOOL seul
  donne l'état.
- **Sortie texte : COLUMN et SET** (`lib/sql/spool.ts`, réglages par session : `textOf`) :
  le texte d'un résultat (SPOOL) suit les réglages de SQL*Plus. COLUMN nom HEADING (`|`
  coupe le titre), FORMAT A20 (largeur, texte continué à la ligne, ou coupé avec
  TRUNCATED) ou masque numérique (`formatNumber` : 9, 0, `,`, `.`, `$`, FM ; trop grand :
  `#`), NOPRINT, NULL, NEW_VALUE (variable de substitution qui reçoit la valeur de la
  dernière ligne, `applyNewValues`), CLEAR, ON / OFF ; COLUMN seul liste, CLEAR COLUMNS
  efface. SET accepte plusieurs options : LINESIZE (80 ; un enregistrement plus large
  continue sur les lignes suivantes, titres compris), PAGESIZE (titres répétés à chaque page,
  0 : sans titres ; sans réglage : une fois), HEADING, NULL, COLSEP, FEEDBACK (OFF : les
  comptes rendus « n lignes lues » ne vont pas dans le fichier), DEFINE, AUTOCOMMIT (ON,
  IMMEDIATE ou n > 0 : validation automatique, OFF ou 0 : manuelle ; même chemin que le bouton
  Auto / Manuel, `setAutoCommit` de `lib/transactions.ts`, qui fait d'abord valider ou annuler
  une transaction ouverte) ; SERVEROUTPUT,
  VERIFY, ECHO, TRIMSPOOL… sans objet et sans message, les autres signalées. La grille des
  résultats n'en tient pas compte, comme celle de SQL Developer.
  SHOW USER (`SELECT USER FROM dual`, sinon l'identifiant de la connexion), SHOW ALL et SHOW
  réglage (`SHOW_SETTINGS` de `sqlplus.ts` : autocommit, colsep, define, feedback, heading,
  linesize, null, pagesize, serveroutput, spool) écrivent l'état de la session dans la
  console, comme SQL*Plus.
- Le pilote Oracle garde un repli (PROMPT, EXEC, les autres ignorées sans message)
  pour ne jamais soumettre une commande SQL*Plus au serveur (ORA-00900). Une création PL/SQL
  avec erreurs (ORA-24344, `last_warning`) est rendue en erreur avec les lignes d'ALL_ERRORS.
- **Messages traduits** : le moteur ne renvoie jamais de texte dans une langue (codes d'erreur
  de `error.rs`, traduits par `i18n/errors.ts`) ; les seuls textes libres sont ceux du serveur
  (erreurs, NOTICE, DBMS_OUTPUT) et des scripts (PROMPT).
- **Centre de notifications** (`components/NotificationCenter.tsx`, `store/notifications.ts`,
  `lib/notifications.ts`, repris de Gitsune) : `notify` (`store/toasts.ts`) ajoute chaque
  message à l'historique (`record`), `notify.flash` non (« Copié ») ; les instructions en
  erreur (`runStatements`), les échecs de connexion et d'export y sont notés sans
  notification flottante (la console les affiche déjà), avec la source (connexion, onglet,
  feuille) pour y revenir d'un clic. Répétitions réunies, 300 entrées gardées
  (`datanuki.notifications`), erreurs non rattrapées de l'interface comprises
  (`installErrorLogging`, `lib/appLog.ts`). Journal en fichiers (`src-tauri/src/applog.rs`,
  tauri-plugin-log) : `datanuki.log` dans le dossier des journaux du système, 1 Mo par
  fichier, 5 gardés ; erreurs envoyées par l'interface (`log_frontend`, 60 par minute au
  plus), paniques ; texte nettoyé (identifiants des URL, `Password=` / `Pwd=` des chaînes de
  connexion, `IDENTIFIED BY`, en-têtes d'autorisation). `open_log_dir` ouvre le dossier.
- **Transactions** (`lib/transactions.ts`, `TransactionControls` de `Workspace.tsx`) :
  `set_auto_commit`, `in_transaction`, `commit`, `rollback` du trait `Driver`. Validation
  manuelle : Oracle par OCI (laissé sans validation automatique : la connexion, partagée
  avec l'annulation, ne peut plus en changer ; en automatique le pilote valide après chaque
  modification), MySQL par `autocommit = 0` ; PostgreSQL, SQL Server, SQLite et DuckDB
  l'émulent par un BEGIN avant la première instruction qui modifie (`opens_transaction` de
  `driver.rs`, comme psql : ni lectures, ni VACUUM, CREATE DATABASE…). État : `@@TRANCOUNT`
  (SQL Server), `dbms_transaction.local_transaction_id` (Oracle), suivi des instructions
  ailleurs (`transaction_keyword` : BEGIN, COMMIT, ROLLBACK ; DDL MySQL qui valide). L'état
  est relu après chaque exécution ; fermer un onglet, se déconnecter, supprimer la connexion
  ou repasser en automatique avec une transaction ouverte demande de la valider ou de
  l'annuler. Fermeture de la fenêtre : `onCloseRequested` du contrat (`confirmQuit`) ; Tauri
  attend la réponse puis détruit la fenêtre (permission `core:window:allow-destroy`) ; la démo
  n'a que l'avertissement générique `beforeunload` du navigateur. macOS : le « Quitter » (⌘Q)
  du menu par défaut est remplacé par un élément qui ferme la fenêtre (`src-tauri/src/menu.rs`),
  donc par la même confirmation. « Quitter » du Dock, fin de session, arrêt du Mac :
  `terminate.rs` ajoute `applicationShouldTerminate:` au délégué de tao
  (`TaoAppDelegateParent`, runtime Objective-C via objc2), qui annule la fin et ferme la
  fenêtre de la même façon.
- **Une seule instance** : `tauri-plugin-single-instance`, enregistré en premier dans
  `src-tauri/src/lib.rs` (comme Gitsune). Un second lancement s'arrête avant de créer sa
  fenêtre et son état (deux processus écriraient les mêmes `connections.json`,
  `workspace.json`…) ; l'instance ouverte remonte sa fenêtre (`show_main` : rétablie si
  réduite, montrée, mise au premier plan).
- **Listes virtualisées** (arborescence, grille, `@tanstack/react-virtual`) : seules les lignes
  visibles sont dessinées.
- **Thèmes** : variables CSS par palette (`data-palette`) et famille (`data-kind`) sur `<html>`
  (repris de Gitsune) ; l'éditeur et la coloration utilisent les mêmes variables. Accent des
  thèmes Datanuki : le bleu du fond de l'icône (`#3d82f0`, plus foncé en clair pour rester
  lisible). Contraste élevé (repris de Makeneko) : `useHighContrast` choisit les palettes
  `high-contrast-*` selon le réglage ou le système (`prefers-contrast`, `forced-colors`),
  ignore l'accent personnalisé et pose `data-focus="strong"` (contour de focus épais).
