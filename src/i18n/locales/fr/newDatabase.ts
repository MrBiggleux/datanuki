export const newDatabase = {
  menu: 'Nouvelle base…',
  menuHint:
    'Créer une base SQLite ou DuckDB dans un fichier, ou une base sur un serveur PostgreSQL, SQL Server, MySQL ou MariaDB déjà enregistré',
  title: 'Nouvelle base',
  kind: 'Sorte de base',
  kinds: {
    sqlite: {
      title: 'SQLite',
      text: 'Un fichier sur ce poste, pour une application ou un prototype. Chiffrement possible.',
    },
    duckdb: {
      title: 'DuckDB',
      text: "Un fichier sur ce poste, fait pour l'analyse de gros volumes.",
    },
    server: {
      title: 'Sur un serveur',
      text: 'PostgreSQL, SQL Server, MySQL ou MariaDB, depuis une connexion enregistrée.',
    },
  },
  server: 'Serveur',
  serverHelp:
    'La base est créée avec le compte de cette connexion, qui doit en avoir le droit ; la nouvelle connexion reprend ce compte.',
  serverChoose: 'Choisir une connexion…',
  noServer:
    "Aucune connexion PostgreSQL, SQL Server, MySQL ou MariaDB : enregistrez d'abord celle du serveur.",
  refusals: {
    provider: 'non pris en charge',
    'read-only': 'lecture seule',
    password: 'mot de passe non enregistré',
  },
  name: 'Nom de la base',
  namePlaceholder: 'boutique',
  problems: {
    empty: 'Nom obligatoire',
    long: 'Nom trop long pour cette base',
    characters: 'Ce nom contient un caractère interdit',
    system: 'Ce nom est celui d’une base du serveur',
  },
  file: 'Fichier',
  fileLater: 'Demandé à la création',
  filePick: 'Enregistrer la nouvelle base',
  fileMobile: 'Le fichier est rangé dans le dossier de Datanuki, sur cet appareil.',
  encrypt: 'Chiffrer la base',
  encryptHint: 'SQLCipher ; sans sa phrase secrète, le contenu est perdu',
  keyAgain: 'Phrase secrète, à nouveau',
  keyMismatch: 'Les deux saisies diffèrent',
  labelPlaceholder: 'Comme la base',
  model: "Modéliser ensuite avec l'IA",
  modelHint: "Ouvrir la feuille « Modéliser avec l'IA » : décrire ce que la base doit contenir",
  create: 'Créer la base',
  created: 'Base « {name} » créée',
  production: 'Créer une base sur « {name} » ?',
  productionBody: 'Connexion de production : la base « {database} » sera créée sur ce serveur.',
};
