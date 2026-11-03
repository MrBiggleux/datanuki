import type { Messages } from '../../index';

export const azure: Messages['azure'] = {
  addRule: 'Dodaj pravilo Azure zaštitnog zida…',
  title: 'Pravilo Azure zaštitnog zida',
  intro:
    'Azure odbija vezu sa serverom {server}: adresa {ip} ovog računara nije dozvoljena njegovim zaštitnim zidom.',
  checking: 'Traženje Azure CLI…',
  missing: 'Azure CLI nije instaliran na ovom računaru.',
  missingHint:
    'Datanuki koristi sesiju Azure CLI za izmenu zaštitnog zida: instalirajte ga, prijavite se, pa proverite ponovo.',
  install: 'Instaliraj Azure CLI',
  checkAgain: 'Proveri ponovo',
  login: 'Prijavi se na Azure',
  loginHint: 'Prijavite se Azure nalogom koji ima pristup serveru (Azure CLI otvara pregledač).',
  signingIn: 'Prijava u pregledaču je u toku…',
  finding: 'Traženje servera u vašim Azure pretplatama…',
  account: 'Azure nalog',
  subscription: 'Pretplata',
  resourceGroup: 'Grupa resursa',
  server: 'Server',
  ruleName: 'Naziv pravila',
  mine: 'Moja IP adresa ({ip})',
  range: 'Opseg adresa',
  from: 'Od',
  to: 'Do',
  badRange: 'Neispravan opseg: dve IPv4 adrese, prva pre druge.',
  badName: 'Neispravan naziv: 1 do 128 znakova, bez < > * % & : \\ / ?',
  add: 'Dodaj pravilo',
  adding: 'Pravljenje pravila…',
  waiting:
    'Pravilo je napravljeno. Azure može da ga primeni tek za pet minuta: sledeći pokušaj povezivanja za {seconds} s.',
  tryNow: 'Pokušaj sada',
  connected: 'Zaštitni zid otvoren: povezano sa {name}',
  stillBlocked:
    'Veza je i dalje odbijena posle pet minuta: proverite pravilo u Azure portalu (adresa koju vidi Azure: {ip}).',
};
