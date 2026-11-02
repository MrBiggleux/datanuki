import type { Messages } from '../../index';

export const timeTravel: Messages['timeTravel'] = {
  rowHistory: 'Row history',
  historyTitle: 'Row history · {table}',
  loading: 'Reading the row’s versions…',
  from: 'From',
  to: 'To',
  before: 'before',
  now: 'now',
  operations: { insert: 'Inserted', update: 'Updated', delete: 'Deleted' },
  noVersion: 'No version found for this row.',
  notVersioned:
    'This table keeps no history: only temporal (SQL Server) or system-versioned (MariaDB) tables do.',
  failed: 'History unreadable',
  failedHint:
    'Oracle: the FLASHBACK privilege on the table (or FLASHBACK ANY TABLE) is required, and history only goes back as far as the database’s UNDO retention.',
  insert: 'Insert the query',
  insertHint: 'Inserts the query into the worksheet, to adapt or run it.',
  pastMenu: 'Compare with the past…',
  pastTitle: 'Compare with the past',
  pastIntro:
    'The query is read again as it would have answered at that time, then compared with the current result (A: past, B: now).',
  presets: {
    '15': '15 min ago',
    '60': '1 h ago',
    '240': '4 h ago',
    '1440': 'Yesterday',
    custom: 'Date…',
  },
  compare: 'Compare',
  limits: {
    oracle:
      'Oracle Flashback: history only goes back as far as the UNDO retention (often a few hours); FLASHBACK privilege required.',
    versioned:
      'Only temporal (SQL Server) or system-versioned (MariaDB) tables keep their history.',
  },
};
