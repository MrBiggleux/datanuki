import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Run } from '../store/results';

vi.mock('./backend', () => ({
  backend: {
    kind: 'demo',
    loadWorkspace: vi.fn(async () => null),
    releaseResult: vi.fn(async () => undefined),
  },
}));

const { runStatements } = await import('./actions');
const { updateDataView } = await import('./dataViewActions');
const { mayDropEdits, pendingEdits } = await import('./pendingEdits');
const { editKey, useGridEdits } = await import('../store/gridEdits');
const { useResults } = await import('../store/results');
const { useSessions } = await import('../store/sessions');
const { useTabs } = await import('../store/tabs');
const { useUi } = await import('../store/ui');

const run = (id: number, sql: string, pinned = false): Run => ({
  id,
  batch: id,
  index: 1,
  sql,
  status: 'done',
  rows: [[1]],
  startedAt: 0,
  pinned,
  outcome: {
    resultId: `r${id}`,
    columns: [],
    firstRows: [],
    rowCount: 1,
    truncated: false,
    affected: null,
    messages: [],
    elapsedMs: 0,
  },
});
const ensure = vi.fn(async () => null);
const edit = (id: number) =>
  useGridEdits
    .getState()
    .put(editKey('s', id), { changes: { edits: { 0: { 0: 5 } }, deleted: [1], inserted: [] } });
const asked = () => useUi.getState().confirmation;

beforeEach(() => {
  ensure.mockClear();
  useSessions.setState({ ensure });
  useUi.setState({ confirmation: null });
  useGridEdits.setState({ byRun: {} });
  useResults.setState({ bySheet: {} });
  useResults.getState().addRun('s', run(1, 'SELECT * FROM a'));
  useResults.getState().addRun('s', run(2, 'SELECT * FROM b'));
});

describe('modifications en attente dans une grille', () => {
  it('rien en attente : rien à demander', async () => {
    expect(await mayDropEdits('s', [run(1, 'SELECT 1')])).toBe(true);
    expect(asked()).toBeNull();
  });

  it('même requête exécutée de nouveau : demandé, et renoncer garde tout', async () => {
    edit(1);
    const done = runStatements('t', 's', ['SELECT *  FROM a']);
    await vi.waitFor(() => expect(asked()).not.toBeNull());
    asked()!.onCancel!();
    expect(await done).toBeNull();
    expect(ensure).not.toHaveBeenCalled();
    expect(useResults.getState().bySheet.s.runs).toHaveLength(2);
    expect(pendingEdits('s', useResults.getState().bySheet.s.runs)).toBe(2);
  });

  it('accepté : la requête part', async () => {
    edit(1);
    const done = runStatements('t', 's', ['SELECT * FROM a']);
    await vi.waitFor(() => expect(asked()).not.toBeNull());
    await asked()!.onConfirm();
    await done;
    expect(ensure).toHaveBeenCalled();
  });

  it('autre requête, ou résultat épinglé : son onglet reste, rien à demander', async () => {
    edit(1);
    await runStatements('t', 's', ['SELECT * FROM c']);
    useResults.getState().patchRun('s', 1, { pinned: true });
    await runStatements('t', 's', ['SELECT * FROM a']);
    expect(asked()).toBeNull();
    expect(ensure).toHaveBeenCalledTimes(2);
  });

  it('« Modifier les données » : renoncer laisse les filtres et le tri comme ils étaient', async () => {
    const data = { object: { schema: 'x', name: 'a' }, where: '', filters: [], order: [] };
    useTabs.setState({
      tabs: [{ id: 't', connectionId: null, sheets: [{ id: 's', sql: '', data }] }] as never,
    });
    const view = () => useTabs.getState().tabs[0].sheets[0].data!;
    edit(2);
    const refused = updateDataView('t', 's', { where: 'id > 1' });
    await vi.waitFor(() => expect(asked()).not.toBeNull());
    asked()!.onCancel!();
    await refused;
    expect(view().where).toBe('');
    // Réglage qui ne relit pas la table : appliqué tout de suite, sans question.
    useUi.setState({ confirmation: null });
    void updateDataView('t', 's', { timeColumn: 'cree_le' }, false);
    expect(view().timeColumn).toBe('cree_le');
    expect(asked()).toBeNull();
  });
});
