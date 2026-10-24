import type { Messages } from '../../index';

export const home: Messages['home'] = {
  title: 'Veze',
  subtitle:
    'Vaše SQL Server, PostgreSQL, Oracle, MySQL, MariaDB, SQLite i DuckDB baze, na jedan klik.',
  new: 'Nova veza',
  openFile: 'Otvori fajl',
  search: 'Filtriraj veze…',
  noFolder: 'Ostale veze',
  empty: 'Nema veza',
  emptyBody: 'Dodajte prvu vezu da biste pregledali bazu i pisali upite.',
  noMatch: 'Nijedna veza ne odgovara pojmu „{query}”.',
  open: 'Otvori',
  duplicate: 'Dupliraj',
  copyName: '{name} (kopija)',
  lastUsed: 'Korišćena {when}',
  never: 'Nikad otvorena',
  confirmDelete: 'Obrisati vezu?',
  confirmDeleteBody:
    '„{name}”, njena lozinka i sačuvani radni listovi biće obrisani. Radni listovi otvoreni na ovoj vezi biće zatvoreni.',
  deleted: 'Veza obrisana',
  tips: {
    title: 'Prečice',
    run: 'izvrši naredbu pod kursorom',
    script: 'izvrši celu skriptu',
    explain: 'plan izvršavanja',
    complete: 'automatsko dovršavanje',
    open: 'otvori .sql fajl',
  },
  ago: {
    now: 'upravo sada',
    minutes: { one: 'pre {count} minut', few: 'pre {count} minuta', other: 'pre {count} minuta' },
    hours: { one: 'pre {count} sat', few: 'pre {count} sata', other: 'pre {count} sati' },
    days: { one: 'pre {count} dan', few: 'pre {count} dana', other: 'pre {count} dana' },
  },
};
