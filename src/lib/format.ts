import { t, currentLocale } from '../i18n';
import {
  isFileProvider,
  type CellValue,
  type Provider,
  type SavedConnection,
  type ValueKind,
} from './types';
import { binaryLiteral } from './binaryText';
import { isTnsAlias } from './tns';

/** Durée lisible : « 12 ms », « 1,4 s ». */
export function formatDuration(ms: number): string {
  if (ms < 1) return t('common.ms', { value: ms.toFixed(2) });
  if (ms < 1000) return t('common.ms', { value: Math.round(ms) });
  const seconds = (ms / 1000).toLocaleString(currentLocale(), { maximumFractionDigits: 1 });
  return t('common.seconds', { value: seconds });
}

/** Temps écoulé d'une opération en cours : « 4,2 s », puis « 2 min 05 s », « 1 h 02 min ». */
export function formatElapsed(ms: number): string {
  if (ms < 60_000)
    return t('common.seconds', {
      value: (ms / 1000).toLocaleString(currentLocale(), {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }),
    });
  const total = Math.floor(ms / 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  if (total < 3600)
    return t('common.minutesSeconds', {
      minutes: Math.floor(total / 60),
      seconds: pad(total % 60),
    });
  return t('common.hoursMinutes', {
    hours: Math.floor(total / 3600),
    minutes: pad(Math.floor(total / 60) % 60),
  });
}

/** Nombre compact pour les coûts et lignes estimées (1 234, 12,5 k, 3,1 M). */
export function formatCompact(value: number | undefined): string {
  if (value === undefined) return '';
  return value.toLocaleString(currentLocale(), {
    notation: Math.abs(value) >= 100_000 ? 'compact' : 'standard',
    maximumFractionDigits: value < 10 ? 2 : value < 1000 ? 1 : 0,
  });
}

/** « il y a 3 heures ». */
export function relativeTime(at: number, now = Date.now()): string {
  const minutes = Math.round((now - at) / 60_000);
  if (minutes < 1) return t('home.ago.now');
  if (minutes < 60) return t('home.ago.minutes', { count: minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 24) return t('home.ago.hours', { count: hours });
  return t('home.ago.days', { count: Math.round(hours / 24) });
}

/** Texte d'une cellule pour la copie (NULL : vide). */
export const cellText = (value: CellValue) => (value === null ? '' : String(value));

/** Lignes en texte tabulé (collage dans Excel). */
export function toTsv(header: string[] | null, rows: CellValue[][]): string {
  const clean = (v: CellValue) => cellText(v).replace(/[\t\n\r]+/g, ' ');
  const lines = rows.map((r) => r.map(clean).join('\t'));
  return (header ? [header.join('\t'), ...lines] : lines).join('\n');
}

/** Littéral SQL d'une valeur (copie en INSERT). */
export function sqlLiteral(value: CellValue): string {
  if (value === null) return 'NULL';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'boolean') return value ? '1' : '0';
  return `'${value.replace(/'/g, "''")}'`;
}

/**
 * Valeurs d'une colonne sur une ligne, séparées par des virgules (une liste IN (…)) : textes
 * et dates entre `quote` (apostrophes ou guillemets, doublés à l'intérieur), nombres et
 * booléens tels quels, NULL pour une valeur absente.
 */
export function columnList(
  values: CellValue[],
  kind: ValueKind,
  quote: "'" | '"',
  provider?: Provider,
): string {
  const number = /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i;
  // MySQL et MariaDB lisent `\` comme un échappement : doublé, sinon `\'` fermerait la chaîne.
  const backslash = provider === 'mysql' || provider === 'mariadb';
  return values
    .map((value) => {
      if (value === null) return 'NULL';
      if (typeof value === 'number' || typeof value === 'boolean') return String(value);
      if (kind === 'number' && number.test(value.trim())) return value.trim();
      // Valeur binaire courte : littéral binaire de la base (HEXTORAW('…'), 0x…, X'…').
      const binary = kind === 'binary' && provider ? binaryLiteral(provider, value) : null;
      if (binary !== null) return binary;
      const text = backslash ? value.replace(/\\/g, '\\\\') : value;
      return `${quote}${text.split(quote).join(quote + quote)}${quote}`;
    })
    .join(', ');
}

/** Adresse affichée d'une connexion : fichier (SQLite, DuckDB), sinon serveur/base. */
export function connectionTarget(c: SavedConnection) {
  if (isFileProvider(c.provider)) return c.file;
  const port = c.port ? `:${c.port}` : '';
  // Oracle : « / » en authentification du système, privilège à la manière de SQL*Plus.
  const user =
    (c.provider === 'oracle' && c.integrated ? '/' : c.username) +
    (c.provider === 'oracle' && c.privilege ? ` as ${c.privilege.toUpperCase()}` : '');
  // Alias TNS : compte@ALIAS, comme dans SQL*Plus (l'hôte suit le tnsnames.ora).
  if (c.provider === 'oracle' && isTnsAlias(c.connectionString))
    return `${user ? `${user}@` : ''}${c.connectionString?.trim()}`;
  // Chaîne sans hôte reconnu : la chaîne elle-même.
  if (!c.host && c.connectionString) return c.connectionString;
  // Alias TNS d'un import resté dans « base » (fichier introuvable alors) : compte@ALIAS.
  if (c.provider === 'oracle' && !c.host.trim() && isTnsAlias(c.database))
    return `${user ? `${user}@` : ''}${c.database.trim()}`;
  // Oracle par SID : « hôte:port:SID », comme l'écrivent JDBC et SQL Developer.
  const sep = c.provider === 'oracle' && c.sid ? ':' : '/';
  return `${user ? `${user}@` : ''}${c.host}${port}${c.database ? `${sep}${c.database}` : ''}`;
}
