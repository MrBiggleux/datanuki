import type { Messages } from '../../index';

export const invalid: Messages['invalid'] = {
  menu: 'Invalid objects…',
  recompile: 'Recompile',
  title: 'Invalid objects of {schema}',
  loading: 'Reading invalid objects…',
  failed: 'Cannot read invalid objects:',
  none: 'No invalid object in {schema}',
  noneHint: 'All packages, views, procedures and triggers are compiled.',
  refresh: 'Refresh',
  recompileAll: 'Recompile all',
  open: 'Open code',
  errors: { one: '{count} error', other: '{count} errors' },
  noErrors: 'Invalid without errors: recompile it (an object it depends on has changed).',
  warning: 'warning',
  compiling: 'Recompiling…',
  progress: 'Pass {pass}: {name}',
  fixed: { one: '{count} object recompiled', other: '{count} objects recompiled' },
  remaining: {
    one: '{count} object is still invalid',
    other: '{count} objects are still invalid',
  },
  valid: '{name} recompiled',
  stillInvalid: '{name} is still invalid',
  hint: 'Recompiled on a separate connection: the sheet’s transaction is not committed.',
};
