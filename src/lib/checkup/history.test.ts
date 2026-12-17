import { describe, expect, it } from 'vitest';
import { translate, type Translate } from '../../i18n';
import { checkupMarkdown, sinceText } from './report';
import {
  compareCheckups,
  findingMarks,
  previousSnapshots,
  readSnapshot,
  snapshotResults,
  unchanged,
  type SnapshotResult,
} from './history';
import { findingKey, type CheckResult, type Finding } from './model';
import type { SavedCheckupSnapshot } from '../types';

const finding = (over: Partial<Finding> & Pick<Finding, 'check'>): Finding => ({
  variant: 'default',
  severity: 'warning',
  schema: 'app',
  params: {},
  ...over,
});

const backups = (days: string, severity: Finding['severity'] = 'warning') =>
  finding({
    check: 'mssqlBackups',
    variant: 'old',
    severity,
    object: 'Ventes',
    params: { database: 'Ventes', days },
  });
const fk = (table: string) =>
  finding({
    check: 'fkWithoutIndex',
    variant: 'finding',
    table,
    object: `fk_${table}`,
    params: { key: `fk_${table}`, table, columns: 'id', parent: 'parent' },
  });

const result = (
  id: CheckResult['id'],
  findings: Finding[],
  status: CheckResult['status'] = findings.length ? 'findings' : 'passed',
): SnapshotResult => ({
  id,
  category: id === 'fkWithoutIndex' ? 'structure' : 'backup',
  status,
  findings,
});

describe('instantanés du bilan', () => {
  it('sans le texte des erreurs ni les littéraux des requêtes', () => {
    const top = finding({
      check: 'pgTopSql',
      variant: 'default',
      params: { excerpt: "SELECT * FROM t WHERE nom = 'Durand' AND n > 3" },
      script: "EXPLAIN\nSELECT * FROM t WHERE nom = 'Durand';",
    });
    const [kept, failed] = snapshotResults(
      [
        { id: 'pgTopSql', category: 'performance', status: 'findings', findings: [top] },
        {
          id: 'pgHbaTrust',
          category: 'security',
          status: 'unavailable',
          findings: [],
          error: 'permission denied for table pg_hba_file_rules',
        },
      ],
      'postgres',
    );
    expect(kept.findings[0].params.excerpt).toBe('SELECT * FROM t WHERE nom = ? AND n > ?');
    expect(kept.findings[0].script).toBe('EXPLAIN\nSELECT * FROM t WHERE nom = ?;');
    expect(failed).toEqual({
      id: 'pgHbaTrust',
      category: 'security',
      status: 'unavailable',
      findings: [],
    });
  });

  it('relus prudemment : ce qui est illisible est laissé de côté', () => {
    const results = readSnapshot({
      results: [
        result('mssqlBackups', [backups('13')]),
        { id: 'x', category: 'inconnue', status: 'passed', findings: [] },
        { id: 'noPrimaryKey', category: 'structure', status: 'bizarre', findings: [] },
        {
          id: 'fkWithoutIndex',
          category: 'structure',
          status: 'findings',
          findings: [fk('orders'), { check: 'fkWithoutIndex' }, 'texte'],
          version: 12,
        },
        null,
      ],
    });
    expect(results.map((r) => r.id)).toEqual(['mssqlBackups', 'fkWithoutIndex']);
    expect(results[0].findings).toEqual([backups('13')]);
    expect(results[1].findings).toEqual([fk('orders')]);
    expect(results[1].version).toBe(12);
    expect(readSnapshot({ results: { pas: 'une liste' } })).toEqual([]);
  });

  it('bilans précédents d’un schéma, les plus récents d’abord, sans celui en cours', () => {
    const snap = (id: string, name: string, at: number): SavedCheckupSnapshot => ({
      id,
      connectionId: 'c',
      name,
      provider: 'sql-server',
      serverVersion: '16',
      at,
      results: [],
      createdAt: at,
      updatedAt: at,
    });
    const list = [
      snap('a', 'dbo', 1),
      snap('b', 'dbo', 3),
      snap('c', 'audit', 4),
      snap('d', 'dbo', 2),
    ];
    expect(previousSnapshots(list, 'dbo', 'b').map((s) => s.id)).toEqual(['d', 'a']);
    expect(previousSnapshots(list, 'dbo').map((s) => s.id)).toEqual(['b', 'd', 'a']);
  });
});

describe('depuis le bilan précédent', () => {
  it('nouveaux, résolus, aggravés, améliorés, évolués', () => {
    const before = [
      result('mssqlBackups', [backups('6', 'info')]),
      result('fkWithoutIndex', [fk('orders'), fk('lines')]),
    ];
    const after = [
      result('mssqlBackups', [backups('13')]),
      result('fkWithoutIndex', [fk('orders'), fk('customers')]),
    ];
    const diff = compareCheckups(before, after);
    expect(diff.compared).toBe(2);
    expect(diff.added).toEqual([fk('customers')]);
    expect(diff.resolved).toEqual([{ finding: fk('lines'), category: 'structure' }]);
    expect(diff.worse).toEqual([{ finding: backups('13'), before: backups('6', 'info') }]);
    expect(diff.better).toEqual([]);
    expect(unchanged(diff)).toBe(false);

    // Retour en arrière : amélioré ; même gravité, autre valeur : évolué.
    const back = compareCheckups(after, before);
    expect(back.better.map((c) => c.before)).toEqual([backups('13')]);
    const later = compareCheckups(
      [result('mssqlBackups', [backups('13')])],
      [result('mssqlBackups', [backups('14')])],
    );
    expect(later.changed).toEqual([{ finding: backups('14'), before: backups('13') }]);
    // Une valeur qui change seule ne compte pas comme un changement du bilan.
    expect(unchanged(later)).toBe(true);

    const marks = findingMarks(diff);
    expect(marks.get(findingKey(fk('customers')))).toEqual({ kind: 'added' });
    expect(marks.get(findingKey(backups('13')))).toEqual({
      kind: 'worse',
      before: backups('6', 'info'),
    });
    expect(marks.has(findingKey(fk('orders')))).toBe(false);
  });

  it('un contrôle non lu d’un côté n’est pas comparé', () => {
    const before = [
      result('mssqlBackups', [], 'unavailable'),
      result('fkWithoutIndex', [fk('orders')]),
    ];
    const after = [
      result('mssqlBackups', [backups('13')]),
      result('fkWithoutIndex', [], 'failed'),
      // Contrôle absent du bilan précédent (version plus récente de Datanuki).
      result('noPrimaryKey', [finding({ check: 'noPrimaryKey', table: 't' })]),
    ];
    const diff = compareCheckups(before, after);
    expect(diff.compared).toBe(0);
    expect(unchanged(diff)).toBe(true);
  });

  it('constats ignorés : ni nouveaux ni résolus', () => {
    const before = [result('fkWithoutIndex', [fk('orders')])];
    const after = [result('fkWithoutIndex', [fk('lines')])];
    const ignored = (f: Finding) => f.table === 'orders' || f.table === 'lines';
    expect(unchanged(compareCheckups(before, after, ignored))).toBe(true);
    // Nouveaux triés par gravité.
    const diff = compareCheckups(
      [result('fkWithoutIndex', [])],
      [result('fkWithoutIndex', [fk('a'), { ...fk('b'), severity: 'critical' }])],
    );
    expect(diff.added.map((f) => f.table)).toEqual(['b', 'a']);
  });
});

describe('depuis le bilan précédent : textes', () => {
  const fr: Translate = (key, params) => translate('fr', key, params);
  const before = [
    result('fkWithoutIndex', [fk('orders'), fk('lines')]),
    result('mssqlBackups', []),
  ];
  const after = [
    result('fkWithoutIndex', [fk('orders'), fk('customers')]),
    result('mssqlBackups', []),
  ];

  it('résumé des changements', () => {
    const diff = compareCheckups(before, after);
    expect(sinceText(fr, diff)).toBe('1 nouveau · 1 résolu');
    expect(sinceText(fr, compareCheckups(after, after))).toBe('aucun changement');
    expect(sinceText(fr, compareCheckups([], after))).toBe(
      'aucun contrôle lu les deux fois, rien à comparer',
    );
  });

  it('rapport Markdown : changements, nouveaux marqués, résolus à la fin', () => {
    const diff = compareCheckups(before, after);
    const md = checkupMarkdown(fr, {
      connection: 'Ventes',
      schema: 'app',
      date: '17/12/2026',
      results: after.map((r) => ({ ...r })),
      ignoredReason: () => undefined,
      since: { date: '10/12/2026', diff, marks: findingMarks(diff) },
    });
    expect(md).toContain('Depuis le bilan du 10/12/2026 : 1 nouveau · 1 résolu');
    expect(md).toMatch(/`customers`[^\n]*_\(Nouveau\)_/);
    expect(md).not.toMatch(/`orders`[^\n]*_\(Nouveau\)_/);
    expect(md).toContain('## 1 constat résolu depuis le 10/12/2026');
    expect(md).toMatch(/- ✅ [^\n]*`lines`/);
  });
});
