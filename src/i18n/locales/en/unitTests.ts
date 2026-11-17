import type { Messages } from '../../index';

export const unitTests: Messages['unitTests'] = {
  panel: 'Tests',
  oracleOnly: 'utPLSQL tests are for Oracle',
  oracleOnlyHint: 'Open an Oracle connection where utPLSQL (v3 or v2) is installed.',
  missing: 'utPLSQL not found',
  missingHint:
    'No utPLSQL object visible to this account (v3: package UT_RUNNER; v2: package UTPLSQL): utPLSQL is not installed in this database, or this account was not granted EXECUTE on its objects.',
  tooOld:
    'utPLSQL 3.0: this version lacks the realtime reporter (ut_realtime_reporter) Datanuki reads results from; upgrade to utPLSQL 3.1 or later.',
  empty: 'No test suite in {schema}',
  emptyHint:
    'A suite is an annotated package: --%suite in its specification, --%test before each test procedure.',
  loading: 'Reading the suites…',
  loadFailed: 'Suites unreadable',
  runAll: 'Run all the tests of the schema',
  run: 'Run',
  runFailed: 'Cannot run the tests',
  cancel: 'Stop the run',
  refresh: 'Read the suites again',
  open: 'Open the code',
  version: 'utPLSQL {version} · {schema}',
  running: 'Running the tests…',
  noSuite: 'No utPLSQL suite for {name} (neither the package, nor TEST_{name}…)',
  runPackage: 'Run its tests (utPLSQL)',
  runPackageHint:
    'Run the utPLSQL tests of this package (the package if it is a suite, else TEST_…)',
  rerunFailed: 'Re-run failures',
  export: 'Export as JUnit XML',
  exported: 'JUnit report saved',
  tag: 'Tag',
  tagHint: 'Only the tests of this tag (--%tags); empty: all',
  tagAll: 'All tags',
  never: 'Not run yet',
  statuses: {
    success: 'Passed',
    failure: 'Failed',
    error: 'Errored',
    disabled: 'Disabled',
  },
  counts: {
    success: { one: '{count} passed', other: '{count} passed' },
    failure: { one: '{count} failed', other: '{count} failed' },
    error: { one: '{count} errored', other: '{count} errored' },
    disabled: { one: '{count} disabled', other: '{count} disabled' },
  },
  seconds: '{value} s',
  details: {
    expectations: 'Failed expectations',
    errorStack: 'Error stack',
    serverOutput: 'Output (DBMS_OUTPUT)',
    warnings: 'Warnings',
    disabledReason: 'Disabled: {reason}',
    passed: 'All expectations are met.',
    choose: 'Choose a test to see its details; double-click to open its code.',
  },
};
