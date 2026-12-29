import { describe, expect, it } from 'vitest';
import type { Provider } from '../types';
import { ddlTargets } from './ddlTargets';

const one = (sql: string, provider: Provider = 'oracle') => {
  const found = ddlTargets(sql, provider);
  expect(found).toHaveLength(1);
  return found[0];
};

describe('ddlTargets', () => {
  it('ne touche rien pour une requête ou une modification de données', () => {
    for (const sql of [
      'SELECT * FROM t',
      "UPDATE t SET a = 'DROP TABLE x'",
      '-- DROP TABLE x\nDELETE FROM t',
      'INSERT INTO t SELECT * FROM u',
      'CREATE',
      'ALTER SESSION SET CURRENT_SCHEMA = HR',
      '',
    ])
      for (const provider of ['oracle', 'postgres', 'sql-server'] as const)
        expect(ddlTargets(sql, provider)).toEqual([]);
  });

  it('déclencheur seul, activé ou désactivé', () => {
    const target = one('ALTER TRIGGER hr.secure_employees DISABLE');
    expect(target).toEqual({ kinds: ['trigger'], schema: 'hr', name: 'secure_employees' });
    expect(one('ALTER TABLE t DISABLE ALL TRIGGERS')).toMatchObject({
      kinds: ['table', 'trigger'],
      table: 't',
      dependents: true,
    });
  });

  it('déclencheur et index : leur table', () => {
    expect(one('CREATE UNIQUE INDEX ix ON hr.t (a)')).toEqual({
      kinds: ['index'],
      schema: 'hr',
      name: 'ix',
      table: 't',
    });
    expect(
      one('CREATE INDEX CONCURRENTLY IF NOT EXISTS ix ON ONLY public.t (a)', 'postgres'),
    ).toMatchObject({ name: 'ix', table: 't', schema: 'public' });
    expect(
      one('CREATE OR REPLACE TRIGGER trg BEFORE UPDATE OF a ON t FOR EACH ROW BEGIN NULL; END;'),
    ).toMatchObject({ kinds: ['trigger'], name: 'trg', table: 't' });
  });

  it('un corps de package n’invalide pas les autres, sa spécification si', () => {
    expect(one('CREATE OR REPLACE EDITIONABLE PACKAGE BODY p AS END;')).toEqual({
      kinds: ['package'],
      name: 'p',
    });
    expect(one('CREATE OR REPLACE PACKAGE p AS END;').dependents).toBe(true);
    expect(one('CREATE TABLE t (a NUMBER)').dependents).toBeUndefined();
    expect(one('CREATE VIEW v AS SELECT 1 a', 'postgres').dependents).toBeUndefined();
  });

  it('suppressions et renommages : le contenu de la table est oublié', () => {
    expect(ddlTargets('DROP TABLE IF EXISTS a, s."B" CASCADE', 'postgres')).toMatchObject([
      { table: 'a', gone: true },
      { schema: 's', table: '"B"', gone: true, kinds: expect.arrayContaining(['view']) },
    ]);
    expect(one('ALTER TABLE t RENAME TO u').gone).toBe(true);
    expect(one('ALTER TABLE t RENAME COLUMN a TO b').gone).toBeUndefined();
    expect(one('RENAME t TO u').gone).toBe(true);
    expect(one('RENAME TABLE a TO b', 'mysql')).toMatchObject({ kinds: ['table'], table: 'a' });
    expect(one('ALTER VIEW v AS SELECT 1 AS a', 'mysql').gone).toBeUndefined();
  });

  it('options avant la sorte d’objet, tables temporaires laissées de côté', () => {
    expect(
      one('CREATE DEFINER=`root`@`localhost` PROCEDURE `p`() SELECT 1', 'mysql'),
    ).toMatchObject({ kinds: ['procedure'], name: '`p`' });
    expect(one('CREATE GLOBAL TEMPORARY TABLE t (a NUMBER)').name).toBe('t');
    expect(ddlTargets('CREATE PRIVATE TEMPORARY TABLE ora$ptt_t (a NUMBER)', 'oracle')).toEqual([]);
    expect(ddlTargets('CREATE TEMP TABLE t (a int)', 'postgres')).toEqual([]);
    expect(ddlTargets('CREATE TABLE #t (a int)', 'sql-server')).toEqual([]);
    expect(one('CREATE MATERIALIZED VIEW mv AS SELECT 1 a FROM dual').kinds).toEqual([
      'materialized-view',
    ]);
  });

  it('commentaires, rafraîchissement, schémas', () => {
    expect(one("COMMENT ON COLUMN hr.t.a IS 'x'")).toMatchObject({ schema: 'hr', table: 't' });
    expect(one("COMMENT ON COLUMN t.a IS 'x'")).toMatchObject({ table: 't' });
    expect(one("COMMENT ON TABLE t IS 'x'").name).toBe('t');
    expect(one('REFRESH MATERIALIZED VIEW CONCURRENTLY s.mv', 'postgres')).toMatchObject({
      kinds: ['materialized-view'],
      schema: 's',
      name: 'mv',
    });
    expect(one("BEGIN DBMS_MVIEW.REFRESH('MV'); END;").kinds).toEqual(['materialized-view']);
    expect(one('CREATE SCHEMA s', 'postgres').schemas).toBe(true);
    expect(ddlTargets('ALTER DATABASE d SET RECOVERY SIMPLE', 'sql-server')).toEqual([]);
  });

  it('SQL Server : toutes les instructions d’un lot', () => {
    const found = ddlTargets(
      `IF OBJECT_ID('dbo.a') IS NOT NULL DROP TABLE dbo.a
       CREATE TABLE dbo.a (id int CONSTRAINT pk PRIMARY KEY)
       ALTER TABLE dbo.b DROP CONSTRAINT fk
       DISABLE TRIGGER trg ON dbo.c
       SELECT id INTO [new] FROM dbo.a WHERE id IN (SELECT 1)`,
      'sql-server',
    );
    expect(found.map((x) => x.table)).toEqual(['a', 'a', 'b', 'c', '[new]']);
    expect(one('ALTER TABLE t DISABLE TRIGGER trg', 'sql-server').kinds).toContain('trigger');
  });

  it('SQL Server : le code d’un module n’est pas exécuté', () => {
    expect(
      ddlTargets('CREATE OR ALTER PROCEDURE dbo.p AS\nBEGIN\n  DROP TABLE x\nEND', 'sql-server'),
    ).toEqual([{ kinds: ['procedure'], schema: 'dbo', name: 'p' }]);
    expect(one("EXEC sp_rename 'dbo.t.a', 'b', 'COLUMN'", 'sql-server')).toMatchObject({
      schema: 'dbo',
      table: 't',
    });
  });
});

it('tâches planifiées d’Oracle : le schéma cité par l’appel', () => {
  expect(ddlTargets(`BEGIN DBMS_SCHEDULER.DISABLE('"HR"."PURGE"'); END;`, 'oracle')).toEqual([
    { kinds: ['job'], schema: '"HR"' },
  ]);
  expect(
    ddlTargets(
      "BEGIN\n  dbms_scheduler.create_job(job_name => 'PURGE', job_type => 'PLSQL_BLOCK'); END;",
      'oracle',
    ),
  ).toEqual([{ kinds: ['job'] }]);
});
