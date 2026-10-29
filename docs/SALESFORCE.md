# Salesforce dans Datanuki

Datanuki lit une organisation Salesforce par son **API REST**, en **lecture seule** : objets
(sObjects) et leurs champs dans l'arborescence, requêtes **SOQL** dans les feuilles, résultats
paginés dans la grille (formules, sections, graphiques, export), auto-complétion des objets et
des champs, relations (champs de référence) pour les diagrammes et l'assistant IA. Aucune
modification n'est envoyée : seules les instructions `SELECT` sont acceptées.

## Préparer l'organisation (une fois, par un administrateur)

Datanuki se connecte comme une **application connectée** de l'organisation (OAuth 2.0, flux
« device » : pas de mot de passe saisi dans Datanuki).

1. Configuration › **App Manager** › **New Connected App** (ou _External Client App_).
2. Cocher **Enable OAuth Settings**, URL de rappel quelconque (`http://localhost`, inutilisée).
3. Autorisations (scopes) : **Manage user data via APIs (api)** et **Perform requests at any
   time (refresh_token, offline_access)**.
4. Cocher **Enable for Device Flow**.
5. Décocher **Require Secret for Refresh Token Flow** (Datanuki n'a pas de secret client).
6. Enregistrer, puis copier la **Consumer Key** (clé du client).

Selon la politique de l'organisation, l'application doit aussi être autorisée pour les profils
des utilisateurs (Manage › _Permitted Users_).

## Se connecter

1. Nouvelle connexion › **Salesforce**.
2. Environnement : **Production** (`login.salesforce.com`), **Bac à sable**
   (`test.salesforce.com`) ou **My Domain** (`acme.my.salesforce.com`).
3. Coller la **clé du client**, puis **Autoriser dans le navigateur…** : une page de
   Salesforce s'ouvre, y saisir le code affiché par Datanuki, se connecter et autoriser.
4. Enregistrer. Le **jeton d'actualisation** obtenu est rangé au trousseau du système, comme
   un mot de passe ; il n'est jamais montré ni écrit dans un fichier. « Autoriser à nouveau »
   le remplace (révocation côté Salesforce : Paramètres personnels › _Connected Apps OAuth
   Usage_).

## Écrire du SOQL

- Pas de `SELECT *` : `SELECT FIELDS(ALL) FROM Account LIMIT 200` (200 au plus), ou la liste
  des champs. « Afficher les données » de l'arborescence l'écrit pour vous.
- Pas de jointure : on suit les relations par leur nom (`SELECT Name, Account.Name FROM
Contact`) ; les relations enfants en sous-requête (`SELECT Name, (SELECT LastName FROM
Contacts) FROM Account`, affichées en JSON).
- Nombre d'enregistrements : `SELECT COUNT() FROM Account`.
- L'éditeur parle SOQL : coloration et mots-clés propres (`INCLUDES`, `ROLLUP`,
  `WITH SECURITY_ENFORCED`…), fonctions (`toLabel`, `FIELDS`, `CALENDAR_YEAR`…) et littéraux
  de date (`TODAY`, `LAST_N_DAYS:30`…), chaînes avec `\'`. Un fichier `.sql` qui en contient
  est reconnu (dialecte « SOQL (Salesforce) » de l'onglet « Fichiers ») ; un paramètre texte
  `:nom` est écrit avec ses échappements, une date sans apostrophes (`2026-10-28T08:00:00Z`).
- **Plan d'exécution** (F10) : le _Query Plan_ de Salesforce (`/query?explain=`), sans
  exécuter la requête. Plans envisagés par l'optimiseur, du moins coûteux au plus coûteux, le
  premier **retenu** : opération de tête (`Index`, `TableScan`, `Sharing`, `Other`), objet et
  champs d'index, enregistrements attendus, total de l'objet, coût relatif et notes (filtres
  écartés, par exemple sur un champ non indexé). Points d'attention : requête **non
  sélective** (coût relatif au-delà de 1 : l'objet entier est parcouru) et parcours complet.
  Pas de plan réel (F6 donne le plan estimé).
- Les requêtes comptent dans les **limites d'API** de l'organisation (par 24 h) : chaque page
  de 2 000 enregistrements est un appel.

## Assistant IA

Sur une connexion Salesforce, les aides IA écrivent et expliquent du **SOQL** : consignes
propres (pas de jointure mais des relations, `FIELDS(…)` au lieu de `*`, littéraux de date,
agrégats, lecture seule), noms de relation des champs de référence joints à la structure
envoyée (`→ AccountId looks up Account (relationship name: Account)`), pistes
d'optimisation adaptées (filtres sélectifs sur les champs indexés, limites d'API), fondées
sur le _Query Plan_ joint à la demande, plutôt que des `CREATE INDEX`. Comme ailleurs, seule la structure est envoyée,
jamais les enregistrements.

## Pas encore

Écriture (modification dans la grille, DML), code Apex
(Tooling API), export en masse (Bulk API 2.0).
