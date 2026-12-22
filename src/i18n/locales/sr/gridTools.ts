import type { Messages } from '../..';

export const gridFilter: Messages['gridFilter'] = {
  menu: 'Filtriraj kolonu…',
  menuOf: 'Filtriraj kolonu „{column}”',
  remove: 'Ukloni filter',
  clear: 'Ukloni sve',
  count: 'Redova: {shown} od {total}',
  countRead: 'Redova: {shown} od {total} pročitanih',
  truncated: 'Nisu pročitani svi redovi rezultata: „Svi redovi” ih takođe uključuje u filter.',
  local: 'Nad pročitanim redovima',
  from: 'Od',
  to: 'Do',
  search: 'Pretraži vrednosti ({count})',
  emptyText: '(prazan tekst)',
  more: '… i još {count}: suzite pretragu',
  noValue: 'Nema vrednosti',
  noRows: 'Nijedan red ne odgovara filterima',
  ops: {
    '=': '=',
    '<>': '≠',
    '<': '<',
    '<=': '≤',
    '>': '>',
    '>=': '≥',
    contains: 'sadrži',
    'not-contains': 'ne sadrži',
    starts: 'počinje sa',
    between: 'između',
    in: 'među',
    'not-in': 'osim',
    empty: 'je prazno',
    'not-empty': 'nije prazno',
  },
};

export const gridLayout: Messages['gridLayout'] = {
  moveLeft: 'Pomeri ulevo',
  moveRight: 'Pomeri udesno',
  reset: 'Prvobitne širine i redosled',
  fit: 'Prevlačenje: širina; dvoklik: prilagodi sadržaju',
};

export const gridRecord: Messages['gridRecord'] = {
  first: 'Prvi red',
  previous: 'Prethodni red (←)',
  next: 'Sledeći red (→)',
  last: 'Poslednji red',
  row: 'Red',
  find: 'Pronađi polje',
  clear: 'Obriši',
  hideEmpty: 'Sakrij prazna polja',
  fields: 'Polja: {shown} od {total}',
  none: 'Nema reda za prikaz',
  back: 'Tabela',
};
