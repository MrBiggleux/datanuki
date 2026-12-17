import type { Messages } from '../../index';

export const safeguards: Messages['safeguards'] = {
  environment: 'Okruženje',
  environmentDesc:
    'Produkcija je označena na kartici i u traci radnog lista; njene rizične naredbe traže potvrdu pre slanja.',
  environmentNone: 'Nije navedeno',
  environments: {
    development: 'Razvoj',
    test: 'Test',
    production: 'Produkcija',
  },
  readOnly: 'Samo za čitanje',
  readOnlyDesc:
    'Izmene odbijene (podaci, struktura, prava), i od strane sesije baze za SQLite, PostgreSQL, MySQL i MariaDB; mogu se dozvoliti na neko vreme sa kartice.',
  diagnosticsPack: 'Oracle Diagnostics Pack pod licencom',
  diagnosticsPackDesc:
    'Provera stanja tada može da čita istoriju aktivnih sesija (ASH) za poslednji sat. Bez licence ovi pogledi se nikad ne čitaju: i samo njihovo čitanje može da bude zabeleženo pri Oracle reviziji.',
  badge: 'PROD',
  readOnlyBadge: 'Samo za čitanje',
  riskyTitle: 'Rizične naredbe na produkciji',
  riskyTitleAny: 'Rizične naredbe',
  riskyMessage: '„{name}” je produkciona baza. Proverite ove naredbe pre slanja.',
  riskyMessageAny: 'Proverite ove naredbe pre slanja na „{name}”.',
  riskyConfirm: 'Ipak izvrši',
  risks: {
    'update-all': 'UPDATE bez WHERE: svi redovi tabele',
    'delete-all': 'DELETE bez WHERE: svi redovi tabele',
    truncate: 'TRUNCATE: svi redovi, bez povratka',
    drop: 'DROP: objekat uklonjen',
    alter: 'ALTER: struktura izmenjena',
    grant: 'GRANT / REVOKE: prava izmenjena',
    commit: 'COMMIT: izmene potvrđene',
  },
  readOnlyTitle: 'Veza samo za čitanje',
  readOnlyMessage:
    '„{name}” je samo za čitanje, a ove naredbe menjaju bazu. Dozvoliti izmene dovoljno dugo da se pošalju?',
  unlock: 'Dozvoli izmene na {minutes} min',
  unlocked: 'Izmene dozvoljene do {time}',
  unlockedShort: 'Izmenljivo',
  relock: 'Vrati samo za čitanje',
  relocked: 'Samo za čitanje vraćeno na „{name}”',
  unlockFailed: 'Izmene nije moguće dozvoliti',
  relockFailed: 'Režim samo za čitanje nije moguće vratiti',
  cancelled: 'Nije poslato (veza samo za čitanje ili naredba nije potvrđena)',
  commitTitle: 'Potvrda na produkciji',
  commitMessage: 'Potvrditi izmene na čekanju na „{name}” (produkcija)?',
  commitConfirm: 'Potvrdi',
  confirmEverywhere: 'Potvrđuj rizične naredbe na svim vezama',
  confirmEverywhereDesc:
    'UPDATE ili DELETE bez WHERE, TRUNCATE, DROP… potvrđuju se svuda, ne samo na produkciji',
};
