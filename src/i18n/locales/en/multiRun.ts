import type { Messages } from '../../index';

export const multiRun: Messages['multiRun'] = {
  title: 'Run on several databases',
  menu: 'Run on several databases…',
  menuHint: 'The same script on every database of a home folder or tag',
  folder: 'Folder',
  tag: 'Tag',
  choose: 'Target databases',
  noTarget:
    'No folder or tag on the home page: first put the connections of these databases in a folder, or give them a tag.',
  empty: 'No connection here.',
  nothing: 'Nothing to run: put the cursor in a statement, or select the script.',
  bases: { one: '{count} database', other: '{count} databases' },
  statements: { one: '{count} statement', other: '{count} statements' },
  reads: 'Read only',
  writes: 'Changes the databases',
  ignored: {
    one: '{count} SQL*Plus command ignored',
    other: '{count} SQL*Plus commands ignored',
  },
  intro:
    'Each database is opened in its own session, {parallel} at a time, then closed. “Simulate” runs the script in a transaction rolled back afterwards: you see the rows affected without changing anything. “Apply” commits each database only if all its statements succeeded.',
  introRead:
    'Each database is opened in its own session, {parallel} at a time, then closed. The script only reads: nothing is changed.',
  include: 'Include this database',
  production: {
    one: '{count} production database',
    other: '{count} production databases',
  },
  simulate: 'Simulate',
  apply: 'Apply…',
  run: 'Run',
  stop: 'Stop',
  copy: 'Copy the report',
  copied: 'Report copied',
  simulated: 'Simulation: nothing was changed',
  applied: 'Applied',
  confirmTitle: { one: 'Apply on {count} database?', other: 'Apply on {count} databases?' },
  confirmSimulated: 'The simulation succeeded on {done} database(s); {failed} failed.',
  confirmNoSimulation: 'No simulation was run first.',
  confirmProduction: 'Production databases: {names}.',
  confirmMessage:
    'Each database is committed only if all its statements succeed; a database in error is rolled back.',
  confirm: 'Apply',
  done: {
    one: 'Applied on {count} database',
    other: 'Applied on {count} databases',
  },
  doneWithErrors: 'Applied on {done} database(s), {failed} failed',
  status: {
    waiting: 'Waiting',
    running: 'Running…',
    done: 'Done',
    failed: 'Error',
    skipped: 'Skipped',
    cancelled: 'Stopped',
  },
  skip: {
    'read-only': 'Read only',
    password: 'Missing password',
    salesforce: 'Salesforce: read only',
    'auto-commit': 'Cannot simulate: DDL committed by the database itself',
  },
  affected: { one: '{count} row changed', other: '{count} rows changed' },
  rows: { one: '{count} row read', other: '{count} rows read' },
  noEffect: 'No row changed',
  failedAt: 'Statement {index}: {error}',
  summary: {
    done: { one: '{count} done', other: '{count} done' },
    failed: { one: '{count} failed', other: '{count} failed' },
    skipped: { one: '{count} skipped', other: '{count} skipped' },
    running: { one: '{count} running', other: '{count} running' },
  },
  ai: {
    target: 'For several databases',
    targetHint:
      'The AI writes a script valid for all the chosen databases, from the structure of the tab’s one; you review it, then run it on all of them.',
    none: 'This database only',
    runOn: { one: 'Run on {count} database…', other: 'Run on {count} databases…' },
  },
};
