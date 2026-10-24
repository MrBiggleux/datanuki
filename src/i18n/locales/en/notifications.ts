import type { Messages } from '../../index';

export const notifications: Messages['notifications'] = {
  title: 'Notifications',
  openUnread: { one: '{count} unread notification', other: '{count} unread notifications' },
  all: 'All',
  errors: 'Errors',
  markRead: 'Mark all as read',
  clear: 'Clear history',
  empty:
    'No notifications yet. Errors (statements, connections, files) and completed operations will show up here.',
  emptyErrors: 'No errors. All good.',
  copy: 'Copy message',
  copied: 'Message copied',
  remove: 'Remove',
  showDetail: 'Show details',
  hideDetail: 'Hide details',
  repeated: { one: '{count} time', other: '{count} times' },
  unexpected: 'Unexpected interface error',
  statementFailed: 'Statement failed on {name}',
  openSource: 'Go to {name}',
  openLogs: 'Open logs folder',
  logsDemo: 'No log files in demo mode (see the browser console).',
  logsTitle: 'Application log',
  logsDesc:
    'Datanuki errors are also written to files (1 MB each, the 5 most recent kept), without passwords: handy to understand or report a problem.',
};
