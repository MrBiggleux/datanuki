import { describe, expect, it } from 'vitest';
import {
  asOfStatement,
  periodStatement,
  readPeriod,
  rowHistoryStatement,
  rowVersions,
  timeTravelSupported,
} from './timeTravel';
import type { ColumnInfo, ColumnMeta } from './types';

const col = (name: string, primaryKey = false): ColumnInfo =>
  ({ name, dataType: 'NUMBER', nullable: !primaryKey, primaryKey }) as ColumnInfo;
const meta = (name: string): ColumnMeta =>
  ({ name, typeName: 'NUMBER', kind: 'number' }) as ColumnMeta;
const COLUMNS = [col('ID', true), col('SALARY')];
const KEY = [{ column: COLUMNS[0], value: 42, meta: meta('ID') }];

describe('voyage dans le temps', () => {
  it('ne concerne que les bases qui gardent l’historique', () => {
    expect(timeTravelSupported('oracle')).toBe(true);
    expect(timeTravelSupported('sql-server')).toBe(true);
    expect(timeTravelSupported('mariadb')).toBe(true);
    expect(timeTravelSupported('postgres')).toBe(false);
    expect(timeTravelSupported(undefined)).toBe(false);
  });

  it('lit les versions d’une ligne avec Flashback (Oracle)', () => {
    const sql = rowHistoryStatement('oracle', 'HR', 'EMPLOYEES', COLUMNS, KEY, null);
    expect(sql).toContain('FROM HR.EMPLOYEES VERSIONS BETWEEN TIMESTAMP MINVALUE AND MAXVALUE t');
    expect(sql).toContain('WHERE t.ID = 42');
    expect(sql).toContain('VERSIONS_OPERATION AS DNK_OP, t.ID, t.SALARY');
    expect(periodStatement('oracle', 'HR', 'EMPLOYEES')).toBeNull();
  });

  it('lit les versions d’une table temporelle (SQL Server)', () => {
    expect(periodStatement('sql-server', 'dbo', 'Employees')).toContain(
      "OBJECT_ID(N'dbo.Employees')",
    );
    const period = readPeriod('sql-server', ['ValidFrom', 'ValidTo']);
    expect(period).toEqual({ start: 'ValidFrom', end: 'ValidTo' });
    expect(readPeriod('sql-server', undefined)).toBeNull();
    const sql = rowHistoryStatement('sql-server', 'dbo', 'Employees', COLUMNS, KEY, period);
    expect(sql).toContain('FROM dbo.Employees FOR SYSTEM_TIME ALL AS t');
    expect(sql).toContain('ORDER BY t.ValidFrom');
    expect(rowHistoryStatement('sql-server', 'dbo', 'Employees', COLUMNS, KEY, null)).toBeNull();
  });

  it('lit les versions d’une table versionnée (MariaDB)', () => {
    expect(readPeriod('mariadb', ['BASE TABLE', null, null])).toBeNull();
    const implicit = readPeriod('mariadb', ['SYSTEM VERSIONED', null, null]);
    expect(implicit).toEqual({ start: 'ROW_START', end: 'ROW_END', implicit: true });
    const sql = rowHistoryStatement('mariadb', 'rh', 'employes', COLUMNS, KEY, implicit);
    expect(sql).toContain('SELECT ROW_START AS DNK_FROM, ROW_END AS DNK_TO');
    expect(sql).toContain('FOR SYSTEM_TIME ALL t');
  });

  it('repère ce qui change d’une version à l’autre', () => {
    const versions = rowVersions([
      [null, '2026-10-30 09:00:00', null, 42, 1000],
      ['2026-10-30 09:00:00', '2026-10-30 10:00:00', 'U', 42, 1200],
      ['2026-10-30 10:00:00', null, 'U', 42, 1200],
    ]);
    expect(versions.map((v) => v.changed)).toEqual([
      [false, false],
      [false, true],
      [false, false],
    ]);
    expect(versions.map((v) => v.current)).toEqual([false, false, true]);
    expect(versions[1].operation).toBe('U');
    // Fin à l'infini d'une table temporelle : version en cours.
    expect(rowVersions([['2026-10-30', '9999-12-31 23:59:59.9999999', null, 1]])[0].current).toBe(
      true,
    );
  });

  it('relit une requête simple à un instant passé', () => {
    const now = new Date('2026-10-30T12:00:00Z');
    expect(asOfStatement('oracle', 'SELECT * FROM hr.employees e WHERE e.id = 1', 60, now)).toBe(
      "SELECT * FROM hr.employees AS OF TIMESTAMP (SYSTIMESTAMP - INTERVAL '60' MINUTE) e WHERE e.id = 1",
    );
    expect(asOfStatement('sql-server', 'select * from [dbo].[Orders]', 90, now)).toBe(
      "select * from [dbo].[Orders] FOR SYSTEM_TIME AS OF '2026-10-30T10:30:00.000'",
    );
    expect(asOfStatement('mariadb', 'SELECT a FROM t', 5, now)).toBe(
      'SELECT a FROM t FOR SYSTEM_TIME AS OF TIMESTAMP (CURRENT_TIMESTAMP(6) - INTERVAL 5 MINUTE)',
    );
    // « from » dans une chaîne : ignoré.
    expect(asOfStatement('oracle', "SELECT 'from x' FROM t", 10, now)).toContain(
      'FROM t AS OF TIMESTAMP',
    );
    expect(asOfStatement('postgres', 'SELECT * FROM t', 10, now)).toBeNull();
  });
});
