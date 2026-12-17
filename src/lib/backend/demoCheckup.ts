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
