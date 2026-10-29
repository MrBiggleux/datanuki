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
