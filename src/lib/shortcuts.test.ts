import { describe, expect, it } from 'vitest';
import { translate, type Translate } from '../i18n';
import { comboOf, hasMod, shortcutText } from './shortcuts';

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
