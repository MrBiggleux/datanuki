export const attach = {
  button: 'Attacher une base…',
  title: 'Attacher une base',
  intro:
    'Une base attachée se lit en lecture seule dans cet onglet, à côté de vos fichiers : joignez une table PostgreSQL à un CSV, ou deux bases, dans une seule requête. Le mot de passe reste dans le trousseau.',
  filter: 'Rechercher une connexion',
  none: 'Aucune connexion PostgreSQL, MySQL, MariaDB, SQLite ou DuckDB enregistrée',
  attach: 'Attacher',
  detach: 'Détacher',
  aliasHint: 'Nom de la base dans vos requêtes : alias.schéma.table',
  attached: '« {name} » attachée',
  attachedDetail: 'Ses tables se lisent sous {alias} (lecture seule)',
  failed: '« {name} » impossible à attacher',
  detachFailed: '« {alias} » impossible à détacher',
  downloadTitle: 'Télécharger l’extension DuckDB ?',
  downloadMessage:
    'Pour lire « {name} », DuckDB a besoin de son extension « {extension} », qui n’est pas fournie avec Datanuki. Elle sera téléchargée une fois depuis extensions.duckdb.org, puis gardée sur ce poste.',
  download: 'Télécharger et attacher',
  refusals: {
    provider: 'Type de base que DuckDB ne lit pas',
    extension: 'Impossible sur une tablette : DuckDB n’y a pas d’extensions',
    masked: 'Données masquées : jamais attachée',
    encrypted: 'Fichier chiffré : DuckDB ne sait pas l’ouvrir',
    integrated: 'Authentification intégrée non prise en charge',
    memory: 'Base en mémoire',
  },
};
