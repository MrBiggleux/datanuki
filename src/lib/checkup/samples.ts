// Lignes de chaque contrôle par requête, aux formes relevées sur de vrais serveurs : de quoi
// produire toutes les variantes de constat (tests du bilan et de ses corrections, jamais lues
// par l'application).

import type { CheckRow } from './model';

/** Lignes de chaque contrôle, de quoi produire toutes ses variantes de constat. */
export const CHECK_SAMPLES: Record<string, CheckRow[]> = {
  pgSettings: [
    { name: 'autovacuum', setting: 'off', unit: null, boot_val: 'on' },
    { name: 'track_counts', setting: 'off', unit: null, boot_val: 'on' },
    { name: 'fsync', setting: 'off', unit: null, boot_val: 'on' },
    { name: 'full_page_writes', setting: 'off', unit: null, boot_val: 'on' },
    { name: 'shared_buffers', setting: '16384', unit: '8kB', boot_val: '16384' },
  ],
  pgWraparound: [
    { datname: 'shop', xid_age: '1600000000', mxid_age: '1100000000' },
    { datname: 'postgres', xid_age: 1200, mxid_age: 0 },
  ],
  pgReplicationSlots: [
    { slot_name: 'old_replica', slot_type: 'physical', active: false, retained_bytes: '13729896' },
    { slot_name: 'standby', slot_type: 'physical', active: false, retained_bytes: null },
    { slot_name: 'live', slot_type: 'logical', active: true, retained_bytes: '1000' },
  ],
  pgHbaTrust: [
    { line_number: 117, type: 'local', databases: 'all', roles: 'all', client_range: null },
    { line_number: 119, type: 'host', databases: 'all', roles: 'all', client_range: '0.0.0.0' },
  ],
  pgDeadTuples: [
    { relname: 'audit_log', n_live_tup: '20000', n_dead_tup: '30000' },
    { relname: 'orders', n_live_tup: '900000', n_dead_tup: '12000' },
  ],
  pgUnusedIndexes: [
    { table_name: 't', index_name: 'ix_t_b', size_bytes: '2097152', since: '2026-11-02' },
    { table_name: 't', index_name: 'ix_t_c', size_bytes: '3145728', since: null },
    { table_name: 't', index_name: 'ix_small', size_bytes: '458752', since: null },
  ],
  pgStatStatements: [{ installed: '0', preload: '' }],
  mssqlSettings: [
    { name: 'max server memory (MB)', value: 2147483647 },
    { name: 'cost threshold for parallelism', value: 5 },
    { name: 'max degree of parallelism', value: 0 },
  ],
  mssqlDatabaseOptions: [
    {
      name: 'Ventes',
      is_auto_shrink_on: true,
      is_auto_close_on: true,
      page_verify_option_desc: 'TORN_PAGE_DETECTION',
      is_auto_create_stats_on: true,
      is_auto_update_stats_on: false,
    },
    {
      name: 'Stock',
      is_auto_shrink_on: false,
      is_auto_close_on: false,
      page_verify_option_desc: 'CHECKSUM',
      is_auto_create_stats_on: true,
      is_auto_update_stats_on: true,
    },
  ],
  mssqlBackups: [
    {
      name: 'master',
      database_id: 1,
      recovery_model_desc: 'SIMPLE',
      full_hours: null,
      log_hours: null,
    },
    { name: 'Ventes', database_id: 5, recovery_model_desc: 'FULL', full_hours: 2, log_hours: null },
    { name: 'Stock', database_id: 6, recovery_model_desc: 'FULL', full_hours: 240, log_hours: 50 },
    {
      name: 'Neuve',
      database_id: 7,
      recovery_model_desc: 'SIMPLE',
      full_hours: null,
      log_hours: null,
    },
  ],
  mssqlFileGrowth: [{ name: 'Ventes_log', type_desc: 'LOG', growth: 10 }],
  mssqlSaLogin: [{ name: 'sa', is_disabled: false }],
  mssqlUnusedIndexes: [
    { table_name: 'orders', index_name: 'ix_orders_note', writes: 1520, days: 12 },
  ],
  oraArchiveLog: [{ name: 'FREE', log_mode: 'NOARCHIVELOG' }],
  oraTablespaces: [
    { tablespace_name: 'USERS', used_percent: '96.2' },
    { tablespace_name: 'SYSAUX', used_percent: '86.5' },
  ],
  oraResourceLimits: [
    {
      resource_name: 'processes',
      current_utilization: 120,
      max_utilization: 300,
      limit_value: '300',
    },
    {
      resource_name: 'sessions',
      current_utilization: 80,
      max_utilization: 430,
      limit_value: '472',
    },
  ],
  oraDefaultPasswords: [{ account_name: 'SCOTT' }],
  oraUnusableIndexes: [
    { index_name: 'IX_T_A', table_name: 'T', partition_name: null },
    { index_name: 'IX_SALES_DAY', table_name: 'SALES', partition_name: 'P2026' },
  ],
  oraFailedJobs: [{ owner: 'APP', job_name: 'BROKEN_JOB', failures: 3, hours_ago: 5 }],
  oraBackups: [{ days_since: null }],
  pgTopSql: [
    {
      query_id: '-227463336850473972',
      role_name: 'app',
      calls: '1200',
      elapsed_s: '5400.5',
      share_pct: '62.1',
      sql_text: 'SELECT count(*)\n  FROM orders WHERE note LIKE $1',
    },
    {
      query_id: null,
      role_name: 'batch',
      calls: '3',
      elapsed_s: '900',
      share_pct: '30',
      sql_text: '<insufficient privilege>',
    },
  ],
  mssqlTopSql: [
    {
      query_key: '0xD4FC5279AFC2D6DD',
      executions: 200,
      elapsed_s: '4200.0',
      share_pct: '35.0',
      database_name: null,
      sql_text: "SELECT COUNT(*) FROM orders WHERE note LIKE '%x%'",
    },
  ],
  // Une ligne par famille, de quoi produire chaque variante (parts au-dessus des seuils).
  mssqlTopWaits: [
    ['LCK_M_U', 40],
    ['WRITELOG', 35],
    ['PAGEIOLATCH_SH', 55],
    ['CXPACKET', 30],
    ['CXCONSUMER', 25],
    ['SOS_SCHEDULER_YIELD', 45],
    ['PAGELATCH_EX', 25],
    ['ASYNC_NETWORK_IO', 35],
    ['RESOURCE_SEMAPHORE', 12],
    ['THREADPOOL', 2],
    ['PREEMPTIVE_OS_CRYPTOPS', 90],
  ].map(([wait_type, share_pct]) => ({ wait_type, waits: 10, seconds: '3600', share_pct })),
  oraTopSql: [
    {
      sql_id: 'an63xd5q27y3w',
      parsing_schema: 'APP',
      executions: 30,
      elapsed_s: '600',
      share_pct: '60',
      sql_text: 'SELECT COUNT(*) FROM ALL_OBJECTS A',
    },
  ],
  oraTopWaits: [
    ['db file sequential read', 'User I/O', 55],
    ['log file sync', 'Commit', 35],
    ['enq: TX - row lock contention', 'Application', 25],
    ['latch: shared pool', 'Concurrency', 25],
    ['log file switch (checkpoint incomplete)', 'Configuration', 12],
    ['SQL*Net more data to client', 'Network', 35],
    ['ON CPU', 'CPU', 70],
    ['enq: CR - block range reuse ckpt', 'Other', 90],
  ].map(([event, wait_class, share_pct]) => ({ event, wait_class, seconds: '3600', share_pct })),
  // MySQL 8.0 et MariaDB 10.11 (relevés sur de vrais serveurs, valeurs en texte ou en nombres).
  mysqlSettings: [
    {
      buffer_pool: '134217728',
      slow_log: 0,
      flush_at_commit: '2',
      max_connections: '151',
      max_used: '151',
    },
  ],
  mysqlBinlog: [{ binlog: 1, expire_s: '0' }],
  mysqlAccounts: [
    { account_user: 'root', account_host: 'vm', plugin: null, blank_auth: '1' },
    { account_user: '', account_host: 'localhost', plugin: null, blank_auth: '1' },
    {
      account_user: 'root',
      account_host: 'localhost',
      plugin: 'mysql_native_password',
      blank_auth: '0',
    },
    { account_user: 'backup', account_host: 'localhost', plugin: 'unix_socket', blank_auth: 1 },
    { account_user: 'app', account_host: '%', plugin: 'caching_sha2_password', blank_auth: 1 },
  ],
  mysqlReplication: [
    {
      replica_io_state: 'Connecting to source',
      source_host: '10.0.0.5',
      replica_io_running: 'Connecting',
      replica_sql_running: 'Yes',
      seconds_behind_source: '0',
      last_io_errno: '2003',
      last_sql_errno: '0',
      channel_name: '',
    },
    {
      connection_name: 'eu',
      master_host: 'db-eu',
      slave_io_running: 'Yes',
      slave_sql_running: 'No',
      seconds_behind_master: null,
      last_io_errno: '0',
      last_sql_errno: '1062',
    },
    {
      connection_name: '',
      master_host: 'db-main',
      slave_io_running: 'Yes',
      slave_sql_running: 'Yes',
      seconds_behind_master: '5400',
      last_io_errno: '0',
      last_sql_errno: '0',
    },
  ],
  mysqlTopSql: [
    {
      ps_enabled: '1',
      query_id: 'cc476cef1bf3991da844618a569cd7cc14a98b46bc60c32aba8e2f244ef8f355',
      schema_name: 'shop',
      calls: '1',
      elapsed_s: '70.4',
      share_pct: '97.0',
      sql_text: 'SELECT `benchmark` ( ? , `md5` (?) )',
    },
    {
      ps_enabled: '1',
      query_id: '5ae36083e6b4cdafcfebc95c635906d0',
      schema_name: null,
      calls: '1',
      elapsed_s: '0.1',
      share_pct: '0.1',
      sql_text: 'SHOW ALL SLAVES STATUS',
    },
  ],
};
