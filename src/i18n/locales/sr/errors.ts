import type { Messages } from '../../index';

export const errors: Messages['errors'] = {
  authFailed: 'Server je odbio korisničko ime ili lozinku',
  unreachable: 'Server nije dostupan',
  tls: 'Šifrovanje veze nije uspelo',
  databaseNotFound: 'Nepoznata baza na ovom serveru',
  fileExists: 'Ova datoteka već ima sadržaj i ne zamenjuje se: izaberite drugi naziv. {subject}',
  fileNotFound: 'Fajl nije pronađen: {subject}',
  databaseEncrypted:
    'Šifrovan fajl (unesite njegovu tajnu frazu ili ključ u prozoru veze) ili fajl koji nije SQLite baza: {subject}',
  databaseKeyRejected: 'Tajna fraza ili ključ su odbijeni, ili fajl nije SQLCipher baza: {subject}',
  databaseNotEncrypted:
    'Ovaj fajl nije šifrovan: poništite „Šifrovana baza” u prozoru veze. {subject}',
  oracleClientMissing:
    'Oracle klijent nije pronađen: instalirajte Oracle Instant Client (64-bitni) i dodajte ga u PATH',
  oracleMobile:
    'Oracle nije dostupan sa tableta: Oracle ne objavljuje klijent za ovaj sistem. Koristite ovu konekciju sa računara',
  sessionNotFound: 'Sesija je zatvorena: ponovo se povežite',
  connectionLost:
    'Veza sa serverom je prekinuta tokom naredbe (mreža, Azure SQL): biće ponovo otvorena, ponovo izvršite naredbu',
  transactionLost:
    'Veza sa serverom je prekinuta i ponovo otvorena: server je poništio otvorenu transakciju, ponovo izvršite njene naredbe',
  missingParameter: 'Nedostaje parametar: {subject}',
  invalidConnectionString: 'Nečitljiv niz za povezivanje',
  sshUnreachable: 'SSH server {subject} nije dostupan',
  sshAuthFailed: 'SSH nalog odbijen od strane {subject} (korisničko ime, lozinka ili ključ)',
  sshKeyFile: 'Nečitljiv privatni SSH ključ: {subject} (datoteka, format ili lozinka ključa)',
  sshUnknownHost: 'Nepoznat ključ SSH servera {subject}: odobrite ga pre povezivanja',
  sshHostKeyChanged:
    'Ključ SSH servera {subject} više nije odobreni (server zamenjen ili veza presretnuta): veza odbijena',
  sshForwardRefused:
    'SSH server ne može da dosegne bazu {subject}: host i port kako ih vidi SSH server, ili prosleđivanje nije dozvoljeno',
  sshConnectionString: 'SSH tunel nije moguć sa nizom za povezivanje: popunite polja veze',
  sshVerifyFull:
    'Provereni sertifikat nije moguć kroz SSH tunel (ime servera se više ne poklapa): izaberite šifrovanje „Obavezno”',
  sql: 'SQL greška',
  cancelled: 'Upit otkazan',
  cancelUnsupported: 'Ova baza ne podržava otkazivanje upita koji je u toku',
  resultNotFound: 'Rezultat je istekao: ponovo izvršite upit',
  explainUnsupported: 'Plan izvršavanja nije dostupan za ovu naredbu',
  explainInTransaction:
    'Stvarni plan nije moguć u otvorenoj transakciji: najpre je potvrdite ili poništite',
  planParse: 'Plan izvršavanja nije čitljiv',
  objectNotFound: 'Objekat nije pronađen: {subject}',
  conflict:
    'U međuvremenu ga je neko drugi izmenio ili obrisao: biblioteka je ponovo pročitana, počnite ponovo od njene poslednje verzije',
  aiDisabled: 'AI funkcije su isključene {subject}',
  aiKeyMissing: 'Nema API ključa za {subject}: dodajte ga u Podešavanja › AI',
  aiKeyRejected: '{subject} je odbio API ključ: proverite ga u Podešavanja › AI',
  aiBusy:
    '{subject} je preopterećen ili je dostignuto ograničenje zahteva: pokušajte ponovo za trenutak',
  aiRefused: 'Model je odbio da odgovori ({subject})',
  aiProvider: 'Neočekivan odgovor od {subject}',
  aiServerUnreachable:
    'Lokalni server modela ne odgovara na „{subject}”: pokrenite ga (LM Studio: Developer › Start Server; Ollama: pokrenite aplikaciju) ili ispravite adresu u Podešavanja › AI',
  aiModelMissing:
    'Model „{subject}” nije pronađen na lokalnom serveru: preuzmite ga ili učitajte, ili izaberite drugi u Podešavanja › AI',
  aiContextExceeded:
    'Zahtev prelazi kontekstni prozor modela {subject}: povećajte ga na lokalnom serveru (LM Studio: Context Length; Ollama: num_ctx)',
  copilotMissing:
    'GitHub Copilot CLI nije pronađen: instalirajte ga (vidi Podešavanja › AI), zatim ponovo pokrenite Datanuki',
  copilotLogin:
    'GitHub Copilot CLI nije prijavljen: koristite „Prijavi se” u Podešavanja › AI, ili pokrenite `copilot login` u terminalu',
  azureCliMissing:
    'Azure CLI nije pronađen: instalirajte ga (https://aka.ms/installazurecliwindows), pa se prijavite sa `az login`',
  azureLogin: 'Azure CLI nije prijavljen (ili je sesija istekla): prijavite se na Azure',
  azureServerNotFound:
    'Azure SQL server „{subject}” nije pronađen u pretplatama vašeg Azure naloga (drugi tenant: `az login --tenant …`)',
  azureForbidden:
    'Azure odbija izmenu: vaš nalog ne sme da menja zaštitni zid ovog servera (uloga „SQL Server Contributor” ili slična)',
  azureRequest: 'Neočekivan odgovor od {subject}',
  aiNetwork: 'Nije moguće povezati se sa {subject}: proverite internet vezu ili proksi',
  aiTimeout: '{subject} ne odgovara na vreme: pokušajte ponovo za trenutak',
  io: 'Greška pri čitanju ili pisanju',
  export: 'Izvoz nije uspeo',
  keyring: 'Sistemski privezak ključeva nije dostupan',
  task: 'Interna greška',
  wrongPassword: 'Pogrešna lozinka ili oštećena datoteka',
  documentGone:
    'Ovaj dokument više nije moguće pročitati: njegov red je obrisan ili izmenjen od izvršavanja upita. Pokrenite upit ponovo.',
  fileNotAllowed:
    'Fajl nije izabran u Datanuki-ju: izaberite ga sa „Otvori…” ili „Sačuvaj kao…”, ili ga prevucite na prozor ({subject})',
  referenceTooMany: 'Previše redova u {subject} za referentnu tabelu: uporedite je između dve baze',
  referenceMasked: 'Maskirane vrednosti u {subject}: njeni podaci se ne mogu porediti sa datotekom',
  schemaFolder:
    'Nije Datanuki fascikla šeme (datanuki-schema.json nedostaje ili se ne može pročitati): {subject}',
  shareExpired: 'Ovo deljenje je isteklo: zatražite novo',
  utplsqlNotFound: 'Nema izvornih fajlova utPLSQL-a (install_headless.sql) u {subject}',
  utplsqlDownload: 'Preuzimanje utPLSQL-a sa {subject} nije uspelo',
  oracleClientDownload: 'Preuzimanje Oracle Instant Client-a sa {subject} nije uspelo',
  terminalDisabled: 'Terminali su isključeni na ovom računaru (DATANUKI_TERMINAL=off)',
  terminalProfile: 'Interpreter nije pronađen na ovom računaru: {subject}',
  terminalSpawn: 'Nije moguće pokrenuti {subject}',
  terminalClosed: 'Terminal je već zatvoren',
  sqlplusMissing:
    'SQL*Plus nije pronađen na ovom računaru: instalirajte ga iz panela Terminal, ili navedite fasciklu Instant Client-a u podešavanjima',
  terminalToolMissing:
    '{subject} nije pronađen na ovom računaru: instalirajte ga (klijent baze) ili dodajte njegovu fasciklu u PATH',
  terminalAuth: 'Ovaj način prijave još nije podržan za {subject} u terminalu',
  terminalReadOnly: '„{subject}” je samo za čitanje: nema povezanog terminala',
  terminalMasked: 'Podaci baze „{subject}” su maskirani: nema povezanog terminala',
  terminalEncrypted: 'Fajl baze „{subject}” je šifrovan: sqlite3 ne ume da ga otvori',
  terminalConfirm: '„{subject}” je produkciona baza: otvaranje terminala mora da se potvrdi',
  extensionMissing: 'DuckDB proširenje „{subject}” treba preuzeti',
  attachMasked: 'Podaci baze „{subject}” su maskirani: baza nije priključena',
  attachEncrypted: 'Fajl baze „{subject}” je šifrovan: DuckDB ne ume da ga otvori',
  updatesDisabled: 'Automatska ažuriranja su isključena na ovom računaru (DATANUKI_UPDATES)',
  updateCheck: 'Provera ažuriranja nije uspela ({subject} nedostupan?)',
  updateUnavailable:
    'Nema automatskog ažuriranja za ovu instalaciju: preuzmite novu verziju sa stranice izdanja',
  updateSignature: 'Paket ažuriranja je odbijen: potpis se ne poklapa. Ništa nije instalirano.',
  updateCancelled: 'Instalacija ažuriranja je otkazana',
  updateInstall: 'Preuzimanje ili instalacija ažuriranja nije uspela',
  oracleClientArchive: 'Neispravna ili oštećena arhiva Oracle Instant Client-a: {subject}',
  utplsqlChecksum: 'Preuzeta arhiva utPLSQL-a je oštećena (SHA-256 se ne poklapa)',
  // EDMX refusé par `@bestiaire/ef` (EdmxError).
  edmxUnreadable: 'Nečitljiv EDMX',
  edmxNotV3: 'Ova datoteka nije EDMX za Entity Framework 6 (EDMX v3).',
  edmxIncomplete: 'Nepotpun EDMX: nedostaju model skladišta, konceptualni model ili mapiranja.',
  copyReadOnly: 'Odredišna baza je samo za čitanje',
  unsupported: 'Operacija nije podržana',
  unknown: 'Neočekivana greška',
  withDetail: '{message}: {detail}',
};
