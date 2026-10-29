import type { Messages } from '../../index';

export const dataImport: Messages['dataImport'] = {
  menu: 'Import data…',
  title: 'Import data into {table}',
  choose: 'Choose a file…',
  none: 'No file chosen',
  sheet: 'Sheet',
  delimiter: 'Delimiter',
  encoding: 'Encoding',
  auto: 'Automatic',
  detected: 'Detected: {value}',
  tab: 'Tab',
  semicolon: '(semicolon)',
  header: 'First row: column names',
  emptyAsNull: 'Empty cells: NULL',
  dayFirst: 'Dates day first (31/12/2026)',
  truncate: 'Empty the table before importing',
  mapping: 'Table columns ({mapped} / {total} filled)',
  skip: '— (not imported)',
  preview: 'Preview (first {count} rows of {total})',
  run: { one: 'Import {count} row', other: 'Import {count} rows' },
  done: { one: '{count} row imported', other: '{count} rows imported' },
};
