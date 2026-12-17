import type { Messages } from '../../index';

export const checkup: Messages['checkup'] = {
  menu: 'Health check…',
  title: 'Health check of {schema}',
  sheetTitle: '{schema} health check',
  hint: 'Read-only: the health check changes nothing, each fix opens in a worksheet to review.',
  reading: 'Reading the structure: {step}…',
  waiting: 'Waiting for the connection…',
  allPassed: 'The checks found nothing in {schema}.',
  readFailed: 'Cannot read the structure:',
  failed: 'Check failed:',
  passed: 'No findings.',
  noFindings: 'No findings',
  passedCount: 'Checks without findings: {passed} of {total}',
  at: 'Read at {time} in {elapsed} s',
  rerun: 'Run again',
  cancel: 'Stop',
  cancelled: 'Health check stopped.',
  copy: 'Copy as Markdown',
  copied: 'Report copied',
  export: 'Save as Markdown…',
  fileName: '{schema}-health-check',
  exported: 'Report saved',
  openScript: 'Script',
  openScripts: 'All scripts',
  scriptNote: 'Fixes proposed by the health check: review them before running them.',
  scriptTitle: 'Health check: {check}',
  ignore: 'Ignore',
  ignoreTitle: 'Ignore this finding',
  ignoreReason: 'Reason (optional), kept with the connection',
  restore: 'Restore',
  categories: { structure: 'Structure' },
  severity: { critical: 'Critical', warning: 'Warning', info: 'Information' },
  counts: {
    critical: { one: '{count} critical', other: '{count} critical' },
    warning: { one: '{count} warning', other: '{count} warnings' },
    info: { one: '{count} information', other: '{count} information' },
  },
  ignored: {
    title: 'Ignored findings',
    count: { one: '{count} ignored finding', other: '{count} ignored findings' },
  },
  checks: {
    fkWithoutIndex: {
      title: 'Foreign keys without an index',
      why: 'Without an index on its columns, every delete or key update in the parent table scans the whole child table, and may lock far more than needed (Oracle, SQL Server).',
      finding:
        'Key {key} of {table} ({columns}) to {parent} has no index starting with its columns.',
    },
    redundantIndex: {
      title: 'Redundant indexes',
      why: 'An index already covered by others slows every write and takes space without helping reads. Before dropping it, check that no query names it (optimizer hint); on SQL Server, also compare the included columns.',
      duplicate: 'Index {index} of {table} ({columns}) duplicates index {other}.',
      prefix:
        'Index {index} of {table} ({columns}) is the start of index {other}, which is enough.',
      primaryKey:
        'Index {index} of {table} only holds column {other}, already indexed by the primary key.',
    },
    noPrimaryKey: {
      title: 'Tables without a primary key',
      why: 'Without a primary key, a row cannot be identified reliably: editing in the grid, data comparison, replication and ORMs need one. Choosing the key is a design decision: no script is proposed.',
      finding: 'Table {table} has no primary key.',
      withUnique:
        'Table {table} has no primary key; unique index {index} ({columns}), on required columns, could serve as one.',
    },
  },
};
