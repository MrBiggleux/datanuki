import { describe, expect, it } from 'vitest';
import {
  demoCompiledUnits,
  demoCreate,
  demoErrors,
  demoPart,
  demoParts,
  demoUnits,
} from './demoCompile';
import type { DemoObject } from './demoData';

const SPEC = 'CREATE OR REPLACE PACKAGE p AS\n  PROCEDURE a;\nEND p;';
const BODY = `CREATE OR REPLACE PACKAGE BODY p AS
  PROCEDURE a IS
    n NUMBER;
  BEGIN
    SELECT COUNT(*) INTO n FROM payroll_rules;
  END a;
END p;`;
const pack = (source: string): DemoObject => ({ schema: 'HR', name: 'P', kind: 'package', source });

describe('compilation simulée de la démonstration', () => {
  it('sépare la spécification et le corps', () => {
    const source = `${SPEC}\n/\n\n${BODY}\n/\n`;
    expect(demoUnits(source).map((u) => u.objectType)).toEqual(['PACKAGE', 'PACKAGE BODY']);
    expect(demoPart(source, 'spec')).toBe(`${SPEC}\n/\n`);
    expect(demoPart(source, 'body')).toBe(`${BODY}\n/\n`);
    expect(demoPart(`${SPEC}\n/\n`, 'body')).toBeNull();
  });

  it('situe les erreurs comme ALL_ERRORS', () => {
    expect(demoErrors(BODY)).toEqual([
      { line: 5, position: 5, text: 'PL/SQL: SQL Statement ignored' },
      expect.objectContaining({ line: 5, position: 33 }),
    ]);
    expect(demoErrors(SPEC)).toEqual([]);
  });

  it('signale chaque partie, et aucune sans corps', () => {
    const units = demoCompiledUnits(pack(`${SPEC}\n/\n${BODY}\n/\n`), ['PACKAGE']);
    expect(demoParts(units)).toEqual([
      { part: 'spec', invalid: true },
      { part: 'body', invalid: true },
    ]);
    expect(demoParts(demoCompiledUnits(pack(`${SPEC}\n/\n`), []))).toBeUndefined();
  });

  it('remplace le code de l’unité exécutée', () => {
    const object = pack(`${SPEC}\n/\n${BODY}\n/\n`);
    const fixed = BODY.replace('payroll_rules', 'employees');
    expect(demoCreate([object], fixed)).toMatchObject({ objectType: 'PACKAGE BODY', errors: [] });
    expect(demoPart(object.source, 'body')).toBe(`${fixed}\n/\n`);
    expect(demoPart(object.source, 'spec')).toBe(`${SPEC}\n/\n`);
    expect(demoCreate([object], 'CREATE PACKAGE inconnu AS END;')).toBeNull();
  });
});
