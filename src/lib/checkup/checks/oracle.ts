// Contrôles par requête d'Oracle (bilan de santé, #110). Aucune vue des packs payants
// (AWR, ASH : Diagnostics Pack) : seulement V$ et le dictionnaire. Requêtes essayées sur
// Oracle 23ai Free ; évaluations testées dans `queries.test.ts`.

import { sqlString } from '../../ddl/comment';
import { qualifiedName, quoteIdent } from '../../sql/ident';
import { CheckUnavailable, formatNumber, num, text, type Finding, type QueryCheck } from '../model';

const ORACLE = ['oracle'] as const;

/**
 * Base en NOARCHIVELOG : seule une sauvegarde à froid est possible, et tout ce qui suit la
 * dernière sauvegarde est perdu en cas de panne du disque. Lire V$DATABASE demande un droit
 * (SELECT_CATALOG_ROLE…). Pas de script : le changement demande un arrêt de la base.
 */
export const oraArchiveLog: QueryCheck = {
  id: 'oraArchiveLog',
  category: 'backup',
  providers: ORACLE,
  requires: true,
  sql: () => `SELECT name, log_mode FROM v$database`,
  evaluate(rows, ctx) {
    return rows
      .filter((row) => text(row.log_mode) === 'NOARCHIVELOG')
      .map((row) => ({
        check: 'oraArchiveLog',
        variant: 'finding',
        severity: 'warning',
        schema: ctx.schema,
        object: text(row.name),
        params: { database: text(row.name) },
      }));
  },
};

const SPACE_WARNING = 85;
const SPACE_CRITICAL = 95;

/**
 * Tablespaces presque pleins, en tenant compte de l'extension automatique jusqu'à la taille
 * maximale (DBA_TABLESPACE_USAGE_METRICS) ; UNDO exclu (plein par nature). Pas de script :
 * le fichier à ajouter dépend du stockage.
 */
export const oraTablespaces: QueryCheck = {
  id: 'oraTablespaces',
  category: 'storage',
  providers: ORACLE,
  requires: true,
  sql: () => `SELECT m.tablespace_name, ROUND(m.used_percent, 1) AS used_percent
FROM dba_tablespace_usage_metrics m
JOIN dba_tablespaces t ON t.tablespace_name = m.tablespace_name
WHERE t.contents <> 'UNDO' AND m.used_percent >= ${SPACE_WARNING}
ORDER BY m.used_percent DESC`,
  evaluate(rows, ctx) {
    const findings: Finding[] = [];
    for (const row of rows) {
      const used = num(row.used_percent);
      if (used === null || used < SPACE_WARNING) continue;
      const tablespace = text(row.tablespace_name);
      findings.push({
        check: 'oraTablespaces',
        variant: 'finding',
        severity: used >= SPACE_CRITICAL ? 'critical' : 'warning',
        schema: ctx.schema,
        object: tablespace,
        params: { tablespace, percent: formatNumber(ctx.locale, used, 1) },
      });
    }
    return findings;
  },
};

const LIMIT_RATIO = 0.9;

/**
 * Processus ou sessions qui ont frôlé leur limite depuis le démarrage (V$RESOURCE_LIMIT) : à
 * la limite, les nouvelles connexions sont refusées (ORA-00020, ORA-00018). Correction pour
 * les processus : relever le paramètre (pris en compte au redémarrage). La vue est vide dans
 * une base enfichable (PDB) : à lire depuis la racine.
 */
export const oraResourceLimits: QueryCheck = {
  id: 'oraResourceLimits',
  category: 'configuration',
  providers: ORACLE,
  requires: true,
  sql: () => `SELECT resource_name, current_utilization, max_utilization, TRIM(limit_value) AS limit_value
FROM v$resource_limit
WHERE resource_name IN ('processes', 'sessions')`,
  evaluate(rows, ctx) {
    if (!rows.length) throw new CheckUnavailable('pluggable');
    const findings: Finding[] = [];
    for (const row of rows) {
      const limit = num(row.limit_value);
      const peak = num(row.max_utilization);
      if (limit === null || peak === null || limit <= 0 || peak < limit * LIMIT_RATIO) continue;
      const resource = text(row.resource_name);
      findings.push({
        check: 'oraResourceLimits',
        variant: 'finding',
        severity: peak >= limit ? 'critical' : 'warning',
        schema: ctx.schema,
        object: resource,
        params: {
          resource,
          peak: formatNumber(ctx.locale, peak),
          limit: formatNumber(ctx.locale, limit),
        },
        script:
          resource === 'processes'
            ? `ALTER SYSTEM SET processes = ${Math.ceil(limit * 1.5)} SCOPE = SPFILE;`
            : undefined,
      });
    }
    return findings;
  },
};

/**
 * Comptes ouverts qui ont gardé le mot de passe d'installation d'Oracle
 * (DBA_USERS_WITH_DEFPWD). Correction : expirer le mot de passe et verrouiller le compte.
 */
export const oraDefaultPasswords: QueryCheck = {
  id: 'oraDefaultPasswords',
  category: 'security',
  providers: ORACLE,
  requires: true,
  sql: () => `SELECT d.username AS account_name
FROM dba_users_with_defpwd d
JOIN dba_users u ON u.username = d.username
WHERE u.account_status = 'OPEN'
ORDER BY d.username`,
  evaluate(rows, ctx) {
    return rows.map((row) => {
      const account = text(row.account_name);
      return {
        check: 'oraDefaultPasswords',
        variant: 'finding',
        severity: 'critical',
        schema: ctx.schema,
        object: account,
        params: { account },
        script: `ALTER USER ${quoteIdent('oracle', account)} PASSWORD EXPIRE ACCOUNT LOCK;`,
      } satisfies Finding;
    });
  },
};

/**
 * Index (ou partitions d'index) du schéma inutilisables : les requêtes qui en dépendent
 * échouent (ORA-01502) ou parcourent la table. Correction : ALTER INDEX … REBUILD.
 */
export const oraUnusableIndexes: QueryCheck = {
  id: 'oraUnusableIndexes',
  category: 'performance',
  providers: ORACLE,
  sql: ({ schema }) => `SELECT index_name, table_name, NULL AS partition_name
FROM all_indexes
WHERE owner = ${sqlString('oracle', schema)} AND status = 'UNUSABLE'
UNION ALL
SELECT p.index_name, i.table_name, p.partition_name
FROM all_ind_partitions p
JOIN all_indexes i ON i.owner = p.index_owner AND i.index_name = p.index_name
WHERE p.index_owner = ${sqlString('oracle', schema)} AND p.status = 'UNUSABLE'`,
  evaluate(rows, ctx) {
    return rows.map((row) => {
      const index = text(row.index_name);
      const table = text(row.table_name);
      const partition = text(row.partition_name);
      const name = qualifiedName('oracle', { schema: ctx.schema, name: index });
      return {
        check: 'oraUnusableIndexes',
        variant: partition ? 'partition' : 'finding',
        severity: 'warning',
        schema: ctx.schema,
        table,
        object: partition ? `${index}:${partition}` : index,
        params: { index, table, partition },
        script: partition
          ? `ALTER INDEX ${name} REBUILD PARTITION ${quoteIdent('oracle', partition)};`
          : `ALTER INDEX ${name} REBUILD;`,
      } satisfies Finding;
    });
  },
};

/**
 * Tâches du planificateur en échec ces sept derniers jours (celles que le compte peut voir,
 * ALL_SCHEDULER_JOB_RUN_DETAILS).
 */
export const oraFailedJobs: QueryCheck = {
  id: 'oraFailedJobs',
  category: 'backup',
  providers: ORACLE,
  sql: () => `SELECT owner, job_name, COUNT(*) AS failures,
  ROUND((CAST(SYSTIMESTAMP AS DATE) - CAST(MAX(log_date) AS DATE)) * 24) AS hours_ago
FROM all_scheduler_job_run_details
WHERE status = 'FAILED' AND log_date > SYSTIMESTAMP - INTERVAL '7' DAY
GROUP BY owner, job_name
ORDER BY owner, job_name`,
  evaluate(rows, ctx) {
    return rows.map((row) => {
      const job = `${text(row.owner)}.${text(row.job_name)}`;
      return {
        check: 'oraFailedJobs',
        variant: 'finding',
        severity: 'warning',
        schema: ctx.schema,
        object: job,
        params: {
          job,
          failures: formatNumber(ctx.locale, num(row.failures) ?? 0),
          hours: formatNumber(ctx.locale, num(row.hours_ago) ?? 0),
        },
      } satisfies Finding;
    });
  },
};

const BACKUP_DAYS = 7;

/**
 * Sauvegardes RMAN de la base (V$RMAN_BACKUP_JOB_DETAILS, hors Diagnostics Pack) : aucune
 * réussie, ou la dernière trop ancienne. Les sauvegardes faites par d'autres moyens
 * (instantanés du stockage) n'y figurent pas.
 */
export const oraBackups: QueryCheck = {
  id: 'oraBackups',
  category: 'backup',
  providers: ORACLE,
  requires: true,
  sql: () => `SELECT ROUND(SYSDATE - MAX(end_time), 1) AS days_since
FROM v$rman_backup_job_details
WHERE input_type IN ('DB FULL', 'DB INCR') AND status LIKE 'COMPLETED%'`,
  evaluate(rows, ctx) {
    const days = num(rows[0]?.days_since);
    if (days !== null && days <= BACKUP_DAYS) return [];
    return [
      {
        check: 'oraBackups',
        variant: days === null ? 'never' : 'old',
        severity: days === null ? 'critical' : 'warning',
        schema: ctx.schema,
        object: 'rman',
        params: { days: days === null ? '' : formatNumber(ctx.locale, Math.floor(days)) },
      },
    ];
  },
};

export const ORACLE_CHECKS: readonly QueryCheck[] = [
  oraArchiveLog,
  oraTablespaces,
  oraResourceLimits,
  oraDefaultPasswords,
  oraUnusableIndexes,
  oraFailedJobs,
  oraBackups,
];
