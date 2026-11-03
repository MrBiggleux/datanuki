export const azure = {
  addRule: 'Ajouter une règle de pare-feu Azure…',
  title: 'Règle de pare-feu Azure',
  intro:
    'Azure refuse la connexion au serveur {server} : l’adresse {ip} de ce poste n’est pas autorisée par son pare-feu.',
  checking: 'Recherche d’Azure CLI…',
  missing: 'Azure CLI n’est pas installée sur ce poste.',
  missingHint:
    'Datanuki utilise la session d’Azure CLI pour modifier le pare-feu : installez-la, connectez-vous, puis vérifiez de nouveau.',
  install: 'Installer Azure CLI',
  checkAgain: 'Vérifier de nouveau',
  login: 'Se connecter à Azure',
  loginHint:
    'Connectez-vous avec le compte Azure qui a accès au serveur (Azure CLI ouvre le navigateur).',
  signingIn: 'Connexion dans le navigateur en cours…',
  finding: 'Recherche du serveur dans vos abonnements Azure…',
  account: 'Compte Azure',
  subscription: 'Abonnement',
  resourceGroup: 'Groupe de ressources',
  server: 'Serveur',
  ruleName: 'Nom de la règle',
  mine: 'Mon adresse IP ({ip})',
  range: 'Une plage d’adresses',
  from: 'De',
  to: 'À',
  badRange: 'Plage invalide : deux adresses IPv4, la première avant la seconde.',
  badName: 'Nom invalide : 1 à 128 caractères, sans < > * % & : \\ / ?',
  add: 'Ajouter la règle',
  adding: 'Création de la règle…',
  waiting:
    'Règle créée. Azure peut mettre jusqu’à cinq minutes à l’appliquer : nouvel essai de connexion dans {seconds} s.',
  tryNow: 'Essayer maintenant',
  connected: 'Pare-feu ouvert : connecté à {name}',
  stillBlocked:
    'La connexion est toujours refusée après cinq minutes : vérifiez la règle dans le portail Azure (adresse vue par Azure : {ip}).',
};
