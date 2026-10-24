import { create } from 'zustand';
import type { ExecOutcome, Plan, Row } from '../lib/types';

export type ResultsPanel = 'results' | 'console' | 'plan' | 'history';

/** Exécution d'une instruction dans une feuille. */
export interface Run {
  id: number;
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
  error?: unknown;
}

export interface SheetResults {
  runs: Run[];
  activeRun: number;
  running: boolean;
  panel: ResultsPanel;
  console: ConsoleLine[];
  plan?: PlanState;
}

const EMPTY: SheetResults = {
  runs: [],
  activeRun: 0,
  running: false,
  panel: 'results',
  console: [],
};

interface ResultsState {
  bySheet: Record<string, SheetResults>;
  patch: (sheetId: string, patch: Partial<SheetResults>) => void;
  patchRun: (sheetId: string, runId: number, patch: Partial<Run>) => void;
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
