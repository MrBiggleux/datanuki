import type { Messages } from '../../index';

export const safeguards: Messages['safeguards'] = {
  environment: 'Environment',
  environmentDesc:
    'Production is shown on the tab and in the worksheet toolbar; its risky statements ask for confirmation before being sent.',
  environmentNone: 'Not specified',
  environments: {
    development: 'Development',
    test: 'Test',
    production: 'Production',
  },
  readOnly: 'Read-only',
  readOnlyDesc:
    'Changes refused (data, structure, permissions), also by the database session for SQLite, PostgreSQL, MySQL and MariaDB; they can be allowed for a while from the tab.',
  diagnosticsPack: 'Oracle Diagnostics Pack licensed',
  diagnosticsPackDesc:
    'The health check can then read the active session history (ASH) of the last hour. Without a license, these views are never read: merely querying them can be flagged by an Oracle audit.',
  badge: 'PROD',
  readOnlyBadge: 'Read-only',
  riskyTitle: 'Risky statements on production',
  riskyTitleAny: 'Risky statements',
  riskyMessage: '“{name}” is a production database. Check these statements before sending them.',
  riskyMessageAny: 'Check these statements before sending them to “{name}”.',
  riskyConfirm: 'Run anyway',
  risks: {
    'update-all': 'UPDATE without WHERE: every row of the table',
    'delete-all': 'DELETE without WHERE: every row of the table',
    truncate: 'TRUNCATE: every row, no way back',
    drop: 'DROP: object removed',
    alter: 'ALTER: structure changed',
    grant: 'GRANT / REVOKE: permissions changed',
    commit: 'COMMIT: changes committed',
  },
  readOnlyTitle: 'Read-only connection',
  readOnlyMessage:
    '“{name}” is read-only and these statements change the database. Allow changes long enough to send them?',
  unlock: 'Allow changes for {minutes} min',
  unlocked: 'Changes allowed until {time}',
  unlockedShort: 'Writable',
  relock: 'Restore read-only',
  relocked: 'Read-only restored on “{name}”',
  unlockFailed: 'Could not allow changes',
  relockFailed: 'Could not restore read-only',
  cancelled: 'Not sent (read-only connection or statement not confirmed)',
  commitTitle: 'Commit on production',
  commitMessage: 'Commit the pending changes on “{name}” (production)?',
  commitConfirm: 'Commit',
  confirmEverywhere: 'Confirm risky statements on every connection',
  confirmEverywhereDesc:
    'UPDATE or DELETE without WHERE, TRUNCATE, DROP… confirmed everywhere, not only on production',
};
