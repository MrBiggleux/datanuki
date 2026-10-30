<p align="center">
  <img src="public/datanuki.svg" width="112" alt="Datanuki" />
</p>

<h1 align="center">Datanuki</h1>

<p align="center">
  Client de bases de données de bureau, rapide et élégant — l'héritier de SQL Developer.<br />
  SQL Server · PostgreSQL · Oracle · MySQL · MariaDB · SQLite · DuckDB · Salesforce — Windows · macOS · Linux.
</p>

---

## Fonctionnalités

- **Multi-bases** : SQL Server (instances nommées, Azure SQL avec reconnexion automatique
  après une coupure de la passerelle, authentification Windows),
  PostgreSQL (et Aurora, Supabase, Neon, TimescaleDB…), Oracle (Instant Client), MySQL et
  MariaDB (et Aurora MySQL, PlanetScale, TiDB…), SQLite et DuckDB (embarqués, fichiers locaux),
  et **Salesforce en lecture seule** (requêtes SOQL par l'API REST, autorisation OAuth dans le
  navigateur, voir [docs/SALESFORCE.md](docs/SALESFORCE.md)), derrière un même moteur Rust.
- **Connexions** rangées dans des **dossiers imbriqués** (comme SQL Developer ou DataGrip :
  créer, renommer, replier, glisser-déposer, « Déplacer vers… »), marquées d'**étiquettes**
  (filtre de l'accueil, toutes exigées ; modifiables sur place depuis la liste ou le menu
  d'une connexion), colorées (la production en rouge), testées avant
  enregistrement ; mots de passe dans le **trousseau du système**. Accueil en **tuiles** ou en
  **liste** triable avec des **statistiques** gardées sur le poste (bases utilisées, connexions
  actives ou inutilisées, instructions exécutées et en erreur, durée moyenne, connexion la plus
  utilisée). Base choisie dans une **liste déroulante** ; adresse saisie champ par champ ou
  par une **chaîne de connexion** collée (URL, ADO.NET, JDBC, clé=valeur de libpq, Oracle
  `compte@//hôte:port/service`, descripteur ou alias TNS) : base et champs reconnus, puis
  « Remplir les champs » ou chaîne **gardée telle quelle** (paramètres avancés compris), son
  mot de passe retiré et rangé au trousseau. Oracle : connexion d'administration (**SYSDBA**,
  SYSOPER, SYSBACKUP, SYSDG, SYSKM, SYSRAC, SYSASM) choisie dans la connexion, écrite dans le
  compte comme dans SQL\*Plus (« sys as sysdba ») ou reprise à l'import (SQL Developer, DBeaver,
  DataGrip), et authentification du système d'exploitation (`/ AS SYSDBA`, comptes OPS$).
- **Vérification des connexions** (accueil, menu d'un dossier ou d'une connexion) : chacune
  ouverte puis refermée, plusieurs à la fois, pour voir celles qui **répondent** (temps, version
  du serveur), celles **en erreur** (serveur injoignable, identifiants refusés…) et celles où
  **il manque un mot de passe** (pas essayées, pour ne pas verrouiller le compte ; saisi sur
  place, rangé au trousseau puis vérifié). Pastille d'état sur les tuiles et dans la liste.
- **Import des connexions** d'autres outils (accueil ou menu « + ») : SQL Developer, DBeaver,
  DataGrip et IDE JetBrains, SSMS (serveurs inscrits), Azure Data Studio, extension SQL Server
  de VS Code, pgAdmin 4 et MySQL Workbench. Fichiers cherchés aux emplacements habituels (ou
  choisis à la main), connexions passées en revue avant l'import : doublons décochés, dossiers
  et couleurs repris, limites signalées (SID, tunnel SSH, authentification Azure) ; alias TNS
  de SQL Developer résolus par le `tnsnames.ora` du poste (`TNS_ADMIN`, dossier choisi dans
  SQL Developer, `ORACLE_HOME`) ; mots de passe enregistrés par SQL Developer (clé du poste, ou
  clé choisie à l'export) et DBeaver repris sur demande, rangés dans le trousseau ; archives
  chiffrées de SQLcl et SQL Developer (`CONNMGR EXPORT`, `.backup`) ouvertes avec leur clé,
  dossiers, rôles (SYSDBA…) et mots de passe compris.
- **Partage d'une connexion** avec un collègue (menu de la connexion › « Partager… ») : la
  configuration, et le mot de passe du trousseau si demandé, chiffrés par une phrase de passe
  proposée (AES-256-GCM, clé PBKDF2-SHA256 de 600 000 itérations ; validité d'une heure, d'un
  jour, d'une semaine ou sans limite, chiffrée elle aussi), en texte compact `DNK1.…` à copier
  ou en **QR code** affiché ou enregistré en PNG ; la phrase se transmet par un autre canal.
  Reçu par « Importer un partage… » (menu « + », accueil) : texte collé, photo ou capture du QR
  code lue dans l'interface ; connexion montrée avant l'import, sans jamais afficher le mot
  de passe, qui rejoint le trousseau.
- **Schémas affichés** par connexion (arborescence, sélecteurs de schéma, comparaison) : le
  schéma du compte (un compte, un schéma sous Oracle) et des schémas choisis ; « Ne montrer que
  ce schéma » ou « Masquer ce schéma » depuis l'arborescence, les autres restent utilisables
  dans les requêtes. Par défaut, seul le schéma courant est affiché sous Oracle ou quand la
  connexion fixe un schéma ; « Afficher tous les schémas » est retenu pour la connexion.
  Seuls les schémas où le compte a accès sont listés (Oracle : un objet
  visible ; PostgreSQL : droit d'usage). **Schéma courant** choisi dans la connexion (liste
  lue sur le serveur) pour un compte applicatif dont les objets sont dans un autre schéma :
  `CURRENT_SCHEMA` d'Oracle, `search_path` de PostgreSQL, schéma de l'onglet sous SQL Server.
- **Onglets de session** mémorisés automatiquement, chacun avec ses **feuilles SQL** (texte,
  curseur), gardés par le moteur (`workspace.json`, sans la limite de taille de la WebView) :
  on retrouve son travail au lancement suivant. **Enregistrement automatique** des feuilles
  enregistrées et, au choix, des fichiers .sql après une pause dans la frappe (Réglages ›
  Éditeur). Le bouton « + » ouvre l'accueil, une
  nouvelle connexion, un fichier .sql, ou une connexion, une feuille ou un fichier récent.
- **Feuilles enregistrées** (Ctrl+S, Ctrl+Maj+S) et rattachées à leur connexion : liste
  « Feuilles » dans la barre latérale, rouvertes dans un onglet de la bonne base, modifications
  non enregistrées signalées.
- **Fichiers .sql et PL/SQL** (.pks, .pkb…) : ouverture (Ctrl+O, ⌘O sur macOS, ou
  glisser-déposer sur la fenêtre) **sans connexion**, dans l'onglet « Fichiers », avec la
  coloration de leur dialecte (SQL standard, PL/SQL, T-SQL, PostgreSQL, MySQL, SQLite, SOQL), deviné à
  l'ouverture et modifiable ; « Associer à une connexion… » quand on veut l'exécuter.
  Enregistrement dans l'**encodage d'origine** (UTF-8 avec ou sans BOM, UTF-16 des scripts
  SSMS, Windows-1252), rechargement quand une autre application le modifie, fichiers récents.
- **Arborescence** colorée et virtualisée : schémas, tables, vues, vues matérialisées, colonnes
  (icône selon le type, clé primaire), index, clés étrangères, contraintes, déclencheurs,
  fonctions, procédures, packages, séquences, types, synonymes, événements MySQL ; objets
  invalides signalés ; code source ou définition en un double-clic. Catalogue lu sur des
  connexions à part : catégories chargées en parallèle, sans attendre une requête en cours.
- **Import de données** (menu d'une table : « Importer des données… ») : fichier CSV
  (séparateur et encodage reconnus) ou classeur Excel / OpenDocument (feuille au choix),
  aperçu, colonnes rapprochées par leur nom (à corriger au besoin), nombres à la française
  (`1 234,5`), dates jour ou mois d'abord, cellules vides en NULL, table vidée avant si
  voulu ; insertion par lots dans le moteur, avec progression et annulation, **tout ou
  rien** (ligne en échec indiquée).
- **Dépendances d'un objet** (menu d'un objet : « Dépendances… ») : mini-diagramme centré sur
  l'objet — à gauche ce qu'il emploie, à droite ce qui l'emploie (clés étrangères, code des
  vues et routines, déclencheurs, valeurs par défaut) — un clic recentre sur un autre objet ;
  lues dans le catalogue (PostgreSQL `pg_depend`, SQL Server, Oracle `ALL_DEPENDENCIES`) ou
  relevées dans le texte du code (SQLite, DuckDB, MySQL, MariaDB). **Suppression** (« Supprimer… »)
  avec ce qu'elle touche : clés des autres tables supprimées d'abord, objets qui deviendront
  invalides, CASCADE de PostgreSQL au choix, script affiché ; mêmes avertissements quand on
  supprime des tables depuis un diagramme.
- **Signets et feuilles épinglées** : objets mis en signet (menu d'un objet) gardés en tête de
  l'arborescence, tous schémas confondus ; feuilles enregistrées **épinglées** (en tête de la
  liste et sur la carte de la connexion, rouvertes en un clic) et rangées par **dossiers**
  imbriqués (« Rapports/Mensuels ») ; une feuille ou un dossier entier enregistré en fichiers
  `.sql`, à versionner ou à partager.
- **Comparer deux résultats** (bouton « Comparer » d'un résultat) : retenir un résultat (A),
  puis le comparer à un autre (B) — la même requête après une modification, ou une autre base ;
  colonnes rapprochées par leur nom, lignes par la clé choisie (ou entières), lignes
  modifiées (cellules en évidence), retirées et ajoutées ; le résultat retenu survit à la
  réexécution de sa requête.
- **Graphique et carte d'un résultat** (grille / graphique / carte, en haut du résultat) :
  courbe, barres, secteurs ou nuage de points, axes devinés (dates en X, nombres en Y) et
  modifiables, infobulles au survol ; **carte des géodonnées** (colonnes latitude /
  longitude, géométries WKT, GeoJSON ou WKB de PostGIS) sur un fond de carte embarqué
  (Natural Earth), sans rien demander au réseau, ou en option (désactivée par défaut) sur les
  tuiles d'OpenStreetMap ; vues chargées à la demande.
- **Transfert vers une autre machine** (Réglages › Transfert) : connexions, feuilles
  enregistrées, snippets, diagrammes, historique de l'assistant IA et réglages de l'interface
  dans un fichier `.datanuki` chiffré par un mot de passe (AES-256-GCM, clé PBKDF2-SHA256 de
  600 000 itérations) ; mots de passe des connexions et clés IA seulement si demandé, remis au
  trousseau à l'import ; contenu affiché avant d'importer (ajouts, ou remplacements à
  identifiant égal).
- **Snippets** (panneau à côté des feuilles) : requêtes types modifiables, rangées par
  dossiers, proposées à toutes les bases, à celles d'un type (toutes les connexions Oracle…)
  ou à une seule connexion ; insérées d'un clic ou par l'auto-complétion, avec des champs
  `${nom}` à remplir (Tab passe au suivant, les champs du même nom changent ensemble) ;
  création depuis la sélection, quelques exemples au premier lancement ; **arborescence gérée
  depuis le panneau** (clic droit partout : nouveau dossier, sous-dossier, snippet ici,
  renommer, déplacer, colorer un dossier, supprimer) ; **glisser-déposer** d'un snippet ou d'un
  dossier vers un autre dossier, ou hors dossier ; la fenêtre d'un snippet propose les tables,
  colonnes et routines du schéma courant de l'onglet.
- **Sections dans les résultats** (menu de l'en-tête d'une colonne : « Grouper par… », puis
  « Grouper aussi par… » pour des niveaux imbriqués), sans toucher à la requête : lignes
  rassemblées par valeur sous un bandeau dépliable (colonne, valeur, nombre de lignes),
  colonnes groupées rappelées au-dessus de la grille (retirer, tout replier, tout déplier) ;
  tri, recherche et modification des données continuent de fonctionner.
- **Mise en forme conditionnelle** (menu de l'en-tête d'une colonne) : cellule ou ligne
  colorée selon la valeur (égale, supérieure, entre, contient, NULL…, gras au choix), barres
  de données et échelles de couleurs pour les nombres ; règles par nom de colonne, pour une
  connexion ou toutes, dans les couleurs du thème.
- **Formules en pied de grille**, comme Excel : nombre, distincts, somme, moyenne, minimum,
  maximum par colonne (clic sur le pied de la colonne), sur les lignes affichées, avec leur
  sous-total dans le bandeau de chaque section.
- **Activité des bases** (bouton à côté de la cloche) : sessions du serveur d'une connexion
  ouverte (utilisateur, poste, programme, requête en cours, durée, attente), **sessions
  bloquées et bloquantes** mises en évidence, rafraîchies toutes les 5 s ; requête annulée ou
  session fermée d'un clic (après confirmation), requête reprise dans une feuille. PostgreSQL
  (`pg_stat_activity`), SQL Server (`sys.dm_exec_sessions`, droit VIEW SERVER STATE), Oracle
  (`v$session`, droit SELECT_CATALOG_ROLE ou équivalent), MySQL et MariaDB (liste des
  processus, attentes de verrous InnoDB par `sys`).
- **Fenêtres de conception** : création et modification des **tables** (colonnes, types
  suggérés, NULL, clé primaire, **auto-incrément**, valeurs par défaut, **index**, **clés étrangères** avec leurs
  actions ON DELETE / ON UPDATE, **contraintes CHECK**, **commentaires** de la table et des
  colonnes) et des **vues** (avec leur commentaire), avec le script SQL généré
  dans le dialecte de la base, exécuté ou copié dans la feuille ; **exécution des fonctions et
  procédures** avec la saisie de leurs paramètres (entrée, sortie), passés par leur nom quand la
  base le permet (`nom => valeur` d'Oracle et de PostgreSQL, `@nom = valeur` de SQL Server),
  aussi dans les bases de démonstration (routines émulées). Les **commentaires** (COMMENT ON
  d'Oracle, de PostgreSQL et de DuckDB, `MS_Description` de SQL Server, COMMENT de MySQL et
  MariaDB ; pas sous SQLite) apparaissent aussi en infobulle dans l'arborescence et les
  diagrammes, et décrivent la base aux aides IA sans rien montrer de ses données.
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
  Les diagrammes d'un même EDMX forment un **groupe** dans la liste des diagrammes ; après
  chaque mise à jour (ou en rouvrant l'EDMX, ou par « Mettre à jour depuis l'EDMX »), **tous**
  sont vérifiés et suivent leur diagramme du concepteur (tables ajoutées ou retirées, nouveaux
  diagrammes du concepteur repris).
  Les EDMX produits sont validés par Entity Framework 6 lui-même (`tools/edmx-check`).
- **EF Core** : code C# comme `dotnet ef dbcontext scaffold` — une classe par table ou vue
  (vues sans clé), le contexte en Fluent API (clés, colonnes, relations), et les fonctions et
  procédures en méthodes du contexte (`Database.SqlQuery`, EF Core 8) avec la classe de leurs
  résultats. Code compilé et exécuté sur SQL Server, PostgreSQL et MySQL par
  `tools/efcore-check`.
- **Comparaison de schémas** (onglet dédié : bouton « Comparer » de l'accueil, menu « + », ou
  menu d'un schéma) : deux connexions et deux schémas, même de bases différentes, lus **en
  parallèle et en quelques requêtes** (index, clés et contraintes de tout un schéma d'un coup).
  Différences de **structure** (colonnes A | B, types, NULL, valeurs par défaut, index —
  y compris renommés —, clés étrangères, CHECK, commentaires), **définitions** des vues,
  routines, packages et déclencheurs **côte à côte**, et **données** : lignes lues **en flux**
  des deux côtés et rapprochées par leur clé (identiques, modifiées avec les cellules qui
  diffèrent, présentes d'un seul côté). **Script de synchronisation** qui met B à l'image de A
  (structure : ALTER TABLE minimal, CREATE OR ALTER / OR REPLACE ; données : INSERT, UPDATE,
  DELETE), à relire dans une feuille de B avant de l'exécuter. Réglages : casse des noms,
  espaces, commentaires, ordre des colonnes ; inversion de A et B sans relecture.
- **Éditeur SQL** (CodeMirror 6) : coloration selon le dialecte, **auto-complétion** des tables
  et colonnes du schéma courant (Tab ou Entrée pour valider) **selon la clause** : colonnes de
  la table mise à jour après `UPDATE t SET`, des tables de l'instruction après `SELECT`,
  `WHERE`, `ON`, `ORDER BY`, de la table visée dans `INSERT INTO t (…)`, tables après `FROM`,
  `JOIN`, `UPDATE`, `INTO` ; **conditions `ON` proposées après un `JOIN`** d'après les clés
  étrangères (`ON o.client_id = c.id`) ; **fonctions, procédures et packages** du schéma
  courant, et après `package.` ses fonctions, procédures et constantes (Oracle, packages
  wrappés compris), insérées avec leurs paramètres en champs à remplir (Tab) ;
  **mots-clés en majuscules** pendant la frappe ; **mise en forme** de la sélection, de
  l'instruction ou du script selon la base (Ctrl+Maj+F, bouton de la barre d'outils) ;
  **aller à la définition** d'un objet (Ctrl+clic sur son nom souligné, ou Alt+F12, ⌘B sur
  macOS) ; **code PL/SQL wrappé** (Oracle 10g et suivants) déchiffré dans une nouvelle
  feuille ; **packages de constantes** (Oracle, clic droit sur un package › « Package de
  constantes ») : leurs constantes, lues dans la spécification (déchiffrée si elle est
  wrappée), remplacent `PKG.CONSTANTE` par sa valeur dans les requêtes et le DML avant
  l'exécution (`WHERE CaseTypeKey = CPAMemotechConstants.CASETYPE_PATENT` → `= 1`, valeurs
  rappelées dans la console), les blocs PL/SQL et le DDL restant tels quels ; l'instruction sous le curseur, celle que Ctrl+Entrée exécutera, **encadrée**
  (bordure épaisse à gauche, léger fond), et au choix toutes les instructions délimitées.
- **Aides IA** facultatives (désactivées par défaut, Réglages › IA) : **écrire une requête**
  d'après une demande (Ctrl+K), **expliquer** une erreur, une requête ou un plan d'exécution,
  **aider à optimiser** une requête, plan à l'appui (index, réécriture) ; pour Entity
  Framework et les diagrammes, **choisir les tables** d'après une description, **relire un
  modèle EDMX**, **l'améliorer** (renommages proposés, approuvés ou refusés un à un) et
  **expliquer les changements** d'une mise à jour ; **documenter une base** (commentaires des
  tables et des colonnes proposés, relus et approuvés un à un) ; **réponses gardées par
  connexion** (historique par jour du panneau Assistant IA, relu sans redemander). Claude, GitHub
  Copilot, Gemini, ChatGPT, un **modèle local** (LM Studio, Ollama…) ou un point d'accès
  **compatible OpenAI** (Azure OpenAI, Mistral, OpenRouter…) ; clés au trousseau du
  système ; structure du schéma (tables, colonnes, clés, index, commentaires) **indexée en
  arrière-plan** dès la connexion ; seule la structure est envoyée, **jamais les données** (voir
  [docs/AI.md](docs/AI.md)).
- **Panneaux ancrables**, façon Visual Studio : objets de la base, feuilles, diagrammes,
  snippets, résultats, console, plan, historique, paramètres, dans quatre zones (gauche,
  droite, sous l'éditeur, et tout en bas sur toute la largeur), chacune en un ou plusieurs groupes d'onglets (superposés sur les côtés, côte
  à côte en bas : par exemple les snippets en haut à droite et les paramètres en dessous) ;
  glisser l'onglet d'un panneau affiche des guides (bords, boussole, et au centre de chaque
  groupe : ses onglets ou un nouveau groupe à côté) pour l'ancrer ailleurs, poignée entre deux
  groupes pour partager la place, clic droit pour l'ancrer, l'ouvrir à côté, le fermer ou
  replier sa zone ; bouton
  « Panneaux » de la barre d'outils, raccourcis Ctrl+Alt+L (objets), Ctrl+Alt+R (résultats),
  Ctrl+Alt+O (console) ; ⌘⌃L, ⌘⌃R, ⌘⌃O sur macOS ; disposition retenue.
- **Exécution** : instruction sous le curseur (Ctrl+Entrée), sélection seule, script complet (F5) avec console
  (lignes lues ou modifiées, durées, NOTICE / DBMS_OUTPUT, erreurs), annulation (Ctrl+.,
  sur toutes les bases),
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
- **Requêtes paramétrées** (requête reprise d'un journal, sans ses valeurs) : marques `:nom`,
  `:1`, `@nom`, `?` et `$1` repérées à l'exécution, valeurs demandées une fois (texte, nombre,
  date, NULL ou expression SQL) puis gardées avec la feuille ; panneau « Paramètres » pour
  les voir et les changer ; valeurs **lues dans un extrait de journal collé** (EF Core, EF6,
  Hibernate, Spring, PostgreSQL). La requête exécutée contient les valeurs (historique,
  console).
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
- **Modifier les données dans la grille** (résultat d'une seule table qui contient sa clé
  primaire) : double-clic, F2 ou frappe directe dans une cellule, Suppr pour NULL, lignes
  ajoutées, dupliquées ou supprimées par le menu ; changements en attente colorés, script
  affiché avant « Appliquer », appliqué d'un seul tenant (rien si une instruction échoue ;
  en validation manuelle, dans la transaction de l'onglet), puis la requête relue.
- **Enregistrement lié** (clé étrangère) : dans un résultat, les colonnes qui portent une clé
  étrangère d'une table de la requête (jointures comprises) sont repérées dans l'en-tête ; le
  bouton d'une cellule (au survol) ou son menu ouvre la **fiche de l'enregistrement référencé**,
  lue seulement à ce moment (une requête sur la clé de la table cible, sans alourdir la requête
  d'origine), puis ses propres clés étrangères de proche en proche (fil d'Ariane, retour) ;
  « Ouvrir dans une feuille » reprend la requête.
- **Aide intégrée** (F1, ⌘⇧? sur macOS ; bouton « ? » de la barre d'onglets) : sujets
  cherchables (connexions, éditeur, résultats, paramètres, packages de constantes, SQL\*Plus,
  plans…), raccourcis du système, **notes de version** (montrées après une mise à jour) et
  visite guidée au premier lancement.
- **Résultats** dans une grille virtualisée : tri, colonnes redimensionnables, copie (valeur,
  ligne, colonne, tout, en INSERT), **export Excel (.xlsx) et CSV**. Un **onglet par
  résultat** : ceux des exécutions précédentes restent ouverts (20 au plus), réexécuter la même
  requête met son onglet à jour ; fermeture par ×, clic du milieu ou menu. Résultat limité par
  les réglages : **« Toutes les lignes »** relit la requête sans limite (aussi
  Ctrl+Alt+Entrée, ou clic droit sur « Exécuter »), et l'export propose toutes les lignes.
- **Recherche** dans la feuille (Ctrl+F, remplacement Ctrl+H : casse, mot entier, expression
  régulière) et dans les résultats (Ctrl+F dans la grille ou bouton de l'en-tête : cellules
  surlignées, parcourues une à une, casse et accents ignorés ou non, une colonne ou toutes,
  lignes trouvées seules).
- **Plans d'exécution** (F10) et **plans réels** (F6, requête exécutée puis annulée) : arbre des
  opérations avec coûts, lignes estimées et réelles, temps, et **points d'attention** expliqués
  (parcours complets, points chauds, estimations erronées, débords sur disque) ; pour
  Salesforce, le _Query Plan_ (plans candidats, plan retenu, requêtes non sélectives).
- **Thèmes** Datanuki (accent bleu de l'icône), Darcula, One Dark, Nord, Solarized, GitHub,
  IntelliJ ; accent, densité, police du code ; animations (désactivables). **Accessibilité** :
  thèmes à **contraste élevé** clair et sombre (automatiques quand le système le demande, mode
  contraste élevé de Windows compris), focus renforcé. Interface en **français, anglais et
  serbe**.

## Installation

Installateurs de chaque version sur la page
[Releases](https://github.com/MrBiggleux/datanuki/releases) (et sur le site du Bestiaire) :

| Système               | Fichier                                  | Installation                                                           |
| --------------------- | ---------------------------------------- | ---------------------------------------------------------------------- |
| Windows 10 / 11 (x64) | `Datanuki_x.y.z_x64-setup.exe` ou `.msi` | Double-clic                                                            |
| Debian, Ubuntu…       | `Datanuki_x.y.z_amd64.deb`               | `sudo apt install ./Datanuki_x.y.z_amd64.deb`                          |
| Fedora, openSUSE…     | `Datanuki-x.y.z-1.x86_64.rpm`            | `sudo dnf install ./Datanuki-x.y.z-1.x86_64.rpm`                       |
| Toute distribution    | `Datanuki_x.y.z_amd64.AppImage`          | `chmod +x Datanuki_x.y.z_amd64.AppImage` puis le lancer                |
| macOS                 | pas d'installateur pour l'instant        | compiler depuis les sources (`npm run app:build`, voir « Développer ») |

Sous Linux :

- **Mots de passe** : gardés dans le trousseau du bureau (Secret Service : GNOME Keyring,
  KWallet…), qui doit être installé et déverrouillé.
- **Oracle** : Oracle Instant Client 64 bits (Basic ou Basic Light) et sa dépendance `libaio`
  (`libaio1`, ou `libaio1t64` depuis Ubuntu 24.04) ; dossier du client ajouté au chargeur
  (`echo /opt/oracle/instantclient_23_5 | sudo tee /etc/ld.so.conf.d/oracle.conf && sudo ldconfig`)
  ou à `LD_LIBRARY_PATH`.
- Distributions prises en charge : celles dont la glibc est au moins celle d'Ubuntu 22.04
  (Debian 12, Ubuntu 22.04 et suivantes, Fedora 36 et suivantes…).

## Captures

| Connexions                                     | Résultats (Oracle)                                     |
| ---------------------------------------------- | ------------------------------------------------------ |
| ![Connexions](docs/screenshots/01-accueil.png) | ![Résultats](docs/screenshots/02-oracle-resultats.png) |

| Connexions en liste, avec statistiques          |
| ----------------------------------------------- |
| ![Liste](docs/screenshots/31-accueil-liste.png) |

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

| Comparaison de schémas : définitions côte à côte                | Comparaison des données                                 |
| --------------------------------------------------------------- | ------------------------------------------------------- |
| ![Définitions](docs/screenshots/28-comparaison-definitions.png) | ![Données](docs/screenshots/29-comparaison-donnees.png) |

| Script de synchronisation                                 |
| --------------------------------------------------------- |
| ![Script](docs/screenshots/30-script-synchronisation.png) |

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

### Publier une version (GitHub Actions)

1. Version identique dans `package.json`, `src-tauri/Cargo.toml` et
   `crates/datanuki-core/Cargo.toml`, et sa section datée dans `CHANGELOG.md`
   (`## x.y.z (AAAA-MM-JJ)`) : ce sont les notes de la release et de l'aide.
2. Tag de la version sur `main`, poussé : `git tag v0.1.0 && git push origin v0.1.0`.
3. Le workflow **Release** vérifie que le tag porte la version de `package.json`, compile
   les installateurs **Windows** (NSIS, MSI) et **Linux** (AppImage, deb, rpm), les attache à
   une release en brouillon, puis la publie quand tous ont réussi. macOS est en pause (minutes
   Actions comptées dix fois) : pour le rétablir, l'ajouter au job `verifier` de
   `.github/workflows/release.yml`.
4. Site du Bestiaire : le relancer (workflow _Publication_) ou le prévenir
   (`gh api repos/MrBiggleux/bestiaire/dispatches -f event_type=release-publiee`).

Exécution manuelle (Actions → Release → _Run workflow_) : systèmes au choix, et un tag pour
compléter sa release — par exemple Linux seul, après des installateurs Windows publiés depuis
un poste (ci-dessous) ; sans tag, de simples artefacts du workflow. Avec la variable de dépôt
`PUBLICATION_LOCALE` à `true`, un tag poussé ne compile rien : passer par l'exécution manuelle.

### Publier une version soi-même (site du Bestiaire)

Sans compilation sur GitHub Actions (ni minutes consommées) : `npm run publication` compile
les installateurs sur ce poste et prépare le dossier attendu par le site du Bestiaire
(`public/telechargements/datanuki/`) ; `--release` les publie aussi sur GitHub.

```sh
npm run publication                                  # version de package.json
npm run publication -- --version 0.2.0-beta.1        # préversion (package.json inchangé)
npm run publication -- --release                     # + release GitHub, puis le site se republie
npm run publication -- --sortie ../bestiaire/public/telechargements/datanuki
npm run publication -- --notes-seules --depuis v0.1.0
```

- **Résultat** : `publication/<version>/notes.md` et les installateurs (`*-setup.exe`,
  `*.msi`, `*.dmg`, `*.AppImage`, `*.deb`, `*.rpm`), plus `publication/historique.json`, les
  notes de toutes les versions publiées au format du site (complété à chaque publication,
  versions de `CHANGELOG.md` comprises).
- **Notes** : section de la version dans `CHANGELOG.md` s'il existe, sinon commits
  (Conventional Commits) depuis le tag précédent, rangés comme le changelog des autres
  applications (✨ Nouveautés, 🐛 Corrections…).
- **Systèmes** : chaque poste ne produit que ses installateurs ; compiler sur chaque système
  puis réunir les dossiers (un dossier existant est complété). Une préversion non numérique
  (`-beta.1`) n'a pas d'installateur MSI : WiX la refuse, seul l'installateur NSIS est produit.
- **`--release`** (GitHub CLI `gh` connecté, commit déjà poussé) : release créée avec les
  installateurs et les notes (préversion si la version en est une), ou installateurs ajoutés
  à une release existante ; le site du Bestiaire est prévenu et se republie (`--sans-site`
  pour s'en passer). Le workflow de release ne recompile pas une release qui a déjà ses
  installateurs ; la variable de dépôt `PUBLICATION_LOCALE` à `true` (Settings → Secrets and
  variables → Actions → Variables) supprime toute compilation automatique, les exécutions
  manuelles restant possibles.
- `--sans-compilation` reprend les installateurs déjà compilés ; réglages propres à
  l'application dans la section `publication` de `package.json` ;
  `npm run publication -- -h` pour tout le détail.

## Architecture

Voir [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). En bref : une interface React (zustand,
CodeMirror, listes virtualisées, motion) parle à un moteur Rust par des commandes Tauri ; le
moteur ouvre les sessions, exécute les requêtes, garde les résultats, lit les plans d'exécution
et exporte ; les mots de passe restent dans le trousseau du système.

## Licence

MIT. Les modèles T4 d'Entity Framework (`src/lib/edmx/templates/`) viennent de
[dotnet/ef6tools](https://github.com/dotnet/ef6tools) (MIT, © .NET Foundation and Contributors).
