import { describe, expect, it } from 'vitest';
import type { CheckRow } from '../checkup/model';
import type { Provider } from '../types';
import { adminIdOf, shownStatements } from './model';
import { scramSha256 } from './scram';
import {
  attributeScript,
  canExpire,
  canLock,
  canSetPassword,
  createScript,
  dropScript,
  expireScript,
  filterPrincipals,
  grantScript,
  grantableRoles,
  lockScript,
  membersOf,
  membershipsSql,
  passwordProblem,
  passwordScript,
  principalsSql,
  readPrincipals,
  revokeScript,
  rolesOf,
  type Principal,
  type PrincipalList,
} from './users';

// Lignes relevées sur de vrais serveurs, réduites ; les scripts attendus y ont été exécutés.

const PG_PRINCIPALS: CheckRow[] = [
  {
    name: 'appli',
    can_login: 't',
    superuser: 'f',
    create_role: 'f',
    create_db: 't',
    replication: 'f',
    bypass_rls: 'f',
    valid_until: '2027-01-01 00:00',
    expired: 'f',
  },
  {
    name: 'Ancien',
    can_login: 't',
    superuser: 'f',
    create_role: 'f',
    create_db: 'f',
    replication: 'f',
    bypass_rls: 'f',
    valid_until: '2025-01-01 00:00',
    expired: 't',
  },
  {
    name: 'lecture',
    can_login: 'f',
    superuser: 'f',
    create_role: 'f',
    create_db: 'f',
    replication: 'f',
    bypass_rls: 'f',
    valid_until: null,
    expired: 'f',
  },
  {
    name: 'pg_monitor',
    can_login: 'f',
    superuser: 'f',
    create_role: 'f',
    create_db: 'f',
    replication: 'f',
    bypass_rls: 'f',
    valid_until: null,
    expired: 'f',
  },
  {
    name: 'pg_read_all_data',
    can_login: 'f',
    superuser: 'f',
    create_role: 'f',
    create_db: 'f',
    replication: 'f',
    bypass_rls: 'f',
    valid_until: null,
    expired: 'f',
  },
  {
    name: 'postgres',
    can_login: 't',
    superuser: 't',
    create_role: 't',
    create_db: 't',
    replication: 't',
    bypass_rls: 't',
    valid_until: null,
    expired: 'f',
  },
];
const PG_MEMBERSHIPS: CheckRow[] = [
  { member_name: 'appli', role_name: 'lecture', admin_option: 't' },
  { member_name: 'lecture', role_name: 'pg_read_all_data', admin_option: 'f' },
];

const MSSQL_PRINCIPALS: CheckRow[] = [
  {
    level: 'server',
    name: '##MS_PolicyEventProcessingLogin##',
    type: 'S',
    is_disabled: '1',
    created: '2026-12-02 23:10',
    default_schema: 'master',
    is_locked: '0',
    is_expired: '0',
    is_fixed_role: '0',
    principal_id: '256',
    login_name: null,
    authentication: 'SQL_LOGIN',
  },
  {
    level: 'server',
    name: 'appli',
    type: 'S',
    is_disabled: '0',
    created: '2026-12-17 16:40',
    default_schema: 'master',
    is_locked: '1',
    is_expired: '0',
    is_fixed_role: '0',
    principal_id: '264',
    login_name: null,
    authentication: 'SQL_LOGIN',
  },
  {
    level: 'server',
    name: 'BUILTIN\\Administrators',
    type: 'G',
    is_disabled: '0',
    created: '2026-12-02 23:12',
    default_schema: 'master',
    is_locked: null,
    is_expired: null,
    is_fixed_role: '0',
    principal_id: '259',
    login_name: null,
    authentication: 'WINDOWS_GROUP',
  },
  {
    level: 'server',
    name: 'dbcreator',
    type: 'R',
    is_disabled: '0',
    created: '2009-04-13 12:59',
    default_schema: null,
    is_locked: null,
    is_expired: null,
    is_fixed_role: '1',
    principal_id: '9',
    login_name: null,
    authentication: 'SERVER_ROLE',
  },
  {
    level: 'server',
    name: 'sa',
    type: 'S',
    is_disabled: '1',
    created: '2003-04-08 09:10',
    default_schema: 'master',
    is_locked: '0',
    is_expired: '0',
    is_fixed_role: '0',
    principal_id: '1',
    login_name: null,
    authentication: 'SQL_LOGIN',
  },
  {
    level: 'server',
    name: 'public',
    type: 'R',
    is_disabled: '0',
    created: '2009-04-13 12:59',
    default_schema: null,
    is_locked: null,
    is_expired: null,
    is_fixed_role: '0',
    principal_id: '2',
    login_name: null,
    authentication: 'SERVER_ROLE',
  },
  {
    level: 'database',
    name: 'appli',
    type: 'S',
    is_disabled: '0',
    created: '2026-12-17 16:40',
    default_schema: 'dbo',
    is_locked: '0',
    is_expired: '0',
    is_fixed_role: '0',
    principal_id: '6',
    login_name: 'appli',
    authentication: 'INSTANCE',
  },
  {
    level: 'database',
    name: 'db_datareader',
    type: 'R',
    is_disabled: '0',
    created: '2003-04-08 09:10',
    default_schema: null,
    is_locked: '0',
    is_expired: '0',
    is_fixed_role: '1',
    principal_id: '16390',
    login_name: null,
    authentication: 'NONE',
  },
  {
    level: 'database',
    name: 'dbo',
    type: 'S',
    is_disabled: '0',
    created: '2003-04-08 09:10',
    default_schema: 'dbo',
    is_locked: '0',
    is_expired: '0',
    is_fixed_role: '0',
    principal_id: '1',
    login_name: 'sa',
    authentication: 'INSTANCE',
  },
  {
    level: 'database',
    name: 'lecteurs',
    type: 'R',
    is_disabled: '0',
    created: '2026-12-17 16:35',
    default_schema: null,
    is_locked: '0',
    is_expired: '0',
    is_fixed_role: '0',
    principal_id: '7',
    login_name: null,
    authentication: 'NONE',
  },
  {
    level: 'database',
    name: 'rapports',
    type: 'A',
    is_disabled: '0',
    created: '2026-12-17 16:35',
    default_schema: 'dbo',
    is_locked: '0',
    is_expired: '0',
    is_fixed_role: '0',
    principal_id: '8',
    login_name: null,
    authentication: 'NONE',
  },
];
const MSSQL_MEMBERSHIPS: CheckRow[] = [
  { level: 'server', member_name: 'sa', role_name: 'sysadmin', admin_option: '0' },
  { level: 'server', member_name: 'appli', role_name: 'dbcreator', admin_option: '0' },
  { level: 'database', member_name: 'appli', role_name: 'lecteurs', admin_option: '0' },
];

const ORA_PRINCIPALS: CheckRow[] = [
  {
    kind: 'user',
    name: 'APP',
    account_status: 'OPEN',
    expires: null,
    created: '2026-12-17 13:20',
    last_login: '2026-12-17 13:24',
    profile: 'DEFAULT',
    authentication_type: 'PASSWORD',
    default_tablespace: 'USERS',
    oracle_maintained: 'N',
  },
  {
    kind: 'user',
    name: 'DBSNMP',
    account_status: 'LOCKED',
    expires: null,
    created: '2026-10-17 10:00',
    last_login: null,
    profile: 'DEFAULT',
    authentication_type: 'NONE',
    default_tablespace: 'SYSAUX',
    oracle_maintained: 'Y',
  },
  {
    kind: 'user',
    name: 'Mixte',
    account_status: 'EXPIRED(GRACE)',
    expires: '2026-12-20 10:00',
    created: '2026-12-01 09:00',
    last_login: null,
    profile: 'DEFAULT',
    authentication_type: 'PASSWORD',
    default_tablespace: 'USERS',
    oracle_maintained: 'N',
  },
  {
    kind: 'user',
    name: 'OPS$JEAN',
    account_status: 'EXPIRED & LOCKED',
    expires: null,
    created: '2026-12-01 09:00',
    last_login: null,
    profile: 'DEFAULT',
    authentication_type: 'EXTERNAL',
    default_tablespace: 'USERS',
    oracle_maintained: 'N',
  },
  {
    kind: 'role',
    name: 'DBA',
    account_status: null,
    expires: null,
    created: null,
    last_login: null,
    profile: null,
    authentication_type: 'NONE',
    default_tablespace: null,
    oracle_maintained: 'Y',
  },
  {
    kind: 'role',
    name: 'LECTURE',
    account_status: null,
    expires: null,
    created: null,
    last_login: null,
    profile: null,
    authentication_type: 'NONE',
    default_tablespace: null,
    oracle_maintained: 'N',
  },
];
const ORA_MEMBERSHIPS: CheckRow[] = [
  { member_name: 'APP', role_name: 'LECTURE', admin_option: 'YES' },
  { member_name: 'SYSTEM', role_name: 'DBA', admin_option: 'NO' },
];

const MARIA_PRINCIPALS: CheckRow[] = [
  {
    user_name: 'appli',
    host_name: '%',
    is_role: 'N',
    password_expired: 'N',
    account_locked: '1',
    plugin: 'mysql_native_password',
  },
  {
    user_name: 'lecture',
    host_name: '',
    is_role: 'Y',
    password_expired: 'N',
    account_locked: null,
    plugin: '',
  },
  {
    user_name: 'mariadb.sys',
    host_name: 'localhost',
    is_role: 'N',
    password_expired: 'Y',
    account_locked: '1',
    plugin: 'mysql_native_password',
  },
  {
    user_name: 'root',
    host_name: 'localhost',
    is_role: 'N',
    password_expired: 'N',
    account_locked: null,
    plugin: 'mysql_native_password',
  },
];
const MARIA_MEMBERSHIPS: CheckRow[] = [
  {
    member_user: 'appli',
    member_host: '%',
    role_user: 'lecture',
    role_host: '',
    admin_option: 'Y',
  },
];

const MYSQL_PRINCIPALS: CheckRow[] = [
  {
    user_name: 'appli',
    host_name: '%',
    account_locked: 'Y',
    password_expired: 'N',
    password_changed: '2026-12-17 16:36',
    plugin: 'caching_sha2_password',
    is_role: '0',
  },
  {
    user_name: 'lecture',
    host_name: '%',
    account_locked: 'Y',
    password_expired: 'Y',
    password_changed: '2026-12-17 16:36',
    plugin: 'caching_sha2_password',
    is_role: '1',
  },
  {
    user_name: 'mysql.sys',
    host_name: 'localhost',
    account_locked: 'Y',
    password_expired: 'N',
    password_changed: '2026-12-17 16:35',
    plugin: 'caching_sha2_password',
    is_role: '0',
  },
  {
    user_name: 'root',
    host_name: '%',
    account_locked: 'N',
    password_expired: 'N',
    password_changed: '2026-12-17 16:35',
    plugin: 'caching_sha2_password',
    is_role: '0',
  },
];
const MYSQL_MEMBERSHIPS: CheckRow[] = [
  {
    member_user: 'appli',
    member_host: '%',
    role_user: 'lecture',
    role_host: '%',
    admin_option: 'Y',
  },
];

const find = (list: PrincipalList, name: string, level?: string): Principal =>
  list.principals.find((p) => p.name === name && (!level || p.level === level))!;

describe('requêtes', () => {
  it('sont marquées pour chaque base', () => {
    for (const provider of ['postgres', 'sql-server', 'oracle', 'mysql', 'mariadb'] as const) {
      expect(adminIdOf(principalsSql({ provider, version: null }))).toBe('principals');
      expect(adminIdOf(membershipsSql({ provider, version: null }))).toBe('memberships');
    }
    expect(principalsSql({ provider: 'oracle', version: 11 })).toContain('NULL AS last_login');
  });
});

describe('lecture', () => {
  it('PostgreSQL : un utilisateur est un rôle qui se connecte', () => {
    const list = readPrincipals('postgres', PG_PRINCIPALS, PG_MEMBERSHIPS);
    expect(find(list, 'appli')).toMatchObject({
      kind: 'user',
      attributes: ['createDb'],
      expires: '2027-01-01 00:00',
      expired: false,
      system: false,
    });
    expect(find(list, 'Ancien')).toMatchObject({ expired: true, sqlName: '"Ancien"' });
    expect(find(list, 'lecture').kind).toBe('role');
    expect(find(list, 'pg_monitor').system).toBe(true);
    expect(find(list, 'postgres').attributes).toEqual([
      'superuser',
      'createRole',
      'createDb',
      'replication',
      'bypassRls',
    ]);
    expect(rolesOf(list, find(list, 'appli'))).toEqual([
      { member: 'appli', role: 'lecture', admin: true, level: 'server' },
    ]);
    expect(membersOf(list, find(list, 'lecture')).map((m) => m.member)).toEqual(['appli']);
    // Ordre des noms sans casse.
    expect(list.principals.map((p) => p.name).slice(0, 3)).toEqual(['Ancien', 'appli', 'lecture']);
  });

  it('SQL Server : connexions et rôles du serveur, puis ceux de la base', () => {
    const list = readPrincipals('sql-server', MSSQL_PRINCIPALS, MSSQL_MEMBERSHIPS);
    expect(list.principals.map((p) => `${p.level}:${p.name}`)).toEqual([
      'server:##MS_PolicyEventProcessingLogin##',
      'server:appli',
      'server:BUILTIN\\Administrators',
      'server:dbcreator',
      'server:public',
      'server:sa',
      'database:appli',
      'database:db_datareader',
      'database:dbo',
      'database:lecteurs',
      'database:rapports',
    ]);
    expect(find(list, 'appli', 'server')).toMatchObject({
      locked: true,
      status: 'LOCKED',
      system: false,
      authentication: 'SQL_LOGIN',
    });
    expect(find(list, 'sa')).toMatchObject({ locked: true, status: 'DISABLED', system: false });
    expect(find(list, 'BUILTIN\\Administrators')).toMatchObject({
      system: true,
      sqlName: '[BUILTIN\\Administrators]',
    });
    expect(find(list, '##MS_PolicyEventProcessingLogin##').system).toBe(true);
    expect(find(list, 'dbcreator')).toMatchObject({ kind: 'role', system: true });
    expect(find(list, 'appli', 'database')).toMatchObject({ login: 'appli', defaultSchema: 'dbo' });
    expect(find(list, 'dbo').system).toBe(true);
    expect(find(list, 'rapports')).toMatchObject({ kind: 'role', status: 'APPLICATION_ROLE' });
    expect(rolesOf(list, find(list, 'appli', 'database')).map((m) => m.role)).toEqual(['lecteurs']);
    expect(rolesOf(list, find(list, 'appli', 'server')).map((m) => m.role)).toEqual(['dbcreator']);
  });

  it('Oracle : état du compte et comptes maintenus par Oracle', () => {
    const list = readPrincipals('oracle', ORA_PRINCIPALS, ORA_MEMBERSHIPS);
    expect(find(list, 'APP')).toMatchObject({
      locked: false,
      expired: false,
      status: null,
      lastLogin: '2026-12-17 13:24',
      profile: 'DEFAULT',
      defaultSchema: 'USERS',
    });
    expect(find(list, 'Mixte')).toMatchObject({
      expired: true,
      status: 'EXPIRED(GRACE)',
      sqlName: '"Mixte"',
    });
    expect(find(list, 'OPS$JEAN')).toMatchObject({ locked: true, expired: true });
    expect(find(list, 'DBSNMP').system).toBe(true);
    expect(find(list, 'LECTURE')).toMatchObject({ kind: 'role', system: false });
    expect(rolesOf(list, find(list, 'APP'))[0]).toMatchObject({ role: 'LECTURE', admin: true });
  });

  it('MariaDB : comptes avec hôte, rôles sans', () => {
    const list = readPrincipals('mariadb', MARIA_PRINCIPALS, MARIA_MEMBERSHIPS);
    expect(find(list, 'appli@%')).toMatchObject({
      kind: 'user',
      locked: true,
      sqlName: "'appli'@'%'",
      account: { user: 'appli', host: '%' },
    });
    expect(find(list, 'lecture')).toMatchObject({ kind: 'role', sqlName: 'lecture' });
    expect(find(list, 'mariadb.sys@localhost').system).toBe(true);
    expect(rolesOf(list, find(list, 'appli@%'))).toEqual([
      { member: 'appli@%', role: 'lecture', admin: true, level: 'server' },
    ]);
  });

  it('MySQL : un rôle est un compte', () => {
    const list = readPrincipals('mysql', MYSQL_PRINCIPALS, MYSQL_MEMBERSHIPS);
    expect(find(list, 'lecture@%')).toMatchObject({
      kind: 'role',
      locked: false,
      expired: false,
      sqlName: "'lecture'@'%'",
    });
    expect(find(list, 'appli@%')).toMatchObject({ locked: true });
    expect(find(list, 'mysql.sys@localhost').system).toBe(true);
    expect(membersOf(list, find(list, 'lecture@%')).map((m) => m.member)).toEqual(['appli@%']);
  });
});

describe('liste', () => {
  it('filtre par sorte, nom et comptes du serveur', () => {
    const list = readPrincipals('postgres', PG_PRINCIPALS, PG_MEMBERSHIPS);
    const names = (filter: Parameters<typeof filterPrincipals>[1]) =>
      filterPrincipals(list.principals, filter).map((p) => p.name);
    expect(names({ search: '', kind: 'all', system: false })).toEqual([
      'Ancien',
      'appli',
      'lecture',
      'postgres',
    ]);
    expect(names({ search: '', kind: 'role', system: true })).toEqual([
      'lecture',
      'pg_monitor',
      'pg_read_all_data',
    ]);
    expect(names({ search: 'APP', kind: 'all', system: true })).toEqual(['appli']);
  });

  it('propose les rôles pas encore accordés, au même niveau', () => {
    const pg = readPrincipals('postgres', PG_PRINCIPALS, PG_MEMBERSHIPS);
    expect(grantableRoles(pg, find(pg, 'appli')).map((r) => r.name)).toEqual([
      'pg_monitor',
      'pg_read_all_data',
    ]);
    expect(grantableRoles(pg, find(pg, 'lecture')).map((r) => r.name)).toEqual(['pg_monitor']);
    const ms = readPrincipals('sql-server', MSSQL_PRINCIPALS, MSSQL_MEMBERSHIPS);
    // Un rôle d'application (« rapports ») n'a pas de membres.
    expect(grantableRoles(ms, find(ms, 'appli', 'database')).map((r) => r.name)).toEqual([
      'db_datareader',
    ]);
    // « public » ne s'accorde pas.
    expect(grantableRoles(ms, find(ms, 'sa')).map((r) => r.name)).toEqual(['dbcreator']);
  });
});

describe('scripts (essayés sur les vrais serveurs)', () => {
  const pg = readPrincipals('postgres', PG_PRINCIPALS, PG_MEMBERSHIPS);
  const ms = readPrincipals('sql-server', MSSQL_PRINCIPALS, MSSQL_MEMBERSHIPS);
  const ora = readPrincipals('oracle', ORA_PRINCIPALS, ORA_MEMBERSHIPS);
  const maria = readPrincipals('mariadb', MARIA_PRINCIPALS, MARIA_MEMBERSHIPS);
  const my = readPrincipals('mysql', MYSQL_PRINCIPALS, MYSQL_MEMBERSHIPS);
  const ctx = (provider: Provider) => ({ provider, version: null });

  it('création, rôles accordés tout de suite, secrets masqués', () => {
    const verifier = 'SCRAM-SHA-256$4096:c2FsdA==$a2V5:c2Vy';
    const created = createScript(ctx('postgres'), {
      kind: 'user',
      name: 'Rapports',
      password: verifier,
      roles: [find(pg, 'lecture')],
    });
    expect(created.statements).toEqual([
      `CREATE ROLE "Rapports" LOGIN PASSWORD '${verifier}'`,
      'GRANT lecture TO "Rapports"',
    ]);
    expect(shownStatements(created)[0]).toBe('CREATE ROLE "Rapports" LOGIN PASSWORD ********');
    expect(
      createScript(ctx('sql-server'), {
        kind: 'user',
        name: 'rapports',
        password: "C'est!2026",
        connect: true,
        roles: [find(ms, 'lecteurs')],
      }).statements,
    ).toEqual([
      "CREATE LOGIN rapports WITH PASSWORD = N'C''est!2026'",
      'CREATE USER rapports FOR LOGIN rapports',
      'ALTER ROLE lecteurs ADD MEMBER rapports',
    ]);
    const oracle = createScript(ctx('oracle'), {
      kind: 'user',
      name: 'rapports',
      password: 'Essai!2026x',
      connect: true,
    });
    expect(oracle.statements).toEqual([
      'CREATE USER RAPPORTS IDENTIFIED BY "Essai!2026x"',
      'GRANT CREATE SESSION TO RAPPORTS',
    ]);
    expect(shownStatements(oracle)[0]).toBe('CREATE USER RAPPORTS IDENTIFIED BY ********');
    expect(
      createScript(ctx('mysql'), { kind: 'user', name: 'rapports', host: '10.0.%', password: 'x' })
        .statements,
    ).toEqual(["CREATE USER 'rapports'@'10.0.%' IDENTIFIED BY 'x'"]);
    expect(createScript(ctx('mysql'), { kind: 'role', name: 'lecture' }).statements).toEqual([
      "CREATE ROLE 'lecture'@'%'",
    ]);
    expect(createScript(ctx('mariadb'), { kind: 'role', name: 'lecture' }).statements).toEqual([
      'CREATE ROLE lecture',
    ]);
    expect(createScript(ctx('postgres'), { kind: 'role', name: 'lecture' }).secrets).toEqual([]);
  });

  it('suppression', () => {
    expect(dropScript(ctx('postgres'), find(pg, 'appli')).statements).toEqual(['DROP ROLE appli']);
    expect(dropScript(ctx('sql-server'), find(ms, 'appli', 'server')).statements).toEqual([
      'DROP LOGIN appli',
    ]);
    expect(dropScript(ctx('sql-server'), find(ms, 'appli', 'database')).statements).toEqual([
      'DROP USER appli',
    ]);
    expect(dropScript(ctx('sql-server'), find(ms, 'lecteurs')).statements).toEqual([
      'DROP ROLE lecteurs',
    ]);
    expect(dropScript(ctx('sql-server'), find(ms, 'rapports')).statements).toEqual([
      'DROP APPLICATION ROLE rapports',
    ]);
    expect(dropScript(ctx('sql-server'), find(ms, 'dbcreator')).statements).toEqual([
      'DROP SERVER ROLE dbcreator',
    ]);
    expect(dropScript(ctx('oracle'), find(ora, 'APP')).statements).toEqual(['DROP USER APP']);
    expect(dropScript(ctx('oracle'), find(ora, 'LECTURE')).statements).toEqual([
      'DROP ROLE LECTURE',
    ]);
    expect(dropScript(ctx('mysql'), find(my, 'appli@%')).statements).toEqual([
      "DROP USER 'appli'@'%'",
    ]);
  });

  it('verrouillage', () => {
    expect(lockScript(ctx('postgres'), find(pg, 'appli'), true).statements).toEqual([
      'ALTER ROLE appli NOLOGIN',
    ]);
    expect(lockScript(ctx('sql-server'), find(ms, 'sa'), false).statements).toEqual([
      'ALTER LOGIN sa ENABLE',
    ]);
    // Verrouillée par la politique des mots de passe : CHECK_POLICY coupé puis remis.
    expect(lockScript(ctx('sql-server'), find(ms, 'appli', 'server'), false).statements).toEqual([
      'ALTER LOGIN appli ENABLE',
      'ALTER LOGIN appli WITH CHECK_POLICY = OFF',
      'ALTER LOGIN appli WITH CHECK_POLICY = ON',
    ]);
    expect(lockScript(ctx('oracle'), find(ora, 'APP'), true).statements).toEqual([
      'ALTER USER APP ACCOUNT LOCK',
    ]);
    expect(lockScript(ctx('mariadb'), find(maria, 'appli@%'), false).statements).toEqual([
      "ALTER USER 'appli'@'%' ACCOUNT UNLOCK",
    ]);
    expect(canLock('sql-server', find(ms, 'appli', 'database'))).toBe(false);
    expect(canLock('oracle', find(ora, 'LECTURE'))).toBe(false);
  });

  it('mot de passe et expiration', () => {
    expect(
      passwordScript(ctx('sql-server'), find(ms, 'appli', 'server'), 'N0uveau!x', true),
    ).toEqual({
      statements: ["ALTER LOGIN appli WITH PASSWORD = N'N0uveau!x' UNLOCK"],
      secrets: ["N'N0uveau!x'", 'N0uveau!x'],
    });
    expect(passwordScript(ctx('oracle'), find(ora, 'APP'), 'N0uveau!x').statements).toEqual([
      'ALTER USER APP IDENTIFIED BY "N0uveau!x"',
    ]);
    expect(passwordScript(ctx('mysql'), find(my, 'appli@%'), 'a\\b', true).statements).toEqual([
      "ALTER USER 'appli'@'%' IDENTIFIED BY 'a\\\\b' ACCOUNT UNLOCK",
    ]);
    expect(canSetPassword('sql-server', find(ms, 'BUILTIN\\Administrators'))).toBe(false);
    expect(canSetPassword('sql-server', find(ms, 'appli', 'database'))).toBe(false);
    expect(canSetPassword('oracle', find(ora, 'OPS$JEAN'))).toBe(false);
    expect(passwordProblem('oracle', 'a"b')).toBe('quote');
    expect(passwordProblem('postgres', '')).toBe('empty');
    expect(passwordProblem('mysql', 'a"b')).toBeNull();
    expect(expireScript(ctx('oracle'), find(ora, 'APP')).statements).toEqual([
      'ALTER USER APP PASSWORD EXPIRE',
    ]);
    expect(canExpire('oracle', find(ora, 'Mixte'))).toBe(false);
    expect(canExpire('postgres', find(pg, 'appli'))).toBe(false);
  });

  it('rôles accordés et retirés, attributs de PostgreSQL', () => {
    expect(
      grantScript(ctx('postgres'), find(pg, 'lecture'), find(pg, 'appli'), true).statements,
    ).toEqual(['GRANT lecture TO appli WITH ADMIN OPTION']);
    expect(
      grantScript(ctx('sql-server'), find(ms, 'dbcreator'), find(ms, 'appli', 'server'), true)
        .statements,
    ).toEqual(['ALTER SERVER ROLE dbcreator ADD MEMBER appli']);
    expect(
      revokeScript(ctx('sql-server'), find(ms, 'lecteurs'), find(ms, 'appli', 'database'))
        .statements,
    ).toEqual(['ALTER ROLE lecteurs DROP MEMBER appli']);
    expect(
      revokeScript(ctx('mariadb'), find(maria, 'lecture'), find(maria, 'appli@%')).statements,
    ).toEqual(["REVOKE lecture FROM 'appli'@'%'"]);
    expect(
      grantScript(ctx('mysql'), find(my, 'lecture@%'), find(my, 'appli@%'), false).statements,
    ).toEqual(["GRANT 'lecture'@'%' TO 'appli'@'%'"]);
    expect(attributeScript(find(pg, 'appli'), 'createDb', false).statements).toEqual([
      'ALTER ROLE appli NOCREATEDB',
    ]);
    expect(attributeScript(find(pg, 'appli'), 'bypassRls', true).statements).toEqual([
      'ALTER ROLE appli BYPASSRLS',
    ]);
  });
});

describe('empreinte SCRAM-SHA-256', () => {
  it('suit RFC 5802 (valeur calculée à part avec node:crypto, et acceptée par PostgreSQL 16)', async () => {
    const salt = new Uint8Array(16).map((_, i) => i * 7);
    expect(await scramSha256('Été!2026x', salt)).toBe(
      'SCRAM-SHA-256$4096:AAcOFRwjKjE4P0ZNVFtiaQ==$vuDMoOZQs5PfPUftLUIHA2fuWba7Fri9+tLCgRZbddw=:YGjdA/vmoEYti0V/qGteybjCtRJEREPpuzcP/EWal34=',
    );
  });

  it('tire un sel différent à chaque fois', async () => {
    const a = await scramSha256('x');
    const b = await scramSha256('x');
    expect(a).toMatch(
      /^SCRAM-SHA-256\$4096:[A-Za-z0-9+/=]{24}\$[A-Za-z0-9+/=]{44}:[A-Za-z0-9+/=]{44}$/,
    );
    expect(a).not.toBe(b);
  });
});
