// « Nouvelle base » : sortes de bases que Datanuki sait créer, et connexions dont le serveur
// peut en recevoir une (fonctions pures, testées).

import { createDatabase, databaseNameProblem, SERVER_DATABASES } from './ddl/database';
import { needsPassword, type Provider, type SavedConnection } from './types';

export { createDatabase, databaseNameProblem };

/** Fichier local, ou base d'un serveur déjà connu. */
export type NewDatabaseKind = 'sqlite' | 'duckdb' | 'server';

export type ServerRefusal = 'provider' | 'read-only' | 'password';

/** Pourquoi une connexion ne peut pas créer de base (`null` : elle le peut). */
export function serverRefusal(
  c: Pick<
    SavedConnection,
    'provider' | 'readOnly' | 'hasPassword' | 'integrated' | 'connectionString' | 'entra'
  >,
): ServerRefusal | null {
  if (!SERVER_DATABASES.includes(c.provider)) return 'provider';
  if (c.readOnly) return 'read-only';
  return needsPassword(c) && !c.hasPassword ? 'password' : null;
}

/** Nom de fichier proposé : celui de la base, sans ce qu'un système refuserait. */
export function databaseFileName(provider: Provider, name: string): string {
  const stem = name
    .trim()
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f<>:"/\\|?*]+/g, '_')
    .replace(/[. ]+$/, '');
  return `${stem || 'base'}.${provider === 'duckdb' ? 'duckdb' : 'sqlite'}`;
}
