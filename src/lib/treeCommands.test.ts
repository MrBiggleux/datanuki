import { describe, expect, it } from 'vitest';
import { scriptStatements } from './treeCommandActions';
import { gatherStatsScript } from './tableStats';
import {
  rebuildIndex,
  rebuildTableIndexes,
  refreshMaterializedView,
  toggleConstraints,
  toggleTableTriggers,
  toggleTriggers,
  toggleableConstraint,
} from './treeCommands';
import type { DbObject } from './types';

const object = (kind: DbObject['kind'], name: string, extra: Partial<DbObject> = {}): DbObject => ({
  schema: 'hr',
  name,
  kind,
  ...extra,
});

describe("commandes de l'arborescence", () => {
  it('déclencheurs un par un, avec leur table', () => {
    const triggers = [object('trigger', 'trg_a', { parent: 'orders' }), object('trigger', 'trg_b')];
    expect(toggleTriggers('postgres', triggers, false)).toEqual([
      'ALTER TABLE hr.orders DISABLE TRIGGER trg_a',
    ]);
    expect(toggleTriggers('sql-server', triggers, true)).toEqual([
      'ENABLE TRIGGER hr.trg_a ON hr.orders',
    ]);
    // Oracle : le déclencheur se nomme seul, table inconnue comprise.
    expect(toggleTriggers('oracle', triggers, false)).toEqual([
      'ALTER TRIGGER "hr"."trg_a" DISABLE',
      'ALTER TRIGGER "hr"."trg_b" DISABLE',
    ]);
    expect(toggleTriggers('mysql', triggers, false)).toEqual([]);
  });

  it("tous les déclencheurs d'une table", () => {
    expect(toggleTableTriggers('postgres', 'hr', 'orders', false)).toBe(
      'ALTER TABLE hr.orders DISABLE TRIGGER USER',
    );
    expect(toggleTableTriggers('sql-server', 'dbo', 'orders', true)).toBe(
      'ENABLE TRIGGER ALL ON dbo.orders',
    );
    expect(toggleTableTriggers('oracle', 'HR', 'ORDERS', false)).toBe(
      'ALTER TABLE HR.ORDERS DISABLE ALL TRIGGERS',
    );
    expect(toggleTableTriggers('sqlite', 'main', 'orders', false)).toBeNull();
  });

  it('contraintes désactivables', () => {
    const fk = object('foreign-key', 'fk_orders', { parent: 'orders' });
    const unique = object('constraint', 'uq_orders', { parent: 'orders', detail: 'UNIQUE (ref)' });
    const check = object('constraint', 'ck_orders', {
      parent: 'orders',
      detail: 'CHECK (qty > 0)',
    });
    expect(toggleableConstraint('oracle', fk)).toBe(true);
    expect(toggleableConstraint('oracle', unique)).toBe(true);
    expect(toggleableConstraint('sql-server', unique)).toBe(false);
    expect(toggleableConstraint('sql-server', check)).toBe(true);
    expect(toggleableConstraint('postgres', fk)).toBe(false);
    expect(toggleableConstraint('oracle', object('foreign-key', 'fk'))).toBe(false);
  });

  it('activation des contraintes', () => {
    expect(toggleConstraints('oracle', 'HR', 'ORDERS', ['FK_A'], false)).toEqual([
      'ALTER TABLE HR.ORDERS DISABLE CONSTRAINT FK_A',
    ]);
    expect(toggleConstraints('sql-server', 'dbo', 'orders', ['fk_a', 'ck_b'], true)).toEqual([
      'ALTER TABLE dbo.orders WITH CHECK CHECK CONSTRAINT fk_a',
      'ALTER TABLE dbo.orders WITH CHECK CHECK CONSTRAINT ck_b',
    ]);
    expect(toggleConstraints('sql-server', 'dbo', 'orders', ['fk_a'], false)).toEqual([
      'ALTER TABLE dbo.orders NOCHECK CONSTRAINT fk_a',
    ]);
    expect(toggleConstraints('postgres', 'public', 'orders', ['fk_a'], false)).toEqual([]);
  });

  it('reconstruction des index', () => {
    expect(rebuildIndex('oracle', 'HR', 'ORDERS', 'IX_A')).toBe('ALTER INDEX HR.IX_A REBUILD');
    expect(rebuildIndex('sql-server', 'dbo', 'orders', 'ix_a')).toBe(
      'ALTER INDEX ix_a ON dbo.orders REBUILD',
    );
    expect(rebuildIndex('sql-server', 'dbo', undefined, 'ix_a')).toBeNull();
    expect(rebuildIndex('postgres', 'public', 'orders', 'ix_a')).toBe('REINDEX INDEX public.ix_a');
    expect(rebuildIndex('mysql', 'shop', 'orders', 'ix_a')).toBeNull();
    expect(rebuildIndex('oracle', 'HR', 'DOCS', 'SYS_IL0000071234C00003$$')).toBeNull();
    expect(
      rebuildTableIndexes('oracle', 'HR', 'ORDERS', ['IX_A', 'SYS_IL0000071234C00003$$', 'IX_B']),
    ).toEqual(['ALTER INDEX HR.IX_A REBUILD', 'ALTER INDEX HR.IX_B REBUILD']);
    expect(rebuildTableIndexes('sql-server', 'dbo', 'orders', [])).toEqual([
      'ALTER INDEX ALL ON dbo.orders REBUILD',
    ]);
    expect(rebuildTableIndexes('mariadb', 'shop', 'orders', [])).toEqual([
      'OPTIMIZE TABLE shop.orders',
    ]);
    expect(rebuildTableIndexes('duckdb', 'main', 'orders', [])).toEqual([]);
  });

  it('vues matérialisées', () => {
    expect(refreshMaterializedView('postgres', 'public', 'mv_sales')).toBe(
      'REFRESH MATERIALIZED VIEW public.mv_sales',
    );
    expect(refreshMaterializedView('oracle', 'HR', 'MV_SALES')).toBe(
      "BEGIN DBMS_MVIEW.REFRESH('HR.MV_SALES'); END;",
    );
    expect(refreshMaterializedView('sql-server', 'dbo', 'v')).toBeNull();
  });

  it('script de statistiques découpé en instructions', () => {
    const oracle = scriptStatements('oracle', gatherStatsScript('oracle', 'HR', 'ORDERS')!);
    expect(oracle).toHaveLength(1);
    expect(oracle[0]).toMatch(/^BEGIN\n\s+DBMS_STATS\.GATHER_TABLE_STATS\(.*\);\nEND;$/);
    expect(
      scriptStatements('postgres', gatherStatsScript('postgres', 'public', 'orders')!),
    ).toEqual(['ANALYZE public.orders']);
  });
});
