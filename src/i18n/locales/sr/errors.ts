import type { Messages } from '../../index';

export const errors: Messages['errors'] = {
  authFailed: 'Server je odbio korisničko ime ili lozinku',
  unreachable: 'Server nije dostupan',
  tls: 'Šifrovanje veze nije uspelo',
  databaseNotFound: 'Nepoznata baza na ovom serveru',
  fileNotFound: 'Fajl nije pronađen: {subject}',
  oracleClientMissing:
    'Oracle klijent nije pronađen: instalirajte Oracle Instant Client (64-bitni) i dodajte ga u PATH',
  sessionNotFound: 'Sesija je zatvorena: ponovo se povežite',
  missingParameter: 'Nedostaje parametar: {subject}',
  sql: 'SQL greška',
  cancelled: 'Upit otkazan',
  cancelUnsupported: 'Ova baza ne podržava otkazivanje upita koji je u toku',
  resultNotFound: 'Rezultat je istekao: ponovo izvršite upit',
  explainUnsupported: 'Plan izvršavanja nije dostupan za ovu naredbu',
  explainInTransaction:
    'Stvarni plan nije moguć u otvorenoj transakciji: najpre je potvrdite ili poništite',
  planParse: 'Plan izvršavanja nije čitljiv',
  objectNotFound: 'Objekat nije pronađen: {subject}',
  io: 'Greška pri čitanju ili pisanju',
  export: 'Izvoz nije uspeo',
  keyring: 'Sistemski privezak ključeva nije dostupan',
  task: 'Interna greška',
  unsupported: 'Operacija nije podržana',
  unknown: 'Neočekivana greška',
  withDetail: '{message}: {detail}',
};
