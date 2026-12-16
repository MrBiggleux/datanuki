export const multiRun = {
  title: 'Exécuter sur plusieurs bases',
  menu: 'Exécuter sur plusieurs bases…',
  menuHint:
    'Le même script sur toutes les bases d’un dossier, d’une étiquette ou choisies une à une',
  homeHint:
    'Écrire un script et l’exécuter sur les bases d’un dossier, d’une étiquette ou choisies une à une (simulation possible)',
  manual: 'Choix',
  manualPick: 'Choisir les bases…',
  manualCount: { one: '{count} base choisie', other: '{count} bases choisies' },
  manualSearch: 'Nom, dossier, étiquette, serveur…',
  manualAll: 'Tout cocher',
  manualNone: 'Tout décocher',
  scriptPlaceholder: 'Écrivez ici le script à exécuter sur chaque base…',
  folder: 'Dossier',
  tag: 'Étiquette',
  choose: 'Bases visées',
  noTarget:
    'Aucune connexion enregistrée : ajoutez d’abord les connexions de ces bases sur l’accueil.',
  empty: 'Aucune connexion ici.',
  nothing: 'Rien à exécuter : placez le curseur dans une instruction, ou sélectionnez le script.',
  bases: { one: '{count} base', other: '{count} bases' },
  statements: { one: '{count} instruction', other: '{count} instructions' },
  reads: 'Lecture seule',
  writes: 'Modifie les bases',
  ignored: {
    one: '{count} commande SQL*Plus ignorée',
    other: '{count} commandes SQL*Plus ignorées',
  },
  calls: { one: '{count} script appelé', other: '{count} scripts appelés' },
  callsHint:
    'Scripts appelés (@, @@, START) : lus une seule fois au lancement, leurs variables (&, DEFINE, ACCEPT) demandées une seule fois ; chaque base reçoit les mêmes instructions.',
  files: { one: '{count} fichier lu', other: '{count} fichiers lus' },
  preparing: 'Lecture des scripts…',
  prepare: {
    missing: '« @ » sans chemin de fichier',
    relative:
      'Chemin relatif « {path} » : ouvrez la fenêtre depuis une feuille enregistrée en fichier, ou indiquez le chemin complet',
    depth:
      'Plus de {max} scripts appelés les uns dans les autres : un script s’appelle-t-il lui-même ?',
    read: 'Lecture impossible : {path}',
  },
  intro:
    'Chaque base est ouverte dans sa propre session, {parallel} à la fois, puis refermée. « Simuler » exécute le script dans une transaction annulée ensuite : on voit les lignes touchées sans rien changer. « Appliquer » valide chaque base seulement si toutes ses instructions ont réussi.',
  introRead:
    'Chaque base est ouverte dans sa propre session, {parallel} à la fois, puis refermée. Le script ne fait que lire : rien n’est modifié.',
  include: 'Inclure cette base',
  production: {
    one: '{count} base de production',
    other: '{count} bases de production',
  },
  simulate: 'Simuler',
  apply: 'Appliquer…',
  run: 'Exécuter',
  stop: 'Arrêter',
  copy: 'Copier le rapport',
  copied: 'Rapport copié',
  simulated: 'Simulation : rien n’a été modifié',
  applied: 'Appliqué',
  confirmTitle: { one: 'Appliquer sur {count} base ?', other: 'Appliquer sur {count} bases ?' },
  confirmSimulated: 'La simulation a réussi sur {done} base(s) ; {failed} en erreur.',
  confirmNoSimulation: 'Aucune simulation n’a été faite avant.',
  confirmProduction: 'Bases de production : {names}.',
  confirmMessage:
    'Chaque base est validée seulement si toutes ses instructions réussissent ; une base en erreur est annulée.',
  confirm: 'Appliquer',
  done: {
    one: 'Appliqué sur {count} base',
    other: 'Appliqué sur {count} bases',
  },
  doneWithErrors: 'Appliqué sur {done} base(s), {failed} en erreur',
  status: {
    waiting: 'En attente',
    running: 'En cours…',
    done: 'Terminé',
    failed: 'Erreur',
    skipped: 'Laissée de côté',
    cancelled: 'Arrêtée',
  },
  skip: {
    'read-only': 'Lecture seule',
    password: 'Mot de passe manquant',
    salesforce: 'Salesforce : lecture seule',
    'auto-commit': 'Simulation impossible : DDL validé d’office par la base',
  },
  affected: { one: '{count} ligne modifiée', other: '{count} lignes modifiées' },
  rows: { one: '{count} ligne lue', other: '{count} lignes lues' },
  noEffect: 'Aucune ligne modifiée',
  failedAt: 'Instruction {index} : {error}',
  summary: {
    done: { one: '{count} terminée', other: '{count} terminées' },
    failed: { one: '{count} en erreur', other: '{count} en erreur' },
    skipped: { one: '{count} laissée de côté', other: '{count} laissées de côté' },
    running: { one: '{count} en cours', other: '{count} en cours' },
  },
  ai: {
    target: 'Pour plusieurs bases',
    targetHint:
      'L’IA écrit un script valable pour toutes les bases choisies, d’après la structure de celle de l’onglet ; vous le relisez, puis l’exécutez sur toutes.',
    none: 'Cette base seulement',
    runOn: { one: 'Exécuter sur {count} base…', other: 'Exécuter sur {count} bases…' },
  },
};
