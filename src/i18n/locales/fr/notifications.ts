/** Centre de notifications (cloche de la barre d'onglets) et journal de l'application. */
export const notifications = {
  title: 'Notifications',
  openUnread: { one: '{count} notification non lue', other: '{count} notifications non lues' },
  all: 'Toutes',
  errors: 'Erreurs',
  markRead: 'Tout marquer comme lu',
  clear: 'Effacer l’historique',
  empty:
    'Aucune notification pour le moment. Les erreurs (instructions, connexions, fichiers) et les opérations terminées s’afficheront ici.',
  emptyErrors: 'Aucune erreur. Tout va bien.',
  copy: 'Copier le message',
  copied: 'Message copié',
  remove: 'Retirer',
  showDetail: 'Afficher le détail',
  hideDetail: 'Masquer le détail',
  repeated: { one: '{count} fois', other: '{count} fois' },
  unexpected: 'Erreur inattendue de l’interface',
  statementFailed: 'Instruction en erreur sur {name}',
  openSource: 'Aller à {name}',
  openLogs: 'Ouvrir le dossier des journaux',
  logsDemo: 'Pas de fichiers de journal en démonstration (voir la console du navigateur).',
  logsTitle: 'Journal de l’application',
  logsDesc:
    'Les erreurs de Datanuki sont aussi enregistrées dans des fichiers (1 Mo chacun, les 5 plus récents gardés), sans mots de passe : utile pour comprendre un problème ou le signaler.',
};
