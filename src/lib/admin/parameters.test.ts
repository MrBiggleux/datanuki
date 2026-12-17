import { describe, expect, it } from 'vitest';
import type { CheckRow } from '../checkup/model';
import { adminIdOf, maskSecrets, shownStatements, splitList } from './model';
import {
  canReset,
  categoriesOf,
  checkValue,
  filterParameters,
  parameterScript,
  parametersSql,
  pgUnitValue,
  readParameters,
  scopesFor,
  type ServerParameter,
} from './parameters';

// Lignes relevées sur de vrais serveurs (PostgreSQL 16, SQL Server 2022, Oracle 23ai dans une
// PDB, MySQL 8.4, MariaDB 10.11), réduites à quelques paramètres.

const PG: CheckRow[] = [
  {
    name: 'shared_buffers',
    display: '128MB',
    setting: '16384',
    unit: '8kB',
    vartype: 'integer',
    context: 'postmaster',
    category: 'Resource Usage / Memory',
    short_desc: 'Sets the number of shared memory buffers used by the server.',
    boot_val: '16384',
    reset_val: '16384',
    min_val: '16',
    max_val: '1073741823',
    enum_values: null,
    pending_restart: 'f',
  },
  {
    name: 'work_mem',
    display: '64MB',
    setting: '65536',
    unit: 'kB',
    vartype: 'integer',
    context: 'user',
    category: 'Resource Usage / Memory',
    short_desc: 'Sets the maximum memory to be used for query workspaces.',
    boot_val: '4096',
    reset_val: '65536',
    min_val: '64',
    max_val: '2147483647',
    enum_values: null,
    pending_restart: 'f',
  },
  {
    name: 'wal_level',
    display: 'replica',
    setting: 'replica',
    unit: null,
    vartype: 'enum',
    context: 'postmaster',
    category: 'Write-Ahead Log / Settings',
    short_desc: 'Sets the level of information written to the WAL.',
    boot_val: 'replica',
    reset_val: 'replica',
    min_val: null,
    max_val: null,
    enum_values: 'minimal,replica,logical',
    pending_restart: 't',
  },
  {
    name: 'search_path',
    display: '"$user", public',
    setting: '"$user", public',
    unit: null,
    vartype: 'string',
    context: 'user',
    category: 'Client Connection Defaults / Statement Behavior',
    short_desc: 'Sets the schema search order for names that are not schema-qualified.',
    boot_val: '"$user", public',
    reset_val: '"$user", public',
    min_val: null,
    max_val: null,
    enum_values: null,
    pending_restart: 'f',
  },
  {
    name: 'server_version',
    display: '16.15',
    setting: '16.15',
    unit: null,
    vartype: 'string',
    context: 'internal',
    category: 'Preset Options',
    short_desc: 'Shows the server version.',
    boot_val: '16.15',
    reset_val: '16.15',
    min_val: null,
    max_val: null,
    enum_values: null,
    pending_restart: 'f',
  },
];

const MSSQL: CheckRow[] = [
  {
    level: 'server',
    name: 'cost threshold for parallelism',
    value: '40',
    value_in_use: '5',
    min_value: '0',
    max_value: '32767',
    is_dynamic: '1',
    is_advanced: '1',
    description: 'cost threshold for parallelism',
    value_type: null,
    is_default: null,
  },
  {
    level: 'server',
    name: 'optimize for ad hoc workloads',
    value: '0',
    value_in_use: '0',
    min_value: '0',
    max_value: '1',
    is_dynamic: '1',
    is_advanced: '1',
    description:
      'When this option is set, plan cache size is further reduced for single-use adhoc OLTP workload.',
    value_type: null,
    is_default: null,
  },
  {
    level: 'server',
    name: 'show advanced options',
    value: '0',
    value_in_use: '0',
    min_value: '0',
    max_value: '1',
    is_dynamic: '1',
    is_advanced: '0',
    description: 'show advanced options',
    value_type: null,
    is_default: null,
  },
  {
    level: 'database',
    name: 'MAXDOP',
    value: '4',
    value_in_use: '4',
    min_value: null,
    max_value: null,
    is_dynamic: '1',
    is_advanced: '0',
    description: null,
    value_type: 'int',
    is_default: '0',
  },
  {
    level: 'database',
    name: 'LEGACY_CARDINALITY_ESTIMATION',
    value: '0',
    value_in_use: '0',
    min_value: null,
    max_value: null,
    is_dynamic: '1',
    is_advanced: '0',
    description: null,
    value_type: 'bit',
    is_default: '1',
  },
  {
    level: 'database',
    name: 'ELEVATE_ONLINE',
    value: 'OFF',
    value_in_use: 'OFF',
    min_value: null,
    max_value: null,
    is_dynamic: '1',
    is_advanced: '0',
    description: null,
    value_type: 'nvarchar',
    is_default: '1',
  },
];

const ORACLE: CheckRow[] = [
  {
    name: 'open_cursors',
    type: '3',
    display_value: '300',
    isdefault: 'FALSE',
    ismodified: 'FALSE',
    issys_modifiable: 'IMMEDIATE',
    ispdb_modifiable: 'TRUE',
    default_value: '50',
    description: 'max # cursors per session',
    spfile_value: '400',
    con_id: '3',
  },
  {
    name: 'processes',
    type: '3',
    display_value: '200',
    isdefault: 'FALSE',
    ismodified: 'FALSE',
    issys_modifiable: 'FALSE',
    ispdb_modifiable: 'FALSE',
    default_value: '0',
    description: 'user processes',
    spfile_value: null,
    con_id: '3',
  },
  {
    name: 'optimizer_mode',
    type: '2',
    display_value: 'ALL_ROWS',
    isdefault: 'TRUE',
    ismodified: 'FALSE',
    issys_modifiable: 'IMMEDIATE',
    ispdb_modifiable: 'TRUE',
    default_value: 'all_rows',
    description: 'optimizer mode',
    spfile_value: null,
    con_id: '3',
  },
  {
    name: 'nls_date_format',
    type: '2',
    display_value: null,
    isdefault: 'TRUE',
    ismodified: 'FALSE',
    issys_modifiable: 'FALSE',
    ispdb_modifiable: 'TRUE',
    default_value: null,
    description: 'NLS Oracle date format',
    spfile_value: null,
    con_id: '3',
  },
  {
    name: 'resource_limit',
    type: '1',
    display_value: 'TRUE',
    isdefault: 'TRUE',
    ismodified: 'FALSE',
    issys_modifiable: 'IMMEDIATE',
    ispdb_modifiable: 'TRUE',
    default_value: 'TRUE',
    description: 'master switch for resource limit',
    spfile_value: null,
    con_id: '3',
  },
  {
    name: 'spfile',
    type: '2',
    display_value: '/opt/oracle/product/26ai/dbhomeFree/dbs/spfileFREE.ora',
    isdefault: 'TRUE',
    ismodified: 'FALSE',
    issys_modifiable: 'IMMEDIATE',
    ispdb_modifiable: 'FALSE',
    default_value: 'NONE',
    description: 'server parameter file',
    spfile_value: null,
    con_id: '3',
  },
];

const MARIADB: CheckRow[] = [
  {
    name: 'binlog_format',
    global_value: 'MIXED',
    global_value_origin: 'COMPILE-TIME',
    default_value: 'MIXED',
    variable_type: 'ENUM',
    numeric_min_value: null,
    numeric_max_value: null,
    enum_value_list: 'MIXED,STATEMENT,ROW',
    read_only: 'NO',
    variable_comment: 'What form of binary logging the master will use',
  },
  {
    name: 'datadir',
    global_value: '/var/lib/mysql/',
    global_value_origin: 'COMMAND-LINE',
    default_value: '/var/lib/mysql/',
    variable_type: 'VARCHAR',
    numeric_min_value: null,
    numeric_max_value: null,
    enum_value_list: null,
    read_only: 'YES',
    variable_comment: 'Path to the database root directory',
  },
  {
    name: 'max_connections',
    global_value: '200',
    global_value_origin: 'SQL',
    default_value: '151',
    variable_type: 'BIGINT UNSIGNED',
    numeric_min_value: '10',
    numeric_max_value: '100000',
    enum_value_list: null,
    read_only: 'NO',
    variable_comment: 'The number of simultaneous clients allowed',
  },
  {
    name: 'slow_query_log',
    global_value: 'OFF',
    global_value_origin: 'COMPILE-TIME',
    default_value: 'OFF',
    variable_type: 'BOOLEAN',
    numeric_min_value: null,
    numeric_max_value: null,
    enum_value_list: 'OFF,ON',
    read_only: 'NO',
    variable_comment: 'Log slow queries to a table or log file.',
  },
];

const MYSQL: CheckRow[] = [
  {
    name: 'innodb_log_buffer_size',
    value: '67108864',
    source: 'COMPILED',
    min_value: '262144',
    max_value: '4294967295',
    persisted: '33554432',
  },
  {
    name: 'max_connections',
    value: '300',
    source: 'DYNAMIC',
    min_value: '1',
    max_value: '100000',
    persisted: '300',
  },
  {
    name: 'slow_query_log',
    value: 'OFF',
    source: 'COMPILED',
    min_value: '0',
    max_value: '0',
    persisted: null,
  },
  {
    name: 'sql_mode',
    value: 'STRICT_TRANS_TABLES',
    source: 'DYNAMIC',
    min_value: '0',
    max_value: '0',
    persisted: null,
  },
];

const byName = (list: ServerParameter[], name: string) => list.find((p) => p.name === name)!;

describe('requêtes', () => {
  it('sont marquées pour chaque base', () => {
    for (const provider of ['postgres', 'sql-server', 'oracle', 'mysql', 'mariadb'] as const)
      expect(adminIdOf(parametersSql({ provider, version: null }))).toBe('parameters');
    expect(parametersSql({ provider: 'sqlite', version: null })).toBe('');
  });

  it('suivent la version du serveur', () => {
    expect(parametersSql({ provider: 'sql-server', version: 12 })).not.toContain(
      'database_scoped_configurations',
    );
    expect(parametersSql({ provider: 'sql-server', version: 14 })).toContain("'database', name");
    expect(parametersSql({ provider: 'sql-server', version: 14 })).not.toContain(
      'is_value_default',
    );
    expect(parametersSql({ provider: 'oracle', version: 11 })).toContain('NULL AS default_value');
    expect(parametersSql({ provider: 'mysql', version: 5 })).not.toContain('variables_info');
  });
});

describe('unités de PostgreSQL', () => {
  it('écrit la valeur comme le serveur', () => {
    expect(pgUnitValue('16384', '8kB')).toBe('128MB');
    expect(pgUnitValue('4096', 'kB')).toBe('4MB');
    expect(pgUnitValue('1000', 'kB')).toBe('1000kB');
    expect(pgUnitValue('60000', 'ms')).toBe('1min');
    expect(pgUnitValue('1500', 'ms')).toBe('1500ms');
    expect(pgUnitValue('86400', 's')).toBe('1d');
    expect(pgUnitValue('-1', 'ms')).toBe('-1');
    expect(pgUnitValue('0', 's')).toBe('0');
    expect(pgUnitValue('on', null)).toBe('on');
  });
});

describe('lecture', () => {
  it('PostgreSQL', () => {
    const { parameters } = readParameters('postgres', PG);
    const shared = byName(parameters, 'shared_buffers');
    expect(shared).toMatchObject({
      value: '128MB',
      kind: 'integer',
      defaultValue: '128MB',
      modified: false,
      restart: true,
      readOnly: false,
    });
    expect(byName(parameters, 'work_mem')).toMatchObject({
      modified: true,
      restart: false,
      defaultValue: '4MB',
    });
    expect(byName(parameters, 'wal_level')).toMatchObject({
      kind: 'enum',
      values: ['minimal', 'replica', 'logical'],
      pending: '',
    });
    expect(byName(parameters, 'server_version').readOnly).toBe(true);
    expect(categoriesOf(parameters)).toContain('Resource Usage / Memory');
  });

  it('SQL Server : options du serveur, puis configurations de la base', () => {
    const list = readParameters('sql-server', MSSQL);
    expect(list.parameters.map((p) => p.level)).toEqual([
      'server',
      'server',
      'server',
      'database',
      'database',
      'database',
    ]);
    expect(list.advancedShown).toBe(false);
    expect(byName(list.parameters, 'cost threshold for parallelism')).toMatchObject({
      value: '5',
      pending: '40',
      advanced: true,
      modified: null,
      kind: 'integer',
    });
    expect(byName(list.parameters, 'optimize for ad hoc workloads').kind).toBe('boolean');
    expect(byName(list.parameters, 'MAXDOP')).toMatchObject({ modified: true, kind: 'integer' });
    expect(byName(list.parameters, 'LEGACY_CARDINALITY_ESTIMATION')).toMatchObject({
      value: 'OFF',
      kind: 'boolean',
      modified: false,
    });
    expect(byName(list.parameters, 'ELEVATE_ONLINE').kind).toBe('text');
  });

  it('Oracle : base enfichable, SPFILE, valeur en attente', () => {
    const list = readParameters('oracle', ORACLE);
    expect(list.pdb).toBe(true);
    expect(list.spfile).toBe(true);
    expect(byName(list.parameters, 'open_cursors')).toMatchObject({
      value: '300',
      modified: true,
      pending: '400',
      defaultValue: '50',
    });
    // Statique et non modifiable dans une PDB.
    expect(byName(list.parameters, 'processes')).toMatchObject({ restart: true, readOnly: true });
    // « all_rows » par défaut contre « ALL_ROWS » : casse ignorée, rien en attente.
    expect(byName(list.parameters, 'optimizer_mode')).toMatchObject({
      modified: false,
      pending: null,
    });
    expect(byName(list.parameters, 'resource_limit').kind).toBe('boolean');
  });

  it('MariaDB', () => {
    const { parameters } = readParameters('mariadb', MARIADB);
    expect(byName(parameters, 'binlog_format')).toMatchObject({
      kind: 'enum',
      values: ['MIXED', 'STATEMENT', 'ROW'],
      modified: false,
    });
    expect(byName(parameters, 'datadir')).toMatchObject({ readOnly: true, restart: true });
    expect(byName(parameters, 'max_connections')).toMatchObject({
      modified: true,
      defaultValue: '151',
      kind: 'integer',
      min: 10,
    });
    expect(byName(parameters, 'slow_query_log').kind).toBe('boolean');
  });

  it('MySQL : valeur enregistrée pour le prochain démarrage', () => {
    const { parameters } = readParameters('mysql', MYSQL);
    expect(byName(parameters, 'innodb_log_buffer_size')).toMatchObject({
      pending: '33554432',
      modified: false,
      kind: 'integer',
    });
    expect(byName(parameters, 'max_connections')).toMatchObject({ pending: null, modified: true });
    expect(byName(parameters, 'slow_query_log').kind).toBe('boolean');
    expect(byName(parameters, 'sql_mode').kind).toBe('text');
  });
});

describe('portées', () => {
  it('suivent la base et le paramètre', () => {
    const oracle = readParameters('oracle', ORACLE);
    const ctx = { provider: 'oracle' as const, version: 23 };
    expect(scopesFor(ctx, byName(oracle.parameters, 'open_cursors'), oracle)).toEqual([
      'both',
      'memory',
      'file',
    ]);
    expect(scopesFor(ctx, byName(oracle.parameters, 'nls_date_format'), oracle)).toEqual(['file']);
    expect(scopesFor(ctx, byName(oracle.parameters, 'processes'), oracle)).toEqual([]);
    // Instance démarrée avec un PFILE : en mémoire seulement.
    expect(scopesFor(ctx, byName(oracle.parameters, 'open_cursors'), { spfile: false })).toEqual([
      'memory',
    ]);
    expect(scopesFor(ctx, byName(oracle.parameters, 'nls_date_format'), { spfile: false })).toEqual(
      [],
    );
    const mysql = readParameters('mysql', MYSQL);
    const p = byName(mysql.parameters, 'max_connections');
    expect(scopesFor({ provider: 'mysql', version: 8 }, p, mysql)).toEqual([
      'both',
      'memory',
      'file',
    ]);
    expect(scopesFor({ provider: 'mysql', version: 5 }, p, mysql)).toEqual(['memory']);
    const pg = readParameters('postgres', PG);
    expect(
      scopesFor({ provider: 'postgres', version: 16 }, byName(pg.parameters, 'work_mem'), pg),
    ).toEqual(['both']);
  });
});

describe('valeurs saisies', () => {
  it('vérifiées selon la nature du paramètre', () => {
    const pg = readParameters('postgres', PG).parameters;
    expect(checkValue('postgres', byName(pg, 'work_mem'), '64MB')).toBe('64MB');
    expect(checkValue('postgres', byName(pg, 'work_mem'), 'beaucoup')).toBeNull();
    expect(checkValue('postgres', byName(pg, 'wal_level'), 'LOGICAL')).toBe('LOGICAL');
    expect(checkValue('postgres', byName(pg, 'wal_level'), 'archive')).toBeNull();
    expect(checkValue('postgres', byName(pg, 'search_path'), '')).toBe('');
    const ora = readParameters('oracle', ORACLE).parameters;
    expect(checkValue('oracle', byName(ora, 'open_cursors'), '2G')).toBe('2G');
    expect(checkValue('oracle', byName(ora, 'open_cursors'), '2 Go')).toBeNull();
    expect(checkValue('oracle', byName(ora, 'resource_limit'), 'false')).toBe('false');
    expect(checkValue('oracle', byName(ora, 'resource_limit'), 'peut-être')).toBeNull();
    expect(checkValue('oracle', byName(ora, 'open_cursors'), '  ')).toBeNull();
  });
});

describe('scripts (essayés sur les vrais serveurs)', () => {
  it('PostgreSQL : ALTER SYSTEM puis rechargement, sauf au démarrage', () => {
    const list = readParameters('postgres', PG);
    const ctx = { provider: 'postgres' as const, version: 16 };
    const p = (name: string) => byName(list.parameters, name);
    expect(parameterScript(ctx, list, p('work_mem'), '64MB', 'both').statements).toEqual([
      "ALTER SYSTEM SET work_mem = '64MB'",
      'SELECT pg_reload_conf()',
    ]);
    expect(parameterScript(ctx, list, p('shared_buffers'), '1GB', 'both').statements).toEqual([
      "ALTER SYSTEM SET shared_buffers = '1GB'",
    ]);
    // Liste : un littéral par élément, sans les guillemets doubles (sinon « """$user""" »).
    expect(
      parameterScript(ctx, list, p('search_path'), '"$user", public, app', 'both').statements[0],
    ).toBe("ALTER SYSTEM SET search_path = '$user', 'public', 'app'");
    expect(parameterScript(ctx, list, p('work_mem'), null, 'both').statements).toEqual([
      'ALTER SYSTEM RESET work_mem',
      'SELECT pg_reload_conf()',
    ]);
    expect(
      parameterScript(
        ctx,
        list,
        { ...p('work_mem'), name: 'log_line_prefix', kind: 'text' },
        "%m [%p] l'app",
        'both',
      ).statements[0],
    ).toBe("ALTER SYSTEM SET log_line_prefix = '%m [%p] l''app'");
  });

  it('Oracle : SCOPE, DEFERRED, littéraux', () => {
    const list = readParameters('oracle', ORACLE);
    const ctx = { provider: 'oracle' as const, version: 23 };
    const p = (name: string) => byName(list.parameters, name);
    expect(parameterScript(ctx, list, p('open_cursors'), '400', 'both').statements).toEqual([
      'ALTER SYSTEM SET open_cursors = 400 SCOPE = BOTH',
    ]);
    expect(
      parameterScript(ctx, list, p('optimizer_mode'), 'FIRST_ROWS_10', 'memory').statements,
    ).toEqual(["ALTER SYSTEM SET optimizer_mode = 'FIRST_ROWS_10' SCOPE = MEMORY"]);
    expect(parameterScript(ctx, list, p('resource_limit'), 'on', 'file').statements).toEqual([
      'ALTER SYSTEM SET resource_limit = TRUE SCOPE = SPFILE',
    ]);
    const deferred = {
      ...p('open_cursors'),
      name: 'audit_file_dest',
      kind: 'text' as const,
      deferred: true,
    };
    expect(parameterScript(ctx, list, deferred, '/u01/audit', 'both').statements[0]).toBe(
      "ALTER SYSTEM SET audit_file_dest = '/u01/audit' DEFERRED SCOPE = BOTH",
    );
    expect(parameterScript(ctx, list, deferred, '/u01/audit', 'file').statements[0]).toBe(
      "ALTER SYSTEM SET audit_file_dest = '/u01/audit' SCOPE = SPFILE",
    );
    const control = { ...p('optimizer_mode'), name: 'control_files', restart: true };
    expect(parameterScript(ctx, list, control, '/a/c1.ctl, /b/c2.ctl', 'file').statements[0]).toBe(
      "ALTER SYSTEM SET control_files = '/a/c1.ctl', '/b/c2.ctl' SCOPE = SPFILE",
    );
    // Valeur déjà entre guillemets : telle quelle.
    expect(parameterScript(ctx, list, p('optimizer_mode'), "'A', 'B'", 'both').statements[0]).toBe(
      "ALTER SYSTEM SET optimizer_mode = 'A', 'B' SCOPE = BOTH",
    );
    expect(parameterScript(ctx, list, p('open_cursors'), null, 'memory').statements).toEqual([
      'ALTER SYSTEM RESET open_cursors SCOPE = MEMORY',
    ]);
    expect(parameterScript(ctx, list, p('nls_date_format'), null, 'file').statements).toEqual([
      'ALTER SYSTEM RESET nls_date_format SCOPE = SPFILE',
    ]);
    expect(
      parameterScript({ provider: 'oracle', version: 11 }, list, p('open_cursors'), null, 'both')
        .statements,
    ).toEqual(['ALTER SYSTEM RESET open_cursors SCOPE = SPFILE']);
  });

  it('SQL Server : options avancées affichées, RECONFIGURE, configurations de la base', () => {
    const list = readParameters('sql-server', MSSQL);
    const ctx = { provider: 'sql-server' as const, version: 16 };
    const p = (name: string) => byName(list.parameters, name);
    expect(
      parameterScript(ctx, list, p('cost threshold for parallelism'), '40', 'both').statements,
    ).toEqual([
      "EXEC sp_configure 'show advanced options', 1",
      'RECONFIGURE',
      "EXEC sp_configure N'cost threshold for parallelism', 40",
      'RECONFIGURE',
    ]);
    expect(
      parameterScript(
        ctx,
        { advancedShown: true },
        p('optimize for ad hoc workloads'),
        'on',
        'both',
      ).statements,
    ).toEqual(["EXEC sp_configure N'optimize for ad hoc workloads', 1", 'RECONFIGURE']);
    expect(parameterScript(ctx, list, p('MAXDOP'), '4', 'both').statements).toEqual([
      'ALTER DATABASE SCOPED CONFIGURATION SET MAXDOP = 4',
    ]);
    expect(
      parameterScript(ctx, list, p('LEGACY_CARDINALITY_ESTIMATION'), '1', 'both').statements,
    ).toEqual(['ALTER DATABASE SCOPED CONFIGURATION SET LEGACY_CARDINALITY_ESTIMATION = ON']);
    expect(
      parameterScript(ctx, list, p('ELEVATE_ONLINE'), 'when_supported', 'both').statements,
    ).toEqual(['ALTER DATABASE SCOPED CONFIGURATION SET ELEVATE_ONLINE = WHEN_SUPPORTED']);
    expect(canReset('sql-server', p('MAXDOP'))).toBe(false);
    expect(parameterScript(ctx, list, p('MAXDOP'), null, 'both').statements).toEqual([]);
  });

  it('MySQL et MariaDB : nombres sans guillemets, PERSIST et RESET PERSIST', () => {
    const mysql = readParameters('mysql', MYSQL);
    const ctx = { provider: 'mysql' as const, version: 8 };
    const p = (name: string) => byName(mysql.parameters, name);
    expect(parameterScript(ctx, mysql, p('max_connections'), '200', 'both').statements).toEqual([
      'SET PERSIST max_connections = 200',
    ]);
    expect(parameterScript(ctx, mysql, p('slow_query_log'), 'on', 'memory').statements).toEqual([
      'SET GLOBAL slow_query_log = ON',
    ]);
    expect(
      parameterScript(ctx, mysql, p('sql_mode'), 'STRICT_TRANS_TABLES', 'file').statements,
    ).toEqual(["SET PERSIST_ONLY sql_mode = 'STRICT_TRANS_TABLES'"]);
    expect(parameterScript(ctx, mysql, p('max_connections'), null, 'both').statements).toEqual([
      'RESET PERSIST IF EXISTS max_connections',
      'SET GLOBAL max_connections = DEFAULT',
    ]);
    expect(parameterScript(ctx, mysql, p('max_connections'), null, 'file').statements).toEqual([
      'RESET PERSIST IF EXISTS max_connections',
    ]);
    const maria = readParameters('mariadb', MARIADB);
    const m = { provider: 'mariadb' as const, version: 10 };
    expect(
      parameterScript(m, maria, byName(maria.parameters, 'binlog_format'), 'ROW', 'both')
        .statements,
    ).toEqual(["SET GLOBAL binlog_format = 'ROW'"]);
    expect(
      parameterScript(m, maria, byName(maria.parameters, 'max_connections'), null, 'both')
        .statements,
    ).toEqual(['SET GLOBAL max_connections = DEFAULT']);
    // Barre oblique inverse doublée pour MySQL.
    expect(
      parameterScript(
        m,
        maria,
        { ...byName(maria.parameters, 'datadir'), readOnly: false },
        'C:\\data',
        'both',
      ).statements[0],
    ).toBe("SET GLOBAL datadir = 'C:\\\\data'");
  });
});

describe('filtre', () => {
  it('cherche dans le nom, la valeur et la description', () => {
    const { parameters } = readParameters('postgres', PG);
    expect(filterParameters(parameters, { search: 'memory' }).map((p) => p.name)).toEqual([
      'shared_buffers',
      'work_mem',
    ]);
    expect(filterParameters(parameters, { search: '', modified: true }).map((p) => p.name)).toEqual(
      ['work_mem'],
    );
    expect(filterParameters(parameters, { search: '', pending: true }).map((p) => p.name)).toEqual([
      'wal_level',
    ]);
    expect(
      filterParameters(parameters, { search: 'work', category: 'Resource Usage / Memory' }).length,
    ).toBe(1);
  });
});

describe('outils', () => {
  it('découpe une liste sans couper les guillemets ni les parenthèses', () => {
    expect(splitList('"$user", public')).toEqual(['"$user"', 'public']);
    expect(splitList("LOCATION=/x VALID_FOR=(A,B), 'c,d'")).toEqual([
      'LOCATION=/x VALID_FOR=(A,B)',
      "'c,d'",
    ]);
    expect(splitList('')).toEqual(['']);
    expect(splitList('a,,b')).toEqual(['a', 'b']);
  });

  it('masque les secrets', () => {
    expect(maskSecrets("ALTER USER x IDENTIFIED BY 'p@ss'", ["'p@ss'", 'p@ss'])).toBe(
      'ALTER USER x IDENTIFIED BY ********',
    );
    expect(shownStatements({ statements: ['a s3cret b'], secrets: ['s3cret'] })).toEqual([
      'a ******** b',
    ]);
    expect(maskSecrets('rien', [''])).toBe('rien');
  });
});
