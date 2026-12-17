import { describe, expect, it } from 'vitest';
import { translate, type Translate } from '../../i18n';
import { ORACLE_CHECKS } from './checks/oracle';
import { POSTGRES_CHECKS, settingBytes } from './checks/postgres';
import { SQL_SERVER_CHECKS } from './checks/sqlserver';
import {
  CheckUnavailable,
  checkIdOf,
  checkSql,
  checksFor,
  formatBytes,
  majorVersion,
  rowObjects,
  runQueryCheck,
  summarize,
  type CheckContext,
  type CheckRow,
  type Finding,
  type QueryCheck,
} from './model';
import { QUERY_CHECKS } from './queries';
import { checkupMarkdown, findingKeyText, findingText, unavailableText } from './report';

const fr: Translate = (key, params) => translate('fr', key, params);

const ctx = (provider: CheckContext['provider'], schema = 'app'): CheckContext => ({
  provider,
  schema,
  version: 16,
  locale: 'en-US',
});

const check = (id: string): QueryCheck => {
  const found = QUERY_CHECKS.find((c) => c.id === id);
  if (!found) throw new Error(id);
  return found;
};

/** Constats d'un contrôle sur des lignes (formes relevées sur de vrais serveurs). */
const evaluate = (id: string, rows: CheckRow[], c = ctx(check(id).providers[0])) =>
  check(id).evaluate(rows, c);

/** Lignes de chaque contrôle, de quoi produire toutes ses variantes de constat. */
const SAMPLES: Record<string, CheckRow[]> = {
  pgSettings: [
    { name: 'autovacuum', setting: 'off', unit: null, boot_val: 'on' },
    { name: 'track_counts', setting: 'off', unit: null, boot_val: 'on' },
    { name: 'fsync', setting: 'off', unit: null, boot_val: 'on' },
    { name: 'full_page_writes', setting: 'off', unit: null, boot_val: 'on' },
    { name: 'shared_buffers', setting: '16384', unit: '8kB', boot_val: '16384' },
  ],
  pgWraparound: [
    { datname: 'shop', xid_age: '1600000000', mxid_age: '1100000000' },
    { datname: 'postgres', xid_age: 1200, mxid_age: 0 },
  ],
  pgReplicationSlots: [
    { slot_name: 'old_replica', slot_type: 'physical', active: false, retained_bytes: '13729896' },
    { slot_name: 'standby', slot_type: 'physical', active: false, retained_bytes: null },
    { slot_name: 'live', slot_type: 'logical', active: true, retained_bytes: '1000' },
  ],
  pgHbaTrust: [
    { line_number: 117, type: 'local', databases: 'all', roles: 'all', client_range: null },
    { line_number: 119, type: 'host', databases: 'all', roles: 'all', client_range: '0.0.0.0' },
  ],
  pgDeadTuples: [
    { relname: 'audit_log', n_live_tup: '20000', n_dead_tup: '30000' },
    { relname: 'orders', n_live_tup: '900000', n_dead_tup: '12000' },
  ],
  pgUnusedIndexes: [
    { table_name: 't', index_name: 'ix_t_b', size_bytes: '2097152', since: '2026-11-02' },
    { table_name: 't', index_name: 'ix_t_c', size_bytes: '3145728', since: null },
    { table_name: 't', index_name: 'ix_small', size_bytes: '458752', since: null },
  ],
  pgStatStatements: [{ installed: '0', preload: '' }],
  mssqlSettings: [
    { name: 'max server memory (MB)', value: 2147483647 },
    { name: 'cost threshold for parallelism', value: 5 },
    { name: 'max degree of parallelism', value: 0 },
  ],
  mssqlDatabaseOptions: [
    {
      name: 'Ventes',
      is_auto_shrink_on: true,
      is_auto_close_on: true,
      page_verify_option_desc: 'TORN_PAGE_DETECTION',
      is_auto_create_stats_on: true,
      is_auto_update_stats_on: false,
    },
    {
      name: 'Stock',
      is_auto_shrink_on: false,
      is_auto_close_on: false,
      page_verify_option_desc: 'CHECKSUM',
      is_auto_create_stats_on: true,
      is_auto_update_stats_on: true,
    },
  ],
  mssqlBackups: [
    {
      name: 'master',
      database_id: 1,
      recovery_model_desc: 'SIMPLE',
      full_hours: null,
      log_hours: null,
    },
    { name: 'Ventes', database_id: 5, recovery_model_desc: 'FULL', full_hours: 2, log_hours: null },
    { name: 'Stock', database_id: 6, recovery_model_desc: 'FULL', full_hours: 240, log_hours: 50 },
    {
      name: 'Neuve',
      database_id: 7,
      recovery_model_desc: 'SIMPLE',
      full_hours: null,
      log_hours: null,
    },
  ],
  mssqlFileGrowth: [{ name: 'Ventes_log', type_desc: 'LOG', growth: 10 }],
  mssqlSaLogin: [{ name: 'sa', is_disabled: false }],
  mssqlUnusedIndexes: [
    { table_name: 'orders', index_name: 'ix_orders_note', writes: 1520, days: 12 },
  ],
  oraArchiveLog: [{ name: 'FREE', log_mode: 'NOARCHIVELOG' }],
  oraTablespaces: [
    { tablespace_name: 'USERS', used_percent: '96.2' },
    { tablespace_name: 'SYSAUX', used_percent: '86.5' },
  ],
  oraResourceLimits: [
    {
      resource_name: 'processes',
      current_utilization: 120,
      max_utilization: 300,
      limit_value: '300',
    },
    {
      resource_name: 'sessions',
      current_utilization: 80,
      max_utilization: 430,
      limit_value: '472',
    },
  ],
  oraDefaultPasswords: [{ account_name: 'SCOTT' }],
  oraUnusableIndexes: [
    { index_name: 'IX_T_A', table_name: 'T', partition_name: null },
    { index_name: 'IX_SALES_DAY', table_name: 'SALES', partition_name: 'P2026' },
  ],
  oraFailedJobs: [{ owner: 'APP', job_name: 'BROKEN_JOB', failures: 3, hours_ago: 5 }],
  oraBackups: [{ days_since: null }],
};

describe('bilan de santé : contrôles PostgreSQL', () => {
  it('paramètres : coupés (critiques), full_page_writes (avertissement), shared_buffers d’origine', () => {
    const findings = evaluate('pgSettings', SAMPLES.pgSettings);
    expect(findings.map((f) => [f.variant, f.severity])).toEqual([
      ['autovacuumOff', 'critical'],
      ['trackCountsOff', 'critical'],
      ['fsyncOff', 'critical'],
      ['fullPageWritesOff', 'warning'],
      ['sharedBuffersDefault', 'info'],
    ]);
    expect(findings[0].script).toBe('ALTER SYSTEM SET autovacuum = on;\nSELECT pg_reload_conf();');
    expect(findings[4].params.value).toBe('128 MB');
    expect(findings[4].script).toBeUndefined();
    expect(
      evaluate('pgSettings', [
        { name: 'autovacuum', setting: 'on', unit: null, boot_val: 'on' },
        { name: 'shared_buffers', setting: '524288', unit: '8kB', boot_val: '16384' },
      ]),
    ).toEqual([]);
  });

  it('octets d’un paramètre selon son unité', () => {
    expect(settingBytes('16384', '8kB')).toBe(128 * 1024 ** 2);
    expect(settingBytes('4', 'GB')).toBe(4 * 1024 ** 3);
    expect(settingBytes('100', '')).toBe(100);
    expect(settingBytes('on', '')).toBeNull();
    expect(settingBytes('10', 'ms')).toBeNull();
  });

  it('bouclage : avertissement dès un milliard, critique dès 1,5 milliard', () => {
    const findings = evaluate('pgWraparound', SAMPLES.pgWraparound);
    expect(findings.map((f) => [f.variant, f.severity, f.params.database])).toEqual([
      ['transactions', 'critical', 'shop'],
      ['multixact', 'warning', 'shop'],
    ]);
    expect(findings[0].params).toMatchObject({ age: '1,600,000,000', percent: '75' });
    expect(findings[0].script).toBe('VACUUM (FREEZE, VERBOSE);');
    // Chaque variante a sa clé : ignorer l'une ne cache pas l'autre.
    expect(findings[0].object).not.toBe(findings[1].object);
  });

  it('slots inactifs : journal retenu, critique au-delà de 10 Gio', () => {
    const findings = evaluate('pgReplicationSlots', SAMPLES.pgReplicationSlots);
    expect(findings.map((f) => [f.object, f.variant, f.severity])).toEqual([
      ['old_replica', 'inactiveRetained', 'warning'],
      ['standby', 'inactive', 'warning'],
    ]);
    expect(findings[0].params.retained).toBe('13 MB');
    expect(findings[0].script).toBe("SELECT pg_drop_replication_slot('old_replica');");
    const huge = evaluate('pgReplicationSlots', [
      { slot_name: 's', slot_type: 'logical', active: 'f', retained_bytes: String(12 * 1024 ** 3) },
    ]);
    expect(huge[0].severity).toBe('critical');
  });

  it('trust : local en avertissement, réseau en critique, sans script', () => {
    const findings = evaluate('pgHbaTrust', SAMPLES.pgHbaTrust);
    expect(findings.map((f) => [f.variant, f.severity, f.params.range])).toEqual([
      ['local', 'warning', ''],
      ['network', 'critical', '0.0.0.0'],
    ]);
    expect(findings.every((f) => !f.script)).toBe(true);
  });

  it('lignes mortes : plus de 10 000 et plus de 20 %', () => {
    const findings = evaluate('pgDeadTuples', SAMPLES.pgDeadTuples);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      table: 'audit_log',
      params: { dead: '30,000', percent: '60' },
      script: 'VACUUM (ANALYZE) app.audit_log;',
    });
  });

  it('index jamais lus : au moins 1 Mio, depuis la remise à zéro des statistiques', () => {
    const findings = evaluate('pgUnusedIndexes', SAMPLES.pgUnusedIndexes);
    expect(findings.map((f) => [f.object, f.variant, f.params.size])).toEqual([
      ['ix_t_b', 'since', '2 MB'],
      ['ix_t_c', 'finding', '3 MB'],
    ]);
    expect(findings[0].script).toBe('DROP INDEX app.ix_t_b;');
  });

  it('pg_stat_statements : non chargé, chargé sans être créé, présent', () => {
    expect(evaluate('pgStatStatements', SAMPLES.pgStatStatements)[0]).toMatchObject({
      variant: 'notLoaded',
      script:
        "ALTER SYSTEM SET shared_preload_libraries = 'pg_stat_statements';\nCREATE EXTENSION pg_stat_statements;",
    });
    expect(
      evaluate('pgStatStatements', [{ installed: 0, preload: 'auto_explain' }])[0].script,
    ).toContain("'auto_explain, pg_stat_statements'");
    expect(
      evaluate('pgStatStatements', [
        { installed: 0, preload: 'auto_explain, "pg_stat_statements"' },
      ])[0].variant,
    ).toBe('notCreated');
    expect(
      evaluate('pgStatStatements', [{ installed: '1', preload: 'pg_stat_statements' }]),
    ).toEqual([]);
  });
});

describe('bilan de santé : contrôles SQL Server', () => {
  it('options du serveur restées à leur valeur d’installation', () => {
    const findings = evaluate('mssqlSettings', SAMPLES.mssqlSettings);
    expect(findings.map((f) => f.variant)).toEqual(['maxMemory', 'costThreshold', 'maxdop']);
    expect(findings[1].script).toContain(
      "EXEC sp_configure N'cost threshold for parallelism', 50;",
    );
    expect(
      evaluate('mssqlSettings', [
        { name: 'max server memory (MB)', value: 28000 },
        { name: 'cost threshold for parallelism', value: 50 },
        { name: 'max degree of parallelism', value: 8 },
      ]),
    ).toEqual([]);
  });

  it('options des bases : une variante par option, un script ALTER DATABASE', () => {
    const findings = evaluate('mssqlDatabaseOptions', SAMPLES.mssqlDatabaseOptions);
    expect(findings.map((f) => f.variant)).toEqual([
      'autoShrink',
      'autoClose',
      'pageVerify',
      'autoStats',
    ]);
    expect(findings[0].script).toBe('ALTER DATABASE Ventes SET AUTO_SHRINK OFF;');
    expect(findings[2].params.value).toBe('TORN_PAGE_DETECTION');
    expect(new Set(findings.map((f) => f.object)).size).toBe(4);
  });

  it('sauvegardes : jamais, trop ancienne, journal d’une base en FULL ; système moins grave', () => {
    const findings = evaluate('mssqlBackups', SAMPLES.mssqlBackups);
    expect(findings.map((f) => [f.params.database, f.variant, f.severity])).toEqual([
      ['master', 'neverFull', 'warning'],
      ['Ventes', 'neverLog', 'warning'],
      ['Stock', 'oldFull', 'warning'],
      ['Stock', 'oldLog', 'warning'],
      ['Neuve', 'neverFull', 'critical'],
    ]);
    expect(findings[2].params.days).toBe('10');
    expect(findings[3].params.hours).toBe('50');
  });

  it('croissance en pourcentage, compte sa, index jamais lus', () => {
    expect(evaluate('mssqlFileGrowth', SAMPLES.mssqlFileGrowth)[0].script).toBe(
      "ALTER DATABASE CURRENT MODIFY FILE (NAME = N'Ventes_log', FILEGROWTH = 512MB);",
    );
    expect(evaluate('mssqlSaLogin', SAMPLES.mssqlSaLogin)[0].script).toBe(
      'ALTER LOGIN sa DISABLE;',
    );
    expect(evaluate('mssqlSaLogin', [{ name: 'sa', is_disabled: true }])).toEqual([]);
    const unused = evaluate(
      'mssqlUnusedIndexes',
      SAMPLES.mssqlUnusedIndexes,
      ctx('sql-server', 'dbo'),
    );
    expect(unused[0]).toMatchObject({
      table: 'orders',
      params: { writes: '1,520', days: '12' },
      script: 'DROP INDEX ix_orders_note ON dbo.orders;',
    });
  });
});

describe('bilan de santé : contrôles Oracle', () => {
  it('journal non archivé, tablespaces presque pleins', () => {
    expect(evaluate('oraArchiveLog', SAMPLES.oraArchiveLog)[0].params.database).toBe('FREE');
    expect(evaluate('oraArchiveLog', [{ name: 'PROD', log_mode: 'ARCHIVELOG' }])).toEqual([]);
    const spaces = evaluate('oraTablespaces', SAMPLES.oraTablespaces);
    expect(spaces.map((f) => [f.object, f.severity, f.params.percent])).toEqual([
      ['USERS', 'critical', '96.2'],
      ['SYSAUX', 'warning', '86.5'],
    ]);
  });

  it('limites : pic à la limite (critique), à 90 % (avertissement) ; vue vide dans une PDB', () => {
    const findings = evaluate('oraResourceLimits', SAMPLES.oraResourceLimits);
    expect(findings.map((f) => [f.object, f.severity])).toEqual([
      ['processes', 'critical'],
      ['sessions', 'warning'],
    ]);
    expect(findings[0].script).toBe('ALTER SYSTEM SET processes = 450 SCOPE = SPFILE;');
    expect(findings[1].script).toBeUndefined();
    expect(() => evaluate('oraResourceLimits', [])).toThrow(CheckUnavailable);
  });

  it('mots de passe d’installation, index inutilisables, tâches en échec, RMAN', () => {
    expect(evaluate('oraDefaultPasswords', SAMPLES.oraDefaultPasswords)[0].script).toBe(
      'ALTER USER SCOTT PASSWORD EXPIRE ACCOUNT LOCK;',
    );
    const indexes = evaluate(
      'oraUnusableIndexes',
      SAMPLES.oraUnusableIndexes,
      ctx('oracle', 'APP'),
    );
    expect(indexes.map((f) => f.script)).toEqual([
      'ALTER INDEX APP.IX_T_A REBUILD;',
      'ALTER INDEX APP.IX_SALES_DAY REBUILD PARTITION P2026;',
    ]);
    expect(evaluate('oraFailedJobs', SAMPLES.oraFailedJobs)[0].params).toEqual({
      job: 'APP.BROKEN_JOB',
      failures: '3',
      hours: '5',
    });
    expect(evaluate('oraBackups', SAMPLES.oraBackups)[0]).toMatchObject({
      variant: 'never',
      severity: 'critical',
    });
    expect(evaluate('oraBackups', [{ days_since: '9.4' }])[0]).toMatchObject({
      variant: 'old',
      params: { days: '9' },
    });
    expect(evaluate('oraBackups', [{ days_since: '0.5' }])).toEqual([]);
  });
});

describe('bilan de santé : contrôles par requête', () => {
  it('chaque contrôle a ses textes, chaque variante tous ses paramètres, dans les trois langues', () => {
    const findings: Finding[] = [];
    for (const c of QUERY_CHECKS) {
      const rows = SAMPLES[c.id];
      expect(rows, c.id).toBeDefined();
      findings.push(...c.evaluate(rows, ctx(c.providers[0])));
    }
    findings.push(
      ...evaluate('pgStatStatements', [{ installed: 0, preload: 'pg_stat_statements' }]),
    );
    for (const language of ['fr', 'en', 'sr']) {
      for (const c of QUERY_CHECKS) {
        const keys = [`title`, `why`, ...(c.requires ? ['requires'] : [])];
        for (const k of keys) {
          const key = `checkup.checks.${c.id}.${k}`;
          expect(translate(language, key as never), `${language} ${key}`).not.toBe(key);
        }
      }
      for (const f of findings) {
        const text = translate(language, findingKeyText(f));
        expect(text, `${language} ${findingKeyText(f)}`).not.toBe(findingKeyText(f));
        for (const [, name] of text.matchAll(/\{(\w+)\}/g)) expect(f.params).toHaveProperty(name);
      }
      const pluggable = 'checkup.checks.oraResourceLimits.pluggable';
      expect(translate(language, pluggable as never)).not.toBe(pluggable);
    }
  });

  it('identifiants uniques, contrôles par base', () => {
    expect(new Set(QUERY_CHECKS.map((c) => c.id)).size).toBe(QUERY_CHECKS.length);
    expect(checksFor(QUERY_CHECKS, 'postgres')).toEqual(POSTGRES_CHECKS);
    expect(checksFor(QUERY_CHECKS, 'sql-server')).toEqual(SQL_SERVER_CHECKS);
    expect(checksFor(QUERY_CHECKS, 'oracle')).toEqual(ORACLE_CHECKS);
    expect(checksFor(QUERY_CHECKS, 'sqlite')).toEqual([]);
  });

  it('requête marquée, reconnue par la démonstration ; schéma échappé', () => {
    const sql = checkSql(check('pgDeadTuples'), ctx('postgres', "o'brien"));
    expect(sql.startsWith('/* datanuki:checkup pgDeadTuples */ SELECT')).toBe(true);
    expect(sql).toContain("schemaname = 'o''brien'");
    expect(checkIdOf(sql)).toBe('pgDeadTuples');
    expect(checkIdOf('SELECT 1')).toBeNull();
  });

  it('lignes en objets, colonnes en minuscules', () => {
    expect(
      rowObjects([{ name: 'NAME' }, { name: 'Log_Mode' }], [['FREE', 'NOARCHIVELOG']]),
    ).toEqual([{ name: 'FREE', log_mode: 'NOARCHIVELOG' }]);
  });

  it('version trop ancienne, lecture refusée, raison connue : non vérifié', async () => {
    const slots = check('pgReplicationSlots');
    const never = () => Promise.reject(new Error('jamais lu'));
    const old = await runQueryCheck(slots, { ...ctx('postgres'), version: 9 }, never);
    expect(old).toMatchObject({ status: 'unavailable', version: 10 });
    expect(unavailableText(fr, old)).toBe('Non vérifié. Demande la version 10 ou plus récente.');

    const hba = check('pgHbaTrust');
    const denied = await runQueryCheck(
      hba,
      ctx('postgres'),
      never,
      (e) => `!${(e as Error).message}`,
    );
    expect(denied).toMatchObject({ status: 'unavailable', error: '!jamais lu' });
    expect(unavailableText(fr, denied)).toMatch(
      /^Non vérifié\. Lire pg_hba_file_rules .* !jamais lu$/,
    );

    const limits = await runQueryCheck(check('oraResourceLimits'), ctx('oracle'), async () => []);
    expect(limits).toMatchObject({ status: 'unavailable', reason: 'pluggable' });
    expect(unavailableText(fr, limits)).toContain('base enfichable');

    // Version inconnue : le contrôle est tenté.
    let read = '';
    const tried = await runQueryCheck(slots, { ...ctx('postgres'), version: null }, async (sql) => {
      read = sql;
      return [];
    });
    expect(tried.status).toBe('passed');
    expect(checkIdOf(read)).toBe('pgReplicationSlots');
  });

  it('erreur de l’évaluation : en échec ; résumé et rapport avec les non vérifiés', async () => {
    const broken: QueryCheck = {
      ...check('pgSettings'),
      evaluate: () => {
        throw new Error('boom');
      },
    };
    const failed = await runQueryCheck(broken, ctx('postgres'), async () => []);
    expect(failed).toMatchObject({ status: 'failed', error: 'boom' });

    const results = [
      failed,
      await runQueryCheck(
        check('pgReplicationSlots'),
        { ...ctx('postgres'), version: 9 },
        async () => [],
      ),
      await runQueryCheck(check('pgDeadTuples'), ctx('postgres'), async () => SAMPLES.pgDeadTuples),
    ];
    expect(summarize(results)).toMatchObject({
      counts: { warning: 1 },
      passed: 0,
      unavailable: 1,
      failed: 1,
      total: 3,
    });
    const md = checkupMarkdown(fr, {
      connection: 'Boutique',
      schema: 'app',
      date: '17/12/2026',
      results,
      ignoredReason: () => undefined,
    });
    expect(md).toContain('· 1 non vérifié');
    expect(md).toContain(
      '### ⚪ Slots de réplication inactifs\n\nNon vérifié. Demande la version 10',
    );
    expect(md).toContain('## Stockage');
    expect(md).toContain('## Performances');
    expect(md).toContain('VACUUM (ANALYZE) app.audit_log;');
  });

  it('versions majeures lues dans le texte du serveur', () => {
    expect(majorVersion('postgres', '16.4')).toBe(16);
    expect(majorVersion('postgres', 'PostgreSQL 9.6.24')).toBe(9);
    expect(majorVersion('sql-server', 'SQL Server 16.0.1000.6 (Developer Edition (64-bit))')).toBe(
      16,
    );
    expect(majorVersion('sql-server', 'Microsoft SQL Server 2019 (RTM)')).toBe(15);
    expect(majorVersion('oracle', 'Oracle 23.0.0.0 (Free)')).toBe(23);
    expect(majorVersion('oracle', 'inconnue')).toBeNull();
  });

  it('tailles en unités binaires selon la langue', () => {
    expect(formatBytes('fr-FR', 512)).toBe('512 o');
    expect(formatBytes('fr-FR', 1.5 * 1024 ** 3)).toBe('1,5 Go');
    expect(formatBytes('en-US', 13729896)).toBe('13 MB');
    expect(formatBytes('sr-Latn', 2048)).toBe('2 KB');
  });

  it('texte d’un constat de serveur (sans table)', () => {
    const [f] = evaluate('mssqlSaLogin', SAMPLES.mssqlSaLogin);
    expect(f.table).toBeUndefined();
    expect(findingText(fr, f)).toBe('Le compte sa (sa) est actif.');
  });
});
