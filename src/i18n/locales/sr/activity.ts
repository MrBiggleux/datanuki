import type { Messages } from '../../index';

export const activity: Messages['activity'] = {
  title: 'Aktivnost baza',
  connection: 'Veza',
  active: 'U toku',
  all: 'Sve',
  refresh: 'Osveži',
  noConnection: 'Otvorite vezu sa mrežnom bazom da biste videli njenu aktivnost.',
  failed: 'Aktivnost ove veze nije pročitana:',
  rights:
    'Potrebna prava: GRANT SELECT ON V_$SESSION, i V_$SQL za tekst upita, ili uloga SELECT_CATALOG_ROLE (Oracle), VIEW SERVER STATE (SQL Server), PROCESS (MySQL, MariaDB).',
  idle: 'Nema upita u toku.',
  limited:
    'Ovaj nalog nema pravo da čita listu sesija servera: samo administrator može da mu ga dodeli.',
  blocked: {
    one: '{count} sesija blokirana zaključavanjem',
    other: '{count} sesija blokirano zaključavanjima',
  },
  blocks: { one: 'blokira {count} sesiju', other: 'blokira {count} sesija' },
  blockedBy: 'blokira je {ids}',
  current: 'ova veza',
  wait: 'čeka',
  actions: 'Radnje',
  query: 'upit',
  openQuery: 'Otvori upit u listu',
  copyQuery: 'Kopiraj upit',
  cancel: 'Otkaži upit',
  end: 'Zatvori sesiju',
  endTitle: 'Zatvoriti sesiju #{id}?',
  endBody:
    'Server zaustavlja sesiju korisnika {user} ({program}): njena otvorena transakcija se poništava.',
  cancelled: 'Upit sesije #{id} otkazan',
  ended: 'Sesija #{id} zatvorena',
  chart: {
    title: 'Aktivne sesije',
    active: { one: '{count} aktivna', few: '{count} aktivne', other: '{count} aktivnih' },
    blocked: { one: '{count} blokirana', few: '{count} blokirane', other: '{count} blokiranih' },
    sessions: { one: '{count} otvorena', few: '{count} otvorene', other: '{count} otvorenih' },
    minutes: { one: '{count} min', other: '{count} min' },
    waiting:
      'Grafikon se popunjava pri svakom čitanju spiska, svakih {seconds} s, dok je ovaj panel otvoren.',
    families: {
      cpu: 'Procesor',
      io: 'Disk',
      commit: 'Potvrde',
      network: 'Mreža, klijent',
      other: 'Ostala čekanja',
      lock: 'Zaključavanja',
    },
  },
};
