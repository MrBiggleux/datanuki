import { describe, expect, it } from 'vitest';
import { statementRisk } from './risk';

const risk = (sql: string) => statementRisk(sql).risk;
const writes = (sql: string) => statementRisk(sql).writes;

describe('statementRisk', () => {
  it('lectures', () => {
    for (const sql of [
      'select * from orders',
      '  (select 1) union (select 2)',
      'with t as (select 1) select * from t',
      "select 'delete from t' from dual",
      'select "update" from t -- delete from t',
      'show tables',
      'explain select * from t',
      'explain plan for delete from t',
      'pragma table_info(orders)',
      'begin',
      'BEGIN TRANSACTION',
      'start transaction',
      'rollback',
      'alter session set current_schema = hr',
      'set search_path to app, public',
      'use shop',
      'declare c cursor for select * from t',
      "waitfor delay '00:00:05'",
    ])
      expect(statementRisk(sql), sql).toEqual({ writes: false, risk: null });
  });

  it('modifications ordinaires : à refuser en lecture seule, sans confirmation', () => {
    for (const sql of [
      'insert into t values (1)',
      'update t set a = 1 where id = 2',
      'delete from t where id = 2',
      'merge into t using s on (t.id = s.id) when matched then update set a = s.a',
      'create table t (id int)',
      'select * into copie from t',
      'select * from t for update',
      'with d as (delete from t where a = 1 returning *) select * from d',
      'begin pkg.purge; end;',
      'declare @n int; set @n = 1',
      'call purge_carts()',
      'exec dbo.usp_MonthlyReport',
      'do $$ begin delete from t; end $$',
      'set transaction read write',
      'set default_transaction_read_only = off',
      'pragma query_only = off',
      'vacuum',
      'waitfor (receive top (1) * from queue)',
      'frobnicate everything',
    ]) {
      expect(writes(sql), sql).toBe(true);
      expect(risk(sql), sql).toBeNull();
    }
  });

  it('UPDATE et DELETE sans WHERE : toutes les lignes', () => {
    expect(statementRisk('update t set a = 1')).toEqual({ writes: true, risk: 'update-all' });
    expect(risk('DELETE FROM t')).toBe('delete-all');
    expect(risk('delete t')).toBe('delete-all');
    // Le WHERE d'une sous-requête ne protège pas l'instruction.
    expect(risk('update t set a = (select max(b) from u where u.id = 1)')).toBe('update-all');
    expect(risk('delete from t -- where id = 1')).toBe('delete-all');
    expect(risk("update t set note = 'where'")).toBe('update-all');
    expect(risk('with x as (select 1 as id) delete from t')).toBe('delete-all');
    expect(
      risk('with x as (select 1 as id) delete from t where id in (select id from x)'),
    ).toBeNull();
    expect(risk('update t set a = 1 from t join u on u.id = t.id')).toBe('update-all');
  });

  it('structure, droits et validation', () => {
    expect(risk('truncate table t')).toBe('truncate');
    expect(risk('drop table t')).toBe('drop');
    expect(risk('alter table t add c int')).toBe('alter');
    expect(risk('grant select on t to bob')).toBe('grant');
    expect(risk('revoke all on t from bob')).toBe('grant');
    expect(statementRisk('commit')).toEqual({ writes: false, risk: 'commit' });
    expect(risk('end transaction')).toBe('commit');
  });

  it('EXPLAIN ANALYZE exécute l’instruction', () => {
    expect(statementRisk('explain analyze delete from t')).toEqual({
      writes: true,
      risk: 'delete-all',
    });
    expect(writes('explain (analyze, buffers) update t set a = 1 where id = 1')).toBe(true);
    expect(writes('explain analyze select * from t')).toBe(false);
  });

  it('chaînes, identifiants et commentaires ignorés', () => {
    expect(writes("select 'it''s; drop table t' from t")).toBe(false);
    expect(writes('select [delete] from t')).toBe(false);
    expect(writes('select `update` from t')).toBe(false);
    expect(writes('/* drop table t */ select 1')).toBe(false);
    expect(writes('select $q$ delete from t $q$')).toBe(false);
  });
});
