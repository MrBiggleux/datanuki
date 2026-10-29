import type { Messages } from '../../index';

export const search: Messages['search'] = {
  placeholder: 'Pretraga',
  replacePlaceholder: 'Zameni sa',
  count: '{current} / {total}',
  none: 'Nema rezultata',
  previous: 'Prethodno',
  next: 'Sledeće',
  close: 'Zatvori',
  caseSensitive: 'Razlikuj velika i mala slova i akcente',
  wholeWord: 'Cela reč',
  regexp: 'Regularni izraz',
  invalidRegexp: 'Neispravan izraz',
  showReplace: 'Zameni',
  replace: 'Zameni',
  replaceAll: 'Zameni sve',
  replaced: {
    one: '{count} zamena',
    few: '{count} zamene',
    other: '{count} zamena',
  },
  inScript: 'Pretraga u listu',
  inResults: 'Pretraga u rezultatima',
  allColumns: 'Sve kolone',
  filterRows: 'Prikaži samo pronađene redove',
};
