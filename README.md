<p align="center">
  <img src="public/datanuki.svg" width="112" alt="Datanuki" />
</p>

<h1 align="center">Datanuki</h1>

<p align="center">
  Client de bases de données de bureau, rapide et élégant — l'héritier de SQL Developer.<br />
  SQL Server · PostgreSQL · Oracle · MySQL · MariaDB · SQLite · DuckDB — Windows · macOS · Linux.
</p>

---

## Fonctionnalités

- **Multi-bases** : SQL Server (instances nommées, Azure SQL, authentification Windows),
  PostgreSQL (et Aurora, Supabase, Neon, TimescaleDB…), Oracle (Instant Client), MySQL et
  MariaDB (et Aurora MySQL, PlanetScale, TiDB…), SQLite et DuckDB (embarqués, fichiers locaux),
  derrière un même moteur Rust.
- **Connexions** rangées par dossier, colorées (la production en rouge), testées avant
  enregistrement ; mots de passe dans le **trousseau du système**.
- **Onglets de session** mémorisés automatiquement, chacun avec ses **feuilles SQL** (texte,
  curseur) : on retrouve son travail au lancement suivant. Le bouton « + » ouvre l'accueil, une
  nouvelle connexion, un fichier .sql, ou une connexion, une feuille ou un fichier récent.
- **Feuilles enregistrées** (Ctrl+S, Ctrl+Maj+S) et rattachées à leur connexion : liste
  « Feuilles » dans la barre latérale, rouvertes dans un onglet de la bonne base, modifications
  non enregistrées signalées.
- **Fichiers .sql et PL/SQL** (.pks, .pkb…) : ouverture (Ctrl+O, ⌘O sur macOS, ou
  glisser-déposer sur la fenêtre) **sans connexion**, dans l'onglet « Fichiers », avec la
  coloration de leur dialecte (SQL standard, PL/SQL, T-SQL, PostgreSQL, MySQL, SQLite), deviné à
  l'ouverture et modifiable ; « Associer à une connexion… » quand on veut l'exécuter.
  Enregistrement dans l'**encodage d'origine** (UTF-8 avec ou sans BOM, UTF-16 des scripts
  SSMS, Windows-1252), rechargement quand une autre application le modifie, fichiers récents.
- **Arborescence** colorée et virtualisée : schémas, tables, vues, vues matérialisées, colonnes
  (icône selon le type, clé primaire), index, clés étrangères, contraintes, déclencheurs,
  fonctions, procédures, packages, séquences, types, synonymes, événements MySQL ; objets
  invalides signalés ; code source ou définition en un double-clic.
- **Fenêtres de conception** : création et modification des **tables** (colonnes, types
  suggérés, NULL, clé primaire, **auto-incrément**, valeurs par défaut, **index**, **clés étrangères** avec leurs
  actions ON DELETE / ON UPDATE, **contraintes CHECK**) et des **vues**, avec le script SQL généré
  dans le dialecte de la base, exécuté ou copié dans la feuille ; **exécution des fonctions et
  procédures** avec la saisie de leurs paramètres (entrée, sortie), passés par leur nom quand la
  base le permet (`nom => valeur` d'Oracle et de PostgreSQL, `@nom = valeur` de SQL Server),
  aussi dans les bases de démonstration (routines émulées).
- **Diagrammes** des tables, vues et relations (clés étrangères en pattes d'oie) : création
  depuis un schéma ou une sélection, déplacement des tables, zoom, disposition automatique ;
  enregistrés et listés dans la barre latérale. Tables et vues **glissées depuis
  l'arborescence**. **Relations dessinées à la souris** : le rond d'une colonne glissé sur une
  colonne d'une autre table (ou sur son en-tête, pour sa clé primaire) ouvre la fenêtre de la
  table sur la nouvelle clé étrangère. **Suppression** d'une relation (clic sur sa liaison, puis
  menu ou touche Suppr) ou d'une table (menu, ou Maj+Suppr), script affiché avant exécution ;
  une table peut aussi être seulement retirée du diagramme (Suppr). **Sélection multiple** (Ctrl
  ou Maj + clic, cadre tracé avec Maj, tout sélectionner) : tables déplacées, retirées ou
  supprimées ensemble, ou **alignées** (bords, centres, répartition régulière). **Annuler /
  rétablir** les modifications du diagramme (tables ajoutées, retirées, déplacées, alignées,
  disposition automatique). Diagramme **créé depuis un EDMX existant**
  (bouton « Diagramme depuis un EDMX… » de la liste des diagrammes, ou menu d'un schéma ;
  positions du concepteur de Visual Studio), qu'on complète avant de mettre l'EDMX à jour :
  affiché aussitôt depuis le fichier (colonnes et relations du modèle), puis **vérifié dans la
  base** en une requête par schéma (tables et colonnes absentes de la base, ou de l'EDMX,
  signalées). Rapide même avec des centaines de tables.
  **Export en PNG ou en SVG** (vectoriel), aux couleurs du thème, ou en **script SQL de
  création** (tables, contraintes, index, colonnes auto-incrémentées, clés étrangères, vues ;
  dans une feuille ou un fichier .sql), dans le dialecte de la base.
- **Entity Framework 6** : génération d'un modèle **EDMX** (Database First) depuis un
  diagramme ou un schéma — tables, vues, **fonctions et procédures** (méthodes du contexte et
  types complexes de leurs résultats), choisies dans des onglets séparés —, avec les **modèles
  T4** de Visual Studio qui en génèrent les classes et le contexte ; attache d'un EDMX existant
  et **mise à jour depuis la base** avec la liste des changements, en conservant les renommages
  faits dans Visual Studio. **Sous-diagrammes** du concepteur (dans l'EDMX ou son fichier
  `.edmx.diagram`) : à l'import, l'un d'eux ou un diagramme par sous-diagramme ; à la mise à
  jour, le diagramme du concepteur reflétant le diagramme de Datanuki, existant ou **créé**.
  Les EDMX produits sont validés par Entity Framework 6 lui-même (`tools/edmx-check`).
- **EF Core** : code C# comme `dotnet ef dbcontext scaffold` — une classe par table ou vue
  (vues sans clé), le contexte en Fluent API (clés, colonnes, relations), et les fonctions et
  procédures en méthodes du contexte (`Database.SqlQuery`, EF Core 8) avec la classe de leurs
  résultats. Code compilé et exécuté sur SQL Server, PostgreSQL et MySQL par
  `tools/efcore-check`.
- **Éditeur SQL** (CodeMirror 6) : coloration selon le dialecte, **auto-complétion** des tables
  et colonnes du schéma courant (Tab ou Entrée pour valider) **selon la clause** : colonnes de
  la table mise à jour après `UPDATE t SET`, des tables de l'instruction après `SELECT`,
  `WHERE`, `ON`, `ORDER BY`, de la table visée dans `INSERT INTO t (…)`, tables après `FROM`,
  `JOIN`, `UPDATE`, `INTO` ; surlignage de l'instruction que Ctrl+Entrée exécutera.
- **Panneaux ancrables**, façon Visual Studio : objets de la base, feuilles, diagrammes,
  résultats, console, plan et historique, dans trois zones (gauche, droite, bas) en groupes
  d'onglets ; glisser l'onglet d'un panneau affiche des guides (bords et boussole) pour
  l'ancrer ailleurs, clic droit pour l'ancrer, le fermer ou replier sa zone ; bouton
  « Panneaux » de la barre d'outils, raccourcis Ctrl+Alt+L (objets), Ctrl+Alt+R (résultats),
  Ctrl+Alt+O (console) ; ⌘⌃L, ⌘⌃R, ⌘⌃O sur macOS ; disposition retenue.
- **Exécution** : instruction sous le curseur (Ctrl+Entrée), sélection seule, script complet (F5) avec console
  (lignes lues ou modifiées, durées, NOTICE / DBMS_OUTPUT, erreurs), annulation (Ctrl+.),
  historique par connexion ; scripts Oracle avec leurs **commandes SQL\*Plus** (PROMPT affiché,
  EXEC, **scripts appelés** `@fichier`, `@@fichier` et `START` lus et exécutés à la suite,
  avec leurs arguments, **variables de substitution** `&nom`, `&&nom` et `&1` (DEFINE,
  UNDEFINE, ACCEPT, SET DEFINE ; valeur demandée si elle n'est pas définie), **variables de
  liaison** (VARIABLE, `:nom` dans les requêtes et les blocs, PRINT, REFCURSOR affiché dans
  la grille), **SHOW ERRORS** (erreurs de compilation du dernier objet créé ou d'un objet
  nommé), **SPOOL** (sortie et résultats recopiés dans un fichier texte) mis en forme par
  **COLUMN** (HEADING, FORMAT, NOPRINT, NULL, NEW_VALUE) et **SET** LINESIZE, PAGESIZE,
  HEADING, FEEDBACK, NULL, COLSEP, **SET AUTOCOMMIT** (mode Auto / Manuel de l'onglet), **SHOW USER**, **SHOW ALL** et
  SHOW d'un réglage,
  `WHENEVER SQLERROR`, EXIT ; SET, SPOOL… ignorées) et **erreurs de compilation** des
  procédures, fonctions et packages affichées (ligne/colonne) ; tous les **jeux de résultats** d'un lot ou d'une procédure
  (SQL Server, MySQL, MariaDB), chacun dans son onglet.
- **Transactions** : **Valider** (commit, F11) et **Annuler** (rollback, F12) dans la barre
  d'outils, comme SQL Developer ; validation **automatique** ou **manuelle** par onglet (bouton
  « Auto / Manuel », valeur par défaut dans les réglages) ; pastille tant que des
  modifications ne sont pas validées, et choix demandé avant de fermer l'onglet, de se
  déconnecter, de supprimer la connexion, de repasser en automatique ou de **quitter
  l'application** (bouton de la fenêtre, ⌘Q ou Dock sur macOS ; toutes les sessions concernées
  validées ou annulées ensemble).
- **Centre de notifications** (cloche de la barre d'onglets) : historique des erreurs
  (instructions, connexions, fichiers) et des opérations terminées, filtrable, détail copiable,
  clic pour revenir à la feuille ou à la connexion concernée, gardé d'un lancement à l'autre ;
  **journal en fichiers** (`datanuki.log`, sans mots de passe) ouvrable depuis le panneau ou
  les réglages.
- **Résultats** dans une grille virtualisée : tri, colonnes redimensionnables, copie (valeur,
  ligne, colonne, tout, en INSERT), **export Excel (.xlsx) et CSV**. Un **onglet par
  résultat** : ceux des exécutions précédentes restent ouverts (20 au plus), réexécuter la même
  requête met son onglet à jour ; fermeture par ×, clic du milieu ou menu. Résultat limité par
  les réglages : **« Toutes les lignes »** relit la requête sans limite (aussi
  Ctrl+Alt+Entrée, ou clic droit sur « Exécuter »), et l'export propose toutes les lignes.
- **Plans d'exécution** (F10) et **plans réels** (F6, requête exécutée puis annulée) : arbre des
  opérations avec coûts, lignes estimées et réelles, temps, et **points d'attention** expliqués
  (parcours complets, points chauds, estimations erronées, débords sur disque).
- **Thèmes** Datanuki, Darcula, One Dark, Nord, Solarized, GitHub, IntelliJ ; accent, densité,
  police du code ; animations (désactivables). Interface en **français, anglais et serbe**.

## Captures

| Connexions                                     | Résultats (Oracle)                                     |
| ---------------------------------------------- | ------------------------------------------------------ |
| ![Connexions](docs/screenshots/01-accueil.png) | ![Résultats](docs/screenshots/02-oracle-resultats.png) |

| Plan réel analysé (SQL Server)                  | Script et console (PostgreSQL)                       |
| ----------------------------------------------- | ---------------------------------------------------- |
| ![Plan](docs/screenshots/03-sqlserver-plan.png) | ![Console](docs/screenshots/04-postgres-console.png) |

| Fichier déposé sur la fenêtre                       | Package PL/SQL ouvert sans connexion            |
| --------------------------------------------------- | ----------------------------------------------- |
| ![Dépôt](docs/screenshots/11-fichier-sql-depot.png) | ![Fichier](docs/screenshots/12-fichier-sql.png) |

| MySQL                                             | DuckDB : plan réel                             |
| ------------------------------------------------- | ---------------------------------------------- |
| ![MySQL](docs/screenshots/13-mysql-resultats.png) | ![DuckDB](docs/screenshots/14-duckdb-plan.png) |

| Modification d'une table                           | Exécution d'une fonction                                |
| -------------------------------------------------- | ------------------------------------------------------- |
| ![Table](docs/screenshots/15-conception-table.png) | ![Fonction](docs/screenshots/16-execution-fonction.png) |

| Clés étrangères d'une table                                            |
| ---------------------------------------------------------------------- |
| ![Clés étrangères](docs/screenshots/19-conception-cles-etrangeres.png) |

| Diagramme du schéma                             | Modèle Entity Framework (EDMX)                    |
| ----------------------------------------------- | ------------------------------------------------- |
| ![Diagramme](docs/screenshots/17-diagramme.png) | ![EDMX](docs/screenshots/18-entity-framework.png) |

| Diagramme exporté en PNG                                        |
| --------------------------------------------------------------- |
| ![Diagramme exporté](docs/screenshots/20-diagramme-exporte.png) |

| Code EF Core                                | Table glissée sur le diagramme                              |
| ------------------------------------------- | ----------------------------------------------------------- |
| ![EF Core](docs/screenshots/21-ef-core.png) | ![Glisser-déposer](docs/screenshots/22-glisser-deposer.png) |

| Relation dessinée dans le diagramme                             | Clé étrangère proposée                                           |
| --------------------------------------------------------------- | ---------------------------------------------------------------- |
| ![Nouvelle relation](docs/screenshots/23-nouvelle-relation.png) | ![Clé étrangère](docs/screenshots/24-relation-cle-etrangere.png) |

| Menu d'une relation                                | Table supprimée depuis le diagramme                             |
| -------------------------------------------------- | --------------------------------------------------------------- |
| ![Relation](docs/screenshots/25-relation-menu.png) | ![Supprimer une table](docs/screenshots/26-supprimer-table.png) |

| Sélection multiple (cadre)                                        |
| ----------------------------------------------------------------- |
| ![Sélection multiple](docs/screenshots/27-selection-multiple.png) |

Application de bureau sur un vrai serveur PostgreSQL 16 :
![Application](docs/screenshots/07-application-postgres-reel.png)

## Développer

Prérequis : Node.js 22, Rust stable ; sous Linux, les dépendances de Tauri
(`libwebkit2gtk-4.1-dev librsvg2-dev libdbus-1-dev`). Pour Oracle : Oracle Instant Client 64 bits.

```sh
npm install
npm run dev        # interface seule dans le navigateur, avec des bases de démonstration
npm run app        # application de bureau (moteur Rust réel)
npm run app:build  # installateurs
npm run screenshots # captures (avec `npm run dev` lancé ; CHROMIUM_PATH pour un Chromium existant)
```

Vérifications (tests sur de vrais serveurs, facultatifs :
`DATANUKI_TEST_PG=hôte:port:base:utilisateur:mot de passe` et
`DATANUKI_TEST_MYSQL=hôte:port:utilisateur:mot de passe`, MySQL ou MariaDB) :

```sh
npm run format:check && npm run lint && npm run typecheck && npm test
cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
```

## Architecture

Voir [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). En bref : une interface React (zustand,
CodeMirror, listes virtualisées, motion) parle à un moteur Rust par des commandes Tauri ; le
moteur ouvre les sessions, exécute les requêtes, garde les résultats, lit les plans d'exécution
et exporte ; les mots de passe restent dans le trousseau du système.

## Licence

MIT. Les modèles T4 d'Entity Framework (`src/lib/edmx/templates/`) viennent de
[dotnet/ef6tools](https://github.com/dotnet/ef6tools) (MIT, © .NET Foundation and Contributors).
