// Snippets de la démonstration : les exemples du premier lancement de l'application
// (src-tauri/src/snippets.rs), plus un snippet propre à une connexion de démo.

import type { Snippet } from '../types';

const example = (
  id: string,
  name: string,
  provider: Snippet['provider'],
  sql: string,
  connectionId = '',
): Snippet => ({
  id: `exemple-${id}`,
  name,
  sql,
  folder: 'Exemples',
  provider,
  connectionId,
  createdAt: 0,
  updatedAt: 0,
});

export const DEMO_SNIPPETS: Snippet[] = [
  example(
    'doublons',
    "Doublons d'une colonne",
    null,
    'SELECT ${colonne}, COUNT(*) AS nombre\nFROM ${table}\nGROUP BY ${colonne}\nHAVING COUNT(*) > 1\nORDER BY nombre DESC',
  ),
  example(
    'oracle-invalides',
    'Objets invalides',
    'oracle',
    "SELECT object_type, object_name, last_ddl_time\nFROM user_objects\nWHERE status = 'INVALID'\nORDER BY object_type, object_name",
  ),
  example(
    'pg-requetes',
    'Requêtes en cours',
    'postgres',
    "SELECT pid, now() - query_start AS duree, state, query\nFROM pg_stat_activity\nWHERE state <> 'idle' AND pid <> pg_backend_pid()\nORDER BY duree DESC",
  ),
  {
    ...example(
      'boutique-ca',
      "Chiffre d'affaires par mois",
      'sqlite',
      "SELECT strftime('%Y-%m', ordered_at) AS mois, round(sum(total), 2) AS chiffre\nFROM orders\nWHERE status <> 'annulée'\nGROUP BY mois\nORDER BY mois",
    ),
    folder: 'Boutique/Ventes',
  },
];

/**
 * Bibliothèque d'équipe de la démonstration (en mémoire, comme si un dépôt Git était cloné) :
 * identifiants = chemins des fichiers, comme le moteur (`library.rs`).
 */
let library: Snippet[] = [
  {
    id: 'team:Oracle/Sessions bloquantes.sql',
    name: 'Sessions bloquantes',
    sql: 'SELECT s.sid, s.serial#, s.username, s.blocking_session, s.seconds_in_wait, s.event\nFROM v$session s\nWHERE s.blocking_session IS NOT NULL\nORDER BY s.seconds_in_wait DESC',
    folder: 'Oracle',
    provider: 'oracle',
    connectionId: '',
    description: 'Qui bloque qui, depuis combien de temps',
    icon: 'lucide:lock',
    color: 'red',
    createdAt: 0,
    updatedAt: 0,
  },
  {
    id: 'team:Commun/Lignes par table.sql',
    name: 'Lignes par table',
    sql: 'SELECT COUNT(*) AS lignes FROM ${table}',
    folder: 'Commun',
    provider: null,
    connectionId: '',
    createdAt: 0,
    updatedAt: 0,
  },
];

export const demoLibrary = () => library;

/** Source « base de données » de la démonstration : table créée à la demande. */
export const demoDbLibrary = { created: false };

/** Nom de fichier sans caractère interdit, comme le moteur. */
const safePart = (text: string) =>
  text
    .trim()
    .replace(/[<>:"/\\|?*]/g, '_')
    .replace(/^[. ]+|[. ]+$/g, '') || 'snippet';

export function saveDemoLibrary(snippet: Snippet): Snippet {
  const folder = (snippet.folder ?? '')
    .split('/')
    .filter((p) => p.trim())
    .map(safePart);
  const path = [...folder, `${safePart(snippet.name)}.sql`].join('/');
  const saved: Snippet = {
    ...snippet,
    id: `team:${path}`,
    folder: folder.length ? folder.join('/') : null,
    connectionId: '',
    library: undefined,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  library = [...library.filter((s) => s.id !== snippet.id && s.id !== saved.id), saved];
  return saved;
}

export function deleteDemoLibrary(id: string) {
  library = library.filter((s) => s.id !== id);
}
