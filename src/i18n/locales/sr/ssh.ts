import type { Messages } from '../../index';

export const ssh: Messages['ssh'] = {
  title: 'SSH tunel',
  enable: 'Poveži se kroz SSH tunel',
  enableHelp: 'baza dostupna samo sa posredničkog servera',
  host: 'SSH server',
  port: 'Port',
  username: 'SSH korisnik',
  auth: 'Autentifikacija',
  auths: {
    password: 'Lozinka',
    key: 'Privatni ključ',
  },
  password: 'SSH lozinka',
  passphrase: 'Lozinka ključa',
  passphraseHelp: 'Prazno ako ključ nema lozinku',
  keyFile: 'Datoteka ključa',
  browse: 'Izaberi privatni ključ',
  keepSecret: 'Ostavite prazno da biste zadržali sačuvanu',
  targetHelp: 'Host i port baze kako ih vidi SSH server („localhost”: sam SSH server).',
  stringMode: 'SSH tunel koristi polja veze, ne niz za povezivanje.',
  verifyFull: 'Kroz tunel sertifikat ne može da se proveri po imenu servera: izaberite „Obavezno”.',
  trustTitle: 'Nepoznat ključ SSH servera',
  trustMessage:
    'Prvo povezivanje sa {host}. Proverite kod njegovog administratora (ili sa ssh-keygen -l) da je njegov otisak {fingerprint} pre nego što ga odobrite: neočekivan ključ može da znači presretanje.',
  trustConfirm: 'Odobri i poveži se',
  trusted: 'Ključ servera {host} odobren',
};
