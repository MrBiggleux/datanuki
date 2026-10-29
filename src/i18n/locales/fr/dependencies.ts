export const dependencies = {
  menu: 'Dépendances…',
  drop: 'Supprimer…',
  title: 'Dépendances de {name}',
  dropTitle: 'Supprimer {name}',
  back: 'Revenir à {name}',
  open: 'Ouvrir le code',
  uses: 'Emploie',
  usedBy: 'Employé par',
  usesHint: 'Objets dont {name} a besoin',
  usedByHint: 'Objets touchés si {name} change ou disparaît',
  none: 'Aucun',
  loading: 'Lecture des dépendances…',
  failed: 'Dépendances illisibles :',
  recenter: 'Clic : centrer sur cet objet',
  more: {
    one: '{count} objet de plus dans les listes ci-dessous',
    other: '{count} objets de plus dans les listes ci-dessous',
  },
  textual:
    'Dépendances relevées dans le texte du code : un même nom employé ailleurs (colonne, alias) peut apparaître.',
  via: {
    'foreign-key': 'clé étrangère',
    code: 'code',
    trigger: 'déclencheur',
    default: 'valeur par défaut',
    constraint: 'contrainte',
    synonym: 'synonyme',
    other: 'lien',
  },
  dropFor: 'Supprimer {name}…',
  dropRun: 'Supprimer',
  cascade: 'Supprimer aussi les objets qui en dépendent (CASCADE)',
  dropKeys: {
    one: 'La clé étrangère de {count} table qui la référence est supprimée d’abord.',
    other: 'Les clés étrangères de {count} tables qui la référencent sont supprimées d’abord.',
  },
  dropTriggers: {
    one: '{count} déclencheur est supprimé avec la table.',
    other: '{count} déclencheurs sont supprimés avec la table.',
  },
  dropBroken: {
    one: '{count} objet emploie {name} : il deviendra invalide, ou la base refusera la suppression ({names}).',
    other:
      '{count} objets emploient {name} : ils deviendront invalides, ou la base refusera la suppression ({names}).',
  },
  dropCascade: {
    one: '{count} objet qui emploie {name} est supprimé avec lui ({names}).',
    other: '{count} objets qui emploient {name} sont supprimés avec lui ({names}).',
  },
  dropClean: 'Aucun objet connu n’emploie {name}.',
  dropped: '{name} supprimé',
  dropFailed: 'Suppression refusée',
  diagramBroken: {
    one: '{count} vue ou routine emploie ces tables et deviendra invalide : {names}.',
    other: '{count} vues ou routines emploient ces tables et deviendront invalides : {names}.',
  },
};
