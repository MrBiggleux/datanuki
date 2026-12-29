/** État des objets de l'arborescence (`lib/objectState.ts`) : icônes et filtre. */
export const objectState = {
  filter: 'Filtrer par état',
  active: 'Filtre par état actif',
  title: 'Objets affichés',
  clear: 'Afficher tous les états',
  remove: 'Retirer « {name} » du filtre',
  none: 'Aucun objet dans cet état',
  names: {
    error: 'En erreur',
    invalid: 'Invalide',
    unusable: 'Inutilisable',
    disabled: 'Désactivé',
    'not-validated': 'Non validé',
    stale: 'En retard',
    normal: 'Actif et valide',
  },
  hints: {
    error: 'erreurs de compilation à corriger',
    invalid: 'à recompiler, un objet dont il dépend a changé, ou index à reconstruire',
    unusable: 'ne sert à rien tant qu’il n’est pas reconstruit ou rafraîchi',
    disabled: 'ne s’applique plus tant qu’il n’est pas réactivé',
    'not-validated': 'les lignes déjà présentes n’ont pas été vérifiées',
    stale: 'ses tables ont changé depuis son dernier rafraîchissement',
    normal: 'rien à signaler',
  },
};
