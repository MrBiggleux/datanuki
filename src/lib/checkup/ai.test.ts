import { describe, expect, it } from 'vitest';
import { findingBrief, summaryBrief, withoutData } from './ai';
import { compareCheckups } from './history';
import type { CheckContext, CheckResult, Finding } from './model';
import { QUERY_CHECKS } from './queries';
import { CHECK_SAMPLES } from './samples';

const ctx = (provider: CheckContext['provider']): CheckContext => ({
  provider,
  schema: 'app',
  version: 16,
  locale: 'en-US',
  diagnosticsPack: false,
});

/** Résultat d'un contrôle sur ses lignes d'exemple. */
function result(id: string, rows = CHECK_SAMPLES[id]): CheckResult {
  const check = QUERY_CHECKS.find((c) => c.id === id)!;
  const findings = check.evaluate(rows, ctx(check.providers[0]));
  return {
    id: check.id,
    category: check.category,
    status: findings.length ? 'findings' : 'passed',
    findings,
  };
}

describe('bilan de santé et IA : rien qui porte des données', () => {
  it('requête coûteuse : littéraux de l’extrait et du script remplacés', () => {
    const [top] = result('mssqlTopSql').findings;
    expect(top.params.excerpt).toContain("'%x%'");
    const safe = withoutData(top, 'tsql');
    expect(safe.params.excerpt).toBe('SELECT COUNT(*) FROM orders WHERE note LIKE ?');
    // Le script ne reprend que la forme de la requête (query_hash) : gardé.
    expect(safe.script).toBe(top.script);

    const oracle: Finding = {
      ...result('oraTopSql').findings[0],
      params: { excerpt: "SELECT * FROM emp WHERE ename = 'KING' AND sal > 5000" },
    };
    expect(withoutData(oracle, 'plsql').params.excerpt).toBe(
      'SELECT * FROM emp WHERE ename = ? AND sal > ?',
    );
    const pg: Finding = { ...result('pgTopSql').findings[0], script: "EXPLAIN\nSELECT 'a', 1;" };
    expect(withoutData(pg, 'postgres').script).toBe('EXPLAIN\nSELECT ?, ?;');
  });

  it('autres contrôles : paramètres et scripts inchangés (noms, réglages, mesures)', () => {
    const [option] = result('mssqlSettings').findings.filter((f) => f.script);
    expect(withoutData(option, 'tsql')).toEqual(option);
  });

  it('constat à expliquer : contrôle, raison, gravité, emplacement, correction', () => {
    const [dead] = result('pgDeadTuples').findings;
    const brief = findingBrief(dead, 'storage', 'postgres');
    expect(brief).toMatch(/^Check: .+ \(category: Storage\)\nWhy it matters: /);
    expect(brief).toContain('Severity: ');
    expect(brief).toContain('Where: schema `app`, table `audit_log`');
    expect(brief).toContain('Finding: ');
    expect(brief).toContain('Datanuki can apply it after a confirmation');
    expect(brief.endsWith('VACUUM (ANALYZE) app.audit_log;')).toBe(true);

    const [sa] = result('mssqlSaLogin').findings;
    expect(findingBrief(sa, 'security', 'tsql')).toContain('a script for the user to review');
    const [archive] = result('oraArchiveLog').findings;
    expect(findingBrief(archive, 'backup', 'plsql')).toContain('No fix script is proposed');
  });

  it('résumé : plus graves d’abord, ignorés comptés, non vérifiés et en échec, borné', () => {
    const results: CheckResult[] = [
      result('pgDeadTuples'),
      result('pgSettings'),
      result('pgReplicationSlots', []),
      {
        id: 'pgHbaTrust',
        category: 'security',
        status: 'unavailable',
        findings: [],
        error: 'permission denied',
      },
      { id: 'pgTopSql', category: 'performance', status: 'failed', findings: [], error: 'boom' },
    ];
    const ignored = (f: Finding) => f.variant === 'sharedBuffersDefault';
    const brief = summaryBrief(results, ignored, 'postgres');
    const lines = brief.split('\n');
    expect(lines[0]).toBe('Findings (5, most severe first):');
    expect(lines[1]).toMatch(/^- \[critical\] /);
    expect(brief.indexOf('[critical]')).toBeLessThan(brief.indexOf('[warning]'));
    expect(brief).toContain(
      '  Fix (can be applied from Datanuki): ALTER SYSTEM SET autovacuum = on;',
    );
    expect(brief).toContain('Findings set aside by the user (not listed): 1.');
    expect(brief).toMatch(/Checks without findings: [^\n]+\./);
    expect(brief).toContain('Checks not run:\n- ');
    expect(brief).toContain('permission denied');
    expect(brief).toMatch(/Checks that failed: [^\n]+\./);

    const short = summaryBrief(results, ignored, 'postgres', { max: 2 });
    expect(short).toContain('- … and 3 more, less severe findings.');
    expect(summaryBrief([result('pgReplicationSlots', [])], () => false, 'postgres')).toContain(
      'Findings (0, most severe first):\n- none',
    );
  });
  it('résumé comparé au bilan précédent : nouveaux et aggravés marqués, résolus cités', () => {
    const now = result('pgSettings');
    const [first, second] = now.findings;
    const before: CheckResult = {
      ...now,
      findings: [
        { ...first, object: 'disparu' },
        { ...second, severity: 'info' },
        ...now.findings.slice(2),
      ],
    };
    const brief = summaryBrief([now], () => false, 'postgres', {
      since: {
        date: '2026-12-10T13:14:00.000Z',
        diff: compareCheckups([before], [now]),
      },
    });
    expect(brief).toContain('[new since the previous health check]');
    expect(brief).toContain('[worse since the previous health check: was info]');
    expect(brief).toContain(
      'Compared with the previous health check (2026-12-10T13:14:00.000Z): 1 new, 1 resolved, 1 worse, 0 better.',
    );
    expect(brief).toMatch(/\n- resolved: [^\n]+/);
  });
});
