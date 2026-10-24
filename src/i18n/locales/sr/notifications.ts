import type { Messages } from '../../index';

export const notifications: Messages['notifications'] = {
  title: 'Obaveštenja',
  openUnread: {
    one: '{count} nepročitano obaveštenje',
    few: '{count} nepročitana obaveštenja',
    other: '{count} nepročitanih obaveštenja',
  },
  all: 'Sva',
  errors: 'Greške',
  markRead: 'Označi sve kao pročitano',
  clear: 'Obriši istoriju',
  empty:
    'Još nema obaveštenja. Ovde će se prikazivati greške (naredbe, veze, datoteke) i završene operacije.',
  emptyErrors: 'Nema grešaka. Sve je u redu.',
  copy: 'Kopiraj poruku',
  copied: 'Poruka kopirana',
  remove: 'Ukloni',
  showDetail: 'Prikaži detalje',
  hideDetail: 'Sakrij detalje',
  repeated: { one: '{count} put', few: '{count} puta', other: '{count} puta' },
  unexpected: 'Neočekivana greška interfejsa',
  statementFailed: 'Naredba nije uspela na {name}',
  openSource: 'Idi na {name}',
  openLogs: 'Otvori fasciklu dnevnika',
  logsDemo: 'U demo režimu nema datoteka dnevnika (pogledajte konzolu pregledača).',
  logsTitle: 'Dnevnik aplikacije',
  logsDesc:
    'Greške Datanukija se upisuju i u datoteke (po 1 MB, čuva se 5 najnovijih), bez lozinki: korisno za razumevanje ili prijavu problema.',
};
