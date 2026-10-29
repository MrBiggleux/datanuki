# Datanuki — notes pour les agents

Client de bases de données de bureau (l'équivalent rapide de SQL Developer) : Tauri 2 + React 19 /
TypeScript (Vite) + moteur Rust. Windows, macOS et Linux. Voir docs/ARCHITECTURE.md.

- Moteur : `crates/datanuki-core` (sans Tauri, testable seul) : pilotes SQLite (rusqlite),
  PostgreSQL (tokio-postgres), SQL Server (tiberius : annulation par Attention TDS,
  connexion vérifiée après une inactivité et rouverte si coupée), Oracle (crate `oracle`, Instant Client chargé
  à l'exécution), MySQL et MariaDB (mysql_async), DuckDB (crate `duckdb`, compilé avec
  l'application : long à la première compilation), Salesforce en lecture seule (`drivers/salesforce.rs` :
  API REST par reqwest, SOQL, describe ; OAuth « device » : `device_start` / `device_poll`,
  jeton d'actualisation au trousseau comme un mot de passe, `salesforce-grant:` dans
  `commands.rs` ; dialecte `soql` de l'éditeur, `lib/sql/codemirror.ts` ; _Query Plan_ lu par `plan::parse_salesforce`, plans candidats et `PlanNode.chosen` ; testé contre une fausse API locale ; docs/SALESFORCE.md) derrière le trait `Driver` (`driver.rs`) ; sessions et résultats paginés
  (`session.rs` ; catalogue lu sur des connexions à part, `Catalog` / `reader()` : toute
  nouvelle méthode de lecture du catalogue passe par lui), plans d'exécution normalisés et analysés (`plan.rs`), export CSV / Excel
  (`export.rs`). Commandes Tauri, connexions enregistrées et trousseau : `src-tauri/src/`.
- Interface : `src/` (zustand, CodeMirror 6, @tanstack/react-virtual, motion, lucide-react).
  Panneaux ancrables façon Visual Studio, groupes d'onglets par zone (gauche, droite, sous
  l'éditeur, tout en bas `footer` ; parts normalisées par `groupShare`, repris de Makeneko et
  Loginu : corriger ensemble) : `lib/docking.ts` (testé),
  `store/layout.ts`, `components/workspace/Dock.tsx` ; nouveau panneau : `TOOL_PANELS`,
  `PANEL_INFO` (`dockMenu.tsx`), son contenu dans `Workspace` (`DockContent`). Le
  contrat interface ↔ moteur est `src/lib/backend/index.ts` + `src/lib/types.ts` ; garder
  `tauri.ts`, `demo.ts` et les commandes Rust (`src-tauri/src/commands.rs`) alignés. Les types
  Rust sont sérialisés en camelCase (énumérations en kebab-case).
- Aides IA (désactivées par défaut, docs/AI.md) : `src-tauri/src/ai.rs` (fournisseurs, flux,
  consignes `sql_prompt`), `copilot.rs`, `assist.rs` (commandes, règle `DATANUKI_AI`, clés au
  trousseau) ; interface `lib/assist.ts`, `store/assist.ts`, `lib/aiContext.ts` (structure
  lue en arrière-plan par `lib/schemaIndex.ts`, instantané groupé de `compare.rs`),
  `lib/aiActions.ts`, historique des réponses par connexion (`src-tauri/src/answers.rs`,
  `store/aiAnswers.ts`, vues de `AssistantPanel`), `lib/aiModel.ts` (modèles EF et diagrammes), `lib/aiComments.ts`
  (commentaires proposés, `CommentsDialog`), démo `demoAi.ts`. Couche reprise de Makeneko et Gitsune : corriger les
  trois ensemble. Jamais de données des bases envoyées au modèle : la structure seulement.
- `npm run dev` fait tourner l'interface dans un navigateur avec le moteur de démo (`demo.ts` :
  vraies bases SQLite en WebAssembly par sql.js, présentées comme SQL Server, PostgreSQL, Oracle
  et SQLite) : pratique pour développer et faire des captures (`npm run screenshots`).
- Feuilles enregistrées (`lib/worksheetActions.ts`) et fichiers .sql (`lib/fileActions.ts`,
  encodage détecté et conservé par `src-tauri/src/files.rs`) ; une feuille est liée à l'un ou
  à l'autre (`savedId` ou `file`), `savedSql` signale les modifications. Onglets et feuilles
  gardés par le moteur (`workspace.json`, `src-tauri/src/workspace.rs`, `store/tabs.ts`),
  enregistrement automatique des feuilles liées : `lib/autoSave.ts`. Sans demande explicite,
  un fichier s'ouvre dans l'onglet « Fichiers » (onglet sans connexion, `connectionId` nul), avec
  le dialecte de la feuille (`lib/sql/dialect.ts`) ; nouvelle base : `Provider` (Rust et TS),
  `PROVIDER_DIALECTS`, logo dans `src/assets/providers/`, traductions, démo.
- Fenêtres de conception (`components/designer/`) : le SQL est produit par `lib/ddl/` (testé,
  par dialecte ; commentaires : `comment.ts`, lus par `Driver::comment` et `ColumnInfo.comment`)
  et exécuté par `lib/ddlActions.ts`. Diagrammes : `components/diagram/`,
  enregistrés par le moteur (`diagrams.json`, `src-tauri/src/store.rs`). EDMX (Entity
  Framework 6) : `lib/edmx/` (testé) ; une mise à jour ne touche que les différences du modèle
  conceptuel pour garder les renommages faits dans Visual Studio (ou approuvés depuis l'IA :
  `refactor.ts`). Après un changement de
  l'EDMX, le faire valider par EF 6 (.NET 8, voir `tools/edmx-check/README.md`) :
  `DATANUKI_EDMX_SAMPLES=/tmp/edmx npx vitest run src/lib/edmx`, puis
  `dotnet run --project tools/edmx-check -- /tmp/edmx/*.edmx`. Code EF Core :
  `lib/efcore/` ; le compiler et l'exécuter avec `tools/efcore-check` (voir son README).
- Comparaison de schémas et de données : moteur `compare.rs` (instantané en lot :
  `Driver::schema_design`, `schema_sources` ; données en flux : `Driver::scan`, `Matcher`),
  interface `lib/compare/` (testé : différences, scripts), `lib/compareActions.ts`,
  `components/compare/` ; nouveau pilote : remplacer ces méthodes par des requêtes groupées.
- Chaînes de connexion : `lib/connectionString.ts` (testé, extraction des champs) et
  `ConnectionConfig.connectionString` (gardée telle quelle, sans mot de passe) lue par chaque
  pilote réseau (`config_from_string` / `opts_from_string`, testés) ; nouveau pilote : les deux.
  Schéma courant d'une connexion : `ConnectionConfig.schema`, appliqué par
  `driver::connect` (`Driver::use_schema`) à chaque connexion, catalogue compris.
  Schémas affichés : `connectionFilter` de `lib/schemaFilter.ts` (par défaut le schéma courant
  seul pour Oracle ou un schéma fixé ; « Tout afficher » enregistre `ALL_SCHEMAS`).
- Accueil : dossiers imbriqués (`folder` = « a/b »), étiquettes (`tags`), vue liste et
  statistiques : `lib/connectionList.ts` (testé), `lib/folderActions.ts`, `components/home/`.
  Vérification des connexions : moteur `check.rs` (`needs_password`, miroir `needsPassword`
  de `types.ts`), commande `check_connections`, `store/health.ts`, `ConnectionCheckDialog`.
- Import des connexions d'autres outils : `lib/connectionImport/` (testé, fichiers fictifs
  `samples.ts`, jamais de vrai fichier), emplacements habituels `src-tauri/src/imports.rs`,
  `ImportConnectionsDialog` ; nouvel outil : `ImportTool`, `detectTool`, lecteur, emplacements.
  Archive chiffrée de SQLcl / SQL Developer (`.backup`) : `src-tauri/src/sqlcl_archive.rs`,
  testée sur `src-tauri/testdata/sqlcl-exemple.backup` (fictive, produite par SQLcl).
- Découpage des scripts en instructions (`src/lib/sql/split.ts`, testé) : côté interface, pour
  « exécuter l'instruction sous le curseur » ; le moteur exécute une instruction à la fois.
  Commandes SQL*Plus (PROMPT, `@fichier`, EXIT…) : traitées par `runStatements`
  (`lib/sql/sqlplus.ts`). Éditeur : aller à la définition (`lib/sql/definition.ts` testé,
  `lib/definition.ts`, `workspace/definitionLinks.ts`), majuscules à la frappe
  (`lib/sql/keywordCase.ts`), mise en forme (`lib/sql/format.ts`, sql-formatter chargé à la
  demande ; `formatInEditor` de `lib/editors.ts`), conditions ON des JOIN (`joinConditions` de
  `lib/sql/complete.ts`), PL/SQL wrappé (`lib/sql/unwrap.ts`, testé sur les exemples
  d'Oracle). Fonctions, procédures, packages et leurs membres : `Driver::routines` (Oracle :
  ALL_PROCEDURES + ALL_ARGUMENTS, `routine_rows` testé ; ailleurs, l'arborescence), commande
  `routines`, `TabSession.routines`, `routineSources` de `SqlEditor`, `packageAfterDot` de
  `lib/sql/complete.ts`. Packages de constantes : `lib/sql/packages.ts` (testé : constantes et
  membres de la spécification, remplacement `PKG.CONSTANTE`), `store/constants.ts` (packages
  marqués par connexion), `lib/constantActions.ts` (`withConstants` à l'exécution). Le moteur ne renvoie aucun texte à afficher : des codes d'erreur.
- Modification des données dans la grille : `lib/gridEdit.ts` (testé : table d'une requête
  simple, littéraux par base, UPDATE / INSERT / DELETE par la clé primaire),
  `lib/gridEditActions.ts`, `store/gridEdits.ts`, `ResultGrid` (`edit`).
- Requêtes paramétrées : `lib/sql/params.ts` (testé : marques, littéraux, valeurs des
  journaux), `withParams` de `lib/actions.ts`, `Sheet.params`, panneau `ParametersView`,
  saisie `ParamFields` / `askParameters`.
- Import de données dans une table : moteur `import.rs` (testé : CSV, classeurs par
  calamine, littéraux, INSERT par lots ; tout ou rien), commandes `preview_data_file`,
  `import_data`, `import_cancel` ; `lib/dataImport.ts` (testé), `ImportDataDialog`.
- Dépendances d'un objet : `Driver::dependencies` (catalogue pour PostgreSQL, SQL Server,
  Oracle, MySQL / MariaDB ; par défaut `by_text` de `dependencies.rs`, testé, lignes lues par
  `dependency_rows`), commande `dependencies` ; `lib/dependencies.ts` (testé : miroir du
  relevé par le texte pour la démo, disposition du mini-diagramme, script de suppression),
  `DependenciesDialog` (menus « Dépendances… » et « Supprimer… » de l'arborescence),
  avertissements de `dropTablesFromDiagram`. `dropObject` de `lib/ddl/drop.ts` (DROP hors
  tables) sert aussi à la comparaison.
- Signets de l'arborescence : `store/bookmarks.ts` (par connexion, stockage local), dossier
  « Signets » de `ObjectTree` (clés `bx|…` / `bf|…`). Feuilles enregistrées : `folder` et
  `pinned` (`worksheets.rs`), rangement testé dans `lib/worksheetGroups.ts`, actions
  (épingler, ranger, exporter en .sql) dans `lib/worksheetActions.ts`, épinglées sur la carte
  de l'accueil (`FolderGrid`).
- Comparer deux résultats : `compare_result_rows` de `compare.rs` (colonnes rapprochées par
  nom, `Matcher`), `Sessions::retain_result` / `compare_results` (testés), commandes
  `retain_result` et `compare_results` ; `store/resultCompare.ts` (résultat A retenu),
  `CompareButton` de `ResultsPanel`, `CompareResultsDialog` (`RowsTable` de l'onglet
  Comparaison) ; démo : `compareResultRows` de `demoCompare.ts`.
- Graphique et carte d'un résultat : `lib/chart.ts` et `lib/geo.ts` (testés : nature des
  colonnes, séries, graduations ; WKT, GeoJSON, WKB, Mercator), `ResultChart` et `ResultMap`
  (`React.lazy`, fond world-atlas embarqué ; tuiles OpenStreetMap en option, réglage
  `mapTiles` désactivé par défaut, `visibleTiles`, CSP `img-src` de `tauri.conf.json`), choix de la vue `store/resultViews.ts`
  (`ViewSwitch` de `ResultsPanel`) ; couleurs des séries `--chart-1` à `--chart-8` des thèmes
  (palette validée pour le daltonisme, ordre fixe, couleur attachée à la colonne).
- Snippets : `src-tauri/src/snippets.rs` (`snippets.json`, exemples au premier lancement,
  testé), commandes `list_snippets`, `save_snippet`, `delete_snippet` ; `lib/snippets.ts`
  (testé : portée, rangement, champs), `store/snippets.ts` (dossiers vides : `useSnippetFolders`), `lib/snippetActions.ts`
  (dossiers créés, renommés, supprimés depuis le panneau), panneau `SnippetList` (dock
  `snippets`), `SnippetDialog`, `insertSnippet` de `lib/editors.ts`, auto-complétion
  (`snippetSource` de `SqlEditor`) ; démo `demoSnippets.ts`.
- Sections des résultats sur une ou plusieurs colonnes : `lib/gridGroups.ts` (testé : `order`
  réordonné, groupes repliés retirés avec leurs sous-groupes, bandeaux intercalés),
  `ResultGrid` (`groupBy`, `GroupRow`, `scrollToRow` pour passer d'une ligne à sa place dans
  la liste affichée). Formules du pied : `lib/gridAggregates.ts` (testé), `formulas` et
  `grid-footer` de `ResultGrid`, sous-totaux dans `GroupRow`. Mise en forme conditionnelle :
  `lib/gridFormat.ts` (testé : conditions, barres, échelles), `store/gridFormats.ts`,
  `GridFormatDialog`, classes `.fmt-*` (couleurs du thème).
- Activité des bases (sessions, verrous) : `Driver::activity` / `Driver::end_session`
  (requêtes par pilote, lignes lues par `activity_rows` de `drivers/mod.rs`, `kill_id` vérifié
  par `Session::end_session`), commandes `activity` et `end_session`, `ActivityCenter` (à côté
  de la cloche, `TabStrip`) ; démo : sessions simulées de `demo.ts`.
- Fermeture de l'application : `confirmQuit` (`lib/transactions.ts`) relit l'état des transactions
  avec une attente bornée (`TRANSACTION_CHECK` de `session.rs`, délai d'appel Oracle) : une
  connexion morte ne doit jamais bloquer la fermeture.
- Erreurs : `notify` (`store/toasts.ts`) les garde dans le centre de notifications et le
  journal en fichiers (`src-tauri/src/applog.rs`) ; `record` pour l'historique seul.
- Vérifications : `npm run format:check && npm run lint && npm run typecheck && npm test` et
  `cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`
  (sous Linux, `src-tauri` exige `dist/` : `mkdir -p dist && touch dist/index.html`). Tests
  PostgreSQL réels : `DATANUKI_TEST_PG=hôte:port:base:utilisateur:mot de passe cargo test -p datanuki-core` ;
  MySQL / MariaDB : `DATANUKI_TEST_MYSQL=hôte:port:utilisateur:mot de passe`.
- Raccourcis : déclarés une seule fois dans `src/lib/shortcuts.ts` (`SHORTCUTS`, variante macOS
  si une touche de fonction est peu pratique) et affichés par `shortcutText` / `withShortcut` /
  `<Keys>` (⌘⇧S sur macOS, Ctrl+Maj+S ailleurs) ; jamais « Ctrl+… » en dur dans un texte.
- Transfert de l'environnement (Réglages › Transfert) : `src-tauri/src/environment.rs`
  (chiffrement par ring, testé), commandes `export_environment`, `inspect_environment`,
  `import_environment`, `RecordStore::import` ; `lib/environmentActions.ts` (réglages du
  stockage local), `TransferSettings` ; démo `demoEnvironment.ts` (même format, WebCrypto).
  Tout nouveau magasin du moteur : l'ajouter à `Environment`.
- Secrets : mots de passe uniquement dans le trousseau du système (crate `keyring`), jamais dans
  `connections.json` ni envoyés à l'interface.
- Listes déroulantes : `Select` (choix dans une liste) ou `Combobox` (texte libre +
  suggestions) de `src/components/Select.tsx` (repris de Makeneko et Gitsune, logique testée
  dans `lib/listbox.ts`) plutôt que `<select>` / `<datalist>` natifs, dessinés par le système
  hors du thème (interdits par ESLint) ; choix de la base : `ProviderSelect`. Recherche :
  `SearchBar` (éditeur : `workspace/editorSearch.ts`, grille : `lib/gridSearch.ts`).
- Thèmes : palettes en variables CSS (`src/styles/themes.css`, liste dans `src/lib/themes.ts`) ;
  jamais de couleur en dur dans les composants. Icônes des objets : `src/components/objectIcons.tsx`.
- Textes de l'interface, commentaires et docs en français ; traductions anglaise et serbe
  (latin) obligatoires (`src/i18n/locales/`, le français est la référence typée). Quelques
  « astuce React : … » en commentaire sont bienvenus (l'auteur apprend React).
- Titres de PR / commits en Conventional Commits.
- Publication locale (sans Actions) pour le site du Bestiaire : `npm run publication`
  (`scripts/publication.mjs`, logique testée dans `scripts/lib/publication.mjs`) →
  `publication/historique.json` + `publication/<version>/notes.md` + installateurs (format
  du site : `historiqueDepuisReleases` du Bestiaire) ; `--release` publie la release GitHub
  (le job `verifier` de `release.yml` saute alors la compilation) et prévient le site. Script
  commun aux six applications de la suite (réglages propres : `publication` de package.json) :
  le corriger dans toutes.
