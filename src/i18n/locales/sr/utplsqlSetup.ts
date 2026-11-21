import type { Messages } from '../../index';

export const utplsqlSetup: Messages['utplsqlSetup'] = {
  title: 'Priprema utPLSQL testova',
  open: 'Pripremi testove…',
  openHint:
    'Instaliraj utPLSQL i napravi šemu testova namenjenu ovoj aplikaciji (potreban je administratorski nalog)',
  intro:
    'utPLSQL se instalira u svoju šemu ({owner}), a vaši paketi testova u posebnu šemu ({tests}) koja dobija prava nad objektima šeme {app}. Aplikacija nikad ne sadrži objekte testova: baza bez utPLSQL-a nema ništa nevažeće pri isporuci.',
  admin: 'Administratorski nalog',
  adminHint:
    'SYS AS SYSDBA (ili DBA nalog) iste pluggable baze, koristi se samo za ovu pripremu. Skripte se izvršavaju u kartici ovog naloga i prate se u njenoj konzoli.',
  adminNew: 'Nova SYS AS SYSDBA veza na ovaj server',
  adminPassword: 'Lozinka naloga SYS',
  adminPasswordOf: 'Lozinka naloga {user}',
  adminName: '{name} (SYS)',
  testsName: '{name} (testovi)',
  source: 'utPLSQL',
  download: 'Preuzmi',
  downloadHint:
    'Poslednja verzija objavljena na GitHub-u (utPLSQL.zip), proverena SHA-256 sumom. Preskače se ako je utPLSQL već instaliran u bazi.',
  local: 'Arhiva ili fascikla na ovom računaru',
  localHint:
    'Zatvoreno okruženje: utPLSQL.zip iz izdanja, ili njegova raspakovana fascikla (ona koja sadrži source/install_headless.sql).',
  pickZip: '.zip arhiva…',
  pickFolder: 'Fascikla…',
  noPath: 'Nije izabrana ni arhiva ni fascikla',
  owner: 'Šema utPLSQL-a',
  ownerHint:
    'Zvanična instalacija (install_headless.sql) bez DDL okidača, sa nasumičnom lozinkom; nalog se zatim zaključava (niko ne mora da se prijavljuje na njega).',
  tablespace: 'Tablespace',
  tablespaceHint: 'Isti kao za {app}',
  tests: 'Šema testova',
  testsSchema: 'Naziv',
  testsHint:
    'Pravi se ako ne postoji, inače joj se lozinka menja. Dobija pravo da pravi svoje pakete, i prava nad tabelama, pogledima, sekvencama, paketima, procedurama, funkcijama i tipovima šeme {app}.',
  password: 'Lozinka',
  generate: 'Generiši lozinku',
  synonyms: 'Sinonimi objekata šeme {app} u šemi testova (pozivaju se bez prefiksa)',
  saveConnection: 'Sačuvaj vezu šeme testova (lozinka u privesku ključeva)',
  start: 'Pripremi',
  edit: 'Izmeni',
  retry: 'Pokušaj ponovo',
  showConsole: 'Prikaži konzolu',
  openTests: 'Otvori vezu testova',
  steps: {
    connect: 'Administratorska veza',
    check: 'Stanje baze',
    source: 'Izvorni fajlovi utPLSQL-a',
    install: 'Instalacija utPLSQL-a',
    tests: 'Šema testova i prava',
    connection: 'Veza šeme testova',
  },
  notConnected: 'Povezivanje ovim nalogom nije uspelo',
  noDba: 'DBA_ pogledi nisu čitljivi: ovaj nalog nije administrator ({error})',
  alreadyInstalled: 'utPLSQL je već instaliran u {owner}',
  ready: 'Baza {container} je spremna',
  invalidObjects: {
    one: '{count} nevažeći objekat u {owner}: pogledajte konzolu',
    few: '{count} nevažeća objekta u {owner}: pogledajte konzolu',
    other: '{count} nevažećih objekata u {owner}: pogledajte konzolu',
  },
  seeConsole: 'Neuspeh: detalji su u konzoli administratorske kartice',
  testsCreated: 'Šema je napravljena, prava su dodeljena',
  testsUpdated: 'Postojeća šema: lozinka i prava su ažurirani',
  done: 'Baza je spremna za testove',
  doneHint:
    'Pravite pakete testova (--%suite, --%test) u {tests}: oni pozivaju objekte šeme {app} preko sinonima. Panel Testovi njene veze ih prikazuje i izvršava. Posle dodavanja objekata u {app}, ponovo pokrenite pomoćnika da biste im dodelili prava.',
  installHeader:
    'utPLSQL {version}: zvanična instalacija (install_headless.sql), bez DDL okidača.\nNjene argumente &1 (šema), &2 (nasumična lozinka) i &3 (tablespace) definiše Datanuki.',
  testsHeader:
    'Šema testova {tests}: paketi testova van šeme {app}, sa pravima nad njenim objektima.\nMože ponovo da se izvrši (lozinka se traži): ažurira prava posle dodavanja objekata u {app}.',
  objectFailed: '{object} nije podeljen: {error}',
  summary: 'Podeljeni objekti: {grants}; sinonimi: {synonyms}',
  problems: {
    root: 'Sesija je u korenskom kontejneru (CDB$ROOT): izaberite nalog povezan na pluggable bazu šeme {app}.',
    noApp: 'Šema {app} ne postoji u ovoj bazi: da li je administratorski nalog na pravom serveru?',
    ownerTaken: 'Šema {owner} već postoji bez utPLSQL-a: izaberite drugi naziv šeme za utPLSQL.',
    sameSchema: 'Šema testova mora da se razlikuje od šeme aplikacije.',
  },
  nameProblems: {
    empty: 'Naziv je obavezan',
    invalid: 'Slovo, zatim slova, cifre, _ $ # (bez navodnika)',
    tooLong: 'Najviše {limit} znakova',
  },
  passwordProblems: {
    empty: 'Lozinka je obavezna',
    quote: 'Bez navodnika i apostrofa',
    ampersand: 'Bez & (promenljive zamene)',
  },
};
