/**
 * Terminal du moteur de démonstration (`npm run dev`, captures d'écran) : un navigateur ne
 * lance aucun programme, donc un petit interpréteur simulé répond à quelques commandes
 * (`help`, `echo`, `ls`, `date`, `clear`, `exit`…). Mêmes profils que sur un vrai poste :
 * PowerShell et cmd sous Windows, bash, zsh et sh ailleurs.
 */
import type { EngineError } from '../../i18n/errors';
import type { TerminalEvent, TerminalInfo, TerminalProfile } from '../types';

const ESC = '\x1b';
const dim = (s: string) => `${ESC}[2m${s}${ESC}[0m`;
const color = (code: number, s: string) => `${ESC}[${code}m${s}${ESC}[0m`;

/** Style d'invite et de messages d'un interpréteur simulé. */
type Flavor = 'unix' | 'powershell' | 'cmd';

const flavorOf = (shell: string): Flavor =>
  shell === 'cmd' ? 'cmd' : shell === 'pwsh' || shell === 'powershell' ? 'powershell' : 'unix';

const FILES = ['Documents', 'Downloads', 'scripts', 'exports', 'rapport-ventes.sql'];

/**
 * Interpréteur simulé : lit les octets tapés (édition de la ligne, Entrée, Ctrl+C, Ctrl+L),
 * écrit sa sortie par `write` ; `exit` met fin à la session.
 */
export class DemoShell {
  private line = '';
  private readonly decoder = new TextDecoder();
  private escape = false;

  constructor(
    private readonly flavor: Flavor,
    private readonly write: (text: string) => void,
    private readonly exit: (code: number) => void,
    private readonly now: () => Date = () => new Date(),
  ) {}

  prompt() {
    if (this.flavor === 'powershell') return `PS C:\\Users\\demo> `;
    if (this.flavor === 'cmd') return `C:\\Users\\demo>`;
    return `${color(32, 'demo@datanuki')}:${color(34, '~')}$ `;
  }

  start() {
    const banner =
      this.flavor === 'powershell'
        ? 'PowerShell 7.5.4'
        : this.flavor === 'cmd'
          ? 'Microsoft Windows [Version 10.0.26100]'
          : 'Datanuki demo shell';
    this.write(`${dim(banner)}\r\n${dim('Type "help" for the available commands.')}\r\n\r\n`);
    this.write(this.prompt());
  }

  input(bytes: Uint8Array) {
    for (const ch of this.decoder.decode(bytes, { stream: true })) this.key(ch);
  }

  private key(ch: string) {
    // Séquences d'échappement (flèches, touches de fonction) : ignorées.
    if (this.escape) {
      if (/[A-Za-z~]/.test(ch)) this.escape = false;
      return;
    }
    if (ch === ESC) {
      this.escape = true;
      return;
    }
    if (ch === '\r' || ch === '\n') {
      this.write('\r\n');
      const command = this.line.trim();
      this.line = '';
      if (command && this.run(command) === 'exit') return;
      this.write(this.prompt());
    } else if (ch === '\x7f' || ch === '\b') {
      if (this.line) {
        this.line = [...this.line].slice(0, -1).join('');
        this.write('\b \b');
      }
    } else if (ch === '\x03') {
      this.line = '';
      this.write(`^C\r\n${this.prompt()}`);
    } else if (ch === '\x0c') {
      this.write(`${ESC}[2J${ESC}[H${this.prompt()}${this.line}`);
    } else if (ch >= ' ') {
      this.line += ch;
      this.write(ch);
    }
  }

  private run(command: string): 'exit' | undefined {
    const [name = '', ...args] = command.split(/\s+/);
    const out = (text: string) => this.write(`${text}\r\n`);
    switch (name.toLowerCase()) {
      case 'help':
        out('help  echo  ls  dir  pwd  date  whoami  uname  clear  cls  exit');
        break;
      case 'echo':
        out(args.join(' '));
        break;
      case 'ls':
      case 'dir':
        out(FILES.map((f) => (f.includes('.') ? f : color(34, f))).join('  '));
        break;
      case 'pwd':
        out(this.flavor === 'unix' ? '/home/demo' : 'C:\\Users\\demo');
        break;
      case 'date':
        out(this.now().toString());
        break;
      case 'whoami':
        out('demo');
        break;
      case 'uname':
        out(this.flavor === 'unix' ? 'Linux' : 'Windows_NT');
        break;
      case 'clear':
      case 'cls':
        this.write(`${ESC}[2J${ESC}[H`);
        break;
      case 'exit':
        this.exit(Number(args[0] ?? 0) || 0);
        return 'exit';
      default:
        out(
          this.flavor === 'unix'
            ? `bash: ${name}: command not found`
            : this.flavor === 'cmd'
              ? `'${name}' is not recognized as an internal or external command.`
              : color(31, `${name}: The term '${name}' is not recognized.`),
        );
    }
  }
}

/** Profils simulés, selon le système du navigateur. */
export function demoProfiles(windows: boolean): TerminalProfile[] {
  const shells: [string, string][] = windows
    ? [
        ['pwsh', 'C:\\Program Files\\PowerShell\\7\\pwsh.exe'],
        ['powershell', 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'],
        ['cmd', 'C:\\Windows\\System32\\cmd.exe'],
      ]
    : [
        ['bash', '/bin/bash'],
        ['zsh', '/bin/zsh'],
        ['sh', '/bin/sh'],
      ];
  return shells.map(([shell, program], i) => ({
    id: `shell:${shell}`,
    kind: 'shell',
    shell,
    program,
    default: i === 0,
  }));
}

const windows = typeof navigator !== 'undefined' && /Win/.test(navigator.platform);
const shells = new Map<number, { shell: DemoShell; closed: boolean }>();
let next = 0;

export const demoTerminal = {
  async terminalProfiles(): Promise<TerminalInfo> {
    return { allowed: true, policy: { disabled: false }, profiles: demoProfiles(windows) };
  },
  async terminalOpen(
    profile: string,
    _size: { cols: number; rows: number },
    onOutput: (bytes: Uint8Array) => void,
    onEvent: (event: TerminalEvent) => void,
  ): Promise<number> {
    const found = demoProfiles(windows).find((p) => p.id === profile);
    if (!found) throw { code: 'terminalProfile', subject: profile } satisfies EngineError;
    const id = ++next;
    const encoder = new TextEncoder();
    const entry = {
      closed: false,
      shell: new DemoShell(
        flavorOf(found.shell),
        (text) => onOutput(encoder.encode(text)),
        (code) => {
          entry.closed = true;
          shells.delete(id);
          setTimeout(() => onEvent({ kind: 'exit', code, signal: null }), 0);
        },
      ),
    };
    shells.set(id, entry);
    setTimeout(() => entry.shell.start(), 120);
    return id;
  },
  async terminalWrite(id: number, data: Uint8Array) {
    const entry = shells.get(id);
    if (!entry || entry.closed) throw { code: 'terminalClosed' } satisfies EngineError;
    entry.shell.input(data);
  },
  async terminalResize() {},
  async terminalClose(id: number) {
    shells.delete(id);
  },
};
