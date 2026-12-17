/**
 * Terminal du moteur de démonstration (`npm run dev`, captures d'écran) : un navigateur ne
 * lance aucun programme, donc un petit interpréteur simulé répond à quelques commandes
 * (`help`, `echo`, `ls`, `date`, `clear`, `exit`…). Mêmes profils que sur un vrai poste :
 * PowerShell et cmd sous Windows, bash, zsh et sh ailleurs, et SQL*Plus (connecté à une
 * connexion Oracle de la démo, ou sans connexion), refusé comme par le moteur.
 */
import type { EngineError } from '../../i18n/errors';
import type {
  SavedConnection,
  TerminalEvent,
  TerminalInfo,
  TerminalOpenOptions,
  TerminalProfile,
} from '../types';

const ESC = '\x1b';
const dim = (s: string) => `${ESC}[2m${s}${ESC}[0m`;
const color = (code: number, s: string) => `${ESC}[${code}m${s}${ESC}[0m`;

/** Style d'invite et de messages d'un interpréteur simulé. */
type Flavor = 'unix' | 'powershell' | 'cmd' | 'sqlplus';

const flavorOf = (shell: string): Flavor =>
  shell === 'sqlplus'
    ? 'sqlplus'
    : shell === 'cmd'
      ? 'cmd'
      : shell === 'pwsh' || shell === 'powershell'
        ? 'powershell'
        : 'unix';

/** SQL*Plus simulé : compte connecté (`null` : `/nolog`), schéma courant appliqué au départ. */
export interface DemoSqlPlus {
  user: string | null;
  schema?: string | null;
  /** Invite du mot de passe « répondue » (comme le moteur). */
  answered?: () => void;
}

const ORACLE_BANNER =
  'Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production\r\nVersion 19.27.0.0.0';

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
    private readonly sqlplus: DemoSqlPlus = { user: null },
  ) {}

  prompt() {
    if (this.flavor === 'sqlplus') return 'SQL> ';
    if (this.flavor === 'powershell') return `PS C:\\Users\\demo> `;
    if (this.flavor === 'cmd') return `C:\\Users\\demo>`;
    return `${color(32, 'demo@datanuki')}:${color(34, '~')}$ `;
  }

  start() {
    if (this.flavor === 'sqlplus') return this.startSqlPlus();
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

  private startSqlPlus() {
    const date = this.now().toDateString();
    this.write(
      `\r\nSQL*Plus: Release 23.26.4.0.0 - Production on ${date}\r\nVersion 23.26.4.0.0\r\n\r\n` +
        `Copyright (c) 1982, 2026, Oracle.  All rights reserved.\r\n\r\n`,
    );
    if (this.sqlplus.user) {
      // Mot de passe écrit par le moteur, jamais affiché (écho coupé).
      this.write('Enter password: ');
      this.sqlplus.answered?.();
      this.write(`\r\nConnected to:\r\n${ORACLE_BANNER}\r\n\r\n`);
      if (this.sqlplus.schema) this.write('\r\nSession altered.\r\n\r\n');
    }
    this.write(this.prompt());
  }

  private runSqlPlus(command: string): 'exit' | undefined {
    const out = (text: string) => this.write(`${text}\r\n`);
    const text = command.replace(/;\s*$/, '').trim();
    const lower = text.toLowerCase().replace(/\s+/g, ' ');
    const user = this.sqlplus.user;
    if (lower === 'exit' || lower === 'quit') {
      if (user) out(`Disconnected from ${ORACLE_BANNER}`);
      this.exit(0);
      return 'exit';
    }
    if (lower === 'help') {
      out(dim('(demo) SHOW USER, SELECT … FROM DUAL, CONNECT, DISCONNECT, CLEAR SCREEN, EXIT'));
    } else if (lower === 'show user' || lower === 'sho user') {
      out(`USER is "${user ?? ''}"`);
    } else if (lower === 'clear screen' || lower === 'cl scr') {
      this.write(`${ESC}[2J${ESC}[H`);
    } else if (lower.startsWith('conn')) {
      const name = text.split(/\s+/)[1]?.split(/[/@]/)[0]?.toUpperCase() || 'DEMO';
      this.sqlplus.user = name;
      out('Enter password: ');
      out('Connected.');
    } else if (lower === 'disconnect' || lower === 'disc') {
      if (user) out(`Disconnected from ${ORACLE_BANNER}`);
      this.sqlplus.user = null;
    } else if (/^select .+ from dual$/.test(lower)) {
      if (!user) out('SP2-0640: Not connected');
      else {
        const column = text.slice(7, text.toLowerCase().lastIndexOf(' from ')).trim();
        const upper = column.toUpperCase();
        const value =
          upper === 'SYSDATE'
            ? this.now()
                .toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit' })
                .replace(/ /g, '-')
                .toUpperCase()
            : upper === 'USER'
              ? user
              : upper === '*' || upper === 'DUMMY'
                ? 'X'
                : upper;
        const heading = upper === '*' ? 'D' : upper;
        const width = Math.max(heading.length, value.length);
        out(`\r\n${heading}\r\n${'-'.repeat(width)}\r\n${value}\r\n`);
      }
    } else if (
      /^(select|insert|update|delete|create|alter|drop|begin|declare|with)\b/.test(lower)
    ) {
      out(dim('(demo) Only SHOW USER and SELECT … FROM DUAL are simulated.'));
    } else {
      out(`SP2-0042: unknown command "${text}" - rest of line ignored.`);
    }
  }

  private run(command: string): 'exit' | undefined {
    if (this.flavor === 'sqlplus') return this.runSqlPlus(command);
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
  const profiles: TerminalProfile[] = shells.map(([shell, program], i) => ({
    id: `shell:${shell}`,
    kind: 'shell',
    shell,
    program,
    default: i === 0,
  }));
  profiles.push({
    id: 'sqlplus',
    kind: 'sqlplus',
    shell: 'sqlplus',
    program: windows
      ? 'C:\\Users\\demo\\AppData\\Roaming\\Datanuki\\oracle-client\\instantclient_23_26\\sqlplus.exe'
      : '/home/demo/.local/share/datanuki/oracle-client/instantclient_23_26/sqlplus',
    default: false,
  });
  return profiles;
}

let connectionLookup: (id: string) => Promise<SavedConnection | undefined> = () =>
  Promise.resolve(undefined);

/** Connexions de la démo, pour SQL*Plus connecté (donné par `demo.ts`). */
export function setDemoConnectionLookup(lookup: typeof connectionLookup) {
  connectionLookup = lookup;
}

/** Compte de SQL*Plus connecté, refusé comme par le moteur (`check_connected`). */
export function demoSqlPlusLogin(
  connection: SavedConnection | undefined,
  id: string,
  confirmed: boolean,
): DemoSqlPlus {
  if (!connection) throw { code: 'sessionNotFound', subject: id } satisfies EngineError;
  if (connection.provider !== 'oracle')
    throw { code: 'terminalProfile', subject: 'sqlplus' } satisfies EngineError;
  if (connection.readOnly)
    throw { code: 'terminalReadOnly', subject: connection.name } satisfies EngineError;
  if (connection.masking?.enabled)
    throw { code: 'terminalMasked', subject: connection.name } satisfies EngineError;
  if (connection.environment === 'production' && !confirmed)
    throw { code: 'terminalConfirm', subject: connection.name } satisfies EngineError;
  const user = connection.username
    .replace(/\s+as\s+\w+$/i, '')
    .trim()
    .toUpperCase();
  return { user: user || 'DEMO', schema: connection.schema ?? null };
}

const windows = typeof navigator !== 'undefined' && /Win/.test(navigator.platform);
const shells = new Map<number, { shell: DemoShell; closed: boolean }>();
let next = 0;

export const demoTerminal = {
  async terminalProfiles(): Promise<TerminalInfo> {
    return {
      allowed: true,
      policy: { disabled: false },
      profiles: demoProfiles(windows),
      sqlplusDownload: null,
      maskForced: false,
    };
  },
  async terminalOpen(
    profile: string,
    _size: { cols: number; rows: number },
    onOutput: (bytes: Uint8Array) => void,
    onEvent: (event: TerminalEvent) => void,
    options: TerminalOpenOptions = {},
  ): Promise<number> {
    const found = demoProfiles(windows).find((p) => p.id === profile);
    if (!found) throw { code: 'terminalProfile', subject: profile } satisfies EngineError;
    const sqlplus: DemoSqlPlus =
      found.kind === 'sqlplus' && options.connection
        ? demoSqlPlusLogin(
            await connectionLookup(options.connection),
            options.connection,
            !!options.confirmed,
          )
        : { user: null };
    sqlplus.answered = () => setTimeout(() => onEvent({ kind: 'answered' }), 0);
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
        undefined,
        sqlplus,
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
  /** Déjà « installé » dans la démo : avancement simulé. */
  async terminalSqlplusInstall(
    onProgress: (progress: { received: number; total: number }) => void,
  ) {
    const total = 82_417_229;
    for (let step = 1; step <= 10; step++) {
      await new Promise((resolve) => setTimeout(resolve, 80));
      onProgress({ received: (total * step) / 10, total });
    }
    return {
      dir: demoProfiles(windows).find((p) => p.kind === 'sqlplus')!.program,
      version: '23.26',
    };
  },
};
