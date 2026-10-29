import { describe, expect, it } from 'vitest';
import {
  compilePattern,
  compilePatterns,
  constantPackageKeys,
  invalidPatterns,
  isConstantPackage,
  matchesPackage,
  toggledChoices,
} from './constantPatterns';

describe('motifs des packages de constantes', () => {
  it('jokers, casse ignorée', () => {
    const [re] = compilePatterns(['*CONSTANTS']);
    expect(re.test('APP_CONSTANTS')).toBe(true);
    expect(re.test('app_constants')).toBe(true);
    expect(re.test('CONSTANTS')).toBe(true);
    expect(re.test('APP_CONSTANTS_OLD')).toBe(false);
    expect(compilePattern('PKG_?_CST')!.test('PKG_A_CST')).toBe(true);
    expect(compilePattern('PKG_?_CST')!.test('PKG_AB_CST')).toBe(false);
    // Le point et les autres caractères spéciaux sont pris tels quels.
    expect(compilePattern('A$B')!.test('A$B')).toBe(true);
  });

  it('expressions régulières entre barres obliques ; invalides signalées', () => {
    expect(compilePattern('/^K_.+$/')!.test('k_codes')).toBe(true);
    expect(compilePattern('/CST$/g')!.flags).not.toContain('g');
    expect(compilePattern('/(/')).toBeNull();
    expect(compilePattern('  ')).toBeNull();
    expect(invalidPatterns(['*CONSTANTS', '/(/', ''])).toEqual(['/(/']);
  });

  it('motif à point : schéma compris', () => {
    const patterns = compilePatterns(['APP.*CONSTANTS']);
    expect(matchesPackage(patterns, 'APP', 'CASE_CONSTANTS')).toBe(true);
    expect(matchesPackage(patterns, 'HR', 'CASE_CONSTANTS')).toBe(false);
    expect(matchesPackage(compilePatterns(['*CONSTANTS']), 'HR', 'CASE_CONSTANTS')).toBe(true);
  });

  it('marqués, reconnus et démarqués', () => {
    const patterns = compilePatterns(['*CONSTANTS']);
    const choices = { flagged: ['APP.CODES'], excluded: ['APP.OLD_CONSTANTS'] };
    expect(isConstantPackage(choices, patterns, 'APP', 'CODES')).toBe(true);
    expect(isConstantPackage(choices, patterns, 'APP', 'CASE_CONSTANTS')).toBe(true);
    expect(isConstantPackage(choices, patterns, 'APP', 'OLD_CONSTANTS')).toBe(false);
    expect(isConstantPackage(choices, patterns, 'APP', 'UTILS')).toBe(false);
    expect(
      constantPackageKeys(choices, patterns, [
        { schema: 'APP', name: 'CASE_CONSTANTS' },
        { schema: 'APP', name: 'OLD_CONSTANTS' },
        { schema: 'APP', name: 'UTILS' },
      ]),
    ).toEqual(['APP.CASE_CONSTANTS', 'APP.CODES']);
  });

  it('bascule : exclusion pour un package reconnu, marquage sinon', () => {
    const patterns = compilePatterns(['*CONSTANTS']);
    const none = { flagged: [], excluded: [] };
    const off = toggledChoices(none, patterns, 'APP', 'CASE_CONSTANTS');
    expect(off).toEqual({ flagged: [], excluded: ['APP.CASE_CONSTANTS'], on: false });
    expect(toggledChoices(off, patterns, 'APP', 'CASE_CONSTANTS')).toEqual({
      flagged: [],
      excluded: [],
      on: true,
    });
    const manual = toggledChoices(none, patterns, 'APP', 'CODES');
    expect(manual).toEqual({ flagged: ['APP.CODES'], excluded: [], on: true });
    expect(toggledChoices(manual, patterns, 'APP', 'CODES').flagged).toEqual([]);
  });
});
