export const masking = {
  title: 'Masquage des données',
  enabled: 'Masquer les données sensibles',
  enabledDesc:
    'pour une démonstration ou une base de client : les valeurs sont masquées par Datanuki avant tout affichage, copie, export ou envoi à l’IA',
  forced: 'Masquage imposé sur ce poste (DATANUKI_MASK=force) : il ne peut pas être désactivé.',
  auto: 'Détection automatique',
  autoDesc:
    'colonnes dont le nom désigne une donnée personnelle ou secrète (e-mail, téléphone, IBAN, mot de passe, naissance, adresse, nom…) ou dont les valeurs en ont la forme',
  rules: 'Règles par colonne',
  column: 'Colonne',
  columnPlaceholder: 'EMAIL, *_PHONE, CLIENT.NOM…',
  method: 'Masquage',
  methods: {
    hide: 'Masquer entièrement (••••••)',
    partial: 'Garder la fin (••••••1234)',
    hash: 'Jeton stable (#3fa91c02)',
  },
  addRule: 'Règle',
  removeRule: 'Retirer la règle',
  note: 'Les colonnes masquées ne sont pas modifiables dans la grille ; un jeton est le même pour une même valeur pendant la session (regroupements et jointures possibles). Une expression calculée sous un autre nom n’est reconnue que par la forme de ses valeurs, et un filtre exécuté par la base porte sur les vraies valeurs.',
  column_masked: 'Valeurs masquées (masquage des données de la connexion)',
};
