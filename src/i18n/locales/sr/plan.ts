import type { Messages } from '../../index';

export const plan: Messages['plan'] = {
  empty: 'Pokrenite „Plan izvršavanja” ({keys}) nad upitom da biste videli kako ga baza izvršava.',
  loading: 'Izračunavanje plana…',
  estimated: 'Procenjeni plan',
  actual: 'Stvarni plan',
  analyze: 'Stvarni plan',
  analyzeHelp:
    'Izvršava upit (pa poništava njegove efekte) da bi izmerio stvarno vreme i broj redova.',
  columns: {
    operation: 'Operacija',
    object: 'Objekat',
    cost: 'Cena',
    rows: 'Proc. redova',
    actualRows: 'Stvarni redovi',
    time: 'Vreme',
    share: 'Udeo',
  },
  summary: {
    cost: 'Ukupna cena',
    planning: 'Planiranje',
    execution: 'Izvršavanje',
    nodes: { one: '{count} operacija', few: '{count} operacije', other: '{count} operacija' },
    issues: {
      one: '{count} upozorenje',
      few: '{count} upozorenja',
      other: '{count} upozorenja',
    },
    noIssue: 'Nema upozorenja',
  },
  warnings: {
    'full-scan': 'Potpuno skeniranje',
    hotspot: 'Usko grlo',
    misestimate: 'Procena ×{value}',
    spill: 'Prelivanje na disk',
    'non-selective': 'Nije selektivan ({value})',
  },
  advice: {
    'full-scan':
      '{object} se čita u celosti. Indeks na filtriranim ili spojenim kolonama izbegao bi ovo skeniranje.',
    hotspot: '{operation} čini {share} ukupnog vremena: ovde se odlučuje o performansama.',
    misestimate:
      'Stvarni broj redova znatno odstupa od procene (×{value}): statistiku za {object} možda treba osvežiti.',
    spill:
      '{operation} se preliva na disk: radna memorija nije dovoljna za ovo sortiranje ili heširanje.',
    'non-selective':
      'Upit nije selektivan: relativna cena {value}, iznad 1 Salesforce čita ceo {object}. Filtrirajte po indeksiranom polju (Id, Name, OwnerId, CreatedDate, SystemModstamp, reference, External ID ili jedinstveno polje) ili suzite opseg.',
  },
  loops: '× {count} izvršavanja',
  raw: 'Sirovi plan',
  copyRaw: 'Kopiraj sirovi plan',
  details: 'Detalji',
  estimatedOnly: 'Stvarni plan nije dostupan za ovu bazu: prikazani plan je procenjen.',
  chosen: 'Izabran',
  chosenHelp:
    'Plan koji je optimizator izabrao; sledeći su ostali razmatrani planovi, od najjeftinijeg do najskupljeg.',
};
