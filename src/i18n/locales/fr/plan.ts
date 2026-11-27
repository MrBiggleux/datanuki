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
    buffers: 'Lectures',
  },
  summary: {
    cost: 'Coût total',
    planning: 'Planification',
    execution: 'Exécution',
    nodes: { one: '{count} opération', other: '{count} opérations' },
    issues: { one: '{count} point d’attention', other: '{count} points d’attention' },
    noIssue: 'Aucun point d’attention',
    buffers: 'Lectures',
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
  estimatedOnly:
    'Plan réel indisponible (base qui ne le fournit pas, instruction qui n’est pas une requête, ou droits manquants — Oracle : lecture de V$SESSION et V$SQL_PLAN_STATISTICS_ALL) : le plan affiché est estimé.',
  chosen: 'Retenu',
  chosenHelp:
    'Plan retenu par l’optimiseur ; les suivants sont les autres plans envisagés, du moins coûteux au plus coûteux.',
  buffersHint:
    'Blocs lus en mémoire (lectures logiques) par l’opération et celles en dessous ; les lectures sur disque sont en infobulle.',
  buffersValue: '{hit} en mémoire, {read} sur disque',
  compare: {
    button: 'Comparer',
    hint: 'Comparer ce plan à un plan calculé avant dans cette feuille',
    title: 'Comparaison des plans',
    close: 'Fermer la comparaison',
    before: 'Avant :',
    after: 'Après :',
    otherSql: 'Requêtes différentes',
    verdict: { better: 'Plus rapide', worse: 'Plus lent', same: 'Équivalent' },
    costOnly:
      'Sans plan réel des deux côtés, la comparaison repose sur le coût estimé, une indication seulement.',
    scansOnly:
      'Sans temps ni coût connus, la comparaison repose sur les opérations : parcours complets en moins ou en plus.',
    operations: 'Opérations qui changent',
    noChange: 'Les mêmes opérations, sans écart notable.',
    status: { added: 'Nouvelle', removed: 'Disparue', changed: 'Changée', same: 'Identique' },
    metrics: {
      execution: 'Temps',
      cost: 'Coût',
      rows: 'Lignes',
      hit: 'Lectures en mémoire',
      read: 'Lectures sur disque',
      fullScans: 'Parcours complets',
      warnings: 'Points d’attention',
      nodes: 'Opérations',
    },
  },
  indexes: {
    title: 'Index suggérés :',
    database: 'Index manquant signalé par la base',
    filter: 'Déduit du filtre d’un parcours complet : à vérifier (sélectivité, index existants)',
    open: 'Script des index',
    openHint: 'Ouvrir les CREATE INDEX dans une feuille, à relire avant de les exécuter',
    sheetTitle: 'Index suggérés',
    scriptNote:
      'Index suggérés par le plan d’exécution : vérifiez la sélectivité et les index existants avant de les créer.',
  },
};
