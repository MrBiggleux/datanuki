import { create } from 'zustand';
import type { ExecOutcome, Plan, Row } from '../lib/types';

/**
 * Exécution d'une instruction dans une feuille : un onglet de résultats. Une instruction seule
 * exécutée de nouveau remplace l'onglet affiché (comme SQL Developer ou Toad) ; un onglet
 * épinglé reste, comme les résultats d'un script, jusqu'à `MAX_RUNS`.
 */
export interface Run {
  id: number;
  /** Exécution (bouton, raccourci) dont l'instruction fait partie. */
  batch: number;
  /** Numéro de l'instruction dans le script (à partir de 1). */
  index: number;
  /** Numéro du jeu de résultats, quand l'instruction en renvoie plusieurs (à partir de 1). */
  set?: number;
  sql: string;
  status: 'running' | 'done' | 'error';
  outcome?: ExecOutcome;
  /** Lignes déjà lues (première page, puis la suite en arrière-plan). */
  rows: Row[];
  error?: unknown;
  startedAt: number;
  /** Requête relue sans limite par « Toutes les lignes » (absente : pas une simple lecture). */
  query?: string;
  /** Toutes les lignes en cours de lecture. */
  fetching?: boolean;
  /** Début de la lecture de toutes les lignes (temps écoulé affiché). */
  fetchStartedAt?: number;
  /** Épinglé : jamais remplacé par une nouvelle exécution, ni fermé faute de place. */
  pinned?: boolean;
}

/** Onglets de résultats gardés au plus, par feuille (les plus anciens sont fermés). */
export const MAX_RUNS = 20;

/**
 * Onglets gardés au début d'une exécution : les jeux de résultats ; les instructions sans
 * résultat (UPDATE, CREATE…) et les erreurs de l'exécution précédente sont retirées.
 */
export function keptRuns(runs: Run[]): { runs: Run[]; removed: Run[] } {
  const keep = (r: Run) => r.status === 'done' && !!r.outcome?.resultId;
  return { runs: runs.filter(keep), removed: runs.filter((r) => !keep(r)) };
}

const sameSql = (a: string, b: string) =>
  a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim();

/** Même instruction d'une même exécution (ses jeux de résultats). */
const sameStatement = (a: Run, b: Run) => a.batch === b.batch && a.index === b.index;

/**
 * Ajoute l'onglet d'une instruction, à la place, dans l'ordre :
 * - de la même requête (même jeu) d'une exécution précédente : réexécuter un SELECT met son
 *   onglet à jour ;
 * - sinon de l'onglet `replace` (celui affiché quand une instruction seule est exécutée de
 *   nouveau, même modifiée), avec ses autres jeux de résultats ;
 * - sinon à la suite (après les jeux déjà là de la même instruction).
 * Un onglet épinglé n'est jamais remplacé. Au-delà de `max`, les plus anciens onglets non
 * épinglés des exécutions précédentes sont retirés.
 */
export function withRun(
  runs: Run[],
  run: Run,
  replace?: number,
  max = MAX_RUNS,
): { runs: Run[]; removed: Run[] } {
  const removed: Run[] = [];
  const replaceable = (r: Run) => r.batch !== run.batch && !r.pinned;
  let at = runs.findIndex(
    (r) => replaceable(r) && (r.set ?? 1) === (run.set ?? 1) && sameSql(r.sql, run.sql),
  );
  let next = runs;
  if (at < 0 && replace !== undefined && (run.set ?? 1) === 1) {
    at = runs.findIndex((r) => r.id === replace && replaceable(r));
    if (at >= 0) {
      // Ses autres jeux de résultats partent avec lui.
      const target = runs[at];
      const siblings = (r: Run) => r !== target && sameStatement(r, target) && !r.pinned;
      removed.push(...runs.filter(siblings));
      next = runs.filter((r) => !siblings(r));
      at = next.indexOf(target);
    }
  }
  if (at >= 0) {
    removed.push(next[at]);
    next = next.map((r, i) => (i === at ? run : r));
  } else {
    // Jeu suivant d'une instruction : à côté des précédents.
    const last = next.findLastIndex((r) => sameStatement(r, run));
    next = last < 0 ? [...next, run] : [...next.slice(0, last + 1), run, ...next.slice(last + 1)];
  }
  while (next.length > max) {
    const oldest = next.findIndex(replaceable);
    if (oldest < 0) break;
    removed.push(next[oldest]);
    next = next.filter((_, i) => i !== oldest);
  }
  return { runs: next, removed };
}

export interface ConsoleLine {
  id: number;
  at: number;
  level: 'info' | 'ok' | 'error' | 'notice';
  text: string;
  detail?: string;
  sql?: string;
}

export interface PlanState {
  status: 'loading' | 'done' | 'error';
  sql: string;
  analyze: boolean;
  plan?: Plan;
  /** Plan de l'historique (`plans`) affiché. */
  id?: number;
  error?: unknown;
}

/** Plan calculé gardé dans l'historique de la feuille (comparaison de deux plans). */
export interface PlanRecord {
  id: number;
  sql: string;
  analyze: boolean;
  plan: Plan;
  at: number;
}

/** Plans gardés au plus par feuille. */
export const MAX_PLANS = 10;

export interface SheetResults {
  runs: Run[];
  activeRun: number;
  running: boolean;
  console: ConsoleLine[];
  plan?: PlanState;
  /** Plans calculés, du plus récent au plus ancien (le premier est celui affiché). */
  plans?: PlanRecord[];
}

const EMPTY: SheetResults = {
  runs: [],
  activeRun: 0,
  running: false,
  console: [],
};

interface ResultsState {
  bySheet: Record<string, SheetResults>;
  patch: (sheetId: string, patch: Partial<SheetResults>) => void;
  patchRun: (sheetId: string, runId: number, patch: Partial<Run>) => void;
  /**
   * Ajoute l'onglet d'une instruction (voir `withRun`, `replace` : onglet à remplacer), affiché ;
   * renvoie ceux retirés.
   */
  addRun: (sheetId: string, run: Run, replace?: number) => Run[];
  /** Retire des onglets de résultats ; renvoie ceux retirés. */
  removeRuns: (sheetId: string, remove: (run: Run) => boolean) => Run[];
  appendRows: (sheetId: string, runId: number, rows: Row[]) => void;
  log: (sheetId: string, line: Omit<ConsoleLine, 'id' | 'at'>) => void;
}

let counter = 0;
export const nextId = () => ++counter;

const MAX_CONSOLE = 500;

export const useResults = create<ResultsState>()((set) => {
  const update = (sheetId: string, f: (r: SheetResults) => Partial<SheetResults>) =>
    set((s) => {
      const current = s.bySheet[sheetId] ?? EMPTY;
      return { bySheet: { ...s.bySheet, [sheetId]: { ...current, ...f(current) } } };
    });
  return {
    bySheet: {},
    patch: (sheetId, patch) => update(sheetId, () => patch),
    patchRun: (sheetId, runId, patch) =>
      update(sheetId, (r) => ({
        runs: r.runs.map((x) => (x.id === runId ? { ...x, ...patch } : x)),
      })),
    addRun: (sheetId, run, replace) => {
      let removed: Run[] = [];
      update(sheetId, (r) => {
        const next = withRun(r.runs, run, replace);
        removed = next.removed;
        return { runs: next.runs, activeRun: run.id };
      });
      return removed;
    },
    removeRuns: (sheetId, remove) => {
      let removed: Run[] = [];
      update(sheetId, (r) => {
        removed = r.runs.filter(remove);
        const runs = r.runs.filter((x) => !remove(x));
        // Onglet affiché fermé : son voisin le remplace.
        const index = r.runs.findIndex((x) => x.id === r.activeRun);
        const activeRun = runs.some((x) => x.id === r.activeRun)
          ? r.activeRun
          : (runs[Math.min(Math.max(index, 0), runs.length - 1)]?.id ?? 0);
        return { runs, activeRun };
      });
      return removed;
    },
    appendRows: (sheetId, runId, rows) =>
      update(sheetId, (r) => ({
        runs: r.runs.map((x) => (x.id === runId ? { ...x, rows: x.rows.concat(rows) } : x)),
      })),
    log: (sheetId, line) =>
      update(sheetId, (r) => ({
        console: [...r.console, { ...line, id: nextId(), at: Date.now() }].slice(-MAX_CONSOLE),
      })),
  };
});

export const resultsOf = (sheetId: string) => useResults.getState().bySheet[sheetId] ?? EMPTY;
export const EMPTY_RESULTS = EMPTY;
