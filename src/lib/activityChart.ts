// Graphique en direct du centre d'activité (#110, phase 3) : à chaque lecture des sessions du
// serveur (toutes les 5 s, panneau ouvert), les sessions actives sont comptées par famille de ce
// qu'elles font ou attendent (processeur, disque, verrous, validations, réseau, autres), comme
// le graphique des sessions actives d'Oracle Enterprise Manager. Sans état, testé
// (`activityChart.test.ts`) : familles par base, échantillon, historique borné, tracé.
//
// Rien de plus n'est lu sur le serveur : le graphique vient de la liste des sessions déjà lue
// par `Driver::activity`. Oracle donne le dernier évènement attendu même quand la session est
// revenue sur le processeur (V$SESSION.EVENT) : la répartition y est approchée.

import type { ActivitySession, Provider } from './types';

/** Familles du graphique, dans l'ordre d'empilement (du bas vers le haut). */
export const ACTIVITY_FAMILIES = ['cpu', 'io', 'commit', 'network', 'other', 'lock'] as const;
export type ActivityFamily = (typeof ACTIVITY_FAMILIES)[number];

/** Couleur de chaque famille : variables de série des thèmes, attachées à la famille. */
export const FAMILY_COLORS: Record<ActivityFamily, string> = {
  cpu: 'var(--chart-3)',
  io: 'var(--chart-1)',
  commit: 'var(--chart-4)',
  network: 'var(--chart-7)',
  other: 'var(--chart-5)',
  lock: 'var(--chart-8)',
};

function postgresFamily(wait: string): ActivityFamily {
  const [type, event = ''] = wait.split(':');
  if (/^(Lock|BufferPin)$/i.test(type)) return 'lock';
  if (/^WAL/i.test(event) || /^(SyncRep)$/i.test(event)) return 'commit';
  if (/^IO$/i.test(type)) return 'io';
  if (/^Client$/i.test(type)) return 'network';
  if (/^CPU$/i.test(type)) return 'cpu';
  return 'other';
}

function sqlServerFamily(wait: string): ActivityFamily {
  if (/^LCK_/i.test(wait)) return 'lock';
  if (/^(PAGEIOLATCH|IO_COMPLETION|ASYNC_IO|BACKUPIO|WRITE_COMPLETION)/i.test(wait)) return 'io';
  if (/^(WRITELOG|LOGBUFFER|HADR_SYNC_COMMIT)/i.test(wait)) return 'commit';
  if (/^ASYNC_NETWORK_IO/i.test(wait)) return 'network';
  if (/^(SOS_SCHEDULER_YIELD|CXPACKET|CXCONSUMER|CXSYNC|THREADPOOL)/i.test(wait)) return 'cpu';
  return 'other';
}

function oracleFamily(wait: string): ActivityFamily {
  if (/^(enq: |library cache (lock|pin)|row cache lock|cursor: pin)/i.test(wait)) return 'lock';
  if (/^log file/i.test(wait)) return 'commit';
  if (/^(db file|direct path|read by other session|free buffer|control file|cell )/i.test(wait))
    return 'io';
  if (/^SQL\*Net/i.test(wait)) return 'network';
  if (/^(ON CPU|resmgr:cpu)/i.test(wait)) return 'cpu';
  return 'other';
}

/** MySQL, MariaDB : l'état du fil (PROCESSLIST.STATE), pas un évènement d'attente. */
function mysqlFamily(wait: string): ActivityFamily {
  if (/lock/i.test(wait)) return 'lock';
  if (/(commit|binlog|flush)/i.test(wait)) return 'commit';
  if (/(sending to client|reading from net|writing to net)/i.test(wait)) return 'network';
  if (/(on disk|reading file|tmp table)/i.test(wait)) return 'io';
  return 'cpu';
}

/** Famille d'une session active : bloquée par un verrou, sinon d'après ce qu'elle attend. */
export function activityFamily(
  provider: Provider,
  session: Pick<ActivitySession, 'wait' | 'blockedBy'>,
): ActivityFamily {
  if (session.blockedBy.length) return 'lock';
  const wait = session.wait?.trim() ?? '';
  if (!wait) return 'cpu';
  switch (provider) {
    case 'postgres':
      return postgresFamily(wait);
    case 'sql-server':
      return sqlServerFamily(wait);
    case 'oracle':
      return oracleFamily(wait);
    case 'mysql':
    case 'mariadb':
      return mysqlFamily(wait);
    default:
      return 'other';
  }
}

/** Un point du graphique : sessions actives par famille, à un instant. */
export interface ActivitySample {
  /** Instant de la lecture (ms). */
  at: number;
  counts: Record<ActivityFamily, number>;
  /** Sessions ouvertes (actives ou non), la connexion de Datanuki exclue. */
  sessions: number;
  /** Sessions bloquées par un verrou. */
  blocked: number;
}

export const emptyCounts = (): Record<ActivityFamily, number> => ({
  cpu: 0,
  io: 0,
  commit: 0,
  network: 0,
  other: 0,
  lock: 0,
});

/** Échantillon d'une lecture : la connexion de Datanuki qui lit la liste ne compte pas. */
export function activitySample(
  provider: Provider,
  sessions: ActivitySession[],
  at: number,
): ActivitySample {
  const counts = emptyCounts();
  let total = 0;
  let blocked = 0;
  for (const s of sessions) {
    if (s.current) continue;
    total++;
    if (s.blockedBy.length) blocked++;
    if (s.active || s.blockedBy.length) counts[activityFamily(provider, s)]++;
  }
  return { at, counts, sessions: total, blocked };
}

/** Sessions actives d'un échantillon. */
export const activeCount = (sample: ActivitySample) =>
  ACTIVITY_FAMILIES.reduce((sum, f) => sum + sample.counts[f], 0);

/** Historique gardé par connexion. */
export const HISTORY_MS = 15 * 60_000;

/** Historique avec un nouvel échantillon, sans ceux sortis de la fenêtre gardée. */
export function appendSample(
  list: readonly ActivitySample[],
  sample: ActivitySample,
  keepMs = HISTORY_MS,
): ActivitySample[] {
  return [...list.filter((s) => s.at > sample.at - keepMs && s.at < sample.at), sample];
}

/** Maximum de l'axe : entier « rond » au-dessus du plus grand total (2 au moins). */
export function niceMax(value: number): number {
  if (value <= 2) return 2;
  for (const step of [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000])
    if (value <= step * 4) return Math.ceil(value / step) * step;
  return Math.ceil(value / 1000) * 1000;
}

export interface ChartFrame {
  from: number;
  to: number;
  width: number;
  height: number;
  /** Écart au-delà duquel deux points ne sont pas reliés (panneau fermé entre-temps). */
  gapMs: number;
}

export interface ChartArea {
  family: ActivityFamily;
  /** Tracé SVG de la bande (une figure par suite de points reliés). */
  path: string;
}

/** Suites de points reliés : coupées là où l'écart dépasse `gapMs`. */
export function runsOf(samples: readonly ActivitySample[], gapMs: number): ActivitySample[][] {
  const runs: ActivitySample[][] = [];
  let run: ActivitySample[] = [];
  for (const s of samples) {
    if (run.length && s.at - run[run.length - 1].at > gapMs) {
      runs.push(run);
      run = [];
    }
    run.push(s);
  }
  if (run.length) runs.push(run);
  return runs;
}

const round = (n: number) => Math.round(n * 10) / 10;

/**
 * Bandes empilées du graphique (une par famille, du bas vers le haut) et maximum de l'axe.
 * Un point seul est élargi d'une demi-période de part et d'autre, pour rester visible.
 */
export function stackedAreas(
  samples: readonly ActivitySample[],
  frame: ChartFrame,
): { areas: ChartArea[]; max: number } {
  const visible = samples.filter((s) => s.at >= frame.from - frame.gapMs && s.at <= frame.to);
  const max = niceMax(Math.max(0, ...visible.map(activeCount)));
  const span = Math.max(1, frame.to - frame.from);
  const x = (at: number) =>
    round(Math.min(frame.width, Math.max(0, ((at - frame.from) / span) * frame.width)));
  const y = (value: number) => round(frame.height - (value / max) * frame.height);
  const runs = runsOf(visible, frame.gapMs);
  const areas = ACTIVITY_FAMILIES.map((family, index) => {
    const below = ACTIVITY_FAMILIES.slice(0, index);
    const parts = runs.map((run) => {
      const points = run.length === 1 ? widen(run[0], frame.gapMs / 5) : run;
      const base = (s: ActivitySample) => below.reduce((sum, f) => sum + s.counts[f], 0);
      const top = points.map((s) => `${x(s.at)},${y(base(s) + s.counts[family])}`);
      const bottom = [...points].reverse().map((s) => `${x(s.at)},${y(base(s))}`);
      return `M${top.join('L')}L${bottom.join('L')}Z`;
    });
    return { family, path: parts.join('') };
  });
  return { areas, max };
}

/** Un point seul, élargi en deux points pour former une bande. */
const widen = (s: ActivitySample, half: number) => [
  { ...s, at: s.at - half },
  { ...s, at: s.at + half },
];

/** Échantillon le plus proche d'un instant (survol du graphique), dans la limite de `gapMs`. */
export function sampleNear(
  samples: readonly ActivitySample[],
  at: number,
  gapMs: number,
): ActivitySample | null {
  let best: ActivitySample | null = null;
  for (const s of samples)
    if (Math.abs(s.at - at) <= gapMs && (!best || Math.abs(s.at - at) < Math.abs(best.at - at)))
      best = s;
  return best;
}
