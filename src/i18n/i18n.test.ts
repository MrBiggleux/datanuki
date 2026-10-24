import { describe, expect, it } from 'vitest';
import { LANGUAGES, translate } from './index';
import { fr } from './locales/fr';

/** Toutes les clés d'un objet de traductions (feuilles : textes et pluriels). */
function keys(node: unknown, prefix = ''): string[] {
  if (typeof node === 'string') return [prefix];
  const record = node as Record<string, unknown>;
  if ('one' in record && 'other' in record) return [prefix];
  return Object.entries(record).flatMap(([k, v]) => keys(v, prefix ? `${prefix}.${k}` : k));
}

describe('i18n', () => {
  it('chaque langue fournit toutes les clés du français', () => {
    const reference = keys(fr).sort();
    for (const language of LANGUAGES) {
      expect(keys(language.messages).sort(), language.code).toEqual(reference);
    }
  });

  it('chaque langue garde les mêmes variables {nom}', () => {
    const vars = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort().join(',');
    const leaf = (messages: unknown, key: string) =>
      key.split('.').reduce<unknown>((n, k) => (n as Record<string, unknown>)[k], messages);
    for (const key of keys(fr)) {
      const ref = leaf(fr, key);
      const refText = typeof ref === 'string' ? ref : (ref as { other: string }).other;
      for (const language of LANGUAGES) {
        const value = leaf(language.messages, key);
        const text = typeof value === 'string' ? value : (value as { other: string }).other;
        expect(vars(text), `${language.code} : ${key}`).toBe(vars(refText));
      }
    }
  });

  it('pluriels selon la langue (few en serbe)', () => {
    expect(translate('fr', 'common.rows', { count: 1 })).toBe('1 ligne');
    expect(translate('fr', 'common.rows', { count: 3 })).toBe('3 lignes');
    expect(translate('en', 'common.rows', { count: 1 })).toBe('1 row');
    expect(translate('sr', 'common.rows', { count: 1 })).toBe('1 red');
    expect(translate('sr', 'common.rows', { count: 3 })).toBe('3 reda');
    expect(translate('sr', 'common.rows', { count: 7 })).toBe('7 redova');
    expect(translate('sr', 'common.rows', { count: 21 })).toBe('21 red');
  });

  it('variables et nombres localisés', () => {
    expect(translate('fr', 'common.copied', { what: 'SQL' })).toBe('SQL copié');
    expect(translate('en', 'common.rows', { count: 1200 })).toBe('1,200 rows');
  });
});
