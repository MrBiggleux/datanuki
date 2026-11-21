import type { Messages } from '../../index';

export const unitTests: Messages['unitTests'] = {
  panel: 'Tests',
  oracleOnly: 'utPLSQL tests are for Oracle',
  oracleOnlyHint: 'Open an Oracle connection where utPLSQL (v3 or v2) is installed.',
  notInstalled: 'utPLSQL is not installed in this database',
  notInstalledHint:
    'No utPLSQL object is visible to the account {account}{where} (v3: UT and UT_RUNNER packages; v2: UTPLSQL package). It is installed once per database, as SYSDBA in this schema’s container (install_headless.sql); running and listing tests then needs no special privilege.',
  noAccess: 'utPLSQL is installed, but this account cannot use it',
  noAccessHint:
    'A synonym to utPLSQL is visible, but not its packages: the account {account}{where} lacks EXECUTE on them (granted to PUBLIC by install_headless.sql). A SYS connection is not needed.',
  inContainer: ' in the container {container}',
  sqlDeveloper:
    'The UT_TEST, UT_TEST_IMPL… tables of {schema} are SQL Developer’s unit testing repository, a different tool: Datanuki runs utPLSQL tests (packages annotated --%suite).',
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
