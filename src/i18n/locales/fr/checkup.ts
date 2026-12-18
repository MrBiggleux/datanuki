export const checkup = {
  menu: 'Bilan de santé…',
  title: 'Bilan de santé de {schema}',
  sheetTitle: 'Bilan de {schema}',
  oracleNoPack:
    'Oracle : Diagnostics Pack non déclaré sous licence (réglage de la connexion), seules les vues V$ cumulées depuis le démarrage sont lues.',
  oraclePack:
    'Oracle : Diagnostics Pack déclaré sous licence, la charge est lue dans l’historique des sessions actives (ASH) de la dernière heure.',
  hint: 'Le bilan ne modifie rien de lui-même : chaque correction s’ouvre dans une feuille à relire, et les plus sûres s’appliquent aussi par « Corriger », après confirmation.',
  reading: 'Lecture de la structure : {step}…',
  waiting: 'En attente de la connexion…',
  allPassed: 'Les contrôles de {schema} n’ont rien relevé.',
  failed: 'Contrôle impossible :',
  passed: 'Aucun constat.',
  noFindings: 'Aucun constat',
  passedCount: 'Contrôles sans constat : {passed} sur {total}',
  unavailable: 'Non vérifié.',
  notChecked: 'Non vérifié',
  unavailableCount: { one: '{count} non vérifié', other: '{count} non vérifiés' },
  minVersion: 'Demande la version {version} ou plus récente.',
  transactionOpen:
    'Une transaction est ouverte dans l’onglet et le bilan n’a pas pu ouvrir sa propre session : valider ou annuler, puis relancer.',
  at: 'Lu à {time} en {elapsed} s',
  rerun: 'Relancer',
  cancel: 'Arrêter',
  cancelled: 'Bilan arrêté.',
  copy: 'Copier en Markdown',
  copied: 'Rapport copié',
  export: 'Enregistrer en Markdown…',
  fileName: '{schema}-bilan-de-sante',
  exported: 'Rapport enregistré',
  openScript: 'Script',
  openScripts: 'Tous les scripts',
  scriptNote: 'Corrections proposées par le bilan de santé : à relire avant de les exécuter.',
  scriptTitle: 'Bilan : {check}',
  ignore: 'Ignorer',
  ignoreTitle: 'Ignorer ce constat',
  ignoreReason: 'Motif (facultatif), gardé avec la connexion',
  restore: 'Rétablir',
  ai: {
    explain: 'Expliquer',
    explainHint:
      'Expliquer ce constat avec l’IA : risque, correction pour cette version, vérification',
    summary: 'Plan d’action IA',
    summaryHint:
      'Résumer le bilan avec l’IA : les cinq actions à mener, dans l’ordre, chacune avec son script à relire',
    summaryTitle: 'Plan d’action du bilan de {schema}',
    note: 'Envoyés au modèle : les constats, leurs scripts et la structure des tables concernées, jamais de données (les valeurs des requêtes sont remplacées par ?).',
  },
  since: {
    title: 'Depuis le bilan du {date} :',
    compare: 'Depuis le bilan du',
    findings: { one: '{count} constat', other: '{count} constats' },
    compareWith: 'Comparer avec un bilan précédent de ce schéma',
    added: { one: '{count} nouveau', other: '{count} nouveaux' },
    resolved: { one: '{count} résolu', other: '{count} résolus' },
    worse: { one: '{count} aggravé', other: '{count} aggravés' },
    better: { one: '{count} amélioré', other: '{count} améliorés' },
    unchanged: 'aucun changement',
    notCompared: 'aucun contrôle lu les deux fois, rien à comparer',
    delete: 'Oublier ce bilan',
    deleteHint: 'Retirer ce bilan précédent de l’historique du schéma',
    resolvedCount: {
      one: '{count} constat résolu depuis le {date}',
      other: '{count} constats résolus depuis le {date}',
    },
    marks: {
      added: 'Nouveau',
      worse: 'Aggravé',
      better: 'Amélioré',
      changed: 'Évolué',
    },
    addedHint: 'Absent du bilan du {date}',
    before: 'Au bilan du {date} : {text}',
  },
  runbook: {
    button: 'Runbook',
    hint: 'Ouvrir un runbook de remédiation : pour chaque contrôle en défaut, du plus grave au moins grave, sa vérification, ses corrections à relire et son contrôle',
    title: 'Remédiation : {schema}',
    intro:
      'Runbook généré par le bilan de santé. Chaque étape vérifie les constats d’un contrôle (sa requête, quand il en a une), propose leurs corrections à relire avant de les exécuter, puis demande de contrôler le résultat. Les cellules s’exécutent dans la session de l’onglet, garde-fous et transaction compris : en validation manuelle, validez vous-même.',
    transaction:
      'Certaines corrections (VACUUM, ALTER DATABASE, sp_configure, ALTER SYSTEM…) refusent une transaction ouverte : validez avant de les exécuter, ou passez l’onglet en validation automatique. Ce qui demande un redémarrage ne prend effet qu’après.',
    check: 'Vérifier',
    checkHint: 'La requête du contrôle : ses lignes sont les constats d’aujourd’hui.',
    fix: 'Corriger',
    partial: 'Les constats sans script sont à traiter à la main.',
    manual: 'Pas de script de correction : à traiter à la main, d’après le constat.',
    control: 'Contrôler',
    controlQuery: 'Exécutez de nouveau « Vérifier » : les constats corrigés n’y apparaissent plus.',
    controlStructure:
      'Ce contrôle lit la structure du schéma : relancez le bilan de santé, les constats corrigés n’y apparaissent plus.',
    end: 'Pour finir, relancez le bilan de santé : il compare le résultat à ce bilan et donne les constats résolus.',
  },
  fix: {
    button: 'Corriger',
    all: { one: 'Corriger', other: 'Corriger les {count}' },
    tooltip: 'Appliquer la correction après confirmation, puis relancer le contrôle',
    title: 'Corriger : {check}',
    confirm: {
      one: 'Cette instruction sera exécutée sur une connexion à part et validée aussitôt, puis le contrôle sera relancé.',
      other:
        'Ces {count} instructions seront exécutées une à une sur une connexion à part, chacune validée aussitôt (arrêt à la première erreur), puis le contrôle sera relancé.',
    },
    run: 'Exécuter',
    running: 'Correction…',
    failed: '{check} : l’instruction {index} sur {count} a échoué',
    done: {
      one: 'Constat corrigé : le contrôle relancé ne le signale plus.',
      other: '{count} constats corrigés : le contrôle relancé ne les signale plus.',
    },
    still: {
      one: 'Le contrôle relancé signale encore ce constat.',
      other: 'Le contrôle relancé signale encore {count} constats.',
    },
    transactionOpen:
      'Une transaction est ouverte dans l’onglet et la correction n’a pas pu ouvrir sa propre session : valider ou annuler, puis réessayer.',
    commitPending:
      'Correction exécutée dans la session de l’onglet : valider pour la rendre définitive.',
  },
  categories: {
    configuration: 'Configuration',
    storage: 'Stockage',
    backup: 'Sauvegardes et tâches planifiées',
    security: 'Sécurité',
    performance: 'Performances',
    structure: 'Structure',
  },
  severity: { critical: 'Critique', warning: 'Avertissement', info: 'Information' },
  counts: {
    critical: { one: '{count} critique', other: '{count} critiques' },
    warning: { one: '{count} avertissement', other: '{count} avertissements' },
    info: { one: '{count} information', other: '{count} informations' },
  },
  ignored: {
    title: 'Constats ignorés',
    count: { one: '{count} constat ignoré', other: '{count} constats ignorés' },
  },
  checks: {
    pgTopSql: {
      title: 'Requêtes les plus coûteuses',
      why: 'D’après pg_stat_statements, depuis la remise à zéro de ses statistiques : une requête qui prend une grosse part du temps d’exécution est la première à optimiser. Le script ouvre son texte normalisé sous EXPLAIN : remplacer $1, $2… par des valeurs réelles avant de l’exécuter.',
      requires:
        'Demande l’extension pg_stat_statements dans cette base (voir « Statistiques des requêtes ») ; voir les requêtes des autres rôles demande pg_read_all_stats.',
      finding:
        'La requête {id} ({owner}) prend {percent} % du temps d’exécution : {elapsed} pour {executions} exécutions, {average} en moyenne — {excerpt}',
    },
    mssqlTopSql: {
      title: 'Requêtes les plus coûteuses',
      why: 'D’après les plans en cache (sys.dm_exec_query_stats), regroupés par forme de requête : une requête qui prend une grosse part du temps est la première à optimiser. Le script lit son plan en cache.',
      requires:
        'Lire les statistiques des requêtes demande le droit VIEW SERVER STATE (VIEW SERVER PERFORMANCE STATE depuis SQL Server 2022).',
      finding:
        'La requête {id} prend {percent} % du temps des plans en cache : {elapsed} pour {executions} exécutions, {average} en moyenne — {excerpt}',
    },
    mssqlTopWaits: {
      title: 'Attentes dominantes',
      why: 'Ce que les requêtes attendent depuis le démarrage du serveur (sys.dm_os_wait_stats, attentes des tâches de fond exclues) : la famille d’attentes qui domine dit où chercher. Pas de script : la correction dépend de la cause.',
      requires:
        'Lire les attentes du serveur demande le droit VIEW SERVER STATE (VIEW SERVER PERFORMANCE STATE depuis SQL Server 2022).',
      lock: 'Les verrous ({events}) représentent {percent} % du temps d’attente ({elapsed}) : des transactions longues ou des requêtes sans index bloquent les autres (voir le centre d’activité).',
      commit:
        'L’écriture du journal à la validation ({events}) représente {percent} % du temps d’attente ({elapsed}) : validations trop fréquentes (une par ligne) ou disque du journal lent.',
      io: 'Les lectures sur disque ({events}) représentent {percent} % du temps d’attente ({elapsed}) : mémoire trop petite pour les données lues, ou tables parcourues entièrement faute d’index.',
      parallelism:
        'Le parallélisme ({events}) représente {percent} % du temps d’attente ({elapsed}) : seuil de parallélisme et MAXDOP à revoir, ou requêtes au travail mal réparti.',
      cpu: 'L’attente du processeur ({events}) représente {percent} % du temps d’attente ({elapsed}) : le serveur manque de processeur ; commencer par les requêtes les plus coûteuses.',
      latch:
        'Les verrous de pages en mémoire ({events}) représentent {percent} % du temps d’attente ({elapsed}) : contention sur tempdb, ou insertions concentrées en fin d’index.',
      network:
        'L’envoi des résultats au client ({events}) représente {percent} % du temps d’attente ({elapsed}) : l’application lit ses résultats lentement, ou en demande trop.',
      memory:
        'L’attente de mémoire pour exécuter les requêtes ({events}) représente {percent} % du temps d’attente ({elapsed}) : tris et hachages gourmands, statistiques fausses ou mémoire insuffisante.',
      threads:
        'Le manque de threads de travail ({events}) représente {percent} % du temps d’attente ({elapsed}) : le serveur ne peut plus accepter de requêtes (blocages en chaîne, max worker threads).',
    },
    oraTopSql: {
      title: 'Requêtes les plus coûteuses',
      why: 'Sans le Diagnostics Pack, d’après V$SQLAREA (cumulé depuis le chargement des requêtes en mémoire) ; avec lui, d’après les sessions actives de la dernière heure. Une requête qui prend une grosse part du temps est la première à optimiser ; le script affiche son plan réel (DBMS_XPLAN.DISPLAY_CURSOR).',
      requires: 'Lire les vues V$ demande un droit sur le dictionnaire (SELECT_CATALOG_ROLE…).',
      finding:
        'La requête {id} ({owner}) prend {percent} % du temps des requêtes en mémoire : {elapsed} pour {executions} exécutions, {average} en moyenne — {excerpt}',
      ash: 'La requête {id} ({owner}) a occupé {percent} % du temps actif de la dernière heure (environ {elapsed}) — {excerpt}',
    },
    oraTopWaits: {
      title: 'Attentes dominantes',
      why: 'Ce que les sessions attendent : sans le Diagnostics Pack, depuis le démarrage de l’instance (V$SYSTEM_EVENT, attentes inactives exclues) ; avec lui, sur la dernière heure (sessions actives, processeur compris). La famille qui domine dit où chercher ; pas de script.',
      requires: 'Lire les vues V$ demande un droit sur le dictionnaire (SELECT_CATALOG_ROLE…).',
      io: 'Les lectures sur disque ({events}) représentent {percent} % du temps relevé ({elapsed}) : cache trop petit pour les données lues, ou tables parcourues entièrement faute d’index.',
      commit:
        'L’écriture du journal à la validation ({events}) représente {percent} % du temps relevé ({elapsed}) : validations trop fréquentes (une par ligne) ou disque du journal lent.',
      lock: 'Les attentes de l’application, surtout les verrous de lignes ({events}), représentent {percent} % du temps relevé ({elapsed}) : transactions laissées ouvertes ou mêmes lignes modifiées en même temps.',
      concurrency:
        'Les contentions internes ({events}) représentent {percent} % du temps relevé ({elapsed}) : analyses répétées (requêtes sans variables de liaison) ou blocs très demandés.',
      configuration:
        'Des attentes de configuration ({events}) représentent {percent} % du temps relevé ({elapsed}) : fichiers de journal trop petits, tampon du journal ou espace insuffisants.',
      network:
        'Le réseau ({events}) représente {percent} % du temps relevé ({elapsed}) : trop d’allers-retours avec le client (lignes lues une à une).',
      cpu: 'Le processeur ({events}) représente {percent} % du temps actif ({elapsed}) : commencer par les requêtes les plus coûteuses.',
    },
    mysqlTopSql: {
      title: 'Requêtes les plus coûteuses',
      why: 'D’après les empreintes de performance_schema (events_statements_summary_by_digest), cumulées depuis le démarrage du serveur : une requête qui prend une grosse part du temps est la première à optimiser. Le script ouvre son texte normalisé sous EXPLAIN : remplacer les ? par des valeurs réelles avant de l’exécuter.',
      requires:
        'Lire les statistiques des requêtes demande le droit SELECT sur performance_schema.',
      performanceSchemaOff:
        'performance_schema est coupé (c’est le réglage par défaut de MariaDB) : l’activer (performance_schema = ON dans la configuration) demande un redémarrage.',
      finding:
        'La requête {id} ({owner}) prend {percent} % du temps des requêtes : {elapsed} pour {executions} exécutions, {average} en moyenne — {excerpt}',
    },
    pgSettings: {
      title: 'Paramètres du serveur',
      why: 'Quelques paramètres mettent les données ou les performances en danger : sans autovacuum ni comptage des statistiques, les tables gonflent et le bouclage des identifiants de transaction approche ; sans fsync ni full_page_writes, une panne peut corrompre la base.',
      autovacuumOff:
        'Le paramètre {setting} est coupé : plus aucun nettoyage automatique des tables.',
      trackCountsOff:
        'Le paramètre {setting} est coupé : l’autovacuum ne sait plus quelles tables nettoyer.',
      fsyncOff:
        'Le paramètre {setting} est coupé : une panne du serveur peut corrompre la base de façon irréparable.',
      fullPageWritesOff:
        'Le paramètre {setting} est coupé : une page à moitié écrite pendant une panne ne pourra pas être réparée.',
      sharedBuffersDefault:
        'Le paramètre {setting} a gardé sa valeur d’installation ({value}) : en général trop peu pour un serveur dédié (le quart de la mémoire est un point de départ courant). À régler dans postgresql.conf, avec un redémarrage.',
    },
    pgWraparound: {
      title: 'Bouclage des identifiants de transaction',
      why: 'Quand le plus ancien identifiant non « gelé » d’une base approche 2 milliards, PostgreSQL finit par refuser toute écriture pour protéger les données. Un VACUUM (FREEZE) dans la base en cause l’éloigne ; il faut aussi comprendre pourquoi l’autovacuum n’y suffit pas (transaction restée ouverte, slot de réplication, table géante).',
      transactions:
        'La base {database} a {age} transactions non gelées ({percent} % de la limite).',
      multixact:
        'La base {database} a {age} identifiants MultiXact non gelés ({percent} % de la limite).',
    },
    pgReplicationSlots: {
      title: 'Slots de réplication inactifs',
      why: 'Un slot de réplication sans consommateur oblige le serveur à garder tout le journal (WAL) depuis sa dernière lecture, jusqu’à remplir le disque et bloquer le nettoyage des tables. Supprimer le slot si son consommateur n’existe plus.',
      inactive: 'Le slot {slot} ({type}) est inactif.',
      inactiveRetained: 'Le slot {slot} ({type}) est inactif et retient {retained} de journal.',
    },
    pgHbaTrust: {
      title: 'Connexions sans mot de passe (pg_hba.conf)',
      why: 'La méthode trust accepte une connexion sans aucun mot de passe : depuis le réseau, n’importe qui peut se connecter sous les rôles indiqués. Remplacer trust par scram-sha-256 dans pg_hba.conf, puis recharger la configuration.',
      requires:
        'Lire pg_hba_file_rules demande d’être superutilisateur (ou un droit accordé sur la vue).',
      local:
        'La ligne {line} de pg_hba.conf ({type}) accepte sans mot de passe les bases {databases} pour les rôles {roles}.',
      network:
        'La ligne {line} de pg_hba.conf ({type}, {range}) accepte depuis le réseau, sans mot de passe, les bases {databases} pour les rôles {roles}.',
    },
    pgDeadTuples: {
      title: 'Lignes mortes',
      why: 'Les lignes supprimées ou modifiées restent dans la table jusqu’au passage de VACUUM : quand elles s’accumulent, les lectures ralentissent et la place est perdue. L’autovacuum ne suit pas : lancer un VACUUM, puis régler l’autovacuum de la table.',
      finding: 'La table {table} contient {dead} lignes mortes ({percent} % de ses lignes).',
    },
    pgUnusedIndexes: {
      title: 'Index jamais lus',
      why: 'Un index jamais lu ralentit chaque écriture et occupe de la place. Les statistiques ne comptent que ce serveur : vérifier qu’un serveur secondaire ou un traitement rare (fin de mois) ne s’en sert pas avant de le supprimer.',
      finding: 'L’index {index} de {table} ({size}) n’a jamais été lu.',
      since: 'L’index {index} de {table} ({size}) n’a pas été lu depuis le {since}.',
    },
    pgStatStatements: {
      title: 'Statistiques des requêtes (pg_stat_statements)',
      why: 'Sans l’extension pg_stat_statements, impossible de savoir quelles requêtes coûtent le plus. Elle est fournie avec PostgreSQL et doit être chargée au démarrage du serveur.',
      notCreated:
        'L’extension pg_stat_statements est chargée par le serveur mais n’est pas créée dans cette base.',
      notLoaded:
        'L’extension pg_stat_statements n’est pas chargée : la créer après avoir ajouté la bibliothèque et redémarré le serveur.',
    },
    mssqlSettings: {
      title: 'Options du serveur',
      why: 'Quelques options gardent leur valeur d’installation alors qu’elles se règlent presque toujours : la mémoire du serveur sans plafond, le parallélisme déclenché par les plus petites requêtes.',
      maxMemory:
        'La mémoire du serveur (max server memory) n’a pas de plafond : le système et les autres services peuvent en manquer. La régler en laissant quelques gigaoctets au système.',
      costThreshold:
        'Le seuil de parallélisme (cost threshold for parallelism) est resté à 5 : de petites requêtes sont parallélisées pour rien. 50 est un point de départ courant.',
      maxdop:
        'Le degré de parallélisme (max degree of parallelism) est à 0 : une requête peut prendre tous les processeurs. Le régler d’après le nombre de cœurs par nœud NUMA.',
    },
    mssqlDatabaseOptions: {
      title: 'Options des bases',
      why: 'Certaines options des bases nuisent presque toujours : la réduction automatique fragmente les fichiers et cause des à-coups, la fermeture automatique rouvre la base à chaque connexion, une vérification des pages sans CHECKSUM laisse passer la corruption, des statistiques non tenues à jour faussent les plans.',
      autoShrink: 'La base {database} se réduit automatiquement (AUTO_SHRINK).',
      autoClose: 'La base {database} se ferme automatiquement (AUTO_CLOSE).',
      pageVerify: 'La base {database} vérifie ses pages par {value}, pas par CHECKSUM.',
      autoStats:
        'La base {database} ne crée ou ne met pas à jour ses statistiques automatiquement.',
    },
    mssqlBackups: {
      title: 'Sauvegardes',
      why: 'D’après l’historique de msdb : une base jamais sauvegardée, ou dont la dernière sauvegarde est ancienne, se perd avec son disque. En mode de récupération FULL, le journal doit être sauvegardé lui aussi : sinon il grossit sans fin et la restauration à un instant précis est impossible.',
      requires:
        'Lire l’historique des sauvegardes de msdb demande un droit sur msdb.dbo.backupset.',
      neverFull: 'La base {database} n’a jamais été sauvegardée.',
      oldFull: 'La dernière sauvegarde de la base {database} date de {days} jours.',
      neverLog: 'La base {database} est en mode FULL, mais son journal n’a jamais été sauvegardé.',
      oldLog:
        'La base {database} est en mode FULL et la dernière sauvegarde de son journal date de {hours} h.',
    },
    mssqlFileGrowth: {
      title: 'Croissance des fichiers en pourcentage',
      why: 'Un fichier qui grandit en pourcentage grandit de plus en plus à chaque fois : les croissances deviennent longues et bloquantes, et le journal se découpe en trop de fichiers virtuels. Une croissance fixe est préférable.',
      percent: 'Le fichier {file} de la base courante grandit de {percent} % à chaque fois.',
    },
    mssqlSaLogin: {
      title: 'Compte sa actif',
      why: 'Le compte sa existe sur tous les serveurs : c’est le premier visé par les attaques par mot de passe. Le désactiver (ou le renommer), après s’être assuré qu’un autre compte sysadmin existe.',
      finding: 'Le compte {login} (sa) est actif.',
    },
    mssqlUnusedIndexes: {
      title: 'Index jamais lus',
      why: 'Un index jamais lu ralentit chaque écriture et occupe de la place. Les statistiques d’utilisation repartent de zéro au redémarrage du serveur : vérifier qu’un traitement rare (fin de mois) ne s’en sert pas avant de le supprimer.',
      requires: 'Lire l’utilisation des index demande le droit VIEW SERVER STATE.',
      finding:
        'L’index {index} de {table} n’a pas été lu en {days} jours, pour {writes} écritures.',
    },
    oraArchiveLog: {
      title: 'Archivage du journal',
      why: 'En mode NOARCHIVELOG, seule une sauvegarde à froid est possible et tout ce qui suit la dernière sauvegarde est perdu si un disque tombe. Le changement demande d’arrêter la base : pas de script proposé.',
      requires: 'Lire V$DATABASE demande un droit sur le dictionnaire (SELECT_CATALOG_ROLE…).',
      finding: 'La base {database} n’archive pas son journal (NOARCHIVELOG).',
    },
    oraTablespaces: {
      title: 'Tablespaces presque pleins',
      why: 'Un tablespace plein bloque les insertions (ORA-01653). Le taux tient compte de l’extension automatique des fichiers jusqu’à leur taille maximale ; le tablespace d’annulation (UNDO), plein par nature, n’est pas compté.',
      requires: 'Lire DBA_TABLESPACE_USAGE_METRICS demande un droit sur le dictionnaire.',
      finding: 'Le tablespace {tablespace} est rempli à {percent} %.',
    },
    oraResourceLimits: {
      title: 'Limites de processus et de sessions',
      why: 'À la limite, les nouvelles connexions sont refusées (ORA-00020, ORA-00018). Le pic est celui depuis le démarrage de l’instance ; relever le paramètre demande un redémarrage.',
      requires: 'Lire V$RESOURCE_LIMIT demande un droit sur le dictionnaire.',
      pluggable:
        'Les limites de l’instance ne se lisent pas depuis une base enfichable (PDB) : se connecter au conteneur racine.',
      finding: 'La ressource {resource} a atteint {peak} pour une limite de {limit}.',
    },
    oraDefaultPasswords: {
      title: 'Mots de passe d’installation',
      why: 'Ces comptes ouverts ont gardé le mot de passe connu de l’installation d’Oracle : n’importe qui peut s’y connecter.',
      requires: 'Lire DBA_USERS_WITH_DEFPWD demande un droit sur le dictionnaire.',
      finding: 'Le compte {account} est ouvert avec son mot de passe d’installation.',
    },
    oraUnusableIndexes: {
      title: 'Index inutilisables',
      why: 'Un index inutilisable (après un déplacement de table ou un chargement direct) fait échouer les requêtes qui en dépendent (ORA-01502) ou leur fait parcourir toute la table. Correction : le reconstruire.',
      finding: 'L’index {index} de {table} est inutilisable.',
      partition: 'La partition {partition} de l’index {index} de {table} est inutilisable.',
    },
    oraFailedJobs: {
      title: 'Tâches planifiées en échec',
      why: 'Tâches du planificateur (DBMS_SCHEDULER) en échec ces sept derniers jours, parmi celles que ce compte peut voir : sauvegardes, purges ou calculs qui ne se font plus.',
      finding: 'La tâche {job} a échoué {failures} fois ; dernier échec il y a {hours} h.',
    },
    oraBackups: {
      title: 'Sauvegardes RMAN',
      why: 'D’après l’historique de RMAN : une base sans sauvegarde récente se perd avec son disque. Les sauvegardes faites par d’autres moyens (instantanés du stockage) n’y figurent pas.',
      requires: 'Lire V$RMAN_BACKUP_JOB_DETAILS demande un droit sur le dictionnaire.',
      never: 'Aucune sauvegarde RMAN complète ou incrémentale réussie n’est connue.',
      old: 'La dernière sauvegarde RMAN réussie date de {days} jours.',
    },
    mysqlSettings: {
      title: 'Paramètres du serveur',
      why: 'Quelques paramètres dont la valeur d’installation ne convient pas à une base en service. Les scripts changent le paramètre à chaud : SET PERSIST le garde au redémarrage sur MySQL ; sur MariaDB, SET GLOBAL est à reporter dans le fichier de configuration.',
      flushAtCommit:
        'innodb_flush_log_at_trx_commit vaut {value} : le journal InnoDB n’est pas écrit sur disque à chaque validation, les dernières transactions validées sont perdues si le serveur tombe.',
      connections:
        'Le pic de connexions depuis le démarrage ({peak}) atteint {percent} % de max_connections ({limit}) : au-delà, les nouvelles connexions sont refusées (« Too many connections »).',
      slowLogOff:
        'Le journal des requêtes lentes (slow_query_log) est coupé : rien ne garde la trace des requêtes qui dépassent long_query_time.',
      bufferPoolDefault:
        'innodb_buffer_pool_size est resté à sa valeur d’installation ({value}) : bien trop peu pour une base en service, où l’on y consacre souvent la moitié de la mémoire ou plus. Le changer demande de connaître la mémoire du serveur : pas de script.',
    },
    mysqlBinlog: {
      title: 'Journal binaire',
      why: 'Le journal binaire (binlog) garde chaque modification : sans lui, une restauration s’arrête à la dernière sauvegarde, et aucune réplication n’est possible. Ses fichiers jamais purgés finissent par remplir le disque.',
      off: 'Le journal binaire est coupé (log_bin) : pas de restauration à un instant donné ni de réplication. L’activer demande un redémarrage : pas de script.',
      neverPurged:
        'Les journaux binaires ne sont jamais purgés : ils s’accumulent jusqu’à remplir le disque. Le script les garde {days} jours ; à ajuster selon la fréquence des sauvegardes.',
    },
    mysqlAccounts: {
      title: 'Comptes à risque',
      why: 'Les comptes que mysql_secure_installation retire ou protège : root ouvert à d’autres machines, comptes anonymes, comptes sans mot de passe. Comptes verrouillés et rôles exclus. Avant de verrouiller ou de supprimer un compte, s’assurer qu’un autre compte d’administration existe et qu’aucune application ne s’en sert.',
      requires: 'Lire les comptes demande le droit SELECT sur la base mysql.',
      remoteRoot:
        'Le compte {account} donne les droits de root depuis une autre machine que celle du serveur ({host}).',
      anonymous:
        'Le compte anonyme {account} accepte n’importe quel nom d’utilisateur, sans mot de passe.',
      noPassword:
        'Le compte {account} n’a pas de mot de passe : en définir un dans Administration › Utilisateurs et rôles.',
    },
    mysqlReplication: {
      title: 'Réplication',
      why: 'Sur un réplica : un thread arrêté laisse la copie de plus en plus en retard, sans bruit. Rien à signaler sur un serveur qui n’est pas un réplica. Pas de script : la reprise dépend de l’erreur (voir Last_IO_Error et Last_SQL_Error de SHOW REPLICA STATUS).',
      requires:
        'Lire l’état de la réplication demande le droit REPLICATION CLIENT (SLAVE MONITOR sur MariaDB).',
      receiving:
        'La réplication depuis {source} ne reçoit plus les changements (état {state}, erreur {errno}).',
      applying:
        'La réplication depuis {source} n’applique plus les changements reçus (erreur {errno}).',
      lag: 'La réplication depuis {source} a {lag} minutes de retard.',
    },
    fkWithoutIndex: {
      title: 'Clés étrangères sans index',
      why: 'Sans index sur ses colonnes, chaque suppression ou modification d’une ligne de la table parente parcourt toute la table enfant, et peut verrouiller bien plus que nécessaire (Oracle, SQL Server).',
      finding:
        'La clé {key} de {table} ({columns}) vers {parent} n’a pas d’index qui commence par ses colonnes.',
    },
    redundantIndex: {
      title: 'Index redondants',
      why: 'Un index que d’autres couvrent déjà ralentit chaque écriture et occupe de la place sans aider les lectures. Avant de le supprimer, vérifier qu’aucune requête ne le nomme (indication d’optimisation) ; sous SQL Server, comparer aussi les colonnes incluses.',
      duplicate: 'L’index {index} de {table} ({columns}) double l’index {other}.',
      prefix: 'L’index {index} de {table} ({columns}) est le début de l’index {other}, qui suffit.',
      primaryKey:
        'L’index {index} de {table} ne porte que la colonne {other}, déjà indexée par la clé primaire.',
    },
    noPrimaryKey: {
      title: 'Tables sans clé primaire',
      why: 'Sans clé primaire, une ligne ne se désigne pas sûrement : la modification dans la grille, la comparaison des données, la réplication et les ORM en ont besoin. Le choix de la clé est une décision de conception : pas de script proposé.',
      finding: 'La table {table} n’a pas de clé primaire.',
      withUnique:
        'La table {table} n’a pas de clé primaire ; l’index unique {index} ({columns}), sur des colonnes obligatoires, pourrait en tenir lieu.',
    },
  },
};
