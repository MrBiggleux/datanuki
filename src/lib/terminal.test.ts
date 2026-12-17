import { describe, expect, it } from 'vitest';
import {
  inTerminal,
  sqlplusRefusal,
  terminalAppKey,
  terminalChoices,
  terminalLabels,
  terminalLetsThrough,
} from './terminal';
import type { TerminalProfile } from './types';

const key = (
  k: string,
  mods: Partial<Record<'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey', boolean>> = {},
) => ({
  key: k,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  metaKey: false,
  ...mods,
});

describe('terminalLabels', () => {
  it('numérote un interpréteur ouvert plusieurs fois, préfère le titre du programme', () => {
    const name = (shell: string) => (shell === 'pwsh' ? 'PowerShell 7' : shell);
    expect(
      terminalLabels(
        [
          { shell: 'pwsh', title: null },
          { shell: 'bash', title: null },
          { shell: 'pwsh', title: '' },
          { shell: 'bash', title: ' vim notes.md ' },
        ],
        name,
      ),
    ).toEqual(['PowerShell 7', 'bash', 'PowerShell 7 (2)', 'vim notes.md']);
  });

  it('SQL*Plus : nom de la connexion, numéroté par connexion', () => {
    const name = (shell: string) => (shell === 'sqlplus' ? 'SQL*Plus' : shell);
    expect(
      terminalLabels(
        [
          { shell: 'sqlplus', connectionName: 'RH', title: null },
          { shell: 'sqlplus', title: null },
          { shell: 'sqlplus', connectionName: 'RH', title: null },
          { shell: 'sqlplus', connectionName: 'Compta', title: null },
        ],
        name,
      ),
    ).toEqual(['SQL*Plus · RH', 'SQL*Plus', 'SQL*Plus · RH (2)', 'SQL*Plus · Compta']);
  });
});

const profile = (id: string, kind: 'shell' | 'sqlplus', isDefault = false): TerminalProfile => ({
  id,
  kind,
  shell: kind === 'sqlplus' ? 'sqlplus' : id.replace('shell:', ''),
  program: `/bin/${id}`,
  default: isDefault,
});

const oracle = {
  id: 'c1',
  name: 'RH',
  provider: 'oracle' as const,
  readOnly: false,
  masking: null,
  environment: null,
};

describe('terminalChoices', () => {
  const shells = [profile('shell:bash', 'shell', true), profile('shell:zsh', 'shell')];
  const sqlplus = profile('sqlplus', 'sqlplus');

  it('interpréteurs, puis SQL*Plus connecté (Oracle) et sans connexion', () => {
    const info = { profiles: [...shells, sqlplus], maskForced: false };
    const choices = terminalChoices(info, oracle);
    expect(choices.map((c) => [c.profile.id, c.connection?.id ?? null, c.refusal])).toEqual([
      ['shell:bash', null, null],
      ['shell:zsh', null, null],
      ['sqlplus', 'c1', null],
      ['sqlplus', null, null],
    ]);
    // Autre base, ou sans connexion : SQL*Plus générique seulement.
    expect(terminalChoices(info, { ...oracle, provider: 'postgres' }).length).toBe(3);
    expect(terminalChoices(info, null).length).toBe(3);
  });

  it('sans SQL*Plus installé : les interpréteurs seulement', () => {
    expect(terminalChoices({ profiles: shells, maskForced: false }, oracle).length).toBe(2);
  });

  it('refus : lecture seule, masquage de la connexion ou du poste', () => {
    expect(sqlplusRefusal(oracle, false)).toBeNull();
    expect(sqlplusRefusal({ ...oracle, readOnly: true }, false)).toBe('readOnly');
    expect(sqlplusRefusal({ ...oracle, masking: { enabled: true, auto: true } }, false)).toBe(
      'masked',
    );
    expect(
      sqlplusRefusal({ ...oracle, masking: { enabled: false, auto: true } }, false),
    ).toBeNull();
    expect(sqlplusRefusal(oracle, true)).toBe('masked');
    const info = { profiles: [sqlplus], maskForced: true };
    expect(terminalChoices(info, oracle)[0]!.refusal).toBe('masked');
  });
});

describe('touches dans un terminal', () => {
  it('Ctrl seul appartient au programme (Windows, Linux)', () => {
    expect(terminalLetsThrough(key('w', { ctrlKey: true }), false)).toBe(false);
    expect(terminalLetsThrough(key('r', { ctrlKey: true }), false)).toBe(false);
    expect(terminalLetsThrough(key('P', { ctrlKey: true, shiftKey: true }), false)).toBe(true);
    expect(terminalLetsThrough(key('t', { ctrlKey: true, altKey: true }), false)).toBe(true);
    expect(terminalLetsThrough(key('Tab', { ctrlKey: true }), false)).toBe(true);
    expect(terminalLetsThrough(key('F1'), false)).toBe(true);
    expect(terminalLetsThrough(key('F5'), false)).toBe(false);
  });

  it('macOS : ⌘ à l’application, Contrôle au programme', () => {
    expect(terminalLetsThrough(key('w', { metaKey: true }), true)).toBe(true);
    expect(terminalLetsThrough(key('c', { ctrlKey: true }), true)).toBe(false);
  });

  it('seuls les raccourcis de l’application sont retenus', () => {
    // Palette (Ctrl+Maj+P) et terminal (Ctrl+Alt+T) : à l'application.
    expect(terminalAppKey(key('P', { ctrlKey: true, shiftKey: true }), false)).toBe(true);
    expect(terminalAppKey(key('t', { ctrlKey: true, altKey: true }), false)).toBe(true);
    // Ctrl+Maj+C (copier) n'est pas un raccourci global : au terminal.
    expect(terminalAppKey(key('C', { ctrlKey: true, shiftKey: true }), false)).toBe(false);
    expect(terminalAppKey(key('w', { ctrlKey: true }), false)).toBe(false);
    expect(terminalAppKey(key('w', { metaKey: true }), true)).toBe(true);
    expect(terminalAppKey(key('2', { metaKey: true }), true)).toBe(true);
    expect(terminalAppKey(key('t', { metaKey: true, ctrlKey: true }), true)).toBe(true);
  });

  it('élément dans un terminal', () => {
    expect(inTerminal(null)).toBe(false);
    const inside = { closest: (s: string) => (s === '.bl-terminal' ? {} : null) };
    expect(inTerminal(inside as unknown as EventTarget)).toBe(true);
    expect(inTerminal({ closest: () => null } as unknown as EventTarget)).toBe(false);
  });
});
