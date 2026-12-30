// CREATE DATABASE, dans la syntaxe de chaque serveur, et contrôle du nom choisi.

import { quoteIdent } from '../sql/ident';
import type { Provider } from '../types';

/** Bases qui se créent par une instruction sur un serveur déjà joignable. */
export const SERVER_DATABASES: Provider[] = ['postgres', 'sql-server', 'mysql', 'mariadb'];

/** Longueur d'un nom de base (octets pour PostgreSQL, caractères ailleurs). */
const MAX_NAME: Partial<Record<Provider, number>> = {
  postgres: 63,
  'sql-server': 128,
  mysql: 64,
  mariadb: 64,
};

/** Bases du serveur lui-même : jamais proposées comme nom. */
const SYSTEM_NAMES: Partial<Record<Provider, string[]>> = {
  postgres: ['postgres', 'template0', 'template1'],
  'sql-server': ['master', 'model', 'msdb', 'tempdb'],
  mysql: ['mysql', 'sys', 'information_schema', 'performance_schema'],
  mariadb: ['mysql', 'sys', 'information_schema', 'performance_schema'],
};

export type DatabaseNameProblem = 'empty' | 'long' | 'characters' | 'system';

/** Ce qui empêche de créer une base de ce nom (`null` : rien). */
export function databaseNameProblem(provider: Provider, name: string): DatabaseNameProblem | null {
  const text = name.trim();
  if (!text) return 'empty';
  const max = MAX_NAME[provider];
  const length = provider === 'postgres' ? new TextEncoder().encode(text).length : text.length;
  if (max && length > max) return 'long';
  // Le nom sert aussi de nom de dossier au serveur : ni chemin, ni caractère de contrôle.
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f/\\]/.test(text) || (max && /\.$/.test(text))) return 'characters';
  return SYSTEM_NAMES[provider]?.includes(text.toLowerCase()) ? 'system' : null;
}

/** Instruction qui crée la base ; `null` pour les bases qui n'en ont pas. */
export function createDatabase(provider: Provider, name: string): string | null {
  if (!SERVER_DATABASES.includes(provider)) return null;
  const statement = `CREATE DATABASE ${quoteIdent(provider, name.trim())}`;
  // MySQL : utf8mb4 dit, sinon un vieux serveur créerait la base en latin1.
  return provider === 'mysql' || provider === 'mariadb'
    ? `${statement} CHARACTER SET utf8mb4`
    : statement;
}
