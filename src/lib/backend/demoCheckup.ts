// Bilan de santé (#110) dans la démonstration : réponses des contrôles par requête, reconnus
// par leur commentaire (`checkIdOf`). SQLite n'a ni pg_settings, ni msdb, ni V$ : chaque
// contrôle reçoit des lignes de la forme de celles d'un vrai serveur, de quoi montrer des
// constats de chaque gravité, un contrôle sans constat et un contrôle « non vérifié ».

import { checkIdOf, type CheckId } from '../checkup/model';
import type { CellValue, ColumnMeta, Provider, Row } from '../types';

type Answer = { columns: ColumnMeta[]; rows: Row[] } | { denied: string };

const table = (names: string[], rows: CellValue[][]): Answer => ({
  columns: names.map((name) => ({ name, typeName: 'text', kind: 'text' })),
  rows,
});

const GIB = 1024 ** 3;

const ANSWERS: Partial<Record<Provider, Partial<Record<CheckId, Answer>>>> = {
  postgres: {
    pgSettings: table(
      ['name', 'setting', 'unit', 'boot_val'],
      [
        ['autovacuum', 'on', null, 'on'],
        ['track_counts', 'on', null, 'on'],
        ['fsync', 'on', null, 'on'],
        ['full_page_writes', 'on', null, 'on'],
        ['shared_buffers', '16384', '8kB', '16384'],
      ],
    ),
    pgWraparound: table(
      ['datname', 'xid_age', 'mxid_age'],
      [
        ['boutique', '412880153', '1204'],
        ['postgres', '412880153', '0'],
      ],
    ),
    pgReplicationSlots: table(
      ['slot_name', 'slot_type', 'active', 'retained_bytes'],
      [
        ['replica_secours', 'physical', 'false', String(Math.round(14.2 * GIB))],
        ['debezium_commandes', 'logical', 'true', '524288'],
      ],
    ),
    pgHbaTrust: { denied: 'permission denied for view pg_hba_file_rules' },
    pgDeadTuples: table(
      ['relname', 'n_live_tup', 'n_dead_tup'],
      [['order_items', '48210', '31874']],
    ),
    pgUnusedIndexes: table(
      ['table_name', 'index_name', 'size_bytes', 'since'],
      [['orders', 'ix_orders_note', String(37 * 1024 ** 2), '2026-10-04']],
    ),
    pgStatStatements: table(['installed', 'preload'], [['0', '']]),
    pgTopSql: table(
      ['query_id', 'role_name', 'calls', 'elapsed_s', 'share_pct', 'sql_text'],
      [
        [
          '-4418652305718306611',
          'datanuki',
          '18420',
          '2911.4',
          '46.3',
          'SELECT oi.*, p.name FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE oi.order_id = $1',
        ],
        [
          '7290035519338011248',
          'datanuki',
          '96',
          '412.0',
          '6.6',
          'SELECT * FROM audit_log ORDER BY at DESC LIMIT $1',
        ],
      ],
    ),
  },
  'sql-server': {
    mssqlSettings: table(
      ['name', 'value'],
      [
        ['cost threshold for parallelism', '5'],
        ['max degree of parallelism', '8'],
        ['max server memory (MB)', '2147483647'],
      ],
    ),
    mssqlDatabaseOptions: table(
      [
        'name',
        'is_auto_shrink_on',
        'is_auto_close_on',
        'page_verify_option_desc',
        'is_auto_create_stats_on',
        'is_auto_update_stats_on',
      ],
      [
        ['Archives', '1', '0', 'CHECKSUM', '1', '1'],
        ['Ventes', '0', '0', 'CHECKSUM', '1', '1'],
      ],
    ),
    mssqlBackups: table(
      ['name', 'database_id', 'recovery_model_desc', 'full_hours', 'log_hours'],
      [
        ['Archives', '6', 'SIMPLE', '312', null],
        ['master', '1', 'SIMPLE', '20', null],
        ['model', '3', 'FULL', '20', null],
        ['msdb', '4', 'SIMPLE', '20', null],
        ['Ventes', '5', 'FULL', '20', null],
      ],
    ),
    mssqlFileGrowth: table(['name', 'type_desc', 'growth'], [['Ventes_log', 'LOG', '10']]),
    mssqlSaLogin: table(['name', 'is_disabled'], [['sa', '1']]),
    mssqlTopSql: table(
      ['query_key', 'executions', 'elapsed_s', 'share_pct', 'database_name', 'sql_text'],
      [
        [
          '0x5A1C0E9B7D33F2A1',
          '52840',
          '1834.2',
          '58.7',
          'Ventes',
          'SELECT * FROM dbo.order_items WHERE product_id = @p0',
        ],
      ],
    ),
    mssqlTopWaits: table(
      ['wait_type', 'waits', 'seconds', 'share_pct'],
      [
        ['PAGEIOLATCH_SH', '120455', '3120.5', '38.2'],
        ['LCK_M_U', '842', '2211.0', '27.1'],
        ['WRITELOG', '401220', '1006.4', '12.3'],
        ['SOS_SCHEDULER_YIELD', '88213', '610.0', '7.5'],
      ],
    ),
    mssqlUnusedIndexes: table(
      ['table_name', 'index_name', 'writes', 'days'],
      [['order_items', 'ix_order_items_discount', '18420', '23']],
    ),
  },
  oracle: {
    oraArchiveLog: table(['NAME', 'LOG_MODE'], [['RH', 'ARCHIVELOG']]),
    oraTablespaces: table(['TABLESPACE_NAME', 'USED_PERCENT'], [['USERS', '91.4']]),
    // Base enfichable : la vue est vide (« non vérifié »).
    oraResourceLimits: table(
      ['RESOURCE_NAME', 'CURRENT_UTILIZATION', 'MAX_UTILIZATION', 'LIMIT_VALUE'],
      [],
    ),
    oraDefaultPasswords: table(['ACCOUNT_NAME'], []),
    oraUnusableIndexes: table(
      ['INDEX_NAME', 'TABLE_NAME', 'PARTITION_NAME'],
      [['EMP_NAME_IX', 'EMPLOYEES', null]],
    ),
    oraFailedJobs: table(
      ['OWNER', 'JOB_NAME', 'FAILURES', 'HOURS_AGO'],
      [['HR', 'PURGE_JOB_HISTORY', '3', '6']],
    ),
    oraBackups: table(['DAYS_SINCE'], [['1.2']]),
    oraTopSql: table(
      ['SQL_ID', 'PARSING_SCHEMA', 'EXECUTIONS', 'ELAPSED_S', 'SHARE_PCT', 'SQL_TEXT'],
      [
        [
          '7b2qk3m9c1x4f',
          'HR',
          '2310',
          '1462.8',
          '41.5',
          'SELECT e.*, d.department_name FROM employees e JOIN departments d ON d.department_id = e.department_id WHERE UPPER(e.last_name) LIKE :1',
        ],
      ],
    ),
    oraTopWaits: table(
      ['EVENT', 'WAIT_CLASS', 'SECONDS', 'SHARE_PCT'],
      [
        ['db file sequential read', 'User I/O', '5120.4', '48.6'],
        ['db file scattered read', 'User I/O', '1380.2', '13.1'],
        ['log file sync', 'Commit', '940.0', '8.9'],
      ],
    ),
  },
};

/**
 * Réponse d'un contrôle du bilan de santé : `null` pour une autre instruction ; lecture
 * refusée : `{ denied }`, le message du serveur.
 */
export function demoCheckup(
  provider: Provider,
  sql: string,
): { columns: ColumnMeta[]; rows: Row[] } | { denied: string } | null {
  const id = checkIdOf(sql);
  if (!id) return null;
  return ANSWERS[provider]?.[id] ?? table([], []);
}
