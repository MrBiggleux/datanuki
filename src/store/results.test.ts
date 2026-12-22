import { describe, expect, it } from 'vitest';
import { keptRuns, replacedRuns, withRun, type Run } from './results';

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
  it('annonce les onglets qu’une exécution remplacera ou fermera', () => {
    const runs = [
      run(1, 1, 'SELECT * FROM a'),
      run(2, 2, 'SELECT * FROM b', { pinned: true }),
      run(3, 3, 'SELECT * FROM c'),
    ];
    const ids = (statements: string[], max?: number) =>
      replacedRuns(runs, statements, max).map((r) => r.id);
    expect(ids(['SELECT *\nFROM a', 'SELECT * FROM b'])).toEqual([1]);
    expect(ids(['SELECT * FROM d'])).toEqual([]);
    expect(ids(['SELECT * FROM d'], 3)).toEqual([1]);
  });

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
    // Un onglet épinglé n'est pas fermé faute de place.
    const pinned = withRun([run(1, 1, 'SELECT 1', { pinned: true }), old[1]], current, 2);
    expect(pinned.runs.map((r) => r.id)).toEqual([1, 3]);
  });

  it('une autre requête, ou la même modifiée, ouvre son onglet ; un onglet épinglé reste', () => {
    const a = run(1, 1, 'SELECT * FROM a');
    const b = run(2, 2, 'SELECT * FROM b');
    // Requête modifiée, même si l'onglet de « b » est affiché : un onglet de plus.
    const edited = run(3, 3, 'SELECT * FROM b WHERE x = 1');
    let next = withRun([a, b], edited);
    expect(next.runs.map((r) => r.id)).toEqual([1, 2, 3]);
    expect(next.removed).toEqual([]);
    // La même requête qu'un onglet : lui seul est mis à jour, à sa place.
    next = withRun(next.runs, run(4, 4, 'SELECT * FROM b'));
    expect(next.runs.map((r) => r.id)).toEqual([1, 4, 3]);
    expect(next.removed).toEqual([b]);
    // Même texte qu'un onglet épinglé : il n'est pas touché, un onglet de plus.
    const pinned = run(5, 5, 'SELECT 5', { pinned: true });
    next = withRun([pinned], run(6, 6, 'SELECT 5'));
    expect(next.runs.map((r) => r.id)).toEqual([5, 6]);
  });

  it('jeux suivants à côté du premier ; même requête : chaque jeu reprend le sien', () => {
    const set1 = run(1, 1, 'EXEC p', { set: 1 });
    const other = run(2, 2, 'SELECT 3');
    let next = withRun([set1, other], run(3, 1, 'EXEC p', { set: 2 }));
    expect(next.runs.map((r) => r.id)).toEqual([1, 3, 2]);
    next = withRun(next.runs, run(4, 3, 'EXEC p', { set: 1 }));
    next = withRun(next.runs, run(5, 3, 'EXEC p', { set: 2 }));
    expect(next.runs.map((r) => r.id)).toEqual([4, 5, 2]);
  });
});
