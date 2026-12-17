import type { Messages } from '../../index';

export const checkup: Messages['checkup'] = {
  menu: 'Provera stanja…',
  title: 'Provera stanja šeme {schema}',
  sheetTitle: 'Provera {schema}',
  hint: 'Samo čitanje: provera ništa ne menja, svaka ispravka se otvara u listu radi pregleda.',
  reading: 'Čitanje strukture: {step}…',
  waiting: 'Čeka se veza…',
  allPassed: 'Provere nisu ništa pronašle u {schema}.',
  readFailed: 'Struktura nije čitljiva:',
  failed: 'Provera nije uspela:',
  passed: 'Nema nalaza.',
  noFindings: 'Nema nalaza',
  passedCount: 'Provere bez nalaza: {passed} od {total}',
  at: 'Pročitano u {time} za {elapsed} s',
  rerun: 'Pokreni ponovo',
  cancel: 'Zaustavi',
  cancelled: 'Provera je zaustavljena.',
  copy: 'Kopiraj kao Markdown',
  copied: 'Izveštaj je kopiran',
  export: 'Sačuvaj kao Markdown…',
  fileName: '{schema}-provera-stanja',
  exported: 'Izveštaj je sačuvan',
  openScript: 'Skripta',
  openScripts: 'Sve skripte',
  scriptNote: 'Ispravke koje predlaže provera stanja: pregledajte ih pre izvršavanja.',
  scriptTitle: 'Provera: {check}',
  ignore: 'Zanemari',
  ignoreTitle: 'Zanemari ovaj nalaz',
  ignoreReason: 'Razlog (nije obavezan), čuva se uz vezu',
  restore: 'Vrati',
  categories: { structure: 'Struktura' },
  severity: { critical: 'Kritično', warning: 'Upozorenje', info: 'Informacija' },
  counts: {
    critical: { one: '{count} kritičan', few: '{count} kritična', other: '{count} kritičnih' },
    warning: { one: '{count} upozorenje', few: '{count} upozorenja', other: '{count} upozorenja' },
    info: { one: '{count} informacija', few: '{count} informacije', other: '{count} informacija' },
  },
  ignored: {
    title: 'Zanemareni nalazi',
    count: {
      one: '{count} zanemaren nalaz',
      few: '{count} zanemarena nalaza',
      other: '{count} zanemarenih nalaza',
    },
  },
  checks: {
    fkWithoutIndex: {
      title: 'Strani ključevi bez indeksa',
      why: 'Bez indeksa na njegovim kolonama, svako brisanje ili izmena ključa u roditeljskoj tabeli prolazi kroz celu podređenu tabelu i može zaključati mnogo više nego što je potrebno (Oracle, SQL Server).',
      finding:
        'Ključ {key} tabele {table} ({columns}) ka {parent} nema indeks koji počinje njegovim kolonama.',
    },
    redundantIndex: {
      title: 'Suvišni indeksi',
      why: 'Indeks koji drugi već pokrivaju usporava svako pisanje i zauzima prostor bez koristi za čitanje. Pre brisanja proverite da ga nijedan upit ne imenuje (savet optimizatoru); na SQL Serveru uporedite i uključene kolone.',
      duplicate: 'Indeks {index} tabele {table} ({columns}) duplira indeks {other}.',
      prefix:
        'Indeks {index} tabele {table} ({columns}) je početak indeksa {other}, koji je dovoljan.',
      primaryKey:
        'Indeks {index} tabele {table} sadrži samo kolonu {other}, već indeksiranu primarnim ključem.',
    },
    noPrimaryKey: {
      title: 'Tabele bez primarnog ključa',
      why: 'Bez primarnog ključa red se ne može pouzdano odrediti: izmena u mreži, poređenje podataka, replikacija i ORM-ovi ga zahtevaju. Izbor ključa je odluka dizajna: skripta se ne predlaže.',
      finding: 'Tabela {table} nema primarni ključ.',
      withUnique:
        'Tabela {table} nema primarni ključ; jedinstveni indeks {index} ({columns}), na obaveznim kolonama, mogao bi ga zameniti.',
    },
  },
};
