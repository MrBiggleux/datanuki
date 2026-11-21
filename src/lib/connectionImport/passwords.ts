// Mots de passe des connexions importées : ceux que l'outil d'origine n'a pas donnés sont
// demandés une fois par compte (« APP_USER » sur douze bases : un seul mot de passe), et ceux
// d'un fichier `.pgpass` / `pgpass.conf` complètent les connexions PostgreSQL. Les mots de
// passe trouvés restent dans le moteur : ici, seulement leurs jetons (`import-secret:…`).
// Module testé (`passwords.test.ts`).

import { needsPassword, type Provider } from '../types';
import type { ImportedConnection } from './common';

/** Compte dont les connexions importées n'ont pas de mot de passe. */
export interface MissingAccount {
  /** Clé de regroupement (nom du compte sans casse). */
  key: string;
  /** Nom du compte tel qu'écrit dans la première connexion. */
  username: string;
  /** Connexions concernées (clés de l'import). */
  connections: string[];
  /** Bases concernées, sans doublon, dans l'ordre d'apparition. */
  providers: Provider[];
}

/** Clé du compte d'une connexion : son nom, casse ignorée (Oracle ne la distingue pas). */
export const accountKey = (c: ImportedConnection) => c.config.username.trim().toLowerCase();

/**
 * Comptes à qui il manque un mot de passe, parmi les connexions choisies : ni mot de passe
 * trouvé (ou repris), ni authentification intégrée, ni base fichier ; une connexion sans compte
 * (alias TNS sans compte commun) n'en a pas à saisir ici.
 */
export function missingAccounts(
  connections: ImportedConnection[],
  chosen: ReadonlySet<string>,
  keepFound: boolean,
): MissingAccount[] {
  const byKey = new Map<string, MissingAccount>();
  for (const c of connections) {
    if (!chosen.has(c.key) || c.unsupported) continue;
    if (c.secret && keepFound) continue;
    if (!needsPassword(c.config) || c.config.provider === 'salesforce') continue;
    const key = accountKey(c);
    if (!key) continue;
    const account = byKey.get(key) ?? {
      key,
      username: c.config.username.trim(),
      connections: [],
      providers: [],
    };
    account.connections.push(c.key);
    if (!account.providers.includes(c.config.provider)) account.providers.push(c.config.provider);
    byKey.set(key, account);
  }
  return [...byKey.values()];
}

/**
 * Mot de passe enregistré pour une connexion importée : celui de l'outil (s'il est repris :
 * son jeton, que le moteur remplace par le mot de passe), sinon celui saisi pour son compte.
 */
export function passwordFor(
  c: ImportedConnection,
  typed: Readonly<Record<string, string>>,
  keepFound: boolean,
): string | undefined {
  if (c.secret && keepFound) return c.secret;
  const value = typed[accountKey(c)];
  return value ? value : undefined;
}

/* ── .pgpass ──────────────────────────────────────────────────────────────── */

/**
 * Ligne du `.pgpass` du poste, lue par le moteur (voisin `pgpass.json`) : motifs
 * `hôte:port:base:compte` et jeton du mot de passe.
 */
export interface PgpassEntry {
  fields: [string, string, string, string];
  secret: string;
}

/** Lignes du voisin `pgpass.json` (vide s'il manque ou se lit mal). */
export function pgpassEntries(json: string | undefined): PgpassEntry[] {
  try {
    const value: unknown = json ? JSON.parse(json) : [];
    return Array.isArray(value)
      ? value.filter(
          (e): e is PgpassEntry =>
            Array.isArray((e as PgpassEntry)?.fields) &&
            (e as PgpassEntry).fields.length === 4 &&
            typeof (e as PgpassEntry).secret === 'string',
        )
      : [];
  } catch {
    return [];
  }
}

/**
 * Jeton du mot de passe d'une connexion PostgreSQL d'après `.pgpass`, comme libpq : première ligne qui
 * correspond, `*` pour n'importe quelle valeur ; base absente : celle du compte (« postgres »
 * pour libpq quand rien n'est donné, ici le nom du compte comme le fait psql).
 */
export function pgpassPassword(
  entries: PgpassEntry[],
  c: { host: string; port: number | null; database: string; username: string },
): string | undefined {
  const host = c.host.trim() || 'localhost';
  const wanted = [
    host,
    String(c.port ?? 5432),
    c.database.trim() || c.username.trim(),
    c.username.trim(),
  ];
  const same = (pattern: string, value: string, i: number) =>
    pattern === '*' ||
    pattern === value ||
    // libpq : « localhost » vaut aussi pour une connexion locale par socket.
    (i === 0 && pattern === 'localhost' && (value === '127.0.0.1' || value === '::1'));
  return entries.find((e) => e.fields.every((p, i) => same(p, wanted[i], i)))?.secret;
}

/** Connexions PostgreSQL sans mot de passe complétées par `.pgpass`. */
export function withPgpass(connections: ImportedConnection[], entries: PgpassEntry[]) {
  if (!entries.length) return connections;
  return connections.map((c) => {
    if (c.secret || c.config.provider !== 'postgres' || !c.config.username) return c;
    const secret = pgpassPassword(entries, c.config);
    return secret ? { ...c, secret } : c;
  });
}
