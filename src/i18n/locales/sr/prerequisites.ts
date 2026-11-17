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
