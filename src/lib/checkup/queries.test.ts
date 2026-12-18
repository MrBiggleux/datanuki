import { describe, expect, it } from 'vitest';
import { translate, type Translate } from '../../i18n';
import { isMariaDb, MYSQL_CHECKS } from './checks/mysql';
import { ORACLE_CHECKS } from './checks/oracle';
import { POSTGRES_CHECKS, settingBytes } from './checks/postgres';
import { SQL_SERVER_CHECKS } from './checks/sqlserver';
import {
  mssqlFamily,
  mssqlTopSql,
  mssqlTopWaits,
  mysqlTopSql,
  oracleFamily,
  oraTopSql,
  oraTopWaits,
  ORACLE_PACK_VIEWS,
  pgTopSql,
} from './checks/workload';
import {
  CheckUnavailable,
  checkIdOf,
  checkSql,
  checksFor,
  formatBytes,
  formatDuration,
  majorVersion,
  sqlExcerpt,
  rowObjects,
  runQueryCheck,
  sortFindings,
  summarize,
  type CheckContext,
  type CheckRow,
  type Finding,
  type QueryCheck,
} from './model';
import { QUERY_CHECKS } from './queries';
import { checkupMarkdown, findingKeyText, findingText, unavailableText } from './report';
import { CHECK_SAMPLES as SAMPLES } from './samples';

const fr: Translate = (key, params) => translate('fr', key, params);

const ctx = (provider: CheckContext['provider'], schema = 'app'): CheckContext => ({
  provider,
  schema,
  version: 16,
  locale: 'en-US',
  diagnosticsPack: false,
});

const check = (id: string): QueryCheck => {
  const found = QUERY_CHECKS.find((c) => c.id === id);
  if (!found) throw new Error(id);
  return found;
};

/** Constats d'un contrôle sur des lignes (formes relevées sur de vrais serveurs). */
const evaluate = (id: string, rows: CheckRow[], c = ctx(check(id).providers[0])) =>
  check(id).evaluate(rows, c);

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

describe('bilan de santé : contrôles MySQL et MariaDB', () => {
  const mysql8 = { ...ctx('mysql'), version: 8 };
  const maria = { ...ctx('mariadb'), version: 10 };

  it('MariaDB reconnue à sa version, même déclarée « MySQL »', () => {
    expect(isMariaDb(mysql8)).toBe(false);
    expect(isMariaDb(maria)).toBe(true);
    expect(isMariaDb({ provider: 'mysql', version: 11 })).toBe(true);
    expect(isMariaDb({ provider: 'mysql', version: null })).toBe(false);
    expect(majorVersion('mariadb', '10.11.14-MariaDB-0ubuntu0.24.04.1')).toBe(10);
    expect(majorVersion('mysql', '8.0.46-0ubuntu0.24.04.6')).toBe(8);
    // Requêtes propres à chacun : compteurs, comptes, réplication.
    expect(checkSql(check('mysqlSettings'), mysql8)).toContain('performance_schema.global_status');
    expect(checkSql(check('mysqlSettings'), maria)).toContain('information_schema.GLOBAL_STATUS');
    expect(checkSql(check('mysqlAccounts'), mysql8)).toContain('FROM mysql.user');
    expect(checkSql(check('mysqlAccounts'), { ...mysql8, version: 11 })).toContain(
      'FROM mysql.global_priv',
    );
    expect(checkSql(check('mysqlReplication'), mysql8)).toMatch(/SHOW REPLICA STATUS$/);
    expect(checkSql(check('mysqlReplication'), maria)).toMatch(/SHOW ALL SLAVES STATUS$/);
  });

  it('paramètres : validation non écrite, connexions à la limite, journal lent, cache d’origine', () => {
    const findings = sortFindings(evaluate('mysqlSettings', SAMPLES.mysqlSettings, mysql8));
    expect(findings.map((f) => [f.variant, f.severity])).toEqual([
      ['connections', 'critical'],
      ['flushAtCommit', 'warning'],
      ['bufferPoolDefault', 'info'],
      ['slowLogOff', 'info'],
    ]);
    const byVariant = Object.fromEntries(findings.map((f) => [f.variant, f]));
    expect(byVariant.connections.params).toMatchObject({ peak: '151', percent: '100' });
    expect(byVariant.flushAtCommit.script).toBe('SET PERSIST innodb_flush_log_at_trx_commit = 1;');
    expect(byVariant.slowLogOff.script).toBe('SET PERSIST slow_query_log = ON;');
    expect(byVariant.bufferPoolDefault.params.value).toBe('128 MB');
    expect(byVariant.bufferPoolDefault.script).toBeUndefined();
    // MariaDB : pas de SET PERSIST.
    expect(
      evaluate('mysqlSettings', SAMPLES.mysqlSettings, maria).find(
        (f) => f.variant === 'slowLogOff',
      )?.script,
    ).toBe('SET GLOBAL slow_query_log = ON;');
    // Pic à 88 % : avertissement ; serveur réglé : rien.
    expect(
      evaluate(
        'mysqlSettings',
        [
          {
            buffer_pool: 8 * 1024 ** 3,
            slow_log: 'ON',
            flush_at_commit: 1,
            max_connections: 500,
            max_used: 440,
          },
        ],
        mysql8,
      ).map((f) => [f.variant, f.severity]),
    ).toEqual([['connections', 'warning']]);
    expect(
      evaluate(
        'mysqlSettings',
        [
          {
            buffer_pool: 8 * 1024 ** 3,
            slow_log: 1,
            flush_at_commit: 1,
            max_connections: 500,
            max_used: null,
          },
        ],
        mysql8,
      ),
    ).toEqual([]);
  });

  it('journal binaire coupé, jamais purgé', () => {
    expect(evaluate('mysqlBinlog', [{ binlog: '0', expire_s: '0' }], maria)).toMatchObject([
      { variant: 'off', severity: 'warning' },
    ]);
    expect(evaluate('mysqlBinlog', SAMPLES.mysqlBinlog, mysql8)).toMatchObject([
      {
        variant: 'neverPurged',
        severity: 'info',
        script: 'SET PERSIST binlog_expire_logs_seconds = 604800;',
      },
    ]);
    expect(evaluate('mysqlBinlog', SAMPLES.mysqlBinlog, maria)[0].script).toBe(
      'SET GLOBAL expire_logs_days = 7;',
    );
    expect(evaluate('mysqlBinlog', [{ binlog: 1, expire_s: '2592000' }], mysql8)).toEqual([]);
  });

  it('comptes : root distant, anonyme, sans mot de passe (authentification externe exclue)', () => {
    const findings = sortFindings(evaluate('mysqlAccounts', SAMPLES.mysqlAccounts, maria));
    expect(findings.map((f) => [f.variant, f.severity, f.params.account])).toEqual([
      ['noPassword', 'critical', "'app'@'%'"],
      ['noPassword', 'critical', "'root'@'vm'"],
      ['anonymous', 'warning', "''@'localhost'"],
      ['remoteRoot', 'warning', "'root'@'vm'"],
    ]);
    expect(findings.find((f) => f.variant === 'remoteRoot')?.script).toBe(
      "ALTER USER 'root'@'vm' ACCOUNT LOCK;",
    );
    expect(findings.find((f) => f.variant === 'anonymous')?.script).toBe(
      "DROP USER ''@'localhost';",
    );
    // Le nouveau mot de passe ne s'écrit jamais dans un script.
    expect(findings.filter((f) => f.variant === 'noPassword').map((f) => f.script)).toEqual([
      undefined,
      undefined,
    ]);
    // Clés distinctes pour deux constats du même compte.
    expect(new Set(findings.map((f) => f.object)).size).toBe(findings.length);
    // Nom de compte échappé (apostrophe, barre oblique inverse).
    expect(
      evaluate(
        'mysqlAccounts',
        [{ account_user: 'root', account_host: "o'k\\", blank_auth: 0 }],
        mysql8,
      )[0].script,
    ).toBe("ALTER USER 'root'@'o''k\\\\' ACCOUNT LOCK;");
  });

  it('réplication : réception, application arrêtées, retard ; rien sur un serveur seul', () => {
    const findings = sortFindings(evaluate('mysqlReplication', SAMPLES.mysqlReplication, mysql8));
    expect(findings.map((f) => [f.variant, f.severity, f.params])).toEqual([
      ['lag', 'critical', { source: 'db-main', lag: '90' }],
      ['receiving', 'critical', { source: '10.0.0.5', state: 'Connecting', errno: '2003' }],
      ['applying', 'critical', { source: 'db-eu (eu)', errno: '1062' }],
    ]);
    expect(
      evaluate(
        'mysqlReplication',
        [
          {
            source_host: 'db',
            replica_io_running: 'Yes',
            replica_sql_running: 'Yes',
            seconds_behind_source: '400',
          },
        ],
        mysql8,
      ).map((f) => [f.variant, f.severity]),
    ).toEqual([['lag', 'warning']]);
    expect(evaluate('mysqlReplication', [], maria)).toEqual([]);
  });

  it('requêtes coûteuses : empreinte abrégée, EXPLAIN du texte normalisé, performance_schema coupé', () => {
    const findings = mysqlTopSql.evaluate(SAMPLES.mysqlTopSql, mysql8);
    expect(findings.map((f) => [f.severity, f.object, f.params.owner, f.params.percent])).toEqual([
      ['warning', 'cc476cef1bf3991d', 'shop', '97'],
    ]);
    expect(findings[0].script).toBe('EXPLAIN\nSELECT `benchmark` ( ? , `md5` (?) );');
    const row = { ...SAMPLES.mysqlTopSql[0], share_pct: '30' };
    // Liste repliée ou texte tronqué (`...`), instruction sans plan : pas de script.
    for (const sql_text of [
      'SELECT * FROM t WHERE id IN (...)',
      'SHOW TABLES',
      'CALL refresh ( ? )',
    ])
      expect(mysqlTopSql.evaluate([{ ...row, sql_text }], mysql8)[0].script).toBeUndefined();
    expect(() => mysqlTopSql.evaluate([{ ps_enabled: 0, query_id: null }], maria)).toThrow(
      CheckUnavailable,
    );
    expect(mysqlTopSql.evaluate([{ ps_enabled: 1, query_id: null }], maria)).toEqual([]);
  });
});

describe('bilan de santé : charge (requêtes coûteuses, attentes)', () => {
  it('PostgreSQL : requête dominante, texte sous EXPLAIN ; requêtes illisibles laissées de côté', () => {
    const findings = evaluate('pgTopSql', SAMPLES.pgTopSql);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      severity: 'warning',
      object: '-227463336850473972',
      params: {
        owner: 'app',
        percent: '62',
        elapsed: '1 h 30 min',
        executions: '1,200',
        average: '4.5 s',
        excerpt: 'SELECT count(*) FROM orders WHERE note LIKE $1',
      },
      script: 'EXPLAIN\nSELECT count(*)\n  FROM orders WHERE note LIKE $1;',
    });
  });

  it('requête signalée dès 20 % et une minute, avertissement dès 50 % ; requêtes du bilan exclues', () => {
    const row = (share_pct: number, elapsed_s: number, sql_text = 'SELECT 1') => ({
      query_id: '1',
      role_name: 'app',
      calls: 1,
      elapsed_s,
      share_pct,
      sql_text,
    });
    expect(evaluate('pgTopSql', [row(19, 600)])).toEqual([]);
    expect(evaluate('pgTopSql', [row(90, 59)])).toEqual([]);
    expect(evaluate('pgTopSql', [row(25, 600)])[0].severity).toBe('info');
    expect(
      evaluate('pgTopSql', [row(90, 600, '/* datanuki:checkup pgSettings */ SELECT')]),
    ).toEqual([]);
  });

  it('SQL Server : plan en cache par forme de requête', () => {
    const [f] = evaluate('mssqlTopSql', SAMPLES.mssqlTopSql);
    expect(f.params).toMatchObject({ id: '0xD4FC5279AFC2D6DD', owner: '?', average: '21 s' });
    expect(f.script).toContain('WHERE s.query_hash = 0xD4FC5279AFC2D6DD');
  });

  it('SQL Server : familles d’attentes, attentes inconnues ignorées, parts cumulées', () => {
    expect(mssqlFamily('LCK_M_IX')?.variant).toBe('lock');
    expect(mssqlFamily('CXSYNC_PORT')?.variant).toBe('parallelism');
    expect(mssqlFamily('PREEMPTIVE_OS_CRYPTOPS')).toBeNull();
    const findings = evaluate('mssqlTopWaits', SAMPLES.mssqlTopWaits);
    const parallelism = findings.find((f) => f.variant === 'parallelism')!;
    expect(parallelism.params).toMatchObject({ percent: '55', events: 'CXPACKET, CXCONSUMER' });
    expect(findings.find((f) => f.variant === 'lock')?.severity).toBe('warning');
    // Sous le seuil, ou trop peu de temps : rien.
    expect(
      evaluate('mssqlTopWaits', [
        { wait_type: 'LCK_M_S', waits: 1, seconds: '3600', share_pct: '15' },
        { wait_type: 'WRITELOG', waits: 1, seconds: '30', share_pct: '80' },
      ]),
    ).toEqual([]);
  });

  it('Oracle : V$SQLAREA sans le pack, ASH avec, plan réel en script', () => {
    const [cumulative] = evaluate('oraTopSql', SAMPLES.oraTopSql);
    expect(cumulative).toMatchObject({
      variant: 'finding',
      params: { owner: 'APP', elapsed: '10 min', average: '20 s' },
      script: "SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY_CURSOR('an63xd5q27y3w', NULL, 'TYPICAL'));",
    });
    const pack = { ...ctx('oracle'), diagnosticsPack: true };
    const [ash] = oraTopSql.evaluate(
      [
        {
          sql_id: 'x',
          parsing_schema: 'APP',
          samples: 900,
          share_pct: 40,
          executions: null,
          sql_text: 'SELECT 1',
        },
      ],
      pack,
    );
    expect(ash).toMatchObject({ variant: 'ash', params: { elapsed: '15 min' } });
    expect(oraTopSql.sql(pack)).toMatch(/v\$active_session_history/i);
    expect(oraTopWaits.sql(pack)).toMatch(/v\$active_session_history/i);
  });

  it('Oracle : familles d’attentes (classes), processeur de l’ASH', () => {
    expect(oracleFamily('Idle')).toBeNull();
    expect(oracleFamily('System I/O')?.variant).toBe('io');
    const findings = evaluate('oraTopWaits', SAMPLES.oraTopWaits);
    expect(findings.map((f) => f.variant)).toEqual([
      'cpu',
      'io',
      'commit',
      'network',
      'lock',
      'concurrency',
      'configuration',
    ]);
  });

  it('licence d’Oracle : sans Diagnostics Pack, aucune requête du bilan ne lit ses vues', () => {
    for (const c of QUERY_CHECKS)
      for (const provider of c.providers)
        expect(checkSql(c, { ...ctx(provider), diagnosticsPack: false }), c.id).not.toMatch(
          ORACLE_PACK_VIEWS,
        );
    expect('SELECT * FROM dba_hist_sqlstat').toMatch(ORACLE_PACK_VIEWS);
    expect('SELECT * FROM v$sqlarea').not.toMatch(ORACLE_PACK_VIEWS);
  });

  it('durées et extraits de requête', () => {
    expect(formatDuration('en-US', 0.25)).toBe('250 ms');
    expect(formatDuration('fr-FR', 4.56)).toBe('4,6 s');
    expect(formatDuration('en-US', 45)).toBe('45 s');
    expect(formatDuration('en-US', 720)).toBe('12 min');
    expect(formatDuration('en-US', 7500)).toBe('2 h 05 min');
    expect(sqlExcerpt('SELECT a,\n   b\tFROM t')).toBe('SELECT a, b FROM t');
    expect(sqlExcerpt('x'.repeat(100), 10)).toBe(`${'x'.repeat(9)}…`);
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
      ...evaluate('mysqlBinlog', [{ binlog: 0 }]),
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
      for (const reason of [
        'checkup.checks.oraResourceLimits.pluggable',
        'checkup.checks.mysqlTopSql.performanceSchemaOff',
      ])
        expect(translate(language, reason as never)).not.toBe(reason);
    }
  });

  it('identifiants uniques, contrôles par base', () => {
    expect(new Set(QUERY_CHECKS.map((c) => c.id)).size).toBe(QUERY_CHECKS.length);
    expect(checksFor(QUERY_CHECKS, 'postgres')).toEqual([...POSTGRES_CHECKS, pgTopSql]);
    expect(checksFor(QUERY_CHECKS, 'sql-server')).toEqual([
      ...SQL_SERVER_CHECKS,
      mssqlTopSql,
      mssqlTopWaits,
    ]);
    expect(checksFor(QUERY_CHECKS, 'oracle')).toEqual([...ORACLE_CHECKS, oraTopSql, oraTopWaits]);
    expect(checksFor(QUERY_CHECKS, 'mysql')).toEqual([...MYSQL_CHECKS, mysqlTopSql]);
    expect(checksFor(QUERY_CHECKS, 'mariadb')).toEqual([...MYSQL_CHECKS, mysqlTopSql]);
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
