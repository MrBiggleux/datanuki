import type { Messages } from '../../index';

export const objectState: Messages['objectState'] = {
  filter: 'Filtriraj po stanju',
  active: 'Filter po stanju je uključen',
  title: 'Prikazani objekti',
  clear: 'Prikaži sva stanja',
  remove: 'Ukloni „{name}“ iz filtera',
  none: 'Nema objekata u ovom stanju',
  names: {
    error: 'Sa greškama',
    invalid: 'Neispravan',
    unusable: 'Neupotrebljiv',
    disabled: 'Isključen',
    'not-validated': 'Neproveren',
    stale: 'Zastareo',
    running: 'U toku',
    failed: 'Neuspešno',
    normal: 'Uključen i ispravan',
  },
  hints: {
    error: 'greške pri kompajliranju koje treba ispraviti',
    invalid:
      'treba ga ponovo kompajlirati jer se promenio objekat od kog zavisi, ili ponovo izgraditi indeks',
    unusable: 'ne koristi se dok se ponovo ne izgradi ili osveži',
    disabled: 'ne primenjuje se dok se ponovo ne uključi',
    'not-validated': 'postojeći redovi nisu provereni',
    stale: 'njegove tabele su se promenile od poslednjeg osvežavanja',
    running: 'izvršava se upravo sada',
    failed: 'poslednje izvršavanje nije uspelo',
    normal: 'nema šta da se prijavi',
  },
};
