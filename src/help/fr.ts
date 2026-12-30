import type { HelpContent } from './types';

/** Aide en français (référence : les autres langues fournissent les mêmes sujets et blocs). */
export const fr: HelpContent = {
  title: 'Aide de Datanuki',
  search: 'Rechercher dans l’aide…',
  noResults: 'Aucun sujet ne correspond.',
  groups: { use: 'Utiliser Datanuki', advanced: 'Aller plus loin' },
  copy: 'Copier',
  copied: 'Copié',
  shortcuts: {
    head: ['Action', 'Raccourci'],
    extra: [
      ['Aller à la définition d’un objet', '{key:mod} + clic sur son nom'],
      ['Valider une proposition de l’auto-complétion', 'Tab ou Entrée'],
      ['Champ suivant d’un snippet ou d’une routine insérée', 'Tab'],
      ['Onglet n (1 à 9)', '{key:mod} + 1…9'],
      ['Onglet précédent', 'Maj + {key:nextTab}'],
      ['Fermer un onglet de résultat', 'Clic du milieu'],
      ['Mettre une cellule à NULL (modification des données)', 'Suppr'],
      ['Sélectionner une plage de cellules (grille de résultats)', 'Glisser, ou Maj + clic'],
      ['Étendre la sélection (grille de résultats)', 'Maj + flèches'],
    ],
  },
  shortcutNames: {
    run: 'Exécuter l’instruction sous le curseur (ou la sélection)',
    runAll: 'Exécuter et lire toutes les lignes',
    aiWrite: 'Écrire une requête avec l’IA',
    runScript: 'Exécuter le script',
    explain: 'Plan d’exécution',
    analyze: 'Plan réel (requête exécutée puis annulée)',
    cancel: 'Annuler la requête en cours',
    format: 'Mettre en forme le SQL',
    foldToggle: 'Replier ou déplier la section sous le curseur',
    foldAll: 'Replier tout le code',
    unfoldAll: 'Déplier tout le code',
    definition: 'Aller à la définition',
    commit: 'Valider la transaction',
    rollback: 'Annuler la transaction',
    complete: 'Ouvrir l’auto-complétion',
    save: 'Enregistrer la feuille',
    saveAs: 'Enregistrer sous…',
    open: 'Ouvrir un fichier .sql',
    newSheet: 'Nouvelle feuille',
    closeSheet: 'Fermer la feuille',
    nextTab: 'Onglet suivant',
    settings: 'Réglages',
    palette: 'Palette de commandes',
    goTo: 'Aller à un objet, une feuille ou une connexion',
    help: 'Aide',
    copy: 'Copier la sélection (grille de résultats)',
    find: 'Rechercher (feuille ou résultats)',
    findNext: 'Occurrence suivante',
    replace: 'Remplacer',
    undo: 'Annuler (diagramme)',
    selectAll: 'Tout sélectionner (diagramme, grille de résultats)',
    redo: 'Rétablir (diagramme)',
    removeSelection: 'Retirer du diagramme',
    dropTable: 'Supprimer la table de la base (diagramme)',
    toggleObjects: 'Afficher ou replier les objets',
    toggleResults: 'Afficher ou replier les résultats',
    toggleConsole: 'Afficher ou replier la console',
    toggleTerminal: 'Afficher ou replier le terminal',
  },
  topics: {
    start: {
      title: 'Prise en main',
      summary: 'Ce que fait Datanuki, et par où commencer.',
      keywords: 'débuter démarrer introduction visite tour',
      blocks: [
        {
          type: 'p',
          text: 'Datanuki est un client de bases de données de bureau : SQL Server, PostgreSQL, Oracle, MySQL, MariaDB, SQLite, DuckDB et Salesforce (en lecture seule), avec un même éditeur, une même grille de résultats et les mêmes outils.',
        },
        { type: 'tour', label: 'Lancer la visite guidée' },
        { type: 'h', text: 'Premiers pas' },
        {
          type: 'steps',
          items: [
            '**Créez une connexion** depuis l’accueil (« Nouvelle connexion »), ou importez celles de SQL Developer, DBeaver, SSMS… (voir [Connexions](#connections)).',
            '**Ouvrez-la** d’un double-clic : un onglet de session s’ouvre, avec l’arborescence des objets à gauche et une feuille SQL au centre.',
            '**Écrivez une requête** et exécutez-la avec {key:run} : le résultat s’affiche sous l’éditeur (voir [Éditeur SQL](#editor) et [Résultats](#results)).',
            '**Rangez votre espace** : chaque panneau se déplace par glisser-déposer de son onglet (voir [Panneaux](#panels)).',
          ],
        },
        {
          type: 'tip',
          text: 'Vos onglets et leurs feuilles sont gardés automatiquement : vous retrouvez votre travail au lancement suivant. L’application s’ouvre sur l’**accueil** : les onglets restent dans la barre, chacun n’est chargé et connecté que lorsque vous vous y rendez (réglage **Au lancement** : « Dernier onglet » pour le retrouver tout de suite). Datanuki ne s’ouvre qu’une fois : le relancer ramène sa fenêtre au premier plan. {key:help} ouvre cette aide à tout moment.',
        },
      ],
    },
    connections: {
      title: 'Connexions',
      summary: 'Créer, ranger, importer et vérifier ses connexions.',
      keywords:
        'jump list dock barre des tâches épingler base créer nouvelle serveur mot de passe trousseau dossier étiquette import chaîne tns partage qr code collègue ssh tunnel rebond bastion azure entra active directory sqlite chiffré sqlcipher phrase secrète clé',
      blocks: [
        {
          type: 'p',
          text: 'Une connexion décrit une base : le type de base, l’adresse (champ par champ ou par une **chaîne de connexion** collée), le compte et, au besoin, le schéma courant. Les mots de passe sont rangés dans le **trousseau du système**, jamais dans un fichier.',
        },
        {
          type: 'p',
          text: '**Copier la chaîne** (fenêtre d’une connexion) : les informations de connexion en chaîne complète, au choix ADO.NET, JDBC, URL, libpq, ODP.NET ou SQL*Plus selon la base ; le mot de passe seulement s’il vient d’être saisi (celui du trousseau n’en sort pas). En passant au mode « Chaîne de connexion », la chaîne est écrite depuis les champs ; « Depuis les champs » la réécrit.',
        },
        {
          type: 'p',
          text: '**Nouvelle base…** (accueil › Fichier, menu « + » ou palette de commandes) : crée une base **SQLite** (chiffrée au besoin) ou **DuckDB** dans un fichier, ou une base **PostgreSQL**, **SQL Server**, **MySQL** ou **MariaDB** sur le serveur d’une connexion déjà enregistrée, dont le compte doit en avoir le droit. La connexion à la nouvelle base est enregistrée, puis ouverte ; « Modéliser ensuite avec l’IA » enchaîne avec la [modélisation](#ai).',
        },
        { type: 'h', text: 'Ranger' },
        {
          type: 'list',
          items: [
            '**Épingler** une connexion (punaise de sa tuile, en un clic, ou son menu) : elle passe en tête de son dossier et dans la Jump List / le menu du Dock.',
            '**Dossiers imbriqués** (« Production/Clients ») : créés, renommés, repliés, et connexions glissées d’un dossier à l’autre.',
            '**Sélection** (« Sélectionner » de la barre, ou {key:mod} + clic ; Maj + clic pour une plage, la case d’un dossier pour tout son contenu, {key:mod} + A pour tout ce qui est affiché) : étiquettes ajoutées ou retirées, environnement, dossier, couleur, épingles, vérification, partage ou suppression de toutes les connexions cochées en une fois ; glisser une connexion cochée emporte toute la sélection vers un dossier, ou hors dossier. Échap termine la sélection.',
            'Les connexions sont rangées par **ordre alphabétique** dans chaque dossier (les épinglées en tête).',
            '**Étiquettes** : filtre de l’accueil, modifiables depuis le menu d’une connexion.',
            '**Couleur** : repère des onglets (la production en rouge, par exemple).',
            'Accueil en **tuiles** ou en **liste** triable, avec des statistiques d’utilisation ; dans la liste, colonnes élargies en glissant le bord de leur titre (double-clic : largeur d’origine) et masquées par le bouton en bout d’en-tête ou un clic droit. Le bouton « <> » de la barre étend l’accueil à toute la largeur de la fenêtre, « >< » le recentre.',
          ],
        },
        { type: 'h', text: 'Barre des tâches (Windows) et Dock (macOS)' },
        {
          type: 'p',
          text: 'Un clic droit sur l’icône de Datanuki dans la **barre des tâches** de Windows (ou sur son raccourci du menu Démarrer) ouvre sa **Jump List** ; sous macOS, le clic droit sur son icône du **Dock** ouvre le même menu. On y trouve les **connexions épinglées**, les **connexions récentes** et des tâches : **Nouvelle feuille** (onglet « Fichiers »), **Ouvrir un fichier SQL…** et **Nouvelle connexion…**. Une connexion choisie s’ouvre dans son onglet, Datanuki démarrant au besoin. Les noms des connexions y sont visibles, jamais un mot de passe ; une entrée retirée de la Jump List par Windows n’y revient pas.',
        },
        { type: 'h', text: 'Tunnel SSH' },
        {
          type: 'p',
          text: 'Pour une base joignable seulement depuis un **serveur de rebond** : cochez « Passer par un tunnel SSH » dans la fenêtre de la connexion, puis le serveur SSH, son compte et un **mot de passe** ou une **clé privée** (OpenSSH ou PEM, phrase de passe éventuelle). L’hôte et le port de la base sont alors ceux que le serveur SSH voit (« localhost » : le serveur SSH lui-même). Le secret SSH va au trousseau, comme le mot de passe de la base. À la première connexion, l’**empreinte** de la clé du serveur SSH est montrée : approuvez-la après l’avoir vérifiée ; une clé qui change ensuite est refusée. Le tunnel demande la saisie par champs (pas de chaîne de connexion) et, pour une instance nommée SQL Server, son port.',
        },
        { type: 'h', text: 'SQLite chiffré (SQLCipher)' },
        {
          type: 'p',
          text: "Cochez « **Base chiffrée (SQLCipher)** » sous le fichier (coché tout seul quand le fichier choisi par « Parcourir… » est chiffré), puis donnez sa **phrase secrète**, ou sa **clé brute** de 64 chiffres hexadécimaux (`x'…'` et `0x…` acceptés). Elle est rangée dans le trousseau du système, ou demandée à chaque ouverture. Les fichiers des versions 1 à 4 de SQLCipher, avec leurs réglages d’origine, sont reconnus sans rien préciser ; ceux aux réglages particuliers (taille de page, itérations…) ne s’ouvrent pas. Certaines applications chiffrent leur base avec une clé à elles, différente de la phrase secrète que vous y tapez : celle-ci est alors refusée ici, il faut la clé brute. Les **coffres Vaultee** font exception : la phrase secrète ou la clé de secours suffit, tant que `vaultee.keystore.json` est à côté de la base (ou au-dessus du dossier `backups`). DuckDB et `sqlite3` ne savent pas lire ces fichiers : ils ne s’attachent pas à un onglet DuckDB et n’ont pas de terminal connecté.",
        },
        { type: 'h', text: 'Azure SQL et Microsoft Entra ID' },
        {
          type: 'p',
          text: 'Pour SQL Server, le choix **Authentification** propose, en plus du compte SQL et de Windows : **Microsoft Entra ID — session d’Azure CLI** (le compte de « az login » sur ce poste, aucun mot de passe dans Datanuki, comme « Active Directory Default » de SSMS) et **Microsoft Entra ID — principal de service** (ID de l’application, secret client gardé dans le trousseau, et locataire). Une chaîne de connexion avec `Authentication=Active Directory Default` ou `Active Directory Service Principal` est reconnue. Sans session Azure CLI, **Se connecter à Azure** sous l’erreur ouvre la connexion dans le navigateur puis relance ; Azure CLI absente : ses instructions d’installation. Le jeton (valable une heure) est redemandé de lui-même à chaque reconnexion.',
        },
        { type: 'h', text: 'Importer depuis d’autres outils' },
        {
          type: 'p',
          text: 'Menu « + » ou menu « Fichier » de l’accueil › **Importer des connexions** : SQL Developer (alias TNS, mots de passe, archives `.backup` de SQLcl), DBeaver, DataGrip, SSMS, Azure Data Studio, pgAdmin, MySQL Workbench, Toad for Oracle… Les connexions sont passées en revue avant l’import, doublons décochés. **Mots de passe** : ceux de SQL Developer, DBeaver, des archives SQLcl, de SSMS et de MySQL Workbench (Windows, même compte) et du `.pgpass` (PostgreSQL) sont repris ; ceux qui manquent se saisissent **une fois par compte** (« APP_USER » pour tous ses alias, par exemple). Après coup, **Vérifier les connexions** donne aussi un mot de passe saisi aux autres connexions du même compte qui n’en ont pas.',
        },
        { type: 'h', text: 'Prérequis du poste' },
        {
          type: 'p',
          text: 'Menu **Outils › Prérequis du poste…** de l’accueil (ou Réglages, ou sous l’erreur « client Oracle introuvable ») : Datanuki charge réellement **Oracle Instant Client** et dit sa version, ou pourquoi il échoue (bibliothèque introuvable, libaio absente…) ; il vérifie aussi libaio et le trousseau sous Linux, et Azure CLI. Les instructions suivent le système, le processeur et la distribution (paquets deb ou rpm, dmg sous macOS, zip sous Windows), avec les liens et les commandes à copier. Le **dossier d’Instant Client** peut y être choisi : sous Linux, Datanuki se relance alors une fois au démarrage avec ce dossier. Sans Instant Client, « **Télécharger et installer Instant Client** » le récupère auprès d’Oracle (Basic Light 23.26, taille et empreinte SHA-256 vérifiées) et le range dans le dossier de Datanuki, sans droits d’administrateur (sous Ubuntu 24.04 et suivantes, le lien libaio.so.1 attendu est créé dans ce dossier) ; réseau fermé : « Depuis une archive .zip… » avec l’archive téléchargée ailleurs. macOS : installation manuelle (dmg).',
        },
        { type: 'h', text: 'Onglets' },
        {
          type: 'list',
          items: [
            '**Groupes d’onglets** : clic droit sur un onglet › « Nouveau groupe d’onglets… » ou « Ajouter au groupe » ; un onglet glissé entre deux onglets d’un groupe y entre. Un clic sur le nom du groupe le replie ou le déplie ; son menu le renomme, change sa couleur, le dissocie ou ferme ses onglets.',
            '**Molette** sur la barre : onglet précédent ou suivant. Barre pleine : le bouton ⌄ liste les onglets ouverts, par groupe.',
          ],
        },
        { type: 'h', text: 'Connexion coupée' },
        {
          type: 'p',
          text: 'Un pare-feu, le délai d’inactivité d’un profil Oracle ou une coupure réseau peuvent fermer une connexion restée longtemps ouverte. Datanuki vérifie les sessions inactives toutes les 4 minutes et au retour sur la fenêtre, et les rouvre au besoin (ce qui les garde aussi ouvertes). Une instruction qui tombe sur une connexion coupée est relancée d’elle-même sur la connexion rouverte quand c’est sans risque : une lecture, ou une instruction qui n’avait pas atteint le serveur ; sinon, relancez-la. La pastille de l’onglet passe à l’**orange** tant que la connexion est coupée. Une transaction ouverte est perdue avec la connexion (annulée par le serveur) : c’est toujours dit. Réglage **Reconnecter automatiquement les onglets restaurés** (Réglages › Connexions) : désactivé, les onglets restaurés restent déconnectés quand on passe de l’un à l’autre, jusqu’à « Se connecter », l’exécution d’une requête ou un clic sur la connexion à l’accueil.',
        },
        { type: 'h', text: 'Pare-feu Azure SQL' },
        {
          type: 'p',
          text: 'Quand Azure refuse la connexion parce que l’adresse IP du poste n’est pas autorisée, **Ajouter une règle de pare-feu Azure…** (sous le message, ou dans « Vérifier les connexions ») crée la règle sans quitter Datanuki : **Azure CLI** doit être installée sur le poste, sa session est utilisée (« Se connecter à Azure » lance `az login`). Le serveur est retrouvé dans vos abonnements ; la règle vaut pour votre adresse ou une plage, puis la connexion est réessayée le temps qu’Azure l’applique (jusqu’à cinq minutes). Il faut le droit de modifier le pare-feu du serveur (rôle « SQL Server Contributor » ou équivalent).',
        },
        { type: 'h', text: 'Nom de service ou SID (Oracle)' },
        {
          type: 'p',
          text: 'Une base Oracle saisie par champs se désigne par son **nom de service** (le cas courant, `hôte:port/service`) ou par le **SID** de son instance (anciennes bases, une instance précise d’un RAC) : le choix est au-dessus du champ. Les imports (SQL Developer, Toad, URL JDBC `hôte:port:SID`) et les chaînes collées gardent le SID tel quel ; l’accueil l’affiche `hôte:port:SID`.',
        },
        { type: 'h', text: 'Alias TNS (Oracle)' },
        {
          type: 'list',
          items: [
            'Mode **Alias TNS** de la fenêtre de connexion : l’alias est choisi parmi ceux du `tnsnames.ora` du poste (inclusions `IFILE` comprises), avec l’adresse qu’il désigne. La connexion garde l’alias : un `tnsnames.ora` modifié est relu à la connexion suivante.',
            'Le `tnsnames.ora` est cherché dans le dossier choisi dans les réglages (« Oracle »), puis `TNS_ADMIN`, `ORACLE_HOME` et le dossier `network/admin` de l’Instant Client.',
            '**Convertir en connexion directe** : hôte, port et service repris dans les champs (nom de service ou SID ; le descripteur entier quand il a plusieurs adresses ou des options) ; la connexion ne dépend plus du fichier.',
            'Connexion importée (Toad, SQL Developer) dont l’alias n’était pas dans le `tnsnames.ora` trouvé à l’import : elle garde l’alias et se connecte dès que le fichier est trouvé — choisissez son dossier dans les réglages, sans réimporter.',
            '**Importer** un `tnsnames.ora` (menu « Fichier » › Importer des connexions, ou le fichier choisi à la main) : une connexion par alias, avec un compte commun au besoin ; « Garder les alias TNS », ou des connexions directes en le décochant.',
          ],
        },
        { type: 'h', text: 'Partager avec un collègue' },
        {
          type: 'p',
          text: 'Menu d’une connexion › **Partager…** : la connexion, et son mot de passe si vous le souhaitez, est **chiffrée** par une phrase de passe (proposée, modifiable) et devient un texte à copier ou un **QR code** à montrer ou à enregistrer en image. Le partage peut expirer après 1 heure, 24 heures ou 7 jours. **Plusieurs connexions** se partagent ensemble : sélectionnez-les sur l’accueil puis **Partager…**, ou menu d’un dossier › **Partager les connexions du dossier…**.',
        },
        {
          type: 'list',
          items: [
            'Envoyez le texte ou le QR code par un canal, et la **phrase de passe par un autre** (téléphone, autre messagerie) : l’un sans l’autre ne révèle rien.',
            'Pour le recevoir : menu « + » › **Importer un partage…** (ou le menu « Fichier » de l’accueil), puis collez le texte, ouvrez le fichier reçu, une photo ou une capture du QR code, ou collez l’image copiée. Un texte de partage collé directement sur l’accueil ouvre aussi cette fenêtre.',
            'Au-delà de quelques connexions, le partage est trop long pour un QR code : copiez le texte ou **enregistrez-le en fichier**. Un partage de plusieurs connexions demande Datanuki 0.10 ou plus récent chez le destinataire.',
            'De plusieurs connexions reçues, cochez celles à importer et renommez-les au besoin ; elles retrouvent leur dossier. Le secret d’un tunnel SSH n’est jamais partagé : il est à saisir par le destinataire.',
            'Une connexion que vous avez déjà (déjà reçue, même renommée, ou de même adresse et de même compte) est **mise à jour** au lieu d’être ajoutée une seconde fois : la fenêtre dit ce qui change, et votre nom, votre dossier, vos étiquettes et vos protections restent. « Ajouter comme nouvelle » en garde une copie à part.',
            'La connexion reçue est montrée avant l’import (sans jamais afficher le mot de passe) ; à l’import, son mot de passe rejoint le trousseau du système.',
          ],
        },
        { type: 'h', text: 'Connexions d’équipe' },
        {
          type: 'p',
          text: 'Une **collection** de connexions, dans un dossier que l’équipe partage : clone d’un dépôt Git, partage réseau, dossier synchronisé. Menu « Fichier » de l’accueil › **Connexions d’équipe…** : choisissez le dossier, puis créez la collection ou ouvrez-la avec la phrase de passe de l’équipe, retenue dans le trousseau du système.',
        },
        {
          type: 'list',
          items: [
            'Tout est chiffré, noms et serveurs compris : le dossier seul ne révèle rien. Avec Git, Datanuki écrit les fichiers ; l’envoi (commit, push) reste à vous.',
            '**Publier dans la collection d’équipe…** : menu d’une connexion ou d’un dossier, ou sélection de l’accueil. Les mots de passe ne partent que si vous le demandez ; sans eux, chacun garde son compte. Le secret d’un tunnel SSH et l’autorisation Salesforce ne partent jamais.',
            'La collection est relue au démarrage et au retour sur la fenêtre. Le bouton de l’accueil compte les nouveautés ; rien n’est appliqué sans vous : cochez les connexions à ajouter ou à mettre à jour.',
            'Une connexion modifiée chez vous est signalée : publiez votre version, ou reprenez celle de l’équipe. Si un collègue a publié entre-temps, rien n’est écrasé : la collection est relue.',
            'Quelqu’un quitte l’équipe : **Changer la phrase de passe…** chiffre tout de nouveau. Changez aussi les mots de passe des bases, qu’il a pu garder.',
          ],
        },
        { type: 'h', text: 'Vérifier' },
        {
          type: 'p',
          text: '« Vérifier les connexions » (menu « Outils » de l’accueil, menu d’un dossier) les ouvre puis les referme : celles qui répondent, celles en erreur, et celles où il manque un mot de passe (non essayées, pour ne pas verrouiller le compte). « Tester », dans la fenêtre d’une connexion, donne le même résultat, gardé pour la connexion à l’enregistrement.',
        },
        {
          type: 'tip',
          text: 'Oracle : le **schéma courant** de la connexion sert aux comptes applicatifs dont les objets sont dans un autre schéma ; seul ce schéma est affiché par défaut dans l’arborescence.',
        },
      ],
    },
    editor: {
      title: 'Éditeur SQL',
      summary: 'Écrire, exécuter et retrouver ses requêtes.',
      keywords:
        'feuille script exécuter complétion définition format majuscules fichier sql recherche',
      blocks: [
        { type: 'h', text: 'Exécuter' },
        {
          type: 'table',
          head: ['Action', 'Raccourci'],
          rows: [
            ['Instruction sous le curseur, ou la sélection', '{key:run}'],
            ['Même chose, sans limite de lignes', '{key:runAll}'],
            ['Script complet (console de sortie)', '{key:runScript}'],
            ['Annuler la requête en cours', '{key:cancel}'],
          ],
        },
        {
          type: 'p',
          text: 'L’instruction que {key:run} exécutera est **encadrée** dans la marge. L’historique de chaque connexion garde les instructions exécutées.',
        },
        {
          type: 'p',
          text: 'Le `;` n’est pas obligatoire : une **ligne vide** sépare deux instructions, comme une ligne qui **commence une nouvelle instruction** (`SELECT`, `INSERT`, `UPDATE`…). Une instruction n’est jamais coupée au milieu : ligne vide après une virgule ou un `AND`, avant `FROM`, `WHERE` ou `UNION`, entre parenthèses, `INSERT … SELECT`, `CREATE … AS SELECT`, `WITH … SELECT`, blocs PL/SQL et procédures (qui gardent `/` ou `GO`). Habitué de Toad ? Réglages › Éditeur › **Une ligne vide termine l’instruction**, désactivé : une ligne vide n’est plus qu’un blanc, seuls `;`, `/`, `GO` ou une nouvelle instruction en début de ligne terminent l’instruction.',
        },
        { type: 'h', text: 'Écrire plus vite' },
        {
          type: 'list',
          items: [
            '**Auto-complétion selon la clause** : colonnes après `SELECT`, `WHERE`, `SET`, tables après `FROM` ou `JOIN`, et conditions `ON` proposées d’après les clés étrangères ({key:complete} pour l’ouvrir).',
            "**Valeurs des colonnes** : dans `WHERE Marque = '`, `<>`, `LIKE` ou `IN ('…', '`, les valeurs de la colonne lues dans la table (distinctes, triées, 100 au plus, filtrées par le début tapé sans tenir compte de la casse ni des accents : `elo` trouve « Élodie ») ; sans guillemet, {key:complete} insère la valeur entière. Réglages › Éditeur › **Proposer les valeurs des colonnes**.",
            '**Mots-clés composés** proposés d’un bloc : `ORD` propose `ORDER BY`, `INN` `INNER JOIN`, `LEFT OU` `LEFT OUTER JOIN`, `IS N` `IS NULL` / `IS NOT NULL`… (et ceux de chaque base : `CONNECT BY`, `CROSS APPLY`, `ON CONFLICT`…).',
            'Oracle : **vues du dictionnaire** (`USER_TABLES`, `ALL_OBJECTS`, `DBA_USERS`, `V$SESSION`…) et leurs colonnes, après les tables du schéma.',
            '**Fonctions, procédures et packages** du schéma courant, insérés avec leurs paramètres à remplir (Tab).',
            '**Aller à la définition** : {key:mod} + clic sur le nom souligné d’un objet, ou {key:definition}. Une table s’ouvre dans son concepteur, dans une feuille de l’onglet (bouton « Script DDL » pour son CREATE TABLE) ; une vue ou une routine, dans son code.',
            '**Structure** (panneau des panneaux, à droite) : la structure de la feuille, comme l’Outline de DBeaver — pour du PL/SQL, unités, procédures et fonctions avec leurs paramètres, déclarations (variables, constantes, curseurs, types, exceptions), blocs, conditions (IF / ELSIF / ELSE, boucles, CASE), gestionnaires d’exception et requêtes du code ; pour une requête, ses clauses (WITH, colonnes du SELECT, FROM et jointures avec leurs ON, conditions du WHERE, GROUP BY, HAVING, ORDER BY). Un clic place le curseur sur l’élément ; l’élément sous le curseur est surligné ; champ de recherche, tout déplier ou replier.',
            '**Mise en forme** de la sélection ou de l’instruction selon la base : {key:format}.',
            '**Définition d’un objet** : un clic sur un package, une procédure, une fonction, un déclencheur, une séquence, un type… de l’arborescence montre son code dans une **feuille d’aperçu** (titre en italique), reprise par l’objet suivant ; un double-clic, une modification ou une exécution la garde. Oracle : un package ou un type se déplie en **Spec** et **Body** ; au-dessus du code, passez de l’un à l’autre ou affichez les deux.',
            '**Repli du code** : les flèches à côté des numéros de ligne replient une requête, une fonction, un bloc, une boucle, une condition, une parenthèse ou un commentaire ; {key:foldToggle} pour la section sous le curseur, {key:foldAll} pour tout replier, {key:unfoldAll} pour tout déplier (aussi dans la barre d’outils).',
            '**Noms des objets en couleurs** (Réglages › Éditeur › **Noms des objets**) : tables, vues, packages, procédures, séquences… prennent la couleur de leur type dans l’arborescence, avec son icône si vous le souhaitez. Alias, variables et colonnes du même nom restent sans couleur.',
            '**Mots-clés en majuscules** pendant la frappe (Réglages › Éditeur).',
            '**Recherche** {key:find} et **remplacement** {key:replace} (casse, mot entier, expression régulière).',
          ],
        },
        { type: 'h', text: 'Feuilles et fichiers' },
        {
          type: 'list',
          items: [
            '**Feuilles enregistrées** ({key:save}) : rattachées à leur connexion, rangées en dossiers, épinglées sur la carte de la connexion.',
            '**Fichiers .sql** ({key:open}) : ouverts dans l’onglet « Fichiers » avec la coloration de leur dialecte, enregistrés dans leur encodage d’origine ; « Associer à une connexion… » pour les exécuter.',
          ],
        },
      ],
    },
    results: {
      title: 'Résultats',
      summary: 'Grille, export, modification des données, sections, formules et graphiques.',
      keywords:
        'grille export excel csv json sql markdown insert modifier filtrer colonne filtre largeur ordre déplacer fiche enregistrement sections grouper formules somme graphique carte comparer couleur',
      blocks: [
        {
          type: 'p',
          text: 'Chaque requête a son **onglet de résultat** : une autre requête, ou la même modifiée, en ouvre un nouveau ; la **même requête** exécutée de nouveau (aux blancs près) **met à jour son onglet** au lieu d’en ouvrir un de plus. **Épinglez** un résultat (punaise à côté de Rejouer, ou menu de l’onglet) pour le garder : la même requête ouvre alors un autre onglet, pour comparer avant et après. La grille se trie, se redimensionne, se copie (valeur, ligne, colonne, en INSERT) et s’exporte (bouton **Exporter**) en **Excel**, **CSV**, **JSON**, **Parquet** (colonnes typées, compressé), **SQL** (une instruction INSERT par ligne, pour une table au choix) ou **Markdown**. Quand la grille n’a pas tout lu, **Toutes les lignes** relit la requête et l’écrit au fil de l’eau, sans limite ni passage par la grille (progression affichée, bouton Arrêter ; Excel s’arrête à 1 048 575 lignes). Une table ou une vue s’exporte entière depuis le menu de l’arborescence (**Exporter…**).',
        },
        {
          type: 'list',
          items: [
            '**Toutes les lignes** : le résultat est limité par les réglages ; « **+N lignes** » lit les N lignes suivantes (N : le nombre de lignes des réglages) et « Toutes les lignes » lit tout le reste ({key:runAll}). Avec PostgreSQL, SQL Server et Oracle, la lecture **reprend où elle s’était arrêtée**, sans relancer la requête, tant que la base la garde ouverte : une minute au plus pour PostgreSQL, 30 secondes pour SQL Server (la lecture en attente y garde des verrous), un quart d’heure pour Oracle, et jusqu’à l’instruction suivante de l’onglet pour les deux premiers. Au-delà, et avec les autres bases, la requête est relue avec une limite plus haute. Pour une requête longue, le bouton « 1 000 lignes » de la barre de la feuille passe à « Toutes les lignes » : chaque exécution de cette feuille lit alors tout d’emblée.',
            '**Modifier les données** d’une table qui contient sa clé primaire : double-clic dans une cellule, lignes ajoutées ou supprimées par le menu, script affiché avant « Appliquer ». Relire les données (même requête, « Rejouer », filtre ou tri de « Modifier les données ») ou fermer (résultat, feuille, onglet, application) demande avant d’abandonner des modifications non appliquées.',
            '**Coller depuis un tableur** (Excel, LibreOffice, CSV) dans une grille modifiable : à partir de la cellule choisie, les valeurs remplacent les cellules existantes et les lignes en trop deviennent autant de nouvelles lignes ; une première ligne d’en-têtes portant les noms des colonnes les associe par nom. Nombres « 1 234,56 », dates jj/mm/aaaa, vrai / oui reconnus ; rien n’est écrit avant « Appliquer ».',
            '**Journal des modifications** : chaque « Appliquer » (grille, « Modifier les données », collage) est inscrit dans le panneau Historique › Modifications, par connexion : table, lignes modifiées, ajoutées, supprimées, instructions envoyées et script d’annulation calculé avec les valeurs lues avant la modification. « Ouvrir l’annulation dans une feuille » le donne à relire avant de l’exécuter ; ce qui ne peut pas être rétabli (clé générée par la base, colonne masquée) y est signalé. Dans la feuille « Modifier les données », le bouton **Journal** montre celui de sa table.',
            '**Éditeur selon le type** : case à cocher pour un booléen (un clic la coche ou la décoche), calendrier pour une date (avec ou sans heure), heure, nombre vérifié (une saisie illisible est refusée) ; une date avec fuseau reste en texte.',
            '**Filtres par colonne** : l’entonnoir d’un en-tête (au survol, ou « Filtrer la colonne… » du menu) garde les lignes qui répondent à une condition (contient, commence par, =, ≠, <, >, entre, vide…) ou dont la valeur est cochée dans la liste ; « Filtrer sur cette valeur » et « Exclure cette valeur » dans le menu d’une cellule. Les filtres se cumulent, rappelés au-dessus de la grille ; ils portent sur les lignes lues, sans relancer la requête.',
            '**Largeurs et ordre des colonnes** : glisser un en-tête déplace la colonne ; un double-clic sur son bord droit l’ajuste au contenu. La disposition est retenue par requête (par table dans « Modifier les données ») et reprise à la prochaine exécution ; « Largeurs et ordre d’origine » du menu l’oublie. Copier suit l’ordre affiché.',
            '**Fiche** : pour une table très large, le bouton « Fiche » en haut du résultat, un double-clic sur un numéro de ligne ou « Afficher en fiche » montrent une seule ligne, ses champs les uns sous les autres : ← et → passent d’une ligne à l’autre, ↑ et ↓ d’un champ à l’autre ; chercher un champ par son nom, masquer les champs vides, modifier une valeur comme dans la grille.',
            '**Sections** : menu de l’en-tête d’une colonne › « Grouper par… » ; lignes rassemblées sous des bandeaux dépliables, sans toucher à la requête.',
            '**En changeant de feuille** (ou de résultat, vers la Console, un graphique…), un résultat garde son tri, ses filtres, ses sections, sa sélection et sa position : la requête n’est pas exécutée de nouveau. Exécuter de nouveau la même requête garde le tri, les filtres et les sections.',
            '**Profil de la colonne** (menu de l’en-tête) : lignes, NULL, valeurs distinctes (« toutes uniques »), minimum, maximum, moyenne, longueurs des textes, valeurs les plus fréquentes et répartition des nombres ou des dates, sur les lignes lues ; « Tout le résultat » le fait calculer par la base quand le résultat est tronqué. Dans « Modifier les données », un clic sur une valeur filtre dessus. Colonne masquée : comptages seulement.',
            '**Formules en pied de grille** : clic sur le pied d’une colonne (nombre, somme, moyenne, minimum, maximum…).',
            '**Mise en forme conditionnelle** : menu de l’en-tête › couleurs selon la valeur, barres de données, échelles.',
            '**Graphique et carte** : boutons en haut du résultat ; la carte lit latitude / longitude ou les géométries (WKT, GeoJSON, WKB).',
            '**Rejouer** : le bouton ↻ de la barre du résultat exécute de nouveau l’instruction qui l’a produit, même si l’éditeur a changé depuis (texte en infobulle, paramètres repris de la feuille) ; le nouveau résultat remplace l’ancien.',
            '**Comparer deux résultats** : retenir un résultat (A), réexécuter ou changer de base, puis comparer (B).',
            '**Voyage dans le temps** (Oracle Flashback, tables temporelles de SQL Server, tables versionnées de MariaDB) : « Historique de la ligne » dans le menu d’une cellule (versions successives, valeurs changées en évidence) ; « Comparer avec le passé… » dans le menu Comparer (la requête relue il y a 15 min, 1 h… ou à une date, comparée au résultat actuel). Oracle : droit FLASHBACK, historique limité par la rétention UNDO.',
            '**Textes longs** (CLOB, NCLOB, LONGTEXT, XML, JSON, nvarchar(max), textes sur plusieurs lignes) : le bouton à gauche de la valeur ou un double-clic ouvrent la visionneuse, colorée selon le langage reconnu (JSON, XML, HTML, SQL, Markdown) ou choisi ; « Mettre en forme » indente le texte, « Aperçu » montre un texte Markdown mis en forme. Dans une grille modifiable, le texte se modifie là et s’applique à la cellule, avec les autres modifications.',
            '**Dates avec fuseau** (timestamptz, TIMESTAMP WITH (LOCAL) TIME ZONE, datetimeoffset) : montrées à l’heure du poste avec son décalage, la valeur stockée en infobulle ; réglage « Dates avec fuseau dans le fuseau du poste » pour les voir telles que stockées.',
            "**Valeurs binaires** (BLOB, RAW, bytea, varbinary) : la cellule indique la nature du contenu et sa taille (image PNG, document PDF, document Word, classeur Excel, texte…) ; une valeur courte (64 octets au plus : empreinte, GUID en RAW(16)…) s’affiche en hexadécimal, comme dans SQL Developer ou SSMS (sans `0x` sous Oracle), sa nature et sa taille en infobulle ; « Copier la valeur » ({key:copy}) la copie telle qu’affichée, et « Copier en INSERT » ou en liste l’écrit en littéral binaire de la base (`HEXTORAW('…')`, `0x…`, `X'…'`). Le bouton à gauche, un double-clic ou « Voir le contenu… » du menu ouvrent la visionneuse : image (zoom et rotation par les curseurs, zoom aussi à la molette avec Ctrl) ; document (PDF dessiné dans l’application, Word et OpenDocument en texte mis en forme, classeurs Excel et Calc en tableaux, présentations par diapositive, anciens formats .doc, .xls et .ppt lus aussi, contenu d’une archive ZIP, Markdown mis en forme) ; courriel .eml ou .msg (en-têtes, message affiché sans script ni image extérieure, pièces jointes à enregistrer) ; texte dans l’encodage choisi ; hexadécimal. Le contenu se copie, s’enregistre dans un fichier ou s’ouvre avec l’application du système. Le second bouton de la cellule enregistre directement le fichier, sous le nom d’une colonne voisine (`FILE_NAME`, `NOM_FICHIER`…) quand il y en a une. Une requête sur une seule table qui a une clé primaire n’attend pas les documents : la grille montre leur taille et leur nature, et leur contenu est lu à l’ouverture (sauf DuckDB).",
            '**Libellés des codes** : quand une colonne numérique ou à codes courts décrit ses valeurs, dans son commentaire (`1 = CDI, 2 = CDD`, `1:CDI`, ou dans l’autre sens `CDI:1`) ou dans sa contrainte CHECK (`IN (0 /* Brouillon */, 1 /* Validé */)`), chaque cellule montre le libellé à côté du code ; la liste complète est dans l’infobulle de l’en-tête. La casse du nom de la table dans la requête n’y change rien.',
            '**Enregistrement lié** : une colonne clé étrangère est repérée dans l’en-tête ; le bouton à gauche de la valeur ouvre la fiche de l’enregistrement référencé, lue seulement à ce moment, et ses propres clés mènent plus loin.',
            '**Modifier les données** (menu d’une table ou d’une vue) : une feuille sans éditeur SQL, la grille modifiable sur toute la hauteur. Au-dessus : une condition libre (WHERE, Entrée pour l’appliquer), des filtres par colonne (=, ≠, <, >, contient, commence par, parmi, entre, vide…, désactivables sans être perdus), le tri fait par la base (clic sur un en-tête) ; « Filtrer sur cette valeur » ou « Exclure cette valeur » dans le menu d’une cellule. Pour une table datée, la **frise** montre le nombre de lignes par heure, jour, semaine, mois ou année (filtres appliqués) : glisser sur les barres choisit une plage. « En requête » ouvre la requête construite dans une feuille SQL.',
            "**Sélection façon tableur** : glisser sur les cellules, Maj + clic ou Maj + flèches pour une plage, clic sur un numéro de ligne pour la ligne entière (Maj + clic : plusieurs), « Sélectionner la colonne » dans le menu de l’en-tête, {key:selectAll} pour tout. {key:copy} copie la sélection sans passer par la saisie (une cellule : sa valeur ; plusieurs : un tableau qui se colle tel quel dans Excel) ; la barre sous la grille donne le nombre de cellules, la somme, la moyenne, le minimum et le maximum des nombres, et copie aussi avec les noms des colonnes ; le menu de la sélection la copie en liste `'a', 'b'`. Dans une grille modifiable, Suppr met la sélection à NULL, un clic droit sur la sélection ou sur les numéros de ligne **supprime**, rétablit ou duplique toutes ses lignes (à appliquer ensuite), et un collage part de son coin supérieur gauche.",
            '**Rechercher** dans la grille : {key:find}.',
          ],
        },
      ],
    },
    dataFiles: {
      title: 'Fichiers de données',
      summary: 'Interroger en SQL des fichiers CSV, JSON, Parquet ou Excel, sans les importer.',
      keywords:
        'csv tsv json jsonl parquet excel xlsx ods classeur fichier données duckdb glisser déposer jointure atelier attacher attach postgres mysql sqlite',
      blocks: [
        {
          type: 'p',
          text: 'Déposez des fichiers **CSV, TSV, JSON, Parquet ou Excel / OpenDocument** sur la fenêtre, ou choisissez « Ouvrir un fichier de données… » (menu Fichier de l’accueil, menu de l’application, palette de commandes) : ils s’ouvrent dans l’onglet **Fichiers de données**, une base DuckDB en mémoire.',
        },
        {
          type: 'list',
          items: [
            'Chaque fichier devient une **vue** à son nom (`ventes 2024.csv` → `ventes_2024`) qui relit le fichier à chaque requête ; un classeur donne une **table** par feuille non vide (`Budget_Charges`…), colonnes typées d’après ses cellules.',
            'Une requête de départ s’ouvre dans la feuille ; l’arborescence et l’auto-complétion montrent les colonnes, comme pour une base.',
            'Plusieurs fichiers dans le même onglet se **joignent** : `SELECT … FROM ventes v JOIN clients c ON c.id = v.client`. Un fichier déposé quand cet onglet est affiché s’y ajoute.',
            'L’onglet garde la liste de ses fichiers et les rouvre au redémarrage ; un fichier déplacé ou supprimé est signalé puis retiré de la liste.',
            'La connexion « Fichiers de données » est créée au premier fichier ouvert et figure à l’accueil ; un clic rouvre l’onglet.',
          ],
        },
        {
          type: 'tip',
          text: 'Les fichiers ne demandent aucun téléchargement : les lecteurs CSV, JSON et Parquet de DuckDB sont intégrés à Datanuki (les classeurs sont lus par Datanuki lui-même). Un résultat s’exporte en **Parquet** depuis le bouton Exporter.',
        },
        { type: 'h', text: 'Atelier « Données locales »' },
        {
          type: 'p',
          text: '« Ouvrir l’atelier « Données locales » » (menu Fichier de l’accueil, menu de l’application, palette) ouvre une base DuckDB **gardée sur ce poste**, dans le dossier des données de Datanuki : les fichiers qu’on y dépose y restent en vues, et `CREATE TABLE ventes_2024 AS SELECT …` y garde un résultat d’une session à l’autre.',
        },
        { type: 'h', text: 'Bases attachées' },
        {
          type: 'p',
          text: 'Dans un onglet « Fichiers de données » ou dans l’atelier, le bouton **Attacher une base…** de l’arborescence (ou la palette) attache une connexion enregistrée **PostgreSQL, MySQL, MariaDB, SQLite ou DuckDB**, toujours en **lecture seule** : une seule requête joint alors une table de production à un CSV, ou deux bases entre elles.',
        },
        {
          type: 'list',
          items: [
            'La base se lit sous un nom tiré de la connexion : `SELECT … FROM ventes.public.commandes c JOIN clients_csv k ON …` ; son schéma par défaut s’écrit aussi `ventes.commandes`. L’arborescence montre ses schémas sous la forme `ventes.public`.',
            'Le mot de passe est lu dans le trousseau par Datanuki et passé à DuckDB par un secret temporaire, supprimé aussitôt : il n’apparaît ni dans les requêtes ni dans `duckdb_secrets()`. Le tunnel SSH de la connexion est utilisé.',
            'PostgreSQL, MySQL / MariaDB et SQLite demandent une **extension DuckDB**, qui n’est pas fournie avec Datanuki : elle est téléchargée une fois (extensions.duckdb.org), **après votre accord**, puis gardée sur le poste.',
            'Une connexion aux données **masquées** n’est jamais attachée (DuckDB les lirait en clair) ; Oracle et SQL Server ne s’attachent pas (pas d’extension DuckDB).',
            'L’onglet garde ses bases attachées et les attache de nouveau à sa prochaine ouverture.',
          ],
        },
      ],
    },
    copy: {
      title: 'Copie entre connexions',
      summary: 'Copier des tables ou un résultat vers une autre base, d’un type à l’autre.',
      keywords:
        'copier copie table résultat autre connexion base transférer migrer schéma cible oracle postgres sqlite duckdb',
      blocks: [
        {
          type: 'p',
          text: '**Copier vers une autre connexion…** (menu d’une table ou d’une vue, menu du dossier Tables pour en choisir plusieurs, bouton à côté d’Exporter pour un résultat) écrit les lignes dans une autre base enregistrée, même d’un autre type : une table d’Oracle vers PostgreSQL, un résultat vers l’atelier « Données locales »…',
        },
        {
          type: 'list',
          items: [
            'Choisissez la **destination** (connexion et schéma), cochez les tables et ajustez leur nom. Une table absente est **créée** ; si elle existe, les lignes y sont **ajoutées**, ou la remplacent (« Vider puis copier »), colonnes rapprochées par leur nom sans tenir compte de la casse ni des accents.',
            '**Table créée** : types traduits dans ceux de la base cible, commentaires et valeurs par défaut simples ; au choix, clé primaire et numérotation, index et contraintes, clés étrangères entre les tables copiées ensemble. « Voir le script » le montre avant de copier ; ce qui n’a pas d’équivalent est signalé.',
            '**Tout ou rien** par table : une erreur ou « Arrêter » ne laisse aucune ligne, ni de table à moitié remplie. Les tables se suivent dans l’ordre de leurs clés étrangères ; la copie s’arrête à la première qui échoue.',
            'Les lignes passent **au fil de l’eau** d’une base à l’autre, sans limite ni passage par la grille. Pour un résultat, la requête est relue en entier.',
            'Une connexion en **lecture seule** n’est jamais une destination ; une connexion de **production** demande une confirmation. Colonnes **masquées** à la source : copiées masquées, jamais en clair.',
          ],
        },
      ],
    },
    subset: {
      title: 'Extraction de lignes liées',
      summary:
        'Quelques lignes et tout ce qui va avec, anonymisées, vers un script ou une autre base.',
      keywords:
        'extraire extraction sous-ensemble jeu de test échantillon anonymiser anonymisation rgpd données personnelles clés étrangères insert script',
      blocks: [
        {
          type: 'p',
          text: '**Extraire des lignes liées…** (menu d’une table, ou clic droit sur les lignes choisies d’un résultat modifiable) reconstitue un cas de production dans une base de test : les lignes de départ, celles que leurs clés étrangères désignent et, au choix, celles qui en dépendent (les commandes d’un client, puis leurs lignes).',
        },
        {
          type: 'list',
          items: [
            '« **Chercher les lignes** » montre les tables atteintes et le nombre de lignes de chacune ; rien n’est encore écrit. Décochez une table qui dépend des précédentes pour la laisser de côté, ou changez la limite « Par table liée » (un **+** signale qu’elle est atteinte). Les lignes désignées par une clé étrangère sont toujours prises, sinon rien ne s’insérerait.',
            '**Colonnes sensibles** : noms, e-mails, téléphones, adresses, IBAN… sont repérés à leur nom ou à la forme de leurs valeurs, et remplacés par des valeurs inventées mais plausibles. **Relisez la liste** : vous pouvez choisir le remplacement de chaque colonne, ou garder sa valeur ; ce qui n’est pas reconnu est écrit en clair.',
            'Une même valeur donne toujours le même remplacement dans une extraction, et une clé étrangère suit la colonne qu’elle désigne : les liens et les regroupements gardent leur sens. La clé du remplacement est tirée au hasard puis oubliée : rien ne permet de revenir aux vraies valeurs.',
            '**Destination** : un script SQL (INSERT dans l’ordre des clés étrangères, dans une transaction, avec les CREATE TABLE si vous le demandez), ou une autre connexion, même d’un autre type ; les tables absentes y sont créées, et les lignes dont la clé existe déjà peuvent être gardées telles quelles.',
            '**Tout ou rien** : une erreur ou « Arrêter » n’écrit aucune ligne et ne laisse pas de fichier. Les vraies valeurs remplacées ne passent jamais par un fichier. Une colonne **masquée** par la connexion n’est jamais écrite en clair.',
            'Une table sans clé primaire ni index unique ne peut pas être suivie, et les liens non déclarés par une clé étrangère sont inconnus de Datanuki. Les tables d’un autre schéma qui désignent celles-ci ne sont cherchées que si ce schéma est lui-même atteint.',
          ],
        },
      ],
    },
    params: {
      title: 'Requêtes paramétrées',
      summary: 'Exécuter une requête reprise d’un journal, sans ses valeurs.',
      keywords: 'paramètre marque :nom @nom ? $1 journal log ef core hibernate valeurs',
      blocks: [
        {
          type: 'p',
          text: 'Une requête copiée d’un journal contient souvent des **marques** à la place de ses valeurs : `:nom`, `:1`, `@nom`, `?` ou `$1`. Datanuki les repère à l’exécution et demande leurs valeurs une fois, puis les garde avec la feuille.',
        },
        {
          type: 'list',
          items: [
            'Chaque valeur a une **nature** : texte, nombre, date, NULL ou expression SQL brute, écrite selon la base.',
            'Le panneau **Paramètres** liste les marques de la feuille et leurs valeurs, à changer avant la prochaine exécution.',
            '« **Lire les valeurs d’un journal** » : collez l’extrait de journal (EF Core, EF6, Hibernate, Spring, PostgreSQL) ; les valeurs sont reprises par leur nom.',
          ],
        },
        { type: 'h', text: 'Choisir une valeur dans la base' },
        {
          type: 'p',
          text: 'Quand le paramètre est comparé à une **clé étrangère** (`WHERE SqlScriptKey = :key`), un bouton au bout du champ ouvre la liste des lignes de la table référencée : la clé et une colonne lisible (`ScriptName`). Choisir une ligne met sa clé dans le paramètre, avec la bonne nature. Même chose pour la **clé primaire** de la table interrogée.',
        },
        {
          type: 'list',
          items: [
            'Les lignes ne sont lues qu’à l’ouverture de la liste (200 au plus) ; tapez pour chercher dans la base, dans la colonne lisible comme dans la clé.',
            'La colonne lisible est devinée (`…Name`, `Label`, `Title`, `Code`…) ; changez-la en haut de la liste, elle est gardée pour la table.',
            'Une valeur peut toujours être tapée à la main.',
          ],
        },
        {
          type: 'code',
          title: 'Exemple',
          code: 'SELECT * FROM commandes\nWHERE client_id = :client AND date_commande >= :depuis',
        },
        {
          type: 'tip',
          text: 'La requête réellement exécutée, valeurs comprises, apparaît dans la console et l’historique.',
        },
      ],
    },
    snippets: {
      title: 'Snippets',
      summary: 'Requêtes types réutilisables, avec des champs à remplir.',
      keywords: 'modèle extrait gabarit dossier couleur glisser champ',
      blocks: [
        {
          type: 'p',
          text: 'Un snippet est une requête type : insérée d’un clic dans la feuille, ou proposée par l’auto-complétion sous son nom. Ses champs `${nom}` se remplissent ensuite avec Tab (les champs du même nom changent ensemble).',
        },
        {
          type: 'code',
          title: 'Snippet « Doublons d’une colonne »',
          code: 'SELECT ${colonne}, COUNT(*) AS nombre\nFROM ${table}\nGROUP BY ${colonne}\nHAVING COUNT(*) > 1',
        },
        {
          type: 'list',
          items: [
            '**Portée** : toutes les bases, un type de base (toutes les connexions Oracle…) ou une seule connexion.',
            '**Arborescence gérée depuis le panneau** : clic droit partout pour créer un dossier, un sous-dossier ou un snippet, renommer, **colorer un dossier**, supprimer.',
            '**Glisser-déposer** : un snippet ou un dossier se glisse sur un autre dossier, ou sous la liste pour le sortir de son dossier.',
            '**Ordre** : à chaque niveau, les sous-dossiers puis les snippets, triés par nom, par dernière modification ou par date d’ajout (bouton de tri du panneau).',
            '**Apparence** : une icône de la liste ou un emoji, et une couleur, dans la fenêtre du snippet ; la couleur se change aussi d’un clic droit.',
            '**Compléter avec le schéma actuel** (case au-dessus de la requête, gardée d’une fois sur l’autre) : auto-complétion avec les tables, colonnes et routines du schéma courant de l’onglet d’où la fenêtre est ouverte, quelle que soit la base visée par le snippet ; onglet déconnecté : « Se connecter » à côté. Décochée : les mots-clés seulement.',
            '**Paramètres** : écrivez `${nom}` là où une valeur change (bouton **Insérer un paramètre** de la fenêtre) ; à l’insertion, chaque paramètre est sélectionné à son tour (Tab passe au suivant), un même nom se remplit partout à la fois, `${1:nom}` fixe l’ordre.',
            '**Dupliquer** (clic droit sur un snippet, personnel ou d’équipe) : la copie s’ouvre dans la fenêtre, à ranger dans **Mes snippets** ou la **bibliothèque d’équipe** quand elle est configurée.',
            '**Écrire avec l’IA** (fenêtre d’un snippet, quand les aides IA sont activées) : décrivez la requête voulue, l’IA l’écrit dans l’éditeur avec des paramètres `${nom}` pour les valeurs à saisir, et nomme le snippet s’il n’a pas encore de nom. Ouvert depuis un onglet de la même base, elle connaît la structure de son schéma (jamais les données).',
            '« Nouveau snippet depuis la sélection » reprend la sélection ou l’instruction sous le curseur.',
          ],
        },
        { type: 'h', text: 'Bibliothèque d’équipe' },
        {
          type: 'list',
          items: [
            'Réglages › Éditeur › **Bibliothèque d’équipe** (ou clic droit dans le panneau) : un dossier de snippets partagés, en pratique le **clone d’un dépôt Git**. Ses snippets apparaissent dans la section « Équipe » du panneau, et dans l’auto-complétion.',
            'Un fichier `.sql` par snippet, ses sous-dossiers comme dossiers ; en-tête facultatif en commentaires : `-- name:`, `-- provider:` (oracle, sql-server…), `-- description:`, `-- icon:`, `-- color:`.',
            'Modifier, créer ou supprimer un snippet d’équipe écrit directement le fichier : **à vous de le committer et de le pousser** avec Git ou Gitsune (Datanuki n’embarque pas Git). Après un `git pull`, la bibliothèque est relue au retour sur la fenêtre (ou avec le bouton ⟳).',
            '« Publier dans la bibliothèque d’équipe » copie un snippet personnel dans le dossier ; « Copier dans mes snippets » fait l’inverse, pour le garder pour vous.',
            '**Ou dans une base commune** (source « Base de données » du même réglage) : une connexion enregistrée et une table (`DATANUKI_SNIPPETS` par défaut, « Créer la table » la crée). Pas de Git : une modification est visible de tous aussitôt ; si un collègue a modifié le même snippet entre-temps, la bibliothèque est relue et rien n’est écrasé.',
          ],
        },
      ],
    },
    panels: {
      title: 'Panneaux et disposition',
      summary: 'Placer les panneaux où vous voulez, comme dans Visual Studio.',
      keywords:
        'dock ancrer zone groupe onglet disposition glisser affichage allégé lent saccades fluide bureau à distance rdp machine virtuelle serveur carte graphique palette commande aller à recherche saisons fêtes noël nouvel an pâques hiver printemps été automne neige flocons pétales feuilles lucioles thème hémisphère orthodoxe logo accessoire',
      blocks: [
        {
          type: 'p',
          text: 'Objets, feuilles, snippets, diagrammes, résultats, console, plan, historique, paramètres et assistant IA sont des **panneaux ancrables**. Il y a quatre zones : à gauche, à droite, sous l’éditeur, et tout en bas sur toute la largeur.',
        },
        {
          type: 'list',
          items: [
            '**Glissez l’onglet** d’un panneau : des guides apparaissent (bords de la fenêtre, boussole au centre, et au centre de chaque groupe) pour l’ancrer ailleurs ou l’ouvrir à côté d’un autre.',
            '**Fenêtres** (toutes : visionneuses, conception, snippets, imports, confirmations…) : agrandies par le bouton de leur titre ou un double-clic sur celui-ci, redimensionnées par leur coin inférieur droit (double-clic sur le coin : taille d’origine) ; la taille choisie est gardée. Leur zone principale — champ SQL, liste, aperçu, script — suit la hauteur de la fenêtre.',
            'Une zone contient un ou plusieurs **groupes d’onglets** ; la poignée entre deux groupes partage la place.',
            '**Clic droit** sur un onglet : l’ancrer, l’ouvrir à côté, le fermer ou replier sa zone.',
            'Raccourcis : {key:toggleObjects} (objets), {key:toggleResults} (résultats), {key:toggleConsole} (console), {key:toggleTerminal} (terminal).',
            'Bouton « Panneaux » de la barre d’outils : rouvrir un panneau fermé, ou revenir à la disposition d’origine.',
            '**Affichage allégé** (Réglages › Apparence › Accessibilité) : sans flou, grandes ombres ni animations, pour rester fluide quand tout est dessiné par le processeur. **Automatique** l’active sans carte graphique (machine virtuelle, serveur) ou dans une session Bureau à distance ; **Activé** et **Désactivé** le forcent. La description du réglage dit ce qui a été détecté. Sous Linux, sans carte graphique ou avec le pilote propriétaire NVIDIA, Datanuki désactive aussi le rendu DMABUF de WebKitGTK, source de grosses lenteurs (sauf si `WEBKIT_DISABLE_DMABUF_RENDERER` est déjà définie).',
            '**Affichage tactile** (Réglages › Apparence) : boutons, menus et lignes plus grands, barres d’outils qui défilent au doigt. **Selon l’écran** l’active sur une tablette ; un portable à écran tactile garde sa présentation, sauf **Toujours**. Au doigt, un **appui long** ouvre le menu du clic droit.',
            '**Tablette** : en portrait, les panneaux latéraux s’ouvrent en tiroirs par-dessus l’éditeur, par les boutons de part et d’autre des feuilles. Au-dessus du clavier à l’écran, une barre donne les caractères du SQL, Tab, les flèches et Exécuter. Dans les résultats, tirez les **poignées** de la sélection pour l’étendre. Un **appui long**, puis un mouvement sans lever le doigt, fait glisser une table, une connexion ou un panneau.',
          ],
        },
        { type: 'h', text: 'Palette de commandes et « Aller à… »' },
        {
          type: 'p',
          text: '{key:palette} (ou la loupe en haut à droite) ouvre la **palette de commandes** : actions de l’onglet actif (enregistrer, valider, se déconnecter…) puis générales, panneaux, connexions, feuilles ouvertes ou enregistrées, objets. {key:goTo} ouvre **Aller à…**, sans les commandes : tables, vues, routines et packages déjà lus des onglets connectés, feuilles et connexions. La recherche est approchée (« oi » trouve `order_items`, sans tenir compte des accents) ; « > » en tête ne garde que les commandes. **Entrée** ouvre (concepteur d’une table, code d’une vue ou d’une routine), **Maj+Entrée** lit les données d’une table ou d’une vue ; les entrées choisies récemment viennent en premier.',
        },
        { type: 'h', text: 'Saisons et fêtes' },
        {
          type: 'p',
          text: 'Réglages › Apparence : **Saisons sombre** et **Saisons clair** changent de couleurs avec l’occasion du jour : **Noël** (du 1er au 29 décembre), **Nouvel An** (du 30 décembre au 2 janvier), **Pâques** (des Rameaux au lundi de Pâques), sinon la saison (**hiver**, **printemps**, **été**, **automne**, aux équinoxes et solstices). Un ciel discret les accompagne : neige qui se tasse en bas de la fenêtre, confettis et feux d’artifice, pétales, lucioles ou feuilles, qui s’écartent au passage de la souris. Il ne s’anime jamais sans animations ni en affichage allégé, et le réglage **Ciel animé** le coupe en gardant les couleurs. Quel que soit le thème, le logo et l’icône de la fenêtre portent l’accessoire de l’occasion : bonnet de Noël, chapeau de fête, oreilles de lapin, bonnet de laine, couronne de fleurs, chapeau de paille ou béret (réglage **Logo de saison** ; l’icône du Dock de macOS ne change pas). Section **Saisons et fêtes** : choisir une occasion plutôt que celle de la date, l’**hémisphère** (au sud, les saisons sont inversées) et le **calendrier des fêtes** (orthodoxe : Pâques julienne, Noël le 7 janvier). Quelques surprises se cachent dans ces thèmes : à vous de les trouver.',
        },
      ],
    },
    transactions: {
      title: 'Transactions',
      summary: 'Validation automatique ou manuelle, valider et annuler.',
      keywords: 'commit rollback valider annuler auto manuel fermeture',
      blocks: [
        {
          type: 'p',
          text: 'Chaque onglet est en validation **automatique** (chaque instruction est validée aussitôt) ou **manuelle** : bouton « Auto / Manuel » de la barre d’outils. Par défaut, la validation est **manuelle** ; les réglages (« Connexions ») la changent pour toutes les bases ou **par type de base** (automatique pour SQLite, manuelle pour Oracle…).',
        },
        {
          type: 'list',
          items: [
            '**Valider** : {key:commit} ; **Annuler** : {key:rollback} (comme SQL Developer).',
            'Une pastille signale des modifications non validées.',
            '**Plusieurs feuilles en même temps** : en validation automatique, une requête lancée pendant qu’une autre tourne dans l’onglet part sur une connexion de plus (sans les réglages faits dans la feuille, `ALTER SESSION`…) ; en validation manuelle, une lecture (SELECT) y part aussi tant qu’aucune modification n’attend d’être validée ; sinon elle attend son tour, dans la même transaction, et l’écran le dit. « Annuler la requête » n’arrête que celle de la feuille ; le temps écoulé s’affiche pendant l’exécution.',
            'Avant de fermer l’onglet, de se déconnecter ou de **quitter l’application**, Datanuki demande quoi faire des transactions ouvertes.',
          ],
        },
        {
          type: 'tip',
          text: 'Les modifications faites dans la grille de résultats suivent la transaction de l’onglet en validation manuelle.',
        },
      ],
    },
    safeguards: {
      title: 'Production et lecture seule',
      summary:
        'Connexions de production signalées, instructions risquées confirmées, lecture seule.',
      keywords:
        'production prod lecture seule garde-fou update delete where truncate drop confirmation environnement',
      blocks: [
        {
          type: 'p',
          text: 'Dans la fenêtre d’une connexion, **Environnement** (développement, test, production) et **Lecture seule** protègent les bases sensibles. Une connexion de production porte le badge **PROD** sur son onglet et un trait rouge sous la barre de la feuille.',
        },
        {
          type: 'list',
          items: [
            '**Production** : avant d’être envoyées, les instructions risquées sont montrées et confirmées — `UPDATE` ou `DELETE` sans `WHERE` (un `WHERE` de sous-requête ne compte pas), `TRUNCATE`, `DROP`, `ALTER`, `GRANT` / `REVOKE`, et « Valider » ({key:commit}) d’une transaction manuelle. Un script exécuté avec {key:runScript} demande une seule confirmation pour toutes ses instructions risquées.',
            '**Lecture seule** : toute modification est refusée (données, structure, droits, modifications de la grille, concepteurs, import, recompilation). SQLite, PostgreSQL, MySQL et MariaDB la font aussi appliquer par la session de la base ; ailleurs, c’est Datanuki qui l’applique.',
            '**Masquage des données** (onglet Sécurité de la connexion, pour une démonstration ou une base de client) : Datanuki masque les valeurs avant tout affichage, copie, export, comparaison ou envoi à l’IA — colonnes dont le nom désigne une donnée personnelle ou secrète (e-mail, téléphone, IBAN, mot de passe, naissance, adresse, nom…) ou dont les valeurs en ont la forme, et règles par colonne (`EMAIL`, `*_PHONE`) : masquer entièrement, garder la fin, ou jeton stable (le même pour une même valeur pendant la session). Les colonnes masquées ne se modifient pas ; une clé primaire masquée met la grille en lecture seule. Imposé sur un poste par la variable d’environnement `DATANUKI_MASK=force`.',
            'Pour modifier quand même, acceptez « Autoriser les modifications pendant 15 min », ou cliquez sur le cadenas de la barre de la feuille : l’heure de fin s’affiche, un nouveau clic rétablit la lecture seule. Se reconnecter la rétablit aussi.',
            'Réglages › Exécution et résultats : **Confirmer les instructions risquées sur toutes les connexions**, pas seulement en production.',
          ],
        },
        {
          type: 'tip',
          text: 'Choisir « Production » donne aussi la couleur rouge à une connexion qui n’en a pas.',
        },
      ],
    },
    multiRun: {
      title: 'Exécuter sur plusieurs bases',
      summary:
        'Le même script sur les bases d’un dossier, d’une étiquette ou choisies une à une, simulé puis appliqué.',
      keywords:
        'sqlplus @ @@ start fichier package licence define accept plusieurs bases toutes les bases multi déploiement clients dossier étiquette tag simuler simulation appliquer script réglage choix manuel outils accueil',
      blocks: [
        {
          type: 'p',
          text: 'Pour une application déployée sur plusieurs bases (un client, un pays par base), rangez leurs connexions dans un **dossier** de l’accueil ou donnez-leur une **étiquette**. Clic droit sur « Exécuter » › **Exécuter sur plusieurs bases…** : la sélection (sinon l’instruction sous le curseur) part sur toutes, quatre à la fois, chacune dans sa propre session.',
        },
        {
          type: 'list',
          items: [
            '**Simuler** : chaque base exécute le script dans une transaction **annulée** ensuite. On voit, base par base, les lignes modifiées et le résultat d’un `SELECT` de contrôle placé après la modification, sans rien changer.',
            '**Appliquer** : confirmé, les bases de production nommées ; chaque base est validée seulement si toutes ses instructions réussissent, une base en erreur est annulée et les autres continuent.',
            'Laissées de côté : les bases en **lecture seule**, Salesforce, celles **sans mot de passe** enregistré (à saisir dans « Vérifier les connexions »), et en simulation un DDL qu’Oracle ou MySQL valideraient d’eux-mêmes. Une case retire une base de la liste.',
            '**Copier le rapport** : une ligne par base, pour un ticket ou un compte rendu.',
            'Sans IA ni feuille : Accueil › **Outils** › **Exécuter sur plusieurs bases…**, et écrivez le script dans la fenêtre (il y reste modifiable dans tous les cas).',
            '**Choix** : en plus d’un dossier ou d’une étiquette, cochez les bases une à une (recherche par nom, dossier, étiquette ou serveur ; tout cocher ou décocher).',
            '**Scripts SQL*Plus** (Oracle) : `@fichier`, `@@fichier` et `START` sont lus **une seule fois** au lancement et déroulés à leur place, les variables (`&nom`, `DEFINE`, `ACCEPT`, `&1` des arguments) demandées une seule fois ; chaque base reçoit ainsi les mêmes instructions — pratique pour installer un package livré en fichiers (`@"C:\\Livraison\\licence.sql"`) sur toutes les bases de développement. Un chemin relatif part du dossier du fichier de la feuille. PROMPT, SPOOL, SET… sont laissés de côté ; une erreur de compilation arrête la base concernée.',
          ],
        },
        {
          type: 'p',
          text: 'Avec les [Aides IA](#ai) : dans « Écrire avec l’IA » ({key:aiWrite}), activez **Pour plusieurs bases** et choisissez le dossier ou l’étiquette, puis décrivez le changement (« mettre l’URL du serveur SMTP à smtp.new.com dans GlobalSetting… »). L’IA écrit un script valable pour toutes, d’après la structure de la base de l’onglet ; relisez-le, puis **Exécuter sur N bases…**. L’IA ne reçoit que le nombre et le type des bases, ni leurs noms ni leurs données, et n’exécute rien.',
        },
      ],
    },
    watches: {
      title: 'Requêtes surveillées',
      summary: 'Une requête relancée à intervalle régulier, avec une alerte.',
      keywords:
        'surveillance surveiller alerte seuil intervalle minutes supervision exploitation monitoring tâche planifiée bilan de santé',
      blocks: [
        {
          type: 'p',
          text: 'Le panneau **Surveillance** (menu des panneaux) relance des requêtes de lecture toutes les N minutes, chacune sur sa propre connexion : la feuille et sa transaction ne sont jamais touchées. Placez le curseur sur un SELECT de la feuille, puis « Surveiller la requête… ».',
        },
        {
          type: 'list',
          items: [
            '**Alerter quand** le nombre de lignes, ou la première valeur (première colonne de la première ligne), franchit un seuil (`> 0` : dès qu’il y a des lignes), ou quand **le résultat change** d’une fois sur l’autre.',
            'Une alerte arrive dans le centre de notifications (un clic ramène à la connexion), la fenêtre clignote dans la barre des tâches si elle n’est pas au premier plan ; un seuil n’alerte qu’au moment où il est franchi, puis « revenu à la normale ».',
            'Intervalle d’une minute à un jour, délai maximal par exécution (annulée au-delà), une seule exécution à la fois par surveillance ; « Essayer » l’exécute aussitôt.',
            'La liste est gardée entre deux lancements (et reprise par le transfert d’environnement) ; une surveillance se met en pause, se modifie ou s’ouvre dans une feuille. Seules les requêtes de lecture sont acceptées ; une connexion dont le mot de passe n’est pas enregistré ne peut pas être surveillée.',
            'Le [bilan de santé](#checkup) d’un schéma se surveille aussi (« Surveiller » dans sa feuille) : toutes les heures à toutes les semaines, avec une alerte pour les constats nouveaux ou aggravés depuis le bilan précédent.',
          ],
        },
      ],
    },
    runbooks: {
      title: 'Runbooks',
      summary: 'Documents d’exploitation à cellules SQL, déroulés pas à pas.',
      keywords:
        'runbook procédure exploitation notebook cellule markdown document clôture vérification correction équipe',
      blocks: [
        {
          type: 'p',
          text: 'Un **runbook** est un document Markdown dont les blocs ```sql sont des cellules à exécuter : « vérifier, corriger, contrôler », expliqué et rejouable. Bouton « Nouveau runbook » à côté de « + » dans les feuilles d’un onglet de connexion.',
        },
        {
          type: 'list',
          items: [
            '**Dérouler** : le texte mis en forme, et pour chaque cellule SQL « Exécuter » ; « Tout exécuter » les enchaîne et s’arrête à la première erreur. Une cellule s’exécute dans la session de l’onglet, comme une feuille : paramètres (`:id` demandés une fois), garde-fous des bases de production, transaction (valider ou annuler depuis la barre).',
            'Sous chaque cellule : son état (instructions réussies, durée) et un aperçu des premières lignes ; le résultat complet est dans le panneau Résultats (tri, graphique, export).',
            '**Modifier** : le texte du document, en Markdown ; un bloc ```sql (ou plsql, tsql…) devient une cellule.',
            'Enregistré comme une feuille ({key:save}), ou « Enregistrer en .md… » dans un fichier lisible partout (GitHub, éditeur de texte) : à ranger dans le dépôt Git de l’équipe. Un fichier `.runbook.md`, ou un .md avec des blocs SQL, s’ouvre comme runbook.',
            'Le [bilan de santé](#checkup) en écrit un de lui-même : « **Runbook** » dans sa feuille ouvre la remédiation de ses constats, à dérouler.',
          ],
        },
      ],
    },
    terminal: {
      title: 'Terminal',
      summary:
        'PowerShell, cmd, zsh, bash, SQL*Plus, psql, sqlcmd, mysql ou sqlite3 dans un panneau, à côté des feuilles.',
      keywords:
        'terminal console invite de commandes shell interpréteur powershell pwsh cmd bash zsh fish sh git bash ligne de commande copier coller onglets sqlplus sql*plus exécuter dans sql*plus script @ start oracle instant client nolog psql postgresql sqlcmd sql server mysql mariadb sqlite3 sqlite client outil',
      blocks: [
        {
          type: 'p',
          text: 'Panneau « **Terminal** » (menu Affichage, palette de commandes ou {key:toggleTerminal}) : un interpréteur du système, ouvert dans votre dossier personnel — PowerShell 7, Windows PowerShell, Invite de commandes ou Git Bash sous Windows, votre shell (zsh, bash, fish…) sous macOS et Linux. Sans terminal ouvert, le panneau en donne la **liste** (interpréteurs, outils de la base de l’onglet) : un clic, ou les flèches puis Entrée ; ensuite, la flèche à côté de **+**.',
        },
        {
          type: 'list',
          items: [
            'Plusieurs terminaux par onglet, chacun dans son propre onglet du panneau ; ils restent ouverts quand le panneau est replié ou caché, et se ferment avec l’onglet de la connexion (ou la croix, ou un clic du milieu).',
            'Copier : Ctrl+Maj+C, ou Ctrl+C avec une sélection (sans sélection, Ctrl+C interrompt le programme) ; coller : Ctrl+Maj+V, Maj+Inser, Ctrl+V sous Windows. Sur macOS : ⌘C et ⌘V.',
            'Dans le terminal, Ctrl seul appartient au programme (Ctrl+W efface un mot, Ctrl+R cherche dans l’historique) ; les raccourcis de Datanuki avec Ctrl+Maj ou Ctrl+Alt (palette, panneaux), F1 et Ctrl+Tab restent actifs. Sur macOS, les raccourcis ⌘ restent à Datanuki.',
            'Un programme terminé laisse son écran ; « **Relancer** » en ouvre un nouveau au même endroit, la gomme efface l’écran.',
          ],
        },
        {
          type: 'p',
          text: '**SQL*Plus** : pour une connexion Oracle, « **SQL*Plus · nom de la connexion** » ouvre SQL*Plus déjà connecté à la base de l’onglet (même adresse, même compte, même privilège SYSDBA… ; schéma courant appliqué au départ), « **SQL*Plus sans connexion** » l’ouvre en `/nolog` pour taper soi-même `CONNECT`. Le mot de passe avec lequel l’onglet s’est ouvert, sinon celui du trousseau, est écrit par Datanuki à l’invite de SQL*Plus (quelle que soit la langue de `NLS_LANG`), une fois l’écho coupé : jamais sur la ligne de commande, jamais affiché. Sans mot de passe à transmettre, le terminal le dit et vous le tapez.',
        },
        {
          type: 'list',
          items: [
            'C’est une **session à part**, pas celle des feuilles : ses transactions, ses variables et ses verrous sont les siens ; valider ou annuler dans une feuille n’agit pas sur SQL*Plus, ni l’inverse.',
            'Sur une base de **production**, l’ouverture est confirmée d’abord : SQL*Plus exécute tout ce que vous tapez, sans les garde-fous des feuilles.',
            'Pas de SQL*Plus connecté pour une connexion **en lecture seule** ou aux **données masquées** (ni sous `DATANUKI_MASK=force`) : il pourrait modifier la base ou montrer les données en clair.',
            'SQL*Plus absent : « **Installer SQL*Plus** » le télécharge depuis le site d’Oracle avec Instant Client (taille et somme SHA-256 vérifiées) dans le dossier des données de Datanuki, sous Windows et Linux. Sinon, Datanuki le cherche dans le dossier d’Instant Client des réglages, dans `ORACLE_HOME`, puis dans le `PATH`.',
          ],
        },
        {
          type: 'p',
          text: '**Exécuter dans SQL*Plus** : sur une feuille Oracle, la flèche à côté de **Exécuter l’instruction** (ou un clic droit sur le bouton) › « **Exécuter dans SQL*Plus** » ouvre un SQL*Plus connecté à la base de l’onglet qui exécute la sélection, sinon toute la feuille, puis reste ouvert pour la suite. Les commandes de SQL*Plus (`PROMPT`, `SET`, `SPOOL`, `@script`, `WHENEVER SQLERROR`, `EXIT`…) y fonctionnent comme d’habitude.',
        },
        {
          type: 'list',
          items: [
            'Feuille liée à un fichier `.sql` enregistré : SQL*Plus exécute le fichier lui-même (`@fichier`), depuis son dossier — ses `@` et `@@` relatifs trouvent leurs scripts. Feuille modifiée ou sélection : le texte, lancé depuis le dossier du fichier.',
            'Le script est lu avec les règles de SQL*Plus, pas celles des feuilles : `;` termine une instruction, `/` un bloc PL/SQL ; une instruction sans l’un ni l’autre à la fin n’est pas exécutée.',
            'Mêmes précautions que SQL*Plus connecté : session à part, refusé en lecture seule ou aux données masquées ; sur une base de **production**, le script est confirmé avant son exécution, et à chaque « **Relancer** ».',
          ],
        },
        {
          type: 'p',
          text: '**Outils des autres bases** : pour une connexion PostgreSQL, SQL Server, MySQL, MariaDB ou SQLite, « **psql · nom de la connexion** » (ou **sqlcmd**, **mysql**, **mariadb**, **sqlite3**) ouvre le client en ligne de commande de la base, déjà connecté comme Datanuki : même chaîne de connexion ou mêmes champs, même mode TLS, même compte ; pour PostgreSQL, schéma courant appliqué (`search_path`). Le mot de passe (celui de l’onglet ouvert, sinon du trousseau) n’est jamais sur la ligne de commande : psql et sqlcmd le lisent dans leur environnement (`PGPASSWORD`, `SQLCMDPASSWORD`), mysql et mariadb le reçoivent à leur invite, une fois l’écho coupé.',
        },
        {
          type: 'list',
          items: [
            'Comme SQL*Plus : **session à part**, confirmation sur une base de **production**, refusé pour une connexion **en lecture seule** ou aux **données masquées**.',
            'L’outil doit être installé sur le poste : Datanuki le cherche dans le `PATH`, puis aux emplacements usuels (dossiers de PostgreSQL, MySQL ou MariaDB dans Program Files, Homebrew et Postgres.app sur macOS, `/opt/mssql-tools18`). Absent, son entrée est grisée et dit quoi faire.',
            'sqlcmd : sqlcmd 18 ou go-sqlcmd (options de chiffrement actuelles), ou un sqlcmd plus ancien, reconnu par son aide ; authentification SQL Server ou Windows (`-E`). Microsoft Entra ID n’est pas encore proposé dans le terminal.',
            'Pas d’outil pour DuckDB : un seul programme peut ouvrir un fichier DuckDB, et Datanuki le tient déjà ouvert.',
          ],
        },
        {
          type: 'tip',
          text: 'Couleurs et police suivent le thème et la police du code ; en affichage allégé, le terminal se dessine sans carte graphique. Sur un poste verrouillé, la variable d’environnement `DATANUKI_TERMINAL=off` désactive les terminaux.',
        },
      ],
    },
    shortcuts: {
      title: 'Raccourcis clavier',
      summary: 'Tous les raccourcis, avec les touches de votre système.',
      keywords: 'clavier touches raccourci',
      blocks: [
        {
          type: 'p',
          text: 'Sur macOS, les touches de fonction peu pratiques ont une variante avec ⌘ ; l’éditeur accepte les deux formes partout. **Réglages › Clavier** : un profil de touches (Datanuki, Oracle SQL Developer, Toad for Oracle, SQL Server Management Studio, DBeaver) pour exécuter, expliquer et mettre en forme comme dans l’outil dont vous avez l’habitude, et vos propres touches pour chaque commande : cliquer sur ses touches puis presser la combinaison ; une combinaison déjà prise est signalée, à échanger avec l’autre commande. Le tableau ci-dessous suit ces réglages.',
        },
        { type: 'shortcuts' },
      ],
    },
    releases: {
      title: 'Mises à jour et notes de version',
      summary: 'Les nouveautés de chaque version, et comment mettre Datanuki à jour.',
      keywords: 'nouveautés version changelog mise à jour automatique installer github signature',
      blocks: [
        { type: 'h', text: 'Mises à jour' },
        {
          type: 'p',
          text: 'Datanuki cherche une nouvelle version peu après son lancement, puis toutes les six heures, parmi les versions publiées sur GitHub. Quand il en trouve une, une pastille apparaît dans la barre d’onglets, à côté de la cloche : un clic montre ses nouveautés.',
        },
        {
          type: 'steps',
          items: [
            '**Télécharger** : le paquet est téléchargé pendant que vous continuez à travailler, puis sa **signature est vérifiée** ; un paquet qui ne correspond pas n’est jamais installé.',
            '**Redémarrer et installer** : les transactions en cours vous sont proposées à valider ou annuler (comme à la fermeture), feuilles et onglets sont enregistrés, puis Datanuki redémarre sur la nouvelle version et en affiche les nouveautés.',
          ],
        },
        {
          type: 'list',
          items: [
            '**Réglages › À propos** : recherche automatique activée ou non, « Rechercher maintenant », et la page de toutes les versions.',
            '**Réglages › À propos › Licences tierces** : les composants livrés avec Datanuki, leur version, leur licence et leur notice.',
            '« Ignorer cette version » : elle ne s’annonce plus ; la suivante le sera.',
            'Windows : l’installateur affiche sa progression puis relance Datanuki. Linux : une installation par paquet .deb ou .rpm demande le mot de passe administrateur ; l’AppImage se remplace d’elle-même. macOS : l’application est remplacée en place.',
            'Tablette Android : **Télécharger** ouvre l’APK dans le navigateur, et Android l’installe par-dessus la version en place, connexions et feuilles gardées. iPad : le système met l’application à jour.',
          ],
        },
        {
          type: 'tip',
          text: 'Une recherche automatique qui échoue (hors ligne, proxy) reste silencieuse et ne laisse qu’une ligne dans le journal. Sur un poste géré, la variable d’environnement `DATANUKI_UPDATES=off` coupe toute recherche : les mises à jour sont alors déployées par le service informatique.',
        },
        { type: 'h', text: 'Notes de version' },
        {
          type: 'p',
          text: 'Les notes s’affichent dans la langue de l’interface, comme celles d’une mise à jour ; une version pas encore traduite reste en anglais.',
        },
        { type: 'releases' },
      ],
    },
    constants: {
      title: 'Packages de constantes',
      summary:
        'Écrire `PKG.CONSTANTE` dans une requête : Datanuki la remplace par sa valeur avant l’exécution (Oracle).',
      keywords:
        'oracle package constante constant pl/sql ora-06553 valeur remplacer spécification wrappé',
      blocks: [
        {
          type: 'p',
          text: 'Beaucoup d’applications Oracle rangent leurs codes et leurs types dans un **package de constantes** : `CASETYPE_PATENT CONSTANT INTEGER := 1;` plutôt qu’un `1` perdu dans le code. Le PL/SQL lit ces constantes, mais **pas le SQL** : `WHERE type = PKG.CASETYPE_PATENT` échoue avec ORA-06553 ou ORA-00904. Datanuki comble ce manque.',
        },
        {
          type: 'code',
          title: 'Spécification du package',
          code: "CREATE OR REPLACE PACKAGE APP_CONSTANTS AS\n  CASETYPE_PATENT    CONSTANT INTEGER      := 1;\n  CASETYPE_TRADEMARK CONSTANT INTEGER      := 2;\n  STATUS_ACTIVE      CONSTANT VARCHAR2(10) := 'ACTIVE';\nEND APP_CONSTANTS;",
        },
        { type: 'h', text: 'Marquer le package' },
        {
          type: 'steps',
          items: [
            'Dans l’arborescence, dépliez **Packages** et faites un **clic droit** sur le package.',
            'Choisissez « **Package de constantes** » : ses constantes publiques sont lues dans la spécification, et une notification indique combien ont été trouvées.',
            'Le package porte désormais une pastille π dans l’arborescence. Le marquage est gardé pour la connexion.',
          ],
        },
        { type: 'h', text: 'Reconnaître les packages par leur nom' },
        {
          type: 'p',
          text: 'Si vos packages de constantes suivent une règle de nommage, inutile de les marquer un à un : dans **Réglages › Oracle › Packages de constantes**, écrivez un motif par ligne. Il vaut pour toutes les connexions Oracle, et les packages reconnus portent la pastille π d’eux-mêmes.',
        },
        {
          type: 'table',
          head: ['Motif', 'Reconnaît'],
          rows: [
            ['`*CONSTANTS`', '`APP_CONSTANTS`, `CASE_CONSTANTS`… (`*` : n’importe quelle suite)'],
            ['`PKG_?_CST`', '`PKG_A_CST`, `PKG_B_CST`… (`?` : un seul caractère)'],
            ['`APP.*CONSTANTS`', 'les mêmes, dans le schéma `APP` seulement'],
            ['`/^K_.+$/`', 'une expression régulière, entre barres obliques'],
          ],
        },
        {
          type: 'p',
          text: 'La casse est ignorée. Un package reconnu par un motif peut être démarqué pour une connexion (clic droit › « Package de constantes ») ; un autre package se marque toujours à la main.',
        },
        { type: 'h', text: 'Écrire la requête' },
        {
          type: 'p',
          text: 'Écrivez la constante comme dans le PL/SQL. Après `APP_CONSTANTS.`, l’auto-complétion propose les constantes du package avec leur valeur.',
        },
        {
          type: 'code',
          title: 'Feuille SQL',
          code: 'SELECT *\nFROM cases\nWHERE case_type = APP_CONSTANTS.CASETYPE_PATENT\n  AND status = APP_CONSTANTS.STATUS_ACTIVE',
        },
        {
          type: 'p',
          text: "À l’exécution, Datanuki remplace chaque constante par sa valeur : la base reçoit `WHERE case_type = 1 AND status = 'ACTIVE'`. La **console** rappelle les valeurs utilisées.",
        },
        { type: 'h', text: 'Ce qui est remplacé, et ce qui ne l’est pas' },
        {
          type: 'list',
          items: [
            'Les requêtes et le DML (`SELECT`, `INSERT`, `UPDATE`, `DELETE`, `MERGE`) : oui, hors chaînes et commentaires, la casse importe peu.',
            '`SCHÉMA.PACKAGE.CONSTANTE` est reconnu ; si deux schémas ont un package du même nom, celui du schéma courant l’emporte.',
            'Une constante calculée à partir d’une autre du même package (`C2 CONSTANT NUMBER := C1 * 2`) reçoit sa valeur.',
            'Les **blocs PL/SQL** (`BEGIN … END`) et le **DDL** (`CREATE`, `ALTER`…) restent tels quels : la base lit la constante elle-même.',
            'Un nom inconnu, un appel de fonction du package ou un chemin plus long ne sont pas touchés.',
          ],
        },
        {
          type: 'tip',
          text: 'Un package **wrappé** est déchiffré pour lire ses constantes. Après une modification du package, clic droit › « **Relire les constantes** ».',
        },
      ],
    },
    oracle: {
      title: 'Oracle et SQL*Plus',
      summary: 'Scripts SQL*Plus, variables, routines, PL/SQL wrappé.',
      keywords:
        'sqlplus prompt define variable spool show errors describe desc exec @ start plsql wrap unwrap sysdba',
      blocks: [
        {
          type: 'p',
          text: 'Les scripts Oracle s’exécutent avec leurs **commandes SQL*Plus** ({key:runScript} pour tout le script) :',
        },
        {
          type: 'list',
          items: [
            '`PROMPT`, `EXEC`, scripts appelés `@fichier`, `@@fichier` et `START` (avec leurs arguments).',
            'Variables de substitution `&nom`, `&&nom`, `&1` (`DEFINE`, `UNDEFINE`, `ACCEPT`) : valeur demandée si elle n’est pas définie.',
            'Variables de liaison (`VARIABLE`, `:nom`, `PRINT`, `REFCURSOR` affiché dans la grille).',
            '`DESC` / `DESCRIBE` d’une table, d’une vue (synonymes compris), d’une procédure, d’une fonction, d’un package ou d’un type : colonnes (nom, NOT NULL, type), arguments ou attributs dans la grille.',
            '`SHOW ERRORS` et erreurs de compilation des procédures, fonctions et packages (ligne, colonne).',
            '`SPOOL` mis en forme par `COLUMN` et `SET LINESIZE`, `PAGESIZE`… ; `SET AUTOCOMMIT`, `SHOW USER`, `WHENEVER SQLERROR`, `EXIT`.',
          ],
        },
        { type: 'h', text: 'Routines et packages' },
        {
          type: 'list',
          items: [
            'Menu d’une fonction ou procédure › **Exécuter** : saisie des paramètres (entrée, sortie), passés par leur nom ; un curseur renvoyé (`SYS_REFCURSOR`, `REF CURSOR` d’un package) s’affiche dans la grille des résultats.',
            'Code **wrappé** (Oracle 10g et suivants) : déchiffré dans une nouvelle feuille depuis le menu de l’objet.',
            '**Débogueur PL/SQL** (expérimental) : « Déboguer… » dans le menu d’une procédure, d’une fonction, d’un package ou d’un déclencheur ouvre une feuille avec son code. Un clic sur un numéro de ligne pose un point d’arrêt ; le bloc d’appel proposé se complète (valeurs des paramètres), puis « Démarrer » : Continuer (jusqu’au prochain point d’arrêt), ligne suivante, entrer dans l’appel, sortir de l’unité, Arrêter. La pile d’appels (un clic montre un niveau et ses variables), les variables (paramètres et déclarations de la routine) et, à la fin, la sortie DBMS_OUTPUT s’affichent à côté. Par DBMS_DEBUG, sur deux connexions ouvertes pour lui (ce que le programme ne valide pas est annulé) ; droits DEBUG CONNECT SESSION et DEBUG sur l’objet ; « Compiler pour le débogage » (ALTER … COMPILE DEBUG) rend ses variables lisibles.',
            '**Objets invalides** : menu du schéma › « Objets invalides… » liste les packages, vues, procédures, déclencheurs à recompiler avec leurs erreurs (comme SHOW ERRORS) ; « Recompiler » un à un ou « Tout recompiler » en plusieurs passes. Un objet marqué invalide dans l’arborescence se recompile aussi depuis son menu. La recompilation passe par une connexion à part : la transaction de la feuille n’est pas validée.',
            '**Erreurs de compilation dans le code** : à l’ouverture d’un objet invalide, ou quand un CREATE ne se compile pas, le mot en cause est souligné, sa ligne et son instruction teintées ; le message s’affiche au survol et dans la liste sous l’éditeur, dont chaque ligne mène à l’erreur.',
            'Packages de constantes : voir [Packages de constantes](#constants).',
          ],
        },
      ],
    },
    plans: {
      title: 'Plans d’exécution',
      summary: 'Comprendre comment la base exécute une requête.',
      keywords:
        'explain plan coût index parcours complet analyze query plan graphe graphique arbre statistiques autotrace consistent gets redo wal statistics io lectures mémoire tri',
      blocks: [
        {
          type: 'list',
          items: [
            '**Plan estimé** : {key:explain}. **Plan réel** : {key:analyze} (la requête est exécutée puis ses effets annulés).',
            'Arbre des opérations avec coûts, lignes estimées et réelles, temps et part de chaque opération.',
            '**Points d’attention expliqués** : parcours complets, points chauds, estimations très éloignées de la réalité, débords sur disque.',
            '« Plan brut » : le plan tel que la base l’a renvoyé, à copier.',
            '**Statistiques** (plan réel) : ce que la requête a consommé, chaque chiffre expliqué en infobulle — lectures logiques et physiques, redo ou WAL, mémoire de travail et mémoire accordée, espace temporaire, processeur, parallélisme ; sous MySQL et MariaDB, lignes parcourues, lues par un index ou triées, tables temporaires ; sous DuckDB, mémoire et volume lu. En orange, une mémoire de travail insuffisante. **Lectures par objet** (PostgreSQL, SQL Server, Oracle) : les blocs lus par table, comme `STATISTICS IO`. Oracle : écart des compteurs de la session (`V$MYSTAT`), comme l’autotrace ; sans droit de lecture sur ces vues, le plan s’affiche sans statistiques.',
            '**Graphe** : le plan en arbre, le résultat à gauche, les tables à droite ; plus un lien est épais, plus il transmet de lignes. Clic sur une opération : son détail ; bouton au bord d’une carte : replier la branche ; glisser pour se déplacer, Ctrl (⌘) + molette pour zoomer ; flèches pour passer d’une opération à l’autre, Espace pour replier.',
            '**Lectures** (plan réel) : blocs lus par chaque opération et celles en dessous, déjà en mémoire ou non (PostgreSQL BUFFERS, SQL Server lectures logiques, Oracle buffer gets), lectures sur disque en infobulle. Oracle : le plan réel exécute la requête avec `STATISTICS_LEVEL = ALL` et lit `V$SQL_PLAN_STATISTICS_ALL`, comme l’autotrace de SQL Developer (droit de lecture sur ces vues, sinon plan estimé) ; INSERT, UPDATE et DELETE n’y sont pas exécutés, leur plan reste estimé.',
            '**Comparer** deux plans de la feuille (avant / après un index, une réécriture, des statistiques recalculées) : temps, coût, lectures, parcours complets, verdict, et les opérations apparues, disparues ou changées. Les 10 derniers plans de la feuille sont gardés.',
            '**Index suggérés** : signalés par la base (index manquants de SQL Server, avec leur gain estimé) ou déduits du filtre d’un parcours complet ; « Script des index » ouvre les CREATE INDEX dans une feuille, à relire avant de les exécuter.',
          ],
        },
        {
          type: 'tip',
          text: 'Avec les aides IA activées, « Optimiser » propose des index et des réécritures, plan à l’appui. Salesforce : voir [Salesforce](#salesforce).',
        },
      ],
    },
    design: {
      title: 'Conception et diagrammes',
      summary: 'Tables, vues, diagrammes, Entity Framework.',
      keywords:
        'commentaire déclencheur trigger table vue colonne index clé étrangère diagramme edmx entity framework ef core commentaire',
      blocks: [
        {
          type: 'list',
          items: [
            '**Fenêtres de conception** des tables (colonnes, clé primaire, auto-incrément, valeurs par défaut — et leur mise à jour automatique `ON UPDATE CURRENT_TIMESTAMP` sous MySQL et MariaDB —, index, clés étrangères, CHECK, commentaires) et des vues : le script SQL est affiché dans le dialecte de la base, exécuté ou copié dans la feuille. Une table s’ouvre toujours dans une feuille de l’onglet, comme une feuille de calcul (une seule par table) ; les colonnes s’affichent tout de suite, index, clés étrangères et CHECK dès qu’ils arrivent.',
            '**Déclencheurs** (onglet de la table ; SQLite, PostgreSQL, SQL Server, Oracle, MySQL, MariaDB) : chaque déclencheur avec son moment (avant, après, à la place de), ses opérations, son niveau (par ligne ou par instruction) et son code, déplié d’un clic — sous PostgreSQL avec la fonction qu’il appelle. Désactiver (PostgreSQL, SQL Server, Oracle) ou supprimer s’ajoute au script de la table, exécuté avec le reste ; « Modifier dans une feuille » ouvre son code, « Nouveau déclencheur… » un modèle à compléter dans le dialecte de la base.',
            '**Statistiques de la table** (Oracle, PostgreSQL, SQL Server, MySQL, MariaDB) : sous son nom, la date du dernier calcul des statistiques de l’optimiseur (heure du serveur, et son âge), les lignes estimées et celles modifiées depuis ; « Périmées » quand la base les dit périmées ou que plus de 10 % des lignes ont changé, « Anciennes » au-delà de 30 jours, « Verrouillées » sous Oracle. « Script de recalcul » ouvre la commande (`DBMS_STATS.GATHER_TABLE_STATS`, `ANALYZE`, `UPDATE STATISTICS`) dans une feuille, à relire avant de l’exécuter.',
            '**Diagrammes** : tables glissées depuis l’arborescence, relations dessinées à la souris, alignement, annuler / rétablir, export PNG, SVG ou script SQL.',
            '**Entity Framework 6** : modèle EDMX généré depuis un diagramme ou un schéma, mis à jour depuis la base en gardant les renommages de Visual Studio.',
            '**EF Core** : classes et contexte comme `dotnet ef dbcontext scaffold`.',
          ],
        },
      ],
    },
    compare: {
      title: 'Comparaison de schémas',
      summary:
        'Différences de structure et de données entre deux bases, et script de synchronisation.',
      keywords:
        'comparer schéma données différences synchronisation diff script fichiers dossier git export versions rapport markdown html données référence paramètres nomenclature',
      blocks: [
        {
          type: 'steps',
          items: [
            'Ouvrez l’onglet de comparaison : menu « Outils » de l’accueil, menu « + », ou menu d’un schéma.',
            'Choisissez deux connexions et deux schémas (A et B), même de bases différentes.',
            'Parcourez les différences : structure (colonnes, types, index, clés…), définitions des vues et routines côte à côte, et **données** rapprochées par leur clé.',
            'Générez le **script de synchronisation** qui met B à l’image de A, à relire dans une feuille de B avant de l’exécuter.',
          ],
        },
        { type: 'h', text: 'Schéma sous forme de fichiers' },
        {
          type: 'list',
          items: [
            '**Exporter en fichiers…** (menu d’un schéma) : un dossier, par exemple dans un dépôt Git, avec `datanuki-schema.json` (tables, colonnes, index, clés, commentaires) et un fichier `.sql` par objet, rangé par sorte (`tables/`, `views/`, `packages/`…). Les objets sont triés et rien ne dépend de la date : deux exports d’un même schéma donnent les mêmes fichiers, et un `git diff` ne montre que ce qui a changé. Un nouvel export du même dossier ne réécrit que les fichiers modifiés et retire ceux des objets disparus.',
            'Dans la comparaison, **Dossier de schéma…** (liste des connexions de A ou de B) prend un dossier exporté à la place d’une base : une base comparée à la version gardée dans Git, avec le script qui la réaligne, ou deux versions (deux étiquettes Git) comparées sans aucune base ouverte. Les définitions des vues, routines et déclencheurs sont relues dans leurs `.sql` : une modification faite dans le dépôt compte ; les `.sql` des tables sont produits depuis `datanuki-schema.json`, pour la lecture.',
            '**Données de référence** : la fenêtre d’export coche les tables de paramètres ou de nomenclature dont les lignes partent avec le schéma, dans `data/<table>.json` (une ligne de la table par ligne de texte, triées par clé : un `git diff` montre chaque ligne ajoutée, retirée ou modifiée). Au plus 10 000 lignes par table ; les colonnes binaires sont laissées de côté et une table dont la connexion masque des valeurs est refusée. Un dossier déjà exporté recoche ses tables. Dans la comparaison, les tables qui ont un fichier de données sont comparées à la base (lignes rapprochées par leur clé, script INSERT / UPDATE / DELETE) ou à l’autre dossier.',
            '**Rapport…** enregistre les différences en Markdown ou en page HTML autonome (sans script ni ressource externe, en clair ou en sombre selon le système) : résumé, objets ajoutés et retirés, changements colonne par colonne, index, clés, définitions, et données comparées avec leurs lignes différentes (clé, valeurs de A et de B), pour documenter ce qui change d’une version à l’autre.',
          ],
        },
      ],
    },
    tools: {
      title: 'Outils de la base',
      summary: 'Dépendances, activité, import de données, signets.',
      keywords:
        'dépendances activité sessions actives graphique temps réel attentes verrous import csv excel signets supprimer déclencheur trigger désactiver contrainte index reconstruire rebuild statistiques recompiler',
      blocks: [
        {
          type: 'list',
          items: [
            '**Dépendances…** (menu d’un objet) : une feuille de l’onglet, comme le concepteur d’une table, avec ce qu’il emploie et ce qui l’emploie en mini-diagramme (un clic recentre sur un autre objet, « Revenir » reprend le précédent ; rouverte au prochain lancement) ; « **Supprimer…** » montre ce que la suppression touche, avant de confirmer.',
            '**Activité des bases** (bouton à côté de la cloche) : sessions, requêtes en cours, sessions bloquées et bloquantes ; requête annulée ou session fermée d’un clic. Au-dessus, le graphique **Sessions actives** se remplit à chaque lecture (toutes les 5 s, panneau ouvert) : les sessions qui travaillent, empilées selon ce qu’elles font ou attendent (processeur, disque, validations, réseau, autres attentes, verrous), sur 5 ou 15 minutes ; le survol donne le détail d’un instant. Rien de plus n’est lu sur le serveur, et l’historique reste en mémoire jusqu’à la fermeture de Datanuki.',
            '**Importer des données…** (menu d’une table) : fichier CSV ou classeur Excel, aperçu, colonnes rapprochées par leur nom, tout ou rien.',
            '**État des objets** : dans l’arborescence, une icône après le nom signale un objet en erreur de compilation, invalide, inutilisable, désactivé, non validé ou en retard (son infobulle l’explique), selon ce que la base sait dire. Le bouton **entonnoir** au-dessus de l’arborescence ne garde que les états choisis, un ou plusieurs, dans les schémas dépliés ; une table y figure quand une de ses contraintes, clés étrangères ou un de ses index a cet état. Un clic sur une pastille retire l’état du filtre. **Agir sur les objets affichés** recompile, active, valide, reconstruit ou rafraîchit d’un coup tout ce que le filtre laisse voir ; le menu d’un dossier le propose aussi. Un échec n’arrête pas les autres objets et il est nommé.',
            '**Tâches planifiées** (Oracle, dossier du schéma) : leur planification et leur état (en cours, en échec, désactivée) ; leur menu les lance, les arrête, les active, les désactive ou les supprime, et mène à leur historique dans l’administration.',
            '**Arborescence à jour** : après un CREATE, ALTER, DROP, RENAME, COMMENT… exécuté dans une feuille, les dossiers déjà lus et concernés sont relus. En validation manuelle, ils le sont aussi après COMMIT ou ROLLBACK.',
            '**Signets** (étoile au survol d’un objet, ou son menu) : objets gardés en tête de l’arborescence, tous schémas confondus ; un clic sur l’étoile pleine les retire.',
            '**Commandes d’administration** (clic droit dans l’arborescence, selon la base) : activer ou désactiver un déclencheur, tous ceux d’une table (son menu ou son sous-dossier Déclencheurs) ou tous ceux du dossier Déclencheurs du schéma (PostgreSQL, SQL Server, Oracle) ; activer ou désactiver une contrainte ou une clé étrangère, une à une ou toutes celles d’une table (Oracle, SQL Server, qui revérifie les lignes en les réactivant) ; reconstruire un index ou ceux d’une table ; recalculer les statistiques d’une table ; rafraîchir une vue matérialisée ou toutes celles du schéma (PostgreSQL, Oracle). Le script s’affiche avant d’être exécuté dans la session de l’onglet, garde-fous de la connexion compris, puis l’arborescence se relit. Oracle : « Recompiler les objets invalides » sur le schéma ou sur un dossier (Packages, Types, Déclencheurs…).',
          ],
        },
      ],
    },
    checkup: {
      title: 'Bilan de santé',
      summary: 'Les points faibles d’un schéma, avec leur correction à relire.',
      keywords:
        'bilan santé runbook remédiation surveiller périodique planifié chaque jour alerte historique depuis dernière fois comparer évolution nouveau résolu aggravé corriger correction ia expliquer plan action audit wraparound bouclage slot réplication vacuum pg_hba trust sauvegarde backup tablespace rman archivelog droits  dba administration optimisation index redondant doublon clé étrangère sans index clé primaire contrôle diagnostic rapport',
      blocks: [
        {
          type: 'p',
          text: 'Menu du schéma › « **Bilan de santé…** » : une feuille de l’onglet passe la structure du schéma en revue et liste les **constats** de chaque contrôle, du plus grave au moins grave. Le bilan ne modifie rien de lui-même : chaque correction est proposée, à relire ou à appliquer après confirmation.',
        },
        {
          type: 'list',
          items: [
            '**Clés étrangères sans index** : sans index qui commence par ses colonnes, chaque suppression ou modification dans la table parente parcourt toute la table enfant (et verrouille plus que nécessaire sous Oracle et SQL Server) ; CREATE INDEX proposé.',
            '**Index redondants** : doublon d’un autre index, début d’un index plus long, ou seule colonne de la clé primaire ; DROP INDEX proposé, jamais pour un index unique ou de contrainte.',
            '**Tables sans clé primaire**, en information si un index unique sur des colonnes obligatoires peut en tenir lieu.',
          ],
        },
        {
          type: 'p',
          text: 'Sous **PostgreSQL**, **SQL Server**, **Oracle**, **MySQL** et **MariaDB**, le bilan lit aussi la configuration et les vues d’administration, sur une session à part (la transaction de la feuille n’est jamais touchée), en même temps que la structure ; les résultats s’affichent à mesure :',
        },
        {
          type: 'list',
          items: [
            '**PostgreSQL** : paramètres risqués (autovacuum, fsync…), **bouclage des identifiants de transaction**, **slots de réplication inactifs** et le journal qu’ils retiennent, lignes `trust` de pg_hba.conf, lignes mortes, index jamais lus, pg_stat_statements absent.',
            '**SQL Server** : options du serveur (mémoire, parallélisme), options des bases (AUTO_SHRINK, AUTO_CLOSE, PAGE_VERIFY, statistiques), sauvegardes complètes et du journal d’après msdb, croissance des fichiers en pourcentage, compte sa actif, index jamais lus.',
            '**Oracle** : journal non archivé, tablespaces presque pleins, limites de processus et de sessions, mots de passe d’installation, index inutilisables, tâches planifiées en échec, sauvegardes RMAN — uniquement V$ et le dictionnaire, jamais les vues des packs payants (AWR, ASH).',
            '**MySQL / MariaDB** : paramètres (cache InnoDB resté à 128 Mo, journal des requêtes lentes coupé, journal InnoDB non écrit à chaque validation, connexions proches de max_connections), journal binaire coupé ou jamais purgé, comptes à risque (root ouvert à d’autres machines, comptes anonymes, comptes sans mot de passe), **réplication** arrêtée ou en retard sur un réplica. Une connexion « MySQL » vers un serveur MariaDB est reconnue à sa version.',
          ],
        },
        {
          type: 'p',
          text: 'Les mêmes bases ont aussi leur **charge** : les **requêtes les plus coûteuses** (une requête qui prend au moins 20 % du temps ; « Script » ouvre son plan réel ou en cache ; MySQL et MariaDB : d’après performance_schema, coupé par défaut sur MariaDB, son texte sous EXPLAIN) et, sauf MySQL et MariaDB, les **attentes dominantes**, regroupées par famille (verrous, disque, validations, parallélisme, processeur, réseau…), chacune avec la cause habituelle.',
        },
        {
          type: 'tip',
          text: 'Oracle : l’historique des sessions actives (ASH) et AWR font partie du **Diagnostics Pack**, payant. Le bilan ne les lit jamais, sauf si la connexion le déclare sous licence (fenêtre de connexion › Sécurité) : il lit alors la dernière heure de l’ASH. Sinon, il s’en tient aux vues V$ cumulées depuis le démarrage.',
        },
        {
          type: 'p',
          text: 'Un contrôle qui demande un droit que le compte n’a pas (superutilisateur, VIEW SERVER STATE, SELECT_CATALOG_ROLE…), ou une version plus récente, est marqué « **Non vérifié** » avec la raison : ce n’est pas une erreur. « **Arrêter** » interrompt la lecture en cours.',
        },
        {
          type: 'p',
          text: '« **Corriger** » applique les corrections les plus sûres d’un clic : création de l’index d’une clé étrangère, suppression d’un index redondant, VACUUM d’une table, paramètres relus sans redémarrage, options des bases et croissance des fichiers SQL Server, reconstruction d’un index inutilisable Oracle, journal des requêtes lentes de MySQL et MariaDB. Le script est affiché et confirmé (garde-fous de la connexion compris : lecture seule, production), exécuté sur une connexion à part, chaque instruction validée aussitôt, puis le contrôle est relancé : le constat disparaît, ou le bilan dit qu’il est encore signalé. « **Corriger les N** » fait de même pour tout un contrôle.',
        },
        {
          type: 'tip',
          text: 'Ce qui demande un redémarrage (SPFILE, shared_preload_libraries), touche à la sécurité (compte sa, comptes verrouillés ou supprimés) ou se décide en connaissant la base (index jamais lus, slot de réplication, VACUUM de toute la base) reste un script à relire.',
        },
        {
          type: 'p',
          text: 'Avec les aides IA activées : « **Expliquer** » sur un constat demande au modèle ce qu’il veut dire pour cette base, comment le corriger sur cette version (redémarrage, verrous, fenêtre de maintenance) et comment le vérifier ; « **Plan d’action IA** » résume le bilan en cinq actions au plus, de la plus urgente à la moins urgente, chacune avec son script à relire. Les réponses arrivent dans le panneau « Assistant IA ». Partent les constats, leurs scripts et la structure des tables concernées, jamais de données : les valeurs des requêtes coûteuses sont remplacées par `?`. Les règles détectent, l’IA ne fait qu’expliquer et ordonner.',
        },
        {
          type: 'p',
          text: 'Chaque bilan est gardé (30 par schéma, avec la connexion et dans l’environnement transféré ; sans le texte des erreurs, les valeurs des requêtes remplacées par `?`) et comparé au précédent : « **Depuis le bilan du …** » donne les constats nouveaux, résolus, aggravés et améliorés, chaque constat porte sa marque (« Nouveau », « Aggravé »… ; « Évolué » quand une valeur a changé, l’ancienne en infobulle) et les constats résolus se listent en bas. La liste choisit un bilan plus ancien (la semaine dernière, avant une mise en production) ; la corbeille l’oublie. Un constat corrigé par « Corriger » met à jour le bilan enregistré. Le rapport Markdown et le plan d’action IA tiennent compte de la comparaison.',
        },
        {
          type: 'p',
          text: '« **Surveiller** » relance le bilan à intervalle régulier (toutes les heures, tous les jours, toutes les semaines…) depuis le panneau [Surveillance](#watches), sur une connexion à part et en lecture seule ; chaque bilan relancé est gardé dans l’historique comme un bilan ouvert à la main. Une alerte part quand des constats nouveaux ou aggravés apparaissent depuis le bilan précédent, à partir de la gravité choisie (critiques seulement, critiques et avertissements, ou tous) ; les constats ignorés ne comptent pas. Le bouton devient « Surveillé » ; un clic modifie la surveillance.',
        },
        {
          type: 'p',
          text: '« **Runbook** » ouvre un runbook de remédiation dans une nouvelle feuille : pour chaque contrôle en défaut, du plus grave au moins grave, son explication et ses constats (marqués « Nouveau », « Aggravé »… depuis le bilan précédent), **Vérifier** (la requête du contrôle, quand il en a une), **Corriger** (les scripts des constats, à relire) et **Contrôler**. Les constats ignorés n’y figurent pas. Rien n’est exécuté d’office : les cellules se déroulent une à une dans la session de l’onglet, garde-fous compris, et le runbook s’enregistre en .md pour être rejoué ou partagé.',
        },
        {
          type: 'p',
          text: '« **Script** » ouvre la correction d’un constat dans une nouvelle feuille, « **Tous les scripts** » celles d’un contrôle : à relire, puis à exécuter vous-même. « **Ignorer** » écarte un constat pour cette connexion, avec un motif facultatif ; il se rétablit depuis « Constats ignorés ». Le rapport se copie ou s’enregistre en **Markdown** (constats, scripts, constats ignorés et leurs motifs).',
        },
        {
          type: 'tip',
          text: 'Avant de supprimer un index signalé redondant, vérifiez qu’aucune requête ne le nomme dans une indication d’optimisation ; sous SQL Server, comparez aussi les colonnes incluses.',
        },
      ],
    },
    diagnosis: {
      title: 'Diagnostic guidé',
      summary: 'Décrire un symptôme et laisser l’IA en chercher la cause, en lecture seule.',
      keywords:
        'diagnostic guidé agent ia lent lenteur ralentissement depuis bloqué verrous blocage attente cause symptôme enquête sessions activité stockage plein tâche échec production accord lecture seule catalogue dba',
      blocks: [
        {
          type: 'p',
          text: 'Menu du schéma › « **Diagnostic guidé…** » (aussi dans la palette de commandes et dans la feuille du [bilan de santé](#checkup), avec les aides IA activées) : décrivez ce que vous constatez — « la base est lente depuis 10 h », « des requêtes restent bloquées » — puis « **Diagnostiquer** ». PostgreSQL, SQL Server, Oracle, MySQL et MariaDB.',
        },
        {
          type: 'list',
          items: [
            'L’IA choisit, étape par étape, des **lectures** dans un catalogue fermé : sessions en cours (attentes, blocages, requêtes les plus longues), activité des dernières minutes (lue par le centre d’activité tant qu’il était ouvert), contrôles du bilan de santé de la base (requêtes coûteuses, attentes dominantes…), contrôles de structure, paramètres modifiés, stockage, tâches planifiées.',
            'Datanuki les exécute en **lecture seule**, sur une session à part, et lui rend leurs résultats ; chaque étape montre ce que l’IA veut vérifier, les lectures et leur résultat. Déplier une lecture montre ses constats et le texte exact **envoyé à l’IA**.',
            'Au plus quatre étapes, puis le **diagnostic** : la cause la plus probable, ce qui l’appuie, quoi faire (scripts à relire, « Insérer » les ouvre dans une nouvelle feuille) et ce qui n’a pas pu être vérifié. L’icône de copie le donne en Markdown, avec le symptôme et les lectures.',
          ],
        },
        {
          type: 'tip',
          text: 'L’IA n’exécute rien elle-même et n’écrit jamais de SQL exécuté : elle ne fait que nommer des lectures du catalogue, un nom inconnu n’est pas exécuté. Rien de ce qui part ne porte de données : mesures, réglages et noms d’objets, le texte des requêtes sans ses valeurs (remplacées par `?`), jamais le nom des comptes, des machines ni des programmes des sessions. La règle du poste `DATANUKI_AI` s’applique.',
        },
        {
          type: 'p',
          text: 'Sur une connexion de **production**, chaque étape attend votre accord : « **Lire** » exécute les lectures demandées, « **Conclure sans lire** » demande le diagnostic à partir de ce qui a déjà été lu. « **Arrêter** » interrompt le diagnostic à tout moment.',
        },
        {
          type: 'tip',
          text: 'Les requêtes coûteuses et les attentes du serveur sont en général cumulées depuis son démarrage, et les sessions ne montrent que l’instant présent : lancez le diagnostic pendant le ralentissement, centre d’activité ouvert depuis quelques minutes, pour qu’il voie le problème.',
        },
      ],
    },
    admin: {
      title: 'Administration du serveur',
      summary: 'Paramètres du serveur, utilisateurs et rôles, tâches planifiées, stockage.',
      keywords:
        'administration dba paramètres configuration alter system scope spfile sp_configure reconfigure set persist pg_settings postgresql.auto.conf redémarrage utilisateurs comptes connexions login rôles droits accorder révoquer verrouiller déverrouiller mot de passe expirer scram superutilisateur tâches planifiées jobs pg_cron agent sql server dbms_scheduler événements event_scheduler lancer arrêter historique stockage tablespace fichiers de données datafile tempfile groupe de fichiers filegroup autoextend agrandir taille maximum',
      blocks: [
        {
          type: 'p',
          text: 'Menu du schéma › « **Administration…** » (aussi dans la palette de commandes et dans l’Activité des bases) : une feuille de l’onglet pour PostgreSQL, SQL Server, Oracle, MySQL et MariaDB. Chaque modification montre son script avant d’être exécutée sur une session à part, validée aussitôt ; « Script » l’ouvre plutôt dans une nouvelle feuille.',
        },
        {
          type: 'list',
          items: [
            '**Paramètres** : la liste du serveur, filtrée par nom, valeur ou description, par catégorie (PostgreSQL), ou réduite aux paramètres **modifiés** ou **en attente** d’un redémarrage. Le détail donne la valeur en vigueur, la valeur par défaut et les bornes ; la nouvelle valeur passe par ALTER SYSTEM (PostgreSQL, puis rechargement ; Oracle, avec sa portée : mémoire, SPFILE ou les deux), sp_configure et RECONFIGURE ou les configurations de la base (SQL Server), SET PERSIST ou SET GLOBAL (MySQL, MariaDB).',
            '**Utilisateurs et rôles** : comptes et rôles, ceux du système masqués par défaut ; rôles accordés et membres d’un rôle, accordés ou retirés d’un clic ; verrouiller ou déverrouiller, changer le mot de passe, le faire expirer, supprimer ; attributs d’un rôle PostgreSQL (connexion, superutilisateur…). SQL Server : connexions du serveur et utilisateurs de la base courante.',
            '**Nouvel utilisateur** ou **rôle** : nom, mot de passe, rôles accordés tout de suite. Le mot de passe n’apparaît jamais en clair dans le script affiché, l’historique ni les erreurs ; PostgreSQL le reçoit sous forme d’empreinte SCRAM-SHA-256.',
            '**Tâches planifiées** : tâches de pg_cron, de SQL Server Agent, de DBMS_SCHEDULER ou événements de MySQL / MariaDB, avec leur planification, leur prochaine et leur dernière exécution, le message du dernier échec et l’historique des exécutions ; filtres « en échec », « en cours », « désactivées », tâches du système masquées par défaut. Lancer maintenant et arrêter (SQL Server, Oracle), activer, désactiver, supprimer ; « Nouvelle tâche… » ouvre un modèle dans une feuille. Un planificateur arrêté (Agent, job_queue_processes, event_scheduler) ou pg_cron absent de la base est signalé ; sous MySQL et MariaDB, « Mettre en marche » relance le planificateur d’événements.',
            '**Stockage** : tablespaces et fichiers de données d’Oracle (place occupée par rapport au maximum que les fichiers peuvent atteindre), groupes de fichiers et journal de la base courante de SQL Server, tablespaces et bases de PostgreSQL, schémas et tables de MySQL / MariaDB ; barre orange à 85 %, rouge à 95 %. Oracle et SQL Server : agrandir un fichier, changer sa croissance automatique et son maximum, ajouter un fichier (chemin proposé à côté du premier) ; « Nouveau tablespace… » ouvre un modèle.',
          ],
        },
        {
          type: 'tip',
          text: 'Les droits demandés dépendent de la base (superutilisateur ou pg_read_all_settings pour PostgreSQL, ALTER SETTINGS pour SQL Server, ALTER SYSTEM et SELECT_CATALOG_ROLE pour Oracle…) : un écran refusé le rappelle.',
        },
      ],
    },
    notifications: {
      title: 'Écouteur de notifications',
      summary: 'Recevoir les notifications « push » de la base, et en envoyer pour essayer.',
      keywords:
        'notifications push listen notify dbms_alert dbms_pipe advanced queuing aq cqn dcn change notification service broker file écoute alerte tube',
      blocks: [
        {
          type: 'p',
          text: 'Le panneau **Écouteur** (menu des panneaux) écoute à la demande les notifications envoyées par la base, sur une connexion à part : la feuille reste libre et sa transaction n’est pas touchée. L’écoute s’arrête par « Arrêter », à la fermeture de la session ou de l’onglet, et ne reprend jamais d’elle-même.',
        },
        {
          type: 'table',
          head: ['Base', 'Mécanisme', 'Sources'],
          rows: [
            ['PostgreSQL', '`LISTEN` / `NOTIFY` (`pg_notify`)', 'Canaux (la casse compte)'],
            ['Oracle', 'Alertes `DBMS_ALERT` (reçues à la validation)', 'Noms d’alertes'],
            ['Oracle', 'Tubes `DBMS_PIPE`', 'Noms de tubes'],
            [
              'Oracle',
              'Files Advanced Queuing (charge RAW ou objet)',
              'Une file ; abonné, parcours sans retirer',
            ],
            [
              'Oracle',
              'Changements CQN / DCN (ROWID des lignes touchées)',
              'Requêtes enregistrées',
            ],
            ['SQL Server', 'Files Service Broker (`RECEIVE`)', 'Une file'],
          ],
        },
        {
          type: 'list',
          items: [
            '**Essai** : « Envoyer » publie une notification à la première source (validée aussitôt, par une connexion à part) ; « Script dans la feuille » insère un script d’envoi à exécuter ou à adapter (toujours là, et seul possible pour Service Broker et CQN).',
            '**Reçues** : les plus récentes en haut, à la milliseconde, avec l’expéditeur, le type de message ou l’opération et la ligne ; un clic déplie le contenu (JSON indenté). « Copier tout » donne une ligne par notification.',
            'Panneau fermé pendant l’écoute : son onglet compte les notifications pas encore vues.',
          ],
        },
        {
          type: 'tip',
          text: 'Droits Oracle : EXECUTE sur DBMS_ALERT, DBMS_PIPE ou DBMS_AQ, et CHANGE NOTIFICATION pour CQN. Avec Oracle 19.4 et plus, l’abonnement CQN est demandé par le poste : aucun port à ouvrir ; sinon le serveur doit pouvoir rappeler le poste. Lire une file (AQ en mode normal, Service Broker) en retire les messages. MySQL, MariaDB, SQLite et DuckDB n’ont pas de mécanisme équivalent.',
        },
      ],
    },
    unitTests: {
      title: 'Tests unitaires (utPLSQL)',
      summary: 'Exécuter les tests PL/SQL d’un schéma Oracle et lire leurs résultats.',
      keywords:
        'utplsql tests unitaires suite test expect annotation package oracle plsql échec erreur',
      blocks: [
        {
          type: 'p',
          text: 'Le panneau **Tests** (menu des panneaux) liste les suites **utPLSQL** (v3, ou les packages de tests de la v2) du schéma courant : packages annotés `--%suite`, leurs contextes et leurs tests (`--%test`), rangés selon `--%suitepath`. utPLSQL doit être installé dans la base (dans son propre schéma, comme UT3, s’il le faut) et accessible à ce compte ; s’il ne l’est pas, le panneau dit pourquoi : pas installé dans cette base (avec le compte et le conteneur vérifiés : sous Oracle 12c et suivants, il s’installe dans la base pluggable, pas dans la racine), ou installé sans droit EXECUTE pour ce compte. Aucune connexion en SYS n’est nécessaire pour lancer les tests. Les tables `UT_TEST`, `UT_TEST_IMPL`… sont celles des tests unitaires de SQL Developer, un autre outil. **utPLSQL v2** : packages `UT_…` avec `UT_SETUP` et `UT_TEARDOWN`, exécutés par `utplsql.run`, résultats lus dans la sortie DBMS_OUTPUT.',
        },
        {
          type: 'list',
          items: [
            '**Exécuter** lance tous les tests du schéma ; le bouton ▷ d’une ligne (ou son menu) lance une suite, un contexte ou un seul test. « Arrêter » interrompt l’exécution.',
            'Chaque test est **réussi**, **en échec** (expectation non satisfaite), **en erreur** (exception) ou **désactivé** (`--%disabled`), avec sa durée ; le résumé compte l’exécution.',
            'Un clic sur un test affiche son détail : expectations en échec (message et ligne de l’appel), pile d’erreur ORA, sortie `DBMS_OUTPUT`, avertissements.',
            'Double-clic (ou « Ouvrir le code ») : le package s’ouvre dans une feuille, curseur sur la procédure du test.',
            '**Depuis un package** : menu de l’arborescence › « Exécuter ses tests (utPLSQL) », ou bouton de la barre d’une feuille qui montre son code : le package s’il est une suite, sinon ses packages de tests (`TEST_NOM`, `UT_NOM`…).',
            '**Relancer les échecs** rejoue les seuls tests en échec ou en erreur ; la liste des **tags** (`--%tags`) réduit l’arbre et les exécutions aux tests d’un tag ; le bouton d’export enregistre la dernière exécution en **JUnit XML**.',
          ],
        },
        {
          type: 'p',
          text: '**Préparer les tests…** (panneau Tests, quand utPLSQL manque ou qu’un schéma n’a pas de suite, et bouton ✨ de sa barre) prépare une base de développement en une fois, avec un compte d’administration (SYS AS SYSDBA, ou une nouvelle connexion SYS vérifiée avant d’être enregistrée) : utPLSQL **téléchargé** (dernière version publiée, somme SHA-256 vérifiée) ou pris dans une **archive .zip ou un dossier du poste** (environnement fermé), installé par le script officiel `install_headless.sql` dans son propre schéma (UT3, sans déclencheur DDL, mot de passe aléatoire puis compte verrouillé) ; puis un **schéma de tests dédié** (`APP_TESTS`) qui reçoit les droits sur les tables, vues, séquences, packages, procédures, fonctions et types de l’application, avec leurs synonymes, et dont la connexion est enregistrée (mot de passe au trousseau). Les packages de tests vivent ainsi hors du schéma de l’application : une base sans utPLSQL ne reçoit jamais d’objet de tests invalide au déploiement. Les scripts s’exécutent dans un onglet du compte d’administration, suivis dans sa console, sans qu’aucun mot de passe n’y apparaisse ; relancer l’assistant donne les droits sur les objets ajoutés depuis.',
        },
        {
          type: 'tip',
          text: 'Les tests tournent par `ut.run` dans une transaction autonome annulée à la fin (sur une connexion de plus si la feuille est occupée) : les modifications en attente dans la feuille ne sont ni validées ni vues par les tests. Changer de schéma dans la barre de la feuille relit les suites.',
        },
      ],
    },
    salesforce: {
      title: 'Salesforce',
      summary: 'Lire une organisation Salesforce en SOQL, en lecture seule.',
      keywords: 'salesforce soql oauth api query plan sobject',
      blocks: [
        {
          type: 'p',
          text: 'Datanuki lit une organisation Salesforce par son API REST : objets et champs dans l’arborescence, requêtes **SOQL** dans les feuilles (coloration propre), résultats dans la grille. Seules les instructions `SELECT` sont acceptées.',
        },
        {
          type: 'list',
          items: [
            'Connexion par une application connectée de l’organisation et une autorisation dans le navigateur (OAuth « device ») ; le jeton reste au trousseau.',
            'Pas de `SELECT *` : `SELECT FIELDS(ALL) FROM Account LIMIT 200`, ou la liste des champs.',
            '{key:explain} affiche le **Query Plan** : plans envisagés, plan retenu, requêtes non sélectives signalées.',
          ],
        },
      ],
    },
    ai: {
      title: 'Aides IA',
      summary: 'Écrire, expliquer et optimiser des requêtes avec un modèle d’IA (facultatif).',
      keywords:
        'ia intelligence artificielle claude copilot gemini chatgpt local assistant optimiser expliquer modéliser modèle tables schéma',
      blocks: [
        {
          type: 'p',
          text: 'Les aides IA sont **désactivées par défaut** (Réglages › IA). Une fois activées : écrire une requête d’après une demande ({key:aiWrite}), expliquer une erreur, une requête ou un plan, aider à optimiser, documenter une base, travailler sur un modèle EDMX.',
        },
        {
          type: 'list',
          items: [
            'Fournisseurs : Claude, GitHub Copilot, Gemini, ChatGPT, un service compatible OpenAI ou un modèle local ; clés au trousseau.',
            'Par défaut, seule la **structure** est envoyée (tables, colonnes, clés, index, commentaires), **jamais les données**.',
            '**Échantillon de données** (Réglages › IA : Jamais, Au choix ou Toujours) : la case « Joindre un échantillon de données » d’« Écrire avec l’IA » et de la discussion envoie les premières lignes (3 à 20) des tables citées par la demande ou liées, 5 tables au plus, pour que l’IA comprenne les valeurs (codes, formats) et écrive des filtres justes. Valeurs raccourcies, binaires omis, colonnes sensibles (mots de passe, jetons, IBAN, numéros de carte…) masquées. Un administrateur peut l’interdire sur un poste : variable `DATANUKI_AI=nodata` (combinable : `local,nodata`).',
            '**Discussion** (menu Aides IA › « Discuter avec l’IA… », ou vue « Discussion » du panneau **Assistant IA**) : posez librement vos questions sur les bases de données — une erreur vue dans une application (collez le message exact), une requête lente, un choix de conception. L’IA se souvient des échanges de la discussion ; « Joindre l’instruction sous le curseur » la lui montre ; « Nouvelle discussion » repart de zéro.',
            '**Discussions gardées** : chaque discussion reste dans l’historique de la connexion ; le bouton **Discussions** les liste (recherche dans les questions et réponses), en rouvre une pour la relire ou la poursuivre, même depuis une autre feuille, ou la supprime. Une feuille rouvre sa dernière discussion, même après un redémarrage.',
            'Les réponses sont gardées par connexion dans le panneau **Assistant IA** (« Cette feuille » / « Discussion » / « Historique »).',
          ],
        },
        { type: 'h', text: 'Modéliser une base' },
        {
          type: 'p',
          text: 'Menu du schéma › « **Modéliser avec l’IA…** » (aussi dans la palette de commandes, et à la création d’une base) : décrivez ce que la base doit retenir, ou ce qui doit changer. L’IA propose des changements — tables, colonnes, clés étrangères, index, contraintes, renommages, suppressions — ; elle n’écrit pas de SQL et n’exécute rien.',
        },
        {
          type: 'list',
          items: [
            '**Choisir** : chaque changement se coche ou s’écarte ; ce que la base refuserait est barré d’avance avec sa raison, et ce qui efface ou convertit des données est signalé.',
            '**Aperçu** : le diagramme du schéma obtenu, avec ce qui est nouveau, modifié ou supprimé ; **Script** : les instructions écrites par Datanuki pour votre base.',
            '**Appliquer à la base** : le script est montré une dernière fois. PostgreSQL, SQL Server, SQLite et DuckDB l’exécutent dans une seule transaction (tout passe, ou rien ne change) ; Oracle, MySQL et MariaDB valident chaque instruction aussitôt. « Ouvrir le script » le met dans une feuille, pour le relire ou le garder.',
            '**Affiner** : une nouvelle demande part du modèle obtenu, changements cochés compris.',
            'Seule la structure du schéma est envoyée : ni données, ni valeurs par défaut, ni conditions des contraintes.',
          ],
        },
      ],
    },
    transfer: {
      title: 'Transfert de l’environnement',
      summary: 'Emporter ses connexions et réglages sur une autre machine.',
      keywords: 'export import sauvegarde migration machine chiffré mot de passe',
      blocks: [
        {
          type: 'p',
          text: 'Réglages › **Transfert** : connexions, feuilles enregistrées, snippets, diagrammes, historique de l’assistant IA et réglages dans un fichier `.datanuki` **chiffré par un mot de passe**. Les mots de passe des connexions ne sont inclus que si vous le demandez, et retournent au trousseau à l’import.',
        },
        {
          type: 'tip',
          text: 'Le contenu du fichier est affiché avant l’import : ajouts, ou remplacements à identifiant égal.',
        },
      ],
    },
  },
  releases: {
    installed: 'Installée',
    isNew: 'Nouveau',
    note: '',
    empty: 'Aucune note de version pour le moment.',
    untranslated: 'Pas encore traduite : texte d’origine en anglais.',
    sections: {
      '✨': 'Nouveautés',
      '🐛': 'Corrections',
      '⚡': 'Performances',
      '♻️': 'Refonte du code',
      '📚': 'Documentation',
      '📦': 'Build et dépendances',
    },
  },
  tour: {
    title: 'Visite guidée',
    step: 'Étape {current} sur {total}',
    previous: 'Précédent',
    next: 'Suivant',
    skip: 'Passer',
    finish: 'C’est parti',
    steps: [
      {
        icon: 'welcome',
        title: 'Bienvenue dans Datanuki',
        text: 'Un client de bases de données rapide, pour SQL Server, PostgreSQL, Oracle, MySQL, MariaDB, SQLite, DuckDB et Salesforce. Voici l’essentiel en quelques étapes.',
      },
      {
        icon: 'connection',
        title: 'Vos connexions',
        text: 'Tout part de l’accueil : créez une connexion, ou reprenez celles de vos outils actuels.',
        points: [
          'Mots de passe rangés dans le trousseau du système.',
          'Dossiers, étiquettes et couleurs pour s’y retrouver.',
        ],
        actions: [
          { action: 'newConnection', label: 'Nouvelle connexion' },
          { action: 'importConnections', label: 'Importer des connexions' },
        ],
      },
      {
        icon: 'editor',
        title: 'L’éditeur SQL',
        text: '{key:run} exécute l’instruction sous le curseur, {key:runScript} tout le script.',
        points: [
          'Auto-complétion selon la clause, conditions des JOIN proposées.',
          '{key:mod} + clic sur un nom : aller à sa définition.',
        ],
      },
      {
        icon: 'results',
        title: 'Les résultats',
        text: 'Une grille rapide, à trier, filtrer, exporter ou modifier.',
        points: [
          'Sections, formules en pied de grille, mise en forme conditionnelle.',
          'Graphique, carte, et comparaison de deux résultats.',
        ],
      },
      {
        icon: 'panels',
        title: 'Votre disposition',
        text: 'Glissez l’onglet d’un panneau pour l’ancrer où vous voulez : à gauche, à droite, sous l’éditeur ou tout en bas.',
      },
      {
        icon: 'ai',
        title: 'Aides IA, si vous le souhaitez',
        text: 'Désactivées par défaut. Activées dans les réglages, elles écrivent, expliquent et optimisent vos requêtes, sans jamais voir vos données.',
      },
      {
        icon: 'done',
        title: 'À vous de jouer',
        text: 'L’aide reste à portée de main avec {key:help}.',
        actions: [
          { action: 'help', label: 'Ouvrir l’aide' },
          { action: 'releases', label: 'Voir les nouveautés' },
        ],
      },
    ],
  },
};
