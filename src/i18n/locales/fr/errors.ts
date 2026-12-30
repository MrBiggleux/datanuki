export const errors = {
  authFailed: 'Identifiant ou mot de passe refusé par le serveur',
  unreachable: 'Serveur injoignable',
  tls: 'Échec du chiffrement de la connexion',
  databaseNotFound: 'Base inconnue sur ce serveur',
  fileExists:
    'Ce fichier contient déjà quelque chose, il n’est pas remplacé : choisissez un autre nom. {subject}',
  fileNotFound: 'Fichier introuvable : {subject}',
  databaseEncrypted:
    'Fichier chiffré (saisissez sa phrase secrète ou sa clé dans la connexion), ou qui n’est pas une base SQLite : {subject}',
  databaseKeyRejected:
    'Phrase secrète ou clé refusée, ou fichier qui n’est pas une base SQLCipher : {subject}',
  databaseNotEncrypted:
    'Ce fichier n’est pas chiffré : décochez « Base chiffrée » dans la connexion. {subject}',
  oracleClientMissing:
    'Client Oracle introuvable : installez Oracle Instant Client (64 bits) et ajoutez-le au PATH',
  oracleMobile:
    'Oracle n’est pas accessible depuis une tablette : Oracle ne publie pas de client pour ce système. Utilisez cette connexion depuis un ordinateur',
  sessionNotFound: 'Session fermée : reconnectez-vous',
  connectionLost:
    'Connexion au serveur coupée pendant l’instruction (réseau, Azure SQL) : elle sera rouverte, relancez l’instruction',
  transactionLost:
    'Connexion au serveur coupée puis rouverte : la transaction ouverte a été annulée par le serveur, relancez ses instructions',
  missingParameter: 'Paramètre manquant : {subject}',
  invalidConnectionString: 'Chaîne de connexion illisible',
  sshUnreachable: 'Serveur SSH {subject} injoignable',
  sshAuthFailed: 'Compte SSH refusé par {subject} (identifiant, mot de passe ou clé)',
  sshKeyFile: 'Clé privée SSH illisible : {subject} (fichier, format ou phrase de passe)',
  sshUnknownHost: 'Clé du serveur SSH {subject} inconnue : à approuver avant de s’y connecter',
  sshHostKeyChanged:
    'La clé du serveur SSH {subject} n’est plus celle approuvée (serveur remplacé, ou connexion interceptée) : connexion refusée',
  sshForwardRefused:
    'Le serveur SSH ne joint pas la base {subject} : hôte et port vus depuis le serveur SSH, ou redirection interdite',
  sshConnectionString:
    'Tunnel SSH impossible avec une chaîne de connexion : renseignez les champs de la connexion',
  sshVerifyFull:
    'Certificat vérifié impossible à travers un tunnel SSH (le nom du serveur ne correspond plus) : choisissez le chiffrement « Exigé »',
  sql: 'Erreur SQL',
  cancelled: 'Requête annulée',
  cancelUnsupported: 'Cette base ne permet pas d’annuler la requête en cours',
  resultNotFound: 'Résultat expiré : exécutez la requête à nouveau',
  explainUnsupported: 'Plan d’exécution indisponible pour cette instruction',
  explainInTransaction:
    'Plan réel impossible dans une transaction ouverte : validez-la ou annulez-la d’abord',
  planParse: 'Plan d’exécution illisible',
  objectNotFound: 'Objet introuvable : {subject}',
  conflict:
    'Modifié ou supprimé entre-temps par quelqu’un d’autre : la bibliothèque a été relue, recommencez sur sa dernière version',
  aiDisabled: 'Fonctions IA désactivées {subject}',
  aiKeyMissing: 'Aucune clé d’API pour {subject} : ajoutez-la dans Réglages › IA',
  aiKeyRejected: 'Clé d’API refusée par {subject} : vérifiez-la dans Réglages › IA',
  aiBusy: '{subject} est saturé ou la limite de requêtes est atteinte : réessayez dans un instant',
  aiRefused: 'Le modèle a refusé de répondre ({subject})',
  aiProvider: 'Réponse inattendue de {subject}',
  aiServerUnreachable:
    'Le serveur de modèles local ne répond pas à « {subject} » : démarrez-le (LM Studio : Developer › Start Server ; Ollama : lancez l’application) ou corrigez l’adresse dans Réglages › IA',
  aiModelMissing:
    'Modèle « {subject} » introuvable sur le serveur local : téléchargez-le ou chargez-le, ou choisissez-en un autre dans Réglages › IA',
  aiContextExceeded:
    'La demande dépasse la fenêtre de contexte de {subject} : augmentez-la dans le serveur local (LM Studio : Context Length ; Ollama : num_ctx)',
  copilotMissing:
    'GitHub Copilot CLI est introuvable : installez-la (voir Réglages › IA), puis relancez Datanuki',
  copilotLogin:
    'GitHub Copilot CLI n’est pas connectée à votre compte : utilisez « Se connecter » dans Réglages › IA, ou lancez `copilot login` dans un terminal',
  azureCliMissing:
    'Azure CLI est introuvable : installez-la (https://aka.ms/installazurecliwindows), puis connectez-vous par `az login`',
  azureLogin: 'Azure CLI n’est pas connectée (ou sa session a expiré) : connectez-vous à Azure',
  azureServerNotFound:
    'Serveur Azure SQL « {subject} » introuvable dans les abonnements de votre compte Azure (autre tenant : `az login --tenant …`)',
  azureForbidden:
    'Azure refuse la modification : votre compte n’a pas le droit de changer le pare-feu de ce serveur (rôle « SQL Server Contributor » ou équivalent)',
  azureRequest: 'Réponse inattendue de {subject}',
  aiNetwork: 'Impossible de joindre {subject} : vérifiez la connexion à Internet ou le proxy',
  aiTimeout: '{subject} ne répond pas dans le délai : réessayez dans un instant',
  io: 'Erreur de lecture ou d’écriture',
  export: 'Échec de l’export',
  keyring: 'Trousseau du système indisponible',
  task: 'Erreur interne',
  wrongPassword: 'Mot de passe incorrect, ou fichier abîmé',
  documentGone:
    'Ce document n’est plus lisible : sa ligne a été supprimée ou modifiée depuis l’exécution. Relancez la requête.',
  fileNotAllowed:
    'Fichier non choisi dans Datanuki : choisissez-le avec « Ouvrir… » ou « Enregistrer sous… », ou glissez-le sur la fenêtre ({subject})',
  referenceTooMany:
    'Trop de lignes dans {subject} pour une table de référence : comparez-la entre deux bases',
  referenceMasked: 'Valeurs masquées dans {subject} : ses données ne se comparent pas à un fichier',
  schemaFolder:
    'Pas un dossier de schéma Datanuki (datanuki-schema.json absent ou illisible) : {subject}',
  shareExpired: 'Ce partage a expiré : demandez-en un nouveau',
  utplsqlNotFound: 'Pas de sources d’utPLSQL (install_headless.sql) dans {subject}',
  utplsqlDownload: 'Téléchargement d’utPLSQL impossible depuis {subject}',
  oracleClientDownload: 'Téléchargement d’Oracle Instant Client impossible depuis {subject}',
  terminalDisabled: 'Terminaux désactivés sur ce poste (DATANUKI_TERMINAL=off)',
  terminalProfile: 'Interpréteur introuvable sur ce poste : {subject}',
  terminalSpawn: 'Impossible de lancer {subject}',
  terminalClosed: 'Terminal déjà fermé',
  sqlplusMissing:
    'SQL*Plus introuvable sur ce poste : installez-le depuis le panneau Terminal, ou indiquez le dossier d’Instant Client dans les réglages',
  terminalToolMissing:
    '{subject} est introuvable sur ce poste : installez-le (client de la base), ou ajoutez son dossier au PATH',
  terminalAuth:
    'Ce mode d’authentification n’est pas encore proposé avec {subject} dans le terminal',
  terminalReadOnly: '« {subject} » est en lecture seule : pas de terminal connecté',
  terminalMasked: 'Les données de « {subject} » sont masquées : pas de terminal connecté',
  terminalEncrypted: 'Le fichier de « {subject} » est chiffré : sqlite3 ne sait pas l’ouvrir',
  terminalConfirm: '« {subject} » est une base de production : ouverture du terminal à confirmer',
  extensionMissing: 'Extension DuckDB « {subject} » à télécharger',
  attachMasked: 'Les données de « {subject} » sont masquées : la base n’est pas attachée',
  attachEncrypted: 'Le fichier de « {subject} » est chiffré : DuckDB ne sait pas l’ouvrir',
  updatesDisabled: 'Mises à jour automatiques désactivées sur ce poste (DATANUKI_UPDATES)',
  updateCheck: 'Recherche de mise à jour impossible ({subject} injoignable ?)',
  updateUnavailable:
    'Pas de mise à jour automatique pour cette installation : téléchargez la nouvelle version depuis la page des versions',
  updateSignature:
    'Paquet de mise à jour refusé : sa signature ne correspond pas. Rien n’a été installé.',
  updateCancelled: 'Installation de la mise à jour annulée',
  updateInstall: 'Téléchargement ou installation de la mise à jour impossible',
  oracleClientArchive: 'Archive d’Oracle Instant Client invalide ou abîmée : {subject}',
  utplsqlChecksum: 'Archive d’utPLSQL téléchargée abîmée (somme SHA-256 différente)',
  // EDMX refusé par `@bestiaire/ef` (EdmxError).
  edmxUnreadable: 'EDMX illisible',
  edmxNotV3: 'Ce fichier n’est pas un EDMX d’Entity Framework 6 (EDMX v3).',
  edmxIncomplete: 'EDMX incomplet : modèles de stockage, conceptuel ou correspondances absents.',
  copyReadOnly: 'La base cible est en lecture seule',
  unsupported: 'Opération non prise en charge',
  unknown: 'Erreur inattendue',
  withDetail: '{message} : {detail}',
};
