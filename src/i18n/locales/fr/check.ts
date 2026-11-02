export const check = {
  title: 'Vérification des connexions',
  menu: 'Vérifier les connexions…',
  menuHint:
    'Ouvre chaque connexion pour voir celles qui répondent, celles en erreur et celles sans mot de passe enregistré',
  connection: 'Vérifier la connexion',
  folder: 'Vérifier les connexions du dossier',
  intro:
    'Chaque connexion est ouverte puis refermée, six à la fois et en {seconds} s au plus. Une base qui demande un mot de passe absent du trousseau n’est pas essayée : un échec pourrait verrouiller le compte.',
  summary: {
    ok: { one: '{count} répond', other: '{count} répondent' },
    failed: { one: '{count} en erreur', other: '{count} en erreur' },
    missing: { one: '{count} sans mot de passe', other: '{count} sans mot de passe' },
    running: { one: '{count} en cours', other: '{count} en cours' },
  },
  status: {
    ok: 'Répond',
    failed: 'Erreur',
    'missing-password': 'Mot de passe manquant',
    running: 'Vérification…',
    unknown: 'Pas encore vérifiée',
  },
  dot: {
    ok: 'Répond en {ms}',
    failed: 'Ne répond pas : {error}',
    'missing-password': 'Mot de passe manquant',
    running: 'Vérification en cours…',
  },
  problemsOnly: 'Problèmes seulement',
  again: 'Relancer',
  againOne: 'Vérifier de nouveau',
  enterPassword: 'Saisir le mot de passe…',
  password: 'Mot de passe de {user}',
  saveAndCheck: 'Enregistrer et vérifier',
  edit: 'Modifier la connexion…',
  noProblem: 'Aucun problème : toutes les connexions vérifiées répondent.',
  checkedAt: 'Vérifiées {when}',
  passwordSaved: 'Mot de passe enregistré dans le trousseau',
  passwordsSaved: {
    one: 'Mot de passe enregistré dans le trousseau',
    other: 'Mot de passe enregistré dans le trousseau pour {count} connexions',
  },
  sameAccount: {
    one: 'aussi pour l’autre connexion de ce compte sans mot de passe',
    other: 'aussi pour les {count} autres connexions de ce compte sans mot de passe',
  },
};
