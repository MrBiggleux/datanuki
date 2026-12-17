import { describe, expect, it } from 'vitest';
import type { CheckRow } from '../checkup/model';
import { adminIdOf } from './model';
import {
  addFileScript,
  canAddFile,
  fileDraft,
  fileDraftProblem,
  fileScript,
  fillRatio,
  MIB,
  newFileDraft,
  readStorage,
  storageItemsSql,
  storageSql,
  tablespaceTemplate,
} from './storage';

// Lignes relevées sur de vrais serveurs (Oracle 23ai dans une PDB, SQL Server 2022 sur la base
// Ventes, PostgreSQL 16, MySQL 8.4, MariaDB 10.11).

const ORA_GROUPS: CheckRow[] = [
  {
    name: 'DONNEES_APP',
    contents: 'PERMANENT',
    status: 'ONLINE',
    bigfile: 'YES',
    used_bytes: '6356992',
    max_bytes: '209715200',
  },
  {
    name: 'SYSTEM',
    contents: 'PERMANENT',
    status: 'ONLINE',
    bigfile: 'YES',
    used_bytes: '304742400',
    max_bytes: '21932000000',
  },
  {
    name: 'TEMP',
    contents: 'TEMPORARY',
    status: 'ONLINE',
    bigfile: 'NO',
    used_bytes: '0',
    max_bytes: '21655000000',
  },
  {
    name: 'UNDOTBS1',
    contents: 'UNDO',
    status: 'ONLINE',
    bigfile: 'YES',
    used_bytes: '10878976',
    max_bytes: '35184000000000',
  },
  {
    name: 'USERS',
    contents: 'PERMANENT',
    status: 'ONLINE',
    bigfile: 'NO',
    used_bytes: '65536',
    max_bytes: '21619000000',
  },
];

const ORA_FILES: CheckRow[] = [
  {
    kind: 'data',
    tablespace_name: 'DONNEES_APP',
    file_id: '25',
    file_name: '/opt/oracle/product/26ai/dbhomeFree/dbs/donnees_app01.dbf',
    bytes: '20971520',
    maxbytes: '209715200',
    maxblocks: '25600',
    autoextensible: 'YES',
    increment_bytes: '10485760',
    status: 'AVAILABLE',
    used_bytes: '6356992',
  },
  {
    kind: 'data',
    tablespace_name: 'SYSTEM',
    file_id: '21',
    file_name: '/opt/oracle/oradata/FREE/FREEPDB1/system01.dbf',
    bytes: '314441728',
    maxbytes: '35184372064256',
    maxblocks: '4294967293',
    autoextensible: 'YES',
    increment_bytes: '10485760',
    status: 'AVAILABLE',
    used_bytes: '304742400',
  },
  {
    kind: 'temp',
    tablespace_name: 'TEMP',
    file_id: '3',
    file_name: '/opt/oracle/oradata/FREE/FREEPDB1/temp01.dbf',
    bytes: '10485760',
    maxbytes: '34359721984',
    maxblocks: '4194302',
    autoextensible: 'YES',
    increment_bytes: '10485760',
    status: 'ONLINE',
    used_bytes: null,
  },
  {
    kind: 'data',
    tablespace_name: 'USERS',
    file_id: '24',
    file_name: '/opt/oracle/oradata/FREE/FREEPDB1/users01.dbf',
    bytes: '1048576',
    maxbytes: '0',
    maxblocks: '0',
    autoextensible: 'NO',
    increment_bytes: '0',
    status: 'AVAILABLE',
    used_bytes: '65536',
  },
];

const MS_FILES: CheckRow[] = [
  {
    database_name: 'Ventes',
    file_id: '1',
    logical_name: 'Ventes',
    physical_name: '/var/opt/mssql/data/Ventes.mdf',
    type_desc: 'ROWS',
    filegroup: 'PRIMARY',
    state_desc: 'ONLINE',
    size_bytes: '8388608',
    used_bytes: '4194304',
    max_bytes: '-1',
    growth: '8192',
    is_percent_growth: '0',
  },
  {
    database_name: 'Ventes',
    file_id: '2',
    logical_name: 'Ventes_log',
    physical_name: '/var/opt/mssql/data/Ventes_log.ldf',
    type_desc: 'LOG',
    filegroup: null,
    state_desc: 'ONLINE',
    size_bytes: '8388608',
    used_bytes: '1703936',
    max_bytes: '2199023255552',
    growth: '10',
    is_percent_growth: '1',
  },
  {
    database_name: 'Ventes',
    file_id: '3',
    logical_name: 'Ventes_primary02',
    physical_name: '/var/opt/mssql/data/Ventes_primary02.ndf',
    type_desc: 'ROWS',
    filegroup: 'PRIMARY',
    state_desc: 'ONLINE',
    size_bytes: '20971520',
    used_bytes: '0',
    max_bytes: '104857600',
    growth: '0',
    is_percent_growth: '0',
  },
];

const PG_GROUPS: CheckRow[] = [
  { name: 'pg_default', owner: 'postgres', location: null, used_bytes: '23226941' },
  { name: 'pg_global', owner: 'postgres', location: null, used_bytes: '578064' },
  { name: 'archives', owner: 'app', location: '/srv/archives', used_bytes: null },
];
const PG_DATABASES: CheckRow[] = [
  { name: 'postgres', tablespace: 'pg_default', size_bytes: '7937047' },
  { name: 'ventes', tablespace: 'pg_default', size_bytes: '15289894' },
];

const MY_GROUPS: CheckRow[] = [
  {
    name: 'boutique',
    tables: '2',
    data_bytes: '32768',
    index_bytes: '16384',
    free_bytes: '150994944',
  },
  { name: 'mysql', tables: '38', data_bytes: '7897088', index_bytes: '360448', free_bytes: '0' },
];
const MY_TABLES: CheckRow[] = [
  {
    table_schema: 'boutique',
    table_name: 'paniers',
    engine: 'InnoDB',
    table_rows: '120',
    data_bytes: '16384',
    index_bytes: '16384',
    free_bytes: '150994944',
  },
  {
    table_schema: 'boutique',
    table_name: 'clients',
    engine: 'InnoDB',
    table_rows: '6',
    data_bytes: '16384',
    index_bytes: '0',
    free_bytes: '150994944',
  },
];

describe('requêtes', () => {
  it('sont marquées', () => {
    for (const provider of ['oracle', 'postgres', 'mysql'] as const) {
      expect(adminIdOf(storageSql({ provider, version: null }))).toBe('storage');
    }
    for (const provider of ['oracle', 'postgres', 'mysql', 'sql-server'] as const) {
      expect(adminIdOf(storageItemsSql({ provider, version: null }))).toBe('storageFiles');
    }
    // SQL Server : groupes tirés des fichiers.
    expect(storageSql({ provider: 'sql-server', version: 16 })).toBe('');
  });
});

describe('lecture', () => {
  it('Oracle : tablespaces, fichiers, sans limite d’après maxblocks', () => {
    const { groups } = readStorage('oracle', ORA_GROUPS, ORA_FILES);
    const [app, system, temp, undo, users] = groups;
    expect(app).toMatchObject({
      kind: 'permanent',
      used: 6356992,
      size: 20971520,
      max: 209715200,
      bigfile: true,
      system: false,
    });
    expect(app.items[0]).toMatchObject({
      id: 'data:25',
      kind: 'data',
      max: 209715200,
      unlimited: false,
      growth: { bytes: 10485760 },
    });
    expect(system).toMatchObject({ system: true });
    expect(system.items[0].unlimited).toBe(true);
    expect(temp).toMatchObject({ kind: 'temporary' });
    expect(temp.items[0]).toMatchObject({ kind: 'temp', unlimited: true, used: null });
    expect(undo).toMatchObject({ kind: 'undo', items: [] });
    // Sans extension automatique : la taille est le maximum.
    expect(users.items[0]).toMatchObject({ max: 1048576, unlimited: false, growth: {} });
  });

  it('SQL Server : groupes de fichiers, journal à la fin, croissance en pages ou pour cent', () => {
    const storage = readStorage('sql-server', [], MS_FILES);
    expect(storage.database).toBe('Ventes');
    const [primary, log] = storage.groups;
    expect(primary).toMatchObject({
      name: 'PRIMARY',
      kind: 'filegroup',
      used: 4194304,
      size: 29360128,
      max: null,
    });
    expect(primary.items[0]).toMatchObject({
      logical: 'Ventes',
      unlimited: true,
      growth: { bytes: 64 * MIB },
    });
    expect(primary.items[1]).toMatchObject({ max: 104857600, growth: {} });
    // Journal : 2 Tio vaut « sans limite ».
    expect(log).toMatchObject({ name: 'LOG', kind: 'log', max: null });
    expect(log.items[0]).toMatchObject({ kind: 'log', unlimited: true, growth: { percent: 10 } });
  });

  it('PostgreSQL : tablespaces et bases', () => {
    const { groups } = readStorage('postgres', PG_GROUPS, PG_DATABASES);
    expect(groups[0]).toMatchObject({ system: true, used: 23226941, location: null });
    expect(groups[0].items.map((d) => [d.name, d.size])).toEqual([
      ['postgres', 7937047],
      ['ventes', 15289894],
    ]);
    // Taille non lisible sans droit : inconnue, pas zéro.
    expect(groups[2]).toMatchObject({ system: false, used: null, location: '/srv/archives' });
  });

  it('MySQL : schémas et tables, DATA_FREE partagé non additionné', () => {
    const { groups } = readStorage('mysql', MY_GROUPS, MY_TABLES);
    expect(groups[0]).toMatchObject({ kind: 'schema', used: 49152, size: 49152, system: false });
    expect(groups[0].items[0]).toMatchObject({
      id: 'boutique.paniers',
      kind: 'table',
      size: 32768,
      rows: 120,
      engine: 'InnoDB',
      free: 150994944,
    });
    expect(groups[1].system).toBe(true);
  });

  it('part occupée', () => {
    expect(fillRatio({ used: 50, size: 100, max: 200 })).toBe(0.25);
    expect(fillRatio({ used: 50, size: 100, max: null })).toBe(0.5);
    expect(fillRatio({ used: null, size: 100, max: null })).toBeNull();
    expect(fillRatio({ used: 10, size: 0, max: null })).toBeNull();
  });
});

describe('modification des fichiers', () => {
  const ora = { provider: 'oracle' as const, version: 23 };
  const oracle = readStorage('oracle', ORA_GROUPS, ORA_FILES);
  const ms = { provider: 'sql-server' as const, version: 16 };
  const mssql = readStorage('sql-server', [], MS_FILES);

  it('brouillon tiré du fichier', () => {
    expect(fileDraft(oracle.groups[0].items[0])).toEqual({
      size: null,
      autoextend: true,
      next: 10,
      nextPercent: false,
      max: 200,
    });
    expect(fileDraft(mssql.groups[1].items[0])).toMatchObject({
      next: 10,
      nextPercent: true,
      max: null,
    });
    expect(fileDraft(oracle.groups[4].items[0])).toMatchObject({ autoextend: false, next: 64 });
  });

  it('Oracle : seulement ce qui change', () => {
    const item = oracle.groups[0].items[0];
    const draft = fileDraft(item);
    expect(fileScript(ora, oracle, item, draft).statements).toEqual([]);
    expect(fileScript(ora, oracle, item, { ...draft, size: 50 }).statements).toEqual([
      "ALTER DATABASE DATAFILE '/opt/oracle/product/26ai/dbhomeFree/dbs/donnees_app01.dbf' RESIZE 50M",
    ]);
    expect(fileScript(ora, oracle, item, { ...draft, max: null }).statements).toEqual([
      "ALTER DATABASE DATAFILE '/opt/oracle/product/26ai/dbhomeFree/dbs/donnees_app01.dbf' AUTOEXTEND ON NEXT 10M MAXSIZE UNLIMITED",
    ]);
    const temp = oracle.groups[2].items[0];
    expect(
      fileScript(ora, oracle, temp, { ...fileDraft(temp), autoextend: false }).statements,
    ).toEqual([
      "ALTER DATABASE TEMPFILE '/opt/oracle/oradata/FREE/FREEPDB1/temp01.dbf' AUTOEXTEND OFF",
    ]);
  });

  it('SQL Server : une instruction par option', () => {
    const item = mssql.groups[0].items[0];
    const draft = fileDraft(item);
    expect(
      fileScript(ms, mssql, item, { ...draft, size: 20, next: 8, max: 1024 }).statements,
    ).toEqual([
      "ALTER DATABASE Ventes MODIFY FILE (NAME = N'Ventes', SIZE = 20MB)",
      "ALTER DATABASE Ventes MODIFY FILE (NAME = N'Ventes', FILEGROWTH = 8MB)",
      "ALTER DATABASE Ventes MODIFY FILE (NAME = N'Ventes', MAXSIZE = 1024MB)",
    ]);
    expect(fileScript(ms, mssql, item, { ...draft, autoextend: false }).statements).toEqual([
      "ALTER DATABASE Ventes MODIFY FILE (NAME = N'Ventes', FILEGROWTH = 0)",
    ]);
  });

  it('saisies refusées', () => {
    const msItem = mssql.groups[0].items[0]; // 8 Mio
    const draft = fileDraft(msItem);
    expect(fileDraftProblem('sql-server', msItem, { ...draft, size: 8 })).toBe('shrink');
    expect(fileDraftProblem('sql-server', msItem, { ...draft, size: 9 })).toBeNull();
    const oraItem = oracle.groups[0].items[0]; // 20 Mio, max 200
    const oraDraft = fileDraft(oraItem);
    // Oracle réduit un fichier tant que l'espace est libre.
    expect(fileDraftProblem('oracle', oraItem, { ...oraDraft, size: 10 })).toBeNull();
    expect(fileDraftProblem('oracle', oraItem, { ...oraDraft, size: 0 })).toBe('shrink');
    expect(fileDraftProblem('oracle', oraItem, { ...oraDraft, next: 0 })).toBe('next');
    expect(fileDraftProblem('oracle', oraItem, { ...oraDraft, max: 10 })).toBe('max');
    expect(fileDraftProblem('oracle', oraItem, { ...oraDraft, size: 300 })).toBe('max');
  });
});

describe('ajout d’un fichier', () => {
  const oracle = readStorage('oracle', ORA_GROUPS, ORA_FILES);
  const mssql = readStorage('sql-server', [], MS_FILES);

  it('pas pour un tablespace bigfile ni d’annulation', () => {
    expect(canAddFile('oracle', oracle.groups[0])).toBe(false);
    expect(canAddFile('oracle', oracle.groups[3])).toBe(false);
    expect(canAddFile('oracle', oracle.groups[4])).toBe(true);
    expect(canAddFile('postgres', oracle.groups[4])).toBe(false);
  });

  it('Oracle : à côté du premier fichier, numéro suivant', () => {
    const users = oracle.groups[4];
    const draft = newFileDraft('oracle', users, oracle);
    expect(draft.path).toBe('/opt/oracle/oradata/FREE/FREEPDB1/users02.dbf');
    expect(addFileScript({ provider: 'oracle', version: 23 }, oracle, users, draft)).toEqual({
      statements: [
        "ALTER TABLESPACE USERS ADD DATAFILE '/opt/oracle/oradata/FREE/FREEPDB1/users02.dbf' SIZE 100M AUTOEXTEND ON NEXT 64M MAXSIZE UNLIMITED",
      ],
    });
    // Chemin vide : fichier géré par Oracle (OMF).
    const temp = oracle.groups[2];
    expect(
      addFileScript({ provider: 'oracle', version: 23 }, oracle, temp, {
        ...newFileDraft('oracle', temp, oracle),
        path: '',
        autoextend: false,
        size: 50,
      }).statements,
    ).toEqual(['ALTER TABLESPACE TEMP ADD TEMPFILE SIZE 50M']);
  });

  it('SQL Server : groupe de fichiers ou journal, nom libre', () => {
    const [primary, log] = mssql.groups;
    const draft = newFileDraft('sql-server', primary, mssql);
    // Ventes_primary02 existe déjà : numéro suivant libre.
    expect(draft).toMatchObject({
      path: '/var/opt/mssql/data/Ventes_primary03.ndf',
      logical: 'Ventes_primary03',
    });
    const ctx = { provider: 'sql-server' as const, version: 16 };
    expect(addFileScript(ctx, mssql, primary, { ...draft, max: 2048 }).statements).toEqual([
      "ALTER DATABASE Ventes ADD FILE (NAME = N'Ventes_primary03', FILENAME = N'/var/opt/mssql/data/Ventes_primary03.ndf', SIZE = 100MB, FILEGROWTH = 64MB, MAXSIZE = 2048MB) TO FILEGROUP [PRIMARY]",
    ]);
    const logDraft = newFileDraft('sql-server', log, mssql);
    expect(logDraft.path).toBe('/var/opt/mssql/data/Ventes_log02.ldf');
    expect(addFileScript(ctx, mssql, log, { ...logDraft, autoextend: false }).statements).toEqual([
      "ALTER DATABASE Ventes ADD LOG FILE (NAME = N'Ventes_log02', FILENAME = N'/var/opt/mssql/data/Ventes_log02.ldf', SIZE = 100MB, FILEGROWTH = 0)",
    ]);
  });

  it('modèles de nouveau tablespace', () => {
    expect(tablespaceTemplate('oracle')).toContain('CREATE TABLESPACE');
    expect(tablespaceTemplate('postgres')).toContain('LOCATION');
    expect(tablespaceTemplate('sql-server')).toContain('ADD FILEGROUP');
    expect(tablespaceTemplate('mysql')).toBe('');
  });
});
