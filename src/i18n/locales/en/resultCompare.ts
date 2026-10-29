import type { Messages } from '../../index';

export const resultCompare: Messages['resultCompare'] = {
  title: 'Compare two results',
  menu: 'Compare',
  retain: 'Keep this result (A)',
  retainedHint:
    'Result kept: run another query, or the same one after a change, then “Compare with A”.',
  compareWith: 'Compare with A: {sql}',
  forget: 'Forget the kept result',
  retainedBadge: 'A kept',
  swap: 'Swap A and B',
  key: 'Key:',
  wholeRow: 'none: whole rows compared',
  rowsA: 'Rows in A',
  rowsB: 'Rows in B',
  onlyA: 'Only in A',
  onlyB: 'Only in B',
  byKey: 'Rows matched by {columns}',
  byRow: 'Whole rows compared: a changed row counts as removed and added',
  columnsOnlyA: 'Columns only in A, ignored: {columns}',
  columnsOnlyB: 'Columns only in B, ignored: {columns}',
  noCommon: 'No column in common between the two results',
  identical: 'Both results are identical.',
  partial: 'partially read (row limit)',
};
