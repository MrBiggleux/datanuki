import type { Messages } from '../../index';

export const terminal: Messages['terminal'] = {
  panel: 'Terminal',
  empty: 'No terminal open',
  emptyHint: 'System shell, opened in your home folder. Show or collapse the panel: {key}.',
  noShell: 'No command shell found on this computer.',
  disabled: 'Terminals unavailable',
  disabledPolicy: 'Terminals are disabled on this computer (DATANUKI_TERMINAL=off).',
  unsupported: 'This version of Datanuki does not run programs (iPad).',
  new: 'New terminal',
  choose: 'Choose the shell…',
  close: 'Close the terminal',
  clear: 'Clear the screen',
  restart: 'Restart',
  failed: 'Could not open the terminal',
  exited: 'Program ended (code {code})',
  shells: {
    pwsh: 'PowerShell 7',
    powershell: 'Windows PowerShell',
    cmd: 'Command Prompt',
    'git-bash': 'Git Bash',
    zsh: 'zsh',
    bash: 'bash',
    fish: 'fish',
    sh: 'sh',
  },
};
