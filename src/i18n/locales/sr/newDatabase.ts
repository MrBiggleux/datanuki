import type { newDatabase as reference } from '../fr/newDatabase';

export const newDatabase: typeof reference = {
  menu: 'Nova baza…',
  menuHint:
    'Napravi SQLite ili DuckDB bazu u datoteci, ili bazu na već sačuvanom serveru PostgreSQL, SQL Server, MySQL ili MariaDB',
  title: 'Nova baza',
  kind: 'Vrsta baze',
  kinds: {
    sqlite: {
      title: 'SQLite',
      text: 'Datoteka na ovom računaru, za aplikaciju ili prototip. Može da se šifruje.',
    },
    duckdb: {
      title: 'DuckDB',
      text: 'Datoteka na ovom računaru, namenjena analizi velikih količina podataka.',
    },
    server: {
      title: 'Na serveru',
      text: 'PostgreSQL, SQL Server, MySQL ili MariaDB, preko sačuvane veze.',
    },
  },
  server: 'Server',
  serverHelp:
    'Baza se pravi nalogom ove veze, koji mora imati to pravo; nova veza koristi isti nalog.',
  serverChoose: 'Izaberite vezu…',
  noServer: 'Nema veze za PostgreSQL, SQL Server, MySQL ili MariaDB: prvo sačuvajte vezu servera.',
  refusals: {
    provider: 'nije podržano',
    'read-only': 'samo za čitanje',
    password: 'lozinka nije sačuvana',
  },
  name: 'Naziv baze',
  namePlaceholder: 'prodavnica',
  problems: {
    empty: 'Naziv je obavezan',
    long: 'Naziv je predugačak za ovu bazu',
    characters: 'Naziv sadrži nedozvoljen znak',
    system: 'To je naziv jedne od baza samog servera',
  },
  file: 'Datoteka',
  fileLater: 'Bira se pri pravljenju',
  filePick: 'Sačuvaj novu bazu',
  fileMobile: 'Datoteka se čuva u Datanukijevom folderu, na ovom uređaju.',
  encrypt: 'Šifruj bazu',
  encryptHint: 'SQLCipher; bez tajne fraze sadržaj je izgubljen',
  keyAgain: 'Tajna fraza, ponovo',
  keyMismatch: 'Dva unosa se razlikuju',
  labelPlaceholder: 'Kao baza',
  model: 'Zatim je modeluj uz AI',
  modelHint: 'Otvori list „Modeluj uz AI“: opišite šta baza treba da sadrži',
  create: 'Napravi bazu',
  created: 'Baza „{name}“ je napravljena',
  production: 'Napraviti bazu na „{name}“?',
  productionBody: 'Produkciona veza: baza „{database}“ biće napravljena na tom serveru.',
};
