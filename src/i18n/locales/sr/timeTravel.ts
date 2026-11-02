import type { Messages } from '../../index';

export const timeTravel: Messages['timeTravel'] = {
  rowHistory: 'Istorija reda',
  historyTitle: 'Istorija reda · {table}',
  loading: 'Čitanje verzija reda…',
  from: 'Od',
  to: 'Do',
  before: 'ranije',
  now: 'sada',
  operations: { insert: 'Dodat', update: 'Izmenjen', delete: 'Obrisan' },
  noVersion: 'Za ovaj red nije pronađena nijedna verzija.',
  notVersioned:
    'Ova tabela ne čuva istoriju: imaju je samo temporalne (SQL Server) ili verzionisane (MariaDB) tabele.',
  failed: 'Istorija se ne može pročitati',
  failedHint:
    'Oracle: potrebno je pravo FLASHBACK nad tabelom (ili FLASHBACK ANY TABLE), a istorija seže samo onoliko koliko traje UNDO zadržavanje baze.',
  insert: 'Umetni upit',
  insertHint: 'Umeće upit u radni list, da se prilagodi ili izvrši.',
  pastMenu: 'Uporedi sa prošlošću…',
  pastTitle: 'Uporedi sa prošlošću',
  pastIntro:
    'Upit se ponovo čita onako kako bi odgovorio u tom trenutku, pa se poredi sa trenutnim rezultatom (A: prošlost, B: sada).',
  presets: {
    '15': 'Pre 15 min',
    '60': 'Pre 1 h',
    '240': 'Pre 4 h',
    '1440': 'Juče',
    custom: 'Datum…',
  },
  compare: 'Uporedi',
  limits: {
    oracle:
      'Oracle Flashback: istorija seže samo onoliko koliko traje UNDO zadržavanje (često nekoliko sati); potrebno je pravo FLASHBACK.',
    versioned: 'Istoriju čuvaju samo temporalne (SQL Server) ili verzionisane (MariaDB) tabele.',
  },
};
