// Administration (#110) dans la démonstration : paramètres du serveur, comptes et rôles (tâches
// et stockage : `demoAdminJobs.ts`). SQLite n'a ni pg_settings, ni sys.configurations, ni V$ :
// chaque lecture reçoit des lignes de la forme de celles d'un vrai serveur (relevées sur
// PostgreSQL, SQL Server, Oracle, MySQL et MariaDB), et les instructions des écrans (ALTER
// SYSTEM, sp_configure, CREATE ROLE, GRANT…) changent ces lignes : l'écran relu montre l'effet
// de la modification.

import { adminIdOf } from '../admin/model';
import { demoJobsAndStorage } from './demoAdminJobs';
import { pgUnitValue } from '../admin/parameters';
import type { CheckRow } from '../checkup/model';
import type { ColumnMeta, Provider, Row } from '../types';

type Answer = { columns: ColumnMeta[]; rows: Row[] };

/** Lignes nommées → réponse du moteur (colonnes dans l'ordre de la première ligne). */
function answer(rows: CheckRow[], names?: string[]): Answer {
  const columns = names ?? Object.keys(rows[0] ?? {});
  return {
    columns: columns.map((name) => ({ name, typeName: 'text', kind: 'text' })),
    rows: rows.map((row) => columns.map((name) => row[name] ?? null)),
  };
}

/* Paramètres. */

const pg = (
  name: string,
  display: string,
  vartype: string,
  context: string,
  category: string,
  short_desc: string,
  more: Partial<CheckRow> = {},
): CheckRow => ({
  name,
  display,
  setting: display,
  unit: null,
  vartype,
  context,
  category,
  short_desc,
  boot_val: display,
  reset_val: display,
  min_val: null,
  max_val: null,
  enum_values: null,
  pending_restart: false,
  ...more,
});

const PG_COLUMNS = Object.keys(pg('', '', '', '', '', ''));

function postgresParameters(): CheckRow[] {
  const res = 'Resource Usage / Memory';
  const conn = 'Connections and Authentication / Connection Settings';
  const log = 'Reporting and Logging / What to Log';
  const vacuum = 'Autovacuum';
  const plan = 'Query Tuning / Planner Cost Constants';
  return [
    pg(
      'shared_buffers',
      '128MB',
      'integer',
      'postmaster',
      res,
      'Sets the number of shared memory buffers used by the server.',
      {
        setting: '16384',
        unit: '8kB',
        boot_val: '16384',
        reset_val: '16384',
        min_val: '16',
        max_val: '1073741823',
      },
    ),
    pg(
      'work_mem',
      '16MB',
      'integer',
      'user',
      res,
      'Sets the maximum memory to be used for query workspaces.',
      {
        setting: '16384',
        unit: 'kB',
        boot_val: '4096',
        reset_val: '16384',
        min_val: '64',
        max_val: '2147483647',
      },
    ),
    pg(
      'maintenance_work_mem',
      '64MB',
      'integer',
      'user',
      res,
      'Sets the maximum memory to be used for maintenance operations.',
      {
        setting: '65536',
        unit: 'kB',
        boot_val: '65536',
        reset_val: '65536',
        min_val: '1024',
        max_val: '2147483647',
      },
    ),
    pg(
      'effective_cache_size',
      '4GB',
      'integer',
      'user',
      plan,
      "Sets the planner's assumption about the total size of the data caches.",
      {
        setting: '524288',
        unit: '8kB',
        boot_val: '524288',
        reset_val: '524288',
        min_val: '1',
        max_val: '2147483647',
      },
    ),
    pg(
      'random_page_cost',
      '1.1',
      'real',
      'user',
      plan,
      "Sets the planner's estimate of the cost of a nonsequentially fetched disk page.",
      {
        boot_val: '4',
        min_val: '0',
        max_val: '1.79769e+308',
      },
    ),
    pg(
      'max_connections',
      '100',
      'integer',
      'postmaster',
      conn,
      'Sets the maximum number of concurrent connections.',
      {
        min_val: '1',
        max_val: '262143',
      },
    ),
    pg(
      'listen_addresses',
      '*',
      'string',
      'postmaster',
      conn,
      'Sets the host name or IP address(es) to listen to.',
      {
        boot_val: 'localhost',
      },
    ),
    pg(
      'search_path',
      '"$user", public',
      'string',
      'user',
      'Client Connection Defaults / Statement Behavior',
      'Sets the schema search order for names that are not schema-qualified.',
    ),
    pg(
      'statement_timeout',
      '0',
      'integer',
      'user',
      'Client Connection Defaults / Statement Behavior',
      'Sets the maximum allowed duration of any statement.',
      {
        unit: 'ms',
        min_val: '0',
        max_val: '2147483647',
      },
    ),
    pg(
      'log_min_duration_statement',
      '500ms',
      'integer',
      'superuser',
      log,
      'Sets the minimum execution time above which all statements will be logged.',
      {
        setting: '500',
        unit: 'ms',
        boot_val: '-1',
        reset_val: '500',
        min_val: '-1',
        max_val: '2147483647',
      },
    ),
    pg('log_statement', 'ddl', 'enum', 'superuser', log, 'Sets the type of statements logged.', {
      boot_val: 'none',
      enum_values: 'none,ddl,mod,all',
    }),
    pg('log_lock_waits', 'off', 'bool', 'superuser', log, 'Logs long lock waits.'),
    pg('autovacuum', 'on', 'bool', 'sighup', vacuum, 'Starts the autovacuum subprocess.'),
    pg(
      'autovacuum_vacuum_scale_factor',
      '0.2',
      'real',
      'sighup',
      vacuum,
      'Number of tuple updates or deletes prior to vacuum as a fraction of reltuples.',
      {
        min_val: '0',
        max_val: '100',
      },
    ),
    pg(
      'autovacuum_max_workers',
      '3',
      'integer',
      'postmaster',
      vacuum,
      'Sets the maximum number of simultaneously running autovacuum worker processes.',
      {
        min_val: '1',
        max_val: '262143',
      },
    ),
    pg(
      'wal_level',
      'replica',
      'enum',
      'postmaster',
      'Write-Ahead Log / Settings',
      'Sets the level of information written to the WAL.',
      {
        enum_values: 'minimal,replica,logical',
      },
    ),
    pg(
      'max_wal_size',
      '2GB',
      'integer',
      'sighup',
      'Write-Ahead Log / Checkpoints',
      'Sets the WAL size that triggers a checkpoint.',
      {
        setting: '2048',
        unit: 'MB',
        boot_val: '1024',
        reset_val: '2048',
        min_val: '2',
        max_val: '2147483647',
      },
    ),
    pg(
      'shared_preload_libraries',
      'pg_stat_statements',
      'string',
      'postmaster',
      'Client Connection Defaults / Shared Library Preloading',
      'Lists shared libraries to preload into server.',
      {
        boot_val: '',
        reset_val: '',
        pending_restart: true,
      },
    ),
    pg(
      'ssl',
      'on',
      'bool',
      'sighup',
      'Connections and Authentication / SSL',
      'Enables SSL connections.',
      { boot_val: 'off' },
    ),
    pg(
      'server_version',
      '17.2',
      'string',
      'internal',
      'Preset Options',
      'Shows the server version.',
    ),
    pg(
      'block_size',
      '8192',
      'integer',
      'internal',
      'Preset Options',
      'Shows the size of a disk block.',
    ),
  ];
}

const ss = (
  name: string,
  value: string,
  min: number,
  max: number,
  dynamic: boolean,
  advanced: boolean,
  description: string,
  inUse = value,
): CheckRow => ({
  level: 'server',
  name,
  value,
  value_in_use: inUse,
  min_value: String(min),
  max_value: String(max),
  is_dynamic: dynamic ? 1 : 0,
  is_advanced: advanced ? 1 : 0,
  description,
  value_type: null,
  is_default: null,
});

const scoped = (name: string, value: string, type: string, isDefault: boolean): CheckRow => ({
  level: 'database',
  name,
  value,
  value_in_use: value,
  min_value: null,
  max_value: null,
  is_dynamic: 1,
  is_advanced: 0,
  description: null,
  value_type: type,
  is_default: isDefault ? 1 : 0,
});

function sqlServerParameters(): CheckRow[] {
  return [
    ss(
      'backup compression default',
      '1',
      0,
      1,
      true,
      false,
      'Enable compression of backups by default',
    ),
    ss('clr enabled', '0', 0, 1, true, false, 'CLR user code execution enabled in the server'),
    ss(
      'contained database authentication',
      '0',
      0,
      1,
      true,
      false,
      'Enables contained databases and contained authentication',
    ),
    ss(
      'cost threshold for parallelism',
      '50',
      0,
      32767,
      true,
      true,
      'cost threshold for parallelism',
    ),
    ss('fill factor (%)', '0', 0, 100, false, true, 'Default fill factor percentage'),
    ss('max degree of parallelism', '4', 0, 32767, true, true, 'maximum degree of parallelism'),
    ss(
      'max server memory (MB)',
      '12288',
      128,
      2147483647,
      true,
      true,
      'Maximum size of server memory (MB)',
    ),
    ss(
      'min server memory (MB)',
      '0',
      0,
      2147483647,
      true,
      true,
      'Minimum size of server memory (MB)',
    ),
    ss(
      'optimize for ad hoc workloads',
      '0',
      0,
      1,
      true,
      true,
      'When this option is set, plan cache size is further reduced for single-use adhoc OLTP workload.',
    ),
    ss(
      'remote admin connections',
      '0',
      0,
      1,
      true,
      false,
      'Dedicated Admin Connections are allowed from remote clients',
    ),
    ss('show advanced options', '1', 0, 1, true, false, 'show advanced options'),
    ss('user connections', '0', 0, 32767, false, true, 'Number of user connections allowed', '0'),
    ss('xp_cmdshell', '0', 0, 1, true, true, 'Enable or disable command shell'),
    // Valeur configurée sans RECONFIGURE : en attente.
    ss(
      'blocked process threshold (s)',
      '20',
      0,
      86400,
      true,
      true,
      'Blocked process reporting threshold',
      '0',
    ),
    scoped('MAXDOP', '0', 'int', true),
    scoped('LEGACY_CARDINALITY_ESTIMATION', '0', 'bit', true),
    scoped('PARAMETER_SNIFFING', '1', 'bit', true),
    scoped('QUERY_OPTIMIZER_HOTFIXES', '1', 'bit', false),
    scoped('OPTIMIZE_FOR_AD_HOC_WORKLOADS', '0', 'bit', true),
    scoped('LAST_QUERY_PLAN_STATS', '0', 'bit', true),
  ];
}

const ora = (
  name: string,
  value: string,
  type: number,
  sys: 'IMMEDIATE' | 'DEFERRED' | 'FALSE',
  description: string,
  more: Partial<CheckRow> = {},
): CheckRow => ({
  name,
  type: String(type),
  display_value: value,
  isdefault: 'TRUE',
  ismodified: 'FALSE',
  issys_modifiable: sys,
  ispdb_modifiable: 'TRUE',
  default_value: value,
  description,
  spfile_value: null,
  con_id: '3',
  ...more,
});

function oracleParameters(): CheckRow[] {
  const set = (spfile: string, def: string) => ({
    isdefault: 'FALSE',
    spfile_value: spfile,
    default_value: def,
  });
  return [
    ora('audit_trail', 'DB', 2, 'FALSE', 'enable system auditing', {
      ...set('DB', 'NONE'),
      ispdb_modifiable: 'FALSE',
    }),
    ora(
      'compatible',
      '19.0.0',
      2,
      'FALSE',
      'Database will be completely compatible with this software version',
      {
        ...set('19.0.0', '19.0.0'),
        ispdb_modifiable: 'FALSE',
      },
    ),
    ora('cursor_sharing', 'EXACT', 2, 'IMMEDIATE', 'cursor sharing mode'),
    ora('db_block_size', '8192', 3, 'FALSE', 'Size of database block in bytes', {
      ispdb_modifiable: 'FALSE',
      isdefault: 'FALSE',
    }),
    ora('db_file_multiblock_read_count', '128', 3, 'IMMEDIATE', 'db block to be read each IO'),
    ora(
      'job_queue_processes',
      '40',
      3,
      'IMMEDIATE',
      'maximum number of job queue slave processes',
      set('40', '4000'),
    ),
    ora(
      'nls_date_format',
      'YYYY-MM-DD',
      2,
      'FALSE',
      'NLS Oracle date format',
      set('YYYY-MM-DD', ''),
    ),
    ora('open_cursors', '300', 3, 'IMMEDIATE', 'max # cursors per session', set('300', '50')),
    ora('optimizer_adaptive_plans', 'TRUE', 1, 'IMMEDIATE', 'controls all types of adaptive plans'),
    ora('optimizer_index_cost_adj', '100', 3, 'IMMEDIATE', 'optimizer index cost adjustment'),
    ora(
      'pga_aggregate_target',
      '1G',
      6,
      'IMMEDIATE',
      'Target size for the aggregate PGA memory consumed by the instance',
      set('1G', '0'),
    ),
    ora('processes', '640', 3, 'FALSE', 'user processes', {
      ...set('640', '100'),
      ispdb_modifiable: 'FALSE',
    }),
    ora('recyclebin', 'on', 2, 'DEFERRED', 'recyclebin processing'),
    ora('resource_limit', 'TRUE', 1, 'IMMEDIATE', 'master switch for resource limit'),
    ora(
      'sec_case_sensitive_logon',
      'TRUE',
      1,
      'IMMEDIATE',
      'case sensitive password enabled for logon',
    ),
    // Changé dans le SPFILE seulement : pris au prochain démarrage.
    ora(
      'session_cached_cursors',
      '50',
      3,
      'FALSE',
      'Number of cursors to cache in session.',
      set('200', '50'),
    ),
    ora('sga_target', '4G', 6, 'IMMEDIATE', 'Target size of SGA', {
      ...set('4G', '0'),
      ispdb_modifiable: 'FALSE',
    }),
    ora('spfile', '/opt/oracle/dbs/spfileORCL.ora', 2, 'FALSE', 'server parameter file', {
      ispdb_modifiable: 'FALSE',
      isdefault: 'FALSE',
      default_value: null,
    }),
    ora('statistics_level', 'TYPICAL', 2, 'IMMEDIATE', 'statistics level'),
    ora('undo_retention', '900', 3, 'IMMEDIATE', 'undo retention in seconds'),
  ];
}

const my = (
  name: string,
  value: string,
  source: string,
  min: number | null = null,
  // Bornes des entiers 64 bits : écrites en texte, un nombre JavaScript les arrondirait.
  max: number | string | null = null,
): CheckRow => ({
  name,
  value,
  source,
  min_value: min === null ? null : String(min),
  max_value: max === null ? null : String(max),
  persisted: source === 'PERSISTED' ? value : null,
});

function mysqlParameters(): CheckRow[] {
  return [
    my('binlog_expire_logs_seconds', '604800', 'PERSISTED', 0, 4294967295),
    my('character_set_server', 'utf8mb4', 'COMPILED'),
    my('event_scheduler', 'ON', 'COMPILED'),
    my('innodb_buffer_pool_size', '2147483648', 'EXPLICIT', 5242880, '9223372036854775807'),
    my('innodb_flush_log_at_trx_commit', '1', 'COMPILED', 0, 2),
    my('long_query_time', '2.000000', 'PERSISTED', 0, 31536000),
    my('max_connections', '300', 'EXPLICIT', 1, 100000),
    my('slow_query_log', 'ON', 'PERSISTED'),
    my(
      'sql_mode',
      'ONLY_FULL_GROUP_BY,STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION',
      'COMPILED',
    ),
    my('table_open_cache', '4000', 'COMPILED', 1, 524288),
    my('wait_timeout', '28800', 'COMPILED', 1, 31536000),
  ];
}

const maria = (
  name: string,
  value: string,
  type: string,
  def: string,
  comment: string,
  more: Partial<CheckRow> = {},
): CheckRow => ({
  name,
  global_value: value,
  global_value_origin: value === def ? 'COMPILE-TIME' : 'CONFIG',
  default_value: def,
  variable_type: type,
  numeric_min_value: null,
  numeric_max_value: null,
  enum_value_list: null,
  read_only: 'NO',
  variable_comment: comment,
  ...more,
});

function mariadbParameters(): CheckRow[] {
  const range = (min: number, max: number | string) => ({
    numeric_min_value: String(min),
    numeric_max_value: String(max),
  });
  return [
    maria(
      'aria_pagecache_buffer_size',
      '134217728',
      'BIGINT UNSIGNED',
      '134217728',
      'The size of the buffer used for index blocks for Aria tables.',
      {
        read_only: 'YES',
      },
    ),
    maria('binlog_format', 'MIXED', 'ENUM', 'MIXED', 'The binary logging format.', {
      enum_value_list: 'MIXED,STATEMENT,ROW',
    }),
    maria(
      'innodb_buffer_pool_size',
      '1073741824',
      'BIGINT UNSIGNED',
      '134217728',
      'The size of the memory buffer InnoDB uses to cache data and indexes of its tables.',
      range(2097152, '9223372036854775807'),
    ),
    maria(
      'long_query_time',
      '1.000000',
      'DOUBLE',
      '10.000000',
      'Log all queries that have taken more than long_query_time seconds to execute to the slow query log file.',
      range(0, 31536000),
    ),
    maria(
      'max_connections',
      '250',
      'INT UNSIGNED',
      '151',
      'The number of simultaneous clients allowed.',
      range(10, 100000),
    ),
    maria('slow_query_log', 'ON', 'BOOLEAN', 'OFF', 'Log slow queries to a table or log file.'),
    maria(
      'table_open_cache',
      '2000',
      'INT UNSIGNED',
      '2000',
      'The number of cached open tables.',
      range(1, 1048576),
    ),
    maria(
      'wait_timeout',
      '28800',
      'INT UNSIGNED',
      '28800',
      'The number of seconds the server waits for activity on a connection before closing it.',
      range(1, 31536000),
    ),
  ];
}

/* Comptes et rôles. */

const pgRole = (
  name: string,
  login: boolean,
  attributes: string[] = [],
  validUntil: string | null = null,
): CheckRow => ({
  name,
  can_login: login,
  superuser: attributes.includes('superuser'),
  create_role: attributes.includes('create_role'),
  create_db: attributes.includes('create_db'),
  replication: attributes.includes('replication'),
  bypass_rls: attributes.includes('bypass_rls'),
  valid_until: validUntil,
  expired: validUntil !== null && validUntil < '2026-12-01',
});

const ssPrincipal = (
  level: 'server' | 'database',
  name: string,
  type: string,
  more: Partial<CheckRow> = {},
): CheckRow => ({
  level,
  name,
  type,
  is_disabled: 0,
  created: '2025-03-14 09:12',
  default_schema: level === 'server' ? 'master' : 'dbo',
  is_locked: 0,
  is_expired: 0,
  is_fixed_role: 0,
  principal_id: 300,
  login_name: null,
  authentication:
    level === 'server'
      ? type === 'R'
        ? 'SERVER_ROLE'
        : 'SQL_LOGIN'
      : type === 'R'
        ? 'NONE'
        : 'INSTANCE',
  ...more,
});

const oraUser = (name: string, status = 'OPEN', more: Partial<CheckRow> = {}): CheckRow => ({
  kind: 'user',
  name,
  account_status: status,
  expires: null,
  created: '2025-06-02 10:40',
  last_login: '2026-12-16 18:05',
  profile: 'DEFAULT',
  authentication_type: 'PASSWORD',
  default_tablespace: 'USERS',
  oracle_maintained: 'N',
  ...more,
});

const oraRole = (name: string, maintained = false): CheckRow => ({
  kind: 'role',
  name,
  account_status: null,
  expires: null,
  created: null,
  last_login: null,
  profile: null,
  authentication_type: 'NONE',
  default_tablespace: null,
  oracle_maintained: maintained ? 'Y' : 'N',
});

const myAccount = (user: string, host: string, role = false, locked = false): CheckRow => ({
  user_name: user,
  host_name: host,
  account_locked: role || locked ? 'Y' : 'N',
  password_expired: role ? 'Y' : 'N',
  password_changed: '2026-02-11 08:30',
  plugin: 'caching_sha2_password',
  is_role: role ? 1 : 0,
});

const mariaAccount = (user: string, host: string, role = false, locked = false): CheckRow => ({
  user_name: user,
  host_name: role ? '' : host,
  is_role: role ? 'Y' : 'N',
  password_expired: 'N',
  account_locked: locked ? 'true' : 'false',
  plugin: role ? '' : 'mysql_native_password',
});

interface Accounts {
  principals: CheckRow[];
  memberships: CheckRow[];
  /** Nom d'une ligne, comme l'écrit le nom tiré d'une instruction. */
  nameOf(row: CheckRow): string;
  newUser(name: string, level: 'server' | 'database', login: string | null): CheckRow;
  newRole(name: string, level: 'server' | 'database'): CheckRow;
  lock(row: CheckRow, locked: boolean): void;
  expire(row: CheckRow): void;
  grant(member: string, role: string, admin: boolean, level: 'server' | 'database'): CheckRow;
  /** Membre et rôle d'une appartenance. */
  pair(row: CheckRow): [string, string];
}

function account(user: string, host: string) {
  return host ? `${user}@${host}` : user;
}

function splitAccount(name: string): [string, string] {
  const at = name.lastIndexOf('@');
  return at < 0 ? [name, ''] : [name.slice(0, at), name.slice(at + 1)];
}

function accountsFor(provider: Provider): Accounts | null {
  switch (provider) {
    case 'postgres':
      return {
        principals: [
          pgRole('postgres', true, [
            'superuser',
            'create_role',
            'create_db',
            'replication',
            'bypass_rls',
          ]),
          pgRole('datanuki', true, ['create_db']),
          pgRole('app_boutique', true),
          pgRole('reporting', true, [], '2026-06-30 00:00'),
          pgRole('replicator', true, ['replication']),
          pgRole('lecture', false),
          pgRole('ecriture', false),
          pgRole('pg_read_all_data', false),
          pgRole('pg_write_all_data', false),
          pgRole('pg_monitor', false),
          pgRole('pg_signal_backend', false),
        ],
        memberships: [
          { member_name: 'app_boutique', role_name: 'ecriture', admin_option: false },
          { member_name: 'app_boutique', role_name: 'lecture', admin_option: false },
          { member_name: 'reporting', role_name: 'lecture', admin_option: false },
          { member_name: 'datanuki', role_name: 'pg_monitor', admin_option: false },
          { member_name: 'datanuki', role_name: 'lecture', admin_option: true },
        ],
        nameOf: (row) => String(row.name),
        newUser: (name) => pgRole(name, true),
        newRole: (name) => pgRole(name, false),
        lock: (row, locked) => (row.can_login = !locked),
        expire: () => {},
        grant: (member, role, admin) => ({
          member_name: member,
          role_name: role,
          admin_option: admin,
        }),
        pair: (row) => [String(row.member_name), String(row.role_name)],
      };
    case 'sql-server': {
      const fixed = (level: 'server' | 'database', name: string, id: number) =>
        ssPrincipal(level, name, 'R', {
          is_fixed_role: 1,
          principal_id: id,
          created: '2003-04-08 09:10',
        });
      return {
        principals: [
          ssPrincipal('server', 'sa', 'S', { principal_id: 1, created: '2003-04-08 09:10' }),
          ssPrincipal('server', 'NT AUTHORITY\\SYSTEM', 'U', {
            authentication: 'WINDOWS_LOGIN',
            principal_id: 259,
          }),
          ssPrincipal('server', 'datanuki', 'S'),
          ssPrincipal('server', 'app_boutique', 'S', { default_schema: 'Boutique' }),
          ssPrincipal('server', 'reporting', 'S', { is_disabled: 1 }),
          ssPrincipal('server', 'etl_nuit', 'S', { is_locked: 1 }),
          ssPrincipal('server', 'CORP\\dba-team', 'G', { authentication: 'WINDOWS_GROUP' }),
          ssPrincipal('server', 'public', 'R', { principal_id: 2, created: '2003-04-08 09:10' }),
          fixed('server', 'sysadmin', 3),
          fixed('server', 'securityadmin', 4),
          fixed('server', 'processadmin', 8),
          fixed('server', 'dbcreator', 9),
          ssPrincipal('server', '##MS_ServerStateReader##', 'R', { principal_id: 268 }),
          ssPrincipal('database', 'dbo', 'S', { principal_id: 1, login_name: 'sa' }),
          ssPrincipal('database', 'guest', 'S', { principal_id: 2, authentication: 'NONE' }),
          ssPrincipal('database', 'public', 'R', { principal_id: 0 }),
          ssPrincipal('database', 'app_boutique', 'S', {
            login_name: 'app_boutique',
            default_schema: 'Boutique',
          }),
          ssPrincipal('database', 'reporting', 'S', { login_name: 'reporting' }),
          ssPrincipal('database', 'lecture_seule', 'R'),
          ssPrincipal('database', 'saisie', 'R'),
          ssPrincipal('database', 'app_rapports', 'A', { authentication: 'DATABASE' }),
          fixed('database', 'db_owner', 16384),
          fixed('database', 'db_datareader', 16390),
          fixed('database', 'db_datawriter', 16391),
        ],
        memberships: [
          { level: 'server', member_name: 'sa', role_name: 'sysadmin', admin_option: 0 },
          { level: 'server', member_name: 'datanuki', role_name: 'sysadmin', admin_option: 0 },
          {
            level: 'server',
            member_name: 'CORP\\dba-team',
            role_name: 'sysadmin',
            admin_option: 0,
          },
          { level: 'server', member_name: 'etl_nuit', role_name: 'dbcreator', admin_option: 0 },
          { level: 'database', member_name: 'dbo', role_name: 'db_owner', admin_option: 0 },
          { level: 'database', member_name: 'app_boutique', role_name: 'saisie', admin_option: 0 },
          {
            level: 'database',
            member_name: 'app_boutique',
            role_name: 'db_datareader',
            admin_option: 0,
          },
          {
            level: 'database',
            member_name: 'reporting',
            role_name: 'lecture_seule',
            admin_option: 0,
          },
          {
            level: 'database',
            member_name: 'lecture_seule',
            role_name: 'db_datareader',
            admin_option: 0,
          },
        ],
        nameOf: (row) => String(row.name),
        newUser: (name, level, login) =>
          ssPrincipal(level, name, 'S', { created: '2026-12-17 10:00', login_name: login }),
        newRole: (name, level) => ssPrincipal(level, name, 'R', { created: '2026-12-17 10:00' }),
        lock: (row, locked) => {
          row.is_disabled = locked ? 1 : 0;
          if (!locked) row.is_locked = 0;
        },
        expire: () => {},
        grant: (member, role, _admin, level) => ({
          level,
          member_name: member,
          role_name: role,
          admin_option: 0,
        }),
        pair: (row) => [String(row.member_name), String(row.role_name)],
      };
    }
    case 'oracle':
      return {
        principals: [
          oraUser('SYS', 'OPEN', {
            oracle_maintained: 'Y',
            default_tablespace: 'SYSTEM',
            created: '2019-04-17 00:54',
          }),
          oraUser('SYSTEM', 'OPEN', {
            oracle_maintained: 'Y',
            default_tablespace: 'SYSTEM',
            created: '2019-04-17 00:54',
          }),
          oraUser('DBSNMP', 'LOCKED', {
            oracle_maintained: 'Y',
            default_tablespace: 'SYSAUX',
            last_login: null,
          }),
          oraUser('OUTLN', 'LOCKED', {
            oracle_maintained: 'Y',
            default_tablespace: 'SYSTEM',
            last_login: null,
          }),
          oraUser('HR'),
          oraUser('RH_APP', 'OPEN', { profile: 'APP_PROFILE', expires: '2027-03-01 09:00' }),
          oraUser('REPORTING', 'EXPIRED(GRACE)', { expires: '2026-12-20 08:00' }),
          oraUser('ANCIEN_ETL', 'EXPIRED & LOCKED', {
            last_login: '2025-11-03 02:00',
            expires: '2026-01-15 02:00',
          }),
          oraUser('HR_TESTS', 'OPEN', { last_login: null }),
          oraRole('CONNECT', true),
          oraRole('RESOURCE', true),
          oraRole('DBA', true),
          oraRole('SELECT_CATALOG_ROLE', true),
          oraRole('RH_LECTURE'),
          oraRole('RH_SAISIE'),
        ],
        memberships: [
          { member_name: 'SYSTEM', role_name: 'DBA', admin_option: 'YES' },
          { member_name: 'HR', role_name: 'RESOURCE', admin_option: 'NO' },
          { member_name: 'HR', role_name: 'RH_SAISIE', admin_option: 'YES' },
          { member_name: 'RH_APP', role_name: 'RH_SAISIE', admin_option: 'NO' },
          { member_name: 'REPORTING', role_name: 'RH_LECTURE', admin_option: 'NO' },
          { member_name: 'RH_SAISIE', role_name: 'RH_LECTURE', admin_option: 'NO' },
          { member_name: 'DBA', role_name: 'SELECT_CATALOG_ROLE', admin_option: 'YES' },
        ],
        nameOf: (row) => String(row.name),
        newUser: (name) =>
          oraUser(name.toUpperCase(), 'OPEN', { created: '2026-12-17 10:00', last_login: null }),
        newRole: (name) => oraRole(name.toUpperCase()),
        lock: (row, locked) => {
          const expired = /EXPIRED/.test(String(row.account_status ?? ''));
          row.account_status = locked
            ? expired
              ? 'EXPIRED & LOCKED'
              : 'LOCKED'
            : expired
              ? 'EXPIRED'
              : 'OPEN';
        },
        expire: (row) => {
          row.account_status = /LOCKED/.test(String(row.account_status ?? ''))
            ? 'EXPIRED & LOCKED'
            : 'EXPIRED';
        },
        grant: (member, role, admin) => ({
          member_name: member.toUpperCase(),
          role_name: role.toUpperCase(),
          admin_option: admin ? 'YES' : 'NO',
        }),
        pair: (row) => [String(row.member_name), String(row.role_name)],
      };
    case 'mysql':
      return {
        principals: [
          myAccount('root', 'localhost'),
          myAccount('mysql.sys', 'localhost', false, true),
          myAccount('mysql.session', 'localhost', false, true),
          myAccount('datanuki', '%'),
          myAccount('app_boutique', '10.0.%'),
          myAccount('reporting', '%', false, true),
          myAccount('lecture', '%', true),
          myAccount('ecriture', '%', true),
        ],
        memberships: [
          {
            member_user: 'app_boutique',
            member_host: '10.0.%',
            role_user: 'ecriture',
            role_host: '%',
            admin_option: 'N',
          },
          {
            member_user: 'app_boutique',
            member_host: '10.0.%',
            role_user: 'lecture',
            role_host: '%',
            admin_option: 'N',
          },
          {
            member_user: 'reporting',
            member_host: '%',
            role_user: 'lecture',
            role_host: '%',
            admin_option: 'N',
          },
        ],
        nameOf: (row) => account(String(row.user_name), String(row.host_name)),
        newUser: (name) => myAccount(...splitAccount(name)),
        newRole: (name) => {
          const [user, host] = splitAccount(name);
          return myAccount(user, host || '%', true);
        },
        lock: (row, locked) => (row.account_locked = locked ? 'Y' : 'N'),
        expire: (row) => (row.password_expired = 'Y'),
        grant: (member, role, admin) => {
          const [memberUser, memberHost] = splitAccount(member);
          const [roleUser, roleHost] = splitAccount(role);
          return {
            member_user: memberUser,
            member_host: memberHost,
            role_user: roleUser,
            role_host: roleHost,
            admin_option: admin ? 'Y' : 'N',
          };
        },
        pair: (row) => [
          account(String(row.member_user), String(row.member_host)),
          account(String(row.role_user), String(row.role_host)),
        ],
      };
    case 'mariadb':
      return {
        principals: [
          mariaAccount('root', 'localhost'),
          mariaAccount('mariadb.sys', 'localhost', false, true),
          mariaAccount('datanuki', '%'),
          mariaAccount('app_boutique', '10.0.%'),
          mariaAccount('reporting', '%', false, true),
          mariaAccount('lecture', '', true),
          mariaAccount('ecriture', '', true),
        ],
        memberships: [
          {
            member_user: 'app_boutique',
            member_host: '10.0.%',
            role_user: 'ecriture',
            role_host: '',
            admin_option: 'N',
          },
          {
            member_user: 'app_boutique',
            member_host: '10.0.%',
            role_user: 'lecture',
            role_host: '',
            admin_option: 'N',
          },
          {
            member_user: 'root',
            member_host: 'localhost',
            role_user: 'lecture',
            role_host: '',
            admin_option: 'Y',
          },
        ],
        nameOf: (row) => account(String(row.user_name), String(row.host_name)),
        newUser: (name) => mariaAccount(...splitAccount(name)),
        newRole: (name) => mariaAccount(name, '', true),
        lock: (row, locked) => (row.account_locked = locked ? 'true' : 'false'),
        expire: (row) => (row.password_expired = 'Y'),
        grant: (member, role, admin) => {
          const [memberUser, memberHost] = splitAccount(member);
          return {
            member_user: memberUser,
            member_host: memberHost,
            role_user: role,
            role_host: '',
            admin_option: admin ? 'Y' : 'N',
          };
        },
        pair: (row) => [
          account(String(row.member_user), String(row.member_host)),
          String(row.role_user),
        ],
      };
    default:
      return null;
  }
}

/* État de la démonstration, créé à la première lecture. */

interface State {
  parameters: CheckRow[];
  columns?: string[];
  accounts: Accounts | null;
}

const STATES = new Map<Provider, State>();

function stateOf(provider: Provider): State | null {
  let state = STATES.get(provider);
  if (state) return state;
  const parameters =
    provider === 'postgres'
      ? postgresParameters()
      : provider === 'sql-server'
        ? sqlServerParameters()
        : provider === 'oracle'
          ? oracleParameters()
          : provider === 'mysql'
            ? mysqlParameters()
            : provider === 'mariadb'
              ? mariadbParameters()
              : null;
  if (!parameters) return null;
  state = {
    parameters,
    columns: provider === 'postgres' ? PG_COLUMNS : undefined,
    accounts: accountsFor(provider),
  };
  STATES.set(provider, state);
  return state;
}

/* Instructions des écrans. */

/** Nom tiré d'une instruction : `[x]`, `"x"`, `` `x` ``, `'u'@'h'` → `u@h`. */
function unquote(raw: string): string {
  const name = raw.trim();
  const account = /^'((?:[^']|'')*)'@'((?:[^']|'')*)'$/.exec(name);
  if (account) return `${account[1].replace(/''/g, "'")}@${account[2].replace(/''/g, "'")}`;
  if (/^\[.*\]$/.test(name)) return name.slice(1, -1).replace(/\]\]/g, ']');
  if (/^".*"$/.test(name)) return name.slice(1, -1).replace(/""/g, '"');
  if (/^`.*`$/.test(name)) return name.slice(1, -1).replace(/``/g, '`');
  if (/^'.*'$/.test(name)) return name.slice(1, -1).replace(/''/g, "'");
  return name;
}

/** Valeur d'une instruction (`'a', 'b'` → `a, b` ; `N'x'` → `x`). */
function literalValue(raw: string): string {
  const parts = raw.match(/N?'(?:[^']|'')*'|[^,\s][^,]*/g) ?? [];
  return parts.map((part) => unquote(part.replace(/^N'/, "'").trim())).join(', ');
}

const same = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' }) === 0;

/** Un nom : identifiant entre crochets, guillemets, accents graves, compte `'u'@'h'` ou mot. */
const NAME = String.raw`(\[(?:[^\]]|\]\])+\]|"(?:[^"]|"")+"|\x60[^\x60]+\x60|'(?:[^']|'')*'@'(?:[^']|'')*'|'(?:[^']|'')*'|[\w$#\\.%-]+)`;
const re = (source: string) => new RegExp(`^\\s*${source}\\s*;?\\s*$`, 'is');

function changeParameter(provider: Provider, state: State, sql: string): boolean {
  const find = (name: string) => state.parameters.find((row) => same(String(row.name), name));
  switch (provider) {
    case 'postgres': {
      const set = re(`ALTER\\s+SYSTEM\\s+SET\\s+${NAME}\\s*(?:=|TO)\\s*(.+)`).exec(sql);
      const reset = !set && re(`ALTER\\s+SYSTEM\\s+RESET\\s+${NAME}`).exec(sql);
      const row = set ? find(unquote(set[1])) : reset ? find(unquote(reset[1])) : null;
      if (!set && !reset) return false;
      if (!row) return true;
      const boot = row.unit
        ? pgUnitValue(String(row.boot_val), String(row.unit))
        : String(row.boot_val);
      // Valeur avec unité (`64 MB`) : sans espaces, comme pg_settings l'affiche.
      const literal = set ? literalValue(set[2]) : '';
      const value = set ? (row.unit ? literal.replace(/\s+/g, '') : literal) : boot;
      // Paramètre lu au démarrage : la valeur attend le redémarrage du serveur.
      if (row.context === 'postmaster') row.pending_restart = value !== row.display;
      else {
        row.display = value;
        row.setting = value;
        row.reset_val = set ? value : row.boot_val;
      }
      return true;
    }
    case 'sql-server': {
      const configure =
        /^\s*EXEC(?:UTE)?\s+sp_configure\s+N?'([^']+)'\s*,\s*(-?\d+)\s*;?\s*$/i.exec(sql);
      if (configure) {
        const row = find(configure[1]);
        if (row) row.value = configure[2];
        return true;
      }
      if (/^\s*RECONFIGURE(\s+WITH\s+OVERRIDE)?\s*;?\s*$/i.test(sql)) {
        for (const row of state.parameters)
          if (row.level === 'server' && row.is_dynamic) row.value_in_use = row.value;
        return true;
      }
      const scopedSet = re(
        `ALTER\\s+DATABASE\\s+SCOPED\\s+CONFIGURATION\\s+SET\\s+(\\w+)\\s*=\\s*(.+)`,
      ).exec(sql);
      if (scopedSet) {
        const row = find(scopedSet[1]);
        if (row) {
          const raw = unquote(scopedSet[2].trim());
          row.value = /^on$/i.test(raw) ? '1' : /^off$/i.test(raw) ? '0' : raw;
          row.value_in_use = row.value;
          row.is_default = 0;
        }
        return true;
      }
      return false;
    }
    case 'oracle': {
      const set = re(
        `ALTER\\s+SYSTEM\\s+SET\\s+(\\w+)\\s*=\\s*(.+?)(\\s+DEFERRED)?(?:\\s+SCOPE\\s*=\\s*(BOTH|MEMORY|SPFILE))?`,
      ).exec(sql);
      const reset =
        !set &&
        re(`ALTER\\s+SYSTEM\\s+RESET\\s+(\\w+)(?:\\s+SCOPE\\s*=\\s*(BOTH|MEMORY|SPFILE))?`).exec(
          sql,
        );
      const match = set || reset;
      if (!match) return false;
      const row = find(match[1]);
      if (!row) return true;
      const scope = ((set ? set[4] : reset ? reset[2] : null) ?? 'BOTH').toUpperCase();
      if (set) {
        const value = literalValue(set[2]);
        if (scope !== 'SPFILE') {
          row.display_value = value;
          row.isdefault = 'FALSE';
          row.ismodified = 'SYSTEM_MOD';
        }
        if (scope !== 'MEMORY') row.spfile_value = value;
      } else {
        row.spfile_value = null;
        if (scope !== 'SPFILE') {
          row.display_value = row.default_value ?? row.display_value;
          row.isdefault = 'TRUE';
          row.ismodified = 'FALSE';
        }
      }
      return true;
    }
    case 'mysql':
    case 'mariadb': {
      const set = re(`SET\\s+(PERSIST_ONLY|PERSIST|GLOBAL)\\s+${NAME}\\s*=\\s*(.+)`).exec(sql);
      if (set) {
        const row = find(unquote(set[2]));
        if (!row) return true;
        const kind = set[1].toUpperCase();
        const raw = set[3].trim();
        if (provider === 'mariadb') {
          const def = /^DEFAULT$/i.test(raw);
          row.global_value = def ? row.default_value : literalValue(raw);
          row.global_value_origin = def ? 'COMPILE-TIME' : 'SQL';
          return true;
        }
        const value = /^DEFAULT$/i.test(raw) ? String(row.value) : literalValue(raw);
        if (kind !== 'PERSIST_ONLY') {
          row.value = value;
          row.source = 'DYNAMIC';
        }
        if (kind !== 'GLOBAL') row.persisted = value;
        return true;
      }
      const reset = re(`RESET\\s+PERSIST(?:\\s+IF\\s+EXISTS)?\\s+${NAME}`).exec(sql);
      if (reset) {
        const row = find(unquote(reset[1]));
        if (row) row.persisted = null;
        return true;
      }
      return false;
    }
    default:
      return false;
  }
}

function changeAccount(provider: Provider, accounts: Accounts, sql: string): boolean {
  const find = (name: string) =>
    accounts.principals.find((row) => same(accounts.nameOf(row), name));
  const remove = (name: string, database?: boolean) => {
    const index = accounts.principals.findIndex(
      (row) =>
        same(accounts.nameOf(row), name) &&
        (database === undefined || (row.level === 'database') === database),
    );
    if (index >= 0) accounts.principals.splice(index, 1);
    accounts.memberships = accounts.memberships.filter(
      (row) => !accounts.pair(row).some((n) => same(n, name)),
    );
  };
  const add = (row: CheckRow) => {
    if (!find(accounts.nameOf(row)) || provider === 'sql-server') accounts.principals.push(row);
  };

  // Création : utilisateur, connexion SQL Server, rôle.
  const login = re(`CREATE\\s+LOGIN\\s+${NAME}\\s+WITH\\s+.+`).exec(sql);
  if (login) return (add(accounts.newUser(unquote(login[1]), 'server', null)), true);
  const user = re(`CREATE\\s+USER\\s+${NAME}(?:\\s+(?:FOR|FROM)\\s+LOGIN\\s+${NAME}|\\s+.+)?`).exec(
    sql,
  );
  if (user) {
    const name = unquote(user[1]);
    const database = provider === 'sql-server';
    return (
      add(
        accounts.newUser(name, database ? 'database' : 'server', user[2] ? unquote(user[2]) : null),
      ),
      true
    );
  }
  const role = re(`CREATE\\s+(SERVER\\s+)?ROLE\\s+${NAME}(\\s+.+)?`).exec(sql);
  if (role) {
    const name = unquote(role[2]);
    if (
      provider === 'postgres' &&
      role[3] &&
      /\bLOGIN\b/i.test(role[3]) &&
      !/\bNOLOGIN\b/i.test(role[3])
    )
      return (add(accounts.newUser(name, 'server', null)), true);
    return (
      add(accounts.newRole(name, provider === 'sql-server' && !role[1] ? 'database' : 'server')),
      true
    );
  }

  // Suppression.
  const drop = re(
    `DROP\\s+(LOGIN|SERVER\\s+ROLE|APPLICATION\\s+ROLE|USER|ROLE)\\s+(?:IF\\s+EXISTS\\s+)?${NAME}`,
  ).exec(sql);
  if (drop) {
    const kind = drop[1].toUpperCase().replace(/\s+/g, ' ');
    const database =
      provider === 'sql-server' ? !(kind === 'LOGIN' || kind === 'SERVER ROLE') : undefined;
    remove(unquote(drop[2]), database);
    return true;
  }

  // Appartenances.
  const member = re(
    `ALTER\\s+(SERVER\\s+)?ROLE\\s+${NAME}\\s+(ADD|DROP)\\s+MEMBER\\s+${NAME}`,
  ).exec(sql);
  if (member) {
    const roleName = unquote(member[2]);
    const memberName = unquote(member[4]);
    const lvl = member[1] ? 'server' : 'database';
    accounts.memberships = accounts.memberships.filter((row) => {
      const [m, r] = accounts.pair(row);
      return !(same(m, memberName) && same(r, roleName) && row.level === lvl);
    });
    if (member[3].toUpperCase() === 'ADD')
      accounts.memberships.push(accounts.grant(memberName, roleName, false, lvl));
    return true;
  }
  const grant = re(`GRANT\\s+${NAME}\\s+TO\\s+${NAME}(\\s+WITH\\s+ADMIN\\s+OPTION)?`).exec(sql);
  if (grant) {
    const roleName = unquote(grant[1]);
    const memberName = unquote(grant[2]);
    // Privilège (GRANT CREATE SESSION TO …) : rien à montrer.
    if (!find(roleName)) return true;
    accounts.memberships = accounts.memberships.filter((row) => {
      const [m, r] = accounts.pair(row);
      return !(same(m, memberName) && same(r, roleName));
    });
    accounts.memberships.push(accounts.grant(memberName, roleName, !!grant[3], 'server'));
    return true;
  }
  if (/^\s*GRANT\s+CREATE\s+SESSION\s+TO\b/i.test(sql)) return true;
  const revoke = re(`REVOKE\\s+${NAME}\\s+FROM\\s+${NAME}`).exec(sql);
  if (revoke) {
    const roleName = unquote(revoke[1]);
    const memberName = unquote(revoke[2]);
    accounts.memberships = accounts.memberships.filter((row) => {
      const [m, r] = accounts.pair(row);
      return !(same(m, memberName) && same(r, roleName));
    });
    return true;
  }

  // Modifications d'un compte.
  const alter = re(`ALTER\\s+(LOGIN|USER|ROLE)\\s+${NAME}\\s+(.+)`).exec(sql);
  if (!alter) return false;
  const row = find(unquote(alter[2]));
  if (!row) return true;
  const rest = alter[3].trim();
  if (/^DISABLE$/i.test(rest)) accounts.lock(row, true);
  else if (/^ENABLE$/i.test(rest)) accounts.lock(row, false);
  else if (/^NOLOGIN$/i.test(rest)) accounts.lock(row, true);
  else if (/^LOGIN$/i.test(rest)) accounts.lock(row, false);
  else if (/\bACCOUNT\s+LOCK$/i.test(rest)) accounts.lock(row, true);
  else if (/\bACCOUNT\s+UNLOCK$/i.test(rest) || /\bUNLOCK$/i.test(rest)) accounts.lock(row, false);
  else if (/^PASSWORD\s+EXPIRE$/i.test(rest)) accounts.expire(row);
  else if (provider === 'postgres') {
    const attribute = /^(NO)?(SUPERUSER|CREATEROLE|CREATEDB|REPLICATION|BYPASSRLS)$/i.exec(rest);
    const columns: Record<string, string> = {
      SUPERUSER: 'superuser',
      CREATEROLE: 'create_role',
      CREATEDB: 'create_db',
      REPLICATION: 'replication',
      BYPASSRLS: 'bypass_rls',
    };
    if (attribute) row[columns[attribute[2].toUpperCase()]] = !attribute[1];
  }
  return true;
}

/**
 * Lecture ou instruction des écrans d'administration : `null` pour une autre instruction ;
 * sinon les lignes lues (vides pour une modification).
 */
export function demoAdmin(provider: Provider, sql: string): Answer | null {
  // Tâches planifiées et stockage : leur propre état (`demoAdminJobs.ts`).
  const jobs = demoJobsAndStorage(provider, sql);
  if (jobs) return jobs;
  const id = adminIdOf(sql);
  if (id) {
    const state = stateOf(provider);
    if (!state) return answer([]);
    if (id === 'parameters') return answer(state.parameters, state.columns);
    if (id === 'principals') return answer(state.accounts?.principals ?? []);
    return answer(state.accounts?.memberships ?? []);
  }
  if (provider === 'postgres' && /^\s*SELECT\s+pg_reload_conf\(\)\s*;?\s*$/i.test(sql))
    return answer([{ pg_reload_conf: true }]);
  if (!/^\s*(ALTER|SET|RESET|EXEC|EXECUTE|RECONFIGURE|CREATE|DROP|GRANT|REVOKE)\b/i.test(sql))
    return null;
  const state = stateOf(provider);
  if (!state) return null;
  if (changeParameter(provider, state, sql)) return answer([]);
  if (state.accounts && changeAccount(provider, state.accounts, sql)) return answer([]);
  return null;
}
