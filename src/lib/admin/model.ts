// Écrans d'administration d'un serveur (#110, phase 3) : ce qu'ils lisent et ce qu'ils
// proposent. Sans état, testé (`parameters.test.ts`, `users.test.ts`, `jobs.test.ts`,
// `storage.test.ts`).
//
// Chaque section lit le catalogue du serveur par des requêtes marquées
// (`/* datanuki:admin <id> */`, reconnues par la démonstration) et rend des objets neutres ;
// une modification n'est jamais exécutée d'office : la section produit un script, affiché et
// confirmé avant d'être exécuté sur une session à part, ou ouvert dans une feuille.

import type { Provider } from '../types';

/** Sections de la feuille « Administration », dans l'ordre d'affichage. */
export const ADMIN_SECTIONS = ['parameters', 'users', 'jobs', 'storage'] as const;
export type AdminSection = (typeof ADMIN_SECTIONS)[number];

/** Bases dont chaque section sait lire le catalogue. */
const SECTION_PROVIDERS: Record<AdminSection, readonly Provider[]> = {
  parameters: ['postgres', 'sql-server', 'oracle', 'mysql', 'mariadb'],
  users: ['postgres', 'sql-server', 'oracle', 'mysql', 'mariadb'],
  jobs: ['postgres', 'sql-server', 'oracle', 'mysql', 'mariadb'],
  storage: ['postgres', 'sql-server', 'oracle', 'mysql', 'mariadb'],
};

export const adminSupported = (provider: Provider, section?: AdminSection) =>
  section
    ? SECTION_PROVIDERS[section].includes(provider)
    : ADMIN_SECTIONS.some((s) => SECTION_PROVIDERS[s].includes(provider));

/** Sections disponibles pour une base. */
export const sectionsFor = (provider: Provider) =>
  ADMIN_SECTIONS.filter((s) => SECTION_PROVIDERS[s].includes(provider));

/** Lectures des sections : leur marque dans les requêtes. */
export type AdminQueryId =
  | 'parameters'
  | 'principals'
  | 'memberships'
  | 'jobsProbe'
  | 'jobs'
  | 'jobRuns'
  | 'storage'
  | 'storageFiles';

/** Ce qu'une lecture sait du serveur. */
export interface AdminContext {
  provider: Provider;
  /** Version majeure (`majorVersion` du bilan), si lue. */
  version: number | null;
}

/** Requête marquée d'une section (reconnue dans les vues du serveur et par la démonstration). */
export const adminSql = (id: AdminQueryId, sql: string) =>
  `/* datanuki:admin ${id} */ ${sql.trim()}`;

/** Lecture d'une requête marquée. */
export const adminIdOf = (sql: string): AdminQueryId | null =>
  (/^\s*\/\* datanuki:admin (\w+) \*\//.exec(sql)?.[1] as AdminQueryId | undefined) ?? null;

/**
 * Script d'une modification : ses instructions, et les secrets qu'elles portent (mot de passe,
 * empreinte), masqués partout où le script s'affiche ou se garde (confirmation, historique).
 */
export interface AdminScript {
  statements: string[];
  secrets?: string[];
}

/** Masque affiché à la place d'un secret. */
export const SECRET_MASK = '********';

/** Texte sans ses secrets (chaque occurrence remplacée par le masque). */
export function maskSecrets(text: string, secrets: readonly string[] = []): string {
  let out = text;
  for (const secret of secrets) if (secret) out = out.split(secret).join(SECRET_MASK);
  return out;
}

/** Les instructions d'un script, secrets masqués. */
export const shownStatements = (script: AdminScript) =>
  script.statements.map((s) => maskSecrets(s, script.secrets));

/**
 * Découpe une liste de valeurs séparées par des virgules, sans couper entre guillemets ni
 * entre parenthèses ; espaces autour retirés.
 */
export function splitList(value: string): string[] {
  const out: string[] = [];
  let current = '';
  let quote: string | null = null;
  let depth = 0;
  for (const char of value) {
    if (quote) {
      if (char === quote) quote = null;
      current += char;
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    else if (char === '(') depth++;
    else if (char === ')') depth = Math.max(0, depth - 1);
    else if (char === ',' && depth === 0) {
      out.push(current.trim());
      current = '';
      continue;
    }
    current += char;
  }
  out.push(current.trim());
  return out.length === 1 ? out : out.filter((v) => v !== '');
}

/** Date d'une tâche ou d'une exécution : en heure locale si le serveur la donne en UTC (`Z`),
 * sinon telle quelle (heure du serveur). */
export function serverTime(locale: string, value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
}
