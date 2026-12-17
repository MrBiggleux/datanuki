import { describe, expect, it } from 'vitest';
import { demoProfiles, DemoShell } from './demoTerminal';

const typed = (text: string) => new TextEncoder().encode(text);
/** Séquences de couleur retirées (CSI … lettre). */
const CSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*[A-Za-z]`, 'g');

function shell(flavor: 'unix' | 'powershell' | 'cmd' = 'unix') {
  let out = '';
  let exited: number | null = null;
  const s = new DemoShell(
    flavor,
    (text) => (out += text),
    (code) => (exited = code),
    () => new Date(2026, 11, 17, 9, 30),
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

describe('demoProfiles', () => {
  it('profils du système, le premier par défaut', () => {
    expect(demoProfiles(true).map((p) => p.id)).toEqual([
      'shell:pwsh',
      'shell:powershell',
      'shell:cmd',
    ]);
    const unix = demoProfiles(false);
    expect(unix[0]).toMatchObject({ id: 'shell:bash', default: true });
    expect(unix.filter((p) => p.default)).toHaveLength(1);
  });
});
