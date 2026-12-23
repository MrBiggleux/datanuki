import type { Messages } from '../../index';

export const terminal: Messages['terminal'] = {
  panel: 'Terminal',
  empty: 'No terminal open',
  emptyHint:
    'System shell, or the tab’s database tool (SQL*Plus, psql, sqlcmd, mysql, sqlite3), opened in your home folder. Show or hide the panel: {key}.',
  groups: { shells: 'Command shells', databases: 'Databases' },
  default: 'default',
  noShell: 'No command shell found on this computer.',
  disabled: 'Terminals unavailable',
  disabledPolicy: 'Terminals are disabled on this computer (DATANUKI_TERMINAL=off).',
  unsupported: 'This version of Datanuki does not run programs (iPad).',
  new: 'New terminal',
  choose: 'Choose the terminal…',
  close: 'Close the terminal',
  clear: 'Clear the screen',
  restart: 'Restart',
  failed: 'Could not open the terminal',
  exited: 'Program ended (code {code})',
  sqlplusConnected: 'SQL*Plus · {name}',
  sqlplusGeneric: 'SQL*Plus without a connection',
  toolConnected: '{tool} · {name}',
  sessionNote:
    '{tool} connected to “{name}”: a separate session, its transactions are not those of the worksheets.',
  passwordMissing:
    'No password saved for “{name}”: type it here if {tool} asks for it. Once saved in the connection, it is passed automatically.',
  passwordUnreadable:
    'The system keychain cannot be read: the password of “{name}” could not be passed, type it here if {tool} asks for it.',
  productionTitle: 'Open {tool} on production?',
  productionMessage:
    '“{name}” is a production database. {tool} runs everything you type, without the worksheets’ safeguards (risky statements checked, confirmation before a commit).',
  productionConfirm: 'Open {tool}',
  productionScript:
    '“{name}” is a production database. {tool} will run “{script}” as is, without the worksheets’ safeguards (review of risky statements, confirmation before commit).',
  productionRun: 'Run in {tool}',
  productionRunTitle: 'Run in {tool} on production?',
  runInSqlplus: 'Run in SQL*Plus',
  runInSqlplusHint:
    'The selection, or else the whole worksheet, run by SQL*Plus connected to this database in the Terminal panel (its own session, with SQL*Plus rules: ; or / end statements).',
  runNothing: 'Nothing to run in SQL*Plus',
  scriptNote: 'Running “{name}” in SQL*Plus.',
  refused: {
    readOnly: '“{name}” is read-only: {tool} could change it, so it is not offered.',
    masked: 'The data of “{name}” is masked: {tool} would show it in clear, so it is not offered.',
    encrypted: 'The file of “{name}” is encrypted: {tool} cannot open it.',
    missing:
      '{tool} was not found on this computer: install it (the database’s client), or add its folder to the PATH.',
  },
  sqlplusInstall: 'Install SQL*Plus ({size} MB)',
  sqlplusInstallHint:
    'Downloads Oracle Instant Client and SQL*Plus from Oracle’s website (size and checksum verified) into Datanuki’s data folder.',
  sqlplusInstalling: 'Downloading SQL*Plus…',
  sqlplusInstalled: 'SQL*Plus {version} installed',
  sqlplusInstallFailed: 'SQL*Plus could not be installed',
  shells: {
    pwsh: 'PowerShell 7',
    powershell: 'Windows PowerShell',
    cmd: 'Command Prompt',
    'git-bash': 'Git Bash',
    zsh: 'zsh',
    bash: 'bash',
    fish: 'fish',
    sh: 'sh',
    sqlplus: 'SQL*Plus',
  },
};
