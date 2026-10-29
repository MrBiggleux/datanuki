import type { Messages } from '../../index';

export const resultCompare: Messages['resultCompare'] = {
  title: 'Poređenje dva rezultata',
  menu: 'Uporedi',
  retain: 'Zadrži ovaj rezultat (A)',
  retainedHint:
    'Rezultat je zadržan: izvršite drugi upit, ili isti posle izmene, pa „Uporedi sa A”.',
  compareWith: 'Uporedi sa A: {sql}',
  forget: 'Zaboravi zadržani rezultat',
  retainedBadge: 'A zadržan',
  swap: 'Zameni A i B',
  key: 'Ključ:',
  wholeRow: 'nijedan: porede se celi redovi',
  rowsA: 'Redovi u A',
  rowsB: 'Redovi u B',
  onlyA: 'Samo u A',
  onlyB: 'Samo u B',
  byKey: 'Redovi upareni po {columns}',
  byRow: 'Porede se celi redovi: izmenjen red se računa kao uklonjen i dodat',
  columnsOnlyA: 'Kolone samo u A, zanemarene: {columns}',
  columnsOnlyB: 'Kolone samo u B, zanemarene: {columns}',
  noCommon: 'Dva rezultata nemaju zajedničku kolonu',
  identical: 'Dva rezultata su ista.',
  partial: 'delimično pročitan (ograničenje redova)',
};
