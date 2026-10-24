import type { Messages } from '../../index';

export const home: Messages['home'] = {
  title: 'Connections',
  subtitle:
    'Your SQL Server, PostgreSQL, Oracle, MySQL, MariaDB, SQLite and DuckDB databases, one click away.',
  new: 'New connection',
  openFile: 'Open a file',
  search: 'Filter connections…',
  noFolder: 'Other connections',
  empty: 'No connections',
  emptyBody: 'Add your first connection to browse a database and write queries.',
  noMatch: 'No connection matches “{query}”.',
  open: 'Open',
  duplicate: 'Duplicate',
  copyName: '{name} (copy)',
  lastUsed: 'Used {when}',
  never: 'Never opened',
  confirmDelete: 'Delete connection?',
  confirmDeleteBody:
    '“{name}”, its password and its saved worksheets will be deleted. Worksheets open on this connection will be closed.',
  deleted: 'Connection deleted',
  tips: {
    title: 'Shortcuts',
    run: 'run the statement under the cursor',
    script: 'run the whole script',
    explain: 'execution plan',
    complete: 'autocomplete',
    open: 'open a .sql file',
  },
  ago: {
    now: 'just now',
    minutes: { one: '{count} minute ago', other: '{count} minutes ago' },
    hours: { one: '{count} hour ago', other: '{count} hours ago' },
    days: { one: '{count} day ago', other: '{count} days ago' },
  },
};
