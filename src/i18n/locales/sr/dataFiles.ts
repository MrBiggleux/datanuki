import type { Messages } from '../../index';

export const dataFiles: Messages['dataFiles'] = {
  open: 'Otvori datoteku sa podacima…',
  openHint: 'CSV, JSON, Parquet ili Excel, upiti u SQL-u preko DuckDB-a',
  pickTitle: 'Otvori datoteke sa podacima',
  connectionName: 'Datoteke sa podacima',
  workbenchName: 'Lokalni podaci',
  workbenchOpen: 'Otvori radionicu „Lokalni podaci”',
  workbenchHint:
    'DuckDB baza sačuvana na ovom računaru: vaše datoteke, tabele i upiti od jedne sesije do druge',
  connectionFailed: 'Konekcija „Datoteke sa podacima“ ne može da se napravi',
  opened: {
    one: 'Otvorena je {count} datoteka',
    few: 'Otvorene su {count} datoteke',
    other: 'Otvoreno je {count} datoteka',
  },
  attachFailed: 'Datoteka „{name}“ ne može da se otvori',
  alreadyOpen: 'Već otvoreno u ovoj kartici',
  empty: 'Nijedan list u ovoj radnoj svesci nema podatke',
};
