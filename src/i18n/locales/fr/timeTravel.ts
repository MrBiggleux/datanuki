export const timeTravel = {
  rowHistory: 'Historique de la ligne',
  historyTitle: 'Historique de la ligne · {table}',
  loading: 'Lecture des versions de la ligne…',
  from: 'Du',
  to: 'Au',
  before: 'avant',
  now: 'maintenant',
  operations: { insert: 'Ajoutée', update: 'Modifiée', delete: 'Supprimée' },
  noVersion: 'Aucune version trouvée pour cette ligne.',
  notVersioned:
    'Cette table ne garde pas d’historique : seules les tables temporelles (SQL Server) ou versionnées (MariaDB) en ont un.',
  failed: 'Historique illisible',
  failedHint:
    'Oracle : le droit FLASHBACK sur la table (ou FLASHBACK ANY TABLE) est nécessaire, et l’historique ne remonte qu’aussi loin que la rétention UNDO de la base.',
  insert: 'Insérer la requête',
  insertHint: 'Insère la requête dans la feuille, pour l’adapter ou l’exécuter.',
  pastMenu: 'Comparer avec le passé…',
  pastTitle: 'Comparer avec le passé',
  pastIntro:
    'La requête est relue telle qu’elle aurait répondu à cet instant, puis comparée au résultat actuel (A : passé, B : maintenant).',
  presets: {
    '15': 'Il y a 15 min',
    '60': 'Il y a 1 h',
    '240': 'Il y a 4 h',
    '1440': 'Hier',
    custom: 'Date…',
  },
  compare: 'Comparer',
  limits: {
    oracle:
      'Oracle Flashback : l’historique ne remonte qu’aussi loin que la rétention UNDO (souvent quelques heures), droit FLASHBACK requis.',
    versioned:
      'Seules les tables temporelles (SQL Server) ou versionnées (MariaDB) gardent leur historique.',
  },
};
