// Charge de la base (bilan de santé, #110) : requêtes qui prennent l'essentiel du temps et
// attentes dominantes, pour PostgreSQL, SQL Server et Oracle (requêtes seulement pour MySQL et
// MariaDB). Requêtes essayées sur PostgreSQL 16, SQL Server 2022, Oracle 23ai Free, MySQL 8.0
// et MariaDB 10.11 ; évaluations testées dans `queries.test.ts`.
//
// Oracle : sans le Diagnostics Pack (réglage de la connexion, `CheckContext.diagnosticsPack`),
// seulement les vues V$ cumulées depuis le démarrage (V$SQLAREA, V$SYSTEM_EVENT) ; avec lui,
// l'historique des sessions actives (V$ACTIVE_SESSION_HISTORY) de la dernière heure. Jamais AWR.

import { sqlString } from '../../ddl/comment';
import {
  bool,
  CheckUnavailable,
  formatDuration,
  formatNumber,
  num,
  sqlExcerpt,
  text,
  type CheckContext,
  type CheckId,
  type Finding,
  type QueryCheck,
  type Severity,
} from '../model';

/** Part du temps à partir de laquelle une requête est signalée, puis en avertissement. */
const SQL_SHARE = 20;
const SQL_SHARE_WARNING = 50;
/** Temps cumulé (s) en dessous duquel rien n'est signalé (serveur peu chargé). */
const SQL_MIN_SECONDS = 60;
const WAIT_MIN_SECONDS = 60;

/** Marque des requêtes du bilan : elles ne comptent pas dans la charge. */
const OWN = "'/* datanuki:checkup%'";

/** Une requête qui prend une grosse part du temps. */
interface TopStatement {
  id: string;
  owner: string;
  percent: number;
  seconds: number;
  executions: number | null;
  text: string;
  script?: string;
}

function topSqlFindings(
  check: CheckId,
  variant: string,
  statements: TopStatement[],
  ctx: CheckContext,
): Finding[] {
  return statements
    .filter(
      (s) =>
        s.percent >= SQL_SHARE &&
        s.seconds >= SQL_MIN_SECONDS &&
        !s.text.trimStart().startsWith('/* datanuki:checkup'),
    )
    .map((s) => ({
      check,
      variant,
      severity: s.percent >= SQL_SHARE_WARNING ? 'warning' : 'info',
      schema: ctx.schema,
      object: s.id,
      params: {
        id: s.id,
        owner: s.owner || '?',
        percent: formatNumber(ctx.locale, s.percent),
        elapsed: formatDuration(ctx.locale, s.seconds),
        executions: formatNumber(ctx.locale, s.executions ?? 0),
        average: formatDuration(ctx.locale, s.executions ? s.seconds / s.executions : 0),
        excerpt: sqlExcerpt(s.text),
      },
      script: s.script,
    }));
}

/** Famille d'attentes : ce qu'elle dit de la base, seuil (part du temps) et gravité. */
interface WaitGroup {
  variant: string;
  threshold: number;
  severity: Severity;
}

/** Attentes regroupées par famille, signalées au-delà du seuil de la famille. */
function waitFindings(
  check: CheckId,
  rows: { family: WaitGroup | null; event: string; percent: number; seconds: number }[],
  ctx: CheckContext,
): Finding[] {
  const groups = new Map<
    string,
    { group: WaitGroup; percent: number; seconds: number; events: string[] }
  >();
  for (const row of rows) {
    if (!row.family) continue;
    const entry = groups.get(row.family.variant) ?? {
      group: row.family,
      percent: 0,
      seconds: 0,
      events: [],
    };
    entry.percent += row.percent;
    entry.seconds += row.seconds;
    entry.events.push(row.event);
    groups.set(row.family.variant, entry);
  }
  return [...groups.values()]
    .filter((g) => g.percent >= g.group.threshold && g.seconds >= WAIT_MIN_SECONDS)
    .sort((a, b) => b.percent - a.percent)
    .map((g) => ({
      check,
      variant: g.group.variant,
      severity: g.group.severity,
      schema: ctx.schema,
      object: g.group.variant,
      params: {
        percent: formatNumber(ctx.locale, g.percent),
        events: g.events.slice(0, 3).join(', '),
        elapsed: formatDuration(ctx.locale, g.seconds),
      },
    }));
}

/* PostgreSQL. */

/**
 * Requêtes qui prennent l'essentiel du temps d'exécution de la base, d'après
 * pg_stat_statements (cumulé depuis la remise à zéro de ses statistiques). Le texte des
 * requêtes des autres rôles demande pg_read_all_stats.
 */
export const pgTopSql: QueryCheck = {
  id: 'pgTopSql',
  category: 'performance',
  providers: ['postgres'],
  minVersion: 13,
  requires: true,
  sql: () => `SELECT s.queryid::text AS query_id, r.rolname AS role_name, s.calls,
  round((s.total_exec_time / 1000)::numeric, 1) AS elapsed_s,
  round((100 * s.total_exec_time / nullif(sum(s.total_exec_time) OVER (), 0))::numeric, 1) AS share_pct,
  left(s.query, 4000) AS sql_text
FROM pg_stat_statements s
LEFT JOIN pg_roles r ON r.oid = s.userid
WHERE s.dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
  AND s.query NOT LIKE ${OWN}
ORDER BY s.total_exec_time DESC
LIMIT 10`,
  evaluate(rows, ctx) {
    return topSqlFindings(
      'pgTopSql',
      'finding',
      // Requêtes d'autres rôles sans pg_read_all_stats : ni identifiant ni texte.
      rows
        .filter((row) => text(row.query_id))
        .map((row) => {
          const sql = text(row.sql_text);
          const readable = sql && !sql.startsWith('<');
          return {
            id: text(row.query_id),
            owner: text(row.role_name),
            percent: num(row.share_pct) ?? 0,
            seconds: num(row.elapsed_s) ?? 0,
            executions: num(row.calls),
            text: sql,
            // Texte normalisé ($1, $2…) : à compléter avant EXPLAIN.
            script: readable ? `EXPLAIN\n${sql.trim().replace(/;\s*$/, '')};` : undefined,
          };
        }),
      ctx,
    );
  },
};

/* SQL Server. */

/**
 * Attentes du serveur depuis son démarrage (sys.dm_os_wait_stats), sans les attentes
 * bénignes (tâches de fond en sommeil) ; droit VIEW SERVER STATE.
 */
const BENIGN_WAITS = [
  'BROKER_EVENTHANDLER',
  'BROKER_RECEIVE_WAITFOR',
  'BROKER_TASK_STOP',
  'BROKER_TO_FLUSH',
  'BROKER_TRANSMITTER',
  'CHECKPOINT_QUEUE',
  'CHKPT',
  'CLR_AUTO_EVENT',
  'CLR_MANUAL_EVENT',
  'CLR_SEMAPHORE',
  'DIRTY_PAGE_POLL',
  'DISPATCHER_QUEUE_SEMAPHORE',
  'EXECSYNC',
  'FSAGENT',
  'FT_IFTS_SCHEDULER_IDLE_WAIT',
  'FT_IFTSHC_MUTEX',
  'KSOURCE_WAKEUP',
  'LAZYWRITER_SLEEP',
  'LOGMGR_QUEUE',
  'MEMORY_ALLOCATION_EXT',
  'ONDEMAND_TASK_QUEUE',
  'PREEMPTIVE_XE_GETTARGETSTATE',
  'PWAIT_ALL_COMPONENTS_INITIALIZED',
  'PWAIT_DIRECTLOGCONSUMER_GETNEXT',
  'PWAIT_EXTENSIBILITY_CLEANUP_TASK',
  'REQUEST_FOR_DEADLOCK_SEARCH',
  'RESOURCE_QUEUE',
  'SERVER_IDLE_CHECK',
  'SNI_HTTP_ACCEPT',
  'SOS_WORK_DISPATCHER',
  'SP_SERVER_DIAGNOSTICS_SLEEP',
  'SQLTRACE_BUFFER_FLUSH',
  'SQLTRACE_INCREMENTAL_FLUSH_SLEEP',
  'SQLTRACE_WAIT_ENTRIES',
  'STARTUP_DEPENDENCY_MANAGER',
  'UCS_SESSION_REGISTRATION',
  'VDI_CLIENT_OTHER',
  'WAIT_FOR_RESULTS',
  'WAITFOR',
  'WAITFOR_TASKSHUTDOWN',
  'XE_DISPATCHER_JOIN',
  'XE_DISPATCHER_WAIT',
  'XE_LIVE_TARGET_TVF',
  'XE_TIMER_EVENT',
];
const BENIGN_PREFIXES = ['SLEEP_', 'HADR_', 'QDS_', 'DBMIRROR', 'PARALLEL_REDO', 'WAIT_XTP_'];

/** Familles d'attentes de SQL Server (préfixes des types d'attente). */
const MSSQL_FAMILIES: [RegExp, WaitGroup][] = [
  [/^LCK_M_/, { variant: 'lock', threshold: 20, severity: 'warning' }],
  [/^WRITELOG$/, { variant: 'commit', threshold: 30, severity: 'info' }],
  [/^PAGEIOLATCH_/, { variant: 'io', threshold: 50, severity: 'info' }],
  [/^(CXPACKET|CXCONSUMER|CXSYNC_)/, { variant: 'parallelism', threshold: 50, severity: 'info' }],
  [/^SOS_SCHEDULER_YIELD$/, { variant: 'cpu', threshold: 40, severity: 'info' }],
  [/^PAGELATCH_/, { variant: 'latch', threshold: 20, severity: 'info' }],
  [/^ASYNC_NETWORK_IO$/, { variant: 'network', threshold: 30, severity: 'info' }],
  [/^RESOURCE_SEMAPHORE$/, { variant: 'memory', threshold: 10, severity: 'warning' }],
  [/^THREADPOOL$/, { variant: 'threads', threshold: 1, severity: 'warning' }],
];

export const mssqlFamily = (waitType: string) =>
  MSSQL_FAMILIES.find(([pattern]) => pattern.test(waitType))?.[1] ?? null;

export const mssqlTopWaits: QueryCheck = {
  id: 'mssqlTopWaits',
  category: 'performance',
  providers: ['sql-server'],
  requires: true,
  sql: () => `SELECT TOP (20) wait_type, waiting_tasks_count AS waits,
  CAST(wait_time_ms / 1000.0 AS decimal(18, 1)) AS seconds,
  CAST(100.0 * wait_time_ms / SUM(wait_time_ms) OVER () AS decimal(5, 1)) AS share_pct
FROM sys.dm_os_wait_stats
WHERE wait_time_ms > 0
  AND wait_type NOT IN (${BENIGN_WAITS.map((w) => `N'${w}'`).join(', ')})
  AND ${BENIGN_PREFIXES.map((p) => `wait_type NOT LIKE N'${p}%'`).join(' AND ')}
ORDER BY wait_time_ms DESC`,
  evaluate(rows, ctx) {
    return waitFindings(
      'mssqlTopWaits',
      rows.map((row) => ({
        family: mssqlFamily(text(row.wait_type)),
        event: text(row.wait_type),
        percent: num(row.share_pct) ?? 0,
        seconds: num(row.seconds) ?? 0,
      })),
      ctx,
    );
  },
};

/**
 * Requêtes qui prennent l'essentiel du temps des plans en cache (sys.dm_exec_query_stats,
 * regroupées par forme de requête) ; droit VIEW SERVER STATE. Script : le plan en cache.
 */
export const mssqlTopSql: QueryCheck = {
  id: 'mssqlTopSql',
  category: 'performance',
  providers: ['sql-server'],
  requires: true,
  sql: () => `WITH q AS (
  SELECT query_hash, SUM(execution_count) AS executions, SUM(total_elapsed_time) AS elapsed_us
  FROM sys.dm_exec_query_stats
  GROUP BY query_hash
)
SELECT TOP (10) CONVERT(varchar(20), q.query_hash, 1) AS query_key, q.executions,
  CAST(q.elapsed_us / 1000000.0 AS decimal(18, 1)) AS elapsed_s,
  CAST(100.0 * q.elapsed_us / NULLIF(SUM(q.elapsed_us) OVER (), 0) AS decimal(5, 1)) AS share_pct,
  DB_NAME(t.dbid) AS database_name,
  SUBSTRING(t.text, r.statement_start_offset / 2 + 1,
    (CASE r.statement_end_offset WHEN -1 THEN DATALENGTH(t.text) ELSE r.statement_end_offset END
      - r.statement_start_offset) / 2 + 1) AS sql_text
FROM q
CROSS APPLY (SELECT TOP (1) s.sql_handle, s.statement_start_offset, s.statement_end_offset
             FROM sys.dm_exec_query_stats s WHERE s.query_hash = q.query_hash) r
CROSS APPLY sys.dm_exec_sql_text(r.sql_handle) t
ORDER BY q.elapsed_us DESC`,
  evaluate(rows, ctx) {
    return topSqlFindings(
      'mssqlTopSql',
      'finding',
      rows.map((row) => {
        const key = text(row.query_key);
        return {
          id: key,
          owner: text(row.database_name),
          percent: num(row.share_pct) ?? 0,
          seconds: num(row.elapsed_s) ?? 0,
          executions: num(row.executions),
          text: text(row.sql_text),
          script: /^0x[0-9A-F]+$/i.test(key)
            ? `SELECT TOP (1) p.query_plan\nFROM sys.dm_exec_query_stats s\nCROSS APPLY sys.dm_exec_query_plan(s.plan_handle) p\nWHERE s.query_hash = ${key}\nORDER BY s.total_elapsed_time DESC;`
            : undefined,
        };
      }),
      ctx,
    );
  },
};

/* Oracle. */

/** Familles d'attentes d'Oracle (classes de V$EVENT_NAME, « ON CPU » de l'ASH). */
const ORACLE_FAMILIES: Record<string, WaitGroup> = {
  'User I/O': { variant: 'io', threshold: 50, severity: 'info' },
  'System I/O': { variant: 'io', threshold: 50, severity: 'info' },
  Commit: { variant: 'commit', threshold: 30, severity: 'info' },
  Application: { variant: 'lock', threshold: 20, severity: 'warning' },
  Concurrency: { variant: 'concurrency', threshold: 20, severity: 'info' },
  Configuration: { variant: 'configuration', threshold: 10, severity: 'warning' },
  Network: { variant: 'network', threshold: 30, severity: 'info' },
  CPU: { variant: 'cpu', threshold: 60, severity: 'info' },
};

export const oracleFamily = (waitClass: string) => ORACLE_FAMILIES[waitClass] ?? null;

/**
 * Attentes dominantes : sans le pack, V$SYSTEM_EVENT depuis le démarrage (hors attentes
 * inactives) ; avec lui, les sessions actives de la dernière heure (CPU compris). Lire les
 * vues V$ demande un droit sur le dictionnaire.
 */
export const oraTopWaits: QueryCheck = {
  id: 'oraTopWaits',
  category: 'performance',
  providers: ['oracle'],
  requires: true,
  sql: ({ diagnosticsPack }) =>
    diagnosticsPack
      ? `SELECT * FROM (
  SELECT NVL(event, 'ON CPU') AS event, NVL(wait_class, 'CPU') AS wait_class, COUNT(*) AS seconds,
    ROUND(RATIO_TO_REPORT(COUNT(*)) OVER () * 100, 1) AS share_pct
  FROM v$active_session_history
  WHERE sample_time > SYSTIMESTAMP - INTERVAL '1' HOUR AND session_type = 'FOREGROUND'
  GROUP BY NVL(event, 'ON CPU'), NVL(wait_class, 'CPU')
  ORDER BY COUNT(*) DESC
) WHERE ROWNUM <= 20`
      : `SELECT * FROM (
  SELECT event, wait_class, ROUND(time_waited_micro / 1e6, 1) AS seconds,
    ROUND(RATIO_TO_REPORT(time_waited_micro) OVER () * 100, 1) AS share_pct
  FROM v$system_event
  WHERE wait_class <> 'Idle'
  ORDER BY time_waited_micro DESC
) WHERE ROWNUM <= 20`,
  evaluate(rows, ctx) {
    return waitFindings(
      'oraTopWaits',
      rows.map((row) => ({
        family: oracleFamily(text(row.wait_class)),
        event: text(row.event),
        percent: num(row.share_pct) ?? 0,
        seconds: num(row.seconds) ?? 0,
      })),
      ctx,
    );
  },
};

/** Plan réel d'une requête en mémoire (DBMS_XPLAN.DISPLAY_CURSOR : hors Diagnostics Pack). */
const displayCursor = (sqlId: string) =>
  `SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY_CURSOR(${sqlString('oracle', sqlId)}, NULL, 'TYPICAL'));`;

/**
 * Requêtes qui prennent l'essentiel du temps : sans le pack, V$SQLAREA (cumulé depuis leur
 * chargement en mémoire) ; avec lui, les sessions actives de la dernière heure. Les requêtes
 * de SYS (internes) et les blocs PL/SQL (leur temps est déjà celui des requêtes qu'ils
 * lancent) sont laissés de côté. Script : le plan réel (DISPLAY_CURSOR).
 */
export const oraTopSql: QueryCheck = {
  id: 'oraTopSql',
  category: 'performance',
  providers: ['oracle'],
  requires: true,
  sql: ({ diagnosticsPack }) =>
    diagnosticsPack
      ? `SELECT * FROM (
  SELECT h.sql_id, MAX(u.username) AS parsing_schema, COUNT(*) AS samples,
    ROUND(RATIO_TO_REPORT(COUNT(*)) OVER () * 100, 1) AS share_pct,
    MAX(a.executions) AS executions, MAX(DBMS_LOB.SUBSTR(a.sql_fulltext, 4000, 1)) AS sql_text
  FROM v$active_session_history h
  LEFT JOIN all_users u ON u.user_id = h.user_id
  LEFT JOIN v$sqlarea a ON a.sql_id = h.sql_id
  WHERE h.sample_time > SYSTIMESTAMP - INTERVAL '1' HOUR AND h.session_type = 'FOREGROUND'
    AND h.sql_id IS NOT NULL AND h.user_id <> 0 AND NVL(a.command_type, 0) <> 47
    AND NVL(a.sql_text, ' ') NOT LIKE ${OWN}
  GROUP BY h.sql_id
  ORDER BY COUNT(*) DESC
) WHERE ROWNUM <= 10`
      : `SELECT * FROM (
  SELECT sql_id, parsing_schema_name AS parsing_schema, executions,
    ROUND(elapsed_time / 1e6, 1) AS elapsed_s,
    ROUND(RATIO_TO_REPORT(elapsed_time) OVER () * 100, 1) AS share_pct,
    DBMS_LOB.SUBSTR(sql_fulltext, 4000, 1) AS sql_text
  FROM v$sqlarea
  WHERE parsing_schema_name <> 'SYS' AND command_type <> 47 AND sql_text NOT LIKE ${OWN}
  ORDER BY elapsed_time DESC
) WHERE ROWNUM <= 10`,
  evaluate(rows, ctx) {
    const ash = ctx.diagnosticsPack;
    return topSqlFindings(
      'oraTopSql',
      ash ? 'ash' : 'finding',
      rows.map((row) => {
        const sqlId = text(row.sql_id);
        return {
          id: sqlId,
          owner: text(row.parsing_schema),
          percent: num(row.share_pct) ?? 0,
          // ASH : un échantillon par seconde et par session active.
          seconds: num(ash ? row.samples : row.elapsed_s) ?? 0,
          executions: num(row.executions),
          text: text(row.sql_text),
          script: sqlId ? displayCursor(sqlId) : undefined,
        };
      }),
      ctx,
    );
  },
};

/** Vues des packs payants d'Oracle (Diagnostics, Tuning) : jamais lues sans licence. */
export const ORACLE_PACK_VIEWS =
  /\b(v\$active_session_history|gv\$active_session_history|dba_hist_\w+|v\$sql_monitor\w*|dba_advisor_\w+|dbms_workload_repository|dbms_sqltune|dbms_addm)\b/i;

/* MySQL et MariaDB. */

/** Instructions dont EXPLAIN donne le plan. */
const EXPLAINABLE = /^\s*(select|insert|update|delete|replace|with)\b/i;

/**
 * Requêtes qui prennent l'essentiel du temps, d'après les empreintes de performance_schema
 * (events_statements_summary_by_digest, cumulé depuis le démarrage ou la dernière remise à
 * zéro), tout le serveur. performance_schema coupé (par défaut sur MariaDB) : « non vérifié »,
 * d'où la ligne toujours rendue par la jointure externe. Le texte normalisé (`?` à la place des
 * valeurs) ne contient aucune donnée ; tronqué ou avec une liste repliée (`...`), pas de script.
 */
export const mysqlTopSql: QueryCheck = {
  id: 'mysqlTopSql',
  category: 'performance',
  providers: ['mysql', 'mariadb'],
  minVersion: 8,
  requires: true,
  sql: () => `SELECT @@GLOBAL.performance_schema AS ps_enabled, d.query_id, d.schema_name, d.calls,
  d.elapsed_s, d.share_pct, d.sql_text
FROM (SELECT 1 AS one) one
LEFT JOIN (
  SELECT DIGEST AS query_id, SCHEMA_NAME AS schema_name, COUNT_STAR AS calls,
    ROUND(SUM_TIMER_WAIT / 1e12, 1) AS elapsed_s,
    ROUND(100 * SUM_TIMER_WAIT / NULLIF(SUM(SUM_TIMER_WAIT) OVER (), 0), 1) AS share_pct,
    LEFT(DIGEST_TEXT, 4000) AS sql_text
  FROM performance_schema.events_statements_summary_by_digest
  WHERE DIGEST IS NOT NULL
  ORDER BY SUM_TIMER_WAIT DESC
  LIMIT 10
) d ON TRUE`,
  evaluate(rows, ctx) {
    if (rows.length && !bool(rows[0].ps_enabled))
      throw new CheckUnavailable('performanceSchemaOff');
    return topSqlFindings(
      'mysqlTopSql',
      'finding',
      rows
        .filter((row) => text(row.query_id))
        .map((row) => {
          const sql = text(row.sql_text).trim();
          return {
            // Empreinte de 32 (MariaDB) ou 64 (MySQL) chiffres : le début suffit à la retrouver.
            id: text(row.query_id).slice(0, 16),
            owner: text(row.schema_name),
            percent: num(row.share_pct) ?? 0,
            seconds: num(row.elapsed_s) ?? 0,
            executions: num(row.calls),
            text: sql,
            script: EXPLAINABLE.test(sql) && !sql.includes('...') ? `EXPLAIN\n${sql};` : undefined,
          };
        }),
      ctx,
    );
  },
};
