import { describe, expect, it } from 'vitest';
import { errorLine, invalidKey, recompileAll } from './invalidObjects';
import type { InvalidObject } from './types';

const invalid = (name: string, objectType = 'VIEW'): InvalidObject => ({
  object: { schema: 'HR', name, kind: 'view', invalid: true },
  objectType,
  errors: [],
});

describe('recompilation des objets invalides', () => {
  it('passes successives tant qu’une passe en répare', async () => {
    // B ne compile qu'une fois A valide ; C ne compile jamais.
    const valid = new Set<string>();
    const report = await recompileAll([invalid('B'), invalid('A'), invalid('C')], async (o) => {
      const ok = o.object.name === 'A' || (o.object.name === 'B' && valid.has('A'));
      if (ok) valid.add(o.object.name);
      return { valid: ok, errors: ok ? [] : [{ line: 1, position: 7, text: 'ORA-00942' }] };
    });
    expect(report.fixed.map((o) => o.object.name)).toEqual(['A', 'B']);
    expect(report.remaining.map((o) => o.object.name)).toEqual(['C']);
    expect(report.remaining[0].errors[0].text).toBe('ORA-00942');
    expect(report.passes).toBe(3);
  });

  it('erreur du moteur gardée comme une erreur de compilation ; arrêt sans progrès', async () => {
    const report = await recompileAll([invalid('X')], () =>
      Promise.reject({ code: 'sql', detail: 'ORA-01031: insufficient privileges' }),
    );
    expect(report.passes).toBe(1);
    expect(report.remaining[0].errors[0].text).toBe('ORA-01031: insufficient privileges');
  });

  it('clé et lignes d’erreur', () => {
    expect(invalidKey(invalid('PKG', 'PACKAGE BODY'))).toBe('HR.PKG|PACKAGE BODY');
    expect(errorLine({ line: 12, position: 5, text: 'PLS-00201' })).toBe('12/5 PLS-00201');
    expect(errorLine({ line: 0, position: 0, text: 'ORA-01031' })).toBe('ORA-01031');
  });
});
