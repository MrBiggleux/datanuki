import type { Messages } from '../../index';

export const treeCommands: Messages['treeCommands'] = {
  confirm: {
    one: 'This statement will run in the tab’s session:',
    other: 'These {count} statements will run in the tab’s session:',
  },
  run: 'Run',
  nothing: 'Nothing to do here.',
  done: { one: '{count} statement run', other: '{count} statements run' },
  failed: '{title}: failed at statement {index}',
  enableTrigger: 'Enable the trigger',
  disableTrigger: 'Disable the trigger',
  enableAllTriggers: 'Enable all triggers',
  disableAllTriggers: 'Disable all triggers',
  enableConstraint: 'Enable the constraint',
  disableConstraint: 'Disable the constraint',
  enableAllConstraints: 'Enable all constraints',
  disableAllConstraints: 'Disable all constraints',
  rebuildIndex: 'Rebuild the index',
  rebuildIndexes: 'Rebuild the indexes',
  refreshView: 'Refresh the data',
  refreshAllViews: 'Refresh all materialized views',
  gatherStats: 'Gather statistics',
  recompileInvalid: 'Recompile invalid objects',
  recompileInvalidHint:
    'Recompiles every invalid object of this folder, in several passes, on a separate connection',
};
