import type { HelpContent } from './types';

/** Pomoć na srpskom, latinica (isti sadržaji i blokovi kao fr.ts). */
export const sr: HelpContent = {
  title: 'Pomoć za Datanuki',
  search: 'Pretraži pomoć…',
  noResults: 'Nijedna tema ne odgovara.',
  groups: { use: 'Korišćenje Datanukija', advanced: 'Napredno' },
  copy: 'Kopiraj',
  copied: 'Kopirano',
  shortcuts: {
    head: ['Radnja', 'Prečica'],
    extra: [
      ['Odlazak na definiciju objekta', '{key:mod} + klik na njegov naziv'],
      ['Prihvatanje predloga automatskog dovršavanja', 'Tab ili Enter'],
      ['Sledeće polje isečka ili umetnute rutine', 'Tab'],
      ['Kartica n (1 do 9)', '{key:mod} + 1…9'],
      ['Prethodna kartica', 'Shift + {key:nextTab}'],
      ['Zatvaranje kartice rezultata', 'Srednji klik'],
      ['Postavljanje ćelije na NULL (izmena podataka)', 'Delete'],
      ['Izbor opsega ćelija (mreža rezultata)', 'Prevlačenje, ili Shift + klik'],
      ['Proširivanje izbora (mreža rezultata)', 'Shift + strelice'],
    ],
  },
  shortcutNames: {
    run: 'Izvrši naredbu pod kursorom (ili izbor)',
    runAll: 'Izvrši i učitaj sve redove',
    aiWrite: 'Napiši upit uz AI',
    runScript: 'Izvrši skriptu',
    explain: 'Plan izvršavanja',
    analyze: 'Stvarni plan (upit se izvršava, pa poništava)',
    cancel: 'Otkaži upit u toku',
    format: 'Formatiraj SQL',
    foldToggle: 'Skupi ili raširi odeljak ispod kursora',
    foldAll: 'Skupi sav kod',
    unfoldAll: 'Raširi sav kod',
    definition: 'Idi na definiciju',
    commit: 'Potvrdi transakciju',
    rollback: 'Poništi transakciju',
    complete: 'Otvori automatsko dovršavanje',
    save: 'Sačuvaj radni list',
    saveAs: 'Sačuvaj kao…',
    open: 'Otvori .sql fajl',
    newSheet: 'Novi radni list',
    closeSheet: 'Zatvori radni list',
    nextTab: 'Sledeća kartica',
    settings: 'Podešavanja',
    palette: 'Paleta komandi',
    goTo: 'Idi na objekat, radni list ili vezu',
    help: 'Pomoć',
    copy: 'Kopiraj izbor (mreža rezultata)',
    find: 'Pretraži (radni list ili rezultati)',
    findNext: 'Sledeće pojavljivanje',
    replace: 'Zameni',
    undo: 'Opozovi (dijagram)',
    selectAll: 'Izaberi sve (dijagram, mreža rezultata)',
    redo: 'Ponovi (dijagram)',
    removeSelection: 'Ukloni sa dijagrama',
    dropTable: 'Obriši tabelu iz baze (dijagram)',
    toggleObjects: 'Prikaži ili skupi objekte',
    toggleResults: 'Prikaži ili skupi rezultate',
    toggleConsole: 'Prikaži ili skupi konzolu',
    toggleTerminal: 'Prikaži ili skupi terminal',
  },
  topics: {
    start: {
      title: 'Prvi koraci',
      summary: 'Šta Datanuki radi i odakle početi.',
      keywords: 'početak pokretanje uvod obilazak vodič tour getting started',
      blocks: [
        {
          type: 'p',
          text: 'Datanuki je desktop klijent za baze podataka: SQL Server, PostgreSQL, Oracle, MySQL, MariaDB, SQLite, DuckDB i Salesforce (samo za čitanje), sa istim editorom, istom mrežom rezultata i istim alatima.',
        },
        { type: 'tour', label: 'Pokreni vođeni obilazak' },
        { type: 'h', text: 'Prvi koraci' },
        {
          type: 'steps',
          items: [
            '**Napravite vezu** sa početne strane („Nova veza”) ili uvezite veze iz SQL Developera, DBeavera, SSMS-a… (pogledajte [Veze](#connections)).',
            '**Otvorite je** dvoklikom: otvara se kartica sesije, sa stablom objekata levo i SQL radnim listom u sredini.',
            '**Napišite upit** i izvršite ga pomoću {key:run}: rezultat se prikazuje ispod editora (pogledajte [SQL editor](#editor) i [Rezultati](#results)).',
            '**Uredite radni prostor**: svaki panel se premešta prevlačenjem njegove kartice (pogledajte [Paneli](#panels)).',
          ],
        },
        {
          type: 'tip',
          text: 'Vaše kartice i njihovi radni listovi čuvaju se automatski: rad zatičete pri sledećem pokretanju. Aplikacija se otvara na **početnoj** stranici: kartice ostaju u traci, svaka se učitava i povezuje tek kada se na nju pređe (podešavanje **Pri pokretanju**: „Poslednja kartica” da biste je odmah dobili). Datanuki se otvara samo jednom: ponovno pokretanje vraća njegov prozor u prvi plan. {key:help} u svakom trenutku otvara ovu pomoć.',
        },
      ],
    },
    connections: {
      title: 'Veze',
      summary: 'Pravljenje, raspoređivanje, uvoz i provera veza.',
      keywords:
        'jump list dock traka zadataka zakači nova napravi baza server lozinka privezak ključeva fascikla oznaka uvoz niz za povezivanje tns connection string keychain deljenje qr kod kolega ssh tunel bastion azure entra active directory šifrovan sqlite sqlcipher tajna fraza ključ',
      blocks: [
        {
          type: 'p',
          text: 'Veza opisuje bazu: vrstu baze, adresu (polje po polje ili nalepljenim **nizom za povezivanje**), nalog i, po potrebi, tekuću šemu. Lozinke se čuvaju u **sistemskom privesku ključeva**, nikada u fajlu.',
        },
        {
          type: 'p',
          text: '**Kopiraj niz** (prozor veze): podaci o vezi kao potpun niz, u obliku ADO.NET, JDBC, URL, libpq, ODP.NET ili SQL*Plus zavisno od baze; lozinka samo ako je upravo uneta (ona iz priveska ključeva ga ne napušta). Prelazak na režim „Niz za povezivanje” piše niz iz polja; „Iz polja” ga ponovo piše.',
        },
        {
          type: 'p',
          text: '**Nova baza…** (početna strana › Fajl, meni „+” ili paleta komandi): pravi **SQLite** bazu (po potrebi šifrovanu) ili **DuckDB** bazu u datoteci, ili **PostgreSQL**, **SQL Server**, **MySQL** ili **MariaDB** bazu na serveru već sačuvane veze, čiji nalog mora imati to pravo. Veza sa novom bazom se čuva, pa otvara; „Zatim je modeluj uz AI” nastavlja sa [modelovanjem](#ai).',
        },
        { type: 'h', text: 'Raspoređivanje' },
        {
          type: 'list',
          items: [
            '**Zakačite** vezu (čioda na njenoj pločici, jednim klikom, ili njen meni): prelazi na vrh svoje fascikle i u Jump List-u / meni Dock-a.',
            '**Ugnežđene fascikle** („Produkcija/Klijenti”): pravljenje, preimenovanje, skupljanje i prevlačenje veza iz jedne fascikle u drugu.',
            '**Izbor** („Izaberi” na traci, ili {key:mod} + klik; Shift + klik za opseg, polje fascikle za ceo njen sadržaj, {key:mod} + A za sve prikazano): dodavanje ili uklanjanje oznaka, okruženje, fascikla, boja, kačenje, provera, deljenje ili brisanje svih označenih veza odjednom; prevlačenje označene veze nosi ceo izbor u fasciklu ili van fascikli. Escape završava izbor.',
            'Veze su poređane **abecedno** u svakoj fascikli (zakačene na vrhu).',
            '**Oznake**: filter na početnoj strani, menjaju se iz menija veze.',
            '**Boja**: vizuelna oznaka kartica (na primer, crvena za produkciju).',
            'Početna strana u obliku **pločica** ili **liste** koja se sortira, sa statistikom korišćenja; u listi se kolona širi prevlačenjem ivice njenog naslova (dvoklik: prvobitna širina), a skriva dugmetom na kraju zaglavlja ili desnim klikom. Dugme „<>” na traci širi početnu stranu na celu širinu prozora, „><” je ponovo centrira.',
          ],
        },
        { type: 'h', text: 'Traka zadataka (Windows) i Dock (macOS)' },
        {
          type: 'p',
          text: 'Desni klik na ikonu Datanuki-ja na **traci zadataka** Windows-a (ili na njenu prečicu u Start meniju) otvara njenu **Jump List-u**; na macOS-u, desni klik na njenu ikonu u **Dock-u** otvara isti meni. Tu su **zakačene veze**, **nedavne veze** i zadaci: **Novi radni list** (kartica „Fajlovi”), **Otvori SQL fajl…** i **Nova veza…**. Izabrana veza se otvara u svojoj kartici, uz pokretanje Datanuki-ja ako je potrebno. Tu se vide nazivi veza, nikad lozinka; stavka koju ste uklonili iz Jump List-e u Windows-u se ne vraća.',
        },
        { type: 'h', text: 'SSH tunel' },
        {
          type: 'p',
          text: 'Za bazu dostupnu samo sa **posredničkog servera**: u prozoru veze označite „Poveži se kroz SSH tunel”, zatim SSH server, njegov nalog i **lozinku** ili **privatni ključ** (OpenSSH ili PEM, sa lozinkom ključa ako je ima). Host i port baze su tada oni koje vidi SSH server („localhost”: sam SSH server). SSH tajna ide u privezak ključeva, kao i lozinka baze. Pri prvom povezivanju prikazuje se **otisak** ključa SSH servera: odobrite ga kada ga proverite; ključ koji se kasnije promeni biva odbijen. Tunel zahteva polja veze (bez niza za povezivanje) i, za imenovanu SQL Server instancu, njen port.',
        },
        { type: 'h', text: 'Šifrovani SQLite (SQLCipher)' },
        {
          type: 'p',
          text: "Označite „**Šifrovana baza (SQLCipher)**” ispod fajla (označava se samo kada je fajl izabran preko „Pregledaj…” šifrovan), pa unesite njegovu **tajnu frazu** ili **sirovi ključ** od 64 heksadecimalne cifre (prihvataju se i `x'…'` i `0x…`). Čuva se u sistemskom privesku ključeva ili se traži pri svakom otvaranju. Fajlovi SQLCipher verzija 1 do 4, sa podrazumevanim podešavanjima, prepoznaju se bez ikakvog izbora; oni sa posebnim podešavanjima (veličina stranice, iteracije…) ne otvaraju se. Neke aplikacije šifruju svoju bazu sopstvenim ključem, različitim od tajne fraze koju u njima kucate: ta fraza se ovde tada odbija i potreban je sirovi ključ. **Vaultee trezori** su izuzetak: dovoljna je tajna fraza ili rezervni ključ, dok god je `vaultee.keystore.json` pored baze (ili iznad foldera `backups`). DuckDB i `sqlite3` ne umeju da čitaju ove fajlove: ne priključuju se DuckDB kartici i nemaju povezan terminal.",
        },
        { type: 'h', text: 'Azure SQL i Microsoft Entra ID' },
        {
          type: 'p',
          text: 'Za SQL Server, izbor **Autentifikacija** nudi, pored SQL naloga i Windowsa: **Microsoft Entra ID — Azure CLI sesija** (nalog iz „az login” na ovom računaru, bez lozinke u Datanukiju, kao „Active Directory Default” u SSMS-u) i **Microsoft Entra ID — principal servisa** (ID aplikacije, tajni ključ klijenta čuvan u priveskom ključeva i zakupac). Niz za povezivanje sa `Authentication=Active Directory Default` ili `Active Directory Service Principal` se prepoznaje. Bez Azure CLI sesije, **Prijavi se na Azure** ispod greške otvara prijavu u pregledaču i ponavlja povezivanje; bez Azure CLI-ja: uputstva za instalaciju. Token (važi jedan sat) se ponovo traži pri svakom ponovnom povezivanju.',
        },
        { type: 'h', text: 'Uvoz iz drugih alata' },
        {
          type: 'p',
          text: 'Meni „+” ili meni „Fajl” na početnoj strani › **Uvezi veze**: SQL Developer (TNS aliasi, lozinke, SQLcl arhive `.backup`), DBeaver, DataGrip, SSMS, Azure Data Studio, pgAdmin, MySQL Workbench, Toad for Oracle… Veze se pregledaju pre uvoza, a duplikati su odčekirani. **Lozinke**: preuzimaju se lozinke iz SQL Developera, DBeavera, SQLcl arhiva, SSMS-a i MySQL Workbencha (Windows, isti nalog) i iz `.pgpass` (PostgreSQL); one koje nedostaju unose se **jednom po nalogu** („APP_USER” za sve njegove aliase, na primer). Kasnije, **Provera veza** daje unetu lozinku i ostalim vezama istog naloga koje je nemaju.',
        },
        { type: 'h', text: 'Preduslovi računara' },
        {
          type: 'p',
          text: 'Meni **Alati › Preduslovi računara…** na početnoj strani (ili Podešavanja, ili ispod greške „Oracle klijent nije pronađen”): Datanuki zaista učitava **Oracle Instant Client** i prikazuje njegovu verziju, ili zašto ne uspeva (biblioteka nije pronađena, nedostaje libaio…); proverava i libaio i privezak ključeva na Linuxu, kao i Azure CLI. Uputstva prate sistem, procesor i distribuciju (deb ili rpm paketi, dmg na macOS-u, zip na Windowsu), sa linkovima i komandama za kopiranje. Tu se može izabrati **fascikla Instant Clienta**: na Linuxu se Datanuki tada jednom ponovo pokreće pri startovanju sa tom fasciklom. Bez Instant Client-a, „**Preuzmi i instaliraj Instant Client**” ga preuzima od Oracle-a (Basic Light 23.26, provereni veličina i SHA-256 otisak) i čuva u fascikli Datanuki-ja, bez administratorskih prava (na Ubuntu 24.04 i novijim, očekivana veza libaio.so.1 pravi se u toj fascikli); zatvorena mreža: „Iz .zip arhive…” sa arhivom preuzetom negde drugde. macOS: ručna instalacija (dmg).',
        },
        { type: 'h', text: 'Kartice' },
        {
          type: 'list',
          items: [
            '**Grupe kartica**: desni klik na karticu › „Nova grupa kartica…” ili „Dodaj u grupu”; kartica prevučena između dve kartice grupe ulazi u nju. Klik na naziv grupe je skuplja ili raširuje; njen meni je preimenuje, menja boju, razgrupiše je ili zatvara njene kartice.',
            '**Točkić miša** na traci: prethodna ili sledeća kartica. Kada je traka puna, dugme ⌄ prikazuje otvorene kartice, po grupama.',
          ],
        },
        { type: 'h', text: 'Prekinuta veza' },
        {
          type: 'p',
          text: 'Zaštitni zid, vremensko ograničenje neaktivnosti Oracle profila ili prekid mreže mogu zatvoriti vezu koja je dugo otvorena. Datanuki proverava neaktivne sesije na svaka 4 minuta i pri povratku na prozor, i ponovo ih otvara po potrebi (što ih i održava otvorenim). Naredba koja naiđe na prekinutu vezu sama se ponovo pokreće na ponovo otvorenoj vezi kada je to bezbedno: čitanje, ili naredba koja nije stigla do servera; u suprotnom, pokrenite je ponovo. Tačka kartice postaje **narandžasta** dok je veza prekinuta. Otvorena transakcija se gubi sa vezom (server je poništava): to se uvek prijavljuje. Podešavanje **Automatski ponovo poveži vraćene kartice** (Podešavanja › Veze): isključeno, vraćene kartice ostaju bez veze dok se prelazi s jedne na drugu, do „Poveži se”, pokretanja upita ili klika na vezu na početnoj strani.',
        },
        { type: 'h', text: 'Azure SQL zaštitni zid' },
        {
          type: 'p',
          text: 'Kada Azure odbije vezu jer IP adresa računara nije dozvoljena, **Dodaj pravilo Azure zaštitnog zida…** (ispod poruke, ili u „Provera veza”) pravi pravilo bez napuštanja Datanukija: na računaru mora biti instaliran **Azure CLI**, koristi se njegova sesija („Prijavi se na Azure” pokreće `az login`). Server se pronalazi u vašim pretplatama; pravilo važi za vašu adresu ili opseg, a veza se ponovo pokušava dok ga Azure primenjuje (do pet minuta). Potrebno je pravo izmene zaštitnog zida servera (uloga „SQL Server Contributor” ili slična).',
        },
        { type: 'h', text: 'Ime servisa ili SID (Oracle)' },
        {
          type: 'p',
          text: 'Oracle baza uneta polje po polje označava se **imenom servisa** (uobičajen slučaj, `host:port/servis`) ili **SID-om** svoje instance (starije baze, određena instanca RAC-a): izbor je iznad polja. Uvozi (SQL Developer, Toad, JDBC URL `host:port:SID`) i nalepljeni nizovi zadržavaju SID kakav jeste; početna strana ga prikazuje kao `host:port:SID`.',
        },
        { type: 'h', text: 'TNS aliasi (Oracle)' },
        {
          type: 'list',
          items: [
            'Režim **TNS alias** u prozoru veze: alias se bira među onima iz `tnsnames.ora` na računaru (uključujući `IFILE`), uz adresu na koju upućuje. Veza zadržava alias: izmenjen `tnsnames.ora` čita se ponovo pri sledećem povezivanju.',
            '`tnsnames.ora` se traži u fascikli izabranoj u podešavanjima („Oracle”), zatim u `TNS_ADMIN`, `ORACLE_HOME` i fascikli `network/admin` Instant Client-a.',
            '**Pretvori u direktnu vezu**: host, port i servis prenose se u polja (ime servisa ili SID; ceo deskriptor kada ima više adresa ili opcije); veza više ne zavisi od datoteke.',
            'Veza uvezena (Toad, SQL Developer) čiji alias nije bio u `tnsnames.ora` pronađenom pri uvozu zadržava alias i povezuje se čim se datoteka pronađe — izaberite njenu fasciklu u podešavanjima, bez novog uvoza.',
            '**Uvoz** datoteke `tnsnames.ora` (meni „Fajl” › Uvezi veze, ili ručno izabrana datoteka): jedna veza po aliasu, uz zajednički nalog po potrebi; „Zadrži TNS aliase”, ili direktne veze kada se isključi.',
          ],
        },
        { type: 'h', text: 'Deljenje sa kolegom' },
        {
          type: 'p',
          text: 'Meni veze › **Podeli…**: veza, i njena lozinka ako želite, **šifruje se** lozinkom za deljenje (predložena, može se izmeniti) i postaje tekst za kopiranje ili **QR kod** za prikaz ili čuvanje kao slika. Deljenje može da istekne posle 1 sata, 24 sata ili 7 dana. **Više veza** deli se zajedno: izaberite ih na početnoj strani pa **Podeli…**, ili meni fascikle › **Podeli veze iz fascikle…**.',
        },
        {
          type: 'list',
          items: [
            'Tekst ili QR kod pošaljite jednim kanalom, a **lozinku za deljenje drugim** (telefon, druga aplikacija za poruke): jedno bez drugog ne otkriva ništa.',
            'Za prijem: meni „+” › **Uvezi deljenje…** (ili meni „Fajl” na početnoj strani), pa nalepite tekst, otvorite primljenu datoteku, fotografiju ili snimak QR koda, ili nalepite kopiranu sliku. Tekst deljenja nalepljen direktno na početnu stranu takođe otvara ovaj prozor.',
            'Preko nekoliko veza deljenje je predugačko za QR kod: kopirajte tekst ili ga **sačuvajte kao datoteku**. Za deljenje više veza primaocu je potreban Datanuki 0.10 ili noviji.',
            'Od više primljenih veza označite one koje uvozite i po potrebi ih preimenujte; vraćaju se u svoju fasciklu. Tajna SSH tunela se nikad ne deli: primalac je sam unosi.',
            'Veza koju već imate (ranije primljena, čak i preimenovana, ili sa istom adresom i nalogom) **ažurira se** umesto da se doda drugi put: prozor kaže šta se menja, a vaš naziv, fascikla, oznake i zaštite ostaju. „Dodaj kao novu” čuva zasebnu kopiju.',
            'Primljena veza se prikazuje pre uvoza (lozinka se nikad ne prikazuje); pri uvozu njena lozinka odlazi u sistemski privezak ključeva.',
          ],
        },
        { type: 'h', text: 'Veze tima' },
        {
          type: 'p',
          text: '**Zbirka** veza u fascikli koju tim deli: klon Git repozitorijuma, mrežna ili sinhronizovana fascikla. Meni „Fajl” na početnoj strani › **Veze tima…**: izaberite fasciklu, pa napravite zbirku ili je otvorite tajnom frazom tima, koja se čuva u sistemskom privesku ključeva.',
        },
        {
          type: 'list',
          items: [
            'Sve je šifrovano, i nazivi i serveri: sama fascikla ne otkriva ništa. Uz Git, Datanuki upisuje fajlove; slanje (commit, push) ostaje na vama.',
            '**Objavi u zbirci tima…**: meni veze ili fascikle, ili izbor na početnoj strani. Lozinke se šalju samo ako to tražite; bez njih svako zadržava svoj nalog. Tajna SSH tunela i Salesforce ovlašćenje se nikad ne šalju.',
            'Zbirka se ponovo čita pri pokretanju i pri povratku na prozor. Dugme na početnoj strani broji novosti; ništa se ne primenjuje bez vas: označite veze koje treba dodati ili ažurirati.',
            'Veza koju ste izmenili je istaknuta: objavite svoju verziju ili preuzmite verziju tima. Ako je kolega u međuvremenu objavio, ništa se ne prepisuje: zbirka se ponovo čita.',
            'Neko napušta tim: **Promeni tajnu frazu…** ponovo šifruje sve. Promenite i lozinke baza, koje je možda zadržao.',
          ],
        },
        { type: 'h', text: 'Provera' },
        {
          type: 'p',
          text: '„Proveri veze” (meni „Alati” na početnoj strani, meni fascikle) otvara pa zatvara veze: prikazuje one koje odgovaraju, one sa greškom i one kojima nedostaje lozinka (ne pokušavaju se, da se nalog ne bi zaključao). „Testiraj” u prozoru veze daje isti rezultat, koji se pri čuvanju zadržava za vezu.',
        },
        {
          type: 'tip',
          text: 'Oracle: **tekuća šema** veze služi aplikativnim nalozima čiji su objekti u drugoj šemi; podrazumevano se u stablu prikazuje samo ta šema.',
        },
      ],
    },
    editor: {
      title: 'SQL editor',
      summary: 'Pisanje, izvršavanje i pronalaženje upita.',
      keywords:
        'radni list skripta izvršavanje dovršavanje definicija formatiranje velika slova fajl sql pretraga autocomplete format',
      blocks: [
        { type: 'h', text: 'Izvršavanje' },
        {
          type: 'table',
          head: ['Radnja', 'Prečica'],
          rows: [
            ['Naredba pod kursorom ili izbor', '{key:run}'],
            ['Isto, bez ograničenja broja redova', '{key:runAll}'],
            ['Cela skripta (izlazna konzola)', '{key:runScript}'],
            ['Otkazivanje upita u toku', '{key:cancel}'],
          ],
        },
        {
          type: 'p',
          text: 'Naredba koju će {key:run} izvršiti **uokvirena** je na margini. Istorija svake veze čuva izvršene naredbe.',
        },
        {
          type: 'p',
          text: '`;` nije obavezan: **prazan red** razdvaja dve naredbe, kao i red koji **počinje novu naredbu** (`SELECT`, `INSERT`, `UPDATE`…). Naredba se nikada ne seče na pola: prazan red posle zareza ili `AND`, pre `FROM`, `WHERE` ili `UNION`, unutar zagrada, `INSERT … SELECT`, `CREATE … AS SELECT`, `WITH … SELECT`, PL/SQL blokovi i procedure (koji zadržavaju `/` ili `GO`). Navikli ste na Toad? Podešavanja › Editor › **Prazan red završava naredbu**, isključeno: prazan red je samo razmak, naredbu završavaju samo `;`, `/`, `GO` ili nova naredba na početku reda.',
        },
        { type: 'h', text: 'Brže pisanje' },
        {
          type: 'list',
          items: [
            '**Automatsko dovršavanje prema klauzuli**: kolone posle `SELECT`, `WHERE`, `SET`, tabele posle `FROM` ili `JOIN`, i uslovi `ON` predloženi na osnovu stranih ključeva ({key:complete} da ga otvorite).',
            "**Vrednosti kolona**: u `WHERE Marka = '`, `<>`, `LIKE` ili `IN ('…', '`, vrednosti kolone pročitane iz tabele (različite, sortirane, najviše 100, filtrirane po otkucanom početku bez obzira na velika slova i dijakritike: `dor` nalazi „Đorđević”); bez navodnika, {key:complete} umeće celu vrednost. Podešavanja › Editor › **Predlaži vrednosti kolona**.",
            '**Složene ključne reči** nude se u celini: `ORD` nudi `ORDER BY`, `INN` `INNER JOIN`, `LEFT OU` `LEFT OUTER JOIN`, `IS N` `IS NULL` / `IS NOT NULL`… (i one svake baze: `CONNECT BY`, `CROSS APPLY`, `ON CONFLICT`…).',
            'Oracle: **pogledi rečnika podataka** (`USER_TABLES`, `ALL_OBJECTS`, `DBA_USERS`, `V$SESSION`…) i njihove kolone, posle tabela šeme.',
            '**Funkcije, procedure i paketi** tekuće šeme, umetnuti sa parametrima koje treba popuniti (Tab).',
            '**Odlazak na definiciju**: {key:mod} + klik na podvučen naziv objekta, ili {key:definition}. Tabela se otvara u svom dizajneru, u radnom listu kartice (dugme „DDL skripta” za njen CREATE TABLE); pogled ili rutina, u svom kodu.',
            '**Struktura** (meni panela, desno): struktura radnog lista, kao Outline u DBeaver-u — za PL/SQL, jedinice, procedure i funkcije sa parametrima, deklaracije (promenljive, konstante, kursori, tipovi, izuzeci), blokovi, uslovi (IF / ELSIF / ELSE, petlje, CASE), rukovaoci izuzecima i upiti u kodu; za upit, njegove klauzule (WITH, kolone SELECT-a, FROM i spajanja sa ON, uslovi WHERE-a, GROUP BY, HAVING, ORDER BY). Klik postavlja kursor na element; element pod kursorom je istaknut; polje za pretragu, raširi ili skupi sve.',
            '**Formatiranje** izbora ili naredbe prema bazi: {key:format}.',
            '**Definicija objekta**: klik na paket, proceduru, funkciju, okidač, sekvencu, tip… u stablu objekata prikazuje njegov kod u **listu za pregled** (naslov kurzivom), koji preuzima sledeći objekat; dvoklik, izmena ili izvršavanje ga zadržava. Oracle: paket ili tip se širi na **Spec** i **Body**; iznad koda prelazite sa jednog na drugi ili prikazujete oba.',
            '**Skupljanje koda**: strelice pored brojeva redova skupljaju upit, funkciju, blok, petlju, uslov, zagrade ili komentar; {key:foldToggle} za odeljak ispod kursora, {key:foldAll} za skupljanje svega, {key:unfoldAll} za širenje svega (i na traci alata).',
            '**Nazivi objekata u boji** (Podešavanja › Editor › **Nazivi objekata**): tabele, pogledi, paketi, procedure, sekvence… dobijaju boju svoje vrste iz stabla objekata, sa ikonom ako želite. Alijasi, promenljive i kolone istog naziva ostaju bez boje.',
            '**Ključne reči velikim slovima** tokom kucanja (Podešavanja › Editor).',
            '**Pretraga** {key:find} i **zamena** {key:replace} (velika i mala slova, cela reč, regularni izraz).',
          ],
        },
        { type: 'h', text: 'Radni listovi i fajlovi' },
        {
          type: 'list',
          items: [
            '**Sačuvani radni listovi** ({key:save}): vezani za svoju vezu, raspoređeni u fascikle, zakačeni na karticu veze.',
            '**.sql fajlovi** ({key:open}): otvaraju se na kartici „Fajlovi” sa bojenjem sintakse svog dijalekta i čuvaju u izvornom kodiranju; „Poveži sa konekcijom…” da biste ih izvršili.',
          ],
        },
      ],
    },
    results: {
      title: 'Rezultati',
      summary: 'Mreža, izvoz, izmena podataka, odeljci, formule i grafikoni.',
      keywords:
        'mreža izvoz excel csv json sql markdown insert izmena filter kolona širina redosled zapis odeljci grupisanje formule zbir grafikon mapa poređenje boja grid export chart',
      blocks: [
        {
          type: 'p',
          text: 'Svaki upit ima svoju **karticu rezultata**: drugi upit, ili isti izmenjen, otvara novu; **isti upit** izvršen ponovo (razmaci se ne računaju) **ažurira svoju karticu** umesto da otvori još jednu. **Zakačite** rezultat (čioda pored dugmeta Ponovi, ili meni kartice) da biste ga zadržali: isti upit tada otvara drugu karticu, za poređenje pre i posle. Mreža se sortira, menja joj se veličina, kopira se (vrednost, red, kolona, kao INSERT) i izvozi (dugme **Izvoz**) u **Excel**, **CSV**, **JSON**, **Parquet** (tipizovane kolone, komprimovano), **SQL** (jedna INSERT naredba po redu, za tabelu po izboru) ili **Markdown**. Kada mreža nije pročitala sve, **Svi redovi** ponovo čita upit i upisuje ga kako stiže, bez ograničenja i bez prolaska kroz mrežu (prikazan napredak, dugme Zaustavi; Excel staje na 1.048.575 redova). Cela tabela ili pogled se izvozi iz menija stabla (**Izvezi…**).',
        },
        {
          type: 'list',
          items: [
            '**Svi redovi**: rezultat je ograničen podešavanjima; „**+N redova**” učitava sledećih N redova (N: broj redova iz podešavanja), a „Svi redovi” učitava sve preostalo ({key:runAll}). Kod PostgreSQL-a, SQL Servera i Oracle-a čitanje se **nastavlja tamo gde je stalo**, bez ponovnog izvršavanja upita, dok ga baza drži otvorenim: najviše minut za PostgreSQL, 30 sekundi za SQL Server (čitanje na čekanju tamo drži zaključavanja), četvrt sata za Oracle, a za prva dva do sledeće naredbe u kartici. Posle toga, i kod ostalih baza, upit se ponovo izvršava sa većim ograničenjem. Za dug upit, dugme „1.000 redova” na traci radnog lista prelazi na „Svi redovi”: svako izvršavanje tog radnog lista tada odmah čita sve.',
            '**Izmena podataka** tabele koja sadrži svoj primarni ključ: dvoklik u ćeliju, redovi se dodaju ili brišu iz menija, skripta se prikazuje pre „Primeni”. Ponovno čitanje podataka (isti upit, „Ponovi upit”, filter ili sortiranje u „Izmeni podatke”) ili zatvaranje (rezultat, list, kartica, aplikacija) pita pre odbacivanja izmena koje nisu primenjene.',
            '**Lepljenje iz tabele** (Excel, LibreOffice, CSV) u mrežu za izmenu: od izabrane ćelije, vrednosti zamenjuju postojeće ćelije, a višak redova postaje isto toliko novih redova; prvi red zaglavlja sa imenima kolona povezuje ih po imenu. Prepoznaju se brojevi „1 234,56”, datumi dd/mm/gggg, tačno / da; ništa se ne upisuje pre „Primeni”.',
            '**Dnevnik izmena**: svako „Primeni” (mreža, „Izmeni podatke”, lepljenje) upisuje se u panel Istorija › Izmene, po vezi: tabela, izmenjeni, dodati i obrisani redovi, poslate naredbe i skripta za poništavanje izračunata iz vrednosti pročitanih pre izmene. „Otvori poništavanje u radnom listu” daje je na pregled pre izvršavanja; ono što se ne može vratiti (ključ koji generiše baza, maskirana kolona) je označeno. U listu „Izmeni podatke”, dugme **Dnevnik** prikazuje dnevnik njegove tabele.',
            '**Uređivač prema tipu**: polje za potvrdu za logičku vrednost (jedan klik ga čekira ili odčekira), kalendar za datum (sa vremenom ili bez), vreme, provereni broj (nečitljiv unos se odbija); datum sa vremenskom zonom ostaje tekst.',
            '**Filteri po koloni**: levak u zaglavlju (kad je pokazivač iznad njega, ili „Filtriraj kolonu…” u meniju) zadržava redove koji ispunjavaju uslov (sadrži, počinje sa, =, ≠, <, >, između, prazno…) ili čija je vrednost označena na listi; „Filtriraj po ovoj vrednosti” i „Isključi ovu vrednost” u meniju ćelije. Filteri se sabiraju i navedeni su iznad mreže; važe za pročitane redove, bez ponovnog izvršavanja upita.',
            '**Širine i redosled kolona**: prevlačenje zaglavlja pomera kolonu; dvoklik na njegovu desnu ivicu je prilagođava sadržaju. Raspored se pamti po upitu (po tabeli u „Izmeni podatke”) i vraća pri sledećem izvršavanju; „Prvobitne širine i redosled” u meniju ga zaboravlja. Kopiranje prati prikazani redosled.',
            '**Zapis**: za veoma široku tabelu, dugme „Zapis” na vrhu rezultata, dvoklik na broj reda ili „Prikaži kao zapis” prikazuju samo jedan red, polja jedno ispod drugog: ← i → prelaze sa reda na red, ↑ i ↓ sa polja na polje; polje se traži po imenu, prazna se sakrivaju, vrednost se menja kao u mreži.',
            '**Odeljci**: meni zaglavlja kolone › „Grupiši po…”; redovi su okupljeni pod trakama koje se rašire, bez diranja upita.',
            '**Kada pređete na drugi list** (ili rezultat, Konzolu, grafikon…), rezultat zadržava sortiranje, filtere, odeljke, izbor i položaj: upit se ne izvršava ponovo. Ponovno izvršavanje istog upita zadržava sortiranje, filtere i odeljke.',
            '**Profil kolone** (meni zaglavlja): redovi, NULL, različite vrednosti („sve jedinstvene”), minimum, maksimum, prosek, dužine tekstova, najčešće vrednosti i raspodela brojeva ili datuma, na pročitanim redovima; „Ceo rezultat” ga izračunava u bazi kada je rezultat skraćen. U „Izmeni podatke”, klik na vrednost filtrira po njoj. Maskirana kolona: samo brojanja.',
            '**Formule u podnožju mreže**: klik na podnožje kolone (broj, zbir, prosek, minimum, maksimum…).',
            '**Uslovno formatiranje**: meni zaglavlja › boje prema vrednosti, trake podataka, skale.',
            '**Grafikon i mapa**: dugmad na vrhu rezultata; mapa čita geografsku širinu / dužinu ili geometrije (WKT, GeoJSON, WKB).',
            '**Ponovi upit**: dugme ↻ na traci rezultata ponovo izvršava naredbu koja ga je dala, čak i ako se editor u međuvremenu promenio (tekst u opisu, parametri iz radnog lista); novi rezultat zamenjuje stari.',
            '**Poređenje dva rezultata**: zadržite jedan rezultat (A), ponovo izvršite upit ili promenite bazu, pa uporedite (B).',
            '**Putovanje kroz vreme** (Oracle Flashback, temporalne tabele SQL Servera, verzionisane tabele MariaDB-a): „Istorija reda” u meniju ćelije (uzastopne verzije, izmenjene vrednosti istaknute); „Uporedi sa prošlošću…” u meniju Uporedi (upit ponovo pročitan pre 15 min, 1 h… ili na datum, poređen sa trenutnim rezultatom). Oracle: pravo FLASHBACK, istorija ograničena UNDO zadržavanjem.',
            '**Dugački tekstovi** (CLOB, NCLOB, LONGTEXT, XML, JSON, nvarchar(max), tekstovi u više redova): dugme levo od vrednosti ili dvostruki klik otvaraju preglednik, obojen prema prepoznatom (JSON, XML, HTML, SQL, Markdown) ili izabranom jeziku; „Formatiraj” uvlači tekst, „Pregled” prikazuje formatiran Markdown tekst. U izmenjivoj mreži tekst se tu menja i primenjuje na ćeliju, zajedno sa ostalim izmenama.',
            '**Datumi sa zonom** (timestamptz, TIMESTAMP WITH (LOCAL) TIME ZONE, datetimeoffset): prikazani po vremenu računara sa njegovim pomakom, sačuvana vrednost u opisu; podešavanje „Datumi sa zonom u vremenskoj zoni računara” ih prikazuje kako su sačuvani.',
            "**Binarne vrednosti** (BLOB, RAW, bytea, varbinary): ćelija pokazuje vrstu sadržaja i veličinu (PNG slika, PDF dokument, Word dokument, Excel radna sveska, tekst…); kratka vrednost (najviše 64 bajta: heš, GUID u RAW(16)…) prikazuje se heksadecimalno, kao u SQL Developeru ili SSMS-u (bez `0x` za Oracle), a vrsta i veličina u opisu alatke; „Kopiraj vrednost” ({key:copy}) je kopira kako je prikazana, a „Kopiraj kao INSERT” ili kao listu je upisuje kao binarni literal baze (`HEXTORAW('…')`, `0x…`, `X'…'`). Dugme levo, dvostruki klik ili „Prikaži sadržaj…” u meniju otvaraju preglednik: slika (uvećanje i rotacija klizačima, uvećanje i točkićem miša uz Ctrl); dokument (PDF iscrtan u aplikaciji, Word i OpenDocument kao formatiran tekst, Excel i Calc radne sveske kao tabele, prezentacije po slajdovima, čitaju se i stari formati .doc, .xls i .ppt, datoteke ZIP arhive, formatiran Markdown); imejl .eml ili .msg (zaglavlja, poruka prikazana bez skripti i spoljnih slika, prilozi za čuvanje); tekst u izabranom kodiranju; heksadecimalno. Sadržaj se kopira, čuva u datoteku ili otvara aplikacijom sistema. Drugo dugme ćelije odmah čuva datoteku, pod imenom iz susedne kolone (`FILE_NAME`, `FILENAME`…) kada postoji. Upit nad jednom tabelom sa primarnim ključem ne čeka dokumente: mreža pokazuje njihovu veličinu i vrstu, a sadržaj se čita pri otvaranju (osim za DuckDB).",
            '**Oznake kodova**: kada numerička kolona ili kolona kratkih kodova opisuje svoje vrednosti, u komentaru (`1 = Stalni, 2 = Na određeno`, `1:Stalni`, ili obrnuto `Stalni:1`) ili u CHECK ograničenju (`IN (0 /* Nacrt */, 1 /* Odobreno */)`), svaka ćelija prikazuje oznaku pored koda; ceo spisak je u opisu zaglavlja. Velika i mala slova u nazivu tabele u upitu nisu bitna.',
            '**Povezani zapis**: kolona stranog ključa je označena u zaglavlju; dugme levo od vrednosti otvara referencirani zapis, koji se čita tek tada, a njegovi ključevi vode dalje.',
            '**Izmeni podatke** (meni tabele ili pogleda): radni list bez SQL editora, mreža za izmenu preko cele visine. Iznad: slobodan uslov (WHERE, Enter za primenu), filteri po koloni (=, ≠, <, >, sadrži, počinje sa, među, između, prazno…, koji se mogu isključiti bez gubljenja), sortiranje u bazi (klik na zaglavlje); „Filtriraj po ovoj vrednosti” ili „Isključi ovu vrednost” u meniju ćelije. Za tabelu sa datumima, **traka** prikazuje broj redova po satu, danu, nedelji, mesecu ili godini (sa filterima): prevlačenje preko stubića bira opseg. „Kao upit” otvara sastavljeni upit u SQL radnom listu.',
            "**Izbor kao u tabeli**: prevlačenje preko ćelija, Shift + klik ili Shift + strelice za opseg, klik na broj reda za ceo red (Shift + klik: više redova), „Izaberi kolonu“ u meniju zaglavlja, {key:selectAll} za sve. {key:copy} kopira izbor bez otvaranja unosa (jedna ćelija: njena vrednost; više: tabela koja se nalepi takva kakva je u Excel); traka ispod mreže daje broj ćelija, zbir, prosek, minimum i maksimum brojeva, i kopira i sa nazivima kolona; meni izbora ga kopira kao listu `'a', 'b'`. U mreži koja se menja, Delete postavlja izbor na NULL, desni klik na izbor ili na brojeve redova **briše**, vraća ili duplira sve njegove redove (zatim se primenjuje), a lepljenje počinje od njegovog gornjeg levog ugla.",
            '**Pretraga** u mreži: {key:find}.',
          ],
        },
      ],
    },
    dataFiles: {
      title: 'Datoteke sa podacima',
      summary: 'Upiti u SQL-u nad CSV, JSON, Parquet ili Excel datotekama, bez uvoza.',
      keywords:
        'csv tsv json jsonl parquet excel xlsx ods radna sveska datoteka podaci duckdb prevuci spajanje radionica priključi attach postgres mysql sqlite',
      blocks: [
        {
          type: 'p',
          text: 'Prevucite **CSV, TSV, JSON, Parquet ili Excel / OpenDocument** datoteke na prozor, ili izaberite „Otvori datoteku sa podacima…” (meni Fajl na početnoj strani, meni aplikacije, paleta komandi): otvaraju se u kartici **Datoteke sa podacima**, DuckDB bazi u memoriji.',
        },
        {
          type: 'list',
          items: [
            'Svaka datoteka postaje **pogled** sa njenim imenom (`prodaja 2024.csv` → `prodaja_2024`) koji ponovo čita datoteku pri svakom upitu; radna sveska daje po jednu **tabelu** za svaki neprazan list (`Budzet_Troskovi`…), sa kolonama tipiziranim prema ćelijama.',
            'Početni upit se otvara u radnom listu; stablo objekata i automatsko dovršavanje prikazuju kolone, kao za bazu.',
            'Više datoteka u istoj kartici se **spaja**: `SELECT … FROM prodaja p JOIN kupci k ON k.id = p.kupac`. Datoteka prevučena dok je ova kartica prikazana dodaje se u nju.',
            'Kartica čuva spisak svojih datoteka i ponovo ih otvara pri pokretanju; premeštena ili obrisana datoteka se prijavljuje, pa uklanja sa spiska.',
            'Konekcija „Datoteke sa podacima” pravi se sa prvom otvorenom datotekom i prikazuje se na početnoj strani; klik ponovo otvara karticu.',
          ],
        },
        {
          type: 'tip',
          text: 'Datoteke ne traže nikakvo preuzimanje: DuckDB čitači za CSV, JSON i Parquet ugrađeni su u Datanuki (radne sveske čita sam Datanuki). Rezultat se izvozi u **Parquet** dugmetom Izvezi.',
        },
        { type: 'h', text: 'Radionica „Lokalni podaci”' },
        {
          type: 'p',
          text: '„Otvori radionicu „Lokalni podaci”” (meni Fajl na početnoj strani, meni aplikacije, paleta) otvara DuckDB bazu **sačuvanu na ovom računaru**, u fascikli podataka Datanukija: datoteke prevučene u nju ostaju kao pogledi, a `CREATE TABLE prodaja_2024 AS SELECT …` čuva rezultat od jedne sesije do druge.',
        },
        { type: 'h', text: 'Priključene baze' },
        {
          type: 'p',
          text: 'U kartici „Datoteke sa podacima” ili u radionici, dugme stabla **Priključi bazu…** (ili paleta) priključuje sačuvanu **PostgreSQL, MySQL, MariaDB, SQLite ili DuckDB** konekciju, uvek **samo za čitanje**: jedan upit tada spaja produkcionu tabelu sa CSV-om, ili dve baze međusobno.',
        },
        {
          type: 'list',
          items: [
            'Baza se čita pod imenom izvedenim iz konekcije: `SELECT … FROM prodaja.public.porudzbine p JOIN kupci_csv k ON …`; njena podrazumevana šema piše se i `prodaja.porudzbine`. Stablo prikazuje njene šeme kao `prodaja.public`.',
            'Lozinku Datanuki čita iz priveska ključeva i predaje je DuckDB-u kroz privremenu tajnu, odmah obrisanu: ne pojavljuje se ni u upitima ni u `duckdb_secrets()`. Koristi se SSH tunel konekcije.',
            'PostgreSQL, MySQL / MariaDB i SQLite traže **DuckDB proširenje**, koje ne dolazi uz Datanuki: preuzima se jednom (extensions.duckdb.org), **uz vašu saglasnost**, pa čuva na računaru.',
            'Konekcija sa **maskiranim** podacima nikad se ne priključuje (DuckDB bi ih čitao nemaskirane); Oracle i SQL Server se ne priključuju (nema DuckDB proširenja).',
            'Kartica čuva svoje priključene baze i ponovo ih priključuje pri sledećem otvaranju.',
          ],
        },
      ],
    },
    copy: {
      title: 'Kopiranje između konekcija',
      summary: 'Kopiranje tabela ili rezultata u drugu bazu, iz jednog tipa u drugi.',
      keywords:
        'kopiraj kopiranje tabela rezultat druga konekcija baza prenos migracija odredišna šema oracle postgres sqlite duckdb',
      blocks: [
        {
          type: 'p',
          text: '**Kopiraj u drugu konekciju…** (meni tabele ili pogleda, meni fascikle Tabele za izbor više njih, dugme pored Izvoza za rezultat) upisuje redove u drugu sačuvanu bazu, čak i drugog tipa: Oracle tabelu u PostgreSQL, rezultat u radionicu „Lokalni podaci”…',
        },
        {
          type: 'list',
          items: [
            'Izaberite **odredište** (konekciju i šemu), označite tabele i po potrebi promenite njihove nazive. Tabela koja ne postoji se **pravi**; ako postoji, redovi joj se **dodaju** ili zamenjuju njene („Isprazni, pa kopiraj”), a kolone se uparuju po nazivu, bez obzira na velika slova i akcente.',
            '**Napravljena tabela**: tipovi prevedeni u tipove odredišne baze, komentari i jednostavne podrazumevane vrednosti; po izboru primarni ključ i numerisanje, indeksi i ograničenja, strani ključevi između tabela koje se kopiraju zajedno. „Prikaži skriptu” je pokazuje pre kopiranja; ono što nema ekvivalent se prijavljuje.',
            '**Sve ili ništa** po tabeli: greška ili „Zaustavi” ne ostavlja nijedan red, ni napola popunjenu tabelu. Tabele idu redosledom svojih stranih ključeva; kopiranje staje na prvoj koja ne uspe.',
            'Redovi prolaze **tokom čitanja** iz jedne baze u drugu, bez ograničenja i bez prolaska kroz mrežu. Za rezultat se ceo upit ponovo čita.',
            'Konekcija **samo za čitanje** nikada nije odredište; **produkciona** konekcija traži potvrdu. Kolone **maskirane** na izvoru kopiraju se maskirane, nikada u čistom obliku.',
          ],
        },
      ],
    },
    subset: {
      title: 'Izdvajanje povezanih redova',
      summary: 'Nekoliko redova i sve što ide uz njih, anonimizovano, u skriptu ili drugu bazu.',
      keywords:
        'izdvoji izdvajanje podskup test podaci uzorak anonimizacija gdpr lični podaci strani ključevi insert skripta subset',
      blocks: [
        {
          type: 'p',
          text: '**Izdvoji povezane redove…** (meni tabele, ili desni klik na izabrane redove rezultata koji se može menjati) obnavlja slučaj iz produkcije u test bazi: početne redove, one na koje ukazuju njihovi strani ključevi i, po izboru, one koji od njih zavise (porudžbine kupca, zatim njihove stavke).',
        },
        {
          type: 'list',
          items: [
            '„**Pronađi redove**” prikazuje dostignute tabele i broj redova svake; još ništa nije upisano. Poništite oznaku tabele koja zavisi od prethodnih da je izostavite, ili promenite ograničenje „Po zavisnoj tabeli” (**+** znači da je dostignuto). Redovi na koje ukazuje strani ključ uvek se uzimaju, inače se ništa ne bi moglo upisati.',
            '**Osetljive kolone**: imena, e-adrese, telefoni, adrese, IBAN… prepoznaju se po nazivu ili obliku vrednosti i zamenjuju izmišljenim, ali verovatnim vrednostima. **Pregledajte listu**: za svaku kolonu možete izabrati zamenu ili zadržati vrednost; ono što nije prepoznato upisuje se otvoreno.',
            'Ista vrednost u jednom izdvajanju uvek dobija istu zamenu, a strani ključ prati kolonu na koju ukazuje: veze i grupisanja zadržavaju smisao. Ključ zamene se bira nasumično, pa zaboravlja: ništa ne vodi nazad do pravih vrednosti.',
            '**Odredište**: SQL skripta (INSERT redosledom stranih ključeva, u transakciji, sa CREATE TABLE ako to tražite) ili druga konekcija, čak i drugog tipa; tabele kojih nema tamo se prave, a redovi čiji ključ već postoji mogu ostati kakvi jesu.',
            '**Sve ili ništa**: greška ili „Zaustavi” ne upisuje nijedan red i ne ostavlja datoteku. Prave vrednosti koje se zamenjuju nikad ne prolaze kroz datoteku. Kolona **maskirana** na konekciji nikad se ne upisuje otvoreno.',
            'Tabela bez primarnog ključa i jedinstvenog indeksa ne može se pratiti, a Datanuki ne zna za veze koje nijedan strani ključ ne navodi. Tabele druge šeme koje ukazuju na ove traže se samo ako je i ta šema dostignuta.',
          ],
        },
      ],
    },
    params: {
      title: 'Parametrizovani upiti',
      summary: 'Izvršavanje upita preuzetog iz dnevnika, bez njegovih vrednosti.',
      keywords:
        'parametar oznaka :naziv @naziv ? $1 dnevnik log ef core hibernate vrednosti parameters',
      blocks: [
        {
          type: 'p',
          text: 'Upit kopiran iz dnevnika često umesto vrednosti sadrži **oznake**: `:naziv`, `:1`, `@naziv`, `?` ili `$1`. Datanuki ih prepoznaje pri izvršavanju, jednom traži njihove vrednosti, a zatim ih čuva uz radni list.',
        },
        {
          type: 'list',
          items: [
            'Svaka vrednost ima **vrstu**: tekst, broj, datum, NULL ili sirovi SQL izraz, zapisan prema bazi.',
            'Panel **Parametri** navodi oznake radnog lista i njihove vrednosti, koje možete promeniti pre sledećeg izvršavanja.',
            '„**Pročitaj vrednosti iz dnevnika**”: nalepite izvod iz dnevnika (EF Core, EF6, Hibernate, Spring, PostgreSQL); vrednosti se preuzimaju po nazivu.',
          ],
        },
        { type: 'h', text: 'Izbor vrednosti iz baze' },
        {
          type: 'p',
          text: 'Kada se parametar poredi sa **stranim ključem** (`WHERE SqlScriptKey = :key`), dugme na kraju polja otvara listu redova referencirane tabele: ključ i čitljivu kolonu (`ScriptName`). Izbor reda upisuje njegov ključ u parametar, sa odgovarajućom vrstom. Isto važi za **primarni ključ** tabele iz upita.',
        },
        {
          type: 'list',
          items: [
            'Redovi se čitaju tek kada se lista otvori (najviše 200); kucajte da pretražite bazu, i u čitljivoj koloni i u ključu.',
            'Čitljiva kolona se pogađa (`…Name`, `Label`, `Title`, `Code`…); promenite je na vrhu liste, čuva se za tabelu.',
            'Vrednost se uvek može uneti ručno.',
          ],
        },
        {
          type: 'code',
          title: 'Primer',
          code: 'SELECT * FROM porudzbine\nWHERE kupac_id = :kupac AND datum_porudzbine >= :od',
        },
        {
          type: 'tip',
          text: 'Upit koji je stvarno izvršen, zajedno sa vrednostima, pojavljuje se u konzoli i istoriji.',
        },
      ],
    },
    snippets: {
      title: 'Isečci',
      summary: 'Šabloni upita za višekratnu upotrebu, sa poljima za popunjavanje.',
      keywords: 'isečak šablon model fascikla boja prevlačenje polje snippet template',
      blocks: [
        {
          type: 'p',
          text: 'Isečak je šablon upita: umeće se jednim klikom u radni list ili ga automatsko dovršavanje nudi pod njegovim nazivom. Njegova polja `${naziv}` zatim se popunjavaju pomoću Tab (polja istog naziva menjaju se zajedno).',
        },
        {
          type: 'code',
          title: 'Isečak „Duplikati u koloni”',
          code: 'SELECT ${kolona}, COUNT(*) AS broj\nFROM ${tabela}\nGROUP BY ${kolona}\nHAVING COUNT(*) > 1',
        },
        {
          type: 'list',
          items: [
            '**Opseg**: sve baze, jedna vrsta baze (sve Oracle veze…) ili samo jedna veza.',
            '**Stablo kojim se upravlja iz panela**: desni klik bilo gde da napravite fasciklu, podfasciklu ili isečak, preimenujete, **obojite fasciklu** ili obrišete.',
            '**Prevlačenje**: isečak ili fascikla se prevlači na drugu fasciklu, ili ispod liste da se izvadi iz svoje fascikle.',
            '**Redosled**: na svakom nivou prvo podfascikle pa isečci, sortirani po nazivu, poslednjoj izmeni ili datumu dodavanja (dugme za sortiranje u panelu).',
            '**Izgled**: ikona sa liste ili emodži, i boja, u prozoru isečka; boja se menja i desnim klikom.',
            '**Dopuni iz trenutne šeme** (polje iznad upita, pamti se): automatsko dopunjavanje tabelama, kolonama i rutinama trenutne šeme kartice iz koje je prozor otvoren, bez obzira na bazu kojoj je isečak namenjen; nepovezana kartica: „Poveži se” pored. Neoznačeno: samo ključne reči.',
            '**Parametri**: napišite `${naziv}` tamo gde se vrednost menja (dugme **Umetni parametar** u prozoru); pri umetanju se svaki parametar redom izdvaja (Tab prelazi na sledeći), isti naziv se popunjava svuda odjednom, `${1:naziv}` određuje redosled.',
            '**Dupliraj** (desni klik na isečak, lični ili timski): kopija se otvara u prozoru, da se sačuva u **Moji isečci** ili u **timskoj biblioteci** kada je podešena.',
            '**Napiši uz AI** (prozor isečka, kada je AI pomoć uključena): opišite željeni upit, AI ga piše u editoru sa parametrima `${naziv}` za vrednosti koje se unose i daje naziv isečku ako ga još nema. Otvoren iz kartice iste baze, poznaje strukturu njene šeme (nikada podatke).',
            '„Isečak od izbora” preuzima izbor ili naredbu pod kursorom.',
          ],
        },
        { type: 'h', text: 'Timska biblioteka' },
        {
          type: 'list',
          items: [
            'Podešavanja › Editor › **Timska biblioteka** (ili desni klik u panelu): fascikla deljenih isečaka, obično **klon Git repozitorijuma**. Njeni isečci pojavljuju se u odeljku „Tim” panela i u automatskom dovršavanju.',
            'Jedna `.sql` datoteka po isečku, njene podfascikle kao fascikle; opciono zaglavlje u komentarima: `-- name:`, `-- provider:` (oracle, sql-server…), `-- description:`, `-- icon:`, `-- color:`.',
            'Izmena, pravljenje ili brisanje timskog isečka direktno piše datoteku: **commit i push radite sami** preko Git-a ili Gitsune (Datanuki ne ugrađuje Git). Posle `git pull`, biblioteka se ponovo čita pri povratku na prozor (ili dugmetom ⟳).',
            '„Objavi u timskoj biblioteci” kopira lični isečak u fasciklu; „Kopiraj u moje isečke” radi obrnuto, da ga zadržite za sebe.',
            '**Ili u zajedničkoj bazi** (izvor „Baza podataka” istog podešavanja): sačuvana veza i tabela (podrazumevano `DATANUKI_SNIPPETS`, pravi je „Napravi tabelu”). Bez Git-a: izmena je odmah vidljiva svima; ako je kolega u međuvremenu izmenio isti isečak, biblioteka se ponovo čita i ništa se ne prepisuje.',
          ],
        },
      ],
    },
    panels: {
      title: 'Paneli i raspored',
      summary: 'Postavite panele gde želite, kao u Visual Studiju.',
      keywords:
        'dock usidravanje zona grupa kartica raspored prevlačenje layout lakši prikaz sporo glatko udaljena radna površina rdp virtuelna mašina server grafička kartica godišnja doba praznici božić nova godina uskrs zima proleće leto jesen sneg pahulje latice lišće svici tema hemisfera pravoslavni logo dodatak',
      blocks: [
        {
          type: 'p',
          text: 'Objekti, radni listovi, isečci, dijagrami, rezultati, konzola, plan, istorija, parametri i AI asistent su **paneli koji se usidravaju**. Postoje četiri zone: levo, desno, ispod editora i skroz dole, preko cele širine.',
        },
        {
          type: 'list',
          items: [
            '**Prevucite karticu** panela: pojavljuju se vodiči (ivice prozora, kompas u sredini i u sredini svake grupe) da ga usidrite na drugo mesto ili otvorite pored drugog panela.',
            '**Prozori** (svi: preglednici, dizajneri, isečci, uvozi, potvrde…): uvećavaju se dugmetom u naslovu ili dvostrukim klikom na njega, a menjaju veličinu povlačenjem donjeg desnog ugla (dvostruki klik na ugao: prvobitna veličina); izabrana veličina se pamti. Njihova glavna oblast — SQL polje, lista, pregled, skript — prati visinu prozora.',
            'Zona sadrži jednu ili više **grupa kartica**; ručica između dve grupe deli prostor.',
            '**Desni klik** na karticu: usidrite je, otvorite pored, zatvorite ili skupite njenu zonu.',
            'Prečice: {key:toggleObjects} (objekti), {key:toggleResults} (rezultati), {key:toggleConsole} (konzola), {key:toggleTerminal} (terminal).',
            'Dugme „Paneli” na traci sa alatkama: ponovo otvorite zatvoreni panel ili se vratite na prvobitni raspored.',
            '**Lakši prikaz** (Podešavanja › Izgled › Pristupačnost): bez zamućenja, velikih senki i animacija, da sve ostane glatko kada sve iscrtava procesor. **Automatski** ga uključuje bez grafičke kartice (virtuelna mašina, server) ili u sesiji udaljene radne površine; **Uključen** i **Isključen** ga nameću. Opis podešavanja kaže šta je otkriveno. Na Linuxu, bez grafičke kartice ili sa vlasničkim NVIDIA drajverom, Datanuki isključuje i DMABUF iscrtavanje WebKitGTK-a, izvor velikih usporenja (osim ako je `WEBKIT_DISABLE_DMABUF_RENDERER` već postavljena).',
            '**Prikaz za dodir** (Podešavanja › Izgled): veća dugmad, meniji i redovi, trake alata koje se pomeraju prstom. **Prema ekranu** ga uključuje na tabletu; laptop sa ekranom na dodir zadržava svoj izgled, osim uz **Uvek**. Prstom, **dug pritisak** otvara meni desnog klika.',
            '**Tablet**: u uspravnom položaju bočni paneli se otvaraju kao fioke preko editora, dugmadima sa obe strane listova. Iznad tastature na ekranu, traka daje SQL znakove, Tab, strelice i Izvrši. U rezultatima povucite **ručice** izbora da ga proširite. **Dug pritisak**, pa pokret bez podizanja prsta, prevlači tabelu, konekciju ili panel.',
          ],
        },
        { type: 'h', text: 'Paleta komandi i „Idi na…”' },
        {
          type: 'p',
          text: '{key:palette} (ili lupa gore desno) otvara **paletu komandi**: radnje aktivne kartice (sačuvaj, potvrdi, prekini vezu…) pa opšte, paneli, veze, otvoreni ili sačuvani radni listovi, objekti. {key:goTo} otvara **Idi na…**, bez komandi: tabele, pogledi, rutine i paketi već učitani iz povezanih kartica, radni listovi i veze. Pretraga je približna („oi” pronalazi `order_items`, akcenti se zanemaruju); „>” na početku ostavlja samo komande. **Enter** otvara (dizajner tabele, kod pogleda ili rutine), **Shift+Enter** čita podatke tabele ili pogleda; nedavno izabrane stavke dolaze prve.',
        },
        { type: 'h', text: 'Godišnja doba i praznici' },
        {
          type: 'p',
          text: 'Podešavanja › Izgled: **Godišnja doba tamna** i **Godišnja doba svetla** menjaju boje prema prilici dana: **Božić** (od 1. do 29. decembra), **Nova godina** (od 30. decembra do 2. januara), **Uskrs** (od Cveti do Uskršnjeg ponedeljka), inače godišnje doba (**zima**, **proleće**, **leto**, **jesen**, u vreme ravnodnevica i dugodnevica). Prati ih diskretno nebo: sneg koji se gomila na dnu prozora, konfete i vatromet, latice, svici ili lišće, koji se pomeraju pred mišem. Nikad se ne pokreće bez animacija ni u olakšanom prikazu, a podešavanje **Animirano nebo** ga isključuje uz zadržane boje. Bez obzira na temu, logo i ikona prozora nose dodatak prilike: kapu Deda Mraza, šešir za proslavu, zečje uši, vunenu kapu, venac od cveća, slameni šešir ili beretku (podešavanje **Sezonski logo**; ikona u Dock-u na macOS-u se ne menja). Odeljak **Godišnja doba i praznici**: izbor prilike umesto one po datumu, **hemisfera** (na jugu su godišnja doba obrnuta) i **kalendar praznika** (pravoslavni: Uskrs po julijanskom kalendaru, Božić 7. januara). U ovim temama krije se nekoliko iznenađenja: na vama je da ih pronađete.',
        },
      ],
    },
    transactions: {
      title: 'Transakcije',
      summary: 'Automatska ili ručna potvrda, potvrđivanje i poništavanje.',
      keywords:
        'commit rollback potvrdi poništi automatski ručno zatvaranje transakcija autocommit',
      blocks: [
        {
          type: 'p',
          text: 'Svaka kartica radi sa **automatskom** potvrdom (svaka naredba se odmah potvrđuje) ili **ručnom**: dugme „Auto / Ručno” na traci sa alatkama. Podrazumevano je **ručna** potvrda; podešavanja („Veze”) je menjaju za sve baze ili **po vrsti baze** (automatska za SQLite, ručna za Oracle…).',
        },
        {
          type: 'list',
          items: [
            '**Potvrda**: {key:commit}; **poništavanje**: {key:rollback} (kao u SQL Developeru).',
            'Značka označava nepotvrđene izmene.',
            '**Više listova istovremeno**: uz automatsku potvrdu, upit pokrenut dok drugi radi u kartici ide na dodatnu vezu (bez podešavanja napravljenih u listu, `ALTER SESSION`…); uz ručnu potvrdu, čitanje (SELECT) takođe ide tamo dok nijedna izmena ne čeka potvrdu; inače čeka na red, u istoj transakciji, i ekran to prikazuje. „Otkaži upit” zaustavlja samo upit tog lista; proteklo vreme se prikazuje tokom izvršavanja.',
            'Pre zatvaranja kartice, prekida veze ili **izlaska iz aplikacije**, Datanuki pita šta da uradi sa otvorenim transakcijama.',
          ],
        },
        {
          type: 'tip',
          text: 'Izmene napravljene u mreži rezultata prate transakciju kartice kada je potvrda ručna.',
        },
      ],
    },
    safeguards: {
      title: 'Produkcija i samo za čitanje',
      summary: 'Produkcione veze označene, rizične naredbe potvrđene, samo za čitanje.',
      keywords:
        'produkcija prod samo za čitanje zaštita update delete where truncate drop potvrda okruženje',
      blocks: [
        {
          type: 'p',
          text: 'U prozoru veze, **Okruženje** (razvoj, test, produkcija) i **Samo za čitanje** štite osetljive baze. Produkciona veza ima oznaku **PROD** na kartici i crvenu liniju ispod trake radnog lista.',
        },
        {
          type: 'list',
          items: [
            '**Produkcija**: pre slanja, rizične naredbe se prikazuju i potvrđuju — `UPDATE` ili `DELETE` bez `WHERE` (`WHERE` podupita se ne računa), `TRUNCATE`, `DROP`, `ALTER`, `GRANT` / `REVOKE`, i „Potvrdi” ({key:commit}) ručne transakcije. Skripta pokrenuta sa {key:runScript} traži jednu potvrdu za sve svoje rizične naredbe.',
            '**Samo za čitanje**: svaka izmena je odbijena (podaci, struktura, prava, izmene u mreži, dizajneri, uvoz, ponovno prevođenje). SQLite, PostgreSQL, MySQL i MariaDB to sprovode i u sesiji baze; drugde to sprovodi Datanuki.',
            '**Maskiranje podataka** (kartica Bezbednost veze, za demonstraciju ili bazu klijenta): Datanuki maskira vrednosti pre svakog prikaza, kopiranja, izvoza, poređenja ili slanja AI-ju — kolone čiji naziv označava lični ili tajni podatak (e-pošta, telefon, IBAN, lozinka, rođenje, adresa, ime…) ili čije vrednosti imaju taj oblik, i pravila po koloni (`EMAIL`, `*_PHONE`): sakrij potpuno, zadrži kraj, ili stabilan token (isti za istu vrednost tokom sesije). Maskirane kolone se ne menjaju; maskirani primarni ključ stavlja mrežu u samo čitanje. Nameće se na računaru promenljivom okruženja `DATANUKI_MASK=force`.',
            'Da biste ipak nešto izmenili, prihvatite „Dozvoli izmene na 15 min” ili kliknite na katanac u traci radnog lista: prikazuje se vreme isteka, a novi klik vraća režim samo za čitanje. I ponovno povezivanje ga vraća.',
            'Podešavanja › Izvršavanje i rezultati: **Potvrđuj rizične naredbe na svim vezama**, ne samo na produkciji.',
          ],
        },
        {
          type: 'tip',
          text: 'Izbor „Produkcija” daje i crvenu boju vezi koja je nema.',
        },
      ],
    },
    multiRun: {
      title: 'Izvršavanje na više baza',
      summary:
        'Isti skript na bazama fascikle, oznake ili izabranim jednu po jednu, simuliran pa primenjen.',
      keywords:
        'sqlplus @ @@ start datoteka paket licenca define accept više baza sve baze multi isporuka klijenti fascikla oznaka tag simuliraj simulacija primeni skript podešavanje',
      blocks: [
        {
          type: 'p',
          text: 'Za aplikaciju koja radi na više baza (po jedna za klijenta ili zemlju), smestite njihove konekcije u **fasciklu** na početnoj strani ili im dodelite **oznaku**. Desni klik na „Izvrši” › **Izvrši na više baza…**: izbor (inače naredba pod kursorom) izvršava se na svima, po četiri istovremeno, svaka u sopstvenoj sesiji.',
        },
        {
          type: 'list',
          items: [
            '**Simuliraj**: svaka baza izvršava skript u transakciji koja se zatim **poništava**. Za svaku bazu vidite izmenjene redove i rezultat kontrolnog `SELECT`-a postavljenog posle izmene, a da se ništa ne menja.',
            '**Primeni**: uz potvrdu, sa navedenim produkcionim bazama; svaka baza se potvrđuje samo ako sve njene naredbe uspeju, baza sa greškom se poništava a ostale nastavljaju.',
            'Preskaču se: baze **samo za čitanje**, Salesforce, one **bez sačuvane lozinke** (unesite je u „Proveri konekcije”), a u simulaciji i DDL koji Oracle ili MySQL sami potvrđuju. Polje za potvrdu uklanja bazu sa liste.',
            '**Kopiraj izveštaj**: po jedan red za svaku bazu, za tiket ili izveštaj.',
            'Bez AI i bez lista: Početna › **Alati** › **Izvrši na više baza…**, pa napišite skript u prozoru (tamo ostaje izmenljiv u svakom slučaju).',
            '**Izbor**: pored fascikle ili oznake, označite baze jednu po jednu (pretraga po nazivu, fascikli, oznaci ili serveru; označi ili poništi sve).',
            '**SQL*Plus skripte** (Oracle): `@datoteka`, `@@datoteka` i `START` čitaju se **jednom** pri pokretanju i razvijaju na svom mestu, promenljive (`&ime`, `DEFINE`, `ACCEPT`, argumenti `&1`) traže se jednom; tako svaka baza dobija iste naredbe — zgodno za instaliranje paketa isporučenog u datotekama (`@"C:\\Isporuka\\licenca.sql"`) na sve razvojne baze. Relativna putanja polazi od fascikle datoteke radnog lista. PROMPT, SPOOL, SET… se preskaču; greška pri kompajliranju zaustavlja tu bazu.',
          ],
        },
        {
          type: 'p',
          text: 'Uz [AI pomoć](#ai): u „Napiši uz AI” ({key:aiWrite}) uključite **Za više baza** i izaberite fasciklu ili oznaku, pa opišite izmenu („postavi URL SMTP servera na smtp.new.com u GlobalSetting…”). AI piše skript koji važi za sve, na osnovu strukture baze iz kartice; pregledajte ga, pa **Izvrši na N baza…**. AI dobija samo broj i vrstu baza, ni njihova imena ni podatke, i ništa ne izvršava.',
        },
      ],
    },
    watches: {
      title: 'Nadzirani upiti',
      summary: 'Upit koji se ponovo izvršava u redovnim razmacima, uz upozorenje.',
      keywords:
        'nadzor upozorenje prag interval minuti praćenje održavanje zakazani zadatak provera stanja',
      blocks: [
        {
          type: 'p',
          text: 'Panel **Nadzor** (meni panela) ponovo izvršava upite za čitanje svakih N minuta, svaki na sopstvenoj vezi: radni list i njegova transakcija se nikad ne diraju. Postavite kursor na SELECT radnog lista, pa „Nadziri upit…”.',
        },
        {
          type: 'list',
          items: [
            '**Upozori kada** broj redova, ili prva vrednost (prva kolona prvog reda), pređe prag (`> 0`: čim ima redova), ili kada se **rezultat promeni** od jednog izvršavanja do drugog.',
            'Upozorenje stiže u centar obaveštenja (klik vodi nazad na vezu), prozor treperi na traci zadataka ako nije u prvom planu; prag upozorava samo kada se pređe, a zatim „vraćeno u normalu”.',
            'Interval od jednog minuta do jednog dana, najduže trajanje po izvršavanju (otkazuje se posle toga), jedno izvršavanje istovremeno po nadzoru; „Probaj” ga odmah izvršava.',
            'Spisak se čuva između dva pokretanja (i prenosi prenosom okruženja); nadzor se može pauzirati, izmeniti ili otvoriti u radnom listu. Prihvataju se samo upiti za čitanje; veza čija lozinka nije sačuvana ne može se nadzirati.',
            '[Provera stanja](#checkup) šeme takođe se može nadzirati („Nadgledaj” u njenom listu): od svakog sata do svake nedelje, sa upozorenjem za nove ili pogoršane nalaze od prethodne provere.',
          ],
        },
      ],
    },
    runbooks: {
      title: 'Runbook-ovi',
      summary: 'Operativni dokumenti sa SQL ćelijama, korak po korak.',
      keywords:
        'runbook procedura održavanje notebook ćelija markdown dokument provera ispravka tim',
      blocks: [
        {
          type: 'p',
          text: '**Runbook** je Markdown dokument čiji su ```sql blokovi ćelije za izvršavanje: „proveri, ispravi, kontroliši”, objašnjeno i ponovljivo. Dugme „Novi runbook” pored „+” u radnim listovima kartice veze.',
        },
        {
          type: 'list',
          items: [
            '**Prođi**: formatiran tekst, i „Izvrši” za svaku SQL ćeliju; „Izvrši sve” ih nadovezuje i zaustavlja se na prvoj grešci. Ćelija se izvršava u sesiji kartice, kao radni list: parametri (`:id` traženi jednom), zaštite produkcionih baza, transakcija (potvrdi ili poništi sa trake).',
            'Ispod svake ćelije: njeno stanje (uspešne naredbe, trajanje) i pregled prvih redova; ceo rezultat je u panelu Rezultati (sortiranje, grafikon, izvoz).',
            '**Izmeni**: tekst dokumenta, u Markdown-u; blok ```sql (ili plsql, tsql…) postaje ćelija.',
            'Čuva se kao radni list ({key:save}), ili „Sačuvaj kao .md…” u datoteku čitljivu svuda (GitHub, uređivač teksta): za Git repozitorijum tima. Datoteka `.runbook.md`, ili .md sa SQL blokovima, otvara se kao runbook.',
            '[Provera stanja](#checkup) ga sama piše: „**Runbook**” u njenom listu otvara otklanjanje njenih nalaza, za prolazak korak po korak.',
          ],
        },
      ],
    },
    terminal: {
      title: 'Terminal',
      summary:
        'PowerShell, cmd, zsh, bash, SQL*Plus, psql, sqlcmd, mysql ili sqlite3 u panelu, pored radnih listova.',
      keywords:
        'terminal konzola komandna linija shell interpreter powershell pwsh cmd bash zsh fish sh git bash kopiraj nalepi kartice sqlplus sql*plus izvrši u sql*plus-u skripta @ start oracle instant client nolog psql postgresql sqlcmd sql server mysql mariadb sqlite3 sqlite klijent alat',
      blocks: [
        {
          type: 'p',
          text: 'Panel „**Terminal**” (meni Prikaz, paleta komandi ili {key:toggleTerminal}): sistemski interpreter, otvoren u vašoj ličnoj fascikli — PowerShell 7, Windows PowerShell, Komandna linija ili Git Bash na Windowsu, vaš shell (zsh, bash, fish…) na macOS-u i Linuxu. Kada nijedan terminal nije otvoren, panel ih prikazuje kao **listu** (interpreteri, alati baze iz kartice): jedan klik, ili strelice pa Enter; posle toga, strelica pored **+**.',
        },
        {
          type: 'list',
          items: [
            'Više terminala po kartici, svaki u svojoj kartici panela; ostaju otvoreni dok je panel skupljen ili skriven, a zatvaraju se sa karticom konekcije (ili krstićem, ili srednjim klikom).',
            'Kopiranje: Ctrl+Shift+C, ili Ctrl+C sa izborom (bez izbora, Ctrl+C prekida program); nalepljivanje: Ctrl+Shift+V, Shift+Insert, Ctrl+V na Windowsu. Na macOS-u: ⌘C i ⌘V.',
            'U terminalu, sam Ctrl pripada programu (Ctrl+W briše reč, Ctrl+R pretražuje istoriju); prečice Datanukija sa Ctrl+Shift ili Ctrl+Alt (paleta, paneli), F1 i Ctrl+Tab i dalje rade. Na macOS-u, prečice sa ⌘ ostaju Datanukiju.',
            'Završen program zadržava svoj ekran; „**Pokreni ponovo**” otvara novi na istom mestu, gumica briše ekran.',
          ],
        },
        {
          type: 'p',
          text: '**SQL*Plus**: za Oracle vezu, „**SQL*Plus · ime veze**” otvara SQL*Plus već povezan sa bazom kartice (ista adresa, isti nalog, ista SYSDBA… privilegija; tekuća šema primenjena na početku), „**SQL*Plus bez veze**” ga otvara sa `/nolog` da sami otkucate `CONNECT`. Datanuki upisuje lozinku kojom je kartica otvorena, ili onu iz sistemskog priveska, na odzivu SQL*Plus-a (na bilo kom jeziku iz `NLS_LANG`) kada je eho isključen: nikad u komandnoj liniji, nikad prikazana. Ako nema lozinke za prosleđivanje, terminal to kaže i vi je unosite.',
        },
        {
          type: 'list',
          items: [
            'To je **zasebna sesija**, ne sesija radnih listova: njene transakcije, promenljive i zaključavanja su njeni; potvrda ili poništavanje u radnom listu ne utiče na SQL*Plus, niti obrnuto.',
            'Na **produkcionoj** bazi otvaranje se prvo potvrđuje: SQL*Plus izvršava sve što otkucate, bez zaštita radnih listova.',
            'Nema povezanog SQL*Plus-a za vezu **samo za čitanje** ili sa **maskiranim podacima** (ni pod `DATANUKI_MASK=force`): mogao bi da izmeni bazu ili da prikaže podatke otvoreno.',
            'Ako SQL*Plus nedostaje: „**Instaliraj SQL*Plus**” ga preuzima sa Oracle-ovog sajta zajedno sa Instant Client-om (veličina i SHA-256 zbir se proveravaju) u fasciklu podataka Datanukija, na Windows-u i Linux-u. Inače ga Datanuki traži u fascikli Instant Client-a iz podešavanja, u `ORACLE_HOME`, pa u `PATH`.',
          ],
        },
        {
          type: 'p',
          text: '**Izvrši u SQL*Plus-u**: na Oracle radnom listu, strelica pored **Izvrši naredbu** (ili desni klik na dugme) › „**Izvrši u SQL*Plus-u**” otvara SQL*Plus povezan sa bazom kartice, koji izvršava izbor, ili ceo radni list, i ostaje otvoren za nastavak. Komande SQL*Plus-a (`PROMPT`, `SET`, `SPOOL`, `@script`, `WHENEVER SQLERROR`, `EXIT`…) rade kao i obično.',
        },
        {
          type: 'list',
          items: [
            'Radni list vezan za sačuvanu `.sql` datoteku: SQL*Plus izvršava samu datoteku (`@datoteka`) iz njene fascikle, pa njeni relativni `@` i `@@` nalaze svoje skripte. Izmenjen radni list ili izbor: tekst, pokrenut iz fascikle datoteke.',
            'Skripta se čita po pravilima SQL*Plus-a, ne radnih listova: `;` završava naredbu, `/` PL/SQL blok; poslednja naredba bez ijednog od njih se ne izvršava.',
            'Iste mere opreza kao povezani SQL*Plus: zasebna sesija, odbijeno za vezu samo za čitanje ili sa maskiranim podacima; na **produkcionoj** bazi skripta se potvrđuje pre izvršavanja, i pri svakom „**Pokreni ponovo**”.',
          ],
        },
        {
          type: 'p',
          text: '**Alati ostalih baza**: za PostgreSQL, SQL Server, MySQL, MariaDB ili SQLite vezu, „**psql · ime veze**” (ili **sqlcmd**, **mysql**, **mariadb**, **sqlite3**) otvara klijent baze za komandnu liniju, već povezan kao Datanuki: isti niz za povezivanje ili ista polja, isti TLS režim, isti nalog; za PostgreSQL se primenjuje tekuća šema (`search_path`). Sačuvana lozinka nikad nije u komandnoj liniji: psql i sqlcmd je čitaju iz svog okruženja (`PGPASSWORD`, `SQLCMDPASSWORD`), mysql i mariadb je dobijaju na svom odzivu, kada je eho isključen.',
        },
        {
          type: 'list',
          items: [
            'Kao SQL*Plus: **zasebna sesija**, potvrda na **produkcionoj** bazi, odbijeno za vezu **samo za čitanje** ili sa **maskiranim podacima**.',
            'Alat mora biti instaliran na računaru: Datanuki ga traži u `PATH`, pa na uobičajenim mestima (fascikle PostgreSQL-a, MySQL-a ili MariaDB-a u Program Files, Homebrew i Postgres.app na macOS-u, `/opt/mssql-tools18`). Ako nedostaje, njegova stavka je posivljena i kaže šta treba uraditi.',
            'sqlcmd: sqlcmd 18 ili go-sqlcmd (aktuelne opcije šifrovanja), ili stariji sqlcmd, prepoznat po svojoj pomoći; SQL Server ili Windows prijava (`-E`). Microsoft Entra ID još nije podržan u terminalu.',
            'Nema alata za DuckDB: samo jedan program može da otvori DuckDB fajl, a Datanuki ga već drži otvorenim.',
          ],
        },
        {
          type: 'tip',
          text: 'Boje i font prate temu i font koda; u lakšem prikazu terminal se iscrtava bez grafičke kartice. Na zaključanom računaru, promenljiva okruženja `DATANUKI_TERMINAL=off` isključuje terminale.',
        },
      ],
    },
    shortcuts: {
      title: 'Prečice na tastaturi',
      summary: 'Sve prečice, sa tasterima vašeg sistema.',
      keywords: 'tastatura tasteri prečica shortcuts keyboard',
      blocks: [
        {
          type: 'p',
          text: 'Na macOS-u, nezgodni funkcijski tasteri imaju varijantu sa ⌘; editor svuda prihvata oba oblika. **Podešavanja › Tastatura**: profil tastera (Datanuki, Oracle SQL Developer, Toad for Oracle, SQL Server Management Studio, DBeaver) za izvršavanje, plan i formatiranje kao u alatu na koji ste navikli, i vaši tasteri za svaku komandu: kliknite na njene tastere, pa pritisnite kombinaciju; već zauzeta kombinacija se označava, da se zameni sa drugom komandom. Tabela ispod prati ova podešavanja.',
        },
        { type: 'shortcuts' },
      ],
    },
    releases: {
      title: 'Ažuriranja i beleške o izdanju',
      summary: 'Novosti svake verzije, i kako da Datanuki bude ažuran.',
      keywords:
        'novosti verzija izdanje changelog ažuriranje release notes automatsko instalacija github potpis',
      blocks: [
        { type: 'h', text: 'Ažuriranja' },
        {
          type: 'p',
          text: 'Datanuki traži novu verziju ubrzo posle pokretanja, zatim na svakih šest sati, među izdanjima objavljenim na GitHubu. Kada je pronađe, na traci kartica, pored zvona, pojavljuje se oznaka: klik prikazuje novosti.',
        },
        {
          type: 'steps',
          items: [
            '**Preuzmi**: paket se preuzima dok vi nastavljate sa radom, zatim se **proverava njegov potpis**; paket koji se ne poklapa nikada se ne instalira.',
            '**Ponovo pokreni i instaliraj**: otvorene transakcije možete da potvrdite ili poništite (kao pri zatvaranju), listovi i kartice se čuvaju, zatim se Datanuki ponovo pokreće u novoj verziji i prikazuje novosti.',
          ],
        },
        {
          type: 'list',
          items: [
            '**Podešavanja › O programu**: automatska provera uključena ili ne, „Proveri sada” i stranica svih izdanja.',
            '**Podešavanja › O programu › Licence trećih strana**: komponente koje se isporučuju uz Datanuki, sa verzijom, licencom i obaveštenjem.',
            '„Preskoči ovu verziju”: više se ne najavljuje; sledeća hoće.',
            'Windows: instalacioni program prikazuje napredak, zatim ponovo pokreće Datanuki. Linux: instalacija .deb ili .rpm paketom traži administratorsku lozinku; AppImage se sam zamenjuje. macOS: aplikacija se zamenjuje na mestu.',
            'Android tablet: **Preuzmi** otvara APK u pregledaču, a Android ga instalira preko postojeće verzije, uz sačuvane veze i radne listove. iPad: sistem ažurira aplikaciju.',
          ],
        },
        {
          type: 'tip',
          text: 'Neuspela automatska provera (bez mreže, proksi) ostaje tiha i ostavlja samo red u dnevniku. Na upravljanom računaru promenljiva okruženja `DATANUKI_UPDATES=off` isključuje svaku proveru: ažuriranja tada raspoređuje IT služba.',
        },
        { type: 'h', text: 'Beleške o izdanju' },
        {
          type: 'p',
          text: 'Beleške o izdanju prikazuju se na jeziku interfejsa, kao i beleške ažuriranja; verzija koja još nije prevedena ostaje na engleskom.',
        },
        { type: 'releases' },
      ],
    },
    constants: {
      title: 'Paketi konstanti',
      summary:
        'Napišite `PKG.KONSTANTA` u upitu: Datanuki je zamenjuje njenom vrednošću pre izvršavanja (Oracle).',
      keywords:
        'oracle paket konstanta constant pl/sql ora-06553 vrednost zamena specifikacija wrapovan package wrapped',
      blocks: [
        {
          type: 'p',
          text: 'Mnoge Oracle aplikacije čuvaju svoje kodove i tipove u **paketu konstanti**: `CASETYPE_PATENT CONSTANT INTEGER := 1;` umesto `1` izgubljene u kodu. PL/SQL čita te konstante, ali **SQL ne**: `WHERE type = PKG.CASETYPE_PATENT` pada sa ORA-06553 ili ORA-00904. Datanuki popunjava taj nedostatak.',
        },
        {
          type: 'code',
          title: 'Specifikacija paketa',
          code: "CREATE OR REPLACE PACKAGE APP_CONSTANTS AS\n  CASETYPE_PATENT    CONSTANT INTEGER      := 1;\n  CASETYPE_TRADEMARK CONSTANT INTEGER      := 2;\n  STATUS_ACTIVE      CONSTANT VARCHAR2(10) := 'ACTIVE';\nEND APP_CONSTANTS;",
        },
        { type: 'h', text: 'Označavanje paketa' },
        {
          type: 'steps',
          items: [
            'U stablu raširite **Paketi** i napravite **desni klik** na paket.',
            'Izaberite „**Paket konstanti**”: njegove javne konstante čitaju se iz specifikacije, a obaveštenje pokazuje koliko ih je pronađeno.',
            'Paket od sada u stablu nosi značku π. Oznaka se čuva za vezu.',
          ],
        },
        { type: 'h', text: 'Prepoznavanje paketa po nazivu' },
        {
          type: 'p',
          text: 'Ako vaši paketi konstanti prate pravilo imenovanja, ne morate ih označavati jedan po jedan: u **Podešavanja › Oracle › Paketi konstanti** upišite jedan obrazac po redu. Važi za sve Oracle veze, a prepoznati paketi sami dobijaju značku π.',
        },
        {
          type: 'table',
          head: ['Obrazac', 'Prepoznaje'],
          rows: [
            ['`*CONSTANTS`', '`APP_CONSTANTS`, `CASE_CONSTANTS`… (`*`: bilo koji niz)'],
            ['`PKG_?_CST`', '`PKG_A_CST`, `PKG_B_CST`… (`?`: jedan znak)'],
            ['`APP.*CONSTANTS`', 'iste, samo u šemi `APP`'],
            ['`/^K_.+$/`', 'regularni izraz, između kosih crta'],
          ],
        },
        {
          type: 'p',
          text: 'Velika i mala slova se ne razlikuju. Paket prepoznat obrascem može se odznačiti za jednu vezu (desni klik › „Paket konstanti”); svaki drugi paket i dalje se označava ručno.',
        },
        { type: 'h', text: 'Pisanje upita' },
        {
          type: 'p',
          text: 'Napišite konstantu kao u PL/SQL-u. Posle `APP_CONSTANTS.`, automatsko dovršavanje nudi konstante paketa sa njihovim vrednostima.',
        },
        {
          type: 'code',
          title: 'SQL radni list',
          code: 'SELECT *\nFROM cases\nWHERE case_type = APP_CONSTANTS.CASETYPE_PATENT\n  AND status = APP_CONSTANTS.STATUS_ACTIVE',
        },
        {
          type: 'p',
          text: "Pri izvršavanju, Datanuki svaku konstantu zamenjuje njenom vrednošću: baza dobija `WHERE case_type = 1 AND status = 'ACTIVE'`. **Konzola** podseća na korišćene vrednosti.",
        },
        { type: 'h', text: 'Šta se zamenjuje, a šta ne' },
        {
          type: 'list',
          items: [
            'Upiti i DML (`SELECT`, `INSERT`, `UPDATE`, `DELETE`, `MERGE`): da, van niski i komentara, bez obzira na velika i mala slova.',
            '`ŠEMA.PAKET.KONSTANTA` se prepoznaje; ako dve šeme imaju paket istog naziva, prednost ima paket tekuće šeme.',
            'Konstanta izračunata iz druge konstante istog paketa (`C2 CONSTANT NUMBER := C1 * 2`) dobija svoju vrednost.',
            '**PL/SQL blokovi** (`BEGIN … END`) i **DDL** (`CREATE`, `ALTER`…) ostaju kakvi jesu: baza sama čita konstantu.',
            'Nepoznat naziv, poziv funkcije paketa ili duža putanja se ne diraju.',
          ],
        },
        {
          type: 'tip',
          text: '**Wrapovan** paket se dešifruje da bi se pročitale njegove konstante. Posle izmene paketa: desni klik › „**Ponovo pročitaj konstante**”.',
        },
      ],
    },
    oracle: {
      title: 'Oracle i SQL*Plus',
      summary: 'SQL*Plus skripte, promenljive, rutine, wrapovan PL/SQL.',
      keywords:
        'sqlplus prompt define promenljiva variable spool show errors describe desc exec @ start plsql wrap unwrap sysdba',
      blocks: [
        {
          type: 'p',
          text: 'Oracle skripte se izvršavaju sa svojim **SQL*Plus komandama** ({key:runScript} za celu skriptu):',
        },
        {
          type: 'list',
          items: [
            '`PROMPT`, `EXEC`, pozvane skripte `@fajl`, `@@fajl` i `START` (sa argumentima).',
            'Zamenske promenljive `&naziv`, `&&naziv`, `&1` (`DEFINE`, `UNDEFINE`, `ACCEPT`): vrednost se traži ako nije definisana.',
            'Promenljive za povezivanje (`VARIABLE`, `:naziv`, `PRINT`, `REFCURSOR` prikazan u mreži).',
            '`DESC` / `DESCRIBE` tabele, pogleda (uključujući sinonime), procedure, funkcije, paketa ili tipa: kolone (naziv, NOT NULL, tip), argumenti ili atributi u mreži.',
            '`SHOW ERRORS` i greške kompajliranja procedura, funkcija i paketa (red, kolona).',
            '`SPOOL` formatiran pomoću `COLUMN` i `SET LINESIZE`, `PAGESIZE`…; `SET AUTOCOMMIT`, `SHOW USER`, `WHENEVER SQLERROR`, `EXIT`.',
          ],
        },
        { type: 'h', text: 'Rutine i paketi' },
        {
          type: 'list',
          items: [
            'Meni funkcije ili procedure › **Izvrši**: unos parametara (ulaznih, izlaznih), prosleđenih po nazivu; vraćeni kursor (`SYS_REFCURSOR`, `REF CURSOR` iz paketa) prikazuje se u mreži rezultata.',
            '**Wrapovan** kod (Oracle 10g i noviji): dešifruje se u novi radni list iz menija objekta.',
            '**PL/SQL debager** (eksperimentalno): „Otkloni greške…” u meniju procedure, funkcije, paketa ili okidača otvara radni list sa njenim kodom. Klik na broj reda postavlja tačku prekida; dopunite predloženi blok poziva (vrednosti parametara), pa „Pokreni”: Nastavi (do sledeće tačke prekida), sledeći red, uđi u poziv, izađi iz jedinice, Zaustavi. Stek poziva (klik prikazuje nivo i njegove promenljive), promenljive (parametri i deklaracije rutine) i, na kraju, izlaz DBMS_OUTPUT prikazuju se pored. Preko DBMS_DEBUG, na dve veze otvorene za njega (ono što program ne potvrdi poništava se); prava DEBUG CONNECT SESSION i DEBUG nad objektom; „Kompajliraj za debagovanje” (ALTER … COMPILE DEBUG) čini njegove promenljive čitljivim.',
            '**Neispravni objekti**: meni šeme › „Neispravni objekti…” prikazuje pakete, poglede, procedure i okidače za ponovno kompajliranje sa njihovim greškama (kao SHOW ERRORS); „Ponovo kompajliraj” jedan po jedan ili „Kompajliraj sve” u više prolaza. Objekat označen kao neispravan u stablu može se kompajlirati i iz svog menija. Kompajliranje ide preko posebne veze: transakcija lista se ne potvrđuje.',
            '**Greške kompilacije u kodu**: pri otvaranju neispravnog objekta, ili kada se CREATE ne kompajlira, sporna reč je podvučena, a njen red i naredba obojeni; poruka se prikazuje pri prelasku mišem i u spisku ispod editora, gde svaki red vodi do greške.',
            'Paketi konstanti: pogledajte [Paketi konstanti](#constants).',
          ],
        },
      ],
    },
    plans: {
      title: 'Planovi izvršavanja',
      summary: 'Razumevanje kako baza izvršava upit.',
      keywords:
        'explain plan cena indeks potpuno skeniranje analyze query plan graf stablo statistika autotrace consistent gets redo wal statistics io čitanja memorija sortiranje',
      blocks: [
        {
          type: 'list',
          items: [
            '**Procenjeni plan**: {key:explain}. **Stvarni plan**: {key:analyze} (upit se izvršava, a zatim se njegovi efekti poništavaju).',
            'Stablo operacija sa cenama, procenjenim i stvarnim brojem redova, vremenom i udelom svake operacije.',
            '**Objašnjene kritične tačke**: potpuna skeniranja, vruće tačke, procene veoma daleko od stvarnosti, prelivanje na disk.',
            '„Sirovi plan”: plan onakav kakav je baza vratila, za kopiranje.',
            '**Statistika** (stvarni plan): šta je upit potrošio, svaki broj objašnjen u opisu — logička i fizička čitanja, redo ili WAL, radna i dodeljena memorija, privremeni prostor, procesor, paralelizam; na MySQL-u i MariaDB-u skenirani redovi, redovi pročitani preko indeksa ili sortirani, privremene tabele; na DuckDB-u memorija i pročitana količina. Narandžasto: radna memorija nije bila dovoljna. **Čitanja po objektu** (PostgreSQL, SQL Server, Oracle): pročitani blokovi po tabeli, kao `STATISTICS IO`. Oracle: razlika brojača sesije (`V$MYSTAT`), kao autotrace; bez prava čitanja tih pogleda plan se prikazuje bez statistike.',
            '**Graf**: plan kao stablo, rezultat levo, tabele desno; što je veza deblja, to prenosi više redova. Klik na operaciju: njeni detalji; dugme na ivici kartice: sažimanje grane; prevucite za pomeranje, Ctrl (⌘) + točkić za zumiranje; strelice za prelazak sa jedne operacije na drugu, razmak za sažimanje.',
            '**Čitanja** (stvarni plan): blokovi koje su pročitale svaka operacija i one ispod nje, bili u memoriji ili ne (PostgreSQL BUFFERS, SQL Server logička čitanja, Oracle buffer gets), čitanja sa diska u opisu. Oracle: stvarni plan izvršava upit sa `STATISTICS_LEVEL = ALL` i čita `V$SQL_PLAN_STATISTICS_ALL`, kao autotrace u SQL Developeru (potrebno pravo čitanja tih pogleda, inače procenjeni plan); INSERT, UPDATE i DELETE se tamo ne izvršavaju, njihov plan ostaje procenjen.',
            '**Uporedi** dva plana radnog lista (pre / posle indeksa, prepravke, osveženih statistika): vreme, trošak, čitanja, potpuna skeniranja, ocena, i operacije koje su se pojavile, nestale ili promenile. Čuva se poslednjih 10 planova radnog lista.',
            '**Predloženi indeksi**: prijavljeni od baze (nedostajući indeksi SQL Servera, sa procenjenim dobitkom) ili izvedeni iz filtera potpunog skeniranja; „Skripta indeksa” otvara CREATE INDEX naredbe u radnom listu, da ih pregledate pre izvršavanja.',
          ],
        },
        {
          type: 'tip',
          text: 'Kada je AI pomoć uključena, „Pomozi u optimizaciji upita” predlaže indekse i preformulisanja, uz plan kao dokaz. Salesforce: pogledajte [Salesforce](#salesforce).',
        },
      ],
    },
    design: {
      title: 'Dizajn i dijagrami',
      summary: 'Tabele, pogledi, dijagrami, Entity Framework.',
      keywords:
        'okidač trigger tabela pogled kolona indeks strani ključ dijagram edmx entity framework ef core komentar view foreign key',
      blocks: [
        {
          type: 'list',
          items: [
            '**Prozori za dizajn** tabela (kolone, primarni ključ, automatsko povećanje, podrazumevane vrednosti — i njihovo automatsko ažuriranje `ON UPDATE CURRENT_TIMESTAMP` u MySQL-u i MariaDB-u —, indeksi, strani ključevi, CHECK, komentari) i pogleda: SQL skripta se prikazuje u dijalektu baze, izvršava ili kopira u radni list. Tabela se uvek otvara u radnom listu kartice, kao radni list (jedan po tabeli); kolone se prikazuju odmah, indeksi, strani ključevi i CHECK čim stignu.',
            '**Okidači** (kartica tabele; SQLite, PostgreSQL, SQL Server, Oracle, MySQL, MariaDB): svaki okidač sa svojim trenutkom (pre, posle, umesto), operacijama, nivoom (po redu ili po naredbi) i kodom, koji se rasklapa klikom — pod PostgreSQL-om sa funkcijom koju poziva. Isključivanje (PostgreSQL, SQL Server, Oracle) ili brisanje dodaje se skripti tabele i izvršava sa ostatkom; „Izmeni u radnom listu” otvara njegov kod, „Novi okidač…” šablon za dopunu na dijalektu baze.',
            '**Statistike tabele** (Oracle, PostgreSQL, SQL Server, MySQL, MariaDB): ispod njenog naziva, kada su statistike optimizatora poslednji put prikupljene (vreme servera, i pre koliko vremena), procenjeni broj redova i redovi izmenjeni od tada; „Zastarele” kada ih baza tako označi ili se promenilo više od 10% redova, „Stare” posle 30 dana, „Zaključane” pod Oracle-om. „Skripta za prikupljanje” otvara komandu (`DBMS_STATS.GATHER_TABLE_STATS`, `ANALYZE`, `UPDATE STATISTICS`) u radnom listu, da je pregledate pre izvršavanja.',
            '**Dijagrami**: tabele prevučene iz stabla, veze iscrtane mišem, poravnavanje, opoziv / ponavljanje, izvoz u PNG, SVG ili SQL skriptu.',
            '**Entity Framework 6**: EDMX model generisan iz dijagrama ili šeme, ažuriran iz baze uz čuvanje preimenovanja iz Visual Studija.',
            '**EF Core**: klase i kontekst kao `dotnet ef dbcontext scaffold`.',
          ],
        },
      ],
    },
    compare: {
      title: 'Poređenje šema',
      summary: 'Razlike u strukturi i podacima između dve baze, i skripta za usklađivanje.',
      keywords:
        'poređenje šema podaci razlike usklađivanje sinhronizacija diff skripta compare sync datoteke fascikla git izvoz verzije izveštaj markdown html referentni podaci parametri šifarnik',
      blocks: [
        {
          type: 'steps',
          items: [
            'Otvorite karticu poređenja: meni „Alati” na početnoj strani, meni „+” ili meni šeme.',
            'Izaberite dve veze i dve šeme (A i B), čak i iz različitih baza.',
            'Pregledajte razlike: strukturu (kolone, tipovi, indeksi, ključevi…), definicije pogleda i rutina jednu pored druge, i **podatke** uparene po ključu.',
            'Generišite **skriptu za usklađivanje** koja B dovodi u stanje A, i pregledajte je u radnom listu baze B pre izvršavanja.',
          ],
        },
        { type: 'h', text: 'Šema u obliku datoteka' },
        {
          type: 'list',
          items: [
            '**Izvezi u datoteke…** (meni šeme): fascikla, na primer u Git repozitorijumu, sa `datanuki-schema.json` (tabele, kolone, indeksi, ključevi, komentari) i po jednom `.sql` datotekom za svaki objekat, razvrstanom po vrsti (`tables/`, `views/`, `packages/`…). Objekti su sortirani i ništa ne zavisi od datuma: dva izvoza iste šeme daju iste datoteke, a `git diff` pokazuje samo ono što se promenilo. Novi izvoz u istu fasciklu ponovo upisuje samo izmenjene datoteke i uklanja datoteke objekata kojih više nema.',
            'U poređenju, **Fascikla šeme…** (lista veza za A ili B) uzima izvezenu fasciklu umesto baze: baza upoređena sa verzijom čuvanom u Git-u, sa skriptom koja je usklađuje, ili dve verzije (dve Git oznake) upoređene bez ijedne otvorene baze. Definicije pogleda, rutina i okidača ponovo se čitaju iz njihovih `.sql` datoteka, pa se izmena napravljena u repozitorijumu računa; `.sql` datoteke tabela prave se iz `datanuki-schema.json`, za čitanje.',
            '**Referentni podaci**: prozor za izvoz označava tabele parametara ili šifarnika čiji redovi idu uz šemu, u `data/<table>.json` (jedan red tabele po redu teksta, sortirano po ključu: `git diff` pokazuje svaki dodat, uklonjen ili izmenjen red). Najviše 10.000 redova po tabeli; binarne kolone se izostavljaju, a tabela čija veza maskira vrednosti se odbija. Ranije izvezena fascikla ponovo označava svoje tabele. U poređenju, tabele koje imaju datoteku podataka upoređuju se sa bazom (redovi upareni po ključu, skripta INSERT / UPDATE / DELETE) ili sa drugom fasciklom.',
            '**Izveštaj…** čuva razlike u Markdown-u ili kao samostalnu HTML stranicu (bez skripte i spoljnih resursa, svetlu ili tamnu prema sistemu): rezime, dodati i uklonjeni objekti, promene kolonu po kolonu, indeksi, ključevi, definicije, i upoređeni podaci sa redovima koji se razlikuju (ključ, vrednosti A i B), da bi se dokumentovalo šta se menja od jedne verzije do druge.',
          ],
        },
      ],
    },
    tools: {
      title: 'Alati baze',
      summary: 'Zavisnosti, aktivnost, uvoz podataka, obeleživači.',
      keywords:
        'zavisnosti aktivnost sesije zaključavanja uvoz csv excel obeleživači brisanje dependencies locks bookmarks okidač trigger ograničenje indeks rebuild statistika kompajliranje aktivne sesije grafikon uživo čekanja',
      blocks: [
        {
          type: 'list',
          items: [
            '**Zavisnosti…** (meni objekta): radni list kartice, kao dizajner tabele, sa onim što objekat koristi i što njega koristi u mini-dijagramu (klik centrira na drugi objekat, „Nazad” vraća na prethodni; ponovo otvoren pri sledećem pokretanju); „**Obriši…**” pokazuje na šta brisanje utiče, pre potvrde.',
            '**Aktivnost baza** (dugme pored zvonceta): sesije, upiti u toku, blokirane i blokirajuće sesije; upit se otkazuje ili sesija zatvara jednim klikom. Iznad, grafikon **Aktivne sesije** se popunjava pri svakom čitanju (svakih 5 s, dok je panel otvoren): sesije koje rade, složene prema tome šta rade ili čekaju (procesor, disk, potvrde, mreža, ostala čekanja, zaključavanja), za 5 ili 15 minuta; prelazak mišem daje detalje jednog trenutka. Sa servera se ne čita ništa više, a istorija ostaje u memoriji dok se Datanuki ne zatvori.',
            '**Uvezi podatke…** (meni tabele): CSV fajl ili Excel radna sveska, pregled, kolone uparene po nazivu, sve ili ništa.',
            '**Stanje objekata**: u stablu, ikona posle naziva označava objekat sa greškama pri kompajliranju, neispravan, neupotrebljiv, isključen, neproveren ili zastareo (objašnjeno u opisu ikone), u zavisnosti od toga šta baza ume da kaže. Dugme sa **levkom** iznad stabla zadržava samo izabrana stanja, jedno ili više, u otvorenim šemama; tabela je navedena kada neko njeno ograničenje, strani ključ ili indeks ima to stanje. Klik na oznaku uklanja to stanje iz filtera. **Radnje nad prikazanim objektima** odjednom ponovo kompajliraju, uključuju, proveravaju, ponovo izgrađuju ili osvežavaju sve što filter prikazuje; nudi ih i meni fascikle. Neuspeh ne zaustavlja ostale objekte i naveden je po nazivu.',
            '**Zakazani zadaci** (Oracle, fascikla šeme): njihov raspored i stanje (u toku, neuspešan, isključen); iz menija se pokreću, zaustavljaju, uključuju, isključuju ili brišu, a odatle se otvara i njihova istorija u administraciji.',
            '**Ažurno stablo**: posle naredbi CREATE, ALTER, DROP, RENAME, COMMENT… izvršenih u radnom listu, ponovo se čitaju već učitane fascikle na koje se odnose. Uz ručnu potvrdu, i posle COMMIT ili ROLLBACK.',
            '**Obeleživači** (zvezdica pri prelasku mišem preko objekta, ili njegov meni): objekti zadržani na vrhu stabla, iz svih šema; klik na punu zvezdicu ih uklanja.',
            '**Administrativne komande** (desni klik u stablu, zavisno od baze): uključi ili isključi okidač, sve okidače tabele (njen meni ili njen podfolder Okidači) ili sve iz foldera Okidači šeme (PostgreSQL, SQL Server, Oracle); uključi ili isključi ograničenje ili strani ključ, jedno po jedno ili sva ograničenja tabele (Oracle, SQL Server, koji ponovo proverava redove pri uključivanju); ponovo izgradi indeks ili indekse tabele; ponovo izračunaj statistiku tabele; osveži materijalizovani pogled ili sve poglede šeme (PostgreSQL, Oracle). Skripta se prikazuje pre izvršavanja u sesiji kartice, uz zaštite veze, a zatim se stablo ponovo čita. Oracle: „Ponovo kompajliraj neispravne objekte” na šemi ili na folderu (Paketi, Tipovi, Okidači…).',
          ],
        },
      ],
    },
    checkup: {
      title: 'Provera stanja',
      summary: 'Slabe tačke šeme, sa ispravkama za pregled.',
      keywords:
        'runbook otklanjanje nadgledaj periodično planirano svaki dan upozorenje istorija od prošlog puta uporedi promena novi rešen pogoršan ispravi ispravka ai objasni plan akcija wraparound slot replikacija vacuum pg_hba trust rezervna kopija backup tablespace rman archivelog prava provera stanja revizija dba administracija optimizacija suvišan dupli indeks strani ključ bez indeksa primarni ključ dijagnoza izveštaj',
      blocks: [
        {
          type: 'p',
          text: 'Meni šeme › „**Provera stanja…**”: list kartice pregleda strukturu šeme i navodi **nalaze** svake provere, od najozbiljnijeg. Provera sama ništa ne menja: svaka ispravka se predlaže, za pregled ili primenu posle potvrde.',
        },
        {
          type: 'list',
          items: [
            '**Strani ključevi bez indeksa**: bez indeksa koji počinje njegovim kolonama, svako brisanje ili izmena ključa u roditeljskoj tabeli prolazi kroz celu podređenu tabelu (i zaključava više nego što treba na Oracle-u i SQL Serveru); predlaže se CREATE INDEX.',
            '**Suvišni indeksi**: duplikat drugog indeksa, početak dužeg indeksa ili samo kolona primarnog ključa; predlaže se DROP INDEX, nikad za jedinstveni indeks ili indeks ograničenja.',
            '**Tabele bez primarnog ključa**, kao informacija kada jedinstveni indeks na obaveznim kolonama može da ga zameni.',
          ],
        },
        {
          type: 'p',
          text: 'Na **PostgreSQL**-u, **SQL Server**-u, **Oracle**-u, **MySQL**-u i **MariaDB**-u provera čita i konfiguraciju i administrativne poglede, u posebnoj sesiji (transakcija lista se nikad ne dira), uporedo sa strukturom; rezultati se prikazuju kako stižu:',
        },
        {
          type: 'list',
          items: [
            '**PostgreSQL**: rizični parametri (autovacuum, fsync…), **prelivanje identifikatora transakcija**, **neaktivni slotovi replikacije** i dnevnik koji zadržavaju, redovi `trust` u pg_hba.conf, mrtvi redovi, indeksi koji se nikad ne čitaju, nedostaje pg_stat_statements.',
            '**SQL Server**: opcije servera (memorija, paralelizam), opcije baza (AUTO_SHRINK, AUTO_CLOSE, PAGE_VERIFY, statistika), potpune rezervne kopije i kopije dnevnika prema msdb, rast datoteka u procentima, aktivan nalog sa, indeksi koji se nikad ne čitaju.',
            '**Oracle**: dnevnik se ne arhivira, skoro puni tablespace-ovi, ograničenja procesa i sesija, lozinke iz instalacije, neupotrebljivi indeksi, neuspeli planirani poslovi, RMAN rezervne kopije — samo V$ i rečnik, nikad pogledi plaćenih paketa (AWR, ASH).',
            '**MySQL / MariaDB**: parametri (InnoDB keš ostao na 128 MB, isključen dnevnik sporih upita, InnoDB dnevnik koji se ne upisuje pri svakoj potvrdi, veze blizu max_connections), binarni dnevnik isključen ili se nikad ne briše, rizični nalozi (root otvoren za druge mašine, anonimni nalozi, nalozi bez lozinke), **replikacija** zaustavljena ili u zaostatku na replici. „MySQL” veza ka MariaDB serveru prepoznaje se po verziji.',
          ],
        },
        {
          type: 'p',
          text: 'Iste baze dobijaju i svoje **opterećenje**: **najskuplje upite** (upit koji uzima bar 20 % vremena; „Skripta” otvara njegov stvarni plan ili plan iz keša; MySQL i MariaDB: prema performance_schema, podrazumevano isključenom na MariaDB-u, njegov tekst pod EXPLAIN) i, osim za MySQL i MariaDB, **dominantna čekanja**, grupisana po porodici (zaključavanja, disk, potvrde, paralelizam, procesor, mreža…), svako sa uobičajenim uzrokom.',
        },
        {
          type: 'tip',
          text: 'Oracle: istorija aktivnih sesija (ASH) i AWR pripadaju plaćenom **Diagnostics Pack**-u. Provera ih nikad ne čita osim ako veza ne prijavi licencu (prozor veze › Bezbednost): tada čita poslednji sat ASH-a. Inače se drži V$ pogleda zbirnih od pokretanja.',
        },
        {
          type: 'p',
          text: 'Provera kojoj treba pravo koje nalog nema (superkorisnik, VIEW SERVER STATE, SELECT_CATALOG_ROLE…) ili novija verzija označena je sa „**Nije provereno**” i razlogom: to nije greška. „**Zaustavi**” prekida čitanje.',
        },
        {
          type: 'p',
          text: '„**Ispravi**” jednim klikom primenjuje najbezbednije ispravke: indeks stranog ključa, brisanje suvišnog indeksa, VACUUM tabele, parametri učitani bez ponovnog pokretanja, opcije baza i rast datoteka SQL Servera, ponovna izgradnja neupotrebljivog Oracle indeksa, dnevnik sporih upita MySQL-a i MariaDB-a. Skripta se prikazuje i potvrđuje (uz zaštite veze: samo čitanje, produkcija), izvršava na zasebnoj vezi, svaka naredba odmah potvrđena, a zatim se provera ponovo pokreće: nalaz nestaje, ili provera kaže da se i dalje prijavljuje. „**Ispravi sve**” radi isto za celu proveru.',
        },
        {
          type: 'tip',
          text: 'Ono što traži ponovno pokretanje (SPFILE, shared_preload_libraries), dira bezbednost (nalog sa, zaključani ili obrisani nalozi) ili zahteva poznavanje baze (indeksi koji se nikad ne čitaju, slot replikacije, VACUUM cele baze) ostaje skripta za pregled.',
        },
        {
          type: 'p',
          text: 'Uz uključenu AI pomoć: „**Objasni**” na nalazu pita model šta on znači za ovu bazu, kako ga ispraviti na ovoj verziji (ponovno pokretanje, zaključavanja, termin održavanja) i kako to proveriti; „**AI plan akcija**” sažima proveru u najviše pet akcija, od najhitnije, svaku sa skriptom za pregled. Odgovori stižu u panel „AI asistent”. Šalju se nalazi, njihove skripte i struktura tabela o kojima je reč, nikad podaci: vrednosti skupih upita su zamenjene sa `?`. Pravila otkrivaju, AI samo objašnjava i ređa.',
        },
        {
          type: 'p',
          text: 'Svaka provera se čuva (30 po šemi, uz vezu i u prenetom okruženju; bez teksta grešaka, vrednosti upita zamenjene sa `?`) i upoređuje sa prethodnom: „**Od provere od …**” daje nove, rešene, pogoršane i poboljšane nalaze, svaki nalaz nosi svoju oznaku („Novo”, „Pogoršano”…; „Promenjeno” kada se vrednost promenila, stara u opisu) a rešeni nalazi su navedeni na dnu. Lista bira stariju proveru (prošle nedelje, pre puštanja u rad); korpa je zaboravlja. Nalaz ispravljen dugmetom „Ispravi” ažurira sačuvanu proveru. Markdown izveštaj i AI plan akcija uzimaju poređenje u obzir.',
        },
        {
          type: 'p',
          text: '„**Nadgledaj**” ponovo pokreće proveru u redovnim razmacima (svakog sata, svakog dana, svake nedelje…) iz panela [Nadzor](#watches), na zasebnoj vezi i samo za čitanje; svaka tako pokrenuta provera čuva se u istoriji kao ručno otvorena. Upozorenje stiže kada se od prethodne provere pojave novi ili pogoršani nalazi, od izabrane ozbiljnosti (samo kritični, kritični i upozorenja, ili svi); zanemareni nalazi se ne računaju. Dugme postaje „Nadgleda se”; klik menja nadzor.',
        },
        {
          type: 'p',
          text: '„**Runbook**” otvara runbook za otklanjanje u novom listu: za svaku proveru sa nalazima, od najozbiljnije do najmanje ozbiljne, njeno objašnjenje i nalaze (označene „Novo”, „Pogoršano”… od prethodne provere), **Proveri** (upit provere, kada ga ima), **Ispravi** (skripte nalaza, za pregled) i **Kontroliši**. Zanemareni nalazi se ne navode. Ništa se ne izvršava samo: ćelije se izvršavaju jedna po jedna u sesiji kartice, sa zaštitama, a runbook se čuva kao .md da bi se ponovio ili podelio.',
        },
        {
          type: 'p',
          text: '„**Skripta**” otvara ispravku nalaza u novom listu, „**Sve skripte**” ispravke jedne provere: pregledajte ih, pa ih sami izvršite. „**Zanemari**” sklanja nalaz za ovu vezu, uz razlog koji nije obavezan; vraća se iz „Zanemareni nalazi”. Izveštaj se kopira ili čuva kao **Markdown** (nalazi, skripte, zanemareni nalazi i razlozi).',
        },
        {
          type: 'tip',
          text: 'Pre brisanja indeksa označenog kao suvišan proverite da ga nijedan upit ne imenuje u savetu optimizatoru; na SQL Serveru uporedite i uključene kolone.',
        },
      ],
    },
    diagnosis: {
      title: 'Vođena dijagnoza',
      summary: 'Opišite simptom i pustite AI da potraži uzrok, samo čitanjem.',
      keywords:
        'vođena dijagnoza agent ai sporo sporost usporavanje od blokirano zaključavanja blokiranje čekanje uzrok simptom istraga sesije aktivnost skladište puno posao neuspeh produkcija saglasnost samo čitanje katalog dba',
      blocks: [
        {
          type: 'p',
          text: 'Meni šeme › „**Vođena dijagnoza…**” (i u paleti komandi i na listu [provere stanja](#checkup), uz uključene AI pomoćnike): opišite šta primećujete — „baza je spora od 10 časova”, „upiti ostaju blokirani” — pa „**Dijagnostikuj**”. PostgreSQL, SQL Server, Oracle, MySQL i MariaDB.',
        },
        {
          type: 'list',
          items: [
            'Korak po korak, AI bira **čitanja** iz zatvorenog kataloga: trenutne sesije (čekanja, blokiranja, najduži upiti), aktivnost poslednjih minuta (koju čita centar aktivnosti dok je otvoren), provere stanja baze (najskuplji upiti, dominantna čekanja…), provere strukture, izmenjeni parametri, skladište, zakazani poslovi.',
            'Datanuki ih izvršava **samo za čitanje**, u zasebnoj sesiji, i vraća joj rezultate; svaki korak pokazuje šta AI želi da proveri, čitanja i njihov rezultat. Otvaranje čitanja pokazuje njegove nalaze i tačan tekst **poslat AI**.',
            'Najviše četiri koraka, zatim **dijagnoza**: najverovatniji uzrok, šta ga potkrepljuje, šta uraditi (skripte za pregled, „Ubaci” ih otvara u novom listu) i šta nije moglo da se proveri. Ikona za kopiranje je daje kao Markdown, sa simptomom i čitanjima.',
          ],
        },
        {
          type: 'tip',
          text: 'AI sama ništa ne izvršava i nikada ne piše SQL koji se izvršava: samo imenuje čitanja iz kataloga, a nepoznato ime se ne izvršava. Ništa od poslatog ne nosi podatke: mere, podešavanja i imena objekata, tekst upita bez vrednosti (zamenjenih sa `?`), nikada imena naloga, računara ni programa sesija. Primenjuje se pravilo računara `DATANUKI_AI`.',
        },
        {
          type: 'p',
          text: 'Na **produkcionoj** vezi svaki korak čeka vašu saglasnost: „**Pročitaj**” izvršava tražena čitanja, „**Zaključi bez čitanja**” traži dijagnozu na osnovu već pročitanog. „**Zaustavi**” prekida dijagnozu u bilo kom trenutku.',
        },
        {
          type: 'tip',
          text: 'Skupi upiti i čekanja servera su obično zbirni od njegovog pokretanja, a sesije pokazuju samo trenutak: pokrenite dijagnozu tokom usporavanja, sa centrom aktivnosti otvorenim nekoliko minuta, da bi videla problem.',
        },
      ],
    },
    admin: {
      title: 'Administracija servera',
      summary: 'Parametri servera, korisnici i uloge, zakazani poslovi, skladište.',
      keywords:
        'administracija dba parametri podešavanja konfiguracija alter system scope spfile sp_configure reconfigure set persist pg_settings postgresql.auto.conf ponovno pokretanje korisnici nalozi prijave uloge prava dodeliti opozvati zaključati otključati lozinka istek scram superkorisnik zakazani poslovi jobs pg_cron agent sql server dbms_scheduler događaji event_scheduler pokrenuti zaustaviti istorija skladište tablespace fajlovi podataka datafile tempfile grupa fajlova filegroup autoextend povećati veličina najviše',
      blocks: [
        {
          type: 'p',
          text: 'Meni šeme › „**Administracija…**” (i u paleti komandi i u Aktivnosti baza): list kartice za PostgreSQL, SQL Server, Oracle, MySQL i MariaDB. Svaka izmena prikazuje svoju skriptu pre nego što se izvrši u zasebnoj sesiji, odmah potvrđena; „Skripta” je umesto toga otvara u novom listu.',
        },
        {
          type: 'list',
          items: [
            '**Parametri**: spisak servera, filtriran po imenu, vrednosti ili opisu, po kategoriji (PostgreSQL), ili sveden na **izmenjene** ili one koji **čekaju** ponovno pokretanje. Detalj daje važeću vrednost, podrazumevanu vrednost i granice; nova vrednost ide kroz ALTER SYSTEM (PostgreSQL, zatim ponovno učitavanje; Oracle, sa svojim opsegom: memorija, SPFILE ili oboje), sp_configure i RECONFIGURE ili konfiguracije baze (SQL Server), SET PERSIST ili SET GLOBAL (MySQL, MariaDB).',
            '**Korisnici i uloge**: nalozi i uloge, sistemski podrazumevano skriveni; dodeljene uloge i članovi uloge, dodeljeni ili opozvani jednim klikom; zaključati ili otključati, promeniti lozinku, učiniti je isteklom, obrisati; atributi PostgreSQL uloge (prijava, superkorisnik…). SQL Server: prijave servera i korisnici trenutne baze.',
            '**Novi korisnik** ili **uloga**: ime, lozinka, uloge dodeljene odmah. Lozinka se nikada ne vidi u prikazanoj skripti, istoriji niti greškama; PostgreSQL je dobija kao SCRAM-SHA-256 otisak.',
            '**Zakazani poslovi**: poslovi pg_cron-a, SQL Server Agenta, DBMS_SCHEDULER-a ili događaji MySQL-a / MariaDB-a, sa rasporedom, sledećim i poslednjim izvršavanjem, porukom poslednjeg neuspeha i istorijom izvršavanja; filteri „neuspešni”, „u toku”, „isključeni”, sistemski poslovi podrazumevano skriveni. Pokreni sada i zaustavi (SQL Server, Oracle), uključi, isključi, obriši; „Novi posao…” otvara šablon u listu. Zaustavljen planer (Agent, job_queue_processes, event_scheduler) ili pg_cron koji nije u bazi se ističe; na MySQL-u i MariaDB-u „Pokreni” ponovo uključuje planer događaja.',
            '**Skladište**: tablespace-ovi i fajlovi podataka Oracle-a (zauzet prostor u odnosu na najveću veličinu koju fajlovi mogu da dostignu), grupe fajlova i dnevnik trenutne SQL Server baze, tablespace-ovi i baze PostgreSQL-a, šeme i tabele MySQL-a / MariaDB-a; narandžasta traka od 85 %, crvena od 95 %. Oracle i SQL Server: povećati fajl, promeniti njegov automatski rast i najveću veličinu, dodati fajl (putanja predložena pored prvog); „Novi tablespace…” otvara šablon.',
          ],
        },
        {
          type: 'tip',
          text: 'Potrebna prava zavise od baze (superkorisnik ili pg_read_all_settings za PostgreSQL, ALTER SETTINGS za SQL Server, ALTER SYSTEM i SELECT_CATALOG_ROLE za Oracle…): odbijen ekran to napominje.',
        },
      ],
    },
    notifications: {
      title: 'Osluškivač obaveštenja',
      summary: '„Push” obaveštenja baze: primanje, i slanje radi probe.',
      keywords:
        'obaveštenja push listen notify dbms_alert dbms_pipe advanced queuing aq cqn dcn change notification service broker red upozorenje cev',
      blocks: [
        {
          type: 'p',
          text: 'Panel **Osluškivač** (meni panela) na zahtev osluškuje obaveštenja koja baza šalje, preko posebne veze: radni list ostaje slobodan, a njegova transakcija netaknuta. Osluškivanje se zaustavlja dugmetom „Zaustavi”, zatvaranjem sesije ili kartice, i nikada se ne nastavlja samo.',
        },
        {
          type: 'table',
          head: ['Baza', 'Mehanizam', 'Izvori'],
          rows: [
            [
              'PostgreSQL',
              '`LISTEN` / `NOTIFY` (`pg_notify`)',
              'Kanali (velika i mala slova se razlikuju)',
            ],
            ['Oracle', 'Upozorenja `DBMS_ALERT` (stižu pri potvrdi)', 'Imena upozorenja'],
            ['Oracle', 'Cevi `DBMS_PIPE`', 'Imena cevi'],
            [
              'Oracle',
              'Advanced Queuing redovi (sadržaj RAW ili objekat)',
              'Jedan red; pretplatnik, pregled bez uklanjanja',
            ],
            ['Oracle', 'CQN / DCN izmene (ROWID promenjenih redova)', 'Registrovani upiti'],
            ['SQL Server', 'Service Broker redovi (`RECEIVE`)', 'Jedan red'],
          ],
        },
        {
          type: 'list',
          items: [
            '**Proba**: „Pošalji” objavljuje obaveštenje prvom izvoru (odmah potvrđeno, preko posebne veze); „Skripta u radnom listu” ubacuje skriptu za slanje koju treba izvršiti ili prilagoditi (uvek dostupna, i jedini način za Service Broker i CQN).',
            '**Primljena**: najnovija na vrhu, do milisekunde, sa pošiljaocem, tipom poruke ili operacijom i redom; klik otvara sadržaj (uvučen JSON). „Kopiraj sve” daje jedan red po obaveštenju.',
            'Panel zatvoren tokom osluškivanja: njegova kartica broji još neviđena obaveštenja.',
          ],
        },
        {
          type: 'tip',
          text: 'Oracle prava: EXECUTE nad DBMS_ALERT, DBMS_PIPE ili DBMS_AQ, i CHANGE NOTIFICATION za CQN. Uz Oracle 19.4 i novije, CQN pretplatu pokreće ovaj računar: ne treba otvarati port; inače server mora moći da pozove računar. Čitanje reda (AQ u običnom režimu, Service Broker) uklanja poruke. MySQL, MariaDB, SQLite i DuckDB nemaju odgovarajući mehanizam.',
        },
      ],
    },
    unitTests: {
      title: 'Jedinični testovi (utPLSQL)',
      summary: 'Izvršavanje PL/SQL testova Oracle šeme i čitanje rezultata.',
      keywords:
        'utplsql jedinični testovi skup test expect anotacija paket oracle plsql neuspeh greška',
      blocks: [
        {
          type: 'p',
          text: 'Panel **Testovi** (meni panela) prikazuje **utPLSQL** skupove testova (v3, ili test pakete v2) tekuće šeme: pakete anotirane sa `--%suite`, njihove kontekste i testove (`--%test`), raspoređene po `--%suitepath`. utPLSQL mora biti instaliran u bazi (u sopstvenoj šemi, kao UT3, ako treba) i dostupan ovom nalogu; ako nije, panel kaže zašto: nije instaliran u ovoj bazi (uz proveren nalog i kontejner: na Oracle 12c i novijim instalira se u pluggable bazu, ne u koren), ili je instaliran bez prava EXECUTE za ovaj nalog. Za pokretanje testova veza kao SYS nije potrebna. Tabele `UT_TEST`, `UT_TEST_IMPL`… pripadaju jediničnim testovima SQL Developera, drugom alatu. **utPLSQL v2**: paketi `UT_…` sa `UT_SETUP` i `UT_TEARDOWN`, pokreću se preko `utplsql.run`, rezultati se čitaju iz DBMS_OUTPUT izlaza.',
        },
        {
          type: 'list',
          items: [
            '**Izvrši** pokreće sve testove šeme; dugme ▷ u redu (ili njegov meni) pokreće jedan skup, jedan kontekst ili samo jedan test. „Zaustavi” prekida izvršavanje.',
            'Svaki test je **uspešan**, **neuspešan** (očekivanje nije ispunjeno), **sa greškom** (izuzetak) ili **isključen** (`--%disabled`), sa trajanjem; rezime broji izvršavanje.',
            'Klik na test prikazuje detalje: neispunjena očekivanja (poruka i red poziva), ORA stek greške, izlaz `DBMS_OUTPUT`, upozorenja.',
            'Dvoklik (ili „Otvori kôd”): paket se otvara u radnom listu, kursor na proceduri testa.',
            '**Iz paketa**: meni stabla › „Izvrši njegove testove (utPLSQL)”, ili dugme na traci radnog lista koji prikazuje njegov kôd: paket ako je skup, inače njegovi test paketi (`TEST_NAZIV`, `UT_NAZIV`…).',
            '**Ponovo pokreni neuspešne** izvršava samo neuspešne testove ili one sa greškom; lista **oznaka** (`--%tags`) sužava stablo i izvršavanja na testove jedne oznake; dugme za izvoz čuva poslednje izvršavanje kao **JUnit XML**.',
          ],
        },
        {
          type: 'p',
          text: '**Pripremi testove…** (panel Testovi, kada utPLSQL nedostaje ili šema nema nijedan paket testova, i dugme ✨ njegove trake) priprema razvojnu bazu odjednom, administratorskim nalogom (SYS AS SYSDBA, ili nova SYS veza proverena pre nego što se sačuva): utPLSQL se **preuzima** (poslednja objavljena verzija, SHA-256 suma proverena) ili uzima iz **.zip arhive ili fascikle na ovom računaru** (zatvoreno okruženje), instalira zvaničnom skriptom `install_headless.sql` u svoju šemu (UT3, bez DDL okidača, nasumična lozinka pa zaključan nalog); zatim **posebna šema testova** (`APP_TESTS`) dobija prava nad tabelama, pogledima, sekvencama, paketima, procedurama, funkcijama i tipovima aplikacije, sa njihovim sinonimima, a njena veza se čuva (lozinka u privesku ključeva). Paketi testova tako žive van šeme aplikacije: baza bez utPLSQL-a nikad ne dobija nevažeći objekat testova pri isporuci. Skripte se izvršavaju u kartici administratorskog naloga i prate u njenoj konzoli, bez ijedne prikazane lozinke; ponovno pokretanje pomoćnika daje prava nad objektima dodatim u međuvremenu.',
        },
        {
          type: 'tip',
          text: 'Testovi se izvršavaju kroz `ut.run` u autonomnoj transakciji koja se na kraju poništava (na dodatnoj vezi kada je radni list zauzet): izmene na čekanju u radnom listu niti se potvrđuju niti ih testovi vide. Promena šeme na traci radnog lista ponovo čita skupove.',
        },
      ],
    },
    salesforce: {
      title: 'Salesforce',
      summary: 'Čitanje Salesforce organizacije pomoću SOQL-a, samo za čitanje.',
      keywords: 'salesforce soql oauth api query plan sobject organizacija',
      blocks: [
        {
          type: 'p',
          text: 'Datanuki čita Salesforce organizaciju preko njenog REST API-ja: objekti i polja u stablu, **SOQL** upiti u radnim listovima (sopstveno bojenje sintakse), rezultati u mreži. Prihvataju se samo naredbe `SELECT`.',
        },
        {
          type: 'list',
          items: [
            'Povezivanje preko povezane aplikacije organizacije i odobrenja u pregledaču (OAuth „device”); token ostaje u privesku ključeva.',
            'Nema `SELECT *`: `SELECT FIELDS(ALL) FROM Account LIMIT 200`, ili lista polja.',
            '{key:explain} prikazuje **Query Plan**: razmatrane planove, izabrani plan i označene neselektivne upite.',
          ],
        },
      ],
    },
    ai: {
      title: 'AI pomoć',
      summary: 'Pisanje, objašnjavanje i optimizacija upita uz AI model (opciono).',
      keywords:
        'ai veštačka inteligencija claude copilot gemini chatgpt lokalni asistent optimizacija objašnjenje modelovanje model tabele šema',
      blocks: [
        {
          type: 'p',
          text: 'AI pomoć je **podrazumevano isključena** (Podešavanja › AI). Kada je uključite: pisanje upita na osnovu zahteva ({key:aiWrite}), objašnjenje greške, upita ili plana, pomoć u optimizaciji, dokumentovanje baze, rad na EDMX modelu.',
        },
        {
          type: 'list',
          items: [
            'Dobavljači: Claude, GitHub Copilot, Gemini, ChatGPT, servis kompatibilan sa OpenAI-jem ili lokalni model; ključevi u privesku ključeva.',
            'Podrazumevano se šalje samo **struktura** (tabele, kolone, ključevi, indeksi, komentari), **nikada podaci**.',
            '**Uzorak podataka** (Podešavanja › AI: Nikada, Po izboru ili Uvek): polje „Priloži uzorak podataka” u „Napiši uz AI” i u razgovoru šalje prve redove (3 do 20) tabela pomenutih u zahtevu ili povezanih sa njima, najviše 5 tabela, da bi AI razumeo vrednosti (šifre, formate) i napisao tačne filtere. Vrednosti su skraćene, binarni podaci izostavljeni, osetljive kolone (lozinke, tokeni, IBAN, brojevi kartica…) skrivene. Administrator može da ga zabrani na računaru: promenljiva `DATANUKI_AI=nodata` (može se kombinovati: `local,nodata`).',
            '**Razgovor** (meni AI pomoć › „Razgovaraj sa AI…”, ili prikaz „Razgovor” u panelu **AI asistent**): pitajte bilo šta o bazama podataka — grešku viđenu u aplikaciji (nalepite tačnu poruku), spor upit, izbor dizajna. AI pamti razmene iz razgovora; „Priloži naredbu pod kursorom” mu pokazuje naredbu; „Novi razgovor” počinje iznova.',
            '**Sačuvani razgovori**: svaki razgovor ostaje u istoriji konekcije; dugme **Razgovori** ih prikazuje (pretraga po pitanjima i odgovorima), ponovo otvara neki da ga pročitate ili nastavite, čak i iz drugog lista, ili ga briše. List ponovo otvara svoj poslednji razgovor, i posle ponovnog pokretanja.',
            'Odgovori se čuvaju po vezi u panelu **AI asistent** („Ovaj list” / „Razgovor” / „Istorija”).',
          ],
        },
        { type: 'h', text: 'Modelovanje baze' },
        {
          type: 'p',
          text: 'Meni šeme › „**Modeluj uz AI…**” (i u paleti komandi, kao i pri pravljenju baze): opišite šta baza treba da čuva ili šta treba da se promeni. AI predlaže izmene — tabele, kolone, strane ključeve, indekse, ograničenja, preimenovanja, brisanja —; ne piše SQL i ništa ne izvršava.',
        },
        {
          type: 'list',
          items: [
            '**Izbor**: svaka izmena se označava ili izostavlja; ono što bi baza odbila unapred je isključeno uz razlog, a ono što briše ili pretvara podatke je naznačeno.',
            '**Pregled**: dijagram dobijene šeme, sa onim što je novo, izmenjeno ili obrisano; **Skripta**: naredbe koje Datanuki piše za vašu bazu.',
            '**Primeni na bazu**: skripta se prikazuje poslednji put. PostgreSQL, SQL Server, SQLite i DuckDB je izvršavaju u jednoj transakciji (sve prolazi ili se ništa ne menja); Oracle, MySQL i MariaDB odmah potvrđuju svaku naredbu. „Otvori skriptu” je stavlja u radni list, za pregled ili čuvanje.',
            '**Doterivanje**: novi zahtev polazi od dobijenog modela, zajedno sa označenim izmenama.',
            'Šalje se samo struktura šeme: ni podaci, ni podrazumevane vrednosti, ni uslovi ograničenja.',
          ],
        },
      ],
    },
    transfer: {
      title: 'Prenos okruženja',
      summary: 'Prenesite svoje veze i podešavanja na drugi računar.',
      keywords:
        'izvoz uvoz rezervna kopija migracija računar šifrovano lozinka export import backup',
      blocks: [
        {
          type: 'p',
          text: 'Podešavanja › **Prenos**: veze, sačuvani radni listovi, isečci, dijagrami, istorija AI asistenta i podešavanja u fajlu `.datanuki` **šifrovanom lozinkom**. Lozinke veza uključuju se samo ako to zatražite, a pri uvozu se vraćaju u privezak ključeva.',
        },
        {
          type: 'tip',
          text: 'Sadržaj fajla prikazuje se pre uvoza: dodavanja, ili zamene kada je identifikator isti.',
        },
      ],
    },
  },
  releases: {
    installed: 'Instalirana',
    isNew: 'Novo',
    note: '',
    empty: 'Još nema beležaka o izdanju.',
    untranslated: 'Još nije prevedeno: originalni tekst na engleskom.',
    sections: {
      '✨': 'Novosti',
      '🐛': 'Ispravke',
      '⚡': 'Performanse',
      '♻️': 'Refaktorisanje',
      '📚': 'Dokumentacija',
      '📦': 'Build i zavisnosti',
    },
  },
  tour: {
    title: 'Vođeni obilazak',
    step: 'Korak {current} od {total}',
    previous: 'Prethodno',
    next: 'Sledeće',
    skip: 'Preskoči',
    finish: 'Počnimo',
    steps: [
      {
        icon: 'welcome',
        title: 'Dobro došli u Datanuki',
        text: 'Brz klijent za baze podataka, za SQL Server, PostgreSQL, Oracle, MySQL, MariaDB, SQLite, DuckDB i Salesforce. Evo najvažnijeg u nekoliko koraka.',
      },
      {
        icon: 'connection',
        title: 'Vaše veze',
        text: 'Sve počinje na početnoj strani: napravite vezu ili preuzmite veze iz alata koje sada koristite.',
        points: [
          'Lozinke se čuvaju u sistemskom privesku ključeva.',
          'Fascikle, oznake i boje za lakše snalaženje.',
        ],
        actions: [
          { action: 'newConnection', label: 'Nova veza' },
          { action: 'importConnections', label: 'Uvezi veze' },
        ],
      },
      {
        icon: 'editor',
        title: 'SQL editor',
        text: '{key:run} izvršava naredbu pod kursorom, {key:runScript} celu skriptu.',
        points: [
          'Automatsko dovršavanje prema klauzuli, predloženi uslovi za JOIN.',
          '{key:mod} + klik na naziv: odlazak na njegovu definiciju.',
        ],
      },
      {
        icon: 'results',
        title: 'Rezultati',
        text: 'Brza mreža koja se sortira, filtrira, izvozi ili menja.',
        points: [
          'Odeljci, formule u podnožju mreže, uslovno formatiranje.',
          'Grafikon, mapa i poređenje dva rezultata.',
        ],
      },
      {
        icon: 'panels',
        title: 'Vaš raspored',
        text: 'Prevucite karticu panela da ga usidrite gde želite: levo, desno, ispod editora ili skroz dole.',
      },
      {
        icon: 'ai',
        title: 'AI pomoć, ako želite',
        text: 'Podrazumevano je isključena. Kada je uključite u podešavanjima, piše, objašnjava i optimizuje vaše upite, a nikada ne vidi vaše podatke.',
      },
      {
        icon: 'done',
        title: 'Na vama je red',
        text: 'Pomoć je uvek nadohvat ruke pomoću {key:help}.',
        actions: [
          { action: 'help', label: 'Otvori pomoć' },
          { action: 'releases', label: 'Pogledaj novosti' },
        ],
      },
    ],
  },
};
