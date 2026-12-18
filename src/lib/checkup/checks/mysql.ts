// Contrôles par requête de MySQL et MariaDB (bilan de santé, #110). Requêtes essayées sur
// MySQL 8.0 et MariaDB 10.11 ; évaluations testées dans `queries.test.ts`.
//
// Une connexion déclarée « MySQL » peut viser un serveur MariaDB : sa version (10, 11…) le
// trahit, MySQL n'ayant jamais dépassé 9. Les requêtes propres à l'un ou l'autre suivent
// `isMariaDb`, pas seulement le fournisseur choisi.

import { sqlString } from '../../ddl/comment';
import {
  bool,
  formatBytes,
  formatNumber,
  num,
  text,
  type CheckContext,
  type CheckRow,
  type Finding,
  type QueryCheck,
} from '../model';

const MYSQL = ['mysql', 'mariadb'] as const;

/** Serveur MariaDB : fournisseur choisi, ou version 10 et plus (MySQL : 5, 8, 9). */
export const isMariaDb = (ctx: Pick<CheckContext, 'provider' | 'version'>) =>
  ctx.provider === 'mariadb' || (ctx.version ?? 0) >= 10;

/**
 * Paramètre changé à chaud : SET PERSIST sur MySQL (gardé au redémarrage), SET GLOBAL sur
 * MariaDB (à reporter dans le fichier de configuration).
 */
const setGlobal = (ctx: CheckContext, name: string, value: string) =>
  `SET ${isMariaDb(ctx) ? 'GLOBAL' : 'PERSIST'} ${name} = ${value};`;

/** Valeur d'origine d'innodb_buffer_pool_size (128 Mo), identique sur MySQL et MariaDB. */
const BUFFER_POOL_DEFAULT = 128 * 1024 ** 2;
/** Part des connexions utilisées (pic depuis le démarrage) signalée, puis critique. */
const CONNECTIONS_WARNING = 85;
const CONNECTIONS_CRITICAL = 100;

/**
 * Paramètres du serveur : cache InnoDB resté à sa taille d'installation, journal des requêtes
 * lentes coupé, journal InnoDB non écrit à chaque validation (transactions perdues à la
 * première panne), pic de connexions proche de la limite. Variables lisibles par tout compte ;
 * le compteur des connexions est dans performance_schema (MySQL) ou information_schema
 * (MariaDB).
 */
export const mysqlSettings: QueryCheck = {
  id: 'mysqlSettings',
  category: 'configuration',
  providers: MYSQL,
  sql: (ctx) => `SELECT @@GLOBAL.innodb_buffer_pool_size AS buffer_pool,
  @@GLOBAL.slow_query_log AS slow_log,
  @@GLOBAL.innodb_flush_log_at_trx_commit AS flush_at_commit,
  @@GLOBAL.max_connections AS max_connections,
  (SELECT VARIABLE_VALUE FROM ${isMariaDb(ctx) ? 'information_schema.GLOBAL_STATUS' : 'performance_schema.global_status'}
    WHERE VARIABLE_NAME = 'Max_used_connections') AS max_used`,
  evaluate(rows, ctx) {
    const row = rows[0];
    if (!row) return [];
    const findings: Finding[] = [];
    const finding = (
      setting: string,
      variant: string,
      severity: Finding['severity'],
      params: Record<string, string> = {},
      script?: string,
    ) =>
      findings.push({
        check: 'mysqlSettings',
        variant,
        severity,
        schema: ctx.schema,
        object: setting,
        params: { setting, ...params },
        script,
      });
    const flush = num(row.flush_at_commit);
    if (flush !== null && flush !== 1)
      finding(
        'innodb_flush_log_at_trx_commit',
        'flushAtCommit',
        'warning',
        { value: String(flush) },
        setGlobal(ctx, 'innodb_flush_log_at_trx_commit', '1'),
      );
    const max = num(row.max_connections);
    const used = num(row.max_used);
    if (max && used !== null) {
      const percent = (used / max) * 100;
      if (percent >= CONNECTIONS_WARNING)
        finding(
          'max_connections',
          'connections',
          percent >= CONNECTIONS_CRITICAL ? 'critical' : 'warning',
          {
            peak: formatNumber(ctx.locale, used),
            limit: formatNumber(ctx.locale, max),
            percent: formatNumber(ctx.locale, Math.min(percent, 100)),
          },
        );
    }
    if (!bool(row.slow_log))
      finding('slow_query_log', 'slowLogOff', 'info', {}, setGlobal(ctx, 'slow_query_log', 'ON'));
    if (num(row.buffer_pool) === BUFFER_POOL_DEFAULT)
      finding('innodb_buffer_pool_size', 'bufferPoolDefault', 'info', {
        value: formatBytes(ctx.locale, BUFFER_POOL_DEFAULT),
      });
    return findings;
  },
};

/** Conservation des journaux binaires proposée quand ils ne sont jamais purgés (7 jours). */
const BINLOG_DAYS = 7;

/**
 * Journal binaire : sans lui, ni restauration à un instant donné (seulement la dernière
 * sauvegarde), ni réplication. Ses fichiers jamais purgés finissent par remplir le disque.
 * Activer le journal demande un redémarrage (log_bin) : pas de script. Délai de purge :
 * binlog_expire_logs_seconds (MySQL 8), expire_logs_days (MariaDB, toutes versions).
 */
export const mysqlBinlog: QueryCheck = {
  id: 'mysqlBinlog',
  category: 'backup',
  providers: MYSQL,
  minVersion: 8,
  sql: (ctx) =>
    isMariaDb(ctx)
      ? `SELECT @@GLOBAL.log_bin AS binlog, @@GLOBAL.expire_logs_days * 86400 AS expire_s`
      : `SELECT @@GLOBAL.log_bin AS binlog, @@GLOBAL.binlog_expire_logs_seconds AS expire_s`,
  evaluate(rows, ctx) {
    const row = rows[0];
    if (!row) return [];
    const base = { check: 'mysqlBinlog', schema: ctx.schema, params: {} } as const;
    if (!bool(row.binlog))
      return [{ ...base, variant: 'off', severity: 'warning', object: 'log_bin' }];
    if (num(row.expire_s) === 0)
      return [
        {
          ...base,
          variant: 'neverPurged',
          severity: 'info',
          object: 'expire',
          params: { days: String(BINLOG_DAYS) },
          script: isMariaDb(ctx)
            ? setGlobal(ctx, 'expire_logs_days', String(BINLOG_DAYS))
            : setGlobal(ctx, 'binlog_expire_logs_seconds', String(BINLOG_DAYS * 86400)),
        },
      ];
    return [];
  },
};

/** Hôtes de la machine du serveur (ceux que mysql_secure_installation garde pour root). */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);
/** Modules sans mot de passe par nature (compte du système, Kerberos, PAM…). */
const EXTERNAL_AUTH =
  /^(unix_socket|auth_socket|gssapi|authentication_pam|pam|auth_pam|authentication_ldap.*|authentication_kerberos|authentication_windows)$/i;

/** Compte `'user'@'host'` en littéral. */
const account = (ctx: CheckContext, user: string, host: string) =>
  `${sqlString(ctx.provider, user)}@${sqlString(ctx.provider, host)}`;

/**
 * Comptes à risque, verrouillés et rôles exclus : root ouvert à d'autres machines que celle
 * du serveur, comptes anonymes (nom vide : tout nom est accepté), comptes sans mot de passe.
 * Lire les comptes demande un droit sur la base mysql. MariaDB range ses comptes dans
 * mysql.global_priv (JSON) depuis la 10.4 ; la vue mysql.user n'y dit pas s'ils sont
 * verrouillés, et JSON_VALUE y rend `1` pour `true`.
 */
export const mysqlAccounts: QueryCheck = {
  id: 'mysqlAccounts',
  category: 'security',
  providers: MYSQL,
  minVersion: 8,
  requires: true,
  sql: (ctx) =>
    isMariaDb(ctx)
      ? `SELECT User AS account_user, Host AS account_host, JSON_VALUE(Priv, '$.plugin') AS plugin,
  COALESCE(JSON_VALUE(Priv, '$.authentication_string'), '') = '' AS blank_auth
FROM mysql.global_priv
WHERE COALESCE(JSON_VALUE(Priv, '$.is_role'), '') NOT IN ('1', 'true')
  AND COALESCE(JSON_VALUE(Priv, '$.account_locked'), '') NOT IN ('1', 'true')`
      : `SELECT user AS account_user, host AS account_host, plugin,
  authentication_string = '' AS blank_auth
FROM mysql.user
WHERE account_locked = 'N'`,
  evaluate(rows, ctx) {
    const findings: Finding[] = [];
    for (const row of rows) {
      const user = text(row.account_user);
      const host = text(row.account_host);
      const name = `'${user}'@'${host}'`;
      const local = LOCAL_HOSTS.has(host.toLowerCase());
      const add = (variant: string, severity: Finding['severity'], script?: string) =>
        findings.push({
          check: 'mysqlAccounts',
          variant,
          severity,
          schema: ctx.schema,
          object: `${name}:${variant}`,
          params: { account: name, host },
          script,
        });
      if (!user) add('anonymous', 'warning', `DROP USER ${account(ctx, user, host)};`);
      else if (user === 'root' && !local)
        add('remoteRoot', 'warning', `ALTER USER ${account(ctx, user, host)} ACCOUNT LOCK;`);
      // Sans mot de passe (un compte anonyme l'est déjà, signalé une fois) : critique s'il est
      // ouvert à d'autres machines. Pas de script : le nouveau mot de passe se saisit dans
      // l'écran d'administration, jamais dans une feuille.
      if (user && bool(row.blank_auth) && !EXTERNAL_AUTH.test(text(row.plugin)))
        add('noPassword', local ? 'warning' : 'critical');
    }
    return findings;
  },
};

/** Retard d'un réplica signalé (s), puis critique. */
const LAG_WARNING = 300;
const LAG_CRITICAL = 3600;

/** Colonne de SHOW REPLICA STATUS (MySQL) ou de son nom d'avant (MariaDB : Slave, Master). */
const status = (row: CheckRow, name: string) =>
  row[`replica_${name}`] ??
  row[`slave_${name}`] ??
  row[name.replace('source', 'master')] ??
  row[name] ??
  null;

/**
 * Réplication, sur un réplica : réception (thread d'entrée/sortie) ou application (thread SQL)
 * arrêtée, retard sur la source. Rien sur un serveur qui n'est pas un réplica. SHOW REPLICA
 * STATUS (MySQL 8.0.22 et plus), SHOW ALL SLAVES STATUS sur MariaDB (toutes les sources, toutes
 * versions) ; droit REPLICATION CLIENT, SLAVE MONITOR sur MariaDB. Pas de script : la reprise
 * dépend de l'erreur.
 */
export const mysqlReplication: QueryCheck = {
  id: 'mysqlReplication',
  category: 'backup',
  providers: MYSQL,
  minVersion: 8,
  requires: true,
  sql: (ctx) => (isMariaDb(ctx) ? 'SHOW ALL SLAVES STATUS' : 'SHOW REPLICA STATUS'),
  evaluate(rows, ctx) {
    const findings: Finding[] = [];
    for (const row of rows) {
      const channel = text(row.channel_name ?? row.connection_name);
      const source = text(status(row, 'source_host'));
      const params = {
        source: channel ? `${source} (${channel})` : source,
      };
      const add = (variant: string, severity: Finding['severity'], extra: Record<string, string>) =>
        findings.push({
          check: 'mysqlReplication',
          variant,
          severity,
          schema: ctx.schema,
          object: `${channel}:${variant}`,
          params: { ...params, ...extra },
        });
      const io = text(status(row, 'io_running'));
      const sql = text(status(row, 'sql_running'));
      if (io !== 'Yes')
        add('receiving', 'critical', {
          state: io || '?',
          errno: text(row.last_io_errno) || '0',
        });
      if (sql !== 'Yes') add('applying', 'critical', { errno: text(row.last_sql_errno) || '0' });
      const lag = num(status(row, 'seconds_behind_source'));
      if (io === 'Yes' && sql === 'Yes' && lag !== null && lag >= LAG_WARNING)
        add('lag', lag >= LAG_CRITICAL ? 'critical' : 'warning', {
          lag: formatNumber(ctx.locale, Math.round(lag / 60)),
        });
    }
    return findings;
  },
};

export const MYSQL_CHECKS: readonly QueryCheck[] = [
  mysqlSettings,
  mysqlBinlog,
  mysqlAccounts,
  mysqlReplication,
];
