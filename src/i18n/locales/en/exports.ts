import type { Messages } from '../../index';

export const exports: Messages['exports'] = {
  title: 'Export',
  menu: 'Export…',
  pickTitle: 'Export to a file',
  format: 'Format',
  formats: {
    xlsx: 'Excel (.xlsx)',
    csv: 'CSV',
    json: 'JSON (array of objects)',
    parquet: 'Parquet (typed, compressed)',
    sql: 'SQL (one INSERT statement per row)',
    markdown: 'Markdown (table)',
  },
  rows: 'Rows',
  read: 'Rows read ({count})',
  all: 'All rows',
  readHelp: 'The rows already read by the grid.',
  allHelp:
    'The query is read again and written as it comes, with no row limit and without going through the grid (Excel stops at 1,048,575 rows).',
  readOnlyHelp: 'Every row of the result has already been read by the grid.',
  header: 'Header row with the column names',
  delimiter: 'Delimiter',
  delimiters: {
    semicolon: 'Semicolon (;)',
    comma: 'Comma (,)',
    tab: 'Tab',
  },
  null: 'NULL value',
  nullEmpty: 'Empty',
  table: 'Table of the INSERTs',
  tableHelp: 'Written as is (schema included); column names quoted for the database.',
  save: 'Choose the .{extension} file…',
  progress: { one: '{count} row written', other: '{count} rows written' },
  stop: 'Stop',
  cancelled: 'Export stopped: the started file has been deleted',
  truncated: 'Excel limit reached: the file stops at 1,048,575 rows',
};
