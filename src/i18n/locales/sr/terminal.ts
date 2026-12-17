import type { Messages } from '../../index';

export const terminal: Messages['terminal'] = {
  panel: 'Terminal',
  empty: 'Nijedan terminal nije otvoren',
  emptyHint:
    'Interpreter sistema ili SQL*Plus, otvoren u vašoj ličnoj fascikli. Prikaži ili sakrij panel: {key}.',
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
  sessionNote:
    'SQL*Plus povezan sa „{name}”: zasebna sesija, njene transakcije nisu transakcije radnih listova.',
  productionTitle: 'Otvoriti SQL*Plus na produkciji?',
  productionMessage:
    '„{name}” je produkciona baza. SQL*Plus izvršava sve što otkucate, bez zaštita radnih listova (provera rizičnih naredbi, potvrda pre potvrđivanja transakcije).',
  productionConfirm: 'Otvori SQL*Plus',
  refused: {
    readOnly: '„{name}” je samo za čitanje: SQL*Plus bi mogao da je izmeni, pa se ne nudi.',
    masked: 'Podaci baze „{name}” su maskirani: SQL*Plus bi ih prikazao otvoreno, pa se ne nudi.',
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
