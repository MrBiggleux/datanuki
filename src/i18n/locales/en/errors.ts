import type { Messages } from '../../index';

export const errors: Messages['errors'] = {
  authFailed: 'Username or password rejected by the server',
  unreachable: 'Server unreachable',
  tls: 'Connection encryption failed',
  databaseNotFound: 'Unknown database on this server',
  fileExists: 'This file already has content and is not replaced: choose another name. {subject}',
  fileNotFound: 'File not found: {subject}',
  databaseEncrypted:
    'Encrypted file (enter its passphrase or key in the connection), or not an SQLite database: {subject}',
  databaseKeyRejected: 'Passphrase or key rejected, or not an SQLCipher database: {subject}',
  databaseNotEncrypted:
    'This file is not encrypted: untick “Encrypted database” in the connection. {subject}',
  oracleClientMissing:
    'Oracle client not found: install Oracle Instant Client (64-bit) and add it to the PATH',
  oracleMobile:
    'Oracle cannot be reached from a tablet: Oracle publishes no client for this system. Use this connection from a computer',
  sessionNotFound: 'Session closed: please reconnect',
  connectionLost:
    'The connection to the server was cut during the statement (network, Azure SQL): it will be reopened, run the statement again',
  transactionLost:
    'The connection to the server was cut and reopened: the server rolled back the open transaction, run its statements again',
  missingParameter: 'Missing parameter: {subject}',
  invalidConnectionString: 'Unreadable connection string',
  sshUnreachable: 'SSH server {subject} unreachable',
  sshAuthFailed: 'SSH account refused by {subject} (user name, password or key)',
  sshKeyFile: 'Unreadable SSH private key: {subject} (file, format or passphrase)',
  sshUnknownHost: 'Unknown key for SSH server {subject}: approve it before connecting',
  sshHostKeyChanged:
    'The key of SSH server {subject} is no longer the approved one (server replaced, or connection intercepted): connection refused',
  sshForwardRefused:
    'The SSH server cannot reach the database {subject}: host and port as seen from the SSH server, or forwarding not allowed',
  sshConnectionString: 'No SSH tunnel with a connection string: fill in the connection fields',
  sshVerifyFull:
    'No verified certificate through an SSH tunnel (the server name no longer matches): choose the “Required” encryption',
  sql: 'SQL error',
  cancelled: 'Query cancelled',
  cancelUnsupported: 'This database does not support cancelling the running query',
  resultNotFound: 'Result expired: run the query again',
  explainUnsupported: 'Execution plan unavailable for this statement',
  explainInTransaction: 'No actual plan inside an open transaction: commit or roll it back first',
  planParse: 'Unreadable execution plan',
  objectNotFound: 'Object not found: {subject}',
  conflict:
    'Changed or deleted in the meantime by someone else: the library was read again, start over from its latest version',
  aiDisabled: 'AI features are disabled {subject}',
  aiKeyMissing: 'No API key for {subject}: add it in Settings › AI',
  aiKeyRejected: 'API key rejected by {subject}: check it in Settings › AI',
  aiBusy: '{subject} is overloaded or the rate limit is reached: try again in a moment',
  aiRefused: 'The model refused to answer ({subject})',
  aiProvider: 'Unexpected answer from {subject}',
  aiServerUnreachable:
    'The local model server does not answer at “{subject}”: start it (LM Studio: Developer › Start Server; Ollama: run the application) or fix the address in Settings › AI',
  aiModelMissing:
    'Model “{subject}” not found on the local server: download or load it, or choose another one in Settings › AI',
  aiContextExceeded:
    'The request exceeds the context window of {subject}: increase it in the local server (LM Studio: Context Length; Ollama: num_ctx)',
  copilotMissing:
    'GitHub Copilot CLI was not found: install it (see Settings › AI), then restart Datanuki',
  copilotLogin:
    'GitHub Copilot CLI is not signed in: use “Sign in” in Settings › AI, or run `copilot login` in a terminal',
  azureCliMissing:
    'Azure CLI was not found: install it (https://aka.ms/installazurecliwindows), then sign in with `az login`',
  azureLogin: 'Azure CLI is not signed in (or its session expired): sign in to Azure',
  azureServerNotFound:
    'Azure SQL server “{subject}” was not found in your Azure account’s subscriptions (other tenant: `az login --tenant …`)',
  azureForbidden:
    'Azure refused the change: your account may not modify this server’s firewall (“SQL Server Contributor” role or equivalent)',
  azureRequest: 'Unexpected answer from {subject}',
  aiNetwork: 'Could not reach {subject}: check the Internet connection or the proxy',
  aiTimeout: '{subject} did not answer in time: try again in a moment',
  io: 'Read or write error',
  export: 'Export failed',
  keyring: 'System keychain unavailable',
  task: 'Internal error',
  wrongPassword: 'Wrong password, or damaged file',
  documentGone:
    'This document can no longer be read: its row was deleted or changed since the query ran. Run the query again.',
  fileNotAllowed:
    'File not chosen in Datanuki: choose it with “Open…” or “Save as…”, or drop it on the window ({subject})',
  referenceTooMany:
    'Too many rows in {subject} for a reference table: compare it between two databases',
  referenceMasked: 'Masked values in {subject}: its data cannot be compared with a file',
  schemaFolder:
    'Not a Datanuki schema folder (datanuki-schema.json missing or unreadable): {subject}',
  shareExpired: 'This share has expired: ask for a new one',
  utplsqlNotFound: 'No utPLSQL sources (install_headless.sql) in {subject}',
  utplsqlDownload: 'Could not download utPLSQL from {subject}',
  oracleClientDownload: 'Could not download Oracle Instant Client from {subject}',
  terminalDisabled: 'Terminals are disabled on this computer (DATANUKI_TERMINAL=off)',
  terminalProfile: 'Shell not found on this computer: {subject}',
  terminalSpawn: 'Could not start {subject}',
  terminalClosed: 'The terminal is already closed',
  sqlplusMissing:
    'SQL*Plus not found on this computer: install it from the Terminal panel, or set the Instant Client folder in the settings',
  terminalToolMissing:
    '{subject} was not found on this computer: install it (the database’s client), or add its folder to the PATH',
  terminalAuth: 'This sign-in method is not offered with {subject} in the terminal yet',
  terminalReadOnly: '“{subject}” is read-only: no connected terminal',
  terminalMasked: 'The data of “{subject}” is masked: no connected terminal',
  terminalEncrypted: 'The file of “{subject}” is encrypted: sqlite3 cannot open it',
  terminalConfirm: '“{subject}” is a production database: opening the terminal must be confirmed',
  extensionMissing: 'DuckDB extension “{subject}” to download',
  attachMasked: 'The data of “{subject}” is masked: the database is not attached',
  attachEncrypted: 'The file of “{subject}” is encrypted: DuckDB cannot open it',
  updatesDisabled: 'Automatic updates are disabled on this computer (DATANUKI_UPDATES)',
  updateCheck: 'Could not check for updates ({subject} unreachable?)',
  updateUnavailable:
    'No automatic update for this installation: download the new version from the releases page',
  updateSignature: 'Update package rejected: its signature does not match. Nothing was installed.',
  updateCancelled: 'Update installation cancelled',
  updateInstall: 'Could not download or install the update',
  oracleClientArchive: 'Invalid or damaged Oracle Instant Client archive: {subject}',
  utplsqlChecksum: 'The downloaded utPLSQL archive is damaged (SHA-256 mismatch)',
  // EDMX refusé par `@bestiaire/ef` (EdmxError).
  edmxUnreadable: 'Unreadable EDMX',
  edmxNotV3: 'This file is not an Entity Framework 6 EDMX (EDMX v3).',
  edmxIncomplete: 'Incomplete EDMX: storage model, conceptual model or mappings missing.',
  copyReadOnly: 'The target database is read-only',
  unsupported: 'Unsupported operation',
  unknown: 'Unexpected error',
  withDetail: '{message}: {detail}',
};
