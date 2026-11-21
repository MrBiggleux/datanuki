export const utplsqlSetup = {
  title: 'Préparer les tests utPLSQL',
  open: 'Préparer les tests…',
  openHint:
    'Installer utPLSQL et créer un schéma de tests dédié à cette application (compte d’administration requis)',
  intro:
    'utPLSQL est installé dans son propre schéma ({owner}) et vos packages de tests dans un schéma dédié ({tests}), qui reçoit les droits sur les objets de {app}. L’application ne contient jamais d’objet de tests : une base sans utPLSQL n’a rien d’invalide au déploiement.',
  admin: 'Compte d’administration',
  adminHint:
    'SYS AS SYSDBA (ou un compte DBA) de la même base pluggable, utilisé pour cette préparation seulement. Les scripts s’exécutent dans un onglet de ce compte, suivis dans sa console.',
  adminNew: 'Nouvelle connexion SYS AS SYSDBA sur ce serveur',
  adminPassword: 'Mot de passe de SYS',
  adminPasswordOf: 'Mot de passe de {user}',
  adminName: '{name} (SYS)',
  testsName: '{name} (tests)',
  source: 'utPLSQL',
  download: 'Télécharger',
  downloadHint:
    'Dernière version publiée sur GitHub (utPLSQL.zip), vérifiée par sa somme SHA-256. Ignoré si utPLSQL est déjà installé dans la base.',
  local: 'Archive ou dossier du poste',
  localHint:
    'Environnement fermé : utPLSQL.zip d’une release, ou son dossier décompressé (celui qui contient source/install_headless.sql).',
  pickZip: 'Archive .zip…',
  pickFolder: 'Dossier…',
  noPath: 'Aucune archive ni dossier choisi',
  owner: 'Schéma d’utPLSQL',
  ownerHint:
    'Installation officielle (install_headless.sql) sans déclencheur DDL, avec un mot de passe aléatoire ; le compte est verrouillé ensuite (personne n’a besoin de s’y connecter).',
  tablespace: 'Tablespace',
  tablespaceHint: 'Celui de {app}',
  tests: 'Schéma de tests',
  testsSchema: 'Nom',
  testsHint:
    'Créé s’il n’existe pas, sinon son mot de passe est redéfini. Il reçoit le droit de créer ses packages, et les droits sur les tables, vues, séquences, packages, procédures, fonctions et types de {app}.',
  password: 'Mot de passe',
  generate: 'Générer un mot de passe',
  synonyms: 'Synonymes des objets de {app} dans le schéma de tests (appelés sans préfixe)',
  saveConnection: 'Enregistrer la connexion du schéma de tests (mot de passe au trousseau)',
  start: 'Préparer',
  edit: 'Modifier',
  retry: 'Recommencer',
  showConsole: 'Voir la console',
  openTests: 'Ouvrir la connexion des tests',
  steps: {
    connect: 'Connexion d’administration',
    check: 'État de la base',
    source: 'Sources d’utPLSQL',
    install: 'Installation d’utPLSQL',
    tests: 'Schéma de tests et droits',
    connection: 'Connexion du schéma de tests',
  },
  notConnected: 'Connexion impossible avec ce compte',
  noDba: 'Les vues DBA_ ne sont pas lisibles : ce compte n’est pas administrateur ({error})',
  alreadyInstalled: 'utPLSQL déjà installé dans {owner}',
  ready: 'Base {container} prête',
  invalidObjects: {
    one: '{count} objet invalide dans {owner} : voir la console',
    other: '{count} objets invalides dans {owner} : voir la console',
  },
  seeConsole: 'Échec : le détail est dans la console de l’onglet d’administration',
  testsCreated: 'Schéma créé, droits accordés',
  testsUpdated: 'Schéma existant : mot de passe et droits mis à jour',
  done: 'La base est prête pour les tests',
  doneHint:
    'Créez vos packages de tests (--%suite, --%test) dans {tests} : ils appellent les objets de {app} par leurs synonymes. Le panneau Tests de sa connexion les liste et les exécute. Après l’ajout d’objets à {app}, relancez l’assistant pour leur donner les droits.',
  installHeader:
    'utPLSQL {version} : installation officielle (install_headless.sql), sans déclencheur DDL.\nSes arguments &1 (schéma), &2 (mot de passe aléatoire) et &3 (tablespace) sont définis par Datanuki.',
  testsHeader:
    'Schéma de tests {tests} : packages de tests hors de {app}, avec les droits sur ses objets.\nRé-exécutable (mot de passe demandé) : met à jour les droits après l’ajout d’objets à {app}.',
  objectFailed: '{object} non partagé : {error}',
  summary: 'Objets partagés : {grants} ; synonymes : {synonyms}',
  problems: {
    root: 'Session dans le conteneur racine (CDB$ROOT) : choisissez un compte connecté à la base pluggable de {app}.',
    noApp:
      'Le schéma {app} n’existe pas dans cette base : le compte d’administration est-il sur le bon serveur ?',
    ownerTaken:
      'Le schéma {owner} existe déjà sans utPLSQL : choisissez un autre nom de schéma pour utPLSQL.',
    sameSchema: 'Le schéma de tests doit être différent de celui de l’application.',
  },
  nameProblems: {
    empty: 'Nom obligatoire',
    invalid: 'Une lettre, puis lettres, chiffres, _ $ # (sans guillemets)',
    tooLong: 'Au plus {limit} caractères',
  },
  passwordProblems: {
    empty: 'Mot de passe obligatoire',
    quote: 'Sans guillemets ni apostrophes',
    ampersand: 'Sans & (variables de substitution)',
  },
};
