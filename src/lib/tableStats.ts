// Statistiques de l'optimiseur d'une table, montrées dans la fenêtre de conception : date du
// dernier calcul (la plus récente, manuelle ou automatique), âge, et script pour les recalculer
// selon la base — ouvert dans une feuille, jamais exécuté d'office. Sans état, testé
// (`tableStats.test.ts`) ; lecture par `backend.tableStats` (`Driver::table_stats`).

import { qualifiedName } from './sql/ident';
import type { Provider, TableStats } from './types';

/** Date `AAAA-MM-JJ HH:MM:SS` (heure du serveur) lue comme une heure locale ; `null` sinon. */
export function statsTime(text: string | null | undefined): number | null {
  const m = text?.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return null;
  const [, y, mo, d, h, mi, s] = m.map(Number);
  const at = new Date(y, mo - 1, d, h, mi, s || 0).getTime();
  return Number.isNaN(at) ? null : at;
}

/** Dernier calcul : le plus récent du manuel et de l'automatique (PostgreSQL). */
export function lastAnalyzed(
  stats: TableStats,
): { text: string; at: number; auto: boolean } | null {
  const candidates = [
    { text: stats.analyzed, auto: false },
    { text: stats.autoAnalyzed, auto: true },
  ]
    .map((c) => ({ ...c, at: statsTime(c.text) }))
    .filter((c): c is { text: string; auto: boolean; at: number } => c.at !== null && !!c.text);
  candidates.sort((a, b) => b.at - a.at);
  return candidates[0] ?? null;
}

/** Âge au-delà duquel les statistiques sont signalées comme anciennes (30 jours). */
export const OLD_STATS_DAYS = 30;

/**
 * Statistiques à signaler : périmées selon la base, ou anciennes, ou une grande part de lignes
 * modifiées depuis le calcul (plus de 10 %, le seuil d'Oracle).
 */
export function statsWarning(stats: TableStats, now = Date.now()): 'stale' | 'old' | null {
  if (stats.stale) return 'stale';
  const last = lastAnalyzed(stats);
  if (
    stats.modified !== null &&
    stats.rows !== null &&
    stats.rows > 0 &&
    stats.modified > stats.rows / 10
  )
    return 'stale';
  if (last && now - last.at > OLD_STATS_DAYS * 86_400_000) return 'old';
  return null;
}

const literal = (text: string) => `'${text.replace(/'/g, "''")}'`;

/** Script qui recalcule les statistiques de la table ; `null` pour une base sans commande. */
export function gatherStatsScript(
  provider: Provider,
  schema: string,
  table: string,
): string | null {
  const name = qualifiedName(provider, { schema, name: table });
  switch (provider) {
    case 'oracle':
      // Noms tels qu'enregistrés (casse comprise) : DBMS_STATS les prend en littéraux.
      return `BEGIN\n  DBMS_STATS.GATHER_TABLE_STATS(ownname => ${literal(schema)}, tabname => ${literal(table)}, cascade => TRUE);\nEND;\n/`;
    case 'postgres':
      return `ANALYZE ${name};`;
    case 'sql-server':
      return `UPDATE STATISTICS ${name} WITH FULLSCAN;`;
    case 'mysql':
    case 'mariadb':
      return `ANALYZE TABLE ${name};`;
    default:
      return null;
  }
}
