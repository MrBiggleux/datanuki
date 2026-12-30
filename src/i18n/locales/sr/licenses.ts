import type { Messages } from '../../index';

export const licenses: Messages['licenses'] = {
  title: 'Licence trećih strana',
  intro:
    'Datanuki se isporučuje sa ovim komponentama, za sve sisteme odjednom. Svaka zadržava svoju licencu; klik prikazuje njeno obaveštenje.',
  search: 'Naziv, licenca…',
  origin: 'Poreklo',
  all: 'Sve',
  kinds: {
    native: 'C / C++ i kit',
    rust: 'Rust',
    npm: 'npm',
    android: 'Android',
    images: 'Logotipi',
  },
  count: { one: '{count} komponenta', few: '{count} komponente', other: '{count} komponenti' },
  noMatch: 'Nijedna komponenta ne odgovara.',
  within: 'u {name}',
  source: 'Stranica i izvorni kod',
  openFailed: 'Stranica nije mogla da se otvori',
};
