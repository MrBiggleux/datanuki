# Changelog

Notes de version de Datanuki, lues par l'aide intégrée (F1, « Notes de version ») et par
`npm run publication`. Une section par version (`## x.y.z (AAAA-MM-JJ)`), les sections
`### ✨ Nouveautés`, `### 🐛 Corrections`, `### ⚡ Performances` ; une ligne par changement
visible.

## 0.4.0

### ✨ Nouveautés

* Garde-fous des connexions sensibles (fenêtre d'une connexion) : **environnement** (développement, test, production) et **lecture seule**. Une base de production porte le badge PROD sur son onglet et un trait rouge sous la barre de la feuille, et ses instructions risquées sont montrées et confirmées avant d'être envoyées (UPDATE ou DELETE sans WHERE, TRUNCATE, DROP, ALTER, GRANT / REVOKE, validation d'une transaction manuelle ; une seule confirmation pour un script). En lecture seule, toute modification est refusée (feuilles, grille, concepteurs, import, recompilation), aussi par la session de la base sous SQLite, PostgreSQL, MySQL et MariaDB ; elle peut être levée 15 minutes depuis la feuille, d'un clic sur le cadenas. Réglage pour confirmer les instructions risquées sur toutes les connexions
* Tunnel SSH (fenêtre d'une connexion) : base joignable seulement depuis un serveur de rebond, atteinte par une redirection de port ouverte par Datanuki, avec un mot de passe ou une clé privée (OpenSSH ou PEM, phrase de passe au trousseau) ; empreinte de la clé du serveur SSH montrée et approuvée à la première connexion, connexion refusée si elle change ensuite ; un seul tunnel partagé par la feuille, l'arborescence et l'auto-complétion, rouvert de lui-même s'il est coupé ; PostgreSQL, SQL Server, Oracle, MySQL et MariaDB
* Palette de commandes (Ctrl+Maj+P, ⌘⇧P sur macOS, ou la loupe en haut à droite) et « Aller à… » (Ctrl+P, ⌘P sur macOS) : actions de l'onglet actif et générales, panneaux, connexions, feuilles ouvertes ou enregistrées, et tables, vues, routines et packages des onglets connectés, trouvés par une recherche approchée (« oi » pour order_items, sans accents) ; Entrée ouvre (concepteur d'une table, code d'une vue ou d'une routine), Maj+Entrée lit les données d'une table ; « > » pour les commandes seules ; entrées récentes en premier

## 0.3.0 (2026-11-18)

### ✨ Nouveautés

* Prérequis du poste (menu Outils de l'accueil, Réglages, ou sous l'erreur « client Oracle introuvable ») : Oracle Instant Client réellement chargé, ou la raison exacte (bibliothèque, libaio…), libaio et trousseau sous Linux, Azure CLI ; instructions selon le système, le processeur et la distribution (paquets deb ou rpm, dmg sous macOS, zip sous Windows), avec les liens et les commandes à copier ; nouveau réglage « Dossier d'Oracle Instant Client » (sous Linux, l'application se relance une fois au démarrage avec ce dossier)
* Onglets : groupes d'onglets nommés et colorés, repliables (menu d'un onglet, ou glissé entre deux onglets d'un groupe) ; molette sur la barre pour passer d'un onglet à l'autre ; liste des onglets ouverts quand la barre est pleine
* Grille : éditeur selon le type de la colonne — case à cocher pour les booléens (un clic la coche ou la décoche), calendrier pour les dates (avec ou sans heure), heure, nombre vérifié
* Auto-complétion : mots-clés en plusieurs mots proposés d'un bloc (ORDER BY, GROUP BY, INNER JOIN, LEFT OUTER JOIN, IS NOT NULL, UNION ALL…, et ceux de chaque base : CONNECT BY, CROSS APPLY, ON CONFLICT…)
* Oracle : vues du dictionnaire (USER_TABLES, ALL_OBJECTS, DBA_USERS, V$SESSION…) et leurs colonnes proposées par l'auto-complétion
* utPLSQL : installation trouvée dans son propre schéma (UT3 sans synonymes publics) et prise en charge d'utPLSQL v2 (packages de tests UT_… avec UT_SETUP / UT_TEARDOWN, exécution par utplsql.run, résultats lus dans la sortie DBMS_OUTPUT) ; utPLSQL 3.0, trop ancien, signalé comme tel
* Réglage « Rouvrir les connexions des onglets au lancement » : désactivé, les onglets restaurés restent déconnectés jusqu'à « Se connecter » ou l'exécution d'une requête
* Concepteur de table toujours ouvert dans une feuille de l'onglet, comme une feuille de calcul (arborescence, « Nouvelle table… », diagrammes, « Aller à la définition ») : plus de fenêtre modale qui bloque le reste de l'application ; la feuille déjà ouverte d'une table est réutilisée
* Affichage allégé (Réglages › Apparence › Accessibilité) : sans flou, grandes ombres ni animations, pour rester fluide sans carte graphique (machine virtuelle, serveur) ou en Bureau à distance ; « Automatique » (par défaut) l’active quand le rendu est logiciel ou la session distante, « Activé » et « Désactivé » le forcent, la description dit ce qui a été détecté

### 🐛 Corrections

* Connexion restée longtemps ouverte puis coupée (pare-feu, délai d'inactivité, réseau ; « DPI-1080 … ORA-03113 » sous Oracle) : les sessions inactives sont vérifiées toutes les 4 minutes et au retour sur la fenêtre, et rouvertes si besoin, ce qui les garde aussi ouvertes ; une instruction qui tombe sur une connexion coupée est relancée d'elle-même sur la connexion rouverte quand c'est sans risque (lecture, ou instruction qui n'avait pas atteint le serveur ; Oracle et SQL Server) ; la pastille de l'onglet passe à l'orange quand la connexion est coupée, au lieu de rester verte
* Oracle : valeurs par défaut des colonnes de nouveau affichées dans le concepteur de table, les diagrammes et la comparaison de schémas (elles étaient toujours vides) ; ni l'expression d'une colonne virtuelle ni un `DEFAULT NULL` ne sont pris pour une valeur par défaut
* MySQL : valeurs par défaut écrites en SQL (texte entre guillemets, expression entre parenthèses), le script ALTER d'une colonne modifiée ne cassant plus sa valeur par défaut ; `ON UPDATE CURRENT_TIMESTAMP` lu, gardé par le script d'une colonne modifiée (il disparaissait sans un mot) et réglable d'un clic dans le concepteur de table (bouton à droite de la valeur par défaut d'une colonne TIMESTAMP ou DATETIME), repris par la comparaison de schémas ; MariaDB : plus de « NULL » affiché en valeur par défaut des colonnes qui n'en ont pas
* SQL Server : valeurs par défaut affichées sans leurs parenthèses (`0` au lieu de `((0))`)
* Entity Framework : EDMX refusé (illisible, pas un EDMX v3 ou incomplet) signalé dans la langue de l'interface, en anglais et en serbe aussi ; EDMX, code EF Core et calculs des diagrammes viennent désormais du kit du Bestiaire, partagés avec Baku, sans autre changement
* Sécurité : un fichier `.sql` enregistré ne peut plus être détourné vers un autre fichier par un lien symbolique déposé à côté (dépôt Git, bibliothèque d’équipe) ; liens symboliques ignorés dans la bibliothèque d’équipe (lecture hors du dossier, lecture sans fin)
* Sécurité : « Copier en INSERT » et « Copier en liste » échappent valeurs et noms de colonnes selon la base (barres obliques de MySQL et MariaDB : une valeur ne peut plus fermer la chaîne et ajouter une instruction)
* Sécurité : documents Office, e-mails et XML malveillants dans une cellule sans effet sur la fluidité (lecture XML linéaire, archive ZIP limitée à 64 Mo une fois décompressée) ; `tnsnames.ora` qui s’inclut en boucle lu une seule fois ; fichier d’environnement au nombre d’itérations absurde refusé
* Sécurité : document d’une cellule ouvert depuis le cache de l’utilisateur (plus un dossier partagé de `/tmp`), marqué comme venant d’Internet sous Windows (mode protégé d’Office) ; bibliothèques mises à jour (SQLite, lecture des classeurs Excel, Tokio)

### ⚡ Performances

* Frappe fluide dans l’éditeur SQL : une touche ou un déplacement du curseur ne redessine plus que l’éditeur (auparavant toute l’application : arborescence, panneaux, barre d’onglets, autres onglets) ; mesuré sans carte graphique, processeur ralenti 4× : 80 → 32 ms par touche en affichage allégé (56 ms en affichage complet, p95), images perdues 25 → 1, et 96 → 64 ms avec un grand résultat affiché
* Grille des résultats : déplacer la sélection ou faire défiler ne redessine que les cellules qui changent (flèches : 104 → 64 ms, p95)
* Réglages ouverts sans saccade en affichage allégé (144 → 96 ms, images perdues 10 → 1) ; retour sur un onglet sans redessiner ses panneaux (200 → 136 ms) ; espace de travail converti en JSON au moment de l’enregistrer, plus à chaque frappe (gros scripts ouverts)

## 0.2.0 (2026-11-02)

### ✨ Nouveautés

* Oracle : connexion par **SID** ou par **nom de service**, au choix dans la fenêtre de connexion (descripteur construit pour un SID, EZConnect ne connaissant que les services) ; SID gardé par les imports (SQL Developer, Toad, URL JDBC `hôte:port:SID`, `tnsnames.ora`) au lieu d'être repris comme nom de service, et chaîne `hôte:port:SID` collée reconnue
* Azure SQL : connexion refusée par le pare-feu d'Azure (adresse IP du poste non autorisée) débloquée sans quitter Datanuki — « Ajouter une règle de pare-feu Azure… » sous le message ou dans « Vérifier les connexions », avec la session d'Azure CLI (connexion proposée), serveur retrouvé dans les abonnements, règle pour l'adresse du poste ou une plage, puis nouveaux essais de connexion le temps qu'Azure l'applique
* Import des connexions de Toad for Oracle (`Connections.xml` des dossiers « User Files ») : connexions directes et par alias TNS (résolus par le `tnsnames.ora` du poste), rôle (SYSDBA…) et couleur ; mots de passe saisis une fois par compte
* Import des connexions : mots de passe manquants saisis une fois par compte (« APP_USER » pour tous ses alias…) ; mots de passe de SSMS et de MySQL Workbench repris sous Windows, et ceux du `.pgpass` pour PostgreSQL ; « Vérifier les connexions » propose le mot de passe saisi aux autres connexions du même compte qui n’en ont pas
* Tests unitaires utPLSQL (Oracle) : panneau « Tests » avec les suites du schéma (suites logiques, packages, contextes, tests), exécution de tout, d’une suite, d’un contexte ou d’un seul test (annulable), résultats dans l’arbre (réussi, en échec, en erreur, désactivé, durée), détail du test choisi (expectations en échec, pile d’erreur, sortie DBMS_OUTPUT) et code du test ouvert sur sa procédure ; tests d’un package lancés depuis l’arborescence ou sa feuille, « Relancer les échecs », filtre par tag (`--%tags`), export JUnit XML
* Feuille : bouton « 1 000 lignes » / « Toutes les lignes » dans sa barre, pour lire tout le résultat d’une requête longue dès sa première exécution (gardé avec la feuille)
* Découpage des instructions sans `;` : une ligne vide, ou une ligne qui commence une nouvelle instruction (SELECT, INSERT, UPDATE…), sépare les requêtes pour l'exécution sous le curseur et la marge, sans jamais couper une instruction au milieu (virgule, AND, FROM, UNION, parenthèses, INSERT … SELECT, CTE, blocs PL/SQL et procédures)
* Bibliothèque d'équipe : snippets partagés dans un dossier (le clone d'un dépôt Git), un fichier `.sql` chacun avec un petit en-tête, affichés dans la section « Équipe » du panneau et dans l'auto-complétion ; créés, modifiés et supprimés depuis Datanuki (fichiers à committer et pousser soi-même), relus au retour sur la fenêtre ; « Publier dans la bibliothèque d'équipe » et « Copier dans mes snippets » ; ou, au choix, dans une table d'une base commune (connexion enregistrée, table créée à la demande, sans Git, modifications concurrentes détectées)
* Voyage dans le temps (Oracle Flashback, tables temporelles de SQL Server, tables versionnées de MariaDB) : historique d'une ligne depuis le menu d'une cellule (versions successives, valeurs changées en évidence), requête relue à un instant passé et comparée au résultat actuel (« Comparer avec le passé… »)
* Oracle : alias TNS pris en charge — mode « Alias TNS » de la fenêtre de connexion (alias du `tnsnames.ora` du poste, inclusions `IFILE` comprises, relu à chaque connexion), dossier du `tnsnames.ora` dans les réglages, conversion d'un alias en connexion directe ; import d'un `tnsnames.ora` (une connexion par alias, compte commun au choix), alias gardés ou convertis en connexions directes ; descripteur Oracle collé sur plusieurs lignes reconnu

### 🐛 Corrections

* Thèmes sombres : texte sélectionné bien visible (champs des fenêtres, grille, éditeur), sélection de l’éditeur plus légère quand il n’a pas le focus
* Voyage dans le temps : historique d’une ligne au-delà de 200 versions lu en entier (seule la première page l’était)
* Réglages : connexions de la bibliothèque d’équipe proposées dans l’ordre et les dossiers de l’accueil (comme la fenêtre de comparaison)
* Auto-complétion : après « alias. », colonnes de nouveau proposées quand la dernière colonne de la liste du SELECT précède FROM (« ib.Date FROM table AS ib » : FROM était pris pour un alias et l'alias suivant ignoré)
* Oracle : connexion coupée après une longue inactivité (pare-feu, délai du profil) rouverte avant l'instruction suivante, la transaction perdue étant signalée ; fermeture de l'application qui n'était plus possible (« DPI-1010: not connected » à la validation comme à l'annulation), et « Quitter quand même » si une transaction ne peut pas être réglée

## 0.1.0 (2026-10-30)

### ✨ Nouveautés

* bases SQLite, PostgreSQL, SQL Server, Oracle (Instant Client chargé à l'exécution), MySQL, MariaDB et DuckDB ; Salesforce en lecture seule (SOQL, Query Plan)
* connexions rangées en dossiers imbriqués et étiquettes, vue liste avec statistiques, menus Fichier et Outils de l'accueil, colonnes de la liste réglables et masquables, accueil sur toute la largeur de la fenêtre au choix, chaînes de connexion, mots de passe au trousseau du système ; import depuis SQL Developer, SQLcl, DBeaver, DataGrip, SSMS et d'autres outils ; vérification des connexions, aussi depuis la fenêtre d'une connexion ; partage chiffré d'une connexion (mot de passe compris si demandé, expiration) en texte ou en QR code
* éditeur SQL : auto-complétion selon la clause (colonnes, conditions des JOIN, routines et packages, tables des autres schémas lues à la demande, catalogue Oracle lu par lots et sur une connexion réservée à l'éditeur), aller à la définition, mise en forme selon la base, mots-clés en majuscules, recherche et remplacement
* feuilles enregistrées et épinglées, fichiers `.sql` (encodage conservé), enregistrement automatique, onglet « Fichiers » pour les scripts sans connexion
* scripts Oracle : commandes SQL*Plus (PROMPT, DEFINE, VARIABLE, SPOOL, @fichier…), PL/SQL wrappé déchiffré, objets invalides listés avec leurs erreurs et recompilés (un à un ou tous, en plusieurs passes), packages de constantes remplacés à l'exécution (marqués un à un ou reconnus par un motif de nom, `*CONSTANTS`) ; procédures et fonctions exécutées depuis l'arborescence, curseurs renvoyés (SYS_REFCURSOR) affichés dans la grille
* requêtes paramétrées (`:nom`, `@nom`, `?`, `$1`), valeurs lues d'un journal, valeur choisie dans la liste des lignes d'une clé étrangère ou primaire ; snippets avec champs à remplir, rangés en dossiers colorés, glisser-déposer, triés (dossiers d'abord), avec une icône, un emoji et une couleur au choix
* résultats : toutes les lignes, export CSV et Excel, modification des données, sections dépliables, formules en pied de grille, mise en forme conditionnelle, graphique et carte, comparaison de deux résultats ; enregistrement lié par une clé étrangère, ouvert à la demande depuis la cellule ; valeurs binaires (BLOB, RAW, bytea) : nature et taille dans la grille, visionneuse (image avec zoom et rotation, PDF dessiné dans l'application, Word, Excel, PowerPoint — y compris .doc, .xls et .ppt — et OpenDocument lus, courriels .eml et .msg affichés sans script ni image extérieure, Markdown, archive ZIP, texte, hexadécimal), enregistrement direct depuis la cellule sous le nom d'une colonne voisine, ou ouverture avec l'application du système ; visionneuse et éditeur des textes longs (CLOB, XML, JSON, Markdown avec aperçu…) avec coloration et mise en forme ; dates avec fuseau (timestamptz, TIMESTAMP WITH TIME ZONE, datetimeoffset) montrées à l'heure du poste
* plans d'exécution estimés et réels, avec points d'attention expliqués
* transactions : validation automatique ou manuelle, confirmation à la fermeture ; plusieurs feuilles d'une même connexion exécutées en même temps (connexion de plus en validation automatique, et pour les lectures en validation manuelle sans modification en attente ; attente signalée), annulation propre à chaque feuille, temps écoulé affiché pendant l'exécution
* fenêtres de conception des tables et des vues (colonnes affichées d'abord, index, clés et CHECK lus en parallèle ; concepteur d'une table ouvert dans un onglet par « Aller à la définition » ou « Ouvrir dans un onglet »), diagrammes, modèles Entity Framework 6 (EDMX) et code EF Core
* écouteur de notifications de la base, à la demande et sur une connexion à part : LISTEN / NOTIFY de PostgreSQL ; alertes DBMS_ALERT, tubes DBMS_PIPE, files Advanced Queuing et changements CQN d'Oracle ; files Service Broker de SQL Server ; envoi d'essai ou script d'envoi dans la feuille
* comparaison de schémas et de données avec script de synchronisation ; dépendances d'un objet (« Emploie » et « Employé par » lus en parallèle) ; sessions et verrous actifs ; import CSV ou Excel dans une table
* aides IA facultatives, désactivées par défaut (écrire, expliquer, optimiser, commentaires, modèles), sans jamais envoyer les données des bases
* panneaux ancrables façon Visual Studio, fenêtres agrandissables et redimensionnables (taille gardée), export et import chiffrés de l'environnement, fenêtre rouverte à sa taille et à sa place, une seule instance (un second lancement ramène la fenêtre ouverte)
* thèmes clairs, sombres et à contraste élevé, interface en français, anglais et serbe, aide intégrée (F1) avec ses notes de version
