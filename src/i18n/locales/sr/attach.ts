import type { Messages } from '../../index';

export const attach: Messages['attach'] = {
  button: 'Priključi bazu…',
  title: 'Priključi bazu',
  intro:
    'Priključena baza se u ovoj kartici samo čita, pored vaših datoteka: spojite PostgreSQL tabelu sa CSV-om, ili dve baze, u jednom upitu. Lozinka ostaje u privesku ključeva.',
  filter: 'Pretraži konekcije',
  none: 'Nema sačuvane PostgreSQL, MySQL, MariaDB, SQLite ili DuckDB konekcije',
  attach: 'Priključi',
  detach: 'Isključi',
  aliasHint: 'Ime baze u vašim upitima: alias.šema.tabela',
  attached: '„{name}” je priključena',
  attachedDetail: 'Njene tabele se čitaju kao {alias} (samo čitanje)',
  failed: '„{name}” ne može da se priključi',
  detachFailed: '„{alias}” ne može da se isključi',
  downloadTitle: 'Preuzeti DuckDB proširenje?',
  downloadMessage:
    'Da bi pročitao „{name}”, DuckDB-u treba proširenje „{extension}”, koje ne dolazi uz Datanuki. Biće preuzeto jednom sa extensions.duckdb.org, pa sačuvano na ovom računaru.',
  download: 'Preuzmi i priključi',
  refusals: {
    provider: 'Tip baze koji DuckDB ne čita',
    extension: 'Nije moguće na tabletu: DuckDB tamo nema ekstenzije',
    masked: 'Maskirani podaci: nikad se ne priključuje',
    encrypted: 'Šifrovan fajl: DuckDB ne ume da ga otvori',
    integrated: 'Integrisana autentifikacija nije podržana',
    memory: 'Baza u memoriji',
  },
};
