import type { Messages } from '../../index';

export const errors: Messages['errors'] = {
  authFailed: 'Username or password rejected by the server',
  unreachable: 'Server unreachable',
  tls: 'Connection encryption failed',
  databaseNotFound: 'Unknown database on this server',
  fileNotFound: 'File not found: {subject}',
  oracleClientMissing:
    'Oracle client not found: install Oracle Instant Client (64-bit) and add it to the PATH',
  sessionNotFound: 'Session closed: please reconnect',
  missingParameter: 'Missing parameter: {subject}',
  sql: 'SQL error',
  cancelled: 'Query cancelled',
  cancelUnsupported: 'This database does not support cancelling the running query',
  resultNotFound: 'Result expired: run the query again',
  explainUnsupported: 'Execution plan unavailable for this statement',
  explainInTransaction: 'No actual plan inside an open transaction: commit or roll it back first',
  planParse: 'Unreadable execution plan',
  objectNotFound: 'Object not found: {subject}',
  io: 'Read or write error',
  export: 'Export failed',
  keyring: 'System keychain unavailable',
  task: 'Internal error',
  unsupported: 'Unsupported operation',
  unknown: 'Unexpected error',
  withDetail: '{message}: {detail}',
};
