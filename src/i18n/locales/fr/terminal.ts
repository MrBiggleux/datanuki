export const terminal = {
  panel: 'Terminal',
  empty: 'Aucun terminal ouvert',
  emptyHint:
    'Interpréteur du système, ou outil de la base de l’onglet (SQL*Plus, psql, sqlcmd, mysql, sqlite3), ouvert dans votre dossier personnel. Afficher ou replier le panneau : {key}.',
  groups: { shells: 'Interpréteurs de commandes', databases: 'Bases de données' },
  default: 'par défaut',
  noShell: 'Aucun interpréteur de commandes trouvé sur ce poste.',
  disabled: 'Terminaux indisponibles',
  disabledPolicy: 'Les terminaux sont désactivés sur ce poste (DATANUKI_TERMINAL=off).',
  unsupported: 'Cette version de Datanuki ne lance pas de programmes (iPad).',
  new: 'Nouveau terminal',
  choose: 'Choisir le terminal…',
  close: 'Fermer le terminal',
  clear: 'Effacer l’écran',
  restart: 'Relancer',
  failed: 'Terminal impossible à ouvrir',
  exited: 'Programme terminé (code {code})',
  sqlplusConnected: 'SQL*Plus · {name}',
  sqlplusGeneric: 'SQL*Plus sans connexion',
  toolConnected: '{tool} · {name}',
  sessionNote:
    '{tool} connecté à « {name} » : session à part, ses transactions ne sont pas celles des feuilles.',
  passwordMissing:
    'Aucun mot de passe enregistré pour « {name} » : tapez-le ici si {tool} le demande. Enregistré dans la connexion, il sera transmis tout seul.',
  passwordUnreadable:
    'Trousseau du système illisible : le mot de passe de « {name} » n’a pas pu être transmis, tapez-le ici si {tool} le demande.',
  productionTitle: 'Ouvrir {tool} sur la production ?',
  productionMessage:
    '« {name} » est une base de production. {tool} exécute tout ce que vous tapez, sans les garde-fous des feuilles (lecture des instructions risquées, confirmation avant validation).',
  productionConfirm: 'Ouvrir {tool}',
  productionScript:
    '« {name} » est une base de production. {tool} va exécuter « {script} » tel quel, sans les garde-fous des feuilles (lecture des instructions risquées, confirmation avant validation).',
  productionRun: 'Exécuter dans {tool}',
  productionRunTitle: 'Exécuter dans {tool} sur la production ?',
  runInSqlplus: 'Exécuter dans SQL*Plus',
  runInSqlplusHint:
    'La sélection, sinon toute la feuille, exécutée par SQL*Plus connecté à cette base dans le panneau Terminal (sa propre session, avec les règles de SQL*Plus : ; ou / terminent les instructions).',
  runNothing: 'Rien à exécuter dans SQL*Plus',
  scriptNote: 'Exécution de « {name} » par SQL*Plus.',
  refused: {
    readOnly:
      '« {name} » est en lecture seule : {tool} pourrait la modifier, il n’est pas proposé.',
    masked:
      'Les données de « {name} » sont masquées : {tool} les montrerait en clair, il n’est pas proposé.',
    encrypted: 'Le fichier de « {name} » est chiffré : {tool} ne sait pas l’ouvrir.',
    missing:
      '{tool} est introuvable sur ce poste : installez-le (client de la base), ou ajoutez son dossier au PATH.',
  },
  sqlplusInstall: 'Installer SQL*Plus ({size} Mo)',
  sqlplusInstallHint:
    'Télécharge Oracle Instant Client et SQL*Plus depuis le site d’Oracle (taille et somme vérifiées), dans le dossier des données de Datanuki.',
  sqlplusInstalling: 'Téléchargement de SQL*Plus…',
  sqlplusInstalled: 'SQL*Plus {version} installé',
  sqlplusInstallFailed: 'Installation de SQL*Plus impossible',
  shells: {
    pwsh: 'PowerShell 7',
    powershell: 'Windows PowerShell',
    cmd: 'Invite de commandes',
    'git-bash': 'Git Bash',
    zsh: 'zsh',
    bash: 'bash',
    fish: 'fish',
    sh: 'sh',
    sqlplus: 'SQL*Plus',
  },
};
