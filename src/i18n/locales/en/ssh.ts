import type { Messages } from '../../index';

export const ssh: Messages['ssh'] = {
  title: 'SSH tunnel',
  enable: 'Connect through an SSH tunnel',
  enableHelp: 'database reachable only from a jump server',
  host: 'SSH server',
  port: 'Port',
  username: 'SSH user',
  auth: 'Authentication',
  auths: {
    password: 'Password',
    key: 'Private key',
  },
  password: 'SSH password',
  passphrase: 'Key passphrase',
  passphraseHelp: 'Empty if the key has none',
  keyFile: 'Key file',
  browse: 'Choose the private key',
  keepSecret: 'Leave empty to keep the saved one',
  targetHelp:
    'Database host and port as the SSH server sees them (“localhost”: the SSH server itself).',
  stringMode: 'The SSH tunnel uses the connection fields, not a connection string.',
  verifyFull:
    'Through the tunnel, the certificate cannot be verified by the server name: choose “Required”.',
  trustTitle: 'Unknown SSH server key',
  trustMessage:
    'First connection to {host}. Check with its administrator (or with ssh-keygen -l) that its fingerprint is {fingerprint} before approving it: an unexpected key can mean an interception.',
  trustConfirm: 'Approve and connect',
  trusted: 'Key of {host} approved',
};
