export const activity = {
  title: 'Activité des bases',
  connection: 'Connexion',
  active: 'En cours',
  all: 'Toutes',
  refresh: 'Relire',
  noConnection: 'Ouvrez une connexion à une base réseau pour voir son activité.',
  failed: 'Activité illisible pour cette connexion :',
  rights:
    'Droits nécessaires : GRANT SELECT ON V_$SESSION, et V_$SQL pour le texte des requêtes, ou le rôle SELECT_CATALOG_ROLE (Oracle), VIEW SERVER STATE (SQL Server), PROCESS (MySQL, MariaDB).',
  idle: 'Aucune requête en cours.',
  limited:
    'Ce compte n’a pas le droit de lire la liste des sessions du serveur : seul un administrateur peut le lui donner.',
  blocked: {
    one: '{count} session bloquée par un verrou',
    other: '{count} sessions bloquées par des verrous',
  },
  blocks: { one: 'bloque {count} session', other: 'bloque {count} sessions' },
  blockedBy: 'bloquée par {ids}',
  current: 'cette connexion',
  wait: 'attend',
  actions: 'Actions',
  query: 'la requête',
  openQuery: 'Ouvrir la requête dans une feuille',
  copyQuery: 'Copier la requête',
  cancel: 'Annuler la requête',
  end: 'Fermer la session',
  endTitle: 'Fermer la session #{id} ?',
  endBody:
    'La session de {user} ({program}) est arrêtée par le serveur : sa transaction en cours est annulée.',
  cancelled: 'Requête de la session #{id} annulée',
  ended: 'Session #{id} fermée',
};
