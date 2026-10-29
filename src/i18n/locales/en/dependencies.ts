import type { Messages } from '../../index';

export const dependencies: Messages['dependencies'] = {
  menu: 'Dependencies…',
  drop: 'Drop…',
  title: 'Dependencies of {name}',
  dropTitle: 'Drop {name}',
  back: 'Back to {name}',
  open: 'Open code',
  uses: 'Uses',
  usedBy: 'Used by',
  usesHint: 'Objects {name} needs',
  usedByHint: 'Objects affected if {name} changes or goes away',
  none: 'None',
  loading: 'Reading dependencies…',
  failed: 'Could not read dependencies:',
  recenter: 'Click: center on this object',
  more: {
    one: '{count} more object in the lists below',
    other: '{count} more objects in the lists below',
  },
  textual:
    'Dependencies found in the code text: the same name used elsewhere (column, alias) may show up.',
  via: {
    'foreign-key': 'foreign key',
    code: 'code',
    trigger: 'trigger',
    default: 'default value',
    constraint: 'constraint',
    synonym: 'synonym',
    other: 'link',
  },
  dropFor: 'Drop {name}…',
  dropRun: 'Drop',
  cascade: 'Also drop the objects that depend on it (CASCADE)',
  dropKeys: {
    one: 'The foreign key of {count} table referencing it is dropped first.',
    other: 'The foreign keys of {count} tables referencing it are dropped first.',
  },
  dropTriggers: {
    one: '{count} trigger is dropped with the table.',
    other: '{count} triggers are dropped with the table.',
  },
  dropBroken: {
    one: '{count} object uses {name}: it will become invalid, or the database will refuse the drop ({names}).',
    other:
      '{count} objects use {name}: they will become invalid, or the database will refuse the drop ({names}).',
  },
  dropCascade: {
    one: '{count} object using {name} is dropped with it ({names}).',
    other: '{count} objects using {name} are dropped with it ({names}).',
  },
  dropClean: 'No known object uses {name}.',
  dropped: '{name} dropped',
  dropFailed: 'Drop refused',
  diagramBroken: {
    one: '{count} view or routine uses these tables and will become invalid: {names}.',
    other: '{count} views or routines use these tables and will become invalid: {names}.',
  },
};
