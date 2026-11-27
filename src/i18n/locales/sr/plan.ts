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
    buffers: 'Čitanja',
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
    buffers: 'Čitanja',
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
  estimatedOnly:
    'Stvarni plan nije dostupan (baza ga ne pruža, naredba nije upit, ili nedostaju prava — Oracle: čitanje V$SESSION i V$SQL_PLAN_STATISTICS_ALL): prikazani plan je procenjen.',
  chosen: 'Izabran',
  chosenHelp:
    'Plan koji je optimizator izabrao; sledeći su ostali razmatrani planovi, od najjeftinijeg do najskupljeg.',
  buffersHint:
    'Blokovi pročitani iz memorije (logička čitanja) operacije i onih ispod nje; čitanja sa diska su u opisu.',
  buffersValue: '{hit} iz memorije, {read} sa diska',
  compare: {
    button: 'Uporedi',
    hint: 'Uporedi ovaj plan sa planom izračunatim ranije u ovom radnom listu',
    title: 'Poređenje planova',
    close: 'Zatvori poređenje',
    before: 'Pre:',
    after: 'Posle:',
    otherSql: 'Različiti upiti',
    verdict: { better: 'Brže', worse: 'Sporije', same: 'Jednako' },
    costOnly:
      'Bez stvarnog plana sa obe strane, poređenje se oslanja na procenjeni trošak, samo okvirno.',
    scansOnly:
      'Bez poznatog vremena i troška, poređenje se oslanja na operacije: manje ili više potpunih skeniranja.',
    operations: 'Operacije koje se menjaju',
    noChange: 'Iste operacije, bez značajne razlike.',
    status: { added: 'Nova', removed: 'Nestala', changed: 'Promenjena', same: 'Ista' },
    metrics: {
      execution: 'Vreme',
      cost: 'Trošak',
      rows: 'Redovi',
      hit: 'Čitanja iz memorije',
      read: 'Čitanja sa diska',
      fullScans: 'Potpuna skeniranja',
      warnings: 'Upozorenja',
      nodes: 'Operacije',
    },
  },
  indexes: {
    title: 'Predloženi indeksi:',
    database: 'Nedostajući indeks koji prijavljuje baza',
    filter: 'Izveden iz filtera potpunog skeniranja: proveriti (selektivnost, postojeći indeksi)',
    open: 'Skripta indeksa',
    openHint: 'Otvori CREATE INDEX naredbe u radnom listu, da ih pregledate pre izvršavanja',
    sheetTitle: 'Predloženi indeksi',
    scriptNote:
      'Indeksi koje predlaže plan izvršavanja: proverite selektivnost i postojeće indekse pre kreiranja.',
  },
};
