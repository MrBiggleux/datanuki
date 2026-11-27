export const runbooks = {
  new: 'New runbook (operations document with SQL cells)',
  newTitle: 'Runbook',
  template: {
    intro: 'What this runbook is for, and when to go through it.',
    check: 'Check',
    fix: 'Fix',
  },
  read: 'Run through',
  edit: 'Edit',
  runAll: 'Run all',
  runAllHint: 'Runs the SQL cells in order, stopping at the first error',
  runCell: 'Run',
  runCellHint:
    'Runs the cell in the tab’s session (parameters, safeguards and transaction included); full result in the Results panel',
  running: 'Running…',
  cancelled: 'Cancelled',
  done: '{ok} / {count} statement(s) succeeded',
  more: 'First {shown} rows of {total}: the full result is in the Results panel.',
  empty: 'Empty document: “Edit” to write the runbook (Markdown, executable ```sql blocks).',
  save: 'Save (worksheet, or linked file)',
  export: 'Save as .md…',
  exportHint:
    'Save the runbook to a Markdown file, readable everywhere and easy to share (Git repository, team library)',
};
