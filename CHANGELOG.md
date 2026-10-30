# Changelog

Notes de version de Datanuki, lues par l'aide intégrée (F1, « Notes de version ») et par
`npm run publication`. Une section par version (`## x.y.z (AAAA-MM-JJ)`), les sections
`### ✨ Nouveautés`, `### 🐛 Corrections`, `### ⚡ Performances` ; une ligne par changement
visible.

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
