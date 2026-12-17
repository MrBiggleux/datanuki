import { describe, expect, it } from 'vitest';
import { membershipsSql, principalsSql, readPrincipals } from '../admin/users';
import { parametersSql, readParameters } from '../admin/parameters';
import type { AdminContext } from '../admin/model';
import type { CheckRow } from '../checkup/model';
import type { Provider } from '../types';
import { demoAdmin } from './demoAdmin';

/** Lignes nommées d'une réponse de la démonstration. */
function rows(provider: Provider, sql: string): CheckRow[] {
  const answer = demoAdmin(provider, sql);
  if (!answer) throw new Error(`sans réponse : ${sql}`);
  return answer.rows.map((row) =>
    Object.fromEntries(answer.columns.map((c, i) => [c.name, row[i]])),
  );
}

const parameters = (context: AdminContext) =>
  readParameters(context.provider, rows(context.provider, parametersSql(context))).parameters;
const principals = (context: AdminContext) =>
  readPrincipals(
    context.provider,
    rows(context.provider, principalsSql(context)),
    rows(context.provider, membershipsSql(context)),
  );

describe('demoAdmin', () => {
  it('ignore les autres instructions', () => {
    expect(demoAdmin('postgres', 'SELECT 1')).toBeNull();
    expect(demoAdmin('sql-server', 'SET NOCOUNT ON')).toBeNull();
    expect(demoAdmin('oracle', "ALTER SESSION SET NLS_DATE_FORMAT = 'YYYY'")).toBeNull();
  });

  it('PostgreSQL : ALTER SYSTEM change la valeur, ou la met en attente du redémarrage', () => {
    const context: AdminContext = { provider: 'postgres', version: 17 };
    demoAdmin('postgres', "ALTER SYSTEM SET work_mem = '32MB'");
    demoAdmin('postgres', "ALTER SYSTEM SET max_connections = '200'");
    const list = parameters(context);
    expect(list.find((p) => p.name === 'work_mem')).toMatchObject({
      value: '32MB',
      modified: true,
    });
    expect(list.find((p) => p.name === 'max_connections')).toMatchObject({
      value: '100',
      pending: '',
    });
    demoAdmin('postgres', 'ALTER SYSTEM RESET work_mem');
    expect(parameters(context).find((p) => p.name === 'work_mem')).toMatchObject({
      value: '4MB',
      modified: false,
    });
  });

  it('SQL Server : sp_configure attend RECONFIGURE', () => {
    const context: AdminContext = { provider: 'sql-server', version: 16 };
    demoAdmin('sql-server', "EXEC sp_configure N'max degree of parallelism', 8");
    expect(parameters(context).find((p) => p.name === 'max degree of parallelism')).toMatchObject({
      value: '4',
      pending: '8',
    });
    demoAdmin('sql-server', 'RECONFIGURE');
    expect(parameters(context).find((p) => p.name === 'max degree of parallelism')).toMatchObject({
      value: '8',
      pending: null,
    });
    demoAdmin('sql-server', 'ALTER DATABASE SCOPED CONFIGURATION SET MAXDOP = 2');
    expect(parameters(context).find((p) => p.name === 'MAXDOP')).toMatchObject({
      value: '2',
      modified: true,
    });
  });

  it('Oracle : la portée décide de la valeur en vigueur et du SPFILE', () => {
    const context: AdminContext = { provider: 'oracle', version: 19 };
    demoAdmin('oracle', 'ALTER SYSTEM SET open_cursors = 500 SCOPE = SPFILE');
    expect(parameters(context).find((p) => p.name === 'open_cursors')).toMatchObject({
      value: '300',
      pending: '500',
    });
    demoAdmin('oracle', 'ALTER SYSTEM SET open_cursors = 500 SCOPE = BOTH');
    expect(parameters(context).find((p) => p.name === 'open_cursors')).toMatchObject({
      value: '500',
      pending: null,
    });
  });

  it('comptes : création, rôle accordé, verrouillage, suppression', () => {
    const context: AdminContext = { provider: 'oracle', version: 19 };
    demoAdmin('oracle', 'CREATE USER ANALYSTE IDENTIFIED BY "Secret!2026"');
    demoAdmin('oracle', 'GRANT CREATE SESSION TO ANALYSTE');
    demoAdmin('oracle', 'GRANT RH_LECTURE TO ANALYSTE');
    demoAdmin('oracle', 'ALTER USER ANALYSTE ACCOUNT LOCK');
    let list = principals(context);
    expect(list.principals.find((p) => p.name === 'ANALYSTE')).toMatchObject({ locked: true });
    expect(list.memberships).toContainEqual(
      expect.objectContaining({ member: 'ANALYSTE', role: 'RH_LECTURE' }),
    );
    demoAdmin('oracle', 'DROP USER ANALYSTE');
    list = principals(context);
    expect(list.principals.some((p) => p.name === 'ANALYSTE')).toBe(false);
    expect(list.memberships.some((m) => m.member === 'ANALYSTE')).toBe(false);
  });

  it('MySQL : comptes « utilisateur@hôte »', () => {
    const context: AdminContext = { provider: 'mysql', version: 8 };
    demoAdmin('mysql', "CREATE USER 'analyste'@'%' IDENTIFIED BY 'x'");
    demoAdmin('mysql', "GRANT 'lecture'@'%' TO 'analyste'@'%'");
    const list = principals(context);
    expect(list.principals.find((p) => p.name === 'analyste@%')).toMatchObject({ kind: 'user' });
    expect(list.memberships).toContainEqual(
      expect.objectContaining({ member: 'analyste@%', role: 'lecture@%' }),
    );
  });
});
