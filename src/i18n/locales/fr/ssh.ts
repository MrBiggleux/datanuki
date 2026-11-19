export const ssh = {
  title: 'Tunnel SSH',
  enable: 'Passer par un tunnel SSH',
  enableHelp: 'base joignable seulement depuis un serveur de rebond',
  host: 'Serveur SSH',
  port: 'Port',
  username: 'Utilisateur SSH',
  auth: 'Authentification',
  auths: {
    password: 'Mot de passe',
    key: 'Clé privée',
  },
  password: 'Mot de passe SSH',
  passphrase: 'Phrase de passe de la clé',
  passphraseHelp: 'Vide si la clé n’en a pas',
  keyFile: 'Fichier de la clé',
  browse: 'Choisir la clé privée',
  keepSecret: 'Laisser vide pour garder celui enregistré',
  targetHelp:
    'Hôte et port de la base tels que le serveur SSH les voit (« localhost » : le serveur SSH lui-même).',
  stringMode: 'Le tunnel SSH utilise les champs de la connexion, pas une chaîne de connexion.',
  verifyFull:
    'À travers le tunnel, le certificat ne peut pas être vérifié par le nom du serveur : choisissez « Exigé ».',
  trustTitle: 'Clé du serveur SSH inconnue',
  trustMessage:
    'Première connexion à {host}. Vérifiez auprès de son administrateur (ou avec ssh-keygen -l) que son empreinte est bien {fingerprint} avant de l’approuver : une clé inattendue peut signaler une interception.',
  trustConfirm: 'Approuver et se connecter',
  trusted: 'Clé de {host} approuvée',
};
