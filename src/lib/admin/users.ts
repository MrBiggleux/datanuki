// Utilisateurs et rôles (#110, phase 3) : comptes et rôles du serveur (et de la base courante
// pour SQL Server), rôles accordés, et scripts des modifications : création, suppression,
// verrouillage, mot de passe, rôles accordés ou retirés, attributs de PostgreSQL. Requêtes et
// instructions essayées sur de vrais serveurs (PostgreSQL 16, SQL Server 2022, Oracle 23ai,
// MySQL 8.4, MariaDB 10.11) ; testé dans `users.test.ts`.

import { sqlString } from '../ddl/comment';
import { bool, text, type CheckRow } from '../checkup/model';
import { quoteIdent } from '../sql/ident';
import type { Provider } from '../types';
import { adminSql, type AdminContext, type AdminScript } from './model';

export type PrincipalKind = 'user' | 'role';

/** Attributs d'un rôle PostgreSQL (`ALTER ROLE … [NO]<attribut>`). */
export const PG_ATTRIBUTES = [
  'superuser',
  'createRole',
  'createDb',
  'replication',
  'bypassRls',
] as const;
export type PgAttribute = (typeof PG_ATTRIBUTES)[number];

const PG_KEYWORDS: Record<PgAttribute, string> = {
  superuser: 'SUPERUSER',
  createRole: 'CREATEROLE',
  createDb: 'CREATEDB',
  replication: 'REPLICATION',
  bypassRls: 'BYPASSRLS',
};

export interface Principal {
  /** Nom affiché (MySQL : `appli@%`). */
  name: string;
  /** Nom écrit dans les instructions (`"Appli"`, `[BUILTIN\Administrators]`, `'appli'@'%'`). */
  sqlName: string;
  kind: PrincipalKind;
  /** SQL Server : connexion ou rôle du serveur, utilisateur ou rôle de la base courante. */
  level: 'server' | 'database';
  /** Compte ou rôle fourni par le serveur (pg_*, ##MS_…##, maintenu par Oracle…). */
  system: boolean;
  /** Verrouillé ou désactivé : ne se connecte plus. */
  locked: boolean;
  /** Mot de passe expiré. */
  expired: boolean;
  /** Fin de validité du mot de passe ou du compte. */
  expires: string | null;
  created: string | null;
  lastLogin: string | null;
  /** État lu tel quel (Oracle : « EXPIRED(GRACE) »…). */
  status: string | null;
  /** Mode d'authentification (mot de passe, Windows, externe, greffon…). */
  authentication: string | null;
  /** Schéma ou base par défaut, tablespace par défaut (Oracle). */
  defaultSchema: string | null;
  profile: string | null;
  /** PostgreSQL : attributs du rôle. */
  attributes: PgAttribute[];
  /** PostgreSQL : le rôle se connecte (LOGIN). */
  canLogin: boolean;
  /** SQL Server : connexion d'un utilisateur de la base. */
  login: string | null;
  /** MySQL et MariaDB : compte et hôte. */
  account?: { user: string; host: string };
}

/** Rôle accordé : `member` reçoit `role` (noms affichés). */
export interface Membership {
  member: string;
  role: string;
  admin: boolean;
  level: 'server' | 'database';
}

export interface PrincipalList {
  principals: Principal[];
  memberships: Membership[];
}

/** Identifiant stable d'un compte ou rôle dans la liste. */
export const principalKey = (p: Pick<Principal, 'level' | 'name'>) => `${p.level}:${p.name}`;

/* Requêtes. */

export function principalsSql(context: AdminContext): string {
  const { provider, version } = context;
  switch (provider) {
    case 'postgres':
      return adminSql(
        'principals',
        `SELECT r.rolname AS name, r.rolcanlogin AS can_login, r.rolsuper AS superuser,
       r.rolcreaterole AS create_role, r.rolcreatedb AS create_db,
       r.rolreplication AS replication, r.rolbypassrls AS bypass_rls,
       to_char(r.rolvaliduntil, 'YYYY-MM-DD HH24:MI') AS valid_until,
       COALESCE(r.rolvaliduntil < now(), false) AS expired
  FROM pg_roles r
 ORDER BY r.rolname`,
      );
    case 'sql-server':
      return adminSql(
        'principals',
        `SELECT 'server' AS level, p.name, p.type, CAST(p.is_disabled AS int) AS is_disabled,
       CONVERT(varchar(16), p.create_date, 120) AS created, p.default_database_name AS default_schema,
       CAST(LOGINPROPERTY(p.name, 'IsLocked') AS int) AS is_locked,
       CAST(LOGINPROPERTY(p.name, 'IsExpired') AS int) AS is_expired,
       CAST(p.is_fixed_role AS int) AS is_fixed_role, p.principal_id, NULL AS login_name,
       p.type_desc AS authentication
  FROM sys.server_principals p
 WHERE p.type IN ('S', 'U', 'G', 'R', 'E', 'X')
UNION ALL
SELECT 'database', p.name, p.type, 0, CONVERT(varchar(16), p.create_date, 120),
       p.default_schema_name, 0, 0, CAST(p.is_fixed_role AS int), p.principal_id, sp.name,
       p.authentication_type_desc
  FROM sys.database_principals p
  LEFT JOIN sys.server_principals sp ON sp.sid = p.sid
 WHERE p.type IN ('S', 'U', 'G', 'R', 'A', 'E', 'X')`,
      );
    case 'oracle': {
      const v12 = version === null || version >= 12;
      return adminSql(
        'principals',
        `SELECT 'user' AS kind, username AS name, account_status,
       TO_CHAR(expiry_date, 'YYYY-MM-DD HH24:MI') AS expires,
       TO_CHAR(created, 'YYYY-MM-DD HH24:MI') AS created,
       ${v12 ? "TO_CHAR(last_login, 'YYYY-MM-DD HH24:MI')" : 'NULL'} AS last_login, profile,
       authentication_type, default_tablespace, ${v12 ? 'oracle_maintained' : "'N'"} AS oracle_maintained
  FROM dba_users
UNION ALL
SELECT 'role', role, NULL, NULL, NULL, NULL, NULL, authentication_type, NULL,
       ${v12 ? 'oracle_maintained' : "'N'"}
  FROM dba_roles`,
      );
    }
    case 'mariadb':
      // mysql.global_priv (10.4 et après) : verrouillage dans le JSON des droits.
      return adminSql(
        'principals',
        `SELECT u.User AS user_name, u.Host AS host_name, u.is_role, u.password_expired,
       JSON_VALUE(g.Priv, '$.account_locked') AS account_locked, u.plugin
  FROM mysql.user u
  LEFT JOIN mysql.global_priv g ON g.User = u.User AND g.Host = u.Host
 ORDER BY u.User, u.Host`,
      );
    case 'mysql':
      // Un rôle MySQL est un compte : verrouillé, expiré, sans mot de passe, ou déjà accordé.
      return adminSql(
        'principals',
        `SELECT u.User AS user_name, u.Host AS host_name, u.account_locked, u.password_expired,
       DATE_FORMAT(u.password_last_changed, '%Y-%m-%d %H:%i') AS password_changed, u.plugin,
       ((u.authentication_string = '' AND u.account_locked = 'Y' AND u.password_expired = 'Y')
        OR EXISTS (SELECT 1 FROM mysql.role_edges e
                    WHERE e.FROM_USER = u.User AND e.FROM_HOST = u.Host)) AS is_role
  FROM mysql.user u
 ORDER BY u.User, u.Host`,
      );
    default:
      return '';
  }
}

export function membershipsSql(context: AdminContext): string {
  switch (context.provider) {
    case 'postgres':
      return adminSql(
        'memberships',
        `SELECT m.rolname AS member_name, g.rolname AS role_name, am.admin_option
  FROM pg_auth_members am
  JOIN pg_roles m ON m.oid = am.member
  JOIN pg_roles g ON g.oid = am.roleid`,
      );
    case 'sql-server':
      return adminSql(
        'memberships',
        `SELECT 'server' AS level, m.name AS member_name, r.name AS role_name, 0 AS admin_option
  FROM sys.server_role_members rm
  JOIN sys.server_principals r ON r.principal_id = rm.role_principal_id
  JOIN sys.server_principals m ON m.principal_id = rm.member_principal_id
UNION ALL
SELECT 'database', m.name, r.name, 0
  FROM sys.database_role_members rm
  JOIN sys.database_principals r ON r.principal_id = rm.role_principal_id
  JOIN sys.database_principals m ON m.principal_id = rm.member_principal_id`,
      );
    case 'oracle':
      return adminSql(
        'memberships',
        `SELECT grantee AS member_name, granted_role AS role_name, admin_option
  FROM dba_role_privs`,
      );
    case 'mariadb':
      return adminSql(
        'memberships',
        `SELECT User AS member_user, Host AS member_host, Role AS role_user, '' AS role_host,
       Admin_option AS admin_option
  FROM mysql.roles_mapping`,
      );
    case 'mysql':
      return adminSql(
        'memberships',
        `SELECT TO_USER AS member_user, TO_HOST AS member_host, FROM_USER AS role_user,
       FROM_HOST AS role_host, WITH_ADMIN_OPTION AS admin_option
  FROM mysql.role_edges`,
      );
    default:
      return '';
  }
}

/* Lecture des lignes. */

const nullable = (value: CheckRow[string]) => {
  const t = text(value);
  return t === '' ? null : t;
};

/** Compte MySQL ou MariaDB affiché (`appli@%` ; un rôle MariaDB n'a pas d'hôte). */
export const accountName = (user: string, host: string) => (host ? `${user}@${host}` : user);

/** Compte MySQL ou MariaDB écrit dans une instruction (`'appli'@'%'`, rôle MariaDB : `lecture`). */
export function accountSql(provider: Provider, user: string, host: string): string {
  if (!host) return quoteIdent(provider, user);
  return `${sqlString(provider, user)}@${sqlString(provider, host)}`;
}

function principal(base: Partial<Principal> & Pick<Principal, 'name' | 'sqlName' | 'kind'>) {
  return {
    level: 'server' as const,
    system: false,
    locked: false,
    expired: false,
    expires: null,
    created: null,
    lastLogin: null,
    status: null,
    authentication: null,
    defaultSchema: null,
    profile: null,
    attributes: [],
    canLogin: base.kind === 'user',
    login: null,
    ...base,
  } satisfies Principal;
}

function postgresPrincipal(row: CheckRow): Principal {
  const name = text(row.name);
  const flags: [PgAttribute, string][] = [
    ['superuser', 'superuser'],
    ['createRole', 'create_role'],
    ['createDb', 'create_db'],
    ['replication', 'replication'],
    ['bypassRls', 'bypass_rls'],
  ];
  const canLogin = bool(row.can_login);
  return principal({
    name,
    sqlName: quoteIdent('postgres', name),
    // PostgreSQL : un utilisateur est un rôle qui se connecte.
    kind: canLogin ? 'user' : 'role',
    system: name.startsWith('pg_'),
    expires: nullable(row.valid_until),
    expired: bool(row.expired),
    attributes: flags.filter(([, column]) => bool(row[column])).map(([attr]) => attr),
    canLogin,
    authentication: canLogin ? 'PASSWORD' : null,
  });
}

/** Comptes et rôles fournis par SQL Server. */
function sqlServerSystem(level: 'server' | 'database', row: CheckRow, name: string): boolean {
  if (bool(row.is_fixed_role) || name.startsWith('##')) return true;
  if (level === 'database') return Number(row.principal_id) < 5;
  return name === 'public' || /^(NT (AUTHORITY|SERVICE)|BUILTIN)\\/i.test(name);
}

function sqlServerPrincipal(row: CheckRow): Principal {
  const level = text(row.level) === 'database' ? 'database' : 'server';
  const name = text(row.name);
  const type = text(row.type).trim();
  const disabled = bool(row.is_disabled);
  const locked = bool(row.is_locked);
  return principal({
    name,
    sqlName: quoteIdent('sql-server', name),
    kind: type === 'R' || type === 'A' ? 'role' : 'user',
    level,
    system: sqlServerSystem(level, row, name),
    locked: disabled || locked,
    status: type === 'A' ? 'APPLICATION_ROLE' : disabled ? 'DISABLED' : locked ? 'LOCKED' : null,
    expired: bool(row.is_expired),
    created: nullable(row.created),
    authentication: nullable(row.authentication),
    defaultSchema: nullable(row.default_schema),
    login: nullable(row.login_name),
  });
}

function oraclePrincipal(row: CheckRow): Principal {
  const name = text(row.name);
  const status = nullable(row.account_status);
  return principal({
    name,
    sqlName: quoteIdent('oracle', name),
    kind: text(row.kind) === 'role' ? 'role' : 'user',
    system: bool(row.oracle_maintained),
    locked: /LOCKED/i.test(status ?? ''),
    expired: /EXPIRED/i.test(status ?? ''),
    status: status && status !== 'OPEN' ? status : null,
    expires: nullable(row.expires),
    created: nullable(row.created),
    lastLogin: nullable(row.last_login),
    authentication: nullable(row.authentication_type),
    defaultSchema: nullable(row.default_tablespace),
    profile: nullable(row.profile),
  });
}

function mysqlPrincipal(provider: Provider, row: CheckRow): Principal {
  const user = text(row.user_name);
  const host = text(row.host_name);
  const role = bool(row.is_role);
  // Rôle MariaDB : sans hôte, nommé seul.
  const shownHost = provider === 'mariadb' && role ? '' : host;
  return principal({
    name: accountName(user, shownHost),
    sqlName: accountSql(provider, user, shownHost),
    kind: role ? 'role' : 'user',
    system: /^mysql\./.test(user) || user === 'mariadb.sys',
    locked: !role && bool(row.account_locked),
    expired: !role && bool(row.password_expired),
    lastLogin: null,
    created: null,
    expires: null,
    status: null,
    authentication: role ? null : nullable(row.plugin),
    account: { user, host: shownHost },
  });
}

export function readPrincipals(
  provider: Provider,
  principals: CheckRow[],
  memberships: CheckRow[],
): PrincipalList {
  const list =
    provider === 'postgres'
      ? principals.map(postgresPrincipal)
      : provider === 'sql-server'
        ? principals.map(sqlServerPrincipal)
        : provider === 'oracle'
          ? principals.map(oraclePrincipal)
          : provider === 'mysql' || provider === 'mariadb'
            ? principals.map((row) => mysqlPrincipal(provider, row))
            : [];
  list.sort(
    (a, b) =>
      (a.level === b.level ? 0 : a.level === 'server' ? -1 : 1) ||
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
  );
  const grants = memberships.map((row): Membership => {
    // MySQL et MariaDB : rôle MariaDB et rôle accordé à un rôle sans hôte, comme dans la liste.
    if (provider === 'mysql' || provider === 'mariadb')
      return {
        member: accountName(text(row.member_user), text(row.member_host)),
        role: accountName(text(row.role_user), text(row.role_host)),
        admin: bool(row.admin_option),
        level: 'server',
      };
    return {
      member: text(row.member_name),
      role: text(row.role_name),
      admin: bool(row.admin_option),
      level: text(row.level) === 'database' ? 'database' : 'server',
    };
  });
  grants.sort((a, b) => a.role.localeCompare(b.role) || a.member.localeCompare(b.member));
  return { principals: list, memberships: grants };
}

/** Rôles accordés à un compte ou rôle. */
export const rolesOf = (list: PrincipalList, p: Pick<Principal, 'name' | 'level'>) =>
  list.memberships.filter((m) => m.member === p.name && m.level === p.level);

/** Membres d'un rôle. */
export const membersOf = (list: PrincipalList, p: Pick<Principal, 'name' | 'level'>) =>
  list.memberships.filter((m) => m.role === p.name && m.level === p.level);

/** Rôles qu'un compte ou rôle peut encore recevoir (lui-même et ceux déjà accordés exclus). */
export function grantableRoles(list: PrincipalList, p: Principal): Principal[] {
  const held = new Set(rolesOf(list, p).map((m) => m.role));
  return list.principals.filter(
    (r) =>
      r.kind === 'role' &&
      r.level === p.level &&
      r.name !== p.name &&
      !held.has(r.name) &&
      // SQL Server : « public » se reçoit d'office, il ne s'accorde pas ; un rôle
      // d'application n'a pas de membres.
      r.name !== 'public' &&
      r.status !== 'APPLICATION_ROLE',
  );
}

/** Filtre de la liste. */
export interface PrincipalFilter {
  search: string;
  kind: PrincipalKind | 'all';
  system: boolean;
}

export function filterPrincipals(principals: Principal[], filter: PrincipalFilter) {
  const words = filter.search.toLowerCase().split(/\s+/).filter(Boolean);
  return principals.filter(
    (p) =>
      (filter.system || !p.system) &&
      (filter.kind === 'all' || p.kind === filter.kind) &&
      words.every((w) => p.name.toLowerCase().includes(w)),
  );
}

/* Scripts. */

/** Mot de passe accepté par l'instruction de la base ; sinon la raison (texte traduit). */
export function passwordProblem(provider: Provider, password: string): 'empty' | 'quote' | null {
  if (!password) return 'empty';
  // Oracle : IDENTIFIED BY "…", sans guillemet double possible.
  if (provider === 'oracle' && password.includes('"')) return 'quote';
  return null;
}

/** Mot de passe écrit dans l'instruction (PostgreSQL : son empreinte SCRAM, déjà calculée). */
function passwordLiteral(provider: Provider, password: string): string {
  if (provider === 'oracle') return `"${password}"`;
  return sqlString(provider, password);
}

/** Secrets d'une instruction : le mot de passe tel qu'écrit, et en clair. */
const secretsOf = (provider: Provider, password: string) => [
  passwordLiteral(provider, password),
  password,
];

/** Ce qu'il faut pour créer un compte ou un rôle. */
export interface PrincipalDraft {
  kind: PrincipalKind;
  name: string;
  /** MySQL et MariaDB : hôte du compte (`%` par défaut). */
  host?: string;
  /** Mot de passe d'un compte (PostgreSQL : son empreinte SCRAM). */
  password?: string;
  /** Rôles accordés tout de suite. */
  roles?: Principal[];
  /** Oracle : droit de se connecter (GRANT CREATE SESSION). SQL Server : utilisateur dans la base. */
  connect?: boolean;
}

/** Nom d'un nouveau compte ou rôle tel qu'écrit dans les instructions. */
function draftSqlName(provider: Provider, draft: PrincipalDraft): string {
  if (provider === 'mysql') return accountSql(provider, draft.name, draft.host || '%');
  if (provider === 'mariadb')
    return draft.kind === 'role'
      ? quoteIdent(provider, draft.name)
      : accountSql(provider, draft.name, draft.host || '%');
  // Oracle : nom en majuscules, comme le dictionnaire le rangera sans guillemets.
  return quoteIdent(provider, provider === 'oracle' ? draft.name.toUpperCase() : draft.name);
}

export function createScript(context: AdminContext, draft: PrincipalDraft): AdminScript {
  const { provider } = context;
  const name = draftSqlName(provider, draft);
  const password = draft.password ?? '';
  const statements: string[] = [];
  const secrets = draft.kind === 'user' && password ? secretsOf(provider, password) : [];
  if (draft.kind === 'role') {
    statements.push(`CREATE ROLE ${name}`);
  } else {
    const pw = passwordLiteral(provider, password);
    switch (provider) {
      case 'postgres':
        statements.push(`CREATE ROLE ${name} LOGIN PASSWORD ${pw}`);
        break;
      case 'sql-server':
        statements.push(`CREATE LOGIN ${name} WITH PASSWORD = ${pw}`);
        if (draft.connect) statements.push(`CREATE USER ${name} FOR LOGIN ${name}`);
        break;
      case 'oracle':
        statements.push(`CREATE USER ${name} IDENTIFIED BY ${pw}`);
        if (draft.connect) statements.push(`GRANT CREATE SESSION TO ${name}`);
        break;
      default:
        statements.push(`CREATE USER ${name} IDENTIFIED BY ${pw}`);
    }
  }
  const member: Principal = principal({
    name: draft.name,
    sqlName: name,
    kind: draft.kind,
    // SQL Server : les rôles accordés à la création sont ceux de la base (utilisateur créé).
    level:
      provider === 'sql-server' && (draft.kind === 'role' || draft.connect) ? 'database' : 'server',
  });
  for (const role of draft.roles ?? [])
    statements.push(...grantScript(context, role, member, false).statements);
  return { statements, secrets };
}

export function dropScript(context: AdminContext, p: Principal): AdminScript {
  const { provider } = context;
  if (provider === 'sql-server') {
    if (p.level === 'server')
      return {
        statements: [
          p.kind === 'role' ? `DROP SERVER ROLE ${p.sqlName}` : `DROP LOGIN ${p.sqlName}`,
        ],
      };
    return {
      statements: [
        p.kind === 'role'
          ? `DROP ${p.status === 'APPLICATION_ROLE' ? 'APPLICATION ROLE' : 'ROLE'} ${p.sqlName}`
          : `DROP USER ${p.sqlName}`,
      ],
    };
  }
  if (provider === 'postgres') return { statements: [`DROP ROLE ${p.sqlName}`] };
  // Oracle : sans CASCADE, un compte qui possède des objets n'est pas supprimé (erreur lue).
  return { statements: [`DROP ${p.kind === 'role' ? 'ROLE' : 'USER'} ${p.sqlName}`] };
}

/** Le compte se verrouille-t-il ici ? */
export function canLock(provider: Provider, p: Principal): boolean {
  if (p.kind !== 'user') return false;
  if (provider === 'sql-server') return p.level === 'server';
  return true;
}

/** Verrouille ou déverrouille un compte (PostgreSQL : NOLOGIN / LOGIN). */
export function lockScript(context: AdminContext, p: Principal, locked: boolean): AdminScript {
  switch (context.provider) {
    case 'postgres':
      return { statements: [`ALTER ROLE ${p.sqlName} ${locked ? 'NOLOGIN' : 'LOGIN'}`] };
    case 'sql-server': {
      if (locked) return { statements: [`ALTER LOGIN ${p.sqlName} DISABLE`] };
      const statements = [`ALTER LOGIN ${p.sqlName} ENABLE`];
      // Verrouillée par la politique des mots de passe : déverrouillée sans changer le mot de
      // passe en coupant puis remettant CHECK_POLICY.
      if (p.status === 'LOCKED')
        statements.push(
          `ALTER LOGIN ${p.sqlName} WITH CHECK_POLICY = OFF`,
          `ALTER LOGIN ${p.sqlName} WITH CHECK_POLICY = ON`,
        );
      return { statements };
    }
    default:
      return { statements: [`ALTER USER ${p.sqlName} ACCOUNT ${locked ? 'LOCK' : 'UNLOCK'}`] };
  }
}

/** Le mot de passe se change-t-il ici ? (Comptes à mot de passe seulement.) */
export function canSetPassword(provider: Provider, p: Principal): boolean {
  if (p.kind !== 'user') return false;
  if (provider === 'sql-server')
    return p.level === 'server' && /SQL_LOGIN/i.test(p.authentication ?? '');
  if (provider === 'oracle') return !p.authentication || /PASSWORD/i.test(p.authentication);
  return true;
}

/** Nouveau mot de passe (PostgreSQL : son empreinte SCRAM) ; déverrouille au passage si demandé. */
export function passwordScript(
  context: AdminContext,
  p: Principal,
  password: string,
  unlock = false,
): AdminScript {
  const { provider } = context;
  const pw = passwordLiteral(provider, password);
  const secrets = secretsOf(provider, password);
  switch (provider) {
    case 'postgres':
      return { statements: [`ALTER ROLE ${p.sqlName} PASSWORD ${pw}`], secrets };
    case 'sql-server':
      return {
        statements: [`ALTER LOGIN ${p.sqlName} WITH PASSWORD = ${pw}${unlock ? ' UNLOCK' : ''}`],
        secrets,
      };
    case 'oracle':
      return {
        statements: [
          `ALTER USER ${p.sqlName} IDENTIFIED BY ${pw}${unlock ? ' ACCOUNT UNLOCK' : ''}`,
        ],
        secrets,
      };
    default:
      return {
        statements: [
          `ALTER USER ${p.sqlName} IDENTIFIED BY ${pw}${unlock ? ' ACCOUNT UNLOCK' : ''}`,
        ],
        secrets,
      };
  }
}

/** Le mot de passe s'expire-t-il ici ? (Oracle, MySQL, MariaDB.) */
export const canExpire = (provider: Provider, p: Principal) =>
  p.kind === 'user' &&
  !p.expired &&
  (provider === 'oracle' || provider === 'mysql' || provider === 'mariadb');

export const expireScript = (_context: AdminContext, p: Principal): AdminScript => ({
  statements: [`ALTER USER ${p.sqlName} PASSWORD EXPIRE`],
});

/** Accorde `role` à `member` (option d'administration : il pourra l'accorder à son tour). */
export function grantScript(
  context: AdminContext,
  role: Principal,
  member: Principal,
  admin: boolean,
): AdminScript {
  if (context.provider === 'sql-server')
    return {
      statements: [
        `ALTER ${role.level === 'server' ? 'SERVER ROLE' : 'ROLE'} ${role.sqlName} ADD MEMBER ${member.sqlName}`,
      ],
    };
  return {
    statements: [`GRANT ${role.sqlName} TO ${member.sqlName}${admin ? ' WITH ADMIN OPTION' : ''}`],
  };
}

export function revokeScript(
  context: AdminContext,
  role: Principal,
  member: Principal,
): AdminScript {
  if (context.provider === 'sql-server')
    return {
      statements: [
        `ALTER ${role.level === 'server' ? 'SERVER ROLE' : 'ROLE'} ${role.sqlName} DROP MEMBER ${member.sqlName}`,
      ],
    };
  return { statements: [`REVOKE ${role.sqlName} FROM ${member.sqlName}`] };
}

/** PostgreSQL : pose ou retire un attribut du rôle. */
export const attributeScript = (
  p: Principal,
  attribute: PgAttribute,
  on: boolean,
): AdminScript => ({
  statements: [`ALTER ROLE ${p.sqlName} ${on ? '' : 'NO'}${PG_KEYWORDS[attribute]}`],
});

/** Les options d'administration d'un rôle accordé existent-elles ici ? */
export const hasAdminOption = (provider: Provider) => provider !== 'sql-server';
