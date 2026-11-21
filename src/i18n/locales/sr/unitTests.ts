import type { Messages } from '../../index';

export const unitTests: Messages['unitTests'] = {
  panel: 'Testovi',
  oracleOnly: 'utPLSQL testovi su za Oracle',
  oracleOnlyHint: 'Otvorite Oracle vezu u kojoj je instaliran utPLSQL (v3 ili v2).',
  notInstalled: 'utPLSQL nije instaliran u ovoj bazi',
  notInstalledHint:
    'Nijedan objekat utPLSQL-a nije vidljiv nalogu {account}{where} (v3: paketi UT i UT_RUNNER; v2: paket UTPLSQL). Instalira se jednom po bazi, kao SYSDBA u kontejneru ove šeme (install_headless.sql); pokretanje i prikaz testova zatim ne traže posebna prava.',
  noAccess: 'utPLSQL je instaliran, ali ovaj nalog nema pristup',
  noAccessHint:
    'Sinonim ka utPLSQL-u je vidljiv, ali ne i njegovi paketi: nalogu {account}{where} nedostaje pravo EXECUTE nad njima (install_headless.sql ga dodeljuje PUBLIC-u). Veza kao SYS nije potrebna.',
  inContainer: ' u kontejneru {container}',
  sqlDeveloper:
    'Tabele UT_TEST, UT_TEST_IMPL… u šemi {schema} su repozitorijum jediničnih testova SQL Developera, drugog alata: Datanuki pokreće utPLSQL testove (pakete označene sa --%suite).',
  tooOld:
    'utPLSQL 3.0: ova verzija nema izveštaj u realnom vremenu (ut_realtime_reporter) iz kojeg Datanuki čita rezultate; pređite na utPLSQL 3.1 ili noviji.',
  empty: 'Nema skupova testova u {schema}',
  emptyHint:
    'Skup testova je anotirani paket: --%suite u specifikaciji, --%test ispred svake test procedure.',
  loading: 'Čitanje skupova…',
  loadFailed: 'Skupovi se ne mogu pročitati',
  runAll: 'Izvrši sve testove šeme',
  run: 'Izvrši',
  runFailed: 'Testovi se ne mogu izvršiti',
  cancel: 'Zaustavi izvršavanje',
  refresh: 'Ponovo pročitaj skupove',
  open: 'Otvori kôd',
  version: 'utPLSQL {version} · {schema}',
  running: 'Izvršavanje testova…',
  noSuite: 'Nema utPLSQL skupa za {name} (ni paket, ni TEST_{name}…)',
  runPackage: 'Izvrši njegove testove (utPLSQL)',
  runPackageHint: 'Izvrši utPLSQL testove ovog paketa (paket ako je skup, inače TEST_…)',
  rerunFailed: 'Ponovo pokreni neuspešne',
  export: 'Izvezi kao JUnit XML',
  exported: 'JUnit izveštaj sačuvan',
  tag: 'Oznaka',
  tagHint: 'Samo testovi ove oznake (--%tags); prazno: svi',
  tagAll: 'Sve oznake',
  never: 'Još nije izvršen',
  statuses: {
    success: 'Uspešan',
    failure: 'Neuspešan',
    error: 'Sa greškom',
    disabled: 'Isključen',
  },
  counts: {
    success: { one: '{count} uspešan', few: '{count} uspešna', other: '{count} uspešnih' },
    failure: { one: '{count} neuspešan', few: '{count} neuspešna', other: '{count} neuspešnih' },
    error: { one: '{count} sa greškom', few: '{count} sa greškom', other: '{count} sa greškom' },
    disabled: { one: '{count} isključen', few: '{count} isključena', other: '{count} isključenih' },
  },
  seconds: '{value} s',
  details: {
    expectations: 'Neispunjena očekivanja',
    errorStack: 'Stek greške',
    serverOutput: 'Izlaz (DBMS_OUTPUT)',
    warnings: 'Upozorenja',
    disabledReason: 'Isključen: {reason}',
    passed: 'Sva očekivanja su ispunjena.',
    choose: 'Izaberite test da vidite detalje; dvoklik otvara njegov kôd.',
  },
};
