import type { Messages } from '../../index';

export const objectState: Messages['objectState'] = {
  filter: 'Filter by status',
  active: 'Status filter on',
  title: 'Objects shown',
  clear: 'Show every status',
  remove: 'Remove “{name}” from the filter',
  none: 'No object with this status',
  names: {
    error: 'With errors',
    invalid: 'Invalid',
    unusable: 'Unusable',
    disabled: 'Disabled',
    'not-validated': 'Not validated',
    stale: 'Stale',
    running: 'Running',
    failed: 'Failed',
    normal: 'Enabled and valid',
  },
  hints: {
    error: 'compilation errors to fix',
    invalid: 'to recompile, an object it depends on has changed, or index to rebuild',
    unusable: 'of no use until it is rebuilt or refreshed',
    disabled: 'no longer applies until it is enabled again',
    'not-validated': 'the existing rows have not been checked',
    stale: 'its tables have changed since its last refresh',
    running: 'running right now',
    failed: 'its last run failed',
    normal: 'nothing to report',
  },
};
