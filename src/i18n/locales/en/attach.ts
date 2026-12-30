import type { Messages } from '../../index';

export const attach: Messages['attach'] = {
  button: 'Attach a database…',
  title: 'Attach a database',
  intro:
    'An attached database is read-only in this tab, next to your files: join a PostgreSQL table with a CSV, or two databases, in a single query. The password stays in the keychain.',
  filter: 'Search connections',
  none: 'No saved PostgreSQL, MySQL, MariaDB, SQLite or DuckDB connection',
  attach: 'Attach',
  detach: 'Detach',
  aliasHint: 'Name of the database in your queries: alias.schema.table',
  attached: '“{name}” attached',
  attachedDetail: 'Its tables are read as {alias} (read-only)',
  failed: 'Could not attach “{name}”',
  detachFailed: 'Could not detach “{alias}”',
  downloadTitle: 'Download the DuckDB extension?',
  downloadMessage:
    'To read “{name}”, DuckDB needs its “{extension}” extension, which does not ship with Datanuki. It will be downloaded once from extensions.duckdb.org, then kept on this computer.',
  download: 'Download and attach',
  refusals: {
    provider: 'Database type DuckDB cannot read',
    extension: 'Not possible on a tablet: DuckDB has no extensions there',
    masked: 'Masked data: never attached',
    encrypted: 'Encrypted file: DuckDB cannot open it',
    integrated: 'Integrated authentication not supported',
    memory: 'In-memory database',
  },
};
