import { describe, expect, it } from 'vitest';
import { membershipsSql, principalsSql, readPrincipals } from '../admin/users';
import { parametersSql, readParameters } from '../admin/parameters';
import type { AdminContext } from '../admin/model';
import type { CheckRow } from '../checkup/model';
import type { Provider } from '../types';
import { demoAdmin } from './demoAdmin';
import {
  jobRunsSql,
  jobScript,
  jobsProbeSql,
  jobsSql,
  readJobRuns,
  readJobs,
  readJobsProbe,
  schedulerScript,
} from '../admin/jobs';
import {
  addFileScript,
  fileDraft,
  fileScript,
  newFileDraft,
  readStorage,
  storageItemsSql,
  storageSql,
} from '../admin/storage';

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

const jobsOf = (context: AdminContext) => {
  const probe = readJobsProbe(context.provider, rows(context.provider, jobsProbeSql(context)));
  return readJobs(context.provider, rows(context.provider, jobsSql(context, probe)), probe);
};
const storageOf = (context: AdminContext) =>
  readStorage(
    context.provider,
    storageSql(context) ? rows(context.provider, storageSql(context)) : [],
    rows(context.provider, storageItemsSql(context)),
  );
const exec = (context: AdminContext, statements: string[]) => {
  for (const sql of statements) expect(demoAdmin(context.provider, sql)).not.toBeNull();
};

describe('demoAdmin : tâches planifiées', () => {
  it.each(['postgres', 'sql-server', 'oracle', 'mariadb'] as const)(
    '%s : tâches lisibles, désactivées puis supprimées',
    (provider) => {
      const context: AdminContext = { provider, version: null };
      const list = jobsOf(context);
      expect(list.scheduler).toBe('on');
      expect(list.missing).toBeUndefined();
      const job = list.jobs.find(
        (j) => j.enabled && !j.running && !j.system && j.lastStatus !== 'failed',
      )!;
      expect(job).toBeDefined();
      exec(context, jobScript(context, job, 'disable', list).statements);
      expect(jobsOf(context).jobs.find((j) => j.id === job.id)?.enabled).toBe(false);
      exec(context, jobScript(context, job, 'drop', list).statements);
      expect(jobsOf(context).jobs.find((j) => j.id === job.id)).toBeUndefined();
    },
  );

  it('historique, échecs et lancement', () => {
    for (const provider of ['postgres', 'sql-server', 'oracle'] as const) {
      const context: AdminContext = { provider, version: null };
      const failed = jobsOf(context).jobs.find((j) => j.lastStatus === 'failed')!;
      expect(failed.lastMessage).toBeTruthy();
      const runs = readJobRuns(provider, rows(provider, jobRunsSql(context, failed)));
      expect(runs.length).toBeGreaterThan(0);
      expect(runs[0].status).toBe('failed');
      if (provider === 'postgres') continue;
      exec(context, jobScript(context, failed, 'run').statements);
      expect(jobsOf(context).jobs.find((j) => j.id === failed.id)?.runs).toBe(
        (failed.runs ?? 0) + 1,
      );
      const running = jobsOf(context).jobs.find((j) => j.running)!;
      exec(context, jobScript(context, running, 'stop').statements);
      expect(jobsOf(context).jobs.find((j) => j.id === running.id)?.running).toBe(false);
    }
  });

  it('MySQL : planificateur arrêté, mis en marche', () => {
    const context: AdminContext = { provider: 'mysql', version: 8 };
    expect(jobsOf(context).scheduler).toBe('off');
    exec(context, schedulerScript(context)!.statements);
    const list = jobsOf(context);
    expect(list.scheduler).toBe('on');
    expect(list.jobs.find((j) => j.oneTime)?.nextRun).toBeTruthy();
  });
});

describe('demoAdmin : stockage', () => {
  it('Oracle : fichier agrandi, croissance changée, fichier ajouté', () => {
    const context: AdminContext = { provider: 'oracle', version: 23 };
    let storage = storageOf(context);
    const data = storage.groups.find((g) => g.name === 'HR_DATA')!;
    expect(data.items).toHaveLength(2);
    const file = data.items[0];
    exec(
      context,
      fileScript(context, storage, file, {
        ...fileDraft(file),
        size: 3072,
        autoextend: true,
        max: null,
      }).statements,
    );
    storage = storageOf(context);
    expect(storage.groups.find((g) => g.name === 'HR_DATA')?.items[0]).toMatchObject({
      size: 3072 * 1024 * 1024,
      unlimited: true,
    });
    const group = storage.groups.find((g) => g.name === 'HR_DATA')!;
    exec(
      context,
      addFileScript(context, storage, group, newFileDraft('oracle', group, storage)).statements,
    );
    expect(storageOf(context).groups.find((g) => g.name === 'HR_DATA')?.items).toHaveLength(3);
  });

  it('SQL Server : MODIFY FILE et ADD FILE', () => {
    const context: AdminContext = { provider: 'sql-server', version: 16 };
    let storage = storageOf(context);
    expect(storage.database).toBe('Ventes');
    const log = storage.groups.find((g) => g.kind === 'log')!;
    expect(log.items[0]).toMatchObject({ unlimited: true, growth: { percent: 10 } });
    const archives = storage.groups.find((g) => g.name === 'ARCHIVES')!;
    const file = archives.items[0];
    exec(
      context,
      fileScript(context, storage, file, { ...fileDraft(file), size: 6144, max: null }).statements,
    );
    storage = storageOf(context);
    expect(storage.groups.find((g) => g.name === 'ARCHIVES')?.items[0]).toMatchObject({
      size: 6144 * 1024 * 1024,
      unlimited: true,
    });
    const group = storage.groups.find((g) => g.name === 'ARCHIVES')!;
    exec(
      context,
      addFileScript(context, storage, group, newFileDraft('sql-server', group, storage)).statements,
    );
    expect(storageOf(context).groups.find((g) => g.name === 'ARCHIVES')?.items).toHaveLength(2);
  });

  it('PostgreSQL et MySQL : tablespaces et schémas', () => {
    const pg = storageOf({ provider: 'postgres', version: 16 });
    expect(pg.groups.map((g) => g.name)).toEqual(['pg_default', 'pg_global', 'archives']);
    expect(pg.groups[0].items.length).toBeGreaterThan(1);
    const my = storageOf({ provider: 'mysql', version: 8 });
    expect(my.groups.find((g) => g.name === 'boutique')?.items.length).toBe(5);
    expect(my.groups.find((g) => g.name === 'sys')?.system).toBe(true);
  });
});
