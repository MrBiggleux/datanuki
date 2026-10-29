import type { Messages } from '../../index';

export const search: Messages['search'] = {
  placeholder: 'Search',
  replacePlaceholder: 'Replace with',
  count: '{current} / {total}',
  none: 'No results',
  previous: 'Previous',
  next: 'Next',
  close: 'Close',
  caseSensitive: 'Match case and accents',
  wholeWord: 'Whole word',
  regexp: 'Regular expression',
  invalidRegexp: 'Invalid expression',
  showReplace: 'Replace',
  replace: 'Replace',
  replaceAll: 'Replace all',
  replaced: { one: '{count} replacement', other: '{count} replacements' },
  inScript: 'Search in the sheet',
  inResults: 'Search in the results',
  allColumns: 'All columns',
  filterRows: 'Show only matching rows',
};
