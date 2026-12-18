import { describe, expect, it } from 'vitest';
import {
  applicable,
  canApply,
  fixStatements,
  removesObjects,
  replaceResults,
  settleDelay,
  stillReported,
} from './fixes';
import type { CheckContext, CheckResult, Finding } from './model';
import { QUERY_CHECKS } from './queries';
import { CHECK_SAMPLES } from './samples';

const ctx = (provider: CheckContext['provider']): CheckContext => ({
  provider,
  schema: provider === 'oracle' ? 'APP' : 'app',
  version: 16,
  locale: 'en-US',
  diagnosticsPack: false,
});

/** Constats de chaque contrôle par requête sur ses lignes d'exemple. */
const ALL = QUERY_CHECKS.flatMap((c) =>
  c.evaluate(CHECK_SAMPLES[c.id] ?? [], ctx(c.providers[0])).map((f) => ({
    finding: f,
    provider: c.providers[0],
  })),
);

const ids = (list: { finding: Finding }[]) =>
  list.map(({ finding: f }) => `${f.check}.${f.variant}`);

const structure = (check: Finding['check'], script: string): Finding => ({
  check,
  variant: 'finding',
  severity: 'warning',
  schema: 'app',
  table: 't',
  object: `${check}-ix`,
  params: {},
  script,
});

describe('bilan de santé : corrections appliquées', () => {
  it('seules les corrections sûres s’appliquent : ni redémarrage, ni sécurité, ni jugement', () => {
    const fixable = ALL.filter(({ finding }) => canApply(finding));
    expect([...new Set(ids(fixable))].sort()).toEqual([
      'mssqlDatabaseOptions.autoClose',
      'mssqlDatabaseOptions.autoShrink',
      'mssqlDatabaseOptions.autoStats',
      'mssqlDatabaseOptions.pageVerify',
      'mssqlFileGrowth.percent',
      'mssqlSettings.costThreshold',
      'mysqlSettings.slowLogOff',
      'oraUnusableIndexes.finding',
      'oraUnusableIndexes.partition',
      'pgDeadTuples.finding',
      'pgSettings.autovacuumOff',
      'pgSettings.fsyncOff',
      'pgSettings.fullPageWritesOff',
      'pgSettings.trackCountsOff',
    ]);
    // Aucune ne demande un redémarrage ni ne touche aux comptes.
    for (const { finding } of fixable)
      expect(finding.script).not.toMatch(
        /SPFILE|shared_preload_libraries|ALTER LOGIN|ALTER USER|DROP USER|pg_drop_replication_slot|DROP INDEX/i,
      );
    // Celles qui restent à relire, même avec un script.
    const kept = ALL.filter(({ finding }) => finding.script && !canApply(finding));
    expect(new Set(ids(kept))).toEqual(
      new Set([
        'pgWraparound.transactions',
        'pgWraparound.multixact',
        'pgReplicationSlots.inactiveRetained',
        'pgReplicationSlots.inactive',
        'pgUnusedIndexes.finding',
        'pgUnusedIndexes.since',
        'pgStatStatements.notLoaded',
        'mssqlSaLogin.finding',
        'mssqlUnusedIndexes.finding',
        'oraResourceLimits.finding',
        'oraDefaultPasswords.finding',
        'pgTopSql.finding',
        'mssqlTopSql.finding',
        'oraTopSql.finding',
        'mysqlSettings.flushAtCommit',
        'mysqlBinlog.neverPurged',
        'mysqlAccounts.anonymous',
        'mysqlAccounts.remoteRoot',
        'mysqlTopSql.finding',
      ]),
    );
  });

  it('pg_stat_statements : créée d’un clic si la bibliothèque est déjà chargée', () => {
    const check = QUERY_CHECKS.find((c) => c.id === 'pgStatStatements')!;
    const [loaded] = check.evaluate(
      [{ installed: '0', preload: 'pg_stat_statements' }],
      ctx('postgres'),
    );
    expect(canApply(loaded)).toBe(true);
    expect(fixStatements('postgres', [loaded])).toEqual(['CREATE EXTENSION pg_stat_statements']);
  });

  it('structure : index d’une clé étrangère créé, index redondant supprimé (confirmation rouge)', () => {
    const create = structure('fkWithoutIndex', 'CREATE INDEX ix_t_a ON app.t (a);');
    const drop = structure('redundantIndex', 'DROP INDEX app.ix_t_b;');
    expect(applicable([create, drop, { ...create, script: undefined }])).toEqual([create, drop]);
    expect(removesObjects([create])).toBe(false);
    expect(removesObjects([create, drop])).toBe(true);
    expect(canApply(structure('noPrimaryKey', 'ALTER TABLE t ADD PRIMARY KEY (id);'))).toBe(false);
  });

  it('instructions découpées selon la base, sans séparateur (Oracle le refuse)', () => {
    const pick = (check: string, variant?: string) =>
      ALL.filter(({ finding: f }) => f.check === check && (!variant || f.variant === variant)).map(
        ({ finding }) => finding,
      );
    expect(fixStatements('postgres', pick('pgSettings', 'autovacuumOff'))).toEqual([
      'ALTER SYSTEM SET autovacuum = on',
      'SELECT pg_reload_conf()',
    ]);
    expect(fixStatements('sql-server', pick('mssqlSettings'))).toEqual([
      "EXEC sp_configure 'show advanced options', 1",
      'RECONFIGURE',
      "EXEC sp_configure N'cost threshold for parallelism', 50",
      'RECONFIGURE',
    ]);
    expect(fixStatements('sql-server', pick('mssqlDatabaseOptions', 'autoStats'))).toEqual([
      'ALTER DATABASE Ventes SET AUTO_CREATE_STATISTICS ON',
      'ALTER DATABASE Ventes SET AUTO_UPDATE_STATISTICS ON',
    ]);
    expect(fixStatements('oracle', pick('oraUnusableIndexes'))).toEqual([
      'ALTER INDEX APP.IX_T_A REBUILD',
      'ALTER INDEX APP.IX_SALES_DAY REBUILD PARTITION P2026',
    ]);
    // Paramètre relu par pg_reload_conf() : le contrôle attend un peu avant d'être relancé.
    expect(settleDelay(fixStatements('postgres', pick('pgSettings')))).toBeGreaterThan(0);
    expect(settleDelay(fixStatements('oracle', pick('oraUnusableIndexes')))).toBe(0);
    // Constats sans correction applicable laissés de côté.
    expect(fixStatements('oracle', pick('oraDefaultPasswords'))).toEqual([]);
  });

  it('contrôle relancé : constats encore signalés, résultats remplacés à leur place', () => {
    const a = structure('fkWithoutIndex', 'CREATE INDEX a ON t (a);');
    const b = { ...a, object: 'other' };
    const result = (id: CheckResult['id'], findings: Finding[]): CheckResult => ({
      id,
      category: 'structure',
      status: findings.length ? 'findings' : 'passed',
      findings,
    });
    const before = [result('fkWithoutIndex', [a, b]), result('noPrimaryKey', [])];
    const after = [result('fkWithoutIndex', [b])];
    expect(stillReported([a], after)).toEqual([]);
    expect(stillReported([a, b], after)).toEqual([b]);
    expect(replaceResults(before, after)).toEqual([after[0], before[1]]);
  });
});
