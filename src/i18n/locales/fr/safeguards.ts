export const safeguards = {
  environment: 'Environnement',
  environmentDesc:
    'La production est signalée sur l’onglet et dans la barre de la feuille ; ses instructions risquées demandent confirmation avant d’être envoyées.',
  environmentNone: 'Non précisé',
  environments: {
    development: 'Développement',
    test: 'Test',
    production: 'Production',
  },
  readOnly: 'Lecture seule',
  readOnlyDesc:
    'Modifications refusées (données, structure, droits), aussi par la session de la base pour SQLite, PostgreSQL, MySQL et MariaDB ; elles peuvent être autorisées un moment depuis l’onglet.',
  diagnosticsPack: 'Oracle Diagnostics Pack sous licence',
  diagnosticsPackDesc:
    'Le bilan de santé peut alors lire l’historique des sessions actives (ASH) de la dernière heure. Sans licence, ces vues ne sont jamais lues : leur seule lecture peut être relevée lors d’un audit d’Oracle.',
  badge: 'PROD',
  readOnlyBadge: 'Lecture seule',
  riskyTitle: 'Instructions risquées en production',
  riskyTitleAny: 'Instructions risquées',
  riskyMessage:
    '« {name} » est une base de production. Vérifiez ces instructions avant de les envoyer.',
  riskyMessageAny: 'Vérifiez ces instructions avant de les envoyer à « {name} ».',
  riskyConfirm: 'Exécuter quand même',
  risks: {
    'update-all': 'UPDATE sans WHERE : toutes les lignes de la table',
    'delete-all': 'DELETE sans WHERE : toutes les lignes de la table',
    truncate: 'TRUNCATE : toutes les lignes, sans retour possible',
    drop: 'DROP : objet supprimé',
    alter: 'ALTER : structure modifiée',
    grant: 'GRANT / REVOKE : droits modifiés',
    commit: 'COMMIT : modifications validées',
  },
  readOnlyTitle: 'Connexion en lecture seule',
  readOnlyMessage:
    '« {name} » est en lecture seule et ces instructions modifient la base. Autoriser les modifications le temps de les envoyer ?',
  unlock: 'Autoriser les modifications pendant {minutes} min',
  unlocked: 'Modifications autorisées jusqu’à {time}',
  unlockedShort: 'Modifiable',
  relock: 'Rétablir la lecture seule',
  relocked: 'Lecture seule rétablie sur « {name} »',
  unlockFailed: 'Impossible d’autoriser les modifications',
  relockFailed: 'Impossible de rétablir la lecture seule',
  cancelled: 'Envoi annulé (connexion en lecture seule ou instruction non confirmée)',
  commitTitle: 'Valider en production',
  commitMessage: 'Valider les modifications en attente sur « {name} » (production) ?',
  commitConfirm: 'Valider',
  confirmEverywhere: 'Confirmer les instructions risquées sur toutes les connexions',
  confirmEverywhereDesc:
    'UPDATE ou DELETE sans WHERE, TRUNCATE, DROP… confirmés partout, pas seulement en production',
};
