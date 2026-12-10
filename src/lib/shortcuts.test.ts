import { describe, expect, it } from 'vitest';
import { translate, type Translate } from '../i18n';
import {
  codeMirrorKey,
  comboFromEvent,
  comboOf,
  conflicts,
  DEFAULT_KEYMAP,
  hasMod,
  KEYMAP_PROFILES,
  REBINDABLE,
  resolveCombo,
  sameCombo,
  setKeymap,
  shortcutText,
  type Keymap,
} from './shortcuts';

const fr: Translate = (key, params) => translate('fr', key, params);
const en: Translate = (key, params) => translate('en', key, params);

describe('raccourcis selon le système', () => {
  it('noms de touches traduits sous Windows et Linux', () => {
    expect(shortcutText('run', fr, false)).toBe('Ctrl+Entrée');
    expect(shortcutText('saveAs', fr, false)).toBe('Ctrl+Maj+S');
    expect(shortcutText('saveAs', en, false)).toBe('Ctrl+Shift+S');
    expect(shortcutText('runScript', fr, false)).toBe('F5');
    expect(shortcutText('complete', fr, false)).toBe('Ctrl+Espace');
    expect(shortcutText('open', en, false)).toBe('Ctrl+O');
  });

  it('symboles et variantes sans touche de fonction sur macOS', () => {
    expect(shortcutText('run', fr, true)).toBe('⌘↩');
    expect(shortcutText('saveAs', fr, true)).toBe('⇧⌘S');
    expect(shortcutText('runScript', fr, true)).toBe('⇧⌘↩');
    expect(shortcutText('explain', fr, true)).toBe('⌘E');
    expect(comboOf('analyze', true)).toEqual({ mod: true, shift: true, key: 'E' });
    // Contrôle reste Contrôle sur macOS (auto-complétion, changement d'onglet).
    expect(shortcutText('nextTab', fr, true)).toBe('⌃⇥');
  });

  it('touche « mod » : ⌘ sur macOS, Ctrl ailleurs', () => {
    expect(hasMod({ ctrlKey: true, metaKey: false }, false)).toBe(true);
    expect(hasMod({ ctrlKey: true, metaKey: false }, true)).toBe(false);
    expect(hasMod({ ctrlKey: false, metaKey: true }, true)).toBe(true);
  });
});

describe('profils de touches et touches personnelles', () => {
  it('profil, puis touche personnelle, sinon Datanuki', () => {
    const toad: Keymap = { profile: 'toad', custom: {} };
    expect(resolveCombo('run', false, toad)).toEqual({
      key: 'F9',
      mac: { mod: true, key: 'Enter' },
    });
    expect(resolveCombo('run', true, toad)).toEqual({ mod: true, key: 'Enter' });
    // Commande que le profil ne change pas : celle de Datanuki.
    expect(resolveCombo('save', false, toad)).toEqual({ mod: true, key: 'S' });
    const custom: Keymap = { profile: 'toad', custom: { run: { key: 'F8' } } };
    expect(resolveCombo('run', false, custom)).toEqual({ key: 'F8' });
    expect(resolveCombo('run', true, custom)).toEqual({ key: 'F8' });
  });

  it('le jeu en vigueur sert à l’affichage', () => {
    setKeymap({ profile: 'ssms', custom: {} });
    expect(shortcutText('explain', fr, false)).toBe('Ctrl+L');
    setKeymap(DEFAULT_KEYMAP);
    expect(shortcutText('explain', fr, false)).toBe('F10');
  });

  it('aucun profil ne donne la même touche à deux commandes', () => {
    for (const profile of KEYMAP_PROFILES)
      for (const mac of [false, true]) {
        const keymap: Keymap = { profile, custom: {} };
        for (const name of REBINDABLE) {
          const found = conflicts(resolveCombo(name, mac, keymap), keymap, mac, name);
          expect([profile, mac, name, found]).toEqual([profile, mac, name, []]);
        }
      }
  });

  it('conflit d’une touche personnelle', () => {
    const keymap: Keymap = { profile: 'datanuki', custom: { format: { mod: true, key: 'S' } } };
    expect(conflicts({ mod: true, key: 'S' }, keymap, false, 'format')).toEqual(['save']);
  });

  it('capture d’une touche et forme CodeMirror', () => {
    const event = { key: 'e', ctrlKey: true, metaKey: false, shiftKey: true, altKey: false };
    expect(comboFromEvent(event, false)).toEqual({ key: 'E', mod: true, shift: true });
    expect(comboFromEvent({ ...event, ctrlKey: false, metaKey: true }, true)).toEqual({
      key: 'E',
      mod: true,
      shift: true,
    });
    expect(comboFromEvent({ ...event, key: 'Shift' }, false)).toBeNull();
    expect(comboFromEvent({ ...event, key: ' ', shiftKey: false }, false)).toEqual({
      key: 'Space',
      mod: true,
    });
    expect(codeMirrorKey({ mod: true, shift: true, key: 'E' })).toBe('Mod-Shift-e');
    expect(codeMirrorKey({ alt: true, key: 'F12' })).toBe('Alt-F12');
    expect(codeMirrorKey({ ctrl: true, key: 'Space' })).toBe('Ctrl-Space');
    expect(sameCombo({ key: 'e', mod: true }, { key: 'E', mod: true })).toBe(true);
  });
});
