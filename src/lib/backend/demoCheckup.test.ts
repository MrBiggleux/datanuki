import { describe, expect, it } from 'vitest';
import { applicable, fixStatements } from '../checkup/fixes';
import { checkSql, rowObjects, type CheckContext, type Finding } from '../checkup/model';
import { QUERY_CHECKS } from '../checkup/queries';
import type { Provider } from '../types';
import { demoCheckup, demoCheckupFix } from './demoCheckup';

const ctx = (provider: Provider): CheckContext => ({
  provider,
  schema: provider === 'oracle' ? 'HR' : 'app',
  version: 16,
  locale: 'en-US',
  diagnosticsPack: false,
});

/** Constats de la démonstration pour une base, d'après ses réponses. */
function findings(provider: Provider): Finding[] {
  return QUERY_CHECKS.filter((c) => c.providers.includes(provider)).flatMap((c) => {
    const answer = demoCheckup(provider, checkSql(c, ctx(provider)));
    if (!answer || 'denied' in answer) return [];
    try {
      return c.evaluate(rowObjects(answer.columns, answer.rows), ctx(provider));
    } catch {
      return []; // « non vérifié » (vue vide d'une base enfichable…)
    }
  });
}

describe('démonstration : corrections du bilan de santé', () => {
  it.each(['postgres', 'sql-server', 'oracle'] as const)(
    '%s : chaque correction applicable est reconnue, le contrôle relancé ne la signale plus',
    (provider) => {
      const fixes = applicable(findings(provider));
      expect(fixes.length).toBeGreaterThan(0);
      for (const sql of fixStatements(provider, fixes))
        expect(demoCheckupFix(provider, sql), sql).toBe(true);
      expect(applicable(findings(provider))).toEqual([]);
    },
  );

  it('une autre instruction n’est pas une correction', () => {
    expect(demoCheckupFix('postgres', 'SELECT 1')).toBe(false);
    expect(demoCheckupFix('oracle', 'ALTER TABLE t ADD c NUMBER')).toBe(false);
  });
});
