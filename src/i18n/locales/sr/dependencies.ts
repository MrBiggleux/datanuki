import type { Messages } from '../../index';

export const dependencies: Messages['dependencies'] = {
  menu: 'Zavisnosti…',
  drop: 'Obriši…',
  title: 'Zavisnosti objekta {name}',
  dropTitle: 'Brisanje objekta {name}',
  back: 'Nazad na {name}',
  open: 'Otvori kod',
  uses: 'Koristi',
  usedBy: 'Koriste ga',
  usesHint: 'Objekti koji su potrebni objektu {name}',
  usedByHint: 'Objekti na koje utiče izmena ili brisanje objekta {name}',
  none: 'Nema',
  loading: 'Čitanje zavisnosti…',
  failed: 'Zavisnosti nisu pročitane:',
  recenter: 'Klik: postavi ovaj objekat u centar',
  more: {
    one: 'Još {count} objekat u listama ispod',
    few: 'Još {count} objekta u listama ispod',
    other: 'Još {count} objekata u listama ispod',
  },
  textual:
    'Zavisnosti pronađene u tekstu koda: isto ime upotrebljeno drugde (kolona, alias) može da se pojavi.',
  via: {
    'foreign-key': 'strani ključ',
    code: 'kod',
    trigger: 'okidač',
    default: 'podrazumevana vrednost',
    constraint: 'ograničenje',
    synonym: 'sinonim',
    other: 'veza',
  },
  dropFor: 'Obriši {name}…',
  dropRun: 'Obriši',
  cascade: 'Obriši i objekte koji zavise od njega (CASCADE)',
  dropKeys: {
    one: 'Strani ključ {count} tabele koja je referencira briše se prvi.',
    few: 'Strani ključevi {count} tabele koje je referenciraju brišu se prvi.',
    other: 'Strani ključevi {count} tabela koje je referenciraju brišu se prvi.',
  },
  dropTriggers: {
    one: '{count} okidač se briše sa tabelom.',
    few: '{count} okidača se brišu sa tabelom.',
    other: '{count} okidača se briše sa tabelom.',
  },
  dropBroken: {
    one: '{count} objekat koristi {name}: postaće nevažeći ili će baza odbiti brisanje ({names}).',
    few: '{count} objekta koriste {name}: postaće nevažeći ili će baza odbiti brisanje ({names}).',
    other:
      '{count} objekata koristi {name}: postaće nevažeći ili će baza odbiti brisanje ({names}).',
  },
  dropCascade: {
    one: '{count} objekat koji koristi {name} briše se zajedno sa njim ({names}).',
    few: '{count} objekta koji koriste {name} brišu se zajedno sa njim ({names}).',
    other: '{count} objekata koji koriste {name} briše se zajedno sa njim ({names}).',
  },
  dropClean: 'Nijedan poznat objekat ne koristi {name}.',
  dropped: '{name} je obrisan',
  dropFailed: 'Brisanje je odbijeno',
  diagramBroken: {
    one: '{count} pogled ili rutina koristi ove tabele i postaće nevažeći: {names}.',
    few: '{count} pogleda ili rutine koriste ove tabele i postaće nevažeći: {names}.',
    other: '{count} pogleda ili rutina koristi ove tabele i postaće nevažeći: {names}.',
  },
};
