import type { Messages } from '../../index';

export const params: Messages['params'] = {
  title: 'Query parameters',
  body: 'Values kept with the sheet (“Parameters” panel); the executed query contains them, as if they had been typed.',
  run: 'Run',
  type: 'Kind of value',
  types: {
    text: 'Text',
    number: 'Number',
    date: 'Date',
    null: 'NULL',
    raw: 'SQL',
  },
  placeholders: {
    text: 'Value',
    number: '42',
    date: '2026-10-28 14:05:00',
    raw: 'SQL expression (SYSDATE, now()…)',
  },
  fromLog: 'Read the values from a log',
  logPlaceholder:
    'Paste the log lines that give the values (EF Core, EF6, Hibernate, Spring, PostgreSQL, or “name = value”)',
  logFound: {
    one: '{count} value read',
    other: '{count} values read',
  },
  panel: 'Parameters',
  panelEmpty: 'No parameter in the sheet',
  panelHint:
    'The :name, :1, @name, ? or $1 markers of a query (copied from a log, for instance) are replaced by these values when it runs.',
  clear: 'Clear the values',
  choices: {
    fromForeign: 'Choose among the rows of {table} (foreign key)',
    fromPrimary: 'Choose among the rows of {table} (primary key)',
    foreign: 'foreign key',
    primary: 'primary key',
    labelColumn: 'Column shown next to the key (kept for this table)',
    noLabel: '(key only)',
    search: 'Search the database…',
    none: 'No rows',
    more: 'First {count} rows: type to narrow the search',
  },
};
