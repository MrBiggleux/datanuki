import type { Messages } from '../../index';

export const utplsqlSetup: Messages['utplsqlSetup'] = {
  title: 'Prepare utPLSQL tests',
  open: 'Prepare tests…',
  openHint:
    'Install utPLSQL and create a test schema dedicated to this application (administrator account required)',
  intro:
    'utPLSQL is installed in its own schema ({owner}) and your test packages in a dedicated schema ({tests}), which is granted access to the objects of {app}. The application never holds test objects: a database without utPLSQL has nothing invalid at deployment.',
  admin: 'Administrator account',
  adminHint:
    'SYS AS SYSDBA (or a DBA account) of the same pluggable database, used for this preparation only. The scripts run in a tab of this account and are followed in its console.',
  adminNew: 'New SYS AS SYSDBA connection to this server',
  adminPassword: 'SYS password',
  adminPasswordOf: 'Password of {user}',
  adminName: '{name} (SYS)',
  testsName: '{name} (tests)',
  source: 'utPLSQL',
  download: 'Download',
  downloadHint:
    'Latest version published on GitHub (utPLSQL.zip), checked against its SHA-256 sum. Skipped if utPLSQL is already installed in the database.',
  local: 'Archive or folder on this computer',
  localHint:
    'Closed environment: utPLSQL.zip from a release, or its unpacked folder (the one containing source/install_headless.sql).',
  pickZip: '.zip archive…',
  pickFolder: 'Folder…',
  noPath: 'No archive or folder chosen',
  owner: 'utPLSQL schema',
  ownerHint:
    'Official installation (install_headless.sql) without DDL trigger, with a random password; the account is then locked (nobody needs to log in to it).',
  tablespace: 'Tablespace',
  tablespaceHint: 'The one of {app}',
  tests: 'Test schema',
  testsSchema: 'Name',
  testsHint:
    'Created if it does not exist, otherwise its password is reset. It may create its packages, and is granted access to the tables, views, sequences, packages, procedures, functions and types of {app}.',
  password: 'Password',
  generate: 'Generate a password',
  synonyms: 'Synonyms of the objects of {app} in the test schema (called without prefix)',
  saveConnection: 'Save the test schema connection (password in the keychain)',
  start: 'Prepare',
  edit: 'Edit',
  retry: 'Try again',
  showConsole: 'Show the console',
  openTests: 'Open the test connection',
  steps: {
    connect: 'Administrator connection',
    check: 'Database state',
    source: 'utPLSQL sources',
    install: 'utPLSQL installation',
    tests: 'Test schema and privileges',
    connection: 'Test schema connection',
  },
  notConnected: 'Could not connect with this account',
  noDba: 'The DBA_ views are not readable: this account is not an administrator ({error})',
  alreadyInstalled: 'utPLSQL already installed in {owner}',
  ready: 'Database {container} ready',
  invalidObjects: {
    one: '{count} invalid object in {owner}: see the console',
    other: '{count} invalid objects in {owner}: see the console',
  },
  seeConsole: 'Failed: the details are in the console of the administrator tab',
  testsCreated: 'Schema created, privileges granted',
  testsUpdated: 'Existing schema: password and privileges updated',
  done: 'The database is ready for tests',
  doneHint:
    'Create your test packages (--%suite, --%test) in {tests}: they call the objects of {app} through their synonyms. The Tests panel of its connection lists and runs them. After adding objects to {app}, run the assistant again to grant access to them.',
  installHeader:
    'utPLSQL {version}: official installation (install_headless.sql), without DDL trigger.\nIts arguments &1 (schema), &2 (random password) and &3 (tablespace) are defined by Datanuki.',
  testsHeader:
    'Test schema {tests}: test packages outside {app}, with access to its objects.\nCan be run again (password asked): updates the privileges after objects are added to {app}.',
  objectFailed: '{object} not shared: {error}',
  summary: 'Objects shared: {grants}; synonyms: {synonyms}',
  problems: {
    root: 'Session in the root container (CDB$ROOT): choose an account connected to the pluggable database of {app}.',
    noApp:
      'Schema {app} does not exist in this database: is the administrator account on the right server?',
    ownerTaken:
      'Schema {owner} already exists without utPLSQL: choose another schema name for utPLSQL.',
    sameSchema: 'The test schema must differ from the application schema.',
  },
  nameProblems: {
    empty: 'Name required',
    invalid: 'A letter, then letters, digits, _ $ # (no quotes)',
    tooLong: 'At most {limit} characters',
  },
  passwordProblems: {
    empty: 'Password required',
    quote: 'No quotes or apostrophes',
    ampersand: 'No & (substitution variables)',
  },
};
