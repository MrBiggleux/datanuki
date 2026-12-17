import type { Messages } from '../../index';

/** AI pomoć: podešavanja (dobavljač, model, ključ), pisanje upita, objašnjenja. */
export const assist: Messages['assist'] = {
  intro:
    'Datanuki može da napiše upit prema vašem zahtevu, objasni grešku, upit ili plan izvršavanja i pomogne u optimizaciji upita, uz model po vašem izboru. Ništa se ne šalje dok to ne zatražite, i to samo struktura šeme (tabele, kolone, ključevi, indeksi), SQL i greška ili plan; nikada podaci iz vaših baza, osim uzorka koji odlučite da priložite (ispod).',
  enabled: 'AI funkcije',
  enabledDesc:
    'Pisanje upita, objašnjenja i smernice za optimizaciju. Kada su isključene, ništa vezano za AI se ne prikazuje u Datanukiju i ništa se ne šalje (podrazumevano podešavanje).',
  policyOff: 'AI funkcije je na ovom računaru isključio administrator (promenljiva DATANUKI_AI).',
  policyLocal:
    'Na ovom računaru dozvoljen je samo lokalni model (promenljiva DATANUKI_AI): ništa ne napušta računar.',
  policyNoData:
    'Na ovom računaru podaci se nikada ne šalju AI (promenljiva DATANUKI_AI): samo struktura šeme, bez uzorka.',
  provider: 'Dobavljač',
  providerDesc: 'Dobavljač dobija samo ono što tražite da obradi.',
  providers: {
    anthropic: 'Claude',
    openai: 'ChatGPT',
    gemini: 'Gemini',
    copilot: 'GitHub Copilot',
    local: 'Lokalni model',
    compatible: 'Kompatibilno sa OpenAI',
  },
  providerHints: {
    anthropic: 'Anthropic, API ključ',
    openai: 'OpenAI, API ključ',
    gemini: 'Google, API ključ',
    copilot: 'Vaša pretplata, preko CLI-ja',
    local: 'LM Studio, Ollama…',
    compatible: 'Vaša pristupna tačka i njen ključ',
  },
  model: 'Model',
  modelDesc:
    'Cena po milion tokena (ulaz / izlaz), koju dobavljač naplaćuje sa vašeg naloga. Jedan zahtev koristi nekoliko hiljada (više za veliku šemu).',
  modelHints: {
    fast: 'Najbrži i najjeftiniji',
    balanced: 'Brz i precizniji',
    capable: 'Najsposobniji',
  },
  key: 'API ključ',
  keyDesc: 'Čuva se u sistemskom privesku, nikada u fajlu.',
  keyNotes: {
    anthropic: 'Ključ Claude API-ja, napravljen u Anthropic konzoli i naplaćuje se po upotrebi.',
    openai: 'Ključ OpenAI API-ja, naplaćuje se po upotrebi: ChatGPT pretplata ga ne daje.',
    gemini:
      'Ključ Gemini API-ja, napravljen u Google AI Studiju. Početne cene: Google ih podiže krajem 2026. (Flash i Argon).',
  },
  keySaved: 'Ključ je sačuvan u privesku',
  createKey: 'Napravi ključ',
  save: 'Sačuvaj',
  verify: 'Proveri',
  remove: 'Obriši ključ',
  verified: 'Ključ je ispravan',
  saved: 'Ključ je sačuvan',
  removed: 'Ključ je obrisan',
  checkFailed: 'Ključ nije proveren',
  saveFailed: 'Ključ nije mogao da se sačuva',
  local: {
    server: 'Server',
    serverDesc:
      'Program koji pokreće model na vašem računaru. Pokrenite njegov lokalni server (LM Studio: kartica Developer › Start Server; Ollama: pokreće se sa aplikacijom).',
    custom: 'Drugi (unesite adresu)',
    url: 'Adresa API-ja',
    checking: 'Povezivanje sa serverom…',
    reachable: {
      one: 'Server je dostupan: {count} model',
      few: 'Server je dostupan: {count} modela',
      other: 'Server je dostupan: {count} modela',
    },
    connected: {
      one: 'Lokalni server je dostupan: {count} model',
      few: 'Lokalni server je dostupan: {count} modela',
      other: 'Lokalni server je dostupan: {count} modela',
    },
    test: 'Testiraj',
    download: 'Preuzmi {name}',
    modelDesc: 'Model preuzet na serveru, izaberite ga sa liste ili ga unesite.',
    modelPlaceholder: 'Izaberite model',
    noModels:
      'Na ovom serveru nema modela: preuzmite jedan (na primer Qwen3 ili Gemma 3), zatim kliknite „Testiraj”.',
    unknownModel:
      'Server ne nudi ovaj model: izaberite jedan sa liste (ili ga učitajte na serveru).',
    note: 'Ništa ne napušta vaš računar i ključ nije potreban. Lokalni model je sporiji i manje precizan od modela na mreži: Datanuki mu šalje manje konteksta, a preporučuje se kontekstni prozor od najmanje 8.000 tokena (podešavanje servera).',
  },
  compatible: {
    urlDesc:
      '„Chat Completions” pristupna tačka kompatibilna sa OpenAI (Azure OpenAI, Mistral, OpenRouter, poslovni prolaz…), sa vašim ličnim ključem.',
    examples: 'Primeri: {list}',
    modelDesc:
      'Naziv modela kod ovog dobavljača; „Testiraj” navodi one koje nudi (i proverava ključ).',
    note: 'Zahtev odlazi na ovu adresu sa vašim ključem, sačuvanim u sistemskom privesku. Cene i čuvanje podataka su kao kod ovog dobavljača.',
  },
  copilot: {
    cli: 'GitHub Copilot CLI',
    detecting: 'Traženje CLI-ja…',
    installed: 'Instalirana je verzija {version}: Datanuki je pokreće za svaki zahtev.',
    missing: 'Nije pronađen: instalirajte ga, zatim kliknite „Potraži”.',
    install: 'Instaliraj',
    detect: 'Potraži',
    login: 'Prijava',
    loginDesc:
      'Sa vašim GitHub nalogom i njegovom Copilot pretplatom (ličnom ili poslovnom): Datanuki ne vidi nijedan token. Odgovara i GitHub CLI (gh) sesija.',
    loginButton: 'Prijavi se',
    switchAccount: 'Promeni nalog',
    connected: 'Prijavljena',
    disconnected: 'Nije prijavljena',
    notConnected: 'Prijava nije pronađena.',
    viaLogin:
      'Prijavljena na GitHub kao @{login} (copilot login); ako je token istekao, Datanuki će vam reći pri prvom zahtevu.',
    viaConfig: 'Prijavljena na GitHub (token u konfiguraciji Copilot CLI-ja).',
    viaGh: 'Prijavljena preko sesije GitHub CLI-ja (gh) kao @{login}.',
    viaEnv:
      'Identifikovana promenljivom okruženja {variable}, koja ima prednost nad prijavljenim nalogom.',
    loggingIn: 'Čeka se odobrenje na GitHub-u…',
    codeHint:
      'Unesite ovaj kôd na stranici GitHub-a otvorenoj u pregledaču (već je kopiran), zatim odobrite pristup.',
    copyCode: 'Kopiraj kôd',
    codeCopied: 'Kôd kopiran',
    openGithub: 'Otvori stranicu GitHub-a',
    loggedIn: 'GitHub Copilot CLI je prijavljen',
    loginFailed: 'Prijava nije uspela: pokrenite „copilot login” u terminalu',
    modelDesc:
      '„auto” prepušta izbor Copilotu; inače, model vaše pretplate (komanda /model u CLI-ju ih navodi).',
    note: 'Svaki zahtev se računa u potrošnju vaše Copilot pretplate. Model nema pristup nijednom alatu: ništa ne čita niti menja na vašem računaru.',
  },
  write: {
    generate: 'Napiši',
    stop: 'Zaustavi',
    close: 'Zatvori AI pomoć',
    writing: 'Pisanje u toku…',
    setup: 'AI pomoć još nije podešena (dobavljač i API ključ).',
    openSettings: 'Otvori Podešavanja › AI',
  },
  sql: {
    open: 'Napiši uz AI',
    title: 'Šta upit treba da radi?',
    titleEdit: 'Šta promeniti u naredbi?',
    placeholder: 'Npr.: 10 kupaca koji su ove godine najviše naručili, sa njihovim gradom',
    placeholderEdit: 'Npr.: dodaj naziv sektora i sortiraj po plati opadajuće',
    modeNew: 'Novi upit',
    modeEdit: 'Izmeni naredbu',
    modeSelection: 'Izmeni izbor',
    desc: 'Struktura šeme (tabele, kolone, ključevi), naredba za izmenu i vaš zahtev šalju se izabranom modelu, nikada podaci. Predlog stiže u editor: proverite ga pre izvršavanja.',
    descSamples:
      'Struktura šeme, uzorak pomenutih tabela (osetljive kolone su skrivene), naredba za izmenu i vaš zahtev šalju se izabranom modelu. Predlog stiže u editor: proverite ga pre izvršavanja.',
    proposed: 'Upit koji je predložio AI: proverite ga pre izvršavanja.',
    undo: 'Vrati prethodni tekst',
    failed: 'Pisanje upita nije uspelo',
  },
  actions: {
    menu: 'AI pomoć',
    write: 'Napiši SQL…',
    explainQuery: 'Objasni upit',
    optimize: 'Pomozi u optimizaciji upita',
    explainPlan: 'Objasni plan',
    explainError: 'Objasni grešku',
    chat: 'Razgovaraj sa AI…',
    noStatement: 'Postavite kursor na naredbu ili je izaberite.',
  },
  structureFailed: 'Struktura šeme {schema} nije pročitana: AI ne poznaje vaše tabele',
  noStructure:
    'Nema tabela u šemi {schema}: izaberite šemu svojih objekata na traci sa alatkama da bi ih AI poznavao',
  panel: {
    title: 'AI asistent',
    indexing: 'Čitanje strukture šeme {schema}…',
    indexed: '{schema}: {tables} tabela i pogleda, {relations} stranih ključeva poznato AI-ju',
    indexFailed: 'Struktura šeme {schema} nije pročitana: ponovo pri sledećem zahtevu',
    indexHint:
      'Tabele, kolone, ključevi i indeksi čitaju se u pozadini za zahteve AI-ju (nikad podaci)',
    reindex: 'Ponovo pročitaj strukturu',
    empty: 'Odgovori AI-ja (greške, upiti, planovi, optimizacije) pojaviće se ovde.',
    emptyHint: 'Meni AI pomoć na traci alatki ili dugmad panela Rezultati i Plan.',
    kinds: {
      'explain-error': 'Objašnjena greška',
      'explain-query': 'Objašnjen upit',
      'explain-plan': 'Objašnjen plan',
      optimize: 'Smernice za optimizaciju',
      chat: 'Pitanje',
      'explain-finding': 'Objašnjen nalaz',
      'checkup-summary': 'Plan akcija provere',
    },
    sheetTitle: 'Predlog AI-ja',
    views: { sheet: 'Ovaj list', chat: 'Razgovor', history: 'Istorija' },
    historyFilter: 'Filtriraj istoriju…',
    historyEmpty: 'Nema sačuvanih odgovora za ovu konekciju',
    historyHint:
      'Odgovori veštačke inteligencije sačuvani za ovu konekciju (najviše 300), da se ponovo pročitaju bez novog pitanja.',
    clearHistory: 'Obriši istoriju konekcije',
    confirmClearHistory: 'Obrisati istoriju asistenta?',
    confirmClearHistoryBody: {
      one: '{count} sačuvan odgovor za ovu konekciju biće obrisan.',
      few: '{count} sačuvana odgovora za ovu konekciju biće obrisana.',
      other: '{count} sačuvanih odgovora za ovu konekciju biće obrisano.',
    },
    today: 'Danas',
    yesterday: 'Juče',
    expand: 'Raširi odgovor',
    collapse: 'Skupi odgovor',
    writing: 'Model piše odgovor…',
    stop: 'Zaustavi',
    again: 'Pitaj ponovo',
    remove: 'Ukloni ovaj odgovor',
    clear: 'Obriši odgovore',
    insert: 'Ubaci u editor',
    replace: 'Zameni naredbu',
    copy: 'Kopiraj',
    copied: 'SQL',
    replaced: 'Naredba je zamenjena: proverite je pre izvršavanja.',
    notFound: 'Naredba nije pronađena u editoru: SQL je ubačen na mestu kursora.',
    note: 'SQL, greška ili plan i struktura šeme šalju se izabranom modelu, nikada podaci. Njegove odgovore treba proveriti.',
    failed: 'Zahtev AI-ju nije uspeo',
    cancelled: 'Odgovor je prekinut.',
  },
  chat: {
    placeholder:
      'Postavite pitanje o bazama podataka: greška viđena u aplikaciji, upit, izbor dizajna…',
    send: 'Pošalji',
    sendHint: 'Enter šalje, Shift+Enter prelazi u novi red',
    attach: 'Priloži naredbu pod kursorom',
    attached: 'Priložena naredba',
    newThread: 'Novi razgovor',
    newThreadHint: 'Počni iznova: AI zaboravlja prethodne razmene (razgovor ostaje na listi)',
    empty: 'Razgovarajte sa AI o svojim bazama',
    emptyHint:
      'Poznaje strukturu šeme {schema} (tabele, kolone, ključeve, indekse), nikada podatke. Nalepite tačnu poruku o grešci za precizan odgovor.',
    examples: {
      appError:
        'Moja aplikacija dobija „Violation of PRIMARY KEY constraint” pri unosu porudžbine: odakle to može da dolazi?',
      timeout: 'Šta da proverim kada aplikacija dobija prekoračenja vremena ka ovoj bazi?',
      design: 'Kako da čuvam istoriju promena cena proizvoda?',
    },
    note: 'Vaše pitanje, razmene u razgovoru, priložena naredba i struktura šeme šalju se izabranom modelu, nikada podaci. Proverite njegove odgovore.',
    you: 'Vi',
    emptyHintSamples:
      'Poznaje strukturu šeme {schema} (tabele, kolone, ključevi, indeksi) i, kada je uzorak označen, nekoliko redova pomenutih tabela. Nalepite tačnu poruku o grešci za precizan odgovor.',
    noteSamples:
      'Vaše pitanje, razmene u razgovoru, priložena naredba, struktura šeme i uzorak pomenutih tabela (osetljive kolone su skrivene) šalju se izabranom modelu. Proverite njegove odgovore.',
    threads: 'Razgovori',
    threadsHint:
      'Razgovori sačuvani za ovu konekciju: ponovo otvorite neki da ga pročitate ili nastavite',
    threadsFilter: 'Pretraži razgovore…',
    noThreads: 'Nema sačuvanih razgovora',
    noThreadsHint: 'Vaši razgovori sa AI se čuvaju ovde, za ovu konekciju.',
    exchanges: { one: '{count} razmena', few: '{count} razmene', other: '{count} razmena' },
    resume: 'Ponovo otvori razgovor',
    removeThread: 'Obriši razgovor',
    confirmRemoveThread: 'Obrisati razgovor?',
    confirmRemoveThreadBody: {
      one: '„{title}” i njegova razmena biće obrisani.',
      few: '„{title}” i njegove {count} razmene biće obrisani.',
      other: '„{title}” i njegovih {count} razmena biće obrisani.',
    },
    sampled: {
      one: 'Priložen uzorak {count} tabele',
      few: 'Priložen uzorak {count} tabele',
      other: 'Priložen uzorak {count} tabela',
    },
  },
  design: {
    pickButton: 'Izaberi uz AI',
    pickTitle: 'Izaberi uz AI',
    pickPlaceholder:
      'Opišite model: „porudžbine, njihovi kupci i proizvodi”, „plate bez istorije”…',
    pickDiagramPlaceholder:
      'Opišite dijagram: „porudžbine i njihovi kupci”, „sve što se tiče zaposlenih”…',
    pickDesc:
      'AI štiklira korisne objekte (i vezne tabele) na osnovu strukture šeme; proverite izbor pre nego što nastavite.',
    pick: 'Izaberi',
    picking: 'Model bira objekte…',
    picked: {
      one: '{count} objekat je štikliran.',
      few: '{count} objekta su štiklirana.',
      other: '{count} objekata je štiklirano.',
    },
    unknown: 'Nisu među ponuđenim objektima: {names}.',
    unreadable: 'Odgovor modela nije čitljiv izbor: preformulišite zahtev.',
    pickFailed: 'AI nije mogao da izabere',
    review: 'Pregledaj model',
    reviewHint:
      'AI pregleda konceptualni model (nazive, ključeve, navigacije, tipove) i, posle „Analiziraj”, njegovo odstupanje od baze.',
    explainChanges: 'Objasni promene',
    improve: 'Poboljšaj uz AI',
    improveHint:
      'AI predlaže izmene modela (preimenovanja, tokeni konkurentnosti): svaku odobravate ili odbijate pre čuvanja.',
    improveTitle: 'Izmene modela koje predlaže AI',
    improvePlaceholder:
      'Šta AI treba da poboljša (neobavezno): „C# nazivi u PascalCase”, „jasni nazivi navigacija”, „nazivi na srpskom”…',
    improveDesc:
      'Preimenovanja (entiteti, skupovi, svojstva, navigacije, uvozi funkcija) i tokeni konkurentnosti. Baza, tabele i mapiranja se ne menjaju.',
    withReview: 'Prikazani pregled je priložen zahtevu.',
    propose: 'Predloži',
    proposing: 'Model priprema predloge…',
    proposeFailed: 'AI nije mogao da predloži izmene',
    unreadableChanges: 'Odgovor modela nije čitljiva lista izmena: preformulišite zahtev.',
    noProposal: 'Nijedna izmena nije predložena: model već deluje ispravno.',
    approvedCount: {
      one: 'Odobreno: {count} od {total}',
      other: 'Odobreno: {count} od {total}',
    },
    approve: 'Odobri',
    refuse: 'Odbij',
    approveAll: 'Odobri sve',
    refuseAll: 'Odbij sve',
    undoDecision: 'Poništi odluku',
    decisions: { pending: 'Na čekanju', approved: 'Odobreno', refused: 'Odbijeno' },
    newName: 'Novi naziv za {target}',
    concurrencyLabel: 'token konkurentnosti',
    changeKinds: {
      'rename-entity': 'Entitet',
      'rename-set': 'Skup',
      'rename-property': 'Svojstvo entiteta {entity}',
      'rename-navigation': 'Navigacija entiteta {entity}',
      'rename-function': 'Uvoz funkcije',
      concurrency: 'Svojstvo entiteta {entity}',
    },
    changeErrors: {
      'not-found': 'Nije pronađeno u modelu.',
      'invalid-name': 'Neispravan naziv: slova, cifre i „_”, bez cifre na početku.',
      keyword: 'Rezervisana reč jezika C#.',
      taken: 'Naziv je već zauzet.',
      'same-as-type': 'Član ne može imati naziv svog entiteta.',
      unchanged: 'Ništa se ne menja.',
    },
    conflicts: 'Neke odobrene izmene su međusobno u sukobu: ispravite njihov naziv ili ih odbijte.',
    save: {
      one: 'Sačuvaj {count} izmenu',
      few: 'Sačuvaj {count} izmene',
      other: 'Sačuvaj {count} izmena',
    },
    saveHint: 'U EDMX se upisuju samo odobrene izmene.',
    saved: {
      one: 'Model je izmenjen: sačuvana je {count} izmena',
      few: 'Model je izmenjen: sačuvane su {count} izmene',
      other: 'Model je izmenjen: sačuvano je {count} izmena',
    },
    saveFailed: 'Čuvanje modela nije uspelo',
    afterSave:
      'Sačuvano. U Visual Studiju ponovo pokrenite T4 šablone („Run Custom Tool”) da biste regenerisali klase.',
    kinds: {
      'review-model': 'Model koji je pregledao AI',
      'explain-changes': 'Promene koje je objasnio AI',
    },
    note: 'Izabranom modelu šalju se sažetak modela (entiteti, svojstva, asocijacije) i struktura tabela, nikada podaci. Proverite njegove savete; ništa se ne menja.',
  },
  comments: {
    menu: 'Dokumentuj uz AI…',
    title: 'Dokumentuj uz AI',
    intro:
      'AI predlaže komentare tabela, pogleda i njihovih kolona na osnovu strukture (nazivi, tipovi, ključevi, veze), nikada podataka. Pročitajte ih, ispravite, odobrite ili odbijte svaki: samo odobreni ulaze u skriptu.',
    objects: 'Tabele i pogledi: {selected} od {total}',
    undocumented: 'Za dokumentovanje',
    missing: {
      one: 'nedostaje {count} komentar',
      few: 'nedostaju {count} komentara',
      other: 'nedostaje {count} komentara',
    },
    complete: 'dokumentovano',
    placeholder:
      'Kontekst ili uputstva (neobavezno): „aplikacija za odsustva”, „kratke rečenice”, „sve kolone”…',
    overwrite: 'Pregledaj i postojeće komentare',
    propose: 'Predloži',
    proposing: 'Model piše komentare… (paket {batch} od {of})',
    failed: 'AI nije mogao da predloži komentare',
    unreadable: 'Odgovor modela nije čitljiva lista komentara: preformulišite zahtev.',
    unknown: {
      one: 'Odbačen je {count} predlog (tabela ili kolona nije pronađena).',
      few: 'Odbačena su {count} predloga (tabele ili kolone nisu pronađene).',
      other: 'Odbačeno je {count} predloga (tabele ili kolone nisu pronađene).',
    },
    none: 'Nijedan komentar nije predložen.',
    objectItself: 'Tabela ili pogled',
    low: 'Proveriti',
    current: 'Trenutno: {comment}',
    text: 'Komentar za {name}',
    execute: {
      one: 'Postavi {count} komentar',
      few: 'Postavi {count} komentara',
      other: 'Postavi {count} komentara',
    },
    saved: {
      one: 'Postavljen je {count} komentar',
      few: 'Postavljena su {count} komentara',
      other: 'Postavljeno je {count} komentara',
    },
  },
  samples: {
    title: 'Uzorak podataka',
    mode: 'Priloži uzorak',
    modes: {
      never: 'Nikada',
      ask: 'Po izboru, za svaki zahtev',
      always: 'Uvek (može se isključiti)',
      neverDesc:
        'Šalje se samo struktura šeme, nikada podaci: polje se ne pojavljuje ni u „Napiši uz AI” ni u razgovoru.',
      askDesc:
        'Polje „Priloži uzorak podataka”, isprva neoznačeno, u „Napiši uz AI” i u razgovoru: nekoliko redova pomenutih tabela pomaže AI da razume vrednosti (šifre, formate) i napiše tačne filtere.',
      alwaysDesc:
        'Polje je isprva označeno u „Napiši uz AI” i u razgovoru; isključite ga za zahtev bez podataka.',
    },
    rows: 'Redova po tabeli',
    rowsDesc:
      'Prvi redovi svake tabele pomenute u zahtevu ili povezane ključem (najviše {tables} tabela). Vrednosti su skraćene, binarni podaci izostavljeni, osetljive kolone (lozinke, tokeni, IBAN…) skrivene.',
    rowsCount: { one: '{count} red', few: '{count} reda', other: '{count} redova' },
    attach: 'Priloži uzorak podataka',
    hint: 'Čita se {rows} redova svake pomenute tabele (najviše {tables}) i šalje modelu, osetljive kolone su skrivene. Podešavanja › AI za izmenu.',
    none: 'Uzorak: nijedna tabela pomenuta u zahtevu nije mogla da se pročita',
  },
  demo: {
    samples: 'Uzorak primljen ({count} tabela): pravi model ga koristi da razume vrednosti.',
    chat: 'Demonstracioni odgovor na „{question}” za {database}: pravi model se oslanja na strukturu šeme i na {turns} prethodnih razmena u razgovoru.\n\nDa bi proverio pretpostavku, predlaže upit koji izvršavate sami:\n\n```sql\n{sql}\n```',
    commentTable: 'Podaci „{name}” (napisano na osnovu naziva).',
    commentId: 'Jedinstveni identifikator reda.',
    commentRef: 'Referenca na {table}.',
    commentGeneric: '{name} (pretpostavljeno na osnovu naziva).',
    commentsNote: 'Demo komentari, izvedeni iz naziva i ključeva. Prave piše izabrani model.',
    proposalNote: 'Demo predlozi: C# nazivi u PascalCase. Prave predloge pravi izabrani model.',
    proposalReason: 'C# konvencija (PascalCase)',
    proposalSet: 'Skup u množini, u PascalCase',
    proposalConcurrency: 'Kolona verzije: optimistička provera konkurentnosti',
    pickNote: 'Demo izbor: tabele čiji naziv podseća na zahtev. Pravi izbor pravi izabrani model.',
    review:
      'Demo odgovor: pravi pregled piše izabrani model na osnovu sažetka modela (entiteta: {count}).\n\n- **Predlog**: proverite duple nazive navigacija (`Customer1`…) i preimenujte ih u dizajneru Visual Studija.\n- **Upozorenje**: pogled bez primarnog ključa dobija ključ izveden iz kolona koje nisu NULL.',
    changes:
      'Demo odgovor: promena na čekanju: {count}. Pravo objašnjenje piše izabrani model.\n\n- Uklonjena svojstva kvare kod koji ih koristi: prevedite projekat posle čuvanja.\n- Svojstvo uklonjeno i drugo dodato na istom entitetu mogu biti preimenovana kolona.\n- Ponovo pokrenite T4 šablone da biste regenerisali klase.',
    sqlNote: 'Demo upit: pravi piše izabrani model.',
    error:
      'Demo odgovor: baza je odbila naredbu (`{error}`). Pravo objašnjenje piše izabrani model na osnovu greške i šeme.\n\nEvo naredbe za ispravku:\n\n```sql\n{sql}\n```\n\n- Proverite nazive tabela i kolona u stablu.\n- Izvršite samo tu naredbu ({run}) da biste ponovili grešku.',
    query:
      'Demo odgovor za {database}: pravo objašnjenje piše izabrani model.\n\n- `FROM`: tabele koje se čitaju i njihova spajanja.\n- `WHERE`: redovi koji se zadržavaju.\n- `ORDER BY`: redosled rezultata.',
    finding:
      'Demo odgovor: pravo objašnjenje piše izabrani model, na osnovu nalaza, verzije baze {database} i strukture tabela o kojima je reč.\n\n- **Šta to znači**: provera „{check}” prijavljuje rizik koji treba rešiti.\n- **Kako ispraviti**: krenite od predložene skripte, pregledajte je, proverite zaključavanja i termin održavanja.\n- **Provera**: ponovo pokrenite proveru stanja, nalaz bi trebalo da nestane.{script}',
    summary:
      'Demo odgovor: pravi plan akcija piše izabrani model, na osnovu {count} nalaza provere.\n\n1. **Prvo kritični nalazi** (rizik prekida rada ili gubitka podataka).\n2. **Zatim bezbednost**, pa performanse.\n3. **Grupišite** nalaze istog uzroka (indeksi, opcije baza).\n\nŠta može da sačeka: informativni nalazi.',
    plan: 'Demo odgovor: plan počinje sa `{line}`. Pravo tumačenje plana piše izabrani model.\n\n- Najskuplje operacije dolaze prve.\n- Potpuno skeniranje velike tabele zaslužuje indeks.',
    optimize:
      'Demo odgovor: prave smernice piše izabrani model, na osnovu plana.\n\n- Čitajte samo potrebne kolone umesto `*`.\n- Indeksirajte kolone filtera i spajanja.\n\n```sql\n{sql}\n```\n\n```sql\n{index}\n```',
  },
};
