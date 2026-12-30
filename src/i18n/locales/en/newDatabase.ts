import type { newDatabase as reference } from '../fr/newDatabase';

export const newDatabase: typeof reference = {
  menu: 'New database…',
  menuHint:
    'Create a SQLite or DuckDB database in a file, or a database on a saved PostgreSQL, SQL Server, MySQL or MariaDB server',
  title: 'New database',
  kind: 'Kind of database',
  kinds: {
    sqlite: {
      title: 'SQLite',
      text: 'A file on this computer, for an application or a prototype. Can be encrypted.',
    },
    duckdb: {
      title: 'DuckDB',
      text: 'A file on this computer, made for analyzing large volumes.',
    },
    server: {
      title: 'On a server',
      text: 'PostgreSQL, SQL Server, MySQL or MariaDB, from a saved connection.',
    },
  },
  server: 'Server',
  serverHelp:
    'The database is created with the account of this connection, which must be allowed to; the new connection uses the same account.',
  serverChoose: 'Choose a connection…',
  noServer:
    'No PostgreSQL, SQL Server, MySQL or MariaDB connection: save the one of the server first.',
  refusals: {
    provider: 'not supported',
    'read-only': 'read-only',
    password: 'password not saved',
  },
  name: 'Database name',
  namePlaceholder: 'shop',
  problems: {
    empty: 'A name is required',
    long: 'Name too long for this database',
    characters: 'This name contains a forbidden character',
    system: 'This is the name of one of the server’s own databases',
  },
  file: 'File',
  fileLater: 'Asked when creating',
  filePick: 'Save the new database',
  fileMobile: 'The file is kept in Datanuki’s folder, on this device.',
  encrypt: 'Encrypt the database',
  encryptHint: 'SQLCipher; without its passphrase, the content is lost',
  keyAgain: 'Passphrase, again',
  keyMismatch: 'The two entries differ',
  labelPlaceholder: 'Same as the database',
  model: 'Then model it with AI',
  modelHint: 'Open the “Model with AI” sheet: describe what the database should hold',
  create: 'Create the database',
  created: 'Database “{name}” created',
  production: 'Create a database on “{name}”?',
  productionBody:
    'Production connection: the database “{database}” will be created on this server.',
};
