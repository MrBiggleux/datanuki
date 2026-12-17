import { describe, expect, it } from 'vitest';
import { translate, type Translate } from '../../i18n';
import { parseRunbook, isRunbookText } from '../runbook';
import { checkIdOf, findingKey, type CheckContext, type CheckResult, type Finding } from './model';
import { remediationRunbook, remediationSteps, sqlFence } from './runbook';

const t: Translate = (key, params) => translate('fr', key, params);

const finding = (over: Partial<Finding> & Pick<Finding, 'check'>): Finding => ({
  variant: 'finding',
  severity: 'warning',
  schema: 'dbo',
  params: {},
  ...over,
});

const backup = finding({
  check: 'mssqlBackups',
  variant: 'neverLog',
  object: 'Ventes',
  params: { database: 'Ventes' },
});
const sa = finding({
  check: 'mssqlSaLogin',
  severity: 'critical',
  object: 'sa',
  params: { login: 'sa' },
  script: 'ALTER LOGIN [sa] DISABLE;',
});
const fk = (table: string, script?: string) =>
  finding({
    check: 'fkWithoutIndex',
    severity: 'info',
    table,
    object: `fk_${table}`,
    params: { key: `fk_${table}`, table, columns: 'id', parent: 'parent' },
    script,
  });

const result = (
  id: CheckResult['id'],
  category: CheckResult['category'],
  findings: Finding[],
): CheckResult => ({ id, category, status: findings.length ? 'findings' : 'passed', findings });

const RESULTS: CheckResult[] = [
  result('fkWithoutIndex', 'structure', [
    fk('orders', 'CREATE INDEX ix_orders ON dbo.orders (id);'),
    fk('items'),
  ]),
  result('mssqlBackups', 'backup', [backup]),
  result('mssqlSaLogin', 'security', [sa]),
  result('noPrimaryKey', 'structure', []),
  { id: 'mssqlTopWaits', category: 'performance', status: 'unavailable', findings: [] },
];

const CONTEXT: CheckContext = {
  provider: 'sql-server',
  schema: 'dbo',
  version: 16,
  locale: 'fr-FR',
  diagnosticsPack: false,
};

const runbook = (over: Partial<Parameters<typeof remediationRunbook>[1]> = {}) =>
  remediationRunbook(t, {
    connection: 'Ventes — production',
    schema: 'dbo',
    date: '17/12/2026',
    results: RESULTS,
    isIgnored: () => false,
    context: CONTEXT,
    ...over,
  });

describe('runbook de remédiation', () => {
  it('ordonne les étapes par gravité, puis par catégorie, sans contrôle sans constat', () => {
    expect(remediationSteps(RESULTS, () => false).map((s) => s.result.id)).toEqual([
      'mssqlSaLogin',
      'mssqlBackups',
      'fkWithoutIndex',
    ]);
  });

  it('écarte les constats ignorés, et le contrôle qui n’en garde aucun', () => {
    const ignored = new Set([findingKey(sa)]);
    expect(
      remediationSteps(RESULTS, (f) => ignored.has(findingKey(f))).map((s) => s.result.id),
    ).toEqual(['mssqlBackups', 'fkWithoutIndex']);
  });

  it('s’ouvre comme un runbook : vérifier, corriger, contrôler', () => {
    const text = runbook();
    expect(isRunbookText(text)).toBe(true);
    expect(text).toContain('# Remédiation : dbo');
    expect(text).toContain('## 1. 🔴 Compte sa actif');
    expect(text).toContain('## 3. 🔵 Clés étrangères sans index');
    const sql = parseRunbook(text).flatMap((c) => (c.kind === 'sql' ? [c.text] : []));
    // sa : vérification + correction ; sauvegardes : vérification seule ; clés : correction.
    expect(sql).toHaveLength(4);
    expect(sql[0]).toMatch(/^SELECT \/\* datanuki:checkup mssqlSaLogin \*\//);
    expect(checkIdOf(sql[0])).toBe('mssqlSaLogin');
    expect(sql[1]).toBe('-- Le compte sa (sa) est actif.\nALTER LOGIN [sa] DISABLE;');
    expect(checkIdOf(sql[2])).toBe('mssqlBackups');
    expect(sql[3]).toContain('CREATE INDEX ix_orders');
  });

  it('dit ce qui reste à faire à la main', () => {
    const text = runbook();
    expect(text).toContain(t('checkup.runbook.manual'));
    expect(text).toContain(t('checkup.runbook.partial'));
    expect(text).toContain(t('checkup.runbook.controlStructure'));
  });

  it('marque les constats nouveaux depuis le bilan précédent', () => {
    const marks = new Map([[findingKey(backup), { kind: 'added' as const }]]);
    expect(runbook({ marks })).toContain(
      'La base `Ventes` est en mode FULL, mais son journal n’a jamais été sauvegardé. _(Nouveau)_',
    );
  });

  it('allonge la clôture d’un bloc qui contient des accents graves', () => {
    expect(sqlFence('SELECT 1\n')).toBe('```sql\nSELECT 1\n```');
    const fenced = sqlFence('-- ```x```\nSELECT 1');
    expect(fenced.startsWith('````sql\n')).toBe(true);
    expect(parseRunbook(fenced)[0]).toMatchObject({ kind: 'sql', text: '-- ```x```\nSELECT 1' });
  });
});
