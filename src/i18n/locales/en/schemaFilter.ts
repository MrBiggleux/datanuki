import type { Messages } from '../../index';

export const schemaFilter: Messages['schemaFilter'] = {
  title: 'Displayed schemas',
  menu: 'Displayed schemas…',
  intro:
    'Choose the schemas shown by the tree and the schema lists for “{name}”. The others remain usable in queries.',
  current: 'Account schema',
  currentHint: '{name} today, follows the connection’s account',
  search: 'Search for a schema…',
  shown: {
    one: '{shown} of {count} schema displayed',
    other: '{shown} of {count} schemas displayed',
  },
  noneChosen: 'No schema chosen: all of them will be displayed.',
  account: 'account',
  system: 'system',
  all: 'All',
  nothing: 'None',
  noMatch: 'No matching schema.',
  only: 'Show only this schema',
  hide: 'Hide this schema',
  showAll: 'Show all schemas',
  active: 'Displayed schemas (filter on)',
  hidden: { one: '{count} hidden schema', other: '{count} hidden schemas' },
};
