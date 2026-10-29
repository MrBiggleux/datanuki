import type { Messages } from '../../index';

export const constants: Messages['constants'] = {
  flag: 'Constants package',
  flagHint:
    'Its constants (PKG.NAME) are replaced by their value in queries before they run and offered by autocompletion; a wrapped package is unwrapped to read them.',
  refresh: 'Reload constants',
  badge: 'constants',
  read: '{count} constant(s) read from {name}',
  none: 'No public constant found in {name}',
  readFailed: 'Could not read the constants of {name}',
};
