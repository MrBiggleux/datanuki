import { describe, expect, it } from 'vitest';
import { demoProfiles, DemoShell, demoSqlPlusLogin, type DemoSqlPlus } from './demoTerminal';
import type { SavedConnection } from '../types';

const typed = (text: string) => new TextEncoder().encode(text);
/** Séquences de couleur retirées (CSI … lettre). */
const CSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*[A-Za-z]`, 'g');

function shell(flavor: ConstructorParameters<typeof DemoShell>[0] = 'unix', sqlplus?: DemoSqlPlus) {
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

  it('script de départ : commandes, instructions, bloc PL/SQL, instruction inachevée', () => {
    const { s, out, exited } = shell('sqlplus', {
      user: 'HR',
      script: [
        '-- déploiement',
        'set echo off',
        'prompt Version :',
        'select user',
        '  from dual;',
        'begin',
        '  null;',
        'end;',
        '/',
        'commit;',
        '@@suite.sql',
        'select 1 from dual',
      ].join('\n'),
    });
    s.start();
    const text = out();
    expect(text).toContain('Version :\r\n\r\nUSER\r\n----\r\nHR');
    expect(text).toContain('PL/SQL procedure successfully completed.');
    expect(text).toContain('Commit complete.');
    expect(text).toContain('SP2-0310: unable to open file "suite.sql"');
    // Sans `;` ni `/` à la fin : pas exécutée, comme par SQL*Plus.
    expect(text).not.toContain('\r\n1\r\n');
    expect(text.endsWith('SQL> ')).toBe(true);
    expect(exited()).toBeNull();
  });

  it('script de départ : SET ECHO ON, EXIT met fin à SQL*Plus', () => {
    const { s, out, exited } = shell('sqlplus', {
      user: 'HR',
      script: 'set echo on\nshow user\nexit\nshow user\n',
    });
    s.start();
    expect(out()).toContain('SQL> show user\r\nUSER is "HR"');
    expect(out().match(/USER is/g)).toHaveLength(1);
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
      'tool:psql',
      'tool:sqlcmd',
      'tool:mysql',
      'sqlplus',
    ]);
    const unix = demoProfiles(false);
    expect(unix[0]).toMatchObject({ id: 'shell:bash', default: true });
    expect(unix.filter((p) => p.default)).toHaveLength(1);
  });
});

describe('outils des bases de la démo', () => {
  it('psql : invite de la base, utilisateur et search_path', () => {
    const { s, out, exited } = shell('psql', { user: 'app', database: 'ventes', schema: 'stock' });
    s.start();
    expect(out()).toContain('ventes=> ');
    s.input(typed('select current_user;\rshow search_path;\r\\q\r'));
    expect(out()).toContain(' current_user\r\n--------------\r\n app');
    expect(out()).toContain('"stock", public');
    expect(exited()).toBe(0);
  });

  it('sqlcmd : lot exécuté par GO', () => {
    const { s, out } = shell('sqlcmd', { user: 'sa', database: 'Compta' });
    s.start();
    s.input(typed('select db_name()\r'));
    expect(out()).toContain('2> ');
    s.input(typed('go\r'));
    expect(out()).toContain('Compta\r\n\r\n(1 rows affected)');
  });

  it('mariadb : invite du mot de passe répondue, tableau, Bye', () => {
    let answered = 0;
    const { s, out, exited } = shell('mariadb', {
      user: 'app',
      database: 'shop',
      answered: () => answered++,
    });
    s.start();
    expect(answered).toBe(1);
    expect(out()).toContain('MariaDB [shop]> ');
    s.input(typed('select current_user();\rexit\r'));
    expect(out()).toContain('| app@%          |');
    expect(out()).toContain('Bye');
    expect(exited()).toBe(0);
  });

  it('sqlite3 : fichier de la base, .quit', () => {
    const { s, out, exited } = shell('sqlite3', { user: null, database: '/data/ventes.db' });
    s.start();
    s.input(typed('.databases\r.quit\r'));
    expect(out()).toContain('main: /data/ventes.db r/w');
    expect(exited()).toBe(0);
  });

  it('outil de la base, refusé comme par le moteur', () => {
    const pg = {
      id: 'p',
      name: 'Ventes',
      provider: 'postgres',
      username: 'app',
      database: 'ventes',
      readOnly: false,
      schema: null,
    } as unknown as SavedConnection;
    expect(demoSqlPlusLogin(pg, 'p', false, 'psql')).toEqual({
      user: 'app',
      schema: null,
      database: 'ventes',
    });
    expect(() => demoSqlPlusLogin(pg, 'p', false, 'sqlcmd')).toThrow();
    expect(() => demoSqlPlusLogin({ ...pg, readOnly: true }, 'p', false, 'psql')).toThrow();
    const profiles = demoProfiles(false).filter((p) => p.kind === 'tool');
    expect(profiles.map((p) => p.id)).toEqual([
      'tool:psql',
      'tool:sqlcmd',
      'tool:mysql',
      'tool:sqlite3',
    ]);
  });
});
