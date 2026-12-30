import type { Messages } from '../../index';

export const licenses: Messages['licenses'] = {
  title: 'Third-party licenses',
  intro:
    'Datanuki ships with these components, for all systems at once. Each one keeps its own license; click one to read its notice.',
  search: 'Name, license…',
  origin: 'Origin',
  all: 'All',
  kinds: {
    native: 'C / C++ and kit',
    rust: 'Rust',
    npm: 'npm',
    android: 'Android',
    images: 'Logos',
  },
  count: { one: '{count} component', other: '{count} components' },
  noMatch: 'No component matches.',
  within: 'in {name}',
  source: 'Page and source code',
  openFailed: 'The page could not be opened',
};
