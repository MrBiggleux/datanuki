// Contrôles par requête de SQL Server (bilan de santé, #110). Requêtes essayées sur
// SQL Server 2022 ; évaluations testées dans `queries.test.ts`.

import { sqlString } from '../../ddl/comment';
import { dropIndex } from '../../ddl/drop';
import { quoteIdent } from '../../sql/ident';
import { bool, formatNumber, num, text, type Finding, type QueryCheck } from '../model';

const MSSQL = ['sql-server'] as const;

/** Valeur « illimitée » de max server memory (MB). */
const UNLIMITED_MEMORY = 2147483647;

/** sp_configure d'une option avancée, puis RECONFIGURE. */
const configure = (name: string, value: number) =>
  `EXEC sp_configure 'show advanced options', 1;\nRECONFIGURE;\nEXEC sp_configure ${sqlString('sql-server', name)}, ${value};\nRECONFIGURE;`;

/**
 * Options du serveur : mémoire non bornée (le système et les autres services manquent de
 * mémoire), seuil de parallélisme resté à 5 (petites requêtes parallélisées), MAXDOP à 0.
 * Lisible par tout compte (sys.configurations).
 */
export const mssqlSettings: QueryCheck = {
  id: 'mssqlSettings',
  category: 'configuration',
  providers: MSSQL,
  sql: () => `SELECT name, CAST(value_in_use AS bigint) AS value
FROM sys.configurations
WHERE name IN ('max server memory (MB)', 'cost threshold for parallelism', 'max degree of parallelism')`,
  evaluate(rows, ctx) {
    const findings: Finding[] = [];
    for (const row of rows) {
      const name = text(row.name);
      const value = num(row.value);
      const base = { check: 'mssqlSettings' as const, schema: ctx.schema, object: name };
      if (name === 'max server memory (MB)' && value === UNLIMITED_MEMORY)
        findings.push({ ...base, variant: 'maxMemory', severity: 'warning', params: {} });
      else if (name === 'cost threshold for parallelism' && value === 5)
        findings.push({
          ...base,
          variant: 'costThreshold',
          severity: 'info',
          params: {},
          script: configure(name, 50),
        });
      else if (name === 'max degree of parallelism' && value === 0)
        findings.push({ ...base, variant: 'maxdop', severity: 'info', params: {} });
    }
    return findings;
  },
};

/**
 * Options des bases utilisateur : AUTO_SHRINK (fragmentation, à-coups), AUTO_CLOSE (chaque
 * connexion rouvre la base), PAGE_VERIFY autre que CHECKSUM (corruption non détectée),
 * statistiques automatiques coupées (plans faux). Correction : ALTER DATABASE.
 */
export const mssqlDatabaseOptions: QueryCheck = {
  id: 'mssqlDatabaseOptions',
  category: 'configuration',
  providers: MSSQL,
  sql: () => `SELECT name, is_auto_shrink_on, is_auto_close_on, page_verify_option_desc,
  is_auto_create_stats_on, is_auto_update_stats_on
FROM sys.databases
WHERE database_id > 4 AND state_desc = 'ONLINE'
ORDER BY name`,
  evaluate(rows, ctx) {
    const findings: Finding[] = [];
    for (const row of rows) {
      const database = text(row.name);
      const alter = (option: string) =>
        `ALTER DATABASE ${quoteIdent('sql-server', database)} SET ${option};`;
      const add = (variant: string, severity: Finding['severity'], script: string) =>
        findings.push({
          check: 'mssqlDatabaseOptions',
          variant,
          severity,
          schema: ctx.schema,
          object: `${database}:${variant}`,
          params: { database, value: text(row.page_verify_option_desc) },
          script,
        });
      if (bool(row.is_auto_shrink_on)) add('autoShrink', 'warning', alter('AUTO_SHRINK OFF'));
      if (bool(row.is_auto_close_on)) add('autoClose', 'warning', alter('AUTO_CLOSE OFF'));
      if (text(row.page_verify_option_desc) !== 'CHECKSUM')
        add('pageVerify', 'warning', alter('PAGE_VERIFY CHECKSUM'));
      if (!bool(row.is_auto_create_stats_on) || !bool(row.is_auto_update_stats_on))
        add(
          'autoStats',
          'warning',
          `${alter('AUTO_CREATE_STATISTICS ON')}\n${alter('AUTO_UPDATE_STATISTICS ON')}`,
        );
    }
    return findings;
  },
};

const FULL_DAYS = 7;
const LOG_HOURS = 24;

/**
 * Sauvegardes d'après l'historique de msdb : base jamais sauvegardée, dernière complète trop
 * ancienne, mode de récupération FULL sans sauvegarde du journal (il grossit sans fin et la
 * restauration à un instant précis est impossible). Lire msdb.dbo.backupset demande un droit.
 */
export const mssqlBackups: QueryCheck = {
  id: 'mssqlBackups',
  category: 'backup',
  providers: MSSQL,
  requires: true,
  sql: () => `SELECT d.name, d.database_id, d.recovery_model_desc,
  DATEDIFF(HOUR, (SELECT MAX(b.backup_finish_date) FROM msdb.dbo.backupset b
                  WHERE b.database_name = d.name AND b.type IN ('D', 'I')), GETDATE()) AS full_hours,
  DATEDIFF(HOUR, (SELECT MAX(b.backup_finish_date) FROM msdb.dbo.backupset b
                  WHERE b.database_name = d.name AND b.type = 'L'), GETDATE()) AS log_hours
FROM sys.databases d
WHERE d.name <> 'tempdb' AND d.state_desc = 'ONLINE' AND d.source_database_id IS NULL
ORDER BY d.name`,
  evaluate(rows, ctx) {
    const findings: Finding[] = [];
    for (const row of rows) {
      const database = text(row.name);
      // master, model, msdb : à sauvegarder aussi, sans l'urgence d'une base de l'application.
      const system = (num(row.database_id) ?? 99) <= 4;
      const add = (
        variant: string,
        severity: Finding['severity'],
        params: Record<string, string> = {},
      ) =>
        findings.push({
          check: 'mssqlBackups',
          variant,
          severity,
          schema: ctx.schema,
          object: `${database}:${variant}`,
          params: { database, ...params },
        });
      const full = num(row.full_hours);
      if (full === null) add('neverFull', system ? 'warning' : 'critical');
      else if (full > FULL_DAYS * 24)
        add('oldFull', 'warning', { days: formatNumber(ctx.locale, Math.floor(full / 24)) });
      const log = num(row.log_hours);
      if (
        !system &&
        text(row.recovery_model_desc) === 'FULL' &&
        full !== null &&
        (log === null || log > LOG_HOURS)
      )
        add(log === null ? 'neverLog' : 'oldLog', 'warning', {
          hours: log === null ? '' : formatNumber(ctx.locale, log),
        });
    }
    return findings;
  },
};

/**
 * Fichiers de la base courante qui grandissent en pourcentage : chaque croissance est plus
 * longue que la précédente (et le journal se découpe en trop de VLF). Correction : une
 * croissance fixe.
 */
export const mssqlFileGrowth: QueryCheck = {
  id: 'mssqlFileGrowth',
  category: 'storage',
  providers: MSSQL,
  sql: () => `SELECT name, type_desc, growth
FROM sys.database_files
WHERE is_percent_growth = 1`,
  evaluate(rows, ctx) {
    return rows.map((row) => {
      const file = text(row.name);
      const log = text(row.type_desc) === 'LOG';
      return {
        check: 'mssqlFileGrowth',
        variant: 'percent',
        severity: 'info',
        schema: ctx.schema,
        object: file,
        params: { file, percent: text(row.growth) },
        script: `ALTER DATABASE CURRENT MODIFY FILE (NAME = ${sqlString('sql-server', file)}, FILEGROWTH = ${log ? '512MB' : '256MB'});`,
      } satisfies Finding;
    });
  },
};

/**
 * Compte sa actif : premier visé par les attaques par mot de passe. Correction : le
 * désactiver, après s'être assuré qu'un autre compte sysadmin existe.
 */
export const mssqlSaLogin: QueryCheck = {
  id: 'mssqlSaLogin',
  category: 'security',
  providers: MSSQL,
  sql: () => `SELECT name, is_disabled FROM sys.server_principals WHERE sid = 0x01`,
  evaluate(rows, ctx) {
    return rows
      .filter((row) => !bool(row.is_disabled))
      .map((row) => {
        const login = text(row.name);
        return {
          check: 'mssqlSaLogin',
          variant: 'finding',
          severity: 'warning',
          schema: ctx.schema,
          object: login,
          params: { login },
          script: `ALTER LOGIN ${quoteIdent('sql-server', login)} DISABLE;`,
        } satisfies Finding;
      });
  },
};

/**
 * Index non clustered du schéma jamais lus depuis le démarrage du serveur (ni uniques, ni de
 * clé), d'après sys.dm_db_index_usage_stats (droit VIEW SERVER STATE).
 */
export const mssqlUnusedIndexes: QueryCheck = {
  id: 'mssqlUnusedIndexes',
  category: 'performance',
  providers: MSSQL,
  requires: true,
  sql: ({ schema }) => `SELECT o.name AS table_name, i.name AS index_name,
  ISNULL(u.user_updates, 0) AS writes,
  DATEDIFF(DAY, (SELECT sqlserver_start_time FROM sys.dm_os_sys_info), GETDATE()) AS days
FROM sys.indexes i
JOIN sys.objects o ON o.object_id = i.object_id
LEFT JOIN sys.dm_db_index_usage_stats u
  ON u.object_id = i.object_id AND u.index_id = i.index_id AND u.database_id = DB_ID()
WHERE o.type = 'U' AND SCHEMA_NAME(o.schema_id) = ${sqlString('sql-server', schema)}
  AND i.type_desc = 'NONCLUSTERED' AND i.is_primary_key = 0 AND i.is_unique = 0
  AND i.is_unique_constraint = 0 AND i.is_hypothetical = 0
  AND ISNULL(u.user_seeks + u.user_scans + u.user_lookups, 0) = 0
ORDER BY o.name, i.name`,
  evaluate(rows, ctx) {
    return rows.map((row) => {
      const table = text(row.table_name);
      const index = text(row.index_name);
      return {
        check: 'mssqlUnusedIndexes',
        variant: 'finding',
        severity: 'info',
        schema: ctx.schema,
        table,
        object: index,
        params: {
          table,
          index,
          writes: formatNumber(ctx.locale, num(row.writes) ?? 0),
          days: formatNumber(ctx.locale, num(row.days) ?? 0),
        },
        script: `${dropIndex('sql-server', ctx.schema, table, index)};`,
      } satisfies Finding;
    });
  },
};

export const SQL_SERVER_CHECKS: readonly QueryCheck[] = [
  mssqlSettings,
  mssqlDatabaseOptions,
  mssqlBackups,
  mssqlFileGrowth,
  mssqlSaLogin,
  mssqlUnusedIndexes,
];
