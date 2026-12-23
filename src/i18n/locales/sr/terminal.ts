import type { Messages } from '../../index';

export const terminal: Messages['terminal'] = {
  panel: 'Terminal',
  empty: 'Nijedan terminal nije otvoren',
  emptyHint:
    'Interpreter sistema ili alat baze iz kartice (SQL*Plus, psql, sqlcmd, mysql, sqlite3), otvoren u vašoj ličnoj fascikli. Prikaži ili sakrij panel: {key}.',
  groups: { shells: 'Interpreteri komandi', databases: 'Baze podataka' },
  default: 'podrazumevano',
  noShell: 'Na ovom računaru nije pronađen nijedan interpreter komandi.',
  disabled: 'Terminali nisu dostupni',
  disabledPolicy: 'Terminali su isključeni na ovom računaru (DATANUKI_TERMINAL=off).',
  unsupported: 'Ova verzija Datanukija ne pokreće programe (iPad).',
  new: 'Novi terminal',
  choose: 'Izaberi terminal…',
  close: 'Zatvori terminal',
  clear: 'Obriši ekran',
  restart: 'Pokreni ponovo',
  failed: 'Terminal nije moguće otvoriti',
  exited: 'Program je završen (kod {code})',
  sqlplusConnected: 'SQL*Plus · {name}',
  sqlplusGeneric: 'SQL*Plus bez veze',
  toolConnected: '{tool} · {name}',
  sessionNote:
    '{tool} povezan sa „{name}”: zasebna sesija, njene transakcije nisu transakcije radnih listova.',
  passwordMissing:
    'Lozinka za „{name}” nije sačuvana: unesite je ovde ako je {tool} zatraži. Kada je sačuvana u vezi, prosleđuje se sama.',
  passwordUnreadable:
    'Sistemski privezak ne može da se pročita: lozinka za „{name}” nije prosleđena, unesite je ovde ako je {tool} zatraži.',
  productionTitle: 'Otvoriti {tool} na produkciji?',
  productionMessage:
    '„{name}” je produkciona baza. {tool} izvršava sve što otkucate, bez zaštita radnih listova (provera rizičnih naredbi, potvrda pre potvrđivanja transakcije).',
  productionConfirm: 'Otvori {tool}',
  productionScript:
    '„{name}” je produkciona baza. {tool} će izvršiti „{script}” takav kakav je, bez zaštita radnih listova (pregled rizičnih naredbi, potvrda pre potvrđivanja transakcije).',
  productionRun: 'Izvrši u alatu {tool}',
  productionRunTitle: 'Izvršiti u alatu {tool} na produkciji?',
  runInSqlplus: 'Izvrši u SQL*Plus-u',
  runInSqlplusHint:
    'Izbor, ili ceo radni list, izvršava SQL*Plus povezan sa ovom bazom u panelu Terminal (sopstvena sesija, sa pravilima SQL*Plus-a: ; ili / završavaju naredbe).',
  runNothing: 'Nema ničega za izvršavanje u SQL*Plus-u',
  scriptNote: 'SQL*Plus izvršava „{name}”.',
  refused: {
    readOnly: '„{name}” je samo za čitanje: {tool} bi mogao da je izmeni, pa se ne nudi.',
    masked: 'Podaci baze „{name}” su maskirani: {tool} bi ih prikazao otvoreno, pa se ne nudi.',
    encrypted: 'Fajl baze „{name}” je šifrovan: {tool} ne ume da ga otvori.',
    missing:
      '{tool} nije pronađen na ovom računaru: instalirajte ga (klijent baze) ili dodajte njegovu fasciklu u PATH.',
  },
  sqlplusInstall: 'Instaliraj SQL*Plus ({size} MB)',
  sqlplusInstallHint:
    'Preuzima Oracle Instant Client i SQL*Plus sa Oracle-ovog sajta (veličina i kontrolni zbir se proveravaju) u fasciklu podataka Datanukija.',
  sqlplusInstalling: 'Preuzimanje programa SQL*Plus…',
  sqlplusInstalled: 'SQL*Plus {version} je instaliran',
  sqlplusInstallFailed: 'SQL*Plus nije moguće instalirati',
  shells: {
    pwsh: 'PowerShell 7',
    powershell: 'Windows PowerShell',
    cmd: 'Komandna linija',
    'git-bash': 'Git Bash',
    zsh: 'zsh',
    bash: 'bash',
    fish: 'fish',
    sh: 'sh',
    sqlplus: 'SQL*Plus',
  },
};
