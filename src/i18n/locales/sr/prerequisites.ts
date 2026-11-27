import type { Messages } from '../../index';

export const prerequisites: Messages['prerequisites'] = {
  title: 'Preduslovi računara',
  menu: 'Preduslovi računara…',
  checking: 'Provera ovog računara…',
  again: 'Proveri ponovo',
  failed: 'Provera preduslova nije uspela',
  system: 'Ovaj računar: {system}',
  os: { windows: 'Windows', macos: 'macOS', linux: 'Linux' },
  open: 'Otvori stranicu',
  copy: 'Kopiraj komandu',
  copied: 'Komanda je kopirana',
  copyFailed: 'Kopiranje nije uspelo',
  client: {
    intro:
      'Bez instaliranog Instant Client-a, Datanuki može da ga preuzme za vas od Oracle-a i čuva u sopstvenoj fascikli: ništa se ne instalira u sistem.',
    download: 'Preuzmi i instaliraj Instant Client {version} ({size} MB)',
    zip: 'Iz .zip arhive…',
    zipTitle: 'Arhiva Oracle Instant Client-a (Basic ili Basic Light)',
    note: 'Preuzima se sa download.oracle.com (Basic Light, fiksirana verzija, provereni veličina i SHA-256 otisak); njegova upotreba podleže Oracle licenci. Zatvorena mreža: preuzmite .zip arhivu negde drugde, pa „Iz .zip arhive…”.',
    manual:
      'Nema arhive za automatsko preuzimanje za ovaj računar: instalirajte Instant Client (videti ispod), ili izaberite njegovu .zip arhivu.',
    installed: 'Instant Client {version} instaliran',
    failed: 'Instalacija Instant Client-a nije uspela',
  },
  oracle: {
    title: 'Oracle Instant Client',
    found: 'Učitan: verzija {version}',
    missing: 'Nije pronađen: potreban za Oracle veze',
    restart:
      'Fascikla će se koristiti pri sledećem pokretanju Datanukija (klijent je već učitan, ili Linux: fascikla se zadaje pri pokretanju).',
    folder: 'Fascikla Oracle Instant Clienta',
    folderAuto: 'Sistemske lokacije',
    folderHelp:
      'Opciono: fascikla koja sadrži libclntsh (oci.dll na Windowsu). Prazno: PATH, ldconfig, ~/lib na macOS-u.',
    pick: 'Izaberi fasciklu',
  },
  libaio: {
    title: 'libaio (Linux)',
    found: 'Instalirana',
    missing: 'Nedostaje: Instant Client je zahteva',
    t64: 'Instalirana je samo {path}: nedostaje veza libaio.so.1',
  },
  keyring: {
    title: 'Sistemski privezak ključeva',
    found: 'Dostupan: lozinke se čuvaju u njemu',
    missing: 'Nedostupan: lozinke ne mogu da se sačuvaju',
  },
  azure: {
    title: 'Azure CLI (opciono)',
    found: 'Instaliran: pravila zaštitnog zida Azure SQL-a iz Datanukija',
    missing: 'Nedostaje: potreban samo za pravila zaštitnog zida Azure SQL-a',
  },
  steps: {
    download: 'Preuzmite Instant Client Basic Light ({file}) sa Oracle sajta.',
    unzipLinux: 'Raspakujte ga u /opt/oracle:',
    ldconfig: 'Ili ga učinite vidljivim celom sistemu (umesto izbora fascikle u Datanukiju):',
    chooseFolder: 'Zatim ispod izaberite njegovu fasciklu ({folder}).',
    installRpm: 'Instalirajte paket (biblioteka se prijavljuje sistemu):',
    mountDmg: 'Instalirajte ga sa slike diska (kopira se u ~/Downloads):',
    chooseFolderMac: 'Zatim ispod izaberite njegovu fasciklu ({folder}).',
    unzipWindows:
      'Raspakujte ga (na primer u C:\\oracle), zatim ispod izaberite njegovu fasciklu ili ga dodajte u PATH.',
    vcRuntime:
      'I dalje nije pronađen? Instalirajte Microsoft Visual C++ Redistributable (zahteva ga Instant Client).',
    installLibaio: 'Instalirajte libaio:',
    linkLibaio: 'Napravite vezu koju Instant Client očekuje:',
    libaioOther: 'Instalirajte libaio paket vaše distribucije.',
    installKeyring: 'Instalirajte privezak ključeva (Secret Service), pa se ponovo prijavite:',
    keyringOther: 'Proverite da li je sistemski privezak ključeva dostupan vašem nalogu.',
    installAzure: 'Instalirajte Azure CLI:',
  },
};
