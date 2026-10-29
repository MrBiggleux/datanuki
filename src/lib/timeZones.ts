// Dates avec fuseau horaire (timestamptz de PostgreSQL et DuckDB, TIMESTAMP WITH (LOCAL)
// TIME ZONE d'Oracle, datetimeoffset de SQL Server) : le moteur les envoie avec un décalage
// explicite (« 2026-10-21 06:30:00+00:00 ») ; la grille les montre dans le fuseau du poste
// (réglage `localTimes`), la valeur stockée restant en infobulle. Module testé
// (`timeZones.test.ts`).

/** Le type d'une colonne porte-t-il un instant avec fuseau ? (pas TIME WITH TIME ZONE) */
export const isZonedType = (typeName: string) =>
  /^(timestamptz|datetimeoffset)\b|^timestamp.*with (local )?time zone/i.test(typeName.trim());

const ZONED =
  /^(-?\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2})(\.\d+)?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)$/i;

/** Instant d'un texte daté avec décalage, et sa fraction de seconde telle qu'écrite. */
export function parseZoned(text: string): { epoch: number; fraction: string } | null {
  const m = ZONED.exec(text.trim());
  if (!m) return null;
  const [, year, month, day, hour, minute, second = '0', fraction = '', zone] = m;
  const date = new Date(0);
  // setUTCFullYear : les années avant 100 ne sont pas prises pour 19xx.
  date.setUTCFullYear(Number(year), Number(month) - 1, Number(day));
  date.setUTCHours(Number(hour), Number(minute), Number(second), 0);
  let offset = 0;
  if (zone.toUpperCase() !== 'Z') {
    const digits = zone.slice(1).replace(':', '');
    offset =
      (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2) || 0)) * (zone[0] === '-' ? -1 : 1);
  }
  const epoch = date.getTime() - offset * 60_000;
  return Number.isNaN(epoch) ? null : { epoch, fraction };
}

const formatters = new Map<string, Intl.DateTimeFormat>();

/** Date et heure d'un instant dans un fuseau (celui du poste par défaut), et son décalage. */
function wallClock(epoch: number, timeZone?: string) {
  const key = timeZone ?? '';
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    formatters.set(key, formatter);
  }
  const parts = { year: '', month: '', day: '', hour: '', minute: '', second: '' };
  for (const part of formatter.formatToParts(epoch))
    if (part.type in parts) parts[part.type as keyof typeof parts] = part.value;
  const local = new Date(0);
  local.setUTCFullYear(Number(parts.year), Number(parts.month) - 1, Number(parts.day));
  local.setUTCHours(Number(parts.hour), Number(parts.minute), Number(parts.second), 0);
  const offset = Math.round((local.getTime() - Math.floor(epoch / 1000) * 1000) / 60_000);
  return { ...parts, offset };
}

/**
 * Texte daté avec décalage montré dans un fuseau (celui du poste par défaut), avec le
 * décalage de ce fuseau : « 2026-10-21 08:30:00.5+02:00 ». Texte non reconnu : tel quel.
 */
export function inTimeZone(text: string, timeZone?: string): string {
  const parsed = parseZoned(text);
  if (!parsed) return text;
  const c = wallClock(parsed.epoch, timeZone);
  const sign = c.offset < 0 ? '-' : '+';
  const abs = Math.abs(c.offset);
  const offset = `${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
  return `${c.year}-${c.month}-${c.day} ${c.hour}:${c.minute}:${c.second}${parsed.fraction}${offset}`;
}

/** Fuseau horaire du poste (« Europe/Paris »), pour l'infobulle. */
export const localTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
