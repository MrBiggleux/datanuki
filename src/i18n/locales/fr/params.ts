export const params = {
  title: 'Paramètres de la requête',
  body: 'Valeurs gardées avec la feuille (panneau « Paramètres ») ; la requête exécutée les contient, comme si elles avaient été écrites.',
  run: 'Exécuter',
  type: 'Nature de la valeur',
  types: {
    text: 'Texte',
    number: 'Nombre',
    date: 'Date',
    null: 'NULL',
    raw: 'SQL',
  },
  placeholders: {
    text: 'Valeur',
    number: '42',
    date: '2026-10-28 14:05:00',
    raw: 'Expression SQL (SYSDATE, now()…)',
  },
  fromLog: 'Lire les valeurs d’un journal',
  logPlaceholder:
    'Collez les lignes du journal qui donnent les valeurs (EF Core, EF6, Hibernate, Spring, PostgreSQL, ou « nom = valeur »)',
  logFound: {
    one: '{count} valeur reprise',
    other: '{count} valeurs reprises',
  },
  panel: 'Paramètres',
  panelEmpty: 'Aucun paramètre dans la feuille',
  panelHint:
    'Les marques :nom, :1, @nom, ? ou $1 d’une requête (reprise d’un journal, par exemple) sont remplacées par ces valeurs à l’exécution.',
  clear: 'Effacer les valeurs',
  choices: {
    fromForeign: 'Choisir parmi les lignes de {table} (clé étrangère)',
    fromPrimary: 'Choisir parmi les lignes de {table} (clé primaire)',
    foreign: 'clé étrangère',
    primary: 'clé primaire',
    labelColumn: 'Colonne affichée à côté de la clé (gardée pour cette table)',
    noLabel: '(clé seule)',
    search: 'Chercher dans la base…',
    none: 'Aucune ligne',
    more: '{count} premières lignes : tapez pour affiner la recherche',
  },
};
