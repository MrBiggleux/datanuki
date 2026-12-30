import type { Messages } from '../../index';

export const updates: Messages['updates'] = {
  availableTitle: 'Datanuki {version} je dostupan',
  availableDetail:
    'Kliknite na oznaku ažuriranja na traci kartica da pročitate novosti i instalirate ga.',
  dialogTitle: 'Ažuriranje Datanukija',
  versions: 'Verzija {current} → {version}',
  published: 'Objavljeno {date}',
  whatsNew: 'Novosti',
  noNotes: 'Nema beleški za ovu verziju: pogledajte stranicu izdanja.',
  download: 'Preuzmi',
  downloading: 'Preuzimanje…',
  received: '{received} od {total}',
  receivedUnknown: 'Primljeno {received}',
  verified: 'Paket je preuzet i potpis je proveren.',
  restartNote:
    'Datanuki se ponovo pokreće da instalira ažuriranje: vaši listovi i kartice su sačuvani, a otvorene transakcije ćete moći da potvrdite ili poništite.',
  manualSteps:
    'Pregledač preuzima APK: zatim ga otvorite, a Android ga instalira preko ove verzije. Prvi put traži da dozvolite pregledaču da instalira aplikacije.',
  manualNote:
    'Prvo potvrdite ili poništite otvorene transakcije: Android zatvara Datanuki. Veze, lozinke i listovi se čuvaju; APK koji je potpisao neko drugi se odbija.',
  install: 'Ponovo pokreni i instaliraj',
  installing: 'Instalacija…',
  later: 'Kasnije',
  skip: 'Preskoči ovu verziju',
  releasePage: 'Stranica izdanja',
  openFailed: 'Stranica izdanja nije mogla da se otvori',
  badgeAvailable: 'Datanuki {version} je dostupan',
  badgeDownloading: 'Preuzimanje Datanukija {version}…',
  badgeReady: 'Datanuki {version} je spreman za instalaciju',
  settingsTitle: 'Ažuriranja',
  check: 'Proveravaj automatski',
  checkDesc:
    'Pri pokretanju, zatim na svakih šest sati, među izdanjima Datanukija objavljenim na GitHubu. Ništa se ne preuzima niti instalira bez vaše saglasnosti.',
  checkNow: 'Proveri sada',
  checking: 'Provera…',
  upToDate: 'Datanuki je ažuran.',
  available: 'Dostupna je verzija {version}.',
  show: 'Prikaži',
  allReleases: 'Sva izdanja',
  disabled:
    'Automatska ažuriranja su isključena na ovom računaru (DATANUKI_UPDATES): vaša IT služba ih raspoređuje.',
  unsupported: 'Ažuriranjima upravlja sistem ovog uređaja.',
};
