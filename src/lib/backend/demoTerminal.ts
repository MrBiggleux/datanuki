/**
 * Terminal du moteur de démonstration (`npm run dev`, captures d'écran) : un navigateur ne
 * lance aucun programme, donc un petit interpréteur simulé répond à quelques commandes
 * (`help`, `echo`, `ls`, `date`, `clear`, `exit`…). Mêmes profils que sur un vrai poste :
 * PowerShell et cmd sous Windows, bash, zsh et sh ailleurs, SQL*Plus (connecté à une
 * connexion Oracle de la démo, ou sans connexion) et les outils des autres bases (psql, sqlcmd,
 * mysql, sqlite3, connectés), refusés comme par le moteur.
 */
import type { EngineError } from '../../i18n/errors';
import { PROVIDER_TOOLS, toolName } from '../terminal';
import {
  isEncryptedFile,
  type SavedConnection,
  type TerminalEvent,
  type TerminalInfo,
  type TerminalOpenOptions,
  type TerminalProfile,
} from '../types';

const ESC = '\x1b';
const dim = (s: string) => `${ESC}[2m${s}${ESC}[0m`;
const color = (code: number, s: string) => `${ESC}[${code}m${s}${ESC}[0m`;

/** Outils des bases simulés (nom affiché, `mariadb` pour MariaDB). */
const TOOLS = ['psql', 'sqlcmd', 'mysql', 'mariadb', 'sqlite3'] as const;
type DemoTool = (typeof TOOLS)[number];

/** Style d'invite et de messages d'un interpréteur simulé. */
type Flavor = 'unix' | 'powershell' | 'cmd' | 'sqlplus' | DemoTool;

const flavorOf = (shell: string): Flavor =>
  shell === 'sqlplus' || (TOOLS as readonly string[]).includes(shell)
    ? (shell as Flavor)
    : shell === 'cmd'
      ? 'cmd'
      : shell === 'pwsh' || shell === 'powershell'
        ? 'powershell'
        : 'unix';

/**
 * Outil connecté simulé (SQL*Plus, psql…) : compte connecté (`null` : SQL*Plus `/nolog`),
 * base, schéma courant appliqué au départ.
 */
export interface DemoSqlPlus {
  user: string | null;
  schema?: string | null;
  /** Base ou fichier (psql, sqlcmd, mysql, sqlite3). */
  database?: string | null;
  /** Invite du mot de passe « répondue » (comme le moteur). */
  answered?: () => void;
  /** « Exécuter dans SQL*Plus » : script exécuté à l'ouverture (`@fichier` ou texte). */
  script?: string | null;
}

/** Commandes de SQL*Plus (une ligne, sans `;`), reconnues par leur premier mot. */
const SQLPLUS_COMMANDS =
  /^(@|@@|sta(rt)?\b|pro(mpt)?\b|set\b|sho(w)?\b|spo(ol)?\b|def(ine)?\b|undef(ine)?\b|col(umn)?\b|whenever\b|exit\b|quit\b|conn(ect)?\b|disc(onnect)?\b|cl(ear)?\b|timi(ng)?\b|rem(ark)?\b|help\b)/i;

/** Bloc PL/SQL : terminé par `/` seulement. */
const PLSQL_BLOCK =
  /^(begin|declare|create\s+(or\s+replace\s+)?(editionable\s+|noneditionable\s+)?(procedure|function|package|trigger|type)\b)/i;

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
  /** sqlcmd : lignes du lot en cours (exécuté par `GO`). */
  private batch: string[] = [];
  /** SQL*Plus : `SET ECHO ON` (lignes du script affichées). */
  private echo = false;

  constructor(
    private readonly flavor: Flavor,
    private readonly write: (text: string) => void,
    private readonly exit: (code: number) => void,
    private readonly now: () => Date = () => new Date(),
    private readonly sqlplus: DemoSqlPlus = { user: null },
  ) {}

  prompt() {
    if (this.flavor === 'sqlplus') return 'SQL> ';
    if (this.flavor === 'psql') return `${this.sqlplus.database ?? 'postgres'}=> `;
    if (this.flavor === 'sqlcmd') return `${this.batch.length + 1}> `;
    if (this.flavor === 'mysql') return 'mysql> ';
    if (this.flavor === 'mariadb') return `MariaDB [${this.sqlplus.database ?? '(none)'}]> `;
    if (this.flavor === 'sqlite3') return 'sqlite> ';
    if (this.flavor === 'powershell') return `PS C:\\Users\\demo> `;
    if (this.flavor === 'cmd') return `C:\\Users\\demo>`;
    return `${color(32, 'demo@datanuki')}:${color(34, '~')}$ `;
  }

  start() {
    if (this.flavor === 'sqlplus') return this.startSqlPlus();
    if (this.isTool()) return this.startTool();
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
    if (this.sqlplus.script && this.runScript(this.sqlplus.script) === 'exit') return;
    this.write(this.prompt());
  }

  /**
   * Script de départ, lu comme SQL*Plus : commande d'une ligne, instruction terminée par `;`
   * ou `/`, bloc PL/SQL par `/` ; une instruction inachevée à la fin n'est pas exécutée.
   */
  private runScript(script: string): 'exit' | undefined {
    let buffer: string[] = [];
    for (const raw of script.split(/\r?\n/)) {
      const line = raw.trimEnd();
      const trimmed = line.trim();
      if (this.echo) this.write(`${this.prompt()}${line}\r\n`);
      if (!buffer.length) {
        if (!trimmed || trimmed.startsWith('--')) continue;
        if (SQLPLUS_COMMANDS.test(trimmed)) {
          if (this.runSqlPlus(trimmed) === 'exit') return 'exit';
          continue;
        }
      }
      if (trimmed === '/') {
        if (buffer.length && this.runSqlPlus(buffer.join(' ')) === 'exit') return 'exit';
        buffer = [];
        continue;
      }
      buffer.push(trimmed);
      if (!PLSQL_BLOCK.test(buffer[0]) && trimmed.endsWith(';')) {
        if (this.runSqlPlus(buffer.join(' ')) === 'exit') return 'exit';
        buffer = [];
      }
    }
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
    if (/^pro(mpt)?\b/.test(lower)) {
      out(text.replace(/^\S+\s?/, ''));
    } else if (/^set echo (on|off)$/.test(lower)) {
      this.echo = lower.endsWith('on');
    } else if (
      /^(set|spo(ol)?|def(ine)?|undef(ine)?|col(umn)?|whenever|timi(ng)?|rem(ark)?)\b/.test(lower)
    ) {
      // Réglages : sans effet visible dans la démo.
    } else if (/^(@|sta(rt)?\b)/.test(lower)) {
      const file = text.replace(/^(@@?|\S+\s+)/, '').replace(/"/g, '');
      out(`SP2-0310: unable to open file "${file}"`);
    } else if (lower === 'commit') {
      out(user ? '\r\nCommit complete.\r\n' : 'SP2-0640: Not connected');
    } else if (lower === 'rollback') {
      out(user ? '\r\nRollback complete.\r\n' : 'SP2-0640: Not connected');
    } else if (/^(begin|declare)\b/.test(lower)) {
      out(user ? '\r\nPL/SQL procedure successfully completed.\r\n' : 'SP2-0640: Not connected');
    } else if (lower === 'help') {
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

  private isTool(): boolean {
    return (TOOLS as readonly string[]).includes(this.flavor);
  }

  private startTool() {
    const out = (text: string) => this.write(`${text}\r\n`);
    switch (this.flavor) {
      case 'psql':
        out('psql (17.2)');
        out('Type "help" for help.\r\n');
        break;
      case 'mysql':
      case 'mariadb':
        // Mot de passe écrit par le moteur à l'invite, jamais affiché (écho coupé).
        this.write('Enter password: ');
        this.sqlplus.answered?.();
        out('');
        out(
          this.flavor === 'mariadb'
            ? 'Welcome to the MariaDB monitor.  Commands end with ; or \\g.'
            : 'Welcome to the MySQL monitor.  Commands end with ; or \\g.',
        );
        out(
          this.flavor === 'mariadb'
            ? 'Server version: 11.4.4-MariaDB MariaDB Server'
            : 'Server version: 8.4.3 MySQL Community Server - GPL',
        );
        out(
          "\r\nType 'help;' or '\\h' for help. Type '\\c' to clear the current input statement.\r\n",
        );
        break;
      case 'sqlite3':
        out('SQLite version 3.46.1 2024-08-13 09:16:08');
        out('Enter ".help" for usage hints.');
        break;
      default:
        break;
    }
    this.write(this.prompt());
  }

  /** Tableau à la manière de psql (`border 1`). */
  private psqlTable(heading: string, value: string) {
    const width = Math.max(heading.length, value.length);
    const pad = (text: string) => ` ${text}${' '.repeat(width - text.length)}`;
    return `${pad(heading)}\r\n${'-'.repeat(width + 2)}\r\n${pad(value)}\r\n(1 row)\r\n`;
  }

  /** Tableau à la manière de mysql (cadre en `+---+`). */
  private mysqlTable(heading: string, value: string) {
    const width = Math.max(heading.length, value.length);
    const line = `+${'-'.repeat(width + 2)}+`;
    const row = (text: string) => `| ${text}${' '.repeat(width - text.length)} |`;
    return [line, row(heading), line, row(value), line, '1 row in set (0.00 sec)', ''].join('\r\n');
  }

  private runTool(command: string): 'exit' | undefined {
    const out = (text: string) => this.write(`${text}\r\n`);
    const user = this.sqlplus.user ?? 'demo';
    const db = this.sqlplus.database ?? '';
    const lower = command.toLowerCase().replace(/\s+/g, ' ').replace(/;$/, '').trim();
    const quit = () => {
      if (this.flavor === 'mysql' || this.flavor === 'mariadb') out('Bye');
      this.exit(0);
      return 'exit' as const;
    };
    const unknown = () =>
      out(dim('(demo) Only the current user and the exit commands are simulated.'));
    switch (this.flavor) {
      case 'psql':
        if (lower === '\\q' || lower === 'exit' || lower === 'quit') return quit();
        if (lower === '\\conninfo')
          out(
            `You are connected to database "${db}" as user "${user}" on host "db.demo" at port "5432".`,
          );
        else if (lower === 'select current_user') out(this.psqlTable('current_user', user));
        else if (lower === 'show search_path')
          out(
            this.psqlTable(
              'search_path',
              this.sqlplus.schema ? `"${this.sqlplus.schema}", public` : '"$user", public',
            ),
          );
        else unknown();
        return;
      case 'sqlcmd': {
        if (lower === 'exit' || lower === 'quit') return quit();
        if (lower !== 'go') {
          this.batch.push(lower);
          return;
        }
        const sql = this.batch.join(' ');
        this.batch = [];
        if (/^select (suser_sname\(\)|system_user|current_user)$/.test(sql)) {
          out(`\r\n${'-'.repeat(Math.max(user.length, 12))}\r\n${user}\r\n\r\n(1 rows affected)`);
        } else if (sql === 'select db_name()') {
          out(`\r\n${'-'.repeat(Math.max(db.length, 12))}\r\n${db}\r\n\r\n(1 rows affected)`);
        } else if (sql) unknown();
        return;
      }
      case 'mysql':
      case 'mariadb':
        if (lower === 'exit' || lower === 'quit' || lower === '\\q') return quit();
        if (lower === 'select current_user()') out(this.mysqlTable('current_user()', `${user}@%`));
        else if (lower === 'select database()') out(this.mysqlTable('database()', db || 'NULL'));
        else unknown();
        return;
      case 'sqlite3':
        if (lower === '.quit' || lower === '.exit') return quit();
        if (lower === '.databases') out(`main: ${db} r/w`);
        else if (lower === 'select sqlite_version()') out('3.46.1');
        else unknown();
        return;
      default:
        return;
    }
  }

  private run(command: string): 'exit' | undefined {
    if (this.flavor === 'sqlplus') return this.runSqlPlus(command);
    if (this.isTool()) return this.runTool(command);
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
  const tools: [string, string][] = windows
    ? [
        ['psql', 'C:\\Program Files\\PostgreSQL\\17\\bin\\psql.exe'],
        ['sqlcmd', 'C:\\Program Files\\SqlCmd\\sqlcmd.exe'],
        ['mysql', 'C:\\Program Files\\MySQL\\MySQL Server 8.4\\bin\\mysql.exe'],
      ]
    : [
        ['psql', '/usr/bin/psql'],
        ['sqlcmd', '/opt/mssql-tools18/bin/sqlcmd'],
        ['mysql', '/usr/bin/mysql'],
        ['sqlite3', '/usr/bin/sqlite3'],
      ];
  profiles.push(
    ...tools.map(([tool, program]): TerminalProfile => ({
      id: `tool:${tool}`,
      kind: 'tool',
      shell: tool,
      program,
      default: false,
    })),
  );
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

/**
 * Compte de SQL*Plus ou d'un outil connecté (`tool` : `sqlplus`, `psql`…), refusé comme par le
 * moteur (`check_connected`, outil de la base).
 */
export function demoSqlPlusLogin(
  connection: SavedConnection | undefined,
  id: string,
  confirmed: boolean,
  tool = 'sqlplus',
): DemoSqlPlus {
  if (!connection) throw { code: 'sessionNotFound', subject: id } satisfies EngineError;
  const expected =
    connection.provider === 'oracle' ? 'sqlplus' : PROVIDER_TOOLS[connection.provider];
  if (expected !== tool) throw { code: 'terminalProfile', subject: tool } satisfies EngineError;
  if (connection.readOnly)
    throw { code: 'terminalReadOnly', subject: connection.name } satisfies EngineError;
  if (connection.masking?.enabled)
    throw { code: 'terminalMasked', subject: connection.name } satisfies EngineError;
  if (isEncryptedFile(connection))
    throw { code: 'terminalEncrypted', subject: connection.name } satisfies EngineError;
  if (connection.environment === 'production' && !confirmed)
    throw { code: 'terminalConfirm', subject: connection.name } satisfies EngineError;
  if (tool !== 'sqlplus')
    return {
      user: connection.username.trim() || 'demo',
      schema: connection.schema ?? null,
      database:
        (connection.provider === 'sqlite' ? connection.file : connection.database)?.trim() || null,
    };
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
    // Un outil est toujours connecté ; SQL*Plus, au choix.
    if (found.kind === 'tool' && !options.connection)
      throw { code: 'terminalProfile', subject: profile } satisfies EngineError;
    // Script : SQL*Plus seulement (comme le moteur).
    if (options.script && found.id !== 'sqlplus')
      throw { code: 'terminalProfile', subject: profile } satisfies EngineError;
    const connection = options.connection ? await connectionLookup(options.connection) : undefined;
    const sqlplus: DemoSqlPlus =
      found.kind !== 'shell' && options.connection
        ? demoSqlPlusLogin(connection, options.connection, !!options.confirmed, found.shell)
        : { user: null };
    const shell =
      found.kind === 'tool' && connection
        ? toolName(found.shell, connection.provider)
        : found.shell;
    sqlplus.answered = () => setTimeout(() => onEvent({ kind: 'answered' }), 0);
    const { file, text } = options.script ?? {};
    sqlplus.script = file ? `@"${file}"` : (text ?? null);
    const id = ++next;
    const encoder = new TextEncoder();
    const entry = {
      closed: false,
      shell: new DemoShell(
        flavorOf(shell),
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
