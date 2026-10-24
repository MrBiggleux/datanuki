import { t, currentLocale } from '../i18n';
import { isFileProvider, type CellValue, type SavedConnection } from './types';

/** Durée lisible : « 12 ms », « 1,4 s ». */
export function formatDuration(ms: number): string {
  if (ms < 1) return t('common.ms', { value: ms.toFixed(2) });
  if (ms < 1000) return t('common.ms', { value: Math.round(ms) });
  const seconds = (ms / 1000).toLocaleString(currentLocale(), { maximumFractionDigits: 1 });
  return t('common.seconds', { value: seconds });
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

/** Adresse affichée d'une connexion : fichier (SQLite, DuckDB), sinon serveur/base. */
export function connectionTarget(c: SavedConnection) {
  if (isFileProvider(c.provider)) return c.file;
  const port = c.port ? `:${c.port}` : '';
  return `${c.username ? `${c.username}@` : ''}${c.host}${port}${c.database ? `/${c.database}` : ''}`;
}
