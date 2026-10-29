import type { Messages } from '../../index';

export const invalid: Messages['invalid'] = {
  menu: 'Neispravni objekti…',
  recompile: 'Ponovo kompajliraj',
  title: 'Neispravni objekti šeme {schema}',
  loading: 'Čitanje neispravnih objekata…',
  failed: 'Neispravni objekti nisu pročitani:',
  none: 'Nema neispravnih objekata u šemi {schema}',
  noneHint: 'Svi paketi, pogledi, procedure i okidači su kompajlirani.',
  refresh: 'Osveži',
  recompileAll: 'Kompajliraj sve',
  open: 'Otvori kod',
  errors: { one: '{count} greška', other: '{count} grešaka' },
  noErrors: 'Neispravan bez grešaka: ponovo ga kompajlirajte (promenio se objekat od kog zavisi).',
  warning: 'upozorenje',
  compiling: 'Kompajliranje…',
  progress: 'Prolaz {pass}: {name}',
  fixed: { one: '{count} objekat kompajliran', other: '{count} objekata kompajlirano' },
  remaining: {
    one: '{count} objekat je i dalje neispravan',
    other: '{count} objekata je i dalje neispravno',
  },
  valid: '{name} kompajliran',
  stillInvalid: '{name} je i dalje neispravan',
  hint: 'Kompajlirano na posebnoj vezi: transakcija lista se ne potvrđuje.',
};
