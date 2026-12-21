import type { Messages } from '../../index';

export const dataFiles: Messages['dataFiles'] = {
  open: 'Open a data file…',
  openHint: 'CSV, JSON, Parquet or Excel, queried in SQL by DuckDB',
  pickTitle: 'Open data files',
  connectionName: 'Data files',
  workbenchName: 'Local data',
  workbenchOpen: 'Open the “Local data” workbench',
  workbenchHint:
    'DuckDB database kept on this computer: your files, tables and queries from one session to the next',
  connectionFailed: 'Could not create the "Data files" connection',
  opened: { one: '{count} file opened', other: '{count} files opened' },
  attachFailed: 'Could not open "{name}"',
  alreadyOpen: 'Already open in this tab',
  empty: 'No sheet with data in this workbook',
};
