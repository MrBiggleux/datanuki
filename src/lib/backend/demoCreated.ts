// Bases créées dans la démonstration (« Nouvelle base ») : aucun fichier ni serveur dans le
// navigateur, donc chaque connexion créée ouvre une base sql.js vide, présentée comme celle
// demandée. Seuls leurs identifiants sont gardés (stockage local).

import type { Provider, SavedConnection } from '../types';
import type { DemoDatabase } from './demoData';

const STORE_KEY = 'datanuki.demo.created';

const VERSIONS: Partial<Record<Provider, string>> = {
  sqlite: 'SQLite 3.49',
  duckdb: 'DuckDB 1.4.2',
  postgres: 'PostgreSQL 17.2',
  'sql-server': 'SQL Server 2022',
  mysql: 'MySQL 8.4',
  mariadb: 'MariaDB 11.4',
};

function read(): string[] {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY) ?? '[]') as string[];
  } catch {
    return [];
  }
}

/** Retient une base créée : chemin de son fichier, ou identifiant de sa connexion. */
export function rememberCreated(key: string) {
  localStorage.setItem(STORE_KEY, JSON.stringify([...new Set([...read(), key])]));
}

export const wasCreated = (key: string) => read().includes(key);

/** Schéma de départ d'une base neuve. */
export const createdSchema = (connection: Pick<SavedConnection, 'provider' | 'database'>) =>
  ({
    postgres: 'public',
    'sql-server': 'dbo',
    mysql: connection.database,
    mariadb: connection.database,
  })[connection.provider as string] ?? 'main';

/** Base de démonstration, vide, d'une connexion créée par « Nouvelle base ». */
export function createdDatabase(connection: SavedConnection | undefined): DemoDatabase | null {
  if (
    !connection ||
    !(wasCreated(connection.id) || (connection.file && wasCreated(connection.file)))
  )
    return null;
  return {
    connection,
    version: VERSIONS[connection.provider] ?? '',
    schema: createdSchema(connection),
    otherSchemas: [],
    script: () => ({ schema: '', rows: [] }),
    extra: [],
  };
}
