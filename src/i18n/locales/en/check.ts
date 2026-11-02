import type { Messages } from '../../index';

export const check: Messages['check'] = {
  title: 'Connection check',
  menu: 'Check connections…',
  menuHint:
    'Opens each connection to see which ones respond, which ones fail and which ones have no saved password',
  connection: 'Check connection',
  folder: 'Check the folder’s connections',
  intro:
    'Each connection is opened then closed, six at a time and within {seconds} s. A database that requires a password missing from the keychain is not tried: a failure could lock the account.',
  summary: {
    ok: { one: '{count} responds', other: '{count} respond' },
    failed: { one: '{count} failed', other: '{count} failed' },
    missing: { one: '{count} without password', other: '{count} without password' },
    running: { one: '{count} in progress', other: '{count} in progress' },
  },
  status: {
    ok: 'Responds',
    failed: 'Error',
    'missing-password': 'Missing password',
    running: 'Checking…',
    unknown: 'Not checked yet',
  },
  dot: {
    ok: 'Responds in {ms}',
    failed: 'Not responding: {error}',
    'missing-password': 'Missing password',
    running: 'Checking…',
  },
  problemsOnly: 'Problems only',
  again: 'Check again',
  againOne: 'Check again',
  enterPassword: 'Enter the password…',
  password: 'Password for {user}',
  saveAndCheck: 'Save and check',
  edit: 'Edit connection…',
  noProblem: 'No problem: every checked connection responds.',
  checkedAt: 'Checked {when}',
  passwordSaved: 'Password saved in the keychain',
  passwordsSaved: {
    one: 'Password saved in the keychain',
    other: 'Password saved in the keychain for {count} connections',
  },
  sameAccount: {
    one: 'also for the other connection of this account without a password',
    other: 'also for the {count} other connections of this account without a password',
  },
};
