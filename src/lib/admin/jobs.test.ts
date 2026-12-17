import { describe, expect, it } from 'vitest';
import type { CheckRow } from '../checkup/model';
import { adminIdOf } from './model';
import {
  cronNext,
  eventNext,
  filterJobs,
  jobActions,
  jobRunsSql,
  jobScript,
  jobsProbeSql,
  jobsSql,
  jobTemplate,
  readJobRuns,
  readJobs,
  readJobsProbe,
  schedulerScript,
} from './jobs';

// Lignes relevées sur de vrais serveurs (PostgreSQL 16 + pg_cron 1.6, SQL Server 2022 avec
// l'Agent, Oracle 23ai dans une PDB, MySQL 8.4, MariaDB 10.11).

const PG_PROBE: CheckRow[] = [
  {
    version: '1.6',
    cron_database: 'postgres',
    cron_timezone: 'GMT',
    current_database: 'postgres',
    server_now: '2026-12-17T17:24:23Z',
  },
];

const PG_JOBS: CheckRow[] = [
  {
    id: '3',
    name: 'chaque-minute',
    owner: 'postgres',
    enabled: 't',
    schedule: '* * * * *',
    command: 'SELECT 1/0',
    database: 'postgres',
    last_status: 'failed',
    unfinished: 'f',
    last_run: '2026-12-17T17:24:00Z',
    last_duration: '0.000432',
    last_message: 'ERROR:  division by zero\n',
    runs: '10',
    failures: '10',
  },
  {
    id: '2',
    name: 'rapport-nuit',
    owner: 'postgres',
    enabled: 't',
    schedule: '30 2 * * *',
    command: 'SELECT 1/0',
    database: 'postgres',
    last_status: null,
    unfinished: 't',
    last_run: null,
    last_duration: null,
    last_message: null,
    runs: '0',
    failures: '0',
  },
];

const PG_RUNS: CheckRow[] = [
  {
    id: '12',
    status: 'failed',
    unfinished: 'f',
    start_time: '2026-12-17T17:24:00Z',
    duration: '0.000432',
    message: 'ERROR:  division by zero\n',
  },
  {
    id: '13',
    status: 'running',
    unfinished: 't',
    start_time: '2026-12-17T17:25:00Z',
    duration: null,
    message: null,
  },
];

const MS_JOBS: CheckRow[] = [
  {
    id: '8ACA4A40-0F56-45F0-903D-9994F2D1589A',
    name: 'Index hebdo',
    owner: 'sa',
    enabled: '0',
    category: '[Uncategorized (Local)]',
    description: 'No description available.',
    running: '0',
    next_run: null,
    last_status: null,
    last_run: null,
    last_duration: null,
    last_message: null,
    step_message: null,
    schedule: null,
    command: 'SELECT 1',
    database_name: 'master',
    runs: '0',
    failures: '0',
    is_system: '0',
  },
  {
    id: 'E859CA80-F821-43DB-9FD1-D4B0B579B78F',
    name: 'Purge journaux',
    owner: 'sa',
    enabled: '1',
    category: '[Uncategorized (Local)]',
    description: 'No description available.',
    running: '0',
    next_run: '2026-12-17T17:30:00',
    last_status: '0',
    last_run: '2026-12-17T17:15:00',
    last_duration: '0',
    last_message:
      'The job failed.  The Job was invoked by Schedule 9 (Toutes les 15 min).  The last step to run was step 1 (Purge).',
    step_message:
      'Executed as user: NT AUTHORITY\\NETWORK SERVICE. Divide by zero error encountered. [SQLSTATE 22012] (Error 8134).  The step failed.',
    schedule: 'Toutes les 15 min',
    command: 'SELECT 1/0',
    database_name: 'master',
    runs: '2',
    failures: '2',
    is_system: '0',
  },
  {
    id: '82A58482-2045-423B-B901-1EDAA52D5808',
    name: 'Sauvegarde nuit',
    owner: 'sa',
    enabled: '1',
    category: '[Uncategorized (Local)]',
    description: 'Sauvegarde complète de Ventes',
    running: '1',
    next_run: '2026-12-18T02:00:00',
    last_status: '1',
    last_run: '2026-12-17T17:14:43',
    last_duration: '0',
    last_message:
      'The job succeeded.  The Job was invoked by User sa.  The last step to run was step 1 (Sauvegarde).',
    step_message: null,
    schedule: 'Chaque nuit 2h',
    command: 'SELECT 1',
    database_name: 'master',
    runs: '1',
    failures: '0',
    is_system: '0',
  },
  {
    id: '5B2E…',
    name: 'syspolicy_purge_history',
    owner: 'sa',
    enabled: '1',
    category: '[Uncategorized (Local)]',
    description: null,
    running: '0',
    next_run: '2026-12-18T02:00:00',
    last_status: null,
    last_run: null,
    last_duration: null,
    last_message: null,
    step_message: null,
    schedule: 'syspolicy_purge_history_schedule',
    command: 'EXECUTE msdb.dbo.sp_syspolicy_purge_history',
    database_name: 'msdb',
    runs: '0',
    failures: '0',
    is_system: '1',
  },
];

const ORA_JOBS: CheckRow[] = [
  {
    id: 'APP.BROKEN_JOB',
    owner: 'APP',
    name: 'BROKEN_JOB',
    enabled: 'FALSE',
    state: 'FAILED',
    schedule: null,
    schedule_type: 'IMMEDIATE',
    command: "BEGIN RAISE_APPLICATION_ERROR(-20001, 'boom'); END;",
    description: null,
    category: 'DEFAULT_JOB_CLASS',
    next_run: null,
    last_run: '2026-12-17T11:27:03Z',
    last_duration: '.016932',
    runs: '1',
    failures: '1',
    last_status: 'FAILED',
    last_message: 'ORA-20001: boom\nORA-06512: at line 1\n',
    is_system: 'N',
  },
  {
    id: 'SYSTEM.CALCUL_PAIE',
    owner: 'SYSTEM',
    name: 'CALCUL_PAIE',
    enabled: 'TRUE',
    state: 'RUNNING',
    schedule: 'FREQ=MINUTELY;INTERVAL=1',
    schedule_type: 'CALENDAR',
    command: "BEGIN RAISE_APPLICATION_ERROR(-20001, 'Paie en erreur'); END;",
    description: null,
    category: 'DEFAULT_JOB_CLASS',
    next_run: '2026-12-17T17:24:51Z',
    last_run: '2026-12-17T17:23:51Z',
    last_duration: '.004563',
    runs: '10',
    failures: '10',
    last_status: 'FAILED',
    last_message: 'ORA-20001: Paie en erreur\nORA-06512: at line 1\n',
    is_system: null,
  },
  {
    id: 'SYSTEM.PURGE_AUDIT',
    owner: 'SYSTEM',
    name: 'PURGE_AUDIT',
    enabled: 'TRUE',
    state: 'SCHEDULED',
    schedule: 'FREQ=DAILY;BYHOUR=3',
    schedule_type: 'CALENDAR',
    command: 'BEGIN NULL; END;',
    description: "Purge de l'audit",
    category: 'DEFAULT_JOB_CLASS',
    next_run: '2026-12-18T11:14:51Z',
    last_run: '2026-12-17T17:14:51Z',
    last_duration: '.005954',
    runs: '1',
    failures: '0',
    last_status: 'SUCCEEDED',
    last_message: null,
    is_system: null,
  },
];

const MY_PROBE: CheckRow[] = [{ scheduler: 'ON', server_now: '2026-12-17T17:24:25' }];

const MY_JOBS: CheckRow[] = [
  {
    id: 'boutique.archive_unique',
    owner: 'boutique',
    name: 'archive_unique',
    definer: 'root@localhost',
    event_type: 'ONE TIME',
    status: 'ENABLED',
    execute_at: '2026-12-18T17:14:51',
    interval_value: null,
    interval_field: null,
    starts: null,
    ends: null,
    last_run: null,
    command: 'SELECT 1',
    description: '',
  },
  {
    id: 'boutique.purge_paniers',
    owner: 'boutique',
    name: 'purge_paniers',
    definer: 'root@localhost',
    event_type: 'RECURRING',
    status: 'ENABLED',
    execute_at: null,
    interval_value: '1',
    interval_field: 'HOUR',
    starts: '2026-12-17T17:14:51',
    ends: null,
    last_run: '2026-12-17T17:14:51',
    command: 'DELETE FROM mysql.help_topic WHERE 1=0',
    description: 'Paniers abandonnés',
  },
  {
    id: 'boutique.stats_off',
    owner: 'boutique',
    name: 'stats_off',
    definer: 'root@localhost',
    event_type: 'RECURRING',
    status: 'DISABLED',
    execute_at: null,
    interval_value: '1',
    interval_field: 'DAY',
    starts: '2026-12-17T17:14:51',
    ends: null,
    last_run: null,
    command: 'SELECT 1',
    description: '',
  },
];

describe('requêtes', () => {
  it('sont marquées et suivent les versions', () => {
    const pg = { provider: 'postgres' as const, version: 16 };
    expect(adminIdOf(jobsProbeSql(pg))).toBe('jobsProbe');
    expect(adminIdOf(jobsSql(pg, readJobsProbe('postgres', PG_PROBE)))).toBe('jobs');
    // pg_cron sans historique (avant 1.3) : pas de cron.job_run_details.
    expect(jobsSql(pg, { scheduler: 'on', cronVersion: 1.6 })).toContain('job_run_details');
    expect(jobsSql(pg, { scheduler: 'on', cronVersion: 1.2 })).not.toContain('job_run_details');
    const ms = (version: number) =>
      jobsSql({ provider: 'sql-server', version }, { scheduler: 'on' });
    expect(ms(16)).toContain('STRING_AGG');
    expect(ms(13)).toContain('FOR XML PATH');
    const ora = (version: number) => jobsSql({ provider: 'oracle', version }, { scheduler: 'on' });
    expect(ora(23)).toContain('errors');
    expect(ora(12)).toContain('additional_info');
    const job = readJobs('oracle', ORA_JOBS, { scheduler: 'on' }).jobs[0];
    expect(adminIdOf(jobRunsSql({ provider: 'oracle', version: 23 }, job))).toBe('jobRuns');
    expect(jobRunsSql({ provider: 'oracle', version: 11 }, job)).toContain('ROWNUM <= 20');
    expect(jobRunsSql({ provider: 'oracle', version: 11 }, job)).toContain("'APP'");
    expect(jobRunsSql({ provider: 'mysql', version: 8 }, job)).toBe('');
  });
});

describe('sonde du planificateur', () => {
  it('reconnaît pg_cron, absent ou installé dans une autre base', () => {
    expect(readJobsProbe('postgres', PG_PROBE)).toEqual({
      scheduler: 'on',
      missing: undefined,
      cronDatabase: 'postgres',
      cronVersion: 1.6,
      cronTimeZone: 'GMT',
      now: '2026-12-17T17:24:23Z',
    });
    const elsewhere = [{ ...PG_PROBE[0], version: null, current_database: 'ventes' }];
    expect(readJobsProbe('postgres', elsewhere).missing).toBe('pgCronElsewhere');
    const absent = [{ ...PG_PROBE[0], version: null, cron_database: null }];
    expect(readJobsProbe('postgres', absent)).toMatchObject({
      scheduler: 'off',
      missing: 'pgCron',
    });
  });

  it('lit l’Agent, la file d’Oracle et event_scheduler', () => {
    expect(readJobsProbe('sql-server', [{ agent: 'Running' }]).scheduler).toBe('on');
    expect(readJobsProbe('sql-server', [{ agent: 'Stopped' }]).scheduler).toBe('off');
    expect(readJobsProbe('oracle', [{ job_queue: '1' }]).scheduler).toBe('on');
    expect(readJobsProbe('oracle', [{ job_queue: '0' }]).scheduler).toBe('off');
    expect(readJobsProbe('mysql', MY_PROBE)).toEqual({
      scheduler: 'on',
      now: '2026-12-17T17:24:25',
    });
    expect(readJobsProbe('mariadb', [{ scheduler: 'OFF', server_now: null }]).scheduler).toBe(
      'off',
    );
    // Lecture refusée : état inconnu, jamais une erreur.
    expect(readJobsProbe('sql-server', null)).toEqual({ scheduler: 'unknown' });
  });
});

describe('lecture des tâches', () => {
  it('pg_cron : dernier état et prochaine exécution en UTC', () => {
    const list = readJobs('postgres', PG_JOBS, readJobsProbe('postgres', PG_PROBE));
    expect(list.scheduler).toBe('on');
    expect(list.jobs[0]).toMatchObject({
      id: '3',
      name: 'chaque-minute',
      lastStatus: 'failed',
      lastMessage: 'ERROR:  division by zero',
      nextRun: '2026-12-17T17:25:00Z',
      runs: 10,
      failures: 10,
      running: false,
    });
    expect(list.jobs[1]).toMatchObject({ lastStatus: null, nextRun: '2026-12-18T02:30:00Z' });
    // Fuseau propre à pg_cron : prochaine exécution non calculée.
    const paris = readJobs('postgres', PG_JOBS, {
      ...readJobsProbe('postgres', PG_PROBE),
      cronTimeZone: 'Europe/Paris',
    });
    expect(paris.jobs[0].nextRun).toBeNull();
  });

  it('SQL Server : message de l’étape en échec, description par défaut ignorée', () => {
    const jobs = readJobs('sql-server', MS_JOBS, { scheduler: 'on' }).jobs;
    expect(jobs[0]).toMatchObject({ enabled: false, description: null, lastStatus: null });
    expect(jobs[1]).toMatchObject({
      lastStatus: 'failed',
      nextRun: '2026-12-17T17:30:00',
      schedule: 'Toutes les 15 min',
    });
    expect(jobs[1].lastMessage).toContain('Divide by zero');
    expect(jobs[2]).toMatchObject({
      lastStatus: 'succeeded',
      running: true,
      description: 'Sauvegarde complète de Ventes',
    });
    expect(jobs[3].system).toBe(true);
  });

  it('Oracle : état, durée, message et tâche en cours', () => {
    const jobs = readJobs('oracle', ORA_JOBS, { scheduler: 'on' }).jobs;
    expect(jobs[0]).toMatchObject({
      id: 'APP.BROKEN_JOB',
      owner: 'APP',
      enabled: false,
      lastStatus: 'failed',
      lastMessage: 'ORA-20001: boom\nORA-06512: at line 1',
      lastDuration: 0.016932,
      system: false,
    });
    expect(jobs[1]).toMatchObject({ running: true, schedule: 'FREQ=MINUTELY;INTERVAL=1' });
    expect(jobs[2]).toMatchObject({ lastStatus: 'succeeded', description: "Purge de l'audit" });
  });

  it('MySQL : événements unique, récurrent et désactivé', () => {
    const jobs = readJobs('mysql', MY_JOBS, readJobsProbe('mysql', MY_PROBE)).jobs;
    expect(jobs[0]).toMatchObject({
      oneTime: true,
      schedule: null,
      nextRun: '2026-12-18T17:14:51',
      description: null,
      database: 'boutique',
    });
    expect(jobs[1]).toMatchObject({
      schedule: '1 HOUR',
      nextRun: '2026-12-17T18:14:51',
      category: 'root@localhost',
    });
    expect(jobs[2]).toMatchObject({ enabled: false, nextRun: null });
  });

  it('historique des exécutions', () => {
    expect(readJobRuns('postgres', PG_RUNS)).toEqual([
      {
        id: '12',
        start: '2026-12-17T17:24:00Z',
        duration: 0.000432,
        status: 'failed',
        message: 'ERROR:  division by zero',
      },
      { id: '13', start: '2026-12-17T17:25:00Z', duration: null, status: 'running', message: null },
    ]);
    const ms = readJobRuns('sql-server', [
      {
        id: '6',
        status: '0',
        start_time: '2026-12-17T17:15:00',
        duration: '0',
        message: 'The job failed.',
        step_message: 'Divide by zero error encountered.',
      },
      { id: '7', status: '3', start_time: null, duration: null, message: null, step_message: null },
    ]);
    expect(ms.map((r) => [r.status, r.message])).toEqual([
      ['failed', 'Divide by zero error encountered.'],
      ['stopped', null],
    ]);
    expect(readJobRuns('oracle', [{ id: '1', status: 'STOPPED' }])[0].status).toBe('stopped');
  });
});

describe('prochaine exécution', () => {
  const now = '2026-12-17T17:24:23Z'; // un jeudi
  it('expressions cron', () => {
    expect(cronNext('* * * * *', now)).toBe('2026-12-17T17:25:00Z');
    expect(cronNext('*/5 * * * *', now)).toBe('2026-12-17T17:25:00Z');
    expect(cronNext('*/15 * * * *', now)).toBe('2026-12-17T17:30:00Z');
    expect(cronNext('30 2 * * *', now)).toBe('2026-12-18T02:30:00Z');
    expect(cronNext('0 9 * * 1-5', now)).toBe('2026-12-18T09:00:00Z');
    expect(cronNext('0 9 * * 0', now)).toBe('2026-12-20T09:00:00Z');
    expect(cronNext('0 9 * * 7', now)).toBe('2026-12-20T09:00:00Z');
    expect(cronNext('0 0 1 * *', now)).toBe('2027-01-01T00:00:00Z');
    expect(cronNext('0 0 29 2 *', now)).toBe('2028-02-29T00:00:00Z');
    expect(cronNext('0 0 31 2 *', now)).toBeNull();
    // Jour du mois et jour de la semaine : l'un ou l'autre.
    expect(cronNext('0 0 25 * 6', now)).toBe('2026-12-19T00:00:00Z');
    expect(cronNext('30 seconds', now)).toBe('2026-12-17T17:24:30Z');
    expect(cronNext('$ 0 * * *', now)).toBeNull();
    expect(cronNext('0 0 * * MON', now)).toBeNull();
    expect(cronNext('* * *', now)).toBeNull();
  });

  it('événements récurrents', () => {
    const at = '2026-12-17T17:24:25';
    expect(eventNext('2026-12-17T17:14:51', 1, 'HOUR', null, at)).toBe('2026-12-17T18:14:51');
    expect(eventNext('2026-12-17T17:14:51', 1, 'DAY', null, at)).toBe('2026-12-18T17:14:51');
    expect(eventNext('2026-12-20T08:00:00', 1, 'DAY', null, at)).toBe('2026-12-20T08:00:00');
    expect(eventNext('2026-01-31T00:00:00', 1, 'MONTH', null, at)).toBe('2026-12-31T00:00:00');
    expect(eventNext('2025-03-01T00:00:00', 1, 'YEAR', null, at)).toBe('2027-03-01T00:00:00');
    // Après la fin : plus d'exécution.
    expect(eventNext('2026-12-17T17:14:51', 1, 'DAY', '2026-12-18T00:00:00', at)).toBeNull();
    expect(eventNext('2026-12-17T17:14:51', 1, 'DAY_HOUR', null, at)).toBeNull();
  });
});

describe('actions', () => {
  const pgJobs = readJobs('postgres', PG_JOBS, readJobsProbe('postgres', PG_PROBE)).jobs;
  const msJobs = readJobs('sql-server', MS_JOBS, { scheduler: 'on' }).jobs;
  const oraJobs = readJobs('oracle', ORA_JOBS, { scheduler: 'on' }).jobs;
  const myJobs = readJobs('mysql', MY_JOBS, readJobsProbe('mysql', MY_PROBE)).jobs;

  it('proposées selon la base et l’état', () => {
    expect(jobActions('postgres', pgJobs[0])).toEqual(['disable', 'drop']);
    expect(jobActions('sql-server', msJobs[0])).toEqual(['run', 'enable', 'drop']);
    expect(jobActions('oracle', oraJobs[1])).toEqual(['stop', 'disable', 'drop']);
    expect(jobActions('mysql', myJobs[2])).toEqual(['enable', 'drop']);
  });

  it('pg_cron', () => {
    const pg = { provider: 'postgres' as const, version: 16 };
    expect(jobScript(pg, pgJobs[0], 'disable', { cronVersion: 1.6 }).statements).toEqual([
      'SELECT cron.alter_job(3, active := false)',
    ]);
    expect(jobScript(pg, pgJobs[0], 'enable', { cronVersion: 1.3 }).statements).toEqual([
      'UPDATE cron.job SET active = true WHERE jobid = 3',
    ]);
    expect(jobScript(pg, pgJobs[0], 'drop').statements).toEqual(['SELECT cron.unschedule(3)']);
  });

  it('SQL Server Agent', () => {
    const ms = { provider: 'sql-server' as const, version: 16 };
    expect(jobScript(ms, msJobs[1], 'run').statements).toEqual([
      "EXEC msdb.dbo.sp_start_job @job_name = N'Purge journaux'",
    ]);
    expect(jobScript(ms, msJobs[2], 'stop').statements).toEqual([
      "EXEC msdb.dbo.sp_stop_job @job_name = N'Sauvegarde nuit'",
    ]);
    expect(jobScript(ms, msJobs[0], 'enable').statements).toEqual([
      "EXEC msdb.dbo.sp_update_job @job_name = N'Index hebdo', @enabled = 1",
    ]);
    expect(jobScript(ms, { ...msJobs[0], name: "L'index" }, 'drop').statements).toEqual([
      "EXEC msdb.dbo.sp_delete_job @job_name = N'L''index'",
    ]);
  });

  it('DBMS_SCHEDULER, forcé pour une tâche en cours', () => {
    const ora = { provider: 'oracle' as const, version: 23 };
    expect(jobScript(ora, oraJobs[0], 'run').statements).toEqual([
      `BEGIN\n  DBMS_SCHEDULER.RUN_JOB('"APP"."BROKEN_JOB"', use_current_session => FALSE);\nEND;`,
    ]);
    expect(jobScript(ora, oraJobs[0], 'drop').statements).toEqual([
      `BEGIN\n  DBMS_SCHEDULER.DROP_JOB('"APP"."BROKEN_JOB"');\nEND;`,
    ]);
    expect(jobScript(ora, oraJobs[1], 'disable').statements).toEqual([
      `BEGIN\n  DBMS_SCHEDULER.DISABLE('"SYSTEM"."CALCUL_PAIE"', force => TRUE);\nEND;`,
    ]);
    expect(jobScript(ora, oraJobs[1], 'stop').statements[0]).toContain('STOP_JOB');
    expect(jobScript(ora, oraJobs[2], 'enable').statements[0]).toContain('ENABLE(');
  });

  it('événements', () => {
    const my = { provider: 'mysql' as const, version: 8 };
    expect(jobScript(my, myJobs[2], 'enable').statements).toEqual([
      'ALTER EVENT boutique.stats_off ENABLE',
    ]);
    expect(jobScript(my, myJobs[1], 'drop').statements).toEqual([
      'DROP EVENT boutique.purge_paniers',
    ]);
    expect(jobScript(my, myJobs[1], 'run').statements).toEqual([]);
    expect(schedulerScript(my)?.statements).toEqual(['SET GLOBAL event_scheduler = ON']);
    expect(schedulerScript({ provider: 'oracle', version: 23 })).toBeNull();
  });

  it('modèles de nouvelle tâche', () => {
    expect(jobTemplate('postgres', 'ventes')).toContain('cron.schedule(');
    expect(jobTemplate('postgres', 'ventes')).toContain('ventes.ma_table');
    expect(jobTemplate('sql-server', 'Ventes')).toContain("@database_name = N'Ventes'");
    expect(jobTemplate('oracle', 'HR')).toContain("job_name        => 'HR.NOM_DE_LA_TACHE'");
    expect(jobTemplate('mariadb', 'stock')).toContain('CREATE EVENT stock.nom_de_l_evenement');
    expect(jobTemplate('sqlite', null)).toBe('');
  });
});

describe('filtre', () => {
  const jobs = readJobs('sql-server', MS_JOBS, { scheduler: 'on' }).jobs;
  const all = { search: '', state: 'all' as const, system: false };
  it('cache les tâches système, filtre par état et cherche', () => {
    expect(filterJobs(jobs, all).map((j) => j.name)).toEqual([
      'Index hebdo',
      'Purge journaux',
      'Sauvegarde nuit',
    ]);
    expect(filterJobs(jobs, { ...all, system: true })).toHaveLength(4);
    expect(filterJobs(jobs, { ...all, state: 'failed' }).map((j) => j.name)).toEqual([
      'Purge journaux',
    ]);
    expect(filterJobs(jobs, { ...all, state: 'disabled' }).map((j) => j.name)).toEqual([
      'Index hebdo',
    ]);
    expect(filterJobs(jobs, { ...all, state: 'running' }).map((j) => j.name)).toEqual([
      'Sauvegarde nuit',
    ]);
    expect(filterJobs(jobs, { ...all, search: 'ventes' }).map((j) => j.name)).toEqual([
      'Sauvegarde nuit',
    ]);
    expect(filterJobs(jobs, { ...all, search: '15 MIN' })).toHaveLength(1);
  });
});
