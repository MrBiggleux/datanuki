import type { Messages } from '../../index';

export const multiRun: Messages['multiRun'] = {
  title: 'Izvrši na više baza',
  menu: 'Izvrši na više baza…',
  menuHint: 'Isti skript na svim bazama jedne fascikle, oznake ili izabranim jednu po jednu',
  homeHint:
    'Napišite skript i izvršite ga na bazama fascikle, oznake ili izabranim jednu po jednu (uz simulaciju)',
  manual: 'Izbor',
  manualPick: 'Izaberite baze…',
  manualCount: {
    one: 'Izabrana {count} baza',
    few: 'Izabrane {count} baze',
    other: 'Izabrano {count} baza',
  },
  manualSearch: 'Naziv, fascikla, oznaka, server…',
  manualAll: 'Označi sve',
  manualNone: 'Poništi sve',
  scriptPlaceholder: 'Ovde napišite skript koji se izvršava na svakoj bazi…',
  folder: 'Fascikla',
  tag: 'Oznaka',
  choose: 'Ciljne baze',
  noTarget: 'Nema sačuvanih konekcija: prvo dodajte konekcije ovih baza na početnoj strani.',
  empty: 'Ovde nema konekcija.',
  nothing: 'Nema šta da se izvrši: postavite kursor u naredbu ili izaberite skript.',
  bases: { one: '{count} baza', few: '{count} baze', other: '{count} baza' },
  statements: { one: '{count} naredba', few: '{count} naredbe', other: '{count} naredbi' },
  reads: 'Samo čitanje',
  writes: 'Menja baze',
  ignored: {
    one: '{count} SQL*Plus komanda zanemarena',
    few: '{count} SQL*Plus komande zanemarene',
    other: '{count} SQL*Plus komandi zanemareno',
  },
  calls: {
    one: '{count} pozvana skripta',
    few: '{count} pozvane skripte',
    other: '{count} pozvanih skripti',
  },
  callsHint:
    'Pozvane skripte (@, @@, START): čitaju se jednom pri pokretanju, njihove promenljive (&, DEFINE, ACCEPT) traže se jednom; svaka baza dobija iste naredbe.',
  files: {
    one: '{count} pročitana datoteka',
    few: '{count} pročitane datoteke',
    other: '{count} pročitanih datoteka',
  },
  preparing: 'Čitanje skripti…',
  prepare: {
    missing: '„@” bez putanje datoteke',
    relative:
      'Relativna putanja „{path}”: otvorite prozor iz radnog lista sačuvanog kao datoteka ili navedite punu putanju',
    depth: 'Više od {max} skripti koje pozivaju jedna drugu: da li skripta poziva samu sebe?',
    read: 'Nije moguće pročitati {path}',
  },
  intro:
    'Svaka baza se otvara u sopstvenoj sesiji, po {parallel} istovremeno, pa se zatvara. „Simuliraj” izvršava skript u transakciji koja se zatim poništava: vidite izmenjene redove a da se ništa ne menja. „Primeni” potvrđuje svaku bazu samo ako su sve njene naredbe uspele.',
  introRead:
    'Svaka baza se otvara u sopstvenoj sesiji, po {parallel} istovremeno, pa se zatvara. Skript samo čita: ništa se ne menja.',
  include: 'Uključi ovu bazu',
  production: {
    one: '{count} produkciona baza',
    few: '{count} produkcione baze',
    other: '{count} produkcionih baza',
  },
  simulate: 'Simuliraj',
  apply: 'Primeni…',
  run: 'Izvrši',
  stop: 'Zaustavi',
  copy: 'Kopiraj izveštaj',
  copied: 'Izveštaj je kopiran',
  simulated: 'Simulacija: ništa nije izmenjeno',
  applied: 'Primenjeno',
  confirmTitle: {
    one: 'Primeniti na {count} bazu?',
    few: 'Primeniti na {count} baze?',
    other: 'Primeniti na {count} baza?',
  },
  confirmSimulated: 'Simulacija je uspela na {done} baza; {failed} sa greškom.',
  confirmNoSimulation: 'Pre toga nije urađena simulacija.',
  confirmProduction: 'Produkcione baze: {names}.',
  confirmMessage:
    'Svaka baza se potvrđuje samo ako sve njene naredbe uspeju; baza sa greškom se poništava.',
  confirm: 'Primeni',
  done: {
    one: 'Primenjeno na {count} bazu',
    few: 'Primenjeno na {count} baze',
    other: 'Primenjeno na {count} baza',
  },
  doneWithErrors: 'Primenjeno na {done} baza, {failed} sa greškom',
  status: {
    waiting: 'Na čekanju',
    running: 'U toku…',
    done: 'Završeno',
    failed: 'Greška',
    skipped: 'Preskočena',
    cancelled: 'Zaustavljena',
  },
  skip: {
    'read-only': 'Samo čitanje',
    password: 'Nedostaje lozinka',
    salesforce: 'Salesforce: samo čitanje',
    'auto-commit': 'Simulacija nije moguća: baza sama potvrđuje DDL',
  },
  affected: {
    one: '{count} red izmenjen',
    few: '{count} reda izmenjena',
    other: '{count} redova izmenjeno',
  },
  rows: {
    one: '{count} red pročitan',
    few: '{count} reda pročitana',
    other: '{count} redova pročitano',
  },
  noEffect: 'Nijedan red nije izmenjen',
  failedAt: 'Naredba {index}: {error}',
  summary: {
    done: { one: '{count} završena', few: '{count} završene', other: '{count} završenih' },
    failed: { one: '{count} sa greškom', other: '{count} sa greškom' },
    skipped: { one: '{count} preskočena', few: '{count} preskočene', other: '{count} preskočenih' },
    running: { one: '{count} u toku', other: '{count} u toku' },
  },
  ai: {
    target: 'Za više baza',
    targetHint:
      'AI piše skript koji važi za sve izabrane baze, na osnovu strukture baze iz kartice; vi ga pregledate, pa ga izvršite na svima.',
    none: 'Samo ova baza',
    runOn: {
      one: 'Izvrši na {count} bazi…',
      few: 'Izvrši na {count} baze…',
      other: 'Izvrši na {count} baza…',
    },
  },
};
