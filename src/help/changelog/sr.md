# Changelog (srpski)

<!--
  Prevod fajla CHANGELOG.md (vodi se ručno, na engleskom): iste verzije, iste sekcije i iste
  stavke istim redom (proverava src/lib/releaseNotes.test.ts). Verzija koja još nije prevedena
  prikazuje se na engleskom.
-->

## 0.10.0 (2026-12-31)

### ✨ Novosti

* Stablo objekata: svaki objekat prikazuje svoje stanje, po potrebi i više njih odjednom: sa greškama pri kompajliranju, neispravan (treba ga ponovo kompajlirati), isključen (okidač, ograničenje, indeks, MySQL događaj), neupotrebljiv indeks, neprovereno ograničenje, zastareo materijalizovani pogled; u zavisnosti od toga šta baza ume da kaže (Oracle, SQL Server, PostgreSQL, MySQL, MariaDB)
* Stablo objekata: filter po stanju (dugme sa levkom), jedno ili više odjednom, uz filter po nazivu; tabela se pojavljuje kada neko njeno ograničenje, strani ključ ili indeks ima izabrano stanje, a oni su navedeni odmah ispod nje
* Stablo objekata: jedna radnja nad svime što filter prikazuje, ili nad fasciklom: ponovno kompajliranje, uključivanje okidača, ograničenja, događaja ili zakazanih zadataka, provera ograničenja, ponovna izgradnja indeksa, osvežavanje materijalizovanih pogleda. Skripta se prvo prikaže, a jedan neuspeh ne zaustavlja ostale
* Stablo objekata, Oracle: zakazani zadaci (DBMS_SCHEDULER) imaju svoju fasciklu, sa rasporedom i stanjem: u toku, neuspešan, isključen; iz menija se pokreću, zaustavljaju, uključuju, isključuju ili brišu
* Stablo objekata: samo se osvežava posle naredbi CREATE, ALTER, DROP, COMMENT… izvršenih u radnom listu, kao i posle COMMIT ili ROLLBACK takve izmene
* Deljenje veza: više njih odjednom u jednom šifrovanom deljenju, iz izbora na početnoj strani ili iz menija fascikle; primalac bira koje će uvesti i pod kojim nazivom, a svaka se vraća u svoju fasciklu. Deljenje se može sačuvati i kao datoteka, kada je predugačko za QR kod. Deljenje jedne veze i dalje čitaju prethodne verzije; za deljenje više veza potrebna je ova verzija
* Deljenje veza: primljena veza koju već imate se ažurira umesto da se doda kao „(2)”; prozor kaže šta se menja, vaš naziv, fascikla, oznake, boja i zaštite ostaju, a „Dodaj kao novu” je i dalje moguće. Sačuvana lozinka se nikad ne zadržava za server koji se promenio
* Veze tima: zbirka veza u deljenoj fascikli (klon Git repozitorijuma, mrežna ili sinhronizovana fascikla), u celini šifrovana tajnom frazom tima, koja se čuva u sistemskom privesku ključeva. Veze se u njoj objavljuju iz svog menija, menija fascikle ili izbora, sa lozinkama samo ako to tražite; kolege na početnoj strani vide šta je novo ili ažurirano i biraju šta će primeniti. Promena tajne fraze ponovo šifruje sve, a istovremena objavljivanja se otkrivaju
* Prikaz za dodir (Podešavanja › Izgled): na tabletu ili ekranu na dodir, veća dugmad, meniji i redovi, trake alata koje se pomeraju umesto da budu odsečene, a meniji desnog klika se otvaraju dugim pritiskom. Automatski na tabletu, na zahtev drugde
* Tablet u uspravnom položaju: bočni paneli postaju fioke preko editora, koje se otvaraju dugmetom sa obe strane listova, jedna po jedna; same se zatvaraju kada se objekat otvori, a raspored u vodoravnom položaju se ne menja
* Tastatura na ekranu: editor, njegovi predlozi i prozori ostaju iznad nje, a traka daje SQL znakove (`*`, `;`, navodnike, zagrade…), Tab, strelice, poništavanje i Izvrši
* Rezultati, prstom: ručice u oba ugla izbora ga proširuju, a tabela se pomera kod ivica; tabele, konekcije, snipeti i paneli prevlače se posle dugog pritiska
* iPad (eksperimentalno): ono što tamo ne može da radi više se ne nudi (terminal, fascikle, ažuriranja), a Oracle kaže zašto; konekcije se proveravaju čim se vratite u aplikaciju, a na otvorenu transakciju ukazuje se pre nego što je napustite
* Android tablet (eksperimentalno): ista aplikacija, kao potpisan APK koji se instalira sa stranice izdanja i sa najavom novih verzija u aplikaciji, sa lozinkama čuvanim u Android Keystore-u, skriptama koje se otvaraju iz memorije tableta i čuvaju na istom mestu, sertifikatima instaliranim na uređaju i pokretom za nazad koji zatvara prozor ili meni na vrhu, a nikada ne zatvara aplikaciju
* Nova baza (početna strana › Fajl, meni „+”, paleta komandi): napravite SQLite bazu (po želji šifrovanu) ili DuckDB bazu u datoteci, ili PostgreSQL, SQL Server, MySQL ili MariaDB bazu na serveru za koji već imate vezu; njena veza se odmah čuva i otvara
* Modelovanje uz AI (meni šeme, ili odmah posle pravljenja baze): opišite šta baza treba da čuva ili šta treba da se promeni, a AI predlaže tabele, kolone, ključeve, indekse i ograničenja. Označite šta zadržavate, pogledajte dobijeni dijagram i skriptu koju Datanuki piše za vašu bazu, pa je primenite ili doterajte novim zahtevom. Upozorenja kažu šta briše ili pretvara podatke; šalje se samo struktura i ništa se ne izvršava bez vaše potvrde. Sve baze osim Salesforce-a
* Licence trećih strana (Podešavanja › O programu): svaka komponenta koja se isporučuje uz Datanuki, Rust krejtovi, npm paketi, C / C++ biblioteke (SQLite, SQLCipher, OpenSSL, DuckDB) i Bestiaire kit, sa verzijom, licencom i tekstom obaveštenja; pretraga po nazivu ili licenci

### 🐛 Ispravke

* Meni viši od prozora se pomera umesto da bude odsečen pri dnu, a meni otvoren blizu dna ostaje ceo vidljiv
* SQL Server: aktivnost baze više ne prijavljuje grešku dok se druga sesija povezuje, niti kada je neka neaktivna duže od 24 dana
* Dizajn tabele: preimenovanje kolone primarnog ključa više se ne smatra promenom ključa (nepotrebno upozorenje; ključ obrisan pa ponovo dodat na MySQL-u i MariaDB-u)
* Dizajn tabele, SQL Server: kolona sa podrazumevanom vrednošću ili CHECK ograničenjem može da se izmeni, preimenuje i obriše; ograničenje se uklanja tokom izmene, pa se vraća

## 0.9.1 (2026-12-23)

### ✨ Novosti

* Vaultee trezori: `vaultee.db` se otvara tajnom frazom ili rezervnim ključem trezora, uz fajl `vaultee.keystore.json` pored njega, umesto da bude odbijen; ključ baze nikad ne napušta aplikaciju
* Panel Terminal: kada nijedan terminal nije otvoren, dostupni interpreteri i alati baza prikazani su kao liste, sa programom koji svaki pokreće ili razlogom zbog kog nije dostupan

### 🐛 Ispravke

* SQL*Plus otvoren iz veze dobija lozinku u tri slučaja u kojima ju je tražio ili odbijao: lozinka uneta pri otvaranju veze, a nije sačuvana (važi i za psql, sqlcmd i mysql), SQL*Plus na jeziku koji nije engleski (`NLS_LANG=FRENCH_…`), lozinka koja sadrži `@`, `/`, razmak ili drugi poseban znak
* Kada nema lozinke za prosleđivanje, terminal to kaže umesto da nagađate

## 0.9.0 (2026-12-23)

### ✨ Novosti

* Izdvajanje povezanih redova: „Izdvoji povezane redove…” na tabeli, ili na izabranim redovima rezultata, uzima nekoliko redova i sve što ide uz njih prateći strane ključeve u oba smera, da bi se slučaj iz produkcije obnovio u test bazi; rezultat ide u SQL skriptu (INSERT redosledom zavisnosti) ili pravo u drugu konekciju, sve ili ništa. Imena, e-adrese, telefoni, adrese, IBAN… prepoznaju se i zamenjuju izmišljenim, ali verovatnim vrednostima, svuda istim za istu vrednost i bez povratka na prave; za svaku kolonu birate sami, a kolona maskirana na konekciji nikad ne izlazi otvoreno
* Šifrovani SQLite: fajlovi zaštićeni SQLCipher-om (verzije 1 do 4) otvaraju se tajnom frazom ili sirovim ključem, koji se čuva u sistemskom privesku ključeva kao lozinka; šifrovan fajl se prepoznaje čim se izabere

### 🐛 Ispravke

* SQL Server veza koja koristi Azure CLI sesiju više ne traži lozinku pri otvaranju

## 0.8.4 (2026-12-22)

### 🐛 Ispravke

* Rezultati, više izabranih redova: meni izbora briše, vraća, duplira ili kopira (i kao INSERT) sve izabrane redove, a ne više samo onaj ispod pokazivača; isti meni se otvara i na brojevima redova
* Rezultati: sortiranje, filteri, odeljci, izbor i položaj pomeranja ostaju sačuvani kada pređete na drugi list, drugi rezultat, Konzolu ili grafikon i vratite se; sortiranje, filteri i odeljci ostaju i kada se isti upit ponovo izvrši
* Rezultati: ponovno izvršavanje upita, filtriranje i sortiranje u „Izmeni podatke”, kao i zatvaranje rezultata, njegovog lista, kartice ili aplikacije pita pre odbacivanja izmena u mreži koje još nisu primenjene, umesto da se izgube bez upozorenja

## 0.8.3 (2026-12-22)

### ✨ Novosti

* Beleške o izdanju na vašem jeziku: „Beleške o izdanju” u pomoći i prozor za ažuriranje prikazuju ih na engleskom, francuskom ili srpskom, prema jeziku interfejsa; prozor ažuriranja takođe okuplja beleške svih verzija koje ono donosi
* Podešavanja: prenatrpani odeljak „Editor i rezultati” podeljen je na **Editor**, **Izvršavanje i rezultati**, **Veze** i **Oracle**, svaki sa svojim podnaslovima
* Podešavanja › Veze: „Automatski ponovo poveži vraćene kartice” uključuje ili isključuje automatsko povezivanje kartica ponovo otvorenih pri pokretanju, i sada se primenjuje odmah, bez ponovnog pokretanja Datanuki-ja
* Šema u obliku datoteka: „Izvezi u datoteke…” u meniju šeme upisuje po jednu `.sql` datoteku za svaki objekat (tabele, pogledi, rutine, paketi, okidači…) i `datanuki-schema.json`, sortirano i bez datuma, da bi Git diff pokazivao samo stvarne promene; poređenje prihvata takvu fasciklu umesto baze (baza ↔ fascikla sa skriptom koja usklađuje bazu, ili fascikla ↔ fascikla između dve verzije bez ijedne otvorene baze), a „Izveštaj…” čuva razlike u Markdown-u, kolonu po kolonu
* Šema u obliku datoteka, referentni podaci: prozor za izvoz označava tabele parametara i šifarnika čiji redovi idu uz šemu (`data/<table>.json`, jedan red po redu teksta, sortirano po ključu, da bi Git diff pokazao svaki dodat, uklonjen ili izmenjen red); poređenje ih upoređuje sa bazom (uz skriptu INSERT / UPDATE / DELETE) ili sa drugom fasciklom, a „Izveštaj…” čuva Markdown ili samostalnu HTML stranicu sa redovima koji se razlikuju
* Datoteke sa podacima kao baza: prevucite CSV, TSV, JSON, Parquet ili Excel / OpenDocument datoteke na prozor (ili Fajl › „Otvori datoteku sa podacima…”) i one se otvaraju u kartici „Datoteke sa podacima”, DuckDB bazi u memoriji u kojoj svaka datoteka postaje pogled sa njenim imenom (po jedna tabela za svaki list radne sveske); više datoteka iz iste kartice spaja se u SQL-u, uz uobičajeno stablo objekata i automatsko dovršavanje, a kartica ih ponovo otvara posle ponovnog pokretanja. Ništa se ne preuzima: čitači CSV, JSON i Parquet formata sada su ugrađeni u Datanuki
* Radionica „Lokalni podaci”: Fajl › „Otvori radionicu „Lokalni podaci”” otvara DuckDB bazu sačuvanu na ovom računaru, u kojoj prevučene datoteke ostaju kao pogledi, a `CREATE TABLE … AS SELECT …` čuva rezultate od jedne sesije do druge
* Priključene baze: u kartici „Datoteke sa podacima” ili u radionici, „Priključi bazu…” priključuje sačuvanu PostgreSQL, MySQL, MariaDB, SQLite ili DuckDB konekciju samo za čitanje, da bi se produkciona tabela spojila sa CSV-om, ili dve baze, u jednom upitu; lozinka ostaje u privesku ključeva (predaje se DuckDB-u kroz privremenu tajnu, odmah obrisanu), maskirane konekcije se nikad ne priključuju, a potrebno DuckDB proširenje preuzima se tek uz vašu saglasnost
* Izvoz u Parquet: prozor Izvezi upisuje rezultat ili celu tabelu u tipizovanu, komprimovanu Parquet datoteku (celi brojevi, decimalni sa svojom preciznošću, datumi, vremenske oznake sa vremenskom zonom, binarni podaci)
* Kopiranje u drugu konekciju: „Kopiraj u drugu konekciju…” na tabeli, na više tabela (meni fascikle Tabele) ili na rezultatu upisuje redove direktno u drugu sačuvanu bazu, čak i drugog tipa (Oracle u PostgreSQL, rezultat u radionicu „Lokalni podaci”…); tabela se pravi sa prevedenim tipovima, ključevima i indeksima, ili se redovi dodaju postojećoj tabeli čije se kolone uparuju po nazivu; redovi prolaze bez ograničenja, uz prikaz napretka i dugme Zaustavi, sve ili ništa po tabeli
* Filteri po koloni u svim rezultatima: levak u zaglavlju kolone zadržava redove koji sadrže tekst, veći su od neke vrednosti, nalaze se između dva datuma, prazni su…, ili čija je vrednost označena na listi; „Filtriraj po ovoj vrednosti” i „Isključi ovu vrednost” u meniju ćelije; upit se ne izvršava ponovo
* Širine i redosled kolona: prevlačenje zaglavlja pomera kolonu, dvoklik na ivicu je prilagođava sadržaju; raspored se pamti po upitu (po tabeli u „Izmeni podatke”)
* Rezultat kao zapis, za veoma široke tabele: red po red, polja jedno ispod drugog, uz traženje polja, sakrivanje praznih polja po želji, strelice za prelazak sa reda na red i izmenu kao u mreži
* Planovi izvršavanja, statistika izvršavanja: stvarni plan sada pokazuje šta je upit potrošio, kao Oracle autotrace ili `STATISTICS IO` na SQL Serveru — logička i fizička čitanja (consistent gets, block gets, čitanja unapred), veličina redo ili WAL dnevnika, memorija sortiranja i heširanja, privremeni prostor, procesor, paralelizam, skenirani redovi ili redovi pročitani preko indeksa (MySQL, MariaDB) —, svaki broj objašnjen u opisu, sa čitanjima sabranim po tabeli (PostgreSQL, SQL Server, Oracle); poređenje dva plana ih obuhvata
* Planovi izvršavanja, prikaz grafa: „Tabela / Graf” na tabli plana crta plan kao stablo, od rezultata levo do tabela desno, sa vezama koje su deblje što je redova više; skupe operacije se ističu, klik prikazuje detalje operacije, grane se sažimaju, a pomeranje i zumiranje su kao u dijagramima (i strelicama)
* Teme „Godišnja doba”, tamna i svetla, zamenjuju praznične teme: njihove boje prate priliku dana (Božić, Nova godina, Uskrs, inače zima, proleće, leto ili jesen), uz diskretno animirano nebo (sneg, konfete i vatromet, latice, svici ili lišće); tokom cele godine logo i ikona prozora nose dodatak prilike (kapu Deda Mraza, šešir za proslavu, zečje uši, vunenu kapu, venac od cveća, slameni šešir, beretku). Podešavanja › Izgled › Godišnja doba i praznici: prilika, hemisfera, zapadni ili pravoslavni kalendar praznika
* Paketi i tipovi (Oracle): stablo objekata razdvaja zaglavlje od tela, sa podnivoima **Spec** i **Body**, svaki sa svojom oznakom greške; iznad koda se Spec, Body ili oba prikazuju jednim klikom u istom listu
* Definicija jednim klikom: klik na paket, proceduru, funkciju, okidač, sekvencu, tip… u stablu objekata prikazuje njegov kod u listu za pregled (naslov kurzivom), koji preuzima sledeći objekat; dvoklik, izmena ili izvršavanje zadržava list. Tabele i pogledi se šire kao i ranije
* Greške kompilacije u kodu (Oracle): sporna reč je podvučena, njen red i naredba obojeni, sa porukom pri prelasku mišem i spiskom grešaka ispod editora, na klik od njihovog reda; osvežavaju se kada kompajlirate, a do njih se stiže i iz „Neispravni objekti…”
* Skupljanje koda: strelice pored brojeva redova skupljaju i šire upite, funkcije, blokove, petlje, uslove, zagrade i komentare, u definicijama kao i u svakom SQL listu; „Skupi sve” i „Raširi sve” sa trake alata, iz palete ili sa tastature
* Konzola: prati poslednju naredbu dok se skripta izvršava; kada je pomerite naviše radi čitanja, ostaje na mestu dok se ne vratite na kraj ili ponovo ne pokrenete izvršavanje
* Tabele slika i dokumenata (Oracle, SQL Server, PostgreSQL, MySQL, MariaDB, SQLite): upit nad tabelom sa primarnim ključem prikazuje redove bez preuzimanja svakog dokumenta, samo njegovu veličinu i vrstu; sadržaj se čita kada ga otvorite, preuzmete ili izvezete
* Nazivi objekata u editoru: Podešavanja › Editor › „Nazivi objekata“ daje tabelama, pogledima, paketima, procedurama, sekvencama… boju njihove vrste iz stabla objekata, sa ikonom ili bez nje, u listovima i u definicijama; podrazumevano isključeno, bez ijednog dodatnog upita na serveru

### 🐛 Ispravke

* Rezultati: samo isti upit izvršen ponovo ažurira svoju karticu rezultata; drugi upit, ili isti izmenjen, ponovo otvara svoju karticu umesto da zameni prikazanu
* Bezbednost: binarna vrednost ili EXEC naredba koja počinje mnogim ponovljenim komentarima više ne zamrzava interfejs; lozinka utPLSQL naloga koji priprema „Pripremi testove…” bira se ravnomerno među svim njenim znakovima
* Izvoz i uvoz: SQL izvoz DuckDB tabele upisuje binarne vrednosti koje DuckDB prihvata; uvoz datoteke u široku Oracle tabelu više ne prelazi njeno ograničenje od 999 vrednosti po naredbi
* Rezultati: lepljenje više redova u sortiranu mrežu popunjava redove onako kako su prikazani, a ne više redosledom upita
* Stablo objekata: „Ponovo kompajliraj” na Oracle paketu više ne javlja uspeh kada njegovo telo ostane neispravno
* AI pomoć uz GitHub Copilot: lista modela prikazuje sve modele vaše pretplate, pročitane iz Copilot CLI-ja, umesto samo „auto”
* SQL*Plus na Windows-u, sa Instant Client Light klijentom koji instalira Datanuki: veza više ne propada sa greškom „ORA-12735: Instant Client Light: unsupported client character set“
* SQL Server: `CREATE` ili `ALTER` pogleda, procedure, funkcije, okidača ili šeme radi iz radnog lista (do sada je uvek bio odbijen, „must be the first statement in a query batch”), `#privremena` tabela ostaje posle naredbe koja je pravi, a uneti `COMMIT` ili `ROLLBACK` više ne prijavljuje grešku o broju transakcija
* Oracle: opadajući indeksi i indeksi nad izrazom prikazuju svoju kolonu ili izraz umesto `SYS_NC00011$`, u dizajnu tabele, stablu i poređenju; primarni ključ je prvi među indeksima tabele
* Planovi izvršavanja: sortiranja i heširanja koja se prelivaju na disk prijavljuju se na Oracle-u, i u više slučajeva na SQL Serveru i PostgreSQL-u; na PostgreSQL-u kolona „Čitanja” broji sve pročitane blokove, a ne više samo one koji su već u memoriji, kao na ostalim bazama
* PostgreSQL: otkazivanje upita u samom trenutku pokretanja uvek ga zaustavlja
* PostgreSQL i SQL Server, ručna potvrda: stablo i automatsko dovršavanje više ne čekaju dug upit iz radnog lista kada nema izmena za potvrdu
* MySQL i MariaDB: povezivanje više ne propada kada se neka baza na serveru obriše baš u tom trenutku

### ⚡ Performanse

* „+N redova” i „Svi redovi” više ne izvršavaju upit ponovo na PostgreSQL-u, SQL Serveru i Oracle-u: čitanje se nastavlja tamo gde je stalo, a mreža zadržava položaj, sortiranje i izmene. SQL Server i PostgreSQL takođe prestaju da šalju ostatak ogromne tabele kada se dostigne ograničenje. Čitanje na čekanju zatvara se posle nekog vremena (30 sekundi na SQL Serveru, minut na PostgreSQL-u, četvrt sata na Oracle-u), ili pre svake izmene iz Datanukija, da ne bi dugo držalo zaključavanja; „+N redova” tada ponovo izvršava upit, kao i ranije

## 0.8.2 (2026-12-18)

### ✨ Novosti

* Linux ARM64: Datanuki se instalira i na Linux računare sa ARM procesorom (`.deb`, `.rpm`, AppImage), na primer Ubuntu u virtuelnoj mašini na Mac-u sa Apple Silicon procesorom
* macOS: Datanuki je potpisan i overen od strane Apple-a; otvara se bez zaobilaženja preko System Settings › Privacy & Security

## 0.8.1 (2026-12-18)

### ✨ Novosti

* Automatska ažuriranja: Datanuki traži novu verziju pri pokretanju, zatim na svakih šest sati, među izdanjima objavljenim na GitHub-u; najavljuje je oznaka na traci kartica, njene novosti se čitaju pre preuzimanja, paket se proverava po potpisu, a zatim „Ponovo pokreni i instaliraj” rešava otvorene transakcije i čuva radne listove i kartice pre nego što ponovo pokrene Datanuki u novoj verziji (Windows, macOS, Linux: AppImage, .deb, .rpm); automatska provera se isključuje u Podešavanja › O programu, ili na celom računaru promenljivom `DATANUKI_UPDATES=off`
* Licenca: izvorni kod Datanukija je sada javan, pod licencom GPL-3.0 ili novijom (umesto MIT); verzije do 0.8.0 ostaju pod MIT licencom

### 🐛 Ispravke

* Sezonska kapa na Windowsu: ikona na traci zadataka i u Alt+Tab sada nosi kapu (nosila ju je samo ikona naslovne trake)
* Oracle: `DESC` / `DESCRIBE` radi u radnim listovima kao u SQL*Plus-u (vraćao je „ORA-00900: invalid SQL statement”): kolone tabele ili pogleda (naziv, NOT NULL, tip), uključujući sinonime, argumenti procedure, funkcije ili članova paketa, atributi objektnog tipa, prikazani u mreži
* Praznični sneg: opis podešavanja kaže da li sneg trenutno pada, ili zašto ne pada (tema, isključene animacije, lakši prikaz, animacije smanjene u sistemu)
* Bezbednost: komponente Datanukija su ažurne, među njima i komponenta za SSH tunele, koja dobija nekoliko bezbednosnih ispravki

## 0.8.0 (2026-12-18)

### ✨ Novosti

* Provera stanja (meni šeme › „Provera stanja…”): radni list pregleda strukturu šeme — strani ključevi bez indeksa, suvišni indeksi (duplikati, početak dužeg indeksa, samo kolona primarnog ključa), tabele bez primarnog ključa — i, na PostgreSQL-u, SQL Serveru i Oracle-u, konfiguraciju i administraciju servera: prelivanje identifikatora transakcija, neaktivni slotovi replikacije, rizični parametri i opcije, rezervne kopije, skoro puni tablespace-ovi, redovi `trust` u pg_hba.conf, aktivan nalog sa, lozinke iz instalacije, indeksi koji se nikad ne čitaju ili su neupotrebljivi, neuspeli zakazani poslovi, najskuplji upiti (sa svojim planom) i dominantna čekanja (provera kojoj treba pravo koje nalog nema je „nije provereno”, uz razlog) — sa ispravkom svakog nalaza koja se otvara u radnom listu za pregled, a nikad se ne izvršava sama; nalaz se zanemaruje za vezu, uz razlog; izveštaj se kopira ili čuva kao Markdown; samo za čitanje, na svim bazama osim Salesforce-a
* Provera stanja: dugme „Ispravi” za bezbedne ispravke (indeks stranog ključa, suvišan indeks, VACUUM tabele, parametri učitani bez ponovnog pokretanja, opcije baza i rast datoteka SQL Servera, neupotrebljiv Oracle indeks): skripta se prikazuje i potvrđuje, zaštite veze se poštuju, izvršava se na zasebnoj vezi, a zatim se provera ponovo pokreće da potvrdi da je nalaz nestao; „Ispravi sve (N)” za celu proveru; ono što traži ponovno pokretanje ili dira bezbednost ostaje skripta za pregled
* Provera stanja i AI: „Objasni” na nalazu (šta znači za ovu bazu, kako ga ispraviti na ovoj verziji, kako to proveriti) i „AI plan akcija” (provera sažeta u najviše pet akcija, od najhitnije do najmanje hitne, svaka sa svojom skriptom za pregled), u panelu AI asistent; šalju se nalazi, skripte i struktura, nikad podaci: vrednosti skupih upita su zamenjene sa `?`
* Provera stanja: svaka provera se čuva i upoređuje sa prethodnom — „Od provere od …” daje nove, rešene, pogoršane i poboljšane nalaze, svaki nalaz nosi svoju oznaku (stara vrednost u opisu kada se promenila), a rešeni nalazi su navedeni na dnu; starija provera se bira sa liste; čuva se 30 provera po šemi, prenose se sa okruženjem; Markdown izveštaj i AI plan akcija uzimaju poređenje u obzir
* Provera stanja: „Nadgledaj” je ponovo pokreće u redovnim razmacima (od svakog sata do svake nedelje) iz panela Nadzor, na zasebnoj vezi i samo za čitanje, i upozorava kada se od prethodne provere pojave novi ili pogoršani nalazi, od izabrane ozbiljnosti; svaka ponovo pokrenuta provera ulazi u istoriju, zanemareni nalazi se ne računaju
* Provera stanja: „Runbook” otvara runbook za otklanjanje — za svaku proveru sa nalazima, od najozbiljnije do najmanje ozbiljne, njeni nalazi (označeni u odnosu na prethodnu proveru), upit koji ih proverava, njihove ispravke za pregled i kontrola koju treba uraditi posle; prolazi se ćeliju po ćeliju u sesiji kartice, uključujući zaštite, i čuva kao .md
* Aktivnost baza: grafikon aktivnih sesija uživo, naslaganih prema onome što rade ili čekaju (procesor, disk, potvrde, mreža, ostala čekanja, zaključavanja), za 5 ili 15 minuta, sa detaljima trenutka pri prelasku mišem; nastaje iz liste sesija koja se već čita na svakih 5 s, bez dodatnog upita na serveru
* Provera stanja na MySQL-u i MariaDB-u: parametri (InnoDB keš ostao na 128 MB, isključen dnevnik sporih upita — ponovo se uključuje jednim klikom na „Ispravi” —, InnoDB dnevnik koji se ne upisuje pri svakoj potvrdi, najveći broj veza blizu max_connections), binarni dnevnik isključen ili se nikad ne briše, rizični nalozi (root otvoren za druge mašine, anonimni nalozi, nalozi bez lozinke), replikacija zaustavljena ili u zaostatku, i najskuplji upiti prema performance_schema (normalizovan tekst pod EXPLAIN); „MySQL” veza ka MariaDB serveru prepoznaje se po verziji
* Vođena dijagnoza (meni šeme › „Vođena dijagnoza…”, paleta komandi, list provere stanja; uključena AI pomoć): opišite simptom („baza je spora od 10 časova”) i AI traži uzrok korak po korak, birajući čitanja iz zatvorenog kataloga — trenutne sesije, aktivnost poslednjih minuta, provere stanja baze, struktura, izmenjeni parametri, skladište, zakazani poslovi — koja Datanuki izvršava samo za čitanje, a zatim predlaže dijagnozu sa skriptama za pregled. AI sama ništa ne izvršava, ništa od poslatog ne nosi podatke (vrednosti upita zamenjene sa `?`, ni nalozi ni računari), poslati tekst može se pogledati za svako čitanje, a na produkcionoj vezi svaki korak čeka vašu saglasnost. PostgreSQL, SQL Server, Oracle, MySQL i MariaDB.
* Administracija servera (meni šeme › „Administracija…”, paleta komandi, Aktivnost baza): radni list za PostgreSQL, SQL Server, Oracle, MySQL i MariaDB — **Parametri** servera filtrirani po imenu, kategoriji, izmenjeni ili koji čekaju ponovno pokretanje, sa važećom vrednošću, podrazumevanom vrednošću i granicama, menjaju se kroz ALTER SYSTEM (opseg memorija / SPFILE na Oracle-u), sp_configure ili SET PERSIST; **Korisnici i uloge**: kreiranje, dodeljivanje ili opozivanje uloga, zaključavanje, lozinka, istek, brisanje, atributi PostgreSQL uloga; **Zakazani poslovi** (pg_cron, SQL Server Agent, DBMS_SCHEDULER, događaji MySQL-a / MariaDB-a) sa rasporedom, sledećim izvršavanjem, porukom poslednjeg neuspeha i istorijom, pokreću se, zaustavljaju, uključuju, isključuju ili brišu, a zaustavljen planer se ističe (i ponovo pokreće na MySQL-u / MariaDB-u); **Skladište**: tablespace-ovi, fajlovi, grupe fajlova, baze ili šeme sa zauzetim prostorom, fajlovi Oracle-a i SQL Servera se povećavaju, postaju proširivi ili se dodaju; svaka skripta se prikazuje pre izvršavanja u zasebnoj sesiji, lozinke nikad otvoreno (SCRAM-SHA-256 otisak za PostgreSQL)
* Oracle veza: podešavanje „Oracle Diagnostics Pack pod licencom” (kartica Bezbednost), podrazumevano isključeno; bez njega Datanuki nikad ne čita istoriju aktivnih sesija (ASH) ni AWR, čije samo čitanje može da uoči Oracle-ova revizija licenci; sa njim provera stanja čita opterećenje poslednjeg sata
* Stablo: administrativne komande na desni klik, prema bazi — uključivanje ili isključivanje okidača, okidača tabele ili svih okidača šeme (PostgreSQL, SQL Server, Oracle), ograničenja ili stranog ključa (Oracle, SQL Server), ponovna izgradnja indeksa, ponovno prikupljanje statistika, osvežavanje materijalizovanih pogleda; na Oracle-u, „Ponovo kompajliraj neispravne objekte” na šemi ili na fascikli (Paketi, Tipovi, Okidači…); skripta se prikazuje pre izvršavanja
* Dizajn tabele: kartica „Okidači” (SQLite, PostgreSQL, SQL Server, Oracle, MySQL, MariaDB) — trenutak, operacije, nivo i kod svakog okidača (sa pozvanom funkcijom na PostgreSQL-u); isključuju se, ponovo uključuju ili brišu iz skripte tabele, menjaju u radnom listu, ili se novi pravi iz šablona
* Mreža rezultata: izbor kao u tabelarnom programu — prevlačenje preko ćelija, Shift + klik ili Shift + strelice za opseg, klik na broj reda za ceo red, „Izaberi kolonu” u meniju zaglavlja, Ctrl+A (⌘A) za sve; Ctrl+C (⌘C) kopira izbor bez otvaranja unosa, kao tabelu koja se nalepljuje u Excel, a njegov meni ga kopira i sa nazivima kolona ili kao listu; traka ispod mreže daje broj ćelija, zbir, prosek, minimum i maksimum; u mreži za izmenu, Delete postavlja izbor na NULL
* Editor: podešavanje „Prazan red završava naredbu” (Editor i rezultati) — kada je isključeno, kao u Toad-u, prazan red više ne razdvaja dve naredbe: završavaju je samo `;`, `/`, `GO` ili nova naredba na početku reda
* Rezultati: naredba izvršena ponovo, čak i izmenjena, zamenjuje prikazanu karticu rezultata umesto da otvori još jednu; čioda (pored dugmeta Ponovi, ili meni kartice) je zakačinje da bi se zadržala
* Izvrši na više baza: podržane su Oracle SQL*Plus skripte — `@datoteka`, `@@datoteka` i `START` čitaju se jednom pri pokretanju i razvijaju u svakoj bazi, promenljive `&`, `DEFINE` i `ACCEPT` traže se jednom; na primer za instaliranje paketa isporučenog u datotekama na sve razvojne baze
* Panel Terminal (meni Prikaz, paleta komandi ili Ctrl+Alt+T, ⌘⌃T na macOS-u): PowerShell, Komandna linija ili Git Bash na Windowsu, zsh, bash ili fish na macOS-u i Linuxu, otvoreni u vašoj ličnoj fascikli, više njih po kartici; boje i font teme, kopiranje i nalepljivanje kao u uobičajenim terminalima (Ctrl+Shift+C / Ctrl+Shift+V, ⌘C / ⌘V), sam Ctrl ostaje programu; `DATANUKI_TERMINAL=off` ih isključuje na zaključanom računaru
* SQL*Plus u panelu Terminal: za Oracle vezu, „SQL*Plus · ime veze” ga otvara već povezanog sa bazom kartice (ista adresa, isti nalog, uključujući SYSDBA, tekuća šema primenjena), a sačuvanu lozinku Datanuki upisuje na odzivu, nikad u komandnoj liniji; ili bez veze (`/nolog`). Sesija odvojena od sesije radnih listova; potvrda na produkcionoj bazi; odbijeno za vezu samo za čitanje ili sa maskiranim podacima. Ako SQL*Plus nedostaje: „Instaliraj SQL*Plus” ga preuzima sa Oracle-ovog sajta zajedno sa Instant Client-om (Windows, Linux; veličina i zbir se proveravaju)
* Alati ostalih baza u panelu Terminal: psql (PostgreSQL), sqlcmd (SQL Server), mysql ili mariadb (MySQL, MariaDB) i sqlite3, otvoreni već povezani sa bazom kartice kao Datanuki (isti niz ili ista polja, isti TLS režim, tekuća šema PostgreSQL-a), a sačuvana lozinka nikad nije u komandnoj liniji; iste mere opreza kao za SQL*Plus. Alat se traži u PATH-u i na uobičajenim mestima (Program Files, Homebrew, Postgres.app, /opt/mssql-tools18); ako nedostaje, njegova stavka je posivljena
* Dugme „Izvrši naredbu”: strelica pored njega otvara druge načine izvršavanja (svi redovi, skripta, na više baza, u SQL*Plus-u), do sada dostupne samo desnim klikom
* „Izvrši u SQL*Plus-u” (strelica dugmeta Izvrši na Oracle radnom listu): izbor, inače ceo radni list, izvršava SQL*Plus povezan sa bazom kartice u panelu Terminal, koji posle ostaje otvoren; radni list vezan za sačuvanu .sql datoteku izvršava se sa `@datoteka` iz njene fascikle (njeni relativni `@` i `@@` rade). Pravila SQL*Plus-a (`;` ili `/` završavaju naredbe), zasebna sesija, iste mere opreza kao za povezani SQL*Plus; na produkcionoj bazi skripta se potvrđuje pre svakog izvršavanja
* Praznične teme (Podešavanja › Izgled): „Praznična noć” i „Snežno jutro”, sa diskretnim snegom koji se pomera pred mišem i gomila na dnu prozora (podešavanje „Praznični sneg”; nikad bez animacija ni u lakšem prikazu), i nekoliko dobro skrivenih iznenađenja; od 1. decembra do 6. januara, bez obzira na temu, logo i ikona prozora nose Deda Mrazovu kapu (podešavanje „Sezonska kapa”)

## 0.7.0 (2026-12-10)

### ✨ Novosti

* Tastatura (Podešavanja › Tastatura): profili tastera — Datanuki, Oracle SQL Developer, Toad for Oracle, SQL Server Management Studio, DBeaver — za izvršavanje, plan i formatiranje kao u alatu na koji ste navikli, i lični tasteri za svaku komandu, uneti njihovim pritiskom; već zauzeta kombinacija se ističe i može se razmeniti sa drugom komandom
* Rezultati: dugme „+N redova” pored „Svi redovi” kada je ograničenje dostignuto — učitava sledećih N redova (N: broj redova iz podešavanja), koliko god puta treba
* Ručna potvrda kao podrazumevana (postojeća podešavanja prelaze na nju jednom), i podešavanje po vrsti baze u „Editor i rezultati”: na primer automatska za SQLite, ručna za Oracle
* Oznake kodova: komentari napisani kao „Kod:Oznaka” (`1:Stalni`) kao i „Naziv:Vrednost” (`Stalni:1`, `Aktivan:A`)

### 🐛 Ispravke

* Oznake kodova: prikazuju se bez obzira na velika i mala slova u nazivu tabele u upitu (`from employees` na Oracle-u, `FROM Clients` na PostgreSQL-u), a neuspelo čitanje ih više ne gasi na pet minuta za tu tabelu
* Automatsko dovršavanje: naziv tabele izabran sam više se ne stavlja pod navodnike (`"EMPLOYEES"` na Oracle-u); pod navodnike idu samo nazivi kojima je to potrebno (mešana velika i mala slova, razmaci…)

## 0.6.0 (2026-12-05)

### ✨ Novosti

* Jump List Windowsa i meni Dock-a na macOS-u: desni klik na ikonu Datanukija (traka zadataka, Start meni, Dock) nudi zakačene i nedavne veze — otvorene u svojoj kartici, uz pokretanje Datanukija po potrebi — i zadatke „Novi radni list”, „Otvori SQL fajl…” i „Nova veza…”
* Početna: veza se zakačinje jednim klikom na čiodu njene pločice (ili iz njenog menija) — prelazi na vrh svoje fascikle i u Jump List / meni Dock-a
* Početna: grupne radnje — „Izaberi” (ili Ctrl / ⌘ + klik, Shift + klik za opseg, polje fascikle za ceo njen sadržaj), zatim, za sve označene veze odjednom: dodate ili uklonjene oznake, okruženje, fascikla, boja, kačenje, provera ili brisanje; prevlačenje označene veze nosi ceo izbor u fasciklu ili van fascikle
* Početna: veze poređane abecedno u svakoj fascikli („Baza 2” pre „Baza 10”), zakačene na vrhu
* Isečci: polje „Dopuni iz trenutne šeme” iznad upita — automatsko dovršavanje nudi tabele, kolone i rutine tekuće šeme kartice, bez obzira na bazu kojoj je isečak namenjen („Poveži se” ako kartica nije povezana); izbor se pamti

### 🐛 Ispravke

* Windows: Datanuki se pokreće i kada na računaru nije instaliran „Microsoft Visual C++ Redistributable” (C++ biblioteka DuckDB-a je sada ugrađena u izvršni fajl); Oracle Instant Client-u je i dalje potreban
* Oracle: veza uvezena iz Toad-a ili SQL Developer-a čiji TNS alias nije bio u `tnsnames.ora` pronađenom pri uvozu sada se povezuje čim se fajl pronađe (fascikla izabrana u podešavanjima), bez ponovnog uvoza; početna strana je prikazuje kao „nalog@ALIAS”

## 0.5.0 (2026-12-02)

### ✨ Novosti

* Isečci: „Napiši uz AI” u prozoru isečka — AI piše opisani upit sa parametrima `${naziv}` za vrednosti koje se unose, i imenuje isečak ako nema ime; otvorena iz kartice iste baze, poznaje strukturu njene šeme, nikad podatke
* Isečci: „Dupliraj” i na timskom isečku, a kopija (kao i svaki novi isečak) smešta se po izboru u „Moji isečci” ili u timsku biblioteku kada je podešena
* Isečci: pomoć za parametre `${naziv}` u prozoru (primer, redosled unosa, parametri pronađeni u upitu) i dugme „Umetni parametar”; izgled skupljen na svoj pregled, da bi ostalo mesta za upit, čije polje prati veličinu prozora a ne spušta se ispod 200 px
* Mreža rezultata: oznake kodova — kada kolona (Oracle, ali i ostale baze) opisuje svoje vrednosti u komentaru (`1 = Stalni, 2 = Na određeno`) ili u CHECK ograničenju (`IN (0 /* Nacrt */, 1 /* Odobreno */)`), oznaka se prikazuje pored koda u svakoj ćeliji, a ceo spisak u opisu zaglavlja
* Rezultati: dugme „Ponovi upit” (↻) na traci prikazanog rezultata — ponovo izvršava naredbu koja ga je dala, čak i posle izmene editora (tekst u opisu, parametri preuzeti iz radnog lista), a novi rezultat zamenjuje stari
* Dizajn tabele: datum poslednjeg prikupljanja statistika optimizatora (Oracle, PostgreSQL, SQL Server, MySQL, MariaDB), sa njihovom starošću, procenjenim redovima i redovima izmenjenim od tada, upozorenjem kada su zastarele, stare ili zaključane, i „Skripta za prikupljanje” (`DBMS_STATS.GATHER_TABLE_STATS`, `ANALYZE`, `UPDATE STATISTICS`) otvorena u radnom listu
* Planovi izvršavanja: poređenje dva plana radnog lista (pre / posle indeksa, prepravke — vreme, cena, čitanja, potpuna skeniranja, ocena, operacije koje su se pojavile, nestale ili promenile), kolona „Čitanja” stvarnog plana (blokovi pročitani iz memorije i sa diska: PostgreSQL BUFFERS, SQL Server, Oracle), stvarni plan na Oracle-u (kao autotrace u SQL Developer-u, preko `V$SQL_PLAN_STATISTICS_ALL`) i predloženi indeksi — koje prijavljuje baza (SQL Server) ili izvedeni iz filtera potpunog skeniranja — sa svojom CREATE INDEX skriptom otvorenom u radnom listu, a nikad izvršenom sama
* Nadzirani upiti (panel „Nadzor”): upit za čitanje koji se ponovo izvršava svakih N minuta (od jednog minuta do jednog dana) na sopstvenoj vezi, sa upozorenjem kada broj redova ili prva vrednost pređe prag, ili kada se rezultat promeni — u centru obaveštenja, a prozor treperi na traci zadataka ako nije u prvom planu; najduže trajanje, pauza, lista se čuva između dva pokretanja
* Runbook-ovi: operativni dokumenti u Markdown-u čiji su ```sql blokovi ćelije koje se izvršavaju jedna po jedna ili sve redom (zaustavljanje na prvoj grešci), u sesiji kartice — uključujući parametre, zaštite i transakciju —, sa stanjem i pregledom rezultata ispod svake ćelije; čuvaju se kao radni list ili u .md fajl čitljiv svuda, za deljenje u timskom repozitorijumu
* PL/SQL debager (Oracle, eksperimentalno): „Otkloni greške…” na proceduri, funkciji, paketu ili okidaču otvara radni list sa njegovim kodom — tačke prekida klikom na brojeve redova, predložen pozivni blok, Nastavi, sledeći red, uđi u poziv, izađi, stek poziva, promenljive izabranog nivoa, izlaz DBMS_OUTPUT na kraju; preko DBMS_DEBUG na dve zasebne veze, a „Kompajliraj za debagovanje” čini promenljive čitljivim
* Oracle bez prethodne instalacije: prozor preduslova preuzima Oracle Instant Client (Basic Light 23.26, sa Oracle-ovog sajta, veličina i SHA-256 otisak se proveravaju) i smešta ga u fasciklu Datanukija — bez administratorskih prava, uključujući libaio link koji se očekuje na Ubuntu 24.04 —, ili ga instalira iz donete .zip arhive (zatvorena mreža); Linux i Windows, dok macOS ostaje ručno
* Panel „Struktura” (kao Outline u DBeaver-u): struktura radnog lista — PL/SQL jedinice, procedure i funkcije sa parametrima, deklaracije, blokovi, uslovi (IF, petlje, CASE), rukovaoci izuzecima i upiti u kodu, ili klauzule upita (WITH, kolone, spajanja i njihovi ON, uslovi WHERE…); klik vodi u editor, element pod kursorom je istaknut, pretraga
* Izmeni podatke (meni tabele ili pogleda): poseban radni list, mreža za izmenu preko cele visine, sa slobodnim uslovom, filterima po koloni (koji se mogu isključiti), sortiranjem u bazi, „Filtriraj po ovoj vrednosti” / „Isključi ovu vrednost” iz ćelije i, za tabelu sa datumima, trakom broja redova po periodu na kojoj se opseg bira prevlačenjem
* Maskiranje podataka (kartica Bezbednost veze): uključuje se za svaku vezu posebno, za demonstraciju ili bazu klijenta, a primenjuje ga jezgro aplikacije pre svakog prikaza, kopiranja, izvoza, poređenja ili slanja AI-ju — automatsko otkrivanje ličnih ili tajnih podataka po nazivu kolona i obliku vrednosti (imejlovi, telefoni, IBAN, kartice), pravila po koloni (sakrij, zadrži kraj, stabilan token); maskirane kolone se ne mogu menjati; nameće se na računaru sa `DATANUKI_MASK=force`
* Prozor veze u vertikalnim karticama — Veza, Mreža, Bezbednost, Organizacija —, „Veza” uvek prva a ostale se mogu preurediti prevlačenjem (ili Alt+↑ / Alt+↓), a tačka označava karticu sa poljem koje treba ispraviti; u uskom prozoru kartice prelaze iznad obrasca, koji zadržava punu širinu
* Lepljenje redova iz tabelarnog programa (Excel, LibreOffice, CSV) u mrežu za izmenu: vrednosti zamenjuju ćelije počev od izabrane, a višak redova se dodaje, koliko god treba; zaglavlja se prepoznaju po nazivu kolone, brojevi i datumi u francuskom zapisu se pretvaraju, za proveru pre „Primeni”
* Profil kolone (meni zaglavlja mreže): redovi, NULL, različite vrednosti, minimum, maksimum, prosek, dužine, najčešće vrednosti i raspodela brojeva ili datuma, na pročitanim redovima ili, jednim klikom, na celom rezultatu koji izračunava baza; u „Izmeni podatke”, klik na vrednost filtrira po njoj
* Dnevnik izmena (panel Istorija › Izmene): svaka izmena primenjena iz mreže, „Izmeni podatke” ili lepljenjem upisuje se sa svojim naredbama i skriptom za poništavanje izračunatom iz vrednosti pročitanih pre izmene, koja se otvara u radnom listu za pregled pre izvršavanja; u radnom listu „Izmeni podatke”, dugme „Dnevnik” prikazuje dnevnik njegove tabele
* „Kopiraj niz” u prozoru veze: podaci za povezivanje kao pun niz (ADO.NET, JDBC, URL, libpq, ODP.NET ili SQL*Plus, prema bazi), sa lozinkom ako je upravo uneta; pri prelasku na režim „Niz za povezivanje”, niz se upisuje iz polja
* Obeleživači jednim klikom: zvezdica pri prelasku mišem preko svakog objekta stabla dodaje ga u obeleživače (ili ga uklanja), bez prolaska kroz meni

### 🐛 Ispravke

* Zavisnosti objekta (radni list): visina dijagrama se podešava prevlačenjem ručice koja ga odvaja od lista (dvoklik: prvobitna visina, koja se zatim pamti), a liste „Koristi” / „Koriste ga” zauzimaju svu preostalu visinu
* PostgreSQL i DuckDB: odsečak niza (`arr[:3]`) ili ključ DuckDB strukture (`{'a':1}`) više se ne smatra parametrom upita koji treba uneti
* SQL Server: izvršavanje procedure („Izvrši…” u stablu, ili `EXEC proc @Param = vrednost` u radnom listu) više ne traži ponovo njene parametre kao da su parametri upita, i više je ne kvari zamenom njihovih imena vrednostima („Incorrect syntax near '='”); imenovani argumenti EXEC-a, kao oni iz dnevnika Entity Framework-a (`exec sp_executesql …, @p0=5`), više se ne smatraju parametrima
* Mreža rezultata: pri kretanju tastaturom udesno ili ulevo (strelice, Tab, Home, End), mreža se sada pomera tako da izabrana ćelija ostane vidljiva, cela i nikad skrivena ispod brojeva redova, kao što je već radila pri kretanju naniže ili naviše
* Početna: u prozoru srednje širine, podnaslov „Vaše … baze…” više nije sveden na jednu reč po redu; filter i dugmad zajedno prelaze u sledeći red

### ⚡ Performanse

* Brzo pokretanje i sa mnogo kartica: aplikacija se otvara na početnoj strani, kartice ostaju na traci, a svaka se učitava (editori, stablo) i povezuje tek kada se otvori; podešavanje „Pri pokretanju” da se umesto toga vrati poslednja kartica
* Linux: „Automatski” lakši prikaz se konačno uključuje bez grafičke kartice (WebKitGTK skriva naziv WebGL mehanizma: sada to kaže sistem), a DMABUF iscrtavanje WebKitGTK-a, veoma sporo sa vlasničkim NVIDIA drajverom ili bez grafičke kartice, u tim slučajevima se isključuje (osim ako je `WEBKIT_DISABLE_DMABUF_RENDERER` već postavljena)

## 0.4.0 (2026-11-25)

### ✨ Novosti

* Prozori: svi se sada uvećavaju i menjaju veličinu (uključujući potvrde, izbor veze, izvoz…), a njihova glavna oblast prati izabranu visinu — SQL polje isečka, upit i skripta pogleda, skripta poređenja, liste uvoza, veza za proveru ili ciljnih baza, pregled uvoza, neispravni objekti, istorija reda, komentari koje predlaže AI…; u prvobitnoj veličini ostaju nepromenjeni
* Razgovor sa AI (meni AI pomoć › „Razgovaraj sa AI…”, ili prikaz „Razgovor” u panelu AI asistent): slobodna pitanja o bazama podataka — greška viđena u aplikaciji, spor upit, izbor dizajna —, odgovori stižu postepeno, a AI pamti razmene iz razgovora; poznaje strukturu šeme, može joj se priložiti naredba pod kursorom, „Novi razgovor” počinje iznova. Razgovori se čuvaju po vezi: dugme „Razgovori” ih pronalazi (pretraga po pitanjima i odgovorima), ponovo otvara neki da ga pročitate ili nastavite, čak i iz drugog radnog lista, ili ga briše; radni list ponovo otvara svoj poslednji razgovor, čak i posle ponovnog pokretanja
* Uzorak podataka za AI, po izboru (Podešavanja › AI: Nikada, Po izboru, za svaki zahtev — podrazumevano —, ili Uvek): polje „Priloži uzorak podataka” u „Napiši uz AI” i u razgovoru šalje prve redove (3 do 20, podesivo) tabela pomenutih u zahtevu ili povezanih sa njima, najviše 5 tabela, da bi AI razumeo vrednosti (kodove, statuse, formate) i napisao tačne filtere; vrednosti su skraćene, binarni podaci izostavljeni, osetljive kolone (lozinke, tokeni, tajne, IBAN, brojevi kartica…) maskirane, i ništa se ne šalje dok polje nije označeno. Na upravljanom računaru, `DATANUKI_AI=nodata` to zabranjuje (može se kombinovati: `DATANUKI_AI=local,nodata`)
* Izvrši na više baza (desni klik na „Izvrši”, ili Početna › Alati, bez AI i bez radnog lista: skripta se tada piše u prozoru): ista skripta na svim bazama fascikle, oznake ili izabranim jednu po jednu (režim „Izbor”, pretraga po nazivu, fascikli, oznaci ili serveru), po četiri istovremeno, svaka u svojoj sesiji; „Simuliraj” je izvršava u transakciji koja se poništava (izmenjeni redovi i rezultat kontrolnog SELECT-a, baza po baza, bez ikakve izmene), „Primeni” potvrđuje svaku bazu samo ako sve njene naredbe uspeju, posle potvrde (produkcione baze su navedene); baze samo za čitanje ili bez lozinke se preskaču, izveštaj za kopiranje. Uz AI pomoć, „Napiši uz AI” › „Za više baza”: AI piše skriptu koja važi za sve („ažuriraj URL SMTP servera u GlobalSetting”), a da ne dobija ni njihova imena ni podatke, zatim „Izvrši na N baza…”
* Automatsko dovršavanje vrednosti: u `WHERE Marque = '`, `<>`, `LIKE` ili `IN ('…', '`, vrednosti kolone pročitane iz prave tabele (različite, sortirane, najviše 100, filtrirane po otkucanom početku bez obzira na velika i mala slova i akcente — „elo” pronalazi „Élodie”, „dor” „Đorđević” —, čitanje se napušta posle 3 s bez blokiranja radnog lista); bez navodnika, Ctrl+Razmak umeće celu vrednost. Podešavanje „Predlaži vrednosti kolona”
* Zaštite osetljivih veza (prozor veze): **okruženje** (razvoj, test, produkcija) i **samo za čitanje**. Produkciona baza nosi oznaku PROD na svojoj kartici i crvenu liniju ispod trake radnog lista, a njene rizične naredbe se prikazuju i potvrđuju pre slanja (UPDATE ili DELETE bez WHERE, TRUNCATE, DROP, ALTER, GRANT / REVOKE, potvrda ručne transakcije; jedna potvrda za skriptu). U režimu samo za čitanje svaka izmena se odbija (radni listovi, mreža, dizajneri, uvoz, ponovno kompajliranje), na SQLite-u, PostgreSQL-u, MySQL-u i MariaDB-u i u sesiji baze; režim se može ukinuti na 15 minuta iz radnog lista, klikom na katanac. Podešavanje za potvrdu rizičnih naredbi na svim vezama
* SSH tunel (prozor veze): baza dostupna samo sa posredničkog servera, do koje se stiže preusmeravanjem porta koje otvara Datanuki, lozinkom ili privatnim ključem (OpenSSH ili PEM, lozinka ključa u privesku ključeva); otisak ključa SSH servera se prikazuje i odobrava pri prvom povezivanju, a povezivanje se odbija ako se kasnije promeni; jedan tunel deljen između radnog lista, stabla i automatskog dovršavanja, koji se sam ponovo otvara ako se prekine; PostgreSQL, SQL Server, Oracle, MySQL i MariaDB
* Paleta komandi (Ctrl+Shift+P, ⌘⇧P na macOS-u, ili lupa gore desno) i „Idi na…” (Ctrl+P, ⌘P na macOS-u): radnje aktivne kartice i opšte, paneli, veze, otvoreni ili sačuvani radni listovi, i tabele, pogledi, rutine i paketi povezanih kartica, pronađeni približnom pretragom („oi” za order_items, bez akcenata); Enter otvara (dizajner tabele, kod pogleda ili rutine), Shift+Enter čita podatke tabele; „>” samo za komande; nedavne stavke prve
* Potpun izvoz (dugme „Izvezi” rezultata, ili „Izvezi…” na tabeli ili pogledu u stablu): Excel, CSV, JSON, SQL (jedna INSERT naredba po redu, za izabranu tabelu, literali i nazivi kolona prema bazi) ili Markdown; „Svi redovi” ponovo čita upit i upisuje ga kako stiže, bez ograničenja, bez prolaska kroz mrežu i bez čuvanja svega u memoriji (Excel sa stalnom potrošnjom memorije, do 1.048.575 redova), sa napretkom i dugmetom Zaustavi; CSV separator, red zaglavlja i vrednost za NULL po izboru, poslednji format se pamti
* SQL Server / Azure SQL: Microsoft Entra ID autentifikacija, po izboru u prozoru veze — Azure CLI sesija računara („az login”, nijedna lozinka u Datanukiju, kao „Active Directory Default” u SSMS-u) ili principal servisa (ID aplikacije, tajni ključ klijenta u privesku ključeva, zakupac); `Authentication=Active Directory …` se prepoznaje u nizovima za povezivanje i preuzima iz uvoza (Azure Data Studio, JDBC URL); „Prijavi se na Azure” ispod greške kada sesija nedostaje, token se ponovo traži pri svakom ponovnom povezivanju
* Zavisnosti objekta („Zavisnosti…” u stablu) u radnom listu kartice, kao dizajner tabele, umesto prozora koji je blokirao ostalo: ponovo se otvara pri sledećem pokretanju, ponovo koristi za isti objekat, sa „Osveži”, „Otvori kod” i „Obriši…” (brisanje se i dalje potvrđuje u prozoru)
* utPLSQL testovi: čarobnjak „Pripremi testove…” (panel Testovi) za razvojnu bazu — utPLSQL se preuzima (najnovija verzija, SHA-256 zbir se proverava) ili uzima iz .zip arhive ili fascikle na računaru za zatvoreno okruženje, instalira zvaničnom skriptom u sopstvenu šemu (UT3, bez DDL okidača, nalog se zatim zaključava), a zatim se pravi šema testova namenjena aplikaciji (APP_TESTS) sa pravima i sinonimima za njene objekte i sačuvanom vezom. Paketi testova žive van šeme aplikacije: baza bez utPLSQL-a više ne dobija neispravne test objekte koji blokiraju puštanje u rad. Administratorski nalog po izboru (ili nova SYS veza proverena pre čuvanja), koraci se prate u prozoru, a skripte u konzoli kartice, a da se nijedna lozinka ne pojavi ni u konzoli ni u istoriji

### 🐛 Ispravke

* Zatvaranje kartice Oracle veze koja je dugo bila neaktivna (pauza, stanje mirovanja, zaštitni zid koji prekida veze bez upozorenja) više ne zamrzava aplikaciju: prekid veze, koji je mogao da čeka mrežu nekoliko minuta, sada se odvija u pozadini, kao za svaku otpuštenu vezu; dnevnik više ni ne ponavlja upozorenje za svaku šifrovanu SQL Server vezu bez provere sertifikata (SSL režim „Ako je moguće” ili „Obavezno”)
* Mreža rezultata: pri kretanju naniže tastaturom (strelice, Page Down), izabrana ćelija više ne prelazi ispod reda formula na dnu mreže; ostaje vidljiva, kao pri kretanju naviše ispod zaglavlja kolona
* Fajlovi: Datanuki za svoj prozor više upisuje samo u fajlove koje ste izabrali (Sačuvaj kao…, izabrana fascikla, otvoren fajl), SQL skripte i SPOOL izlaze (.txt, .csv, .log…); nikad u fajl koji se izvršava pri pokretanju, kao `login.sql`
* Fajlovi: Datanuki za svoj prozor više čita samo fajlove koje ste izabrali (Otvori…, birači, prevlačenje), one koje je sam pronašao ili upisao, i SQL skripte; nedavni fajl druge vrste, otvoren pre ove verzije, ponovo se otvara jednom preko „Otvori…”
* SQL Server (naročito Azure): otvaranje koda procedure, funkcije ili pogleda (dvoklik u stablu) više ne ruši interfejs kada njegov izvor ima Windows krajeve redova (prozor je zatim ostajao prazan pri svakom pokretanju, jer se radni list ponovo otvarao takav kakav je). Šire gledano, radni list ili kartica koji ne mogu da se prikažu to kažu, sa „Pokušaj ponovo” i „Zatvori”, bez pražnjenja celog prozora
* Uvoz veza: pronađene lozinke (SQL Developer, SQLcl arhive, DBeaver, SSMS, MySQL Workbench, `.pgpass`) ostaju u jezgru aplikacije sve do sistemskog priveska ključeva; prozor za uvoz vidi samo tokene, zaboravljene pri njegovom zatvaranju (ili posle 30 minuta: veza se tada čuva bez lozinke, koja se traži pri povezivanju)
* Mreža: kratka binarna vrednost (najviše 64 bajta: Oracle RAW, varbinary, bytea… kao heš ili GUID u RAW(16)) prikazuje se heksadecimalno, kao u SQL Developer-u ili SSMS-u (bez `0x` za Oracle), umesto „Binarno · 16 B”; vrsta i veličina ostaju u opisu, a duži sadržaji zadržavaju prikaz vrste i veličine. „Kopiraj vrednost” (meni ćelije, prečica za kopiranje) daje prikazanu heksadecimalnu vrednost, a „Kopiraj kao INSERT” ili kao listu binarni literal koji baza prihvata (`HEXTORAW('…')` na Oracle-u, `0x…`, `X'…'`, `decode('…', 'hex')`) umesto niza „'0x…'” koji se odbija
* utPLSQL testovi: „utPLSQL nije pronađen” sada kaže zašto — nije instaliran u ovoj bazi (uz provereni nalog i kontejner), ili je instaliran bez EXECUTE prava za ovaj nalog — i ističe tabele UT_TEST, UT_TEST_IMPL… iz repozitorijuma testova SQL Developer-a, drugog alata koji se često meša sa utPLSQL-om; greška pri proveri prikazuje se takva kakva je umesto da izgleda kao da utPLSQL nedostaje
* Prozor veze: rezultat „Testiraj” prikazuje se odmah iznad dugmeta, uvek vidljiv bez pomeranja prozora (završavao je na samom dnu obrasca, van vidokruga na malom ekranu); duga poruka o grešci se pomera u ograničenoj visini, a rezultat se zatvara klikom
* Oracle skripte (SQL*Plus): nizovi q'…' (`q'[it's]'`, `nq'{…}'`) više ne seku skriptu na naredbe na pogrešnom mestu; sistemske komande `$ …` i `! …` se zanemaruju umesto da se šalju bazi; COLUMN … NEW_VALUE definiše svoju promenljivu čak i kada upit ne vrati nijedan red; SPOOL na relativnu putanju upisuje pored pozvane skripte kada radni list nema fajl; u tekstualnom izlazu (SPOOL, PRINT), vrednost u više redova zadržava svoje prelome redova, a SET LINESIZE važi i bez naslova kolona. Skripta za instalaciju utPLSQL-a (install_headless.sql) sada prolazi takva kakva je

## 0.3.0 (2026-11-18)

### ✨ Novosti

* Preduslovi računara (meni Alati na početnoj strani, Podešavanja, ili ispod greške „Oracle klijent nije pronađen”): da li je Oracle Instant Client zaista učitan, ili tačan razlog (biblioteka, libaio…), libaio i privezak ključeva na Linuxu, Azure CLI; uputstva prema sistemu, procesoru i distribuciji (deb ili rpm paketi, dmg na macOS-u, zip na Windowsu), sa linkovima i komandama za kopiranje; novo podešavanje „Fascikla Oracle Instant Clienta” (na Linuxu se aplikacija jednom ponovo pokreće pri startovanju sa tom fasciklom)
* Kartice: imenovane i obojene grupe kartica, koje se mogu skupiti (meni kartice, ili prevlačenje između dve kartice grupe); točkić miša na traci za prelazak sa kartice na karticu; lista otvorenih kartica kada je traka puna
* Mreža: uređivač prema tipu kolone — polje za potvrdu za logičke vrednosti (jedan klik ga čekira ili odčekira), kalendar za datume (sa vremenom ili bez), vreme, provereni broj
* Automatsko dovršavanje: ključne reči od više reči predlažu se u celini (ORDER BY, GROUP BY, INNER JOIN, LEFT OUTER JOIN, IS NOT NULL, UNION ALL…, i one svake baze: CONNECT BY, CROSS APPLY, ON CONFLICT…)
* Oracle: pogledi rečnika (USER_TABLES, ALL_OBJECTS, DBA_USERS, V$SESSION…) i njihove kolone predlažu se u automatskom dovršavanju
* utPLSQL: instalacija se pronalazi u sopstvenoj šemi (UT3 bez javnih sinonima) i podržan je utPLSQL v2 (paketi testova UT_… sa UT_SETUP / UT_TEARDOWN, izvršavanje preko utplsql.run, rezultati čitani iz izlaza DBMS_OUTPUT); utPLSQL 3.0, prestar, označava se kao takav
* Podešavanje „Ponovo otvori veze kartica pri pokretanju”: kada je isključeno, vraćene kartice ostaju bez veze do „Poveži se” ili izvršavanja upita
* Dizajner tabele se uvek otvara u radnom listu kartice, kao svaki radni list (stablo, „Nova tabela…”, dijagrami, „Idi na definiciju”): nema više modalnog prozora koji blokira ostatak aplikacije; već otvoren radni list tabele se ponovo koristi
* Lakši prikaz (Podešavanja › Izgled › Pristupačnost): bez zamućenja, velikih senki i animacija, da bi rad ostao tečan bez grafičke kartice (virtuelna mašina, server) ili preko Remote Desktop-a; „Automatski” (podrazumevano) ga uključuje kada je iscrtavanje softversko ili je sesija udaljena, „Uključen” i „Isključen” ga nameću, a opis kaže šta je otkriveno

### 🐛 Ispravke

* Veza dugo otvorena pa prekinuta (zaštitni zid, vremensko ograničenje neaktivnosti, mreža; „DPI-1080 … ORA-03113” na Oracle-u): neaktivne sesije se proveravaju na svaka 4 minuta i pri povratku na prozor, i ponovo otvaraju po potrebi, što ih i održava otvorenim; naredba koja naiđe na prekinutu vezu sama se ponovo pokreće na ponovo otvorenoj vezi kada je to bezbedno (čitanje, ili naredba koja nije stigla do servera; Oracle i SQL Server); tačka kartice postaje narandžasta kada je veza prekinuta, umesto da ostane zelena
* Oracle: podrazumevane vrednosti kolona ponovo se prikazuju u dizajneru tabele, dijagramima i poređenju šema (uvek su bile prazne); ni izraz virtuelne kolone ni `DEFAULT NULL` se ne smatraju podrazumevanom vrednošću
* MySQL: podrazumevane vrednosti zapisane u SQL-u (tekst pod navodnicima, izraz u zagradama), tako da ALTER skripta izmenjene kolone više ne kvari njenu podrazumevanu vrednost; `ON UPDATE CURRENT_TIMESTAMP` se čita, zadržava u skripti izmenjene kolone (nestajao je bez upozorenja) i podešava jednim klikom u dizajneru tabele (dugme desno od podrazumevane vrednosti TIMESTAMP ili DATETIME kolone), a preuzima ga i poređenje šema; MariaDB: više se ne prikazuje „NULL” kao podrazumevana vrednost kolona koje je nemaju
* SQL Server: podrazumevane vrednosti prikazane bez zagrada (`0` umesto `((0))`)
* Entity Framework: odbijen EDMX (nečitljiv, nije EDMX v3 ili je nepotpun) prijavljuje se na jeziku interfejsa, i na engleskom i na srpskom; EDMX, EF Core kod i proračuni dijagrama sada dolaze iz Bestiaire kita, deljeni sa aplikacijom Baku, bez drugih promena
* Bezbednost: sačuvan `.sql` fajl više ne može da se preusmeri na drugi fajl simboličkom vezom postavljenom pored njega (Git repozitorijum, timska biblioteka); simboličke veze se zanemaruju u timskoj biblioteci (čitanje van fascikle, beskonačno čitanje)
* Bezbednost: „Kopiraj kao INSERT” i „Kopiraj kao listu” ispravno escape-uju vrednosti i nazive kolona prema bazi (obrnute kose crte MySQL-a i MariaDB-a: vrednost više ne može da zatvori niz i doda naredbu)
* Bezbednost: zlonamerni Office dokumenti, imejlovi i XML u ćeliji ne utiču na tečnost rada (linearno čitanje XML-a, ZIP arhiva ograničena na 64 MB posle raspakivanja); `tnsnames.ora` koji sam sebe uključuje u petlji čita se samo jednom; fajl okruženja sa apsurdnim brojem iteracija se odbija
* Bezbednost: dokument iz ćelije otvara se iz korisnikovog keša (više ne iz deljene fascikle u `/tmp`), označen na Windowsu kao preuzet sa Interneta (zaštićeni režim Office-a); biblioteke ažurirane (SQLite, čitanje Excel radnih svezaka, Tokio)

### ⚡ Performanse

* Tečno kucanje u SQL editoru: pritisak tastera ili pomeranje kursora više ponovo iscrtava samo editor (ranije celu aplikaciju: stablo, panele, traku kartica, druge kartice); mereno bez grafičke kartice, uz procesor usporen 4×: 80 → 32 ms po tasteru u lakšem prikazu (56 ms u punom prikazu, p95), ispušteni frejmovi 25 → 1, i 96 → 64 ms sa prikazanim velikim rezultatom
* Mreža rezultata: pomeranje izbora ili listanje ponovo iscrtava samo ćelije koje se menjaju (strelice: 104 → 64 ms, p95)
* Podešavanja se otvaraju bez trzanja u lakšem prikazu (144 → 96 ms, ispušteni frejmovi 10 → 1); povratak na karticu bez ponovnog iscrtavanja njenih panela (200 → 136 ms); radni prostor se pretvara u JSON u trenutku čuvanja, a ne više pri svakom pritisku tastera (otvorene velike skripte)

## 0.2.0 (2026-11-02)

### ✨ Novosti

* Oracle: povezivanje preko **SID**-a ili **imena servisa**, po izboru u prozoru veze (za SID se gradi deskriptor, jer EZConnect poznaje samo servise); SID se čuva pri uvozu (SQL Developer, Toad, JDBC URL `host:port:SID`, `tnsnames.ora`) umesto da se preuzme kao ime servisa, a nalepljeni niz `host:port:SID` se prepoznaje
* Azure SQL: veza koju odbija Azure zaštitni zid (IP adresa računara nije dozvoljena) odblokira se bez napuštanja Datanukija — „Dodaj pravilo Azure zaštitnog zida…” ispod poruke ili u „Proveri veze”, uz Azure CLI sesiju (nudi se prijava), server se pronalazi u pretplatama, pravilo za adresu računara ili opseg, zatim novi pokušaji povezivanja dok ga Azure ne primeni
* Uvoz veza iz Toad for Oracle (`Connections.xml` iz fascikli „User Files”): direktne veze i veze preko TNS aliasa (razrešenih preko `tnsnames.ora` računara), uloga (SYSDBA…) i boja; lozinke se unose jednom po nalogu
* Uvoz veza: nedostajuće lozinke unose se jednom po nalogu („APP_USER” za sve njegove aliase…); lozinke iz SSMS-a i MySQL Workbench-a preuzimaju se na Windowsu, kao i one iz `.pgpass` za PostgreSQL; „Proveri veze” nudi unetu lozinku ostalim vezama istog naloga koje je nemaju
* utPLSQL jedinični testovi (Oracle): panel „Testovi” sa skupovima testova šeme (logički skupovi, paketi, konteksti, testovi), izvršavanje svega, jednog skupa, konteksta ili samo jednog testa (uz mogućnost otkazivanja), rezultati u stablu (uspešan, neuspešan, sa greškom, isključen, trajanje), detalji izabranog testa (neispunjena očekivanja, stek greške, izlaz DBMS_OUTPUT) i kod testa otvoren na njegovoj proceduri; testovi paketa pokreću se iz stabla ili iz njegovog radnog lista, „Ponovo pokreni neuspešne”, filter po tagu (`--%tags`), izvoz u JUnit XML
* Radni list: dugme „1.000 redova” / „Svi redovi” na njegovoj traci, da bi se ceo rezultat dugog upita pročitao već pri prvom izvršavanju (čuva se sa radnim listom)
* Deljenje naredbi bez `;`: prazan red, ili red koji počinje novu naredbu (SELECT, INSERT, UPDATE…), razdvaja upite za izvršavanje pod kursorom i marginu, a nikad ne seče naredbu na sredini (zarez, AND, FROM, UNION, zagrade, INSERT … SELECT, CTE, PL/SQL blokovi i procedure)
* Timska biblioteka: isečci deljeni u fascikli (klon Git repozitorijuma), svaki u svom `.sql` fajlu sa malim zaglavljem, prikazani u odeljku „Tim” panela i u automatskom dovršavanju; prave se, menjaju i brišu iz Datanukija (fajlove sami commit-ujete i push-ujete), ponovo se čitaju pri povratku na prozor; „Objavi u timskoj biblioteci” i „Kopiraj u moje isečke”; ili, po izboru, u tabeli zajedničke baze (sačuvana veza, tabela napravljena na zahtev, bez Git-a, istovremene izmene se otkrivaju)
* Putovanje kroz vreme (Oracle Flashback, temporalne tabele SQL Servera, verzionisane tabele MariaDB-a): istorija reda iz menija ćelije (uzastopne verzije, izmenjene vrednosti istaknute), upit ponovo pročitan u prošlom trenutku i upoređen sa trenutnim rezultatom („Uporedi sa prošlošću…”)
* Oracle: podrška za TNS aliase — režim „TNS alias” u prozoru veze (aliasi iz `tnsnames.ora` računara, uključujući `IFILE` uključivanja, ponovo pročitan pri svakom povezivanju), fascikla datoteke `tnsnames.ora` u podešavanjima, pretvaranje aliasa u direktnu vezu; uvoz `tnsnames.ora` (jedna veza po aliasu, zajednički nalog po izboru), aliasi zadržani ili pretvoreni u direktne veze; prepoznaje se Oracle deskriptor nalepljen u više redova

### 🐛 Ispravke

* Tamne teme: izabrani tekst dobro vidljiv (polja prozora, mreža, editor), lakši izbor u editoru kada nema fokus
* Putovanje kroz vreme: istorija reda preko 200 verzija čita se cela (čitala se samo prva stranica)
* Podešavanja: veze za timsku biblioteku nude se redosledom i u fasciklama početne strane (kao u prozoru poređenja)
* Automatsko dovršavanje: posle „alias.”, kolone se ponovo predlažu kada poslednja kolona u SELECT listi prethodi FROM („ib.Date FROM table AS ib”: FROM se smatrao aliasom, a sledeći alias se zanemarivao)
* Oracle: veza prekinuta posle duge neaktivnosti (zaštitni zid, ograničenje profila) ponovo se otvara pre sledeće naredbe, uz upozorenje o izgubljenoj transakciji; zatvaranje aplikacije koje više nije bilo moguće („DPI-1010: not connected” i pri potvrdi i pri poništavanju), i „Ipak izađi” ako transakcija ne može da se reši

## 0.1.0 (2026-10-30)

### ✨ Novosti

* baze SQLite, PostgreSQL, SQL Server, Oracle (Instant Client se učitava pri izvršavanju), MySQL, MariaDB i DuckDB; Salesforce samo za čitanje (SOQL, Query Plan)
* veze složene u ugnežđene fascikle i oznake, prikaz liste sa statistikom, meniji Fajl i Alati na početnoj strani, kolone liste koje se mogu podešavati i sakriti, početna strana preko cele širine prozora po izboru, nizovi za povezivanje, lozinke u sistemskom privesku ključeva; uvoz iz SQL Developer-a, SQLcl-a, DBeaver-a, DataGrip-a, SSMS-a i drugih alata; provera veza, i iz prozora veze; šifrovano deljenje veze (uključujući lozinku ako se zatraži, istek) kao tekst ili QR kod
* SQL editor: automatsko dovršavanje prema klauzuli (kolone, JOIN uslovi, rutine i paketi, tabele drugih šema čitane na zahtev, Oracle katalog čitan u grupama i na vezi rezervisanoj za editor), idi na definiciju, formatiranje prema bazi, ključne reči velikim slovima, pretraga i zamena
* sačuvani i zakačeni radni listovi, `.sql` fajlovi (kodiranje se čuva), automatsko čuvanje, kartica „Fajlovi” za skripte bez veze
* Oracle skripte: SQL*Plus komande (PROMPT, DEFINE, VARIABLE, SPOOL, @datoteka…), dešifrovan wrap-ovan PL/SQL, neispravni objekti navedeni sa svojim greškama i ponovo kompajlirani (jedan po jedan ili svi, u više prolaza), paketi konstanti zamenjeni pri izvršavanju (označeni jedan po jedan ili prepoznati po obrascu naziva, `*CONSTANTS`); procedure i funkcije izvršavane iz stabla, vraćeni kursori (SYS_REFCURSOR) prikazani u mreži
* parametrizovani upiti (`:naziv`, `@naziv`, `?`, `$1`), vrednosti pročitane iz dnevnika, vrednost izabrana sa liste redova stranog ili primarnog ključa; isečci sa poljima za popunjavanje, složeni u obojene fascikle, prevlačenje, sortirani (prvo fascikle), sa ikonom, emodžijem i bojom po izboru
* rezultati: svi redovi, izvoz u CSV i Excel, izmena podataka, odeljci koji se rašire, formule u podnožju mreže, uslovno formatiranje, grafikon i mapa, poređenje dva rezultata; zapis povezan stranim ključem, otvoren na zahtev iz ćelije; binarne vrednosti (BLOB, RAW, bytea): vrsta i veličina u mreži, preglednik (slika sa uvećanjem i rotacijom, PDF iscrtan u aplikaciji, Word, Excel, PowerPoint — uključujući .doc, .xls i .ppt — i OpenDocument se čitaju, imejlovi .eml i .msg prikazani bez skripti i spoljnih slika, Markdown, ZIP arhiva, tekst, heksadecimalno), direktno čuvanje iz ćelije pod imenom iz susedne kolone, ili otvaranje aplikacijom sistema; preglednik i uređivač dugih tekstova (CLOB, XML, JSON, Markdown sa pregledom…) sa bojenjem i formatiranjem; datumi sa zonom (timestamptz, TIMESTAMP WITH TIME ZONE, datetimeoffset) prikazani po vremenu računara
* procenjeni i stvarni planovi izvršavanja, sa objašnjenim kritičnim tačkama
* transakcije: automatska ili ručna potvrda, pitanje pri zatvaranju; više radnih listova iste veze izvršava se istovremeno (dodatna veza u automatskoj potvrdi, i za čitanja u ručnoj potvrdi bez izmena na čekanju; čekanje se prikazuje), otkazivanje posebno za svaki radni list, proteklo vreme prikazano tokom izvršavanja
* prozori za dizajn tabela i pogleda (kolone prikazane prve, indeksi, ključevi i CHECK čitani paralelno; dizajner tabele otvoren u kartici preko „Idi na definiciju” ili „Otvori u kartici”), dijagrami, Entity Framework 6 modeli (EDMX) i EF Core kod
* osluškivač obaveštenja baze, na zahtev i na zasebnoj vezi: LISTEN / NOTIFY PostgreSQL-a; Oracle-ova DBMS_ALERT upozorenja, DBMS_PIPE cevi, Advanced Queuing redovi i CQN promene; Service Broker redovi SQL Servera; probno slanje ili skripta za slanje u radnom listu
* poređenje šema i podataka sa skriptom za sinhronizaciju; zavisnosti objekta („Koristi” i „Koriste ga” čitani paralelno); aktivne sesije i zaključavanja; uvoz CSV ili Excel fajla u tabelu
* opciona AI pomoć, podrazumevano isključena (pisanje, objašnjavanje, optimizacija, komentari, modeli), bez ikakvog slanja podataka iz baza
* paneli koji se usidravaju kao u Visual Studiju, prozori koji se uvećavaju i menjaju veličinu (veličina se pamti), šifrovan izvoz i uvoz okruženja, prozor ponovo otvoren u svojoj veličini i na svom mestu, jedna instanca (drugo pokretanje vraća već otvoreni prozor)
* svetle i tamne teme i teme visokog kontrasta, interfejs na francuskom, engleskom i srpskom, ugrađena pomoć (F1) sa beleškama o izdanju
