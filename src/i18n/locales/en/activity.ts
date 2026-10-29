import type { Messages } from '../../index';

export const activity: Messages['activity'] = {
  title: 'Database activity',
  connection: 'Connection',
  active: 'Running',
  all: 'All',
  refresh: 'Refresh',
  noConnection: 'Open a connection to a network database to see its activity.',
  failed: 'Could not read the activity of this connection:',
  rights:
    'Rights needed: GRANT SELECT ON V_$SESSION, and V_$SQL for query text, or the SELECT_CATALOG_ROLE role (Oracle), VIEW SERVER STATE (SQL Server), PROCESS (MySQL, MariaDB).',
  idle: 'No query running.',
  limited:
    'This account is not allowed to read the server’s session list: only an administrator can grant it.',
  blocked: {
    one: '{count} session blocked by a lock',
    other: '{count} sessions blocked by locks',
  },
  blocks: { one: 'blocks {count} session', other: 'blocks {count} sessions' },
  blockedBy: 'blocked by {ids}',
  current: 'this connection',
  wait: 'waits for',
  actions: 'Actions',
  query: 'the query',
  openQuery: 'Open the query in a sheet',
  copyQuery: 'Copy the query',
  cancel: 'Cancel the query',
  end: 'End the session',
  endTitle: 'End session #{id}?',
  endBody:
    'The session of {user} ({program}) is stopped by the server: its open transaction is rolled back.',
  cancelled: 'Query of session #{id} cancelled',
  ended: 'Session #{id} ended',
};
