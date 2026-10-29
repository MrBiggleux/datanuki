export const plan = {
  empty:
    'Lancez « Plan d’exécution » ({keys}) sur une requête pour voir comment la base l’exécute.',
  loading: 'Calcul du plan…',
  estimated: 'Plan estimé',
  actual: 'Plan réel',
  analyze: 'Plan réel',
  analyzeHelp: 'Exécute la requête (puis annule ses effets) pour mesurer temps et lignes réels.',
  columns: {
    operation: 'Opération',
    object: 'Objet',
    cost: 'Coût',
    rows: 'Lignes est.',
    actualRows: 'Lignes réelles',
    time: 'Temps',
    share: 'Part',
  },
  summary: {
    cost: 'Coût total',
    planning: 'Planification',
    execution: 'Exécution',
    nodes: { one: '{count} opération', other: '{count} opérations' },
    issues: { one: '{count} point d’attention', other: '{count} points d’attention' },
    noIssue: 'Aucun point d’attention',
  },
  warnings: {
    'full-scan': 'Parcours complet',
    hotspot: 'Point chaud',
    misestimate: 'Estimation ×{value}',
    spill: 'Débord sur disque',
    'non-selective': 'Non sélective ({value})',
  },
  advice: {
    'full-scan':
      '{object} est lue en entier. Un index sur les colonnes filtrées ou jointes éviterait ce parcours.',
    hotspot: '{operation} représente {share} du total : c’est là que se joue la performance.',
    misestimate:
      'Lignes réelles très éloignées de l’estimation (×{value}) : les statistiques de {object} sont peut-être à rafraîchir.',
    spill:
      '{operation} déborde sur le disque : la mémoire de travail est insuffisante pour ce tri ou ce hachage.',
    'non-selective':
      'Requête non sélective : coût relatif {value}, au-delà de 1 Salesforce parcourt tout {object}. Filtrer sur un champ indexé (Id, Name, OwnerId, CreatedDate, SystemModstamp, références, External ID ou champ unique) ou réduire la plage.',
  },
  loops: '× {count} exécutions',
  raw: 'Plan brut',
  copyRaw: 'Copier le plan brut',
  details: 'Détails',
  estimatedOnly: 'Plan réel indisponible pour cette base : le plan affiché est estimé.',
  chosen: 'Retenu',
  chosenHelp:
    'Plan retenu par l’optimiseur ; les suivants sont les autres plans envisagés, du moins coûteux au plus coûteux.',
};
