// Tâches planifiées d'un serveur (#110, phase 3) : pg_cron (PostgreSQL), SQL Server Agent,
// DBMS_SCHEDULER (Oracle), événements de MySQL et MariaDB. Lecture du catalogue, prochaine
// exécution quand le serveur ne la donne pas (expression cron, intervalle d'un événement),
// scripts des actions (lancer, arrêter, activer, désactiver, supprimer). Testé
// (`jobs.test.ts`, lignes relevées sur de vrais serveurs).

import { sqlString } from '../ddl/comment';
import { bool, num, text, type CheckRow } from '../checkup/model';
import { quoteIdent } from '../sql/ident';
import type { Provider } from '../types';
import { adminSql, type AdminContext, type AdminScript } from './model';

/** Issue d'une exécution. */
export type JobStatus = 'succeeded' | 'failed' | 'running' | 'stopped' | 'retry' | 'unknown';

export interface ServerJob {
  /** Identifiant stable (id de SQL Server Agent ou de pg_cron, `PROPRIÉTAIRE.NOM`, `base.nom`). */
  id: string;
  name: string;
  /** Propriétaire (Oracle, SQL Server, pg_cron) ou base de l'événement (MySQL, MariaDB). */
  owner: string | null;
  enabled: boolean;
  running: boolean;
  /** Tâche fournie par le serveur (Oracle, SQL Server). */
  system: boolean;
  /** Planification lisible : expression cron, `FREQ=…`, nom des planifications, intervalle. */
  schedule: string | null;
  /** Dates au format ISO ; avec `Z` quand le serveur donne l'instant en UTC. */
  nextRun: string | null;
  lastRun: string | null;
  lastStatus: JobStatus | null;
  /** Durée de la dernière exécution, en secondes. */
  lastDuration: number | null;
  lastMessage: string | null;
  command: string | null;
  description: string | null;
  category: string | null;
  database: string | null;
  runs: number | null;
  failures: number | null;
  /** Événement unique (MySQL, MariaDB) ou tâche sans répétition. */
  oneTime: boolean;
}

export interface JobRun {
  id: string;
  start: string | null;
  duration: number | null;
  status: JobStatus;
  message: string | null;
}

/** État du planificateur du serveur. */
export type SchedulerState = 'on' | 'off' | 'unknown';

/** pg_cron absent de la base courante : installé ailleurs (`cron.database_name`) ou pas du tout. */
export type JobsMissing = 'pgCron' | 'pgCronElsewhere';

export interface JobsProbe {
  scheduler: SchedulerState;
  missing?: JobsMissing;
  /** Base où pg_cron s'installe. */
  cronDatabase?: string | null;
  /** Version de pg_cron (`1.6`). */
  cronVersion?: number | null;
  /** Fuseau des expressions cron de pg_cron (UTC par défaut). */
  cronTimeZone?: string | null;
  /** Heure du serveur (ISO), pour calculer la prochaine exécution. */
  now?: string | null;
}

export interface JobList extends JobsProbe {
  jobs: ServerJob[];
}

/* Requêtes. */

/** Lecture préalable : planificateur en marche, pg_cron installé dans cette base. */
export function jobsProbeSql(context: AdminContext): string {
  switch (context.provider) {
    case 'postgres':
      return adminSql(
        'jobsProbe',
        `SELECT (SELECT extversion FROM pg_extension WHERE extname = 'pg_cron') AS version,
       current_setting('cron.database_name', true) AS cron_database,
       current_setting('cron.timezone', true) AS cron_timezone,
       current_database() AS current_database,
       to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS server_now`,
      );
    case 'sql-server':
      // Linux et Windows : le service de l'Agent ; Express n'en a pas (ligne absente).
      return adminSql(
        'jobsProbe',
        `SELECT (SELECT TOP 1 status_desc FROM sys.dm_server_services
          WHERE servicename LIKE N'SQL Server Agent%') AS agent`,
      );
    case 'oracle':
      return adminSql(
        'jobsProbe',
        `SELECT (SELECT value FROM v$parameter WHERE name = 'job_queue_processes') AS job_queue
  FROM dual`,
      );
    case 'mysql':
    case 'mariadb':
      return adminSql(
        'jobsProbe',
        `SELECT @@global.event_scheduler AS scheduler,
       DATE_FORMAT(NOW(), '%Y-%m-%dT%H:%i:%s') AS server_now`,
      );
    default:
      return '';
  }
}

/** ISO en UTC (Oracle). */
const oracleUtc = (column: string) =>
  `TO_CHAR(SYS_EXTRACT_UTC(${column}), 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;
/** Secondes d'un INTERVAL DAY TO SECOND (Oracle). */
const oracleSeconds = (column: string) =>
  `(EXTRACT(DAY FROM ${column}) * 86400 + EXTRACT(HOUR FROM ${column}) * 3600 +
        EXTRACT(MINUTE FROM ${column}) * 60 + EXTRACT(SECOND FROM ${column}))`;
/**
 * Message de l'étape en échec d'une exécution de SQL Server Agent (la ligne de l'exécution,
 * `step_id = 0`, ne dit que « The job failed ») : la dernière étape échouée avant elle.
 */
const failedStep = (h: string) =>
  `CASE WHEN ${h}.run_status = 0 THEN
         (SELECT TOP 1 x.message FROM msdb.dbo.sysjobhistory x
           WHERE x.job_id = ${h}.job_id AND x.step_id > 0 AND x.run_status = 0
             AND x.instance_id < ${h}.instance_id
           ORDER BY x.instance_id DESC) END`;
/** Durée HHMMSS de l'historique de SQL Server Agent, en secondes. */
const agentSeconds = (column: string) =>
  `(${column} / 10000 * 3600 + ${column} / 100 % 100 * 60 + ${column} % 100)`;

export function jobsSql(context: AdminContext, probe: JobsProbe): string {
  const { provider, version } = context;
  switch (provider) {
    case 'postgres': {
      // jobname et job_run_details : pg_cron 1.3 et après.
      const details = (probe.cronVersion ?? 0) >= 1.3;
      return adminSql(
        'jobs',
        details
          ? `SELECT j.jobid::text AS id, COALESCE(j.jobname, j.jobid::text) AS name, j.username AS owner,
       j.active AS enabled, j.schedule, j.command, j.database,
       r.status AS last_status, r.end_time IS NULL AS unfinished,
       to_char(r.start_time AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS last_run,
       EXTRACT(EPOCH FROM (r.end_time - r.start_time)) AS last_duration,
       r.return_message AS last_message,
       (SELECT count(*) FROM cron.job_run_details d WHERE d.jobid = j.jobid) AS runs,
       (SELECT count(*) FROM cron.job_run_details d
         WHERE d.jobid = j.jobid AND d.status = 'failed') AS failures
  FROM cron.job j
  LEFT JOIN LATERAL (SELECT d.status, d.start_time, d.end_time, d.return_message
                       FROM cron.job_run_details d
                      WHERE d.jobid = j.jobid
                      ORDER BY d.runid DESC LIMIT 1) r ON true
 ORDER BY 2`
          : `SELECT j.jobid::text AS id, j.jobid::text AS name, j.username AS owner, j.active AS enabled,
       j.schedule, j.command, j.database
  FROM cron.job j
 ORDER BY j.jobid`,
      );
    }
    case 'sql-server': {
      // Noms des planifications : STRING_AGG (2017 et après) ; avant, FOR XML PATH sans la
      // méthode .value(), qui exige QUOTED_IDENTIFIER ON.
      const schedules =
        version === null || version >= 14
          ? `(SELECT STRING_AGG(sc.name, N', ')
          FROM msdb.dbo.sysjobschedules js
          JOIN msdb.dbo.sysschedules sc ON sc.schedule_id = js.schedule_id
         WHERE js.job_id = j.job_id AND sc.enabled = 1)`
          : `STUFF((SELECT N', ' + sc.name
                FROM msdb.dbo.sysjobschedules js
                JOIN msdb.dbo.sysschedules sc ON sc.schedule_id = js.schedule_id
               WHERE js.job_id = j.job_id AND sc.enabled = 1
                 FOR XML PATH('')), 1, 2, N'')`;
      return adminSql(
        'jobs',
        `SELECT CONVERT(varchar(36), j.job_id) AS id, j.name, SUSER_SNAME(j.owner_sid) AS owner,
       CAST(j.enabled AS int) AS enabled, c.name AS category, j.description,
       CASE WHEN a.start_execution_date IS NOT NULL AND a.stop_execution_date IS NULL
            THEN 1 ELSE 0 END AS running,
       CONVERT(varchar(19), a.next_scheduled_run_date, 126) AS next_run,
       h.run_status AS last_status,
       CONVERT(varchar(19), msdb.dbo.agent_datetime(h.run_date, h.run_time), 126) AS last_run,
       ${agentSeconds('h.run_duration')} AS last_duration, h.message AS last_message,
       ${failedStep('h')} AS step_message,
       ${schedules} AS schedule,
       s.command, s.database_name,
       (SELECT COUNT(*) FROM msdb.dbo.sysjobhistory x
         WHERE x.job_id = j.job_id AND x.step_id = 0) AS runs,
       (SELECT COUNT(*) FROM msdb.dbo.sysjobhistory x
         WHERE x.job_id = j.job_id AND x.step_id = 0 AND x.run_status = 0) AS failures,
       CASE WHEN j.name LIKE N'syspolicy[_]%' OR c.name LIKE N'Report Server%'
            THEN 1 ELSE 0 END AS is_system
  FROM msdb.dbo.sysjobs j
  LEFT JOIN msdb.dbo.syscategories c ON c.category_id = j.category_id
  OUTER APPLY (SELECT TOP 1 x.start_execution_date, x.stop_execution_date, x.next_scheduled_run_date
                 FROM msdb.dbo.sysjobactivity x
                WHERE x.job_id = j.job_id
                  AND x.session_id = (SELECT MAX(session_id) FROM msdb.dbo.syssessions)) a
  OUTER APPLY (SELECT TOP 1 x.job_id, x.instance_id, x.run_status, x.run_date, x.run_time,
                      x.run_duration, x.message
                 FROM msdb.dbo.sysjobhistory x
                WHERE x.job_id = j.job_id AND x.step_id = 0
                ORDER BY x.instance_id DESC) h
  OUTER APPLY (SELECT TOP 1 x.command, x.database_name
                 FROM msdb.dbo.sysjobsteps x
                WHERE x.job_id = j.job_id
                ORDER BY x.step_id) s
 ORDER BY j.name`,
      );
    }
    case 'oracle': {
      const v12 = version === null || version >= 12;
      // ERRORS (18 et après) : le texte de l'erreur ; avant, ADDITIONAL_INFO.
      const message = version === null || version >= 18 ? 'd.errors' : 'd.additional_info';
      return adminSql(
        'jobs',
        `SELECT j.owner || '.' || j.job_name AS id, j.owner, j.job_name AS name, j.enabled, j.state,
       NVL(j.repeat_interval, j.schedule_name) AS schedule, j.schedule_type, j.job_action AS command,
       j.comments AS description, j.job_class AS category,
       ${oracleUtc('j.next_run_date')} AS next_run, ${oracleUtc('j.last_start_date')} AS last_run,
       ${oracleSeconds('j.last_run_duration')} AS last_duration,
       j.run_count AS runs, j.failure_count AS failures,
       (SELECT MAX(d.status) KEEP (DENSE_RANK LAST ORDER BY d.log_id)
          FROM dba_scheduler_job_run_details d
         WHERE d.owner = j.owner AND d.job_name = j.job_name) AS last_status,
       (SELECT MAX(SUBSTR(${message}, 1, 1000)) KEEP (DENSE_RANK LAST ORDER BY d.log_id)
          FROM dba_scheduler_job_run_details d
         WHERE d.owner = j.owner AND d.job_name = j.job_name) AS last_message,
       ${
         // Les tâches des DBA se créent souvent sous SYSTEM : seules celles des autres
         // comptes d'Oracle sont « système ».
         v12
           ? "(SELECT u.oracle_maintained FROM dba_users u WHERE u.username = j.owner AND u.username <> 'SYSTEM')"
           : "CASE WHEN j.owner IN ('SYS', 'ORACLE_OCM', 'EXFSYS', 'XDB') THEN 'Y' ELSE 'N' END"
       } AS is_system
  FROM dba_scheduler_jobs j
 ORDER BY j.owner, j.job_name`,
      );
    }
    case 'mysql':
    case 'mariadb':
      return adminSql(
        'jobs',
        `SELECT CONCAT(EVENT_SCHEMA, '.', EVENT_NAME) AS id, EVENT_SCHEMA AS owner, EVENT_NAME AS name,
       DEFINER AS definer, EVENT_TYPE AS event_type, STATUS AS status,
       DATE_FORMAT(EXECUTE_AT, '%Y-%m-%dT%H:%i:%s') AS execute_at,
       INTERVAL_VALUE AS interval_value, INTERVAL_FIELD AS interval_field,
       DATE_FORMAT(STARTS, '%Y-%m-%dT%H:%i:%s') AS starts,
       DATE_FORMAT(ENDS, '%Y-%m-%dT%H:%i:%s') AS ends,
       DATE_FORMAT(LAST_EXECUTED, '%Y-%m-%dT%H:%i:%s') AS last_run,
       EVENT_DEFINITION AS command, EVENT_COMMENT AS description
  FROM information_schema.EVENTS
 ORDER BY EVENT_SCHEMA, EVENT_NAME`,
      );
    default:
      return '';
  }
}

/** Dernières exécutions d'une tâche (vingt au plus) ; vide si le serveur n'en garde pas. */
export function jobRunsSql(context: AdminContext, job: ServerJob): string {
  const { provider, version } = context;
  switch (provider) {
    case 'postgres':
      return adminSql(
        'jobRuns',
        `SELECT runid::text AS id, status, end_time IS NULL AS unfinished,
       to_char(start_time AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS start_time,
       EXTRACT(EPOCH FROM (end_time - start_time)) AS duration, return_message AS message
  FROM cron.job_run_details
 WHERE jobid = ${Number(job.id)}
 ORDER BY runid DESC
 LIMIT 20`,
      );
    case 'sql-server':
      return adminSql(
        'jobRuns',
        `SELECT TOP 20 CONVERT(varchar(12), h.instance_id) AS id, h.run_status AS status,
       CONVERT(varchar(19), msdb.dbo.agent_datetime(h.run_date, h.run_time), 126) AS start_time,
       ${agentSeconds('h.run_duration')} AS duration, h.message, ${failedStep('h')} AS step_message
  FROM msdb.dbo.sysjobhistory h
 WHERE h.job_id = ${sqlString(provider, job.id).replace(/^N/, '')} AND h.step_id = 0
 ORDER BY h.instance_id DESC`,
      );
    case 'oracle': {
      const message = version === null || version >= 18 ? 'errors' : 'additional_info';
      const runs = `SELECT TO_CHAR(log_id) AS id, status, ${oracleUtc('actual_start_date')} AS start_time,
       ${oracleSeconds('run_duration')} AS duration, SUBSTR(${message}, 1, 2000) AS message
  FROM dba_scheduler_job_run_details
 WHERE owner = ${sqlString(provider, job.owner ?? '')} AND job_name = ${sqlString(provider, job.name)}
 ORDER BY log_id DESC`;
      return adminSql(
        'jobRuns',
        version === null || version >= 12
          ? `${runs}\n FETCH FIRST 20 ROWS ONLY`
          : `SELECT * FROM (${runs}) WHERE ROWNUM <= 20`,
      );
    }
    default:
      return '';
  }
}

export const hasRunHistory = (provider: Provider) =>
  provider === 'postgres' || provider === 'sql-server' || provider === 'oracle';

/* Lecture des lignes. */

const nullable = (value: CheckRow[string]) => {
  const t = text(value);
  return t === '' ? null : t;
};

/** Version `1.6` → 1.6 (deux premiers nombres). */
function shortVersion(value: string | null): number | null {
  const match = /^(\d+)(?:\.(\d+))?/.exec(value ?? '');
  return match ? Number(`${match[1]}.${match[2] ?? 0}`) : null;
}

export function readJobsProbe(provider: Provider, rows: CheckRow[] | null): JobsProbe {
  const row = rows?.[0];
  if (!row) return { scheduler: 'unknown' };
  switch (provider) {
    case 'postgres': {
      const version = nullable(row.version);
      const cronDatabase = nullable(row.cron_database);
      return {
        // pg_cron lancé (bibliothèque préchargée) : son réglage de base existe.
        scheduler: cronDatabase ? 'on' : 'off',
        missing: version
          ? undefined
          : cronDatabase && cronDatabase !== text(row.current_database)
            ? 'pgCronElsewhere'
            : 'pgCron',
        cronDatabase,
        cronVersion: shortVersion(version),
        cronTimeZone: nullable(row.cron_timezone),
        now: nullable(row.server_now),
      };
    }
    case 'sql-server': {
      const agent = nullable(row.agent);
      return { scheduler: agent === null ? 'unknown' : /^running$/i.test(agent) ? 'on' : 'off' };
    }
    case 'oracle': {
      const queue = num(row.job_queue);
      return { scheduler: queue === null ? 'unknown' : queue > 0 ? 'on' : 'off' };
    }
    case 'mysql':
    case 'mariadb':
      return {
        scheduler: /^(on|1)$/i.test(text(row.scheduler)) ? 'on' : 'off',
        now: nullable(row.server_now),
      };
    default:
      return { scheduler: 'unknown' };
  }
}

const AGENT_STATUS: Record<number, JobStatus> = {
  0: 'failed',
  1: 'succeeded',
  2: 'retry',
  3: 'stopped',
  4: 'running',
};

function pgStatus(status: string | null, unfinished: boolean): JobStatus | null {
  if (!status) return null;
  if (status === 'succeeded') return 'succeeded';
  if (status === 'failed') return 'failed';
  return unfinished ? 'running' : 'unknown';
}

function oracleStatus(status: string | null): JobStatus | null {
  if (!status) return null;
  switch (status.toUpperCase()) {
    case 'SUCCEEDED':
      return 'succeeded';
    case 'FAILED':
    case 'BROKEN':
      return 'failed';
    case 'STOPPED':
      return 'stopped';
    default:
      return 'unknown';
  }
}

function job(base: Pick<ServerJob, 'id' | 'name'> & Partial<ServerJob>): ServerJob {
  return {
    owner: null,
    enabled: true,
    running: false,
    system: false,
    schedule: null,
    nextRun: null,
    lastRun: null,
    lastStatus: null,
    lastDuration: null,
    lastMessage: null,
    command: null,
    description: null,
    category: null,
    database: null,
    runs: null,
    failures: null,
    oneTime: false,
    ...base,
  };
}

export function readJobs(provider: Provider, rows: CheckRow[], probe: JobsProbe): JobList {
  const jobs = rows.map((row): ServerJob => {
    switch (provider) {
      case 'postgres': {
        const schedule = nullable(row.schedule);
        const status = pgStatus(nullable(row.last_status), bool(row.unfinished));
        return job({
          id: text(row.id),
          name: text(row.name),
          owner: nullable(row.owner),
          enabled: bool(row.enabled),
          running: status === 'running',
          schedule,
          nextRun:
            bool(row.enabled) &&
            schedule &&
            probe.now &&
            /^(utc|gmt|etc\/utc)?$/i.test(probe.cronTimeZone ?? '')
              ? cronNext(schedule, probe.now)
              : null,
          lastRun: nullable(row.last_run),
          lastStatus: status,
          lastDuration: num(row.last_duration),
          lastMessage: nullable(row.last_message)?.trim() ?? null,
          command: nullable(row.command),
          database: nullable(row.database),
          runs: num(row.runs),
          failures: num(row.failures),
        });
      }
      case 'sql-server': {
        const status =
          row.last_status === null ? null : (AGENT_STATUS[num(row.last_status) ?? -1] ?? 'unknown');
        return job({
          id: text(row.id),
          name: text(row.name),
          owner: nullable(row.owner),
          enabled: bool(row.enabled),
          running: bool(row.running),
          system: bool(row.is_system),
          schedule: nullable(row.schedule),
          nextRun: nullable(row.next_run),
          lastRun: nullable(row.last_run),
          lastStatus: status,
          lastDuration: num(row.last_duration),
          lastMessage: nullable(row.step_message) ?? nullable(row.last_message),
          command: nullable(row.command),
          // Texte mis d'office par sp_add_job : pas une description.
          description: /^No description available\.?$/i.test(text(row.description))
            ? null
            : nullable(row.description),
          category: nullable(row.category),
          database: nullable(row.database_name),
          runs: num(row.runs),
          failures: num(row.failures),
        });
      }
      case 'oracle': {
        const state = text(row.state).toUpperCase();
        return job({
          id: text(row.id),
          name: text(row.name),
          owner: nullable(row.owner),
          enabled: bool(row.enabled),
          running: state === 'RUNNING',
          system: bool(row.is_system),
          schedule: nullable(row.schedule),
          nextRun: nullable(row.next_run),
          lastRun: nullable(row.last_run),
          lastStatus: oracleStatus(nullable(row.last_status)),
          lastDuration: num(row.last_duration),
          lastMessage: nullable(row.last_message)?.trim() ?? null,
          command: nullable(row.command),
          description: nullable(row.description),
          category: nullable(row.category),
          runs: num(row.runs),
          failures: num(row.failures),
          oneTime: text(row.schedule_type).toUpperCase() === 'ONCE',
        });
      }
      case 'mysql':
      case 'mariadb': {
        const oneTime = /^ONE/i.test(text(row.event_type));
        const enabled = /^ENABLED$/i.test(text(row.status));
        const every = num(row.interval_value);
        const field = nullable(row.interval_field);
        return job({
          id: text(row.id),
          name: text(row.name),
          owner: nullable(row.owner),
          enabled,
          schedule: oneTime ? null : every !== null && field ? `${every} ${field}` : null,
          nextRun: !enabled
            ? null
            : oneTime
              ? nullable(row.execute_at)
              : eventNext(
                  nullable(row.starts),
                  every,
                  field,
                  nullable(row.ends),
                  probe.now ?? null,
                ),
          lastRun: nullable(row.last_run),
          command: nullable(row.command),
          description: nullable(row.description),
          category: nullable(row.definer),
          database: nullable(row.owner),
          oneTime,
        });
      }
      default:
        return job({ id: text(row.id), name: text(row.name) });
    }
  });
  return { ...probe, jobs };
}

export function readJobRuns(provider: Provider, rows: CheckRow[]): JobRun[] {
  return rows.map((row) => {
    const raw = nullable(row.status);
    const status =
      provider === 'sql-server'
        ? (AGENT_STATUS[num(row.status) ?? -1] ?? 'unknown')
        : provider === 'oracle'
          ? (oracleStatus(raw) ?? 'unknown')
          : (pgStatus(raw, bool(row.unfinished)) ?? 'unknown');
    return {
      id: text(row.id),
      start: nullable(row.start_time),
      duration: num(row.duration),
      status,
      message: (nullable(row.step_message) ?? nullable(row.message))?.trim() ?? null,
    };
  });
}

/* Prochaine exécution calculée. */

/** Valeurs d'un champ cron (`*`, `1,5`, `1-5`, `*\/15`, `1-30/5`) ; `null` si illisible. */
function cronField(field: string, min: number, max: number): Set<number> | null {
  const out = new Set<number>();
  for (const part of field.split(',')) {
    const match = /^(\*|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/.exec(part);
    if (!match) return null;
    const step = match[4] ? Number(match[4]) : 1;
    const from = match[1] === '*' ? min : Number(match[2]);
    const to = match[1] === '*' ? max : match[3] ? Number(match[3]) : match[4] ? max : from;
    if (step < 1 || from < min || to > max || from > to) return null;
    for (let v = from; v <= to; v += step) out.add(v);
  }
  return out;
}

/**
 * Prochaine exécution d'une expression cron à cinq champs (heure UTC), ou d'un intervalle de
 * pg_cron (« 30 seconds ») ; `null` pour une forme non reconnue (`$`, noms de jours…).
 */
export function cronNext(expression: string, nowIso: string): string | null {
  const now = new Date(nowIso);
  if (Number.isNaN(now.getTime())) return null;
  const seconds = /^(\d+)\s+seconds?$/i.exec(expression.trim());
  if (seconds) {
    const every = Number(seconds[1]) * 1000;
    if (!every) return null;
    return iso(new Date(Math.ceil((now.getTime() + 1) / every) * every));
  }
  const fields = expression.trim().split(/\s+/);
  if (fields.length !== 5) return null;
  const minutes = cronField(fields[0], 0, 59);
  const hours = cronField(fields[1], 0, 23);
  const days = cronField(fields[2], 1, 31);
  const months = cronField(fields[3], 1, 12);
  const weekdays = cronField(fields[4].replace(/\b7\b/g, '0'), 0, 6);
  if (!minutes || !hours || !days || !months || !weekdays) return null;
  // Jour du mois et jour de la semaine tous deux restreints : l'un ou l'autre suffit (cron).
  const anyDay = fields[2] === '*';
  const anyWeekday = fields[4] === '*';
  const t = new Date(now.getTime());
  t.setUTCSeconds(0, 0);
  t.setUTCMinutes(t.getUTCMinutes() + 1);
  for (let i = 0; i < 366 * 24 * 60; i++) {
    const dayOk =
      anyDay && anyWeekday
        ? true
        : anyDay
          ? weekdays.has(t.getUTCDay())
          : anyWeekday
            ? days.has(t.getUTCDate())
            : days.has(t.getUTCDate()) || weekdays.has(t.getUTCDay());
    if (!months.has(t.getUTCMonth() + 1) || !dayOk) {
      t.setUTCHours(0, 0, 0, 0);
      t.setUTCDate(t.getUTCDate() + 1);
      continue;
    }
    if (!hours.has(t.getUTCHours())) {
      t.setUTCMinutes(0);
      t.setUTCHours(t.getUTCHours() + 1);
      continue;
    }
    if (minutes.has(t.getUTCMinutes())) return iso(t);
    t.setUTCMinutes(t.getUTCMinutes() + 1);
  }
  return null;
}

const iso = (date: Date) => `${date.toISOString().slice(0, 19)}Z`;

const EVENT_UNITS: Record<string, [unit: 'ms' | 'month', size: number]> = {
  SECOND: ['ms', 1000],
  MINUTE: ['ms', 60_000],
  HOUR: ['ms', 3_600_000],
  DAY: ['ms', 86_400_000],
  WEEK: ['ms', 7 * 86_400_000],
  MONTH: ['month', 1],
  QUARTER: ['month', 3],
  YEAR: ['month', 12],
};

/**
 * Prochaine exécution d'un événement récurrent de MySQL / MariaDB : début + n intervalles après
 * l'heure du serveur (heures du serveur, sans fuseau) ; `null` pour une unité composée.
 */
export function eventNext(
  starts: string | null,
  every: number | null,
  field: string | null,
  ends: string | null,
  nowText: string | null,
): string | null {
  if (!starts || !every || !field || !nowText) return null;
  const unit = EVENT_UNITS[field.toUpperCase()];
  if (!unit) return null;
  // Heures du serveur lues comme UTC des deux côtés : seul l'écart compte.
  const start = new Date(`${starts}Z`).getTime();
  const now = new Date(`${nowText}Z`).getTime();
  if (Number.isNaN(start) || Number.isNaN(now)) return null;
  let next: number;
  if (start > now) next = start;
  else if (unit[0] === 'ms') {
    const step = every * unit[1];
    next = start + Math.ceil((now - start + 1) / step) * step;
  } else {
    const date = new Date(start);
    const step = every * unit[1];
    const months =
      (new Date(now).getUTCFullYear() - date.getUTCFullYear()) * 12 +
      new Date(now).getUTCMonth() -
      date.getUTCMonth();
    let k = Math.max(0, Math.floor(months / step));
    const at = (n: number) => {
      const d = new Date(start);
      d.setUTCMonth(d.getUTCMonth() + n * step);
      return d.getTime();
    };
    while (at(k) <= now) k++;
    next = at(k);
  }
  if (ends && next > new Date(`${ends}Z`).getTime()) return null;
  return new Date(next).toISOString().slice(0, 19);
}

/* Actions. */

export type JobAction = 'run' | 'stop' | 'enable' | 'disable' | 'drop';

/** Actions proposées pour une tâche. */
export function jobActions(provider: Provider, j: ServerJob): JobAction[] {
  const out: JobAction[] = [];
  if ((provider === 'sql-server' || provider === 'oracle') && !j.running) out.push('run');
  if ((provider === 'sql-server' || provider === 'oracle') && j.running) out.push('stop');
  out.push(j.enabled ? 'disable' : 'enable');
  out.push('drop');
  return out;
}

/** Nom d'une tâche Oracle dans un appel de DBMS_SCHEDULER : `'"HR"."PURGE"'`. */
const oracleJobName = (j: JobRef) =>
  sqlString('oracle', `"${(j.owner ?? '').replace(/"/g, '""')}"."${j.name.replace(/"/g, '""')}"`);

const eventName = (provider: Provider, j: JobRef) =>
  `${quoteIdent(provider, j.owner ?? '')}.${quoteIdent(provider, j.name)}`;

/** Ce qu'il faut d'une tâche pour agir sur elle (`id` : pg_cron seulement). */
export type JobRef = Pick<ServerJob, 'owner' | 'name' | 'running'> & { id?: string };

export function jobScript(
  context: AdminContext,
  j: JobRef,
  action: JobAction,
  probe: Pick<JobsProbe, 'cronVersion'> = {},
): AdminScript {
  const { provider } = context;
  switch (provider) {
    case 'postgres': {
      const id = Number(j.id);
      if (action === 'drop') return { statements: [`SELECT cron.unschedule(${id})`] };
      if (action === 'enable' || action === 'disable') {
        const active = action === 'enable';
        // cron.alter_job : pg_cron 1.4 et après.
        return {
          statements: [
            probe.cronVersion != null && probe.cronVersion < 1.4
              ? `UPDATE cron.job SET active = ${active} WHERE jobid = ${id}`
              : `SELECT cron.alter_job(${id}, active := ${active})`,
          ],
        };
      }
      return { statements: [] };
    }
    case 'sql-server': {
      const name = `@job_name = ${sqlString(provider, j.name)}`;
      switch (action) {
        case 'run':
          return { statements: [`EXEC msdb.dbo.sp_start_job ${name}`] };
        case 'stop':
          return { statements: [`EXEC msdb.dbo.sp_stop_job ${name}`] };
        case 'enable':
        case 'disable':
          return {
            statements: [
              `EXEC msdb.dbo.sp_update_job ${name}, @enabled = ${action === 'enable' ? 1 : 0}`,
            ],
          };
        case 'drop':
          return { statements: [`EXEC msdb.dbo.sp_delete_job ${name}`] };
      }
      break;
    }
    case 'oracle': {
      const name = oracleJobName(j);
      // Tâche en cours : DISABLE la laisse finir, DROP_JOB l'arrête d'abord (sinon ORA-27478).
      const force = j.running ? ', force => TRUE' : '';
      const call = (body: string) => `BEGIN\n  ${body};\nEND;`;
      switch (action) {
        case 'run':
          return {
            statements: [call(`DBMS_SCHEDULER.RUN_JOB(${name}, use_current_session => FALSE)`)],
          };
        case 'stop':
          return { statements: [call(`DBMS_SCHEDULER.STOP_JOB(${name})`)] };
        case 'enable':
          return { statements: [call(`DBMS_SCHEDULER.ENABLE(${name})`)] };
        case 'disable':
          return { statements: [call(`DBMS_SCHEDULER.DISABLE(${name}${force})`)] };
        case 'drop':
          return { statements: [call(`DBMS_SCHEDULER.DROP_JOB(${name}${force})`)] };
      }
      break;
    }
    case 'mysql':
    case 'mariadb':
      switch (action) {
        case 'enable':
        case 'disable':
          return { statements: [`ALTER EVENT ${eventName(provider, j)} ${action.toUpperCase()}`] };
        case 'drop':
          return { statements: [`DROP EVENT ${eventName(provider, j)}`] };
        default:
          return { statements: [] };
      }
  }
  return { statements: [] };
}

/** Mise en marche du planificateur, quand une instruction suffit (événements de MySQL / MariaDB). */
export function schedulerScript(context: AdminContext): AdminScript | null {
  return context.provider === 'mysql' || context.provider === 'mariadb'
    ? { statements: ['SET GLOBAL event_scheduler = ON'] }
    : null;
}

/** Modèle d'une nouvelle tâche, ouvert dans une feuille (jamais exécuté d'office). */
export function jobTemplate(provider: Provider, schema: string | null): string {
  switch (provider) {
    case 'postgres':
      return `-- Nouvelle tâche pg_cron (heures en UTC, sauf réglage cron.timezone).
-- Format : minute heure jour-du-mois mois jour-de-la-semaine.
SELECT cron.schedule(
  'nom_de_la_tache',
  '0 3 * * *',
  $$VACUUM ANALYZE${schema ? ` ${quoteIdent(provider, schema)}.` : ' '}ma_table$$
);

-- Dans une autre base que celle de pg_cron :
-- SELECT cron.schedule_in_database('nom', '0 3 * * *', $$...$$, 'autre_base');
`;
    case 'sql-server':
      return `-- Nouvelle tâche de SQL Server Agent : chaque nuit à 2 h.
USE msdb;
GO
EXEC dbo.sp_add_job @job_name = N'Nom de la tâche', @description = N'';
EXEC dbo.sp_add_jobstep @job_name = N'Nom de la tâche', @step_name = N'Étape 1',
     @subsystem = N'TSQL', @database_name = N'${schema ?? 'master'}',
     @command = N'EXEC dbo.ma_procedure;';
EXEC dbo.sp_add_schedule @schedule_name = N'Chaque nuit', @freq_type = 4,
     @freq_interval = 1, @active_start_time = 020000;
EXEC dbo.sp_attach_schedule @job_name = N'Nom de la tâche', @schedule_name = N'Chaque nuit';
EXEC dbo.sp_add_jobserver @job_name = N'Nom de la tâche';
GO
`;
    case 'oracle':
      return `-- Nouvelle tâche DBMS_SCHEDULER : chaque nuit à 2 h.
BEGIN
  DBMS_SCHEDULER.CREATE_JOB(
    job_name        => '${schema ? `${schema}.` : ''}NOM_DE_LA_TACHE',
    job_type        => 'PLSQL_BLOCK',
    job_action      => 'BEGIN ma_procedure; END;',
    repeat_interval => 'FREQ=DAILY;BYHOUR=2;BYMINUTE=0',
    enabled         => TRUE,
    comments        => '');
END;
/
`;
    case 'mysql':
    case 'mariadb':
      return `-- Nouvel événement (le planificateur doit être en marche : event_scheduler = ON).
CREATE EVENT ${schema ? `${quoteIdent(provider, schema)}.` : ''}nom_de_l_evenement
  ON SCHEDULE EVERY 1 DAY STARTS CURRENT_DATE + INTERVAL 1 DAY + INTERVAL 2 HOUR
  COMMENT ''
  DO
    CALL ma_procedure();
`;
    default:
      return '';
  }
}

/** Filtre de la liste. */
export interface JobFilter {
  search: string;
  state: 'all' | 'failed' | 'disabled' | 'running';
  system: boolean;
}

export function filterJobs(jobs: ServerJob[], filter: JobFilter): ServerJob[] {
  const search = filter.search.trim().toLowerCase();
  return jobs.filter(
    (j) =>
      (filter.system || !j.system) &&
      (filter.state === 'all' ||
        (filter.state === 'failed' && j.lastStatus === 'failed') ||
        (filter.state === 'disabled' && !j.enabled) ||
        (filter.state === 'running' && j.running)) &&
      (!search ||
        [j.name, j.owner, j.command, j.description, j.schedule].some((v) =>
          v?.toLowerCase().includes(search),
        )),
  );
}
