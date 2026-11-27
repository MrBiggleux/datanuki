export const runbooks = {
  new: 'Nouveau runbook (document d’exploitation à cellules SQL)',
  newTitle: 'Runbook',
  template: {
    intro: 'À quoi sert ce runbook, et quand le dérouler.',
    check: 'Vérifier',
    fix: 'Corriger',
  },
  read: 'Dérouler',
  edit: 'Modifier',
  runAll: 'Tout exécuter',
  runAllHint: 'Exécute les cellules SQL dans l’ordre, en s’arrêtant à la première erreur',
  runCell: 'Exécuter',
  runCellHint:
    'Exécute la cellule dans la session de l’onglet (paramètres, garde-fous et transaction compris) ; résultat complet dans le panneau Résultats',
  running: 'En cours…',
  cancelled: 'Annulée',
  done: '{ok} / {count} instruction(s) réussie(s)',
  more: '{shown} premières lignes sur {total} : le résultat complet est dans le panneau Résultats.',
  empty:
    'Document vide : « Modifier » pour écrire le runbook (Markdown, blocs ```sql exécutables).',
  save: 'Enregistrer (feuille, ou fichier lié)',
  export: 'Enregistrer en .md…',
  exportHint:
    'Enregistrer le runbook dans un fichier Markdown, lisible partout et à partager (dépôt Git, bibliothèque d’équipe)',
};
