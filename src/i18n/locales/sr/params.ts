import type { Messages } from '../../index';

export const params: Messages['params'] = {
  title: 'Parametri upita',
  body: 'Vrednosti se čuvaju uz list (panel „Parametri”); izvršeni upit ih sadrži, kao da su otkucane.',
  run: 'Izvrši',
  type: 'Vrsta vrednosti',
  types: {
    text: 'Tekst',
    number: 'Broj',
    date: 'Datum',
    null: 'NULL',
    raw: 'SQL',
  },
  placeholders: {
    text: 'Vrednost',
    number: '42',
    date: '2026-10-28 14:05:00',
    raw: 'SQL izraz (SYSDATE, now()…)',
  },
  fromLog: 'Pročitaj vrednosti iz dnevnika',
  logPlaceholder:
    'Nalepite redove dnevnika koji daju vrednosti (EF Core, EF6, Hibernate, Spring, PostgreSQL ili „naziv = vrednost”)',
  logFound: {
    one: '{count} vrednost preuzeta',
    other: '{count} vrednosti preuzeto',
  },
  panel: 'Parametri',
  panelEmpty: 'Nema parametara u listu',
  panelHint:
    'Oznake :naziv, :1, @naziv, ? ili $1 u upitu (preuzetom iz dnevnika, na primer) zamenjuju se ovim vrednostima pri izvršavanju.',
  clear: 'Obriši vrednosti',
  choices: {
    fromForeign: 'Izaberite među redovima tabele {table} (strani ključ)',
    fromPrimary: 'Izaberite među redovima tabele {table} (primarni ključ)',
    foreign: 'strani ključ',
    primary: 'primarni ključ',
    labelColumn: 'Kolona prikazana pored ključa (čuva se za ovu tabelu)',
    noLabel: '(samo ključ)',
    search: 'Pretraži bazu…',
    none: 'Nema redova',
    more: 'Prvih {count} redova: kucajte da suzite pretragu',
  },
};
