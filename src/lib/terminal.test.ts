import { describe, expect, it } from 'vitest';
import { inTerminal, terminalAppKey, terminalLabels, terminalLetsThrough } from './terminal';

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
