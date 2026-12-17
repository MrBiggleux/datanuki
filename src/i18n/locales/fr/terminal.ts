export const terminal = {
  panel: 'Terminal',
  empty: 'Aucun terminal ouvert',
  emptyHint:
    'Interpréteur du système ou SQL*Plus, ouvert dans votre dossier personnel. Afficher ou replier le panneau : {key}.',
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
  sessionNote:
    'SQL*Plus connecté à « {name} » : session à part, ses transactions ne sont pas celles des feuilles.',
  productionTitle: 'Ouvrir SQL*Plus sur la production ?',
  productionMessage:
    '« {name} » est une base de production. SQL*Plus exécute tout ce que vous tapez, sans les garde-fous des feuilles (lecture des instructions risquées, confirmation avant validation).',
  productionConfirm: 'Ouvrir SQL*Plus',
  refused: {
    readOnly:
      '« {name} » est en lecture seule : SQL*Plus pourrait la modifier, il n’est pas proposé.',
    masked:
      'Les données de « {name} » sont masquées : SQL*Plus les montrerait en clair, il n’est pas proposé.',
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
