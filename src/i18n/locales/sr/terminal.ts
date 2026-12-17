import type { Messages } from '../../index';

export const terminal: Messages['terminal'] = {
  panel: 'Terminal',
  empty: 'Nijedan terminal nije otvoren',
  emptyHint:
    'Sistemski interpreter, otvoren u vašoj ličnoj fascikli. Prikaži ili skupi panel: {key}.',
  noShell: 'Na ovom računaru nije pronađen nijedan interpreter komandi.',
  disabled: 'Terminali nisu dostupni',
  disabledPolicy: 'Terminali su isključeni na ovom računaru (DATANUKI_TERMINAL=off).',
  unsupported: 'Ova verzija Datanukija ne pokreće programe (iPad).',
  new: 'Novi terminal',
  choose: 'Izaberi interpreter…',
  close: 'Zatvori terminal',
  clear: 'Obriši ekran',
  restart: 'Pokreni ponovo',
  failed: 'Terminal nije moguće otvoriti',
  exited: 'Program je završen (kod {code})',
  shells: {
    pwsh: 'PowerShell 7',
    powershell: 'Windows PowerShell',
    cmd: 'Komandna linija',
    'git-bash': 'Git Bash',
    zsh: 'zsh',
    bash: 'bash',
    fish: 'fish',
    sh: 'sh',
  },
};
