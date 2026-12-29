import { describe, expect, it } from 'vitest';
import { EMPTY_TREE, type Loaded, type TreeTab } from '../store/tree';
import { bulkCommands, shownObjects } from './bulkCommands';
import type { DbObject } from './types';

const o = (kind: DbObject['kind'], name: string, more: Partial<DbObject> = {}): DbObject => ({
  schema: 'HR',
  name,
  kind,
  ...more,
});
const done = (...items: DbObject[]): Loaded<DbObject> => ({ status: 'done', items });
const scripts = (provider: Parameters<typeof bulkCommands>[0], ...objects: DbObject[]) =>
  Object.fromEntries(bulkCommands(provider, objects).map((c) => [c.id, c.statements]));

describe('bulkCommands', () => {
  it('ne propose que ce qui convient à l’état des objets', () => {
    const list = scripts(
      'oracle',
      o('trigger', 'T1', { parent: 'EMP', states: ['disabled'] }),
      o('trigger', 'T2', { parent: 'EMP' }),
      o('index', 'IX', { parent: 'EMP', states: ['unusable'] }),
      o('index', 'SYS_IL01$$', { parent: 'EMP', states: ['unusable'] }),
      o('materialized-view', 'MV', { states: ['stale'] }),
      o('table', 'EMP'),
    );
    expect(list).toEqual({
      enableTriggers: ['ALTER TRIGGER HR.T1 ENABLE'],
      disableTriggers: ['ALTER TRIGGER HR.T2 DISABLE'],
      rebuildIndexes: ['ALTER INDEX HR.IX REBUILD'],
      refreshViews: ["BEGIN DBMS_MVIEW.REFRESH('HR.MV'); END;"],
    });
  });

  it('réactive une clé étrangère après la clé primaire qu’elle vise', () => {
    const list = scripts(
      'oracle',
      o('foreign-key', 'FK', { parent: 'EMP', states: ['disabled'] }),
      o('constraint', 'CK', { parent: 'EMP', detail: 'CHECK', states: ['disabled'] }),
      o('constraint', 'PK', { parent: 'DEPT', detail: 'PRIMARY KEY', states: ['disabled'] }),
      o('constraint', 'NV', { parent: 'DEPT', detail: 'CHECK', states: ['not-validated'] }),
    );
    expect(list.enableConstraints).toEqual([
      'ALTER TABLE HR.DEPT ENABLE CONSTRAINT PK',
      'ALTER TABLE HR.EMP ENABLE CONSTRAINT CK',
      'ALTER TABLE HR.EMP ENABLE CONSTRAINT FK',
    ]);
    expect(list.validateConstraints).toEqual(['ALTER TABLE HR.DEPT ENABLE VALIDATE CONSTRAINT NV']);
  });

  it('recompile les objets invalides d’Oracle seulement, index exclus', () => {
    const objects = [
      o('package', 'P', { invalid: true }),
      o('view', 'V', { states: ['error'] }),
      o('index', 'IX', { invalid: true, parent: 'EMP' }),
    ];
    const recompile = bulkCommands('oracle', objects).find((c) => c.id === 'recompile');
    expect(recompile?.objects.map((x) => x.name)).toEqual(['P', 'V']);
    expect(scripts('postgres', objects[2])).toEqual({
      rebuildIndexes: ['REINDEX INDEX "HR"."IX"'],
    });
  });

  it('tâches planifiées : activer, relancer celles en échec, arrêter celles en cours', () => {
    const list = scripts(
      'oracle',
      o('job', 'A', { states: ['disabled', 'failed'] }),
      o('job', 'B', { states: ['running'] }),
    );
    expect(Object.keys(list)).toEqual(['enableJobs', 'runJobs', 'stopJobs']);
    expect(list.enableJobs[0]).toContain(`DBMS_SCHEDULER.ENABLE('"HR"."A"')`);
    expect(list.stopJobs[0]).toContain(`DBMS_SCHEDULER.STOP_JOB('"HR"."B"')`);
  });

  it('SQL Server, PostgreSQL et MySQL : leurs propres commandes', () => {
    expect(
      scripts(
        'sql-server',
        o('index', 'IX', { parent: 'EMP', states: ['disabled'] }),
        o('foreign-key', 'FK', { parent: 'EMP', states: ['not-validated'] }),
      ),
    ).toEqual({
      rebuildIndexes: ['ALTER INDEX IX ON HR.EMP REBUILD'],
      validateConstraints: ['ALTER TABLE HR.EMP WITH CHECK CHECK CONSTRAINT FK'],
    });
    expect(
      scripts('postgres', o('foreign-key', 'fk', { parent: 't', states: ['not-validated'] })),
    ).toEqual({ validateConstraints: ['ALTER TABLE "HR".t VALIDATE CONSTRAINT fk'] });
    expect(scripts('mysql', o('event', 'e', { states: ['disabled'] }))).toEqual({
      enableEvents: ['ALTER EVENT `HR`.`e` ENABLE'.replace(/`HR`\.`e`/, 'HR.e')],
    });
  });
});

describe('shownObjects', () => {
  const tree: TreeTab = {
    ...EMPTY_TREE,
    statuses: ['disabled'],
    objects: {
      'HR|table': done(o('table', 'EMP'), o('table', 'DEPT')),
      'HR|trigger': done(
        o('trigger', 'T1', { parent: 'EMP', states: ['disabled'] }),
        o('trigger', 'T2', { parent: 'EMP' }),
      ),
    },
    tableStates: {
      HR: done(o('foreign-key', 'FK', { parent: 'EMP', states: ['disabled'] })),
    },
  };
  const names = (...args: Parameters<typeof shownObjects>) =>
    shownObjects(...args).map((x) => x.name);

  it('objets retenus par le filtre, contraintes des tables comprises', () => {
    expect(names(tree, 'oracle', ['HR'])).toEqual(['FK', 'T1']);
    expect(names(tree, 'oracle', ['HR'], 'trigger')).toEqual(['T1']);
    expect(names({ ...tree, filter: 't1' }, 'oracle', ['HR'])).toEqual(['T1']);
    expect(names(tree, 'oracle', [])).toEqual([]);
  });

  it('aucun sans filtre par état', () => {
    expect(names({ ...tree, statuses: [] }, 'oracle', ['HR'])).toEqual([]);
  });
});
