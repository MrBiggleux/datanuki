import type { Messages } from '../../index';

export const exports: Messages['exports'] = {
  title: 'Izvoz',
  menu: 'Izvezi…',
  pickTitle: 'Izvoz u datoteku',
  format: 'Format',
  formats: {
    xlsx: 'Excel (.xlsx)',
    csv: 'CSV',
    json: 'JSON (niz objekata)',
    parquet: 'Parquet (tipizovan, komprimovan)',
    sql: 'SQL (jedna INSERT naredba po redu)',
    markdown: 'Markdown (tabela)',
  },
  rows: 'Redovi',
  read: 'Pročitani redovi ({count})',
  all: 'Svi redovi',
  readHelp: 'Redovi koje je mreža već pročitala.',
  allHelp:
    'Upit se ponovo čita i upisuje kako stiže, bez ograničenja redova i bez prolaska kroz mrežu (Excel staje na 1.048.575 redova).',
  readOnlyHelp: 'Mreža je već pročitala sve redove rezultata.',
  header: 'Red zaglavlja sa imenima kolona',
  delimiter: 'Separator',
  delimiters: {
    semicolon: 'Tačka-zarez (;)',
    comma: 'Zarez (,)',
    tab: 'Tabulator',
  },
  null: 'NULL vrednost',
  nullEmpty: 'Prazno',
  table: 'Tabela za INSERT',
  tableHelp: 'Upisuje se kako jeste (sa šemom); imena kolona navedena prema bazi.',
  save: 'Izaberi .{extension} datoteku…',
  progress: {
    one: '{count} red upisan',
    few: '{count} reda upisana',
    other: '{count} redova upisano',
  },
  stop: 'Zaustavi',
  cancelled: 'Izvoz zaustavljen: započeta datoteka je obrisana',
  truncated: 'Dostignuto ograničenje Excela: datoteka staje na 1.048.575 redova',
};
