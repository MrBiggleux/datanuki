import { describe, expect, it } from 'vitest';
import { demoProfiles, DemoShell, demoSqlPlusLogin, type DemoSqlPlus } from './demoTerminal';
import type { SavedConnection } from '../types';

const typed = (text: string) => new TextEncoder().encode(text);
/** Séquences de couleur retirées (CSI … lettre). */
const CSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*[A-Za-z]`, 'g');

function shell(flavor: 'unix' | 'powershell' | 'cmd' | 'sqlplus' = 'unix', sqlplus?: DemoSqlPlus) {
  let out = '';
  let exited: number | null = null;
  const s = new DemoShell(
    flavor,
    (text) => (out += text),
    (code) => (exited = code),
    () => new Date(2026, 11, 17, 9, 30),
    sqlplus,
  );
  return {
    s,
    out: () => out.replace(CSI, ''),
    exited: () => exited,
  };
}

describe('DemoShell', () => {
  it('invite, écho de la saisie, commande et nouvelle invite', () => {
    const { s, out } = shell();
    s.start();
    s.input(typed('echo bonjour é\r'));
    expect(out()).toContain('demo@datanuki:~$ echo bonjour é\r\nbonjour é\r\ndemo@datanuki:~$ ');
  });

  it('effacement, Ctrl+C, flèches ignorées, commande inconnue', () => {
    const { s, out } = shell();
    s.input(typed('lx\x7fs\x1b[A\r'));
    expect(out()).toContain('rapport-ventes.sql');
    s.input(typed('abc\x03'));
    expect(out()).toContain('abc^C');
    s.input(typed('foo\r'));
    expect(out()).toContain('bash: foo: command not found');
  });

  it('invites de PowerShell et de cmd, exit', () => {
    const ps = shell('powershell');
    ps.s.start();
    expect(ps.out()).toContain('PS C:\\Users\\demo> ');
    const cmd = shell('cmd');
    cmd.s.input(typed('pwd\rexit 2\r'));
    expect(cmd.out()).toContain('C:\\Users\\demo');
    expect(cmd.exited()).toBe(2);
  });

  it('caractère coupé entre deux morceaux', () => {
    const { s, out } = shell();
    const bytes = typed('é');
    s.input(bytes.slice(0, 1));
    s.input(bytes.slice(1));
    expect(out()).toBe('é');
  });
});

describe('SQL*Plus de la démo', () => {
  it('connecté : invite du mot de passe répondue, schéma, SHOW USER, DUAL, EXIT', () => {
    let answered = 0;
    const { s, out, exited } = shell('sqlplus', {
      user: 'HR',
      schema: 'app',
      answered: () => answered++,
    });
    s.start();
    expect(answered).toBe(1);
    expect(out()).toContain('Enter password: \r\nConnected to:');
    expect(out()).toContain('Session altered.');
    s.input(typed('show user\rselect sysdate from dual;\r'));
    expect(out()).toContain('USER is "HR"');
    expect(out()).toContain('SYSDATE\r\n---------\r\n17-DEC-26');
    s.input(typed('foo\rexit\r'));
    expect(out()).toContain('SP2-0042: unknown command "foo"');
    expect(out()).toContain('Disconnected from Oracle Database 19c');
    expect(exited()).toBe(0);
  });

  it('sans connexion : CONNECT, puis requête', () => {
    const { s, out } = shell('sqlplus');
    s.start();
    expect(out()).not.toContain('Enter password');
    s.input(typed('select user from dual\rconn scott@ORCL\rselect user from dual\r'));
    expect(out()).toContain('SP2-0640: Not connected');
    expect(out()).toContain('Connected.');
    expect(out()).toContain('USER\r\n-----\r\nSCOTT');
  });

  it('refus comme le moteur : lecture seule, masquage, production sans confirmation', () => {
    const base = {
      id: 'c1',
      name: 'RH',
      provider: 'oracle',
      username: 'hr',
    } as SavedConnection;
    expect(demoSqlPlusLogin(base, 'c1', false)).toEqual({ user: 'HR', schema: null });
    expect(demoSqlPlusLogin({ ...base, username: 'sys as sysdba' }, 'c1', false).user).toBe('SYS');
    const code = (c: SavedConnection | undefined, confirmed = false) => {
      try {
        demoSqlPlusLogin(c, 'c1', confirmed);
        return null;
      } catch (e) {
        return (e as { code: string }).code;
      }
    };
    expect(code({ ...base, readOnly: true })).toBe('terminalReadOnly');
    expect(code({ ...base, masking: { enabled: true, auto: true } })).toBe('terminalMasked');
    expect(code({ ...base, environment: 'production' })).toBe('terminalConfirm');
    expect(code({ ...base, environment: 'production' }, true)).toBeNull();
    expect(code({ ...base, provider: 'postgres' })).toBe('terminalProfile');
    expect(code(undefined)).toBe('sessionNotFound');
  });
});

describe('demoProfiles', () => {
  it('profils du système, le premier par défaut, puis SQL*Plus', () => {
    expect(demoProfiles(true).map((p) => p.id)).toEqual([
      'shell:pwsh',
      'shell:powershell',
      'shell:cmd',
      'sqlplus',
    ]);
    const unix = demoProfiles(false);
    expect(unix[0]).toMatchObject({ id: 'shell:bash', default: true });
    expect(unix.filter((p) => p.default)).toHaveLength(1);
  });
});
