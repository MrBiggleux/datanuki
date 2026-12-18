import type { Messages } from '../../index';

export const checkup: Messages['checkup'] = {
  menu: 'Provera stanja…',
  title: 'Provera stanja šeme {schema}',
  sheetTitle: 'Provera {schema}',
  oracleNoPack:
    'Oracle: Diagnostics Pack nije prijavljen kao licenciran (podešavanje veze), čitaju se samo V$ pogledi zbirni od pokretanja.',
  oraclePack:
    'Oracle: Diagnostics Pack je prijavljen kao licenciran, opterećenje se čita iz istorije aktivnih sesija (ASH) za poslednji sat.',
  hint: 'Provera sama ništa ne menja: svaka ispravka se otvara u listu za pregled, a najbezbednije se mogu primeniti i dugmetom „Ispravi”, posle potvrde.',
  reading: 'Čitanje strukture: {step}…',
  waiting: 'Čeka se veza…',
  allPassed: 'Provere nisu ništa pronašle u {schema}.',
  failed: 'Provera nije uspela:',
  passed: 'Nema nalaza.',
  noFindings: 'Nema nalaza',
  passedCount: 'Provere bez nalaza: {passed} od {total}',
  unavailable: 'Nije provereno.',
  notChecked: 'Nije provereno',
  unavailableCount: {
    one: '{count} neproverena',
    few: '{count} neproverene',
    other: '{count} neproverenih',
  },
  minVersion: 'Zahteva verziju {version} ili noviju.',
  transactionOpen:
    'U kartici je otvorena transakcija, a provera nije mogla da otvori svoju sesiju: potvrdite ili poništite, pa pokrenite ponovo.',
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
  ai: {
    explain: 'Objasni',
    explainHint: 'Objasni ovaj nalaz pomoću AI-ja: rizik, ispravka za ovu verziju, provera',
    summary: 'AI plan akcija',
    summaryHint:
      'Sažmi proveru pomoću AI-ja: pet akcija koje treba preduzeti, redom, svaka sa skriptom za pregled',
    summaryTitle: 'Plan akcija provere šeme {schema}',
    note: 'Modelu se šalju nalazi, njihove skripte i struktura tabela o kojima je reč, nikad podaci (vrednosti upita su zamenjene sa ?).',
  },
  since: {
    title: 'Od provere od {date}:',
    compare: 'Od provere od',
    findings: { one: '{count} nalaz', few: '{count} nalaza', other: '{count} nalaza' },
    compareWith: 'Uporedi sa ranijom proverom ove šeme',
    added: { one: '{count} novi', few: '{count} nova', other: '{count} novih' },
    resolved: { one: '{count} rešen', few: '{count} rešena', other: '{count} rešenih' },
    worse: { one: '{count} pogoršan', few: '{count} pogoršana', other: '{count} pogoršanih' },
    better: { one: '{count} poboljšan', few: '{count} poboljšana', other: '{count} poboljšanih' },
    unchanged: 'bez promena',
    notCompared: 'nijedna provera nije pročitana oba puta, nema šta da se uporedi',
    delete: 'Zaboravi ovu proveru',
    deleteHint: 'Ukloni ovu raniju proveru iz istorije šeme',
    resolvedCount: {
      one: '{count} nalaz rešen od {date}',
      few: '{count} nalaza rešena od {date}',
      other: '{count} nalaza rešeno od {date}',
    },
    marks: {
      added: 'Novo',
      worse: 'Pogoršano',
      better: 'Poboljšano',
      changed: 'Promenjeno',
    },
    addedHint: 'Nije bilo u proveri od {date}',
    before: 'U proveri od {date}: {text}',
  },
  runbook: {
    button: 'Runbook',
    hint: 'Otvori runbook za otklanjanje: za svaku proveru sa nalazima, od najozbiljnije do najmanje ozbiljne, njena provera, ispravke za pregled i kontrola',
    title: 'Otklanjanje: {schema}',
    intro:
      'Runbook koji je napravila provera stanja. Svaki korak proverava nalaze jedne provere (njen upit, kada ga ima), predlaže njihove ispravke za pregled pre izvršavanja, a zatim traži da se rezultat kontroliše. Ćelije se izvršavaju u sesiji kartice, sa zaštitama i transakcijom: kod ručne potvrde, potvrdite sami.',
    transaction:
      'Neke ispravke (VACUUM, ALTER DATABASE, sp_configure, ALTER SYSTEM…) odbijaju otvorenu transakciju: potvrdite pre izvršavanja ili prebacite karticu na automatsku potvrdu. Ono što zahteva ponovno pokretanje deluje tek posle njega.',
    check: 'Proveri',
    checkHint: 'Upit provere: njegovi redovi su današnji nalazi.',
    fix: 'Ispravi',
    partial: 'Nalaze bez skripte treba obraditi ručno.',
    manual: 'Nema skripte za ispravku: obraditi ručno, prema nalazu.',
    control: 'Kontroliši',
    controlQuery: 'Ponovo izvršite „Proveri”: ispravljeni nalazi se u njemu više ne pojavljuju.',
    controlStructure:
      'Ova provera čita strukturu šeme: ponovo pokrenite proveru stanja, ispravljeni nalazi se u njoj više ne pojavljuju.',
    end: 'Na kraju ponovo pokrenite proveru stanja: ona upoređuje rezultat sa ovom proverom i daje rešene nalaze.',
  },
  fix: {
    button: 'Ispravi',
    all: { one: 'Ispravi', few: 'Ispravi sve ({count})', other: 'Ispravi sve ({count})' },
    tooltip: 'Primeni ispravku posle potvrde, pa ponovo pokreni proveru',
    title: 'Ispravka: {check}',
    confirm: {
      one: 'Ova naredba će se izvršiti na zasebnoj vezi i odmah potvrditi, a zatim će se provera ponovo pokrenuti.',
      few: 'Ove {count} naredbe će se izvršiti jedna po jedna na zasebnoj vezi, svaka odmah potvrđena (zaustavljanje na prvoj grešci), a zatim će se provera ponovo pokrenuti.',
      other:
        'Ovih {count} naredbi će se izvršiti jedna po jedna na zasebnoj vezi, svaka odmah potvrđena (zaustavljanje na prvoj grešci), a zatim će se provera ponovo pokrenuti.',
    },
    run: 'Izvrši',
    running: 'Ispravljanje…',
    failed: '{check}: naredba {index} od {count} nije uspela',
    done: {
      one: 'Nalaz je ispravljen: provera ga više ne prijavljuje.',
      few: '{count} nalaza su ispravljena: provera ih više ne prijavljuje.',
      other: '{count} nalaza je ispravljeno: provera ih više ne prijavljuje.',
    },
    still: {
      one: 'Provera i dalje prijavljuje ovaj nalaz.',
      few: 'Provera i dalje prijavljuje {count} nalaza.',
      other: 'Provera i dalje prijavljuje {count} nalaza.',
    },
    transactionOpen:
      'U kartici je otvorena transakcija, a ispravka nije mogla da otvori svoju sesiju: potvrdite ili poništite, pa pokušajte ponovo.',
    commitPending: 'Ispravka je izvršena u sesiji kartice: potvrdite da bi postala trajna.',
  },
  categories: {
    configuration: 'Konfiguracija',
    storage: 'Skladište',
    backup: 'Rezervne kopije i planirani poslovi',
    security: 'Bezbednost',
    performance: 'Performanse',
    structure: 'Struktura',
  },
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
    pgTopSql: {
      title: 'Najskuplji upiti',
      why: 'Prema pg_stat_statements, od poslednjeg poništavanja njegove statistike: upit koji uzima veliki deo vremena izvršavanja prvi se optimizuje. Skripta otvara njegov normalizovani tekst pod EXPLAIN: zamenite $1, $2… stvarnim vrednostima pre izvršavanja.',
      requires:
        'Zahteva proširenje pg_stat_statements u ovoj bazi (videti „Statistika upita”); za upite drugih uloga potrebno je pg_read_all_stats.',
      finding:
        'Upit {id} ({owner}) uzima {percent} % vremena izvršavanja: {elapsed} za {executions} izvršavanja, u proseku {average} — {excerpt}',
    },
    mssqlTopSql: {
      title: 'Najskuplji upiti',
      why: 'Prema planovima u kešu (sys.dm_exec_query_stats), grupisanim po obliku upita: upit koji uzima veliki deo vremena prvi se optimizuje. Skripta čita njegov plan iz keša.',
      requires:
        'Čitanje statistike upita zahteva pravo VIEW SERVER STATE (VIEW SERVER PERFORMANCE STATE od SQL Server 2022).',
      finding:
        'Upit {id} uzima {percent} % vremena planova u kešu: {elapsed} za {executions} izvršavanja, u proseku {average} — {excerpt}',
    },
    mssqlTopWaits: {
      title: 'Dominantna čekanja',
      why: 'Šta upiti čekaju od pokretanja servera (sys.dm_os_wait_stats, bez čekanja pozadinskih zadataka): porodica čekanja koja dominira pokazuje gde tražiti. Bez skripte: ispravka zavisi od uzroka.',
      requires:
        'Čitanje čekanja servera zahteva pravo VIEW SERVER STATE (VIEW SERVER PERFORMANCE STATE od SQL Server 2022).',
      lock: 'Zaključavanja ({events}) čine {percent} % vremena čekanja ({elapsed}): duge transakcije ili upiti bez indeksa blokiraju druge (videti centar aktivnosti).',
      commit:
        'Upis dnevnika pri potvrdi ({events}) čini {percent} % vremena čekanja ({elapsed}): prečeste potvrde (jedna po redu) ili spor disk dnevnika.',
      io: 'Čitanje sa diska ({events}) čini {percent} % vremena čekanja ({elapsed}): premalo memorije za pročitane podatke ili cele tabele čitane zbog nedostatka indeksa.',
      parallelism:
        'Paralelizam ({events}) čini {percent} % vremena čekanja ({elapsed}): proverite prag paralelizma i MAXDOP, ili upite sa neravnomerno podeljenim radom.',
      cpu: 'Čekanje procesora ({events}) čini {percent} % vremena čekanja ({elapsed}): serveru nedostaje procesor; počnite od najskupljih upita.',
      latch:
        'Brave stranica u memoriji ({events}) čine {percent} % vremena čekanja ({elapsed}): zagušenje u tempdb ili unosi skoncentrisani na kraju indeksa.',
      network:
        'Slanje rezultata klijentu ({events}) čini {percent} % vremena čekanja ({elapsed}): aplikacija sporo čita rezultate ili ih traži previše.',
      memory:
        'Čekanje memorije za izvršavanje upita ({events}) čini {percent} % vremena čekanja ({elapsed}): zahtevna sortiranja i heširanja, pogrešna statistika ili nedovoljno memorije.',
      threads:
        'Nedostatak radnih niti ({events}) čini {percent} % vremena čekanja ({elapsed}): server više ne može da prima upite (lančana blokiranja, max worker threads).',
    },
    oraTopSql: {
      title: 'Najskuplji upiti',
      why: 'Bez Diagnostics Pack-a, prema V$SQLAREA (zbirno od učitavanja upita u memoriju); sa njim, prema aktivnim sesijama poslednjeg sata. Upit koji uzima veliki deo vremena prvi se optimizuje; skripta prikazuje njegov stvarni plan (DBMS_XPLAN.DISPLAY_CURSOR).',
      requires: 'Čitanje V$ pogleda zahteva pravo na rečnik (SELECT_CATALOG_ROLE…).',
      finding:
        'Upit {id} ({owner}) uzima {percent} % vremena upita u memoriji: {elapsed} za {executions} izvršavanja, u proseku {average} — {excerpt}',
      ash: 'Upit {id} ({owner}) je zauzeo {percent} % aktivnog vremena poslednjeg sata (oko {elapsed}) — {excerpt}',
    },
    oraTopWaits: {
      title: 'Dominantna čekanja',
      why: 'Šta sesije čekaju: bez Diagnostics Pack-a, od pokretanja instance (V$SYSTEM_EVENT, bez neaktivnih čekanja); sa njim, za poslednji sat (aktivne sesije, uključujući procesor). Porodica koja dominira pokazuje gde tražiti; bez skripte.',
      requires: 'Čitanje V$ pogleda zahteva pravo na rečnik (SELECT_CATALOG_ROLE…).',
      io: 'Čitanje sa diska ({events}) čini {percent} % zabeleženog vremena ({elapsed}): premali keš za pročitane podatke ili cele tabele čitane zbog nedostatka indeksa.',
      commit:
        'Upis dnevnika pri potvrdi ({events}) čini {percent} % zabeleženog vremena ({elapsed}): prečeste potvrde (jedna po redu) ili spor disk dnevnika.',
      lock: 'Čekanja aplikacije, uglavnom zaključavanja redova ({events}), čine {percent} % zabeleženog vremena ({elapsed}): ostavljene otvorene transakcije ili isti redovi menjani u isto vreme.',
      concurrency:
        'Unutrašnja zagušenja ({events}) čine {percent} % zabeleženog vremena ({elapsed}): ponovljena analiza (upiti bez promenljivih vezivanja) ili veoma traženi blokovi.',
      configuration:
        'Čekanja konfiguracije ({events}) čine {percent} % zabeleženog vremena ({elapsed}): premale datoteke dnevnika, bafer dnevnika ili prostor.',
      network:
        'Mreža ({events}) čini {percent} % zabeleženog vremena ({elapsed}): previše povratnih putovanja sa klijentom (redovi čitani jedan po jedan).',
      cpu: 'Procesor ({events}) čini {percent} % aktivnog vremena ({elapsed}): počnite od najskupljih upita.',
    },
    mysqlTopSql: {
      title: 'Najskuplji upiti',
      why: 'Prema otiscima upita u performance_schema (events_statements_summary_by_digest), od pokretanja servera: upit koji uzima veliki deo vremena prvi se optimizuje. Skripta otvara njegov normalizovani tekst pod EXPLAIN: zamenite ? stvarnim vrednostima pre izvršavanja.',
      requires: 'Čitanje statistike upita zahteva pravo SELECT nad performance_schema.',
      performanceSchemaOff:
        'performance_schema je isključen (podrazumevano na MariaDB-u): uključivanje (performance_schema = ON u konfiguraciji) zahteva ponovno pokretanje.',
      finding:
        'Upit {id} ({owner}) uzima {percent} % vremena upita: {elapsed} za {executions} izvršavanja, u proseku {average} — {excerpt}',
    },
    pgSettings: {
      title: 'Parametri servera',
      why: 'Nekoliko parametara ugrožava podatke ili performanse: bez autovacuum-a i brojanja statistike tabele bubre i približava se prelivanje identifikatora transakcija; bez fsync-a i full_page_writes-a, pad može da ošteti bazu.',
      autovacuumOff: 'Parametar {setting} je isključen: tabele se više ne čiste automatski.',
      trackCountsOff:
        'Parametar {setting} je isključen: autovacuum više ne zna koje tabele da čisti.',
      fsyncOff: 'Parametar {setting} je isključen: pad servera može nepopravljivo da ošteti bazu.',
      fullPageWritesOff:
        'Parametar {setting} je isključen: stranica napola upisana tokom pada ne može da se popravi.',
      sharedBuffersDefault:
        'Parametar {setting} je zadržao vrednost iz instalacije ({value}): obično premalo za namenski server (četvrtina memorije je uobičajena polazna tačka). Podesite ga u postgresql.conf, uz ponovno pokretanje.',
    },
    pgWraparound: {
      title: 'Prelivanje identifikatora transakcija',
      why: 'Kada se najstariji nezamrznuti identifikator transakcije baze približi 2 milijarde, PostgreSQL na kraju odbija svaki upis da bi zaštitio podatke. VACUUM (FREEZE) u toj bazi ga udaljava; treba i otkriti zašto autovacuum ne stiže (otvorena transakcija, slot replikacije, ogromna tabela).',
      transactions: 'Baza {database} ima {age} nezamrznutih transakcija ({percent} % granice).',
      multixact:
        'Baza {database} ima {age} nezamrznutih MultiXact identifikatora ({percent} % granice).',
    },
    pgReplicationSlots: {
      title: 'Neaktivni slotovi replikacije',
      why: 'Slot replikacije bez potrošača primorava server da čuva ceo dnevnik (WAL) od poslednjeg čitanja, dok se disk ne napuni, i koči čišćenje tabela. Uklonite slot ako njegov potrošač više ne postoji.',
      inactive: 'Slot {slot} ({type}) je neaktivan.',
      inactiveRetained: 'Slot {slot} ({type}) je neaktivan i zadržava {retained} dnevnika.',
    },
    pgHbaTrust: {
      title: 'Veze bez lozinke (pg_hba.conf)',
      why: 'Metoda trust prihvata vezu bez ikakve lozinke: sa mreže se bilo ko može povezati kao navedene uloge. Zamenite trust sa scram-sha-256 u pg_hba.conf, pa ponovo učitajte konfiguraciju.',
      requires: 'Čitanje pg_hba_file_rules zahteva superkorisnika (ili pravo dodeljeno na pogled).',
      local:
        'Red {line} datoteke pg_hba.conf ({type}) prihvata baze {databases} za uloge {roles} bez lozinke.',
      network:
        'Red {line} datoteke pg_hba.conf ({type}, {range}) prihvata baze {databases} za uloge {roles} sa mreže bez lozinke.',
    },
    pgDeadTuples: {
      title: 'Mrtvi redovi',
      why: 'Obrisani ili izmenjeni redovi ostaju u tabeli dok ne prođe VACUUM: kada se nagomilaju, čitanje se usporava, a prostor se gubi. Autovacuum ne stiže: pokrenite VACUUM, pa podesite autovacuum tabele.',
      finding: 'Tabela {table} sadrži {dead} mrtvih redova ({percent} % njenih redova).',
    },
    pgUnusedIndexes: {
      title: 'Indeksi koji se nikad ne čitaju',
      why: 'Indeks koji se nikad ne čita usporava svaki upis i zauzima prostor. Statistika broji samo ovaj server: proverite da ga sekundarni server ili retka obrada (kraj meseca) ne koriste pre uklanjanja.',
      finding: 'Indeks {index} tabele {table} ({size}) nikad nije pročitan.',
      since: 'Indeks {index} tabele {table} ({size}) nije pročitan od {since}.',
    },
    pgStatStatements: {
      title: 'Statistika upita (pg_stat_statements)',
      why: 'Bez proširenja pg_stat_statements ne može se znati koji upiti najviše koštaju. Isporučuje se uz PostgreSQL i mora da se učita pri pokretanju servera.',
      notCreated: 'Proširenje pg_stat_statements server učitava, ali nije napravljeno u ovoj bazi.',
      notLoaded:
        'Proširenje pg_stat_statements nije učitano: napravite ga nakon dodavanja biblioteke i ponovnog pokretanja servera.',
    },
    mssqlSettings: {
      title: 'Opcije servera',
      why: 'Neke opcije zadržavaju vrednost iz instalacije iako ih gotovo uvek treba podesiti: memorija servera bez gornje granice, paralelizam koji pokreću i najmanji upiti.',
      maxMemory:
        'Memorija servera (max server memory) nema gornju granicu: sistemu i drugim servisima može da ponestane. Podesite je tako da sistemu ostane nekoliko gigabajta.',
      costThreshold:
        'Prag paralelizma (cost threshold for parallelism) je ostao 5: mali upiti se paralelizuju bez potrebe. 50 je uobičajena polazna tačka.',
      maxdop:
        'Stepen paralelizma (max degree of parallelism) je 0: jedan upit može da zauzme sve procesore. Podesite ga prema broju jezgara po NUMA čvoru.',
    },
    mssqlDatabaseOptions: {
      title: 'Opcije baza',
      why: 'Neke opcije baza gotovo uvek štete: automatsko smanjivanje fragmentiše datoteke i izaziva zastoje, automatsko zatvaranje ponovo otvara bazu pri svakoj vezi, provera stranica bez CHECKSUM-a propušta oštećenja, neažurirana statistika kvari planove.',
      autoShrink: 'Baza {database} se automatski smanjuje (AUTO_SHRINK).',
      autoClose: 'Baza {database} se automatski zatvara (AUTO_CLOSE).',
      pageVerify: 'Baza {database} proverava stranice pomoću {value}, a ne CHECKSUM.',
      autoStats: 'Baza {database} ne pravi ili ne ažurira statistiku automatski.',
    },
    mssqlBackups: {
      title: 'Rezervne kopije',
      why: 'Prema istoriji u msdb: baza koja nikad nije sačuvana, ili čija je poslednja rezervna kopija stara, gubi se sa svojim diskom. U modelu oporavka FULL mora da se čuva i dnevnik: inače raste bez kraja, a vraćanje na tačan trenutak nije moguće.',
      requires: 'Čitanje istorije rezervnih kopija u msdb zahteva pravo na msdb.dbo.backupset.',
      neverFull: 'Baza {database} nikad nije sačuvana.',
      oldFull: 'Poslednja rezervna kopija baze {database} je stara {days} dana.',
      neverLog: 'Baza {database} je u modelu FULL, ali njen dnevnik nikad nije sačuvan.',
      oldLog:
        'Baza {database} je u modelu FULL, a poslednja kopija njenog dnevnika je stara {hours} h.',
    },
    mssqlFileGrowth: {
      title: 'Rast datoteka u procentima',
      why: 'Datoteka koja raste u procentima svaki put raste sve više: rast postaje dug i blokira rad, a dnevnik se deli na previše virtuelnih datoteka. Bolji je fiksni rast.',
      percent: 'Datoteka {file} tekuće baze svaki put raste za {percent} %.',
    },
    mssqlSaLogin: {
      title: 'Aktivan nalog sa',
      why: 'Nalog sa postoji na svakom serveru: prva je meta napada na lozinke. Onemogućite ga (ili preimenujte), pošto se uverite da postoji drugi sysadmin nalog.',
      finding: 'Nalog {login} (sa) je aktivan.',
    },
    mssqlUnusedIndexes: {
      title: 'Indeksi koji se nikad ne čitaju',
      why: 'Indeks koji se nikad ne čita usporava svaki upis i zauzima prostor. Statistika korišćenja kreće od nule pri ponovnom pokretanju servera: proverite da ga retka obrada (kraj meseca) ne koristi pre uklanjanja.',
      requires: 'Čitanje korišćenja indeksa zahteva pravo VIEW SERVER STATE.',
      finding: 'Indeks {index} tabele {table} nije pročitan {days} dana, uz {writes} upisa.',
    },
    oraArchiveLog: {
      title: 'Arhiviranje dnevnika',
      why: 'U režimu NOARCHIVELOG moguća je samo hladna rezervna kopija, a sve posle poslednje kopije se gubi ako disk otkaže. Promena zahteva zaustavljanje baze: skripta se ne predlaže.',
      requires: 'Čitanje V$DATABASE zahteva pravo na rečnik (SELECT_CATALOG_ROLE…).',
      finding: 'Baza {database} ne arhivira dnevnik (NOARCHIVELOG).',
    },
    oraTablespaces: {
      title: 'Skoro puni tablespace-ovi',
      why: 'Pun tablespace blokira unose (ORA-01653). Procenat uračunava automatski rast datoteka do njihove najveće veličine; tablespace za poništavanje (UNDO), pun po prirodi, nije uračunat.',
      requires: 'Čitanje DBA_TABLESPACE_USAGE_METRICS zahteva pravo na rečnik.',
      finding: 'Tablespace {tablespace} je popunjen {percent} %.',
    },
    oraResourceLimits: {
      title: 'Ograničenja procesa i sesija',
      why: 'Na granici se nove veze odbijaju (ORA-00020, ORA-00018). Vrh je onaj od pokretanja instance; podizanje parametra zahteva ponovno pokretanje.',
      requires: 'Čitanje V$RESOURCE_LIMIT zahteva pravo na rečnik.',
      pluggable:
        'Ograničenja instance ne čitaju se iz utične baze (PDB): povežite se na korenski kontejner.',
      finding: 'Resurs {resource} je dostigao {peak} uz granicu od {limit}.',
    },
    oraDefaultPasswords: {
      title: 'Lozinke iz instalacije',
      why: 'Ovi otvoreni nalozi su zadržali poznatu lozinku iz instalacije Oracle-a: bilo ko može da se poveže na njih.',
      requires: 'Čitanje DBA_USERS_WITH_DEFPWD zahteva pravo na rečnik.',
      finding: 'Nalog {account} je otvoren sa lozinkom iz instalacije.',
    },
    oraUnusableIndexes: {
      title: 'Neupotrebljivi indeksi',
      why: 'Neupotrebljiv indeks (posle premeštanja tabele ili direktnog učitavanja) obara upite koji od njega zavise (ORA-01502) ili ih tera da čitaju celu tabelu. Ispravka: ponovo ga izgradite.',
      finding: 'Indeks {index} tabele {table} je neupotrebljiv.',
      partition: 'Particija {partition} indeksa {index} tabele {table} je neupotrebljiva.',
    },
    oraFailedJobs: {
      title: 'Neuspeli planirani poslovi',
      why: 'Poslovi planera (DBMS_SCHEDULER) koji nisu uspeli u poslednjih sedam dana, među onima koje ovaj nalog vidi: rezervne kopije, čišćenja ili obrade koje se više ne izvršavaju.',
      finding: 'Posao {job} nije uspeo {failures} puta; poslednji neuspeh pre {hours} h.',
    },
    oraBackups: {
      title: 'RMAN rezervne kopije',
      why: 'Prema istoriji RMAN-a: baza bez skorašnje rezervne kopije gubi se sa svojim diskom. Kopije napravljene drugim sredstvima (snimci skladišta) tu se ne vide.',
      requires: 'Čitanje V$RMAN_BACKUP_JOB_DETAILS zahteva pravo na rečnik.',
      never: 'Nije poznata nijedna uspešna potpuna ili inkrementalna RMAN rezervna kopija.',
      old: 'Poslednja uspešna RMAN rezervna kopija je stara {days} dana.',
    },
    mysqlSettings: {
      title: 'Parametri servera',
      why: 'Nekoliko parametara čija vrednost iz instalacije ne odgovara bazi u upotrebi. Skripte menjaju parametar odmah: SET PERSIST ga čuva i posle ponovnog pokretanja na MySQL-u; na MariaDB-u, SET GLOBAL treba preneti u konfiguracionu datoteku.',
      flushAtCommit:
        'innodb_flush_log_at_trx_commit je {value}: InnoDB dnevnik se ne upisuje na disk pri svakoj potvrdi, poslednje potvrđene transakcije se gube ako server padne.',
      connections:
        'Najveći broj veza od pokretanja ({peak}) dostiže {percent} % od max_connections ({limit}): preko toga, nove veze se odbijaju („Too many connections”).',
      slowLogOff:
        'Dnevnik sporih upita (slow_query_log) je isključen: ništa ne beleži upite koji prelaze long_query_time.',
      bufferPoolDefault:
        'innodb_buffer_pool_size je ostao na vrednosti iz instalacije ({value}): mnogo premalo za bazu u upotrebi, kojoj se često daje polovina memorije ili više. Za promenu treba znati memoriju servera: nema skripte.',
    },
    mysqlBinlog: {
      title: 'Binarni dnevnik',
      why: 'Binarni dnevnik (binlog) čuva svaku izmenu: bez njega, vraćanje se zaustavlja na poslednjoj rezervnoj kopiji i replikacija nije moguća. Njegove datoteke, ako se nikad ne brišu, na kraju popune disk.',
      off: 'Binarni dnevnik je isključen (log_bin): nema vraćanja na određeni trenutak ni replikacije. Uključivanje zahteva ponovno pokretanje: nema skripte.',
      neverPurged:
        'Binarni dnevnici se nikad ne brišu: gomilaju se dok ne popune disk. Skripta ih čuva {days} dana; prilagodite prema učestalosti rezervnih kopija.',
    },
    mysqlAccounts: {
      title: 'Rizični nalozi',
      why: 'Nalozi koje mysql_secure_installation uklanja ili štiti: root otvoren za druge mašine, anonimni nalozi, nalozi bez lozinke. Zaključani nalozi i uloge nisu uključeni. Pre zaključavanja ili brisanja naloga, proverite da postoji drugi administratorski nalog i da ga nijedna aplikacija ne koristi.',
      requires: 'Čitanje naloga zahteva pravo SELECT nad bazom mysql.',
      remoteRoot: 'Nalog {account} daje prava root-a sa mašine različite od servera ({host}).',
      anonymous: 'Anonimni nalog {account} prihvata bilo koje korisničko ime, bez lozinke.',
      noPassword:
        'Nalog {account} nema lozinku: postavite je u Administracija › Korisnici i uloge.',
    },
    mysqlReplication: {
      title: 'Replikacija',
      why: 'Na replici: zaustavljena nit ostavlja kopiju sve više u zaostatku, bez upozorenja. Ništa za prijaviti na serveru koji nije replika. Nema skripte: nastavak zavisi od greške (videti Last_IO_Error i Last_SQL_Error iz SHOW REPLICA STATUS).',
      requires:
        'Čitanje stanja replikacije zahteva pravo REPLICATION CLIENT (SLAVE MONITOR na MariaDB-u).',
      receiving: 'Replikacija sa {source} više ne prima izmene (stanje {state}, greška {errno}).',
      applying: 'Replikacija sa {source} više ne primenjuje primljene izmene (greška {errno}).',
      lag: 'Replikacija sa {source} kasni {lag} minuta.',
    },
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
