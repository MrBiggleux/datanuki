import { describe, expect, it } from 'vitest';
import { keptRuns, withRun, type Run } from './results';

const run = (id: number, batch: number, sql: string, extra: Partial<Run> = {}): Run => ({
  id,
  batch,
  index: 1,
  sql,
  status: 'done',
  rows: [],
  startedAt: 0,
  outcome: {
    resultId: `r${id}`,
    columns: [],
    firstRows: [],
    rowCount: 0,
    truncated: false,
    affected: null,
    messages: [],
    elapsedMs: 0,
  },
  ...extra,
});

describe('onglets de résultats', () => {
  it('garde les jeux de résultats, retire les instructions sans résultat et les erreurs', () => {
    const select = run(1, 1, 'SELECT 1');
    const update = run(2, 1, 'UPDATE t SET a = 1', { outcome: undefined });
    const failed = run(3, 1, 'SELECT x', { status: 'error' });
    expect(keptRuns([select, update, failed])).toEqual({
      runs: [select],
      removed: [update, failed],
    });
  });

  it('ajoute à la suite, ou remplace la même requête d’une exécution précédente', () => {
    const a = run(1, 1, 'SELECT * FROM a');
    const b = run(2, 2, 'SELECT * FROM b');
    let next = withRun([a], b);
    expect(next.runs.map((r) => r.id)).toEqual([1, 2]);
    // Même texte (aux blancs près) : l'onglet est mis à jour à sa place.
    const again = run(3, 3, 'SELECT *\n  FROM a');
    next = withRun(next.runs, again);
    expect(next.runs.map((r) => r.id)).toEqual([3, 2]);
    expect(next.removed).toEqual([a]);
    // Dans une même exécution, deux fois la même requête : deux onglets.
    expect(withRun([again], run(4, 3, 'SELECT * FROM a')).runs).toHaveLength(2);
  });

  it('ferme les plus anciens au-delà de la limite, jamais ceux de l’exécution en cours', () => {
    const old = [run(1, 1, 'SELECT 1'), run(2, 2, 'SELECT 2')];
    const current = run(3, 3, 'SELECT 3');
    const next = withRun(old, current, 2);
    expect(next.runs.map((r) => r.id)).toEqual([2, 3]);
    expect(next.removed.map((r) => r.id)).toEqual([1]);
    const same = withRun([current], run(4, 3, 'SELECT 4'), 1);
    expect(same.runs).toHaveLength(2);
  });
});
