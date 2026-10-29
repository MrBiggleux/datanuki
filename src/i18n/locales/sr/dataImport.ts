import type { Messages } from '../../index';

export const dataImport: Messages['dataImport'] = {
  menu: 'Uvezi podatke…',
  title: 'Uvoz podataka u {table}',
  choose: 'Izaberi datoteku…',
  none: 'Datoteka nije izabrana',
  sheet: 'List',
  delimiter: 'Razdvajač',
  encoding: 'Kodiranje',
  auto: 'Automatski',
  detected: 'Prepoznato: {value}',
  tab: 'Tabulator',
  semicolon: '(tačka-zarez)',
  header: 'Prvi red: nazivi kolona',
  emptyAsNull: 'Prazne ćelije: NULL',
  dayFirst: 'Datumi sa danom na početku (31/12/2026)',
  truncate: 'Isprazni tabelu pre uvoza',
  mapping: 'Kolone tabele ({mapped} / {total} popunjeno)',
  skip: '— (ne uvozi se)',
  preview: 'Pregled (prvih {count} redova od {total})',
  run: { one: 'Uvezi {count} red', other: 'Uvezi {count} redova' },
  done: { one: '{count} red uvezen', other: '{count} redova uvezeno' },
};
