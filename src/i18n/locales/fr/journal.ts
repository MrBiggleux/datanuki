export const journal = {
  button: 'Journal',
  buttonHint: 'Modifications appliquées à cette table depuis la grille, avec leur annulation',
  title: 'Journal des modifications — {table}',
  queries: 'Requêtes',
  edits: 'Modifications',
  queriesHint: 'Requêtes exécutées sur cette connexion',
  editsHint: 'Modifications appliquées depuis la grille, avec leur annulation',
  empty:
    'Les modifications appliquées depuis la grille (cellules, lignes ajoutées ou supprimées, collages) apparaîtront ici, avec de quoi les annuler.',
  filter: 'Filtrer le journal…',
  clear: 'Effacer le journal',
  remove: 'Retirer du journal',
  updated: { one: '{count} modifiée', other: '{count} modifiées' },
  inserted: { one: '{count} ajoutée', other: '{count} ajoutées' },
  deleted: { one: '{count} supprimée', other: '{count} supprimées' },
  manual: 'transaction',
  manualHint:
    'Appliquées en validation manuelle : elles n’existent que si la transaction de l’onglet a été validée.',
  applied: 'Instructions appliquées',
  undo: 'Annulation',
  openUndo: 'Ouvrir l’annulation dans une feuille',
  copyUndo: 'Copier l’annulation',
  copyApplied: 'Copier les instructions',
  undoCopied: 'Script d’annulation copié',
  appliedCopied: 'Instructions copiées',
  undoHeader: 'Annulation des modifications de {table} du {date}',
  undoReview:
    'À relire avant de l’exécuter : les valeurs remises sont celles lues avant la modification.',
  warnings: {
    'generated-key':
      'Ligne ajoutée avec une clé générée par la base : à retrouver et supprimer à la main.',
    masked: 'Colonne masquée laissée de côté : sa valeur d’origine n’est pas connue.',
    binary: 'Valeur binaire trop longue laissée de côté : sa valeur d’origine n’est pas connue.',
  },
  incomplete: 'annulation partielle',
};
