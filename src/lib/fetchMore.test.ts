import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExecOutcome, MoreRows, Row } from './types';

// Moteur simulé : une table de nombres ; `cursor` : la base garde la lecture ouverte.
const engine = { cursor: true, kept: 0, calls: [] as string[] };
const TOTAL = 2500;
const numbers = (from: number, to: number): Row[] =>
  Array.from({ length: Math.max(0, to - from) }, (_, i) => [from + i]);

vi.mock('./backend', () => ({
  backend: {
    kind: 'demo',
    loadWorkspace: vi.fn(async () => null),
    execute: vi.fn(async (_id: string, _sql: string, maxRows: number): Promise<ExecOutcome> => {
      engine.calls.push(`execute ${maxRows}`);
      engine.kept = Math.min(TOTAL, maxRows);
      return {
        resultId: 'relu',
        columns: [],
        firstRows: numbers(0, Math.min(engine.kept, 500)),
        rowCount: engine.kept,
        truncated: engine.kept < TOTAL,
        affected: null,
        messages: [],
        elapsedMs: 1,
      };
    }),
    fetchMore: vi.fn(async (id: string, count: number): Promise<MoreRows | null> => {
      engine.calls.push(`more ${id} ${count === Number.MAX_SAFE_INTEGER ? 'all' : count}`);
      if (!engine.cursor) return null;
      engine.kept = Math.min(TOTAL, engine.kept + count);
      return { rowCount: engine.kept, truncated: engine.kept < TOTAL, elapsedMs: 1 };
    }),
    resultPage: vi.fn(async (_id: string, offset: number, limit: number) =>
      numbers(offset, Math.min(engine.kept, offset + limit)),
    ),
    releaseResult: vi.fn(async (id: string) => void engine.calls.push(`release ${id}`)),
  },
}));

const { fetchAllRows, fetchMoreRows } = await import('./actions');
const { resultsOf, useResults } = await import('../store/results');
const { useSessions } = await import('../store/sessions');
const { useSettings } = await import('../store/settings');
const { editKey, useGridEdits } = await import('../store/gridEdits');

const current = () => resultsOf('s').runs[0];
/** Attend que toutes les lignes annoncées soient dans la grille. */
const loaded = () =>
  vi.waitFor(() => expect(current().rows).toHaveLength(current().outcome!.rowCount));

beforeEach(() => {
  engine.cursor = true;
  engine.kept = 1000;
  engine.calls = [];
  useSettings.setState({ maxRows: 1000 });
  useGridEdits.setState({ byRun: {} });
  useSessions.setState({ ensure: vi.fn(async () => ({ sessionId: 'x' }) as never) });
  useResults.setState({ bySheet: {} });
  useResults.getState().addRun('s', {
    id: 1,
    batch: 1,
    index: 1,
    sql: 'SELECT n FROM nombres',
    query: 'SELECT n FROM nombres',
    status: 'done',
    startedAt: 0,
    rows: numbers(0, 1000),
    outcome: {
      resultId: 'premier',
      columns: [],
      firstRows: numbers(0, 500),
      rowCount: 1000,
      truncated: true,
      affected: null,
      messages: [],
      elapsedMs: 1,
    },
  });
});

describe('+N lignes', () => {
  it('continue la lecture ouverte, sans relancer la requête', async () => {
    await fetchMoreRows('t', 's', 1);
    await loaded();
    expect(current().outcome).toMatchObject({
      resultId: 'premier',
      rowCount: 2000,
      truncated: true,
    });
    await fetchAllRows('t', 's', 1);
    await loaded();
    expect(engine.calls).toEqual(['more premier 1000', 'more premier all']);
    expect(current().rows).toEqual(numbers(0, TOTAL));
    expect(current().outcome?.truncated).toBe(false);
    expect(resultsOf('s').running).toBe(false);
  });

  it('relance la requête quand la lecture est fermée', async () => {
    engine.cursor = false;
    await fetchMoreRows('t', 's', 1);
    await loaded();
    expect(engine.calls).toEqual(['more premier 1000', 'execute 2000', 'release premier']);
    expect(current().outcome).toMatchObject({ resultId: 'relu', rowCount: 2000 });
    expect(current().rows).toEqual(numbers(0, 2000));
  });

  it('garde les modifications en attente : jamais de relecture dans un autre ordre', async () => {
    const changes = { edits: { 3: { 0: 'x' } }, deleted: [], inserted: [] };
    useGridEdits.getState().put(editKey('s', 1), { changes });
    await fetchMoreRows('t', 's', 1);
    await loaded();
    expect(current().outcome?.rowCount).toBe(2000);
    engine.cursor = false;
    await fetchMoreRows('t', 's', 1);
    expect(engine.calls).not.toContain('execute 3000');
    expect(current()).toMatchObject({ fetching: false, outcome: { rowCount: 2000 } });
    expect(useGridEdits.getState().byRun[editKey('s', 1)].changes).toEqual(changes);
  });
});
