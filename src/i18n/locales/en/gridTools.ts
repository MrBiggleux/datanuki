import type { Messages } from '../..';

export const gridFilter: Messages['gridFilter'] = {
  menu: 'Filter column…',
  menuOf: 'Filter column “{column}”',
  remove: 'Remove filter',
  clear: 'Clear all',
  count: '{shown} of {total} rows',
  countRead: '{shown} of the {total} rows read',
  truncated: 'Not every row of the result has been read: “All rows” gets them filtered too.',
  local: 'On the rows read',
  from: 'From',
  to: 'To',
  search: 'Search {count} values',
  emptyText: '(empty text)',
  more: '… and {count} more: refine the search',
  noValue: 'No value',
  noRows: 'No row matches the filters',
  ops: {
    '=': '=',
    '<>': '≠',
    '<': '<',
    '<=': '≤',
    '>': '>',
    '>=': '≥',
    contains: 'contains',
    'not-contains': 'does not contain',
    starts: 'starts with',
    between: 'between',
    in: 'is one of',
    'not-in': 'is none of',
    empty: 'is empty',
    'not-empty': 'is not empty',
  },
};

export const gridLayout: Messages['gridLayout'] = {
  moveLeft: 'Move left',
  moveRight: 'Move right',
  reset: 'Original widths and order',
  fit: 'Drag: width; double-click: fit to content',
};

export const gridRecord: Messages['gridRecord'] = {
  first: 'First row',
  previous: 'Previous row (←)',
  next: 'Next row (→)',
  last: 'Last row',
  row: 'Row',
  find: 'Find a field',
  clear: 'Clear',
  hideEmpty: 'Hide empty fields',
  fields: '{shown} of {total} fields',
  none: 'No row to show',
  back: 'Grid',
};
