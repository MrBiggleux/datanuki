// Contrôles par requête de PostgreSQL (bilan de santé, #110). Requêtes essayées sur
// PostgreSQL 16 ; évaluations testées dans `queries.test.ts`.

import { sqlString } from '../../ddl/comment';
import { dropIndex } from '../../ddl/drop';
import { qualifiedName } from '../../sql/ident';
import {
  bool,
  formatBytes,
  formatNumber,
  num,
  text,
  type CheckRow,
  type Finding,
  type QueryCheck,
} from '../model';

const PG = ['postgres'] as const;

/** Octets d'un paramètre de `pg_settings` (valeur × unité : `8kB`, `kB`, `MB`…). */
export function settingBytes(setting: string, unit: string): number | null {
  const value = Number(setting);
  if (!Number.isFinite(value)) return null;
  const match = /^(\d*)\s*(B|kB|MB|GB|TB)$/.exec(unit.trim());
  if (!match) return unit.trim() ? null : value;
  const factor = { B: 1, kB: 1024, MB: 1024 ** 2, GB: 1024 ** 3, TB: 1024 ** 4 }[match[2]]!;
  return value * (match[1] ? Number(match[1]) : 1) * factor;
}

/** ALTER SYSTEM puis rechargement de la configuration. */
const alterSystem = (name: string, value: string) =>
  `ALTER SYSTEM SET ${name} = ${value};\nSELECT pg_reload_conf();`;

/**
 * Paramètres risqués : autovacuum ou le comptage des statistiques coupés (tables gonflées,
 * risque de bouclage des identifiants de transaction), fsync ou full_page_writes coupés
 * (données perdues à la première panne), shared_buffers resté à sa valeur d'installation.
 */
export const pgSettings: QueryCheck = {
  id: 'pgSettings',
  category: 'configuration',
  providers: PG,
  sql: () => `SELECT name, setting, unit, boot_val
FROM pg_settings
WHERE name IN ('autovacuum', 'track_counts', 'fsync', 'full_page_writes', 'shared_buffers')`,
  evaluate(rows, ctx) {
    const findings: Finding[] = [];
    const finding = (
      row: CheckRow,
      variant: string,
      severity: Finding['severity'],
      extra: Record<string, string> = {},
      script?: string,
    ) =>
      findings.push({
        check: 'pgSettings',
        variant,
        severity,
        schema: ctx.schema,
        object: text(row.name),
        params: { setting: text(row.name), ...extra },
        script,
      });
    for (const row of rows) {
      const name = text(row.name);
      const off = !bool(row.setting);
      if (name === 'autovacuum' && off)
        finding(row, 'autovacuumOff', 'critical', {}, alterSystem('autovacuum', 'on'));
      else if (name === 'track_counts' && off)
        finding(row, 'trackCountsOff', 'critical', {}, alterSystem('track_counts', 'on'));
      else if (name === 'fsync' && off)
        finding(row, 'fsyncOff', 'critical', {}, alterSystem('fsync', 'on'));
      else if (name === 'full_page_writes' && off)
        finding(row, 'fullPageWritesOff', 'warning', {}, alterSystem('full_page_writes', 'on'));
      else if (name === 'shared_buffers' && text(row.setting) === text(row.boot_val)) {
        const bytes = settingBytes(text(row.setting), text(row.unit));
        finding(row, 'sharedBuffersDefault', 'info', {
          value: bytes === null ? text(row.setting) : formatBytes(ctx.locale, bytes),
        });
      }
    }
    return findings;
  },
};

/** Âge au-delà duquel le bouclage des identifiants approche (le serveur s'arrête vers 2^31). */
const WRAP_WARNING = 1_000_000_000;
const WRAP_CRITICAL = 1_500_000_000;
const WRAP_LIMIT = 2 ** 31;

/**
 * Bouclage des identifiants de transaction (et de MultiXact) : quand l'âge du plus vieil
 * identifiant non « gelé » d'une base approche 2^31, PostgreSQL finit par refuser toute
 * écriture. Correction : VACUUM (FREEZE) dans la base en cause.
 */
export const pgWraparound: QueryCheck = {
  id: 'pgWraparound',
  category: 'storage',
  providers: PG,
  sql: () => `SELECT datname, age(datfrozenxid) AS xid_age, mxid_age(datminmxid) AS mxid_age
FROM pg_database
WHERE datallowconn`,
  evaluate(rows, ctx) {
    const findings: Finding[] = [];
    for (const row of rows)
      for (const [variant, value] of [
        ['transactions', num(row.xid_age)],
        ['multixact', num(row.mxid_age)],
      ] as const) {
        if (value === null || value < WRAP_WARNING) continue;
        const database = text(row.datname);
        findings.push({
          check: 'pgWraparound',
          variant,
          severity: value >= WRAP_CRITICAL ? 'critical' : 'warning',
          schema: ctx.schema,
          object: `${database}:${variant}`,
          params: {
            database,
            age: formatNumber(ctx.locale, value),
            percent: formatNumber(ctx.locale, (value / WRAP_LIMIT) * 100),
          },
          script: 'VACUUM (FREEZE, VERBOSE);',
        });
      }
    return findings;
  },
};

/** Journal retenu par un slot inactif à partir duquel le constat devient critique. */
const SLOT_CRITICAL = 10 * 1024 ** 3;

/**
 * Slot de réplication inactif : le serveur garde tout le journal (WAL) depuis sa dernière
 * lecture, jusqu'à remplir le disque. Correction : supprimer le slot si son consommateur
 * n'existe plus.
 */
export const pgReplicationSlots: QueryCheck = {
  id: 'pgReplicationSlots',
  category: 'storage',
  providers: PG,
  minVersion: 10,
  sql: () => `SELECT slot_name, slot_type, active,
  CASE WHEN pg_is_in_recovery() THEN NULL
       ELSE pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn) END AS retained_bytes
FROM pg_replication_slots`,
  evaluate(rows, ctx) {
    return rows
      .filter((row) => !bool(row.active))
      .map((row) => {
        const retained = num(row.retained_bytes);
        const slot = text(row.slot_name);
        return {
          check: 'pgReplicationSlots',
          variant: retained === null ? 'inactive' : 'inactiveRetained',
          severity: retained !== null && retained >= SLOT_CRITICAL ? 'critical' : 'warning',
          schema: ctx.schema,
          object: slot,
          params: {
            slot,
            type: text(row.slot_type),
            retained: retained === null ? '' : formatBytes(ctx.locale, retained),
          },
          script: `SELECT pg_drop_replication_slot(${sqlString('postgres', slot)});`,
        } satisfies Finding;
      });
  },
};

/**
 * Lignes `trust` de pg_hba.conf : connexion sans mot de passe, critique depuis le réseau.
 * Lire pg_hba_file_rules demande d'être superutilisateur (ou un droit accordé sur la vue).
 */
export const pgHbaTrust: QueryCheck = {
  id: 'pgHbaTrust',
  category: 'security',
  providers: PG,
  minVersion: 10,
  requires: true,
  sql: () => `SELECT line_number, type, array_to_string(database, ',') AS databases,
  array_to_string(user_name, ',') AS roles, address AS client_range
FROM pg_hba_file_rules
WHERE auth_method = 'trust' AND error IS NULL
ORDER BY line_number`,
  evaluate(rows, ctx) {
    return rows.map((row) => {
      const local = text(row.type) === 'local';
      return {
        check: 'pgHbaTrust',
        variant: local ? 'local' : 'network',
        severity: local ? 'warning' : 'critical',
        schema: ctx.schema,
        object: `line ${text(row.line_number)}`,
        params: {
          line: text(row.line_number),
          type: text(row.type),
          databases: text(row.databases),
          roles: text(row.roles),
          range: text(row.client_range),
        },
      } satisfies Finding;
    });
  },
};

const DEAD_MIN = 10_000;
const DEAD_RATIO = 0.2;

/**
 * Tables du schéma où les lignes mortes s'accumulent (plus de 10 000, et plus de 20 % des
 * lignes) : lectures plus lentes, place perdue ; l'autovacuum ne suit pas. Correction :
 * VACUUM (ANALYZE), puis régler l'autovacuum de la table.
 */
export const pgDeadTuples: QueryCheck = {
  id: 'pgDeadTuples',
  category: 'performance',
  providers: PG,
  sql: ({ schema }) => `SELECT relname, n_live_tup, n_dead_tup
FROM pg_stat_user_tables
WHERE schemaname = ${sqlString('postgres', schema)} AND n_dead_tup >= ${DEAD_MIN}`,
  evaluate(rows, ctx) {
    const findings: Finding[] = [];
    for (const row of rows) {
      const dead = num(row.n_dead_tup) ?? 0;
      const live = num(row.n_live_tup) ?? 0;
      const ratio = dead / Math.max(1, dead + live);
      if (dead < DEAD_MIN || ratio < DEAD_RATIO) continue;
      const table = text(row.relname);
      findings.push({
        check: 'pgDeadTuples',
        variant: 'finding',
        severity: 'warning',
        schema: ctx.schema,
        table,
        params: {
          table,
          dead: formatNumber(ctx.locale, dead),
          percent: formatNumber(ctx.locale, ratio * 100),
        },
        script: `VACUUM (ANALYZE) ${qualifiedName('postgres', { schema: ctx.schema, name: table })};`,
      });
    }
    return findings;
  },
};

/** Taille en dessous de laquelle un index jamais lu n'est pas signalé. */
const UNUSED_MIN_BYTES = 1024 ** 2;

/**
 * Index du schéma jamais lus depuis la remise à zéro des statistiques (ni uniques, ni de
 * contrainte) : ils ralentissent les écritures. Les lectures d'un serveur secondaire ne sont
 * pas comptées ici : vérifier avant de supprimer.
 */
export const pgUnusedIndexes: QueryCheck = {
  id: 'pgUnusedIndexes',
  category: 'performance',
  providers: PG,
  sql: ({ schema }) => `SELECT s.relname AS table_name, s.indexrelname AS index_name,
  pg_relation_size(s.indexrelid) AS size_bytes,
  (SELECT stats_reset::date::text FROM pg_stat_database WHERE datname = current_database()) AS since
FROM pg_stat_user_indexes s
JOIN pg_index i ON i.indexrelid = s.indexrelid
WHERE s.schemaname = ${sqlString('postgres', schema)} AND s.idx_scan = 0
  AND NOT i.indisunique AND NOT i.indisprimary
  AND NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conindid = s.indexrelid)`,
  evaluate(rows, ctx) {
    const findings: Finding[] = [];
    for (const row of rows) {
      const size = num(row.size_bytes) ?? 0;
      if (size < UNUSED_MIN_BYTES) continue;
      const table = text(row.table_name);
      const index = text(row.index_name);
      const since = text(row.since);
      findings.push({
        check: 'pgUnusedIndexes',
        variant: since ? 'since' : 'finding',
        severity: 'info',
        schema: ctx.schema,
        table,
        object: index,
        params: { table, index, size: formatBytes(ctx.locale, size), since },
        script: `${dropIndex('postgres', ctx.schema, table, index)};`,
      });
    }
    return findings;
  },
};

/**
 * pg_stat_statements absent : sans lui, impossible de savoir quelles requêtes coûtent le plus
 * (prochaine étape du bilan). Il demande d'être chargé au démarrage du serveur.
 */
export const pgStatStatements: QueryCheck = {
  id: 'pgStatStatements',
  category: 'performance',
  providers: PG,
  sql: () => `SELECT (SELECT count(*) FROM pg_extension WHERE extname = 'pg_stat_statements') AS installed,
  current_setting('shared_preload_libraries') AS preload`,
  evaluate(rows, ctx) {
    const row = rows[0];
    if (!row || (num(row.installed) ?? 0) > 0) return [];
    const preload = text(row.preload);
    const loaded = preload
      .split(',')
      .map((l) => l.trim().replace(/^"|"$/g, ''))
      .includes('pg_stat_statements');
    const libraries = [preload.trim(), 'pg_stat_statements'].filter(Boolean).join(', ');
    return [
      {
        check: 'pgStatStatements',
        variant: loaded ? 'notCreated' : 'notLoaded',
        severity: 'info',
        schema: ctx.schema,
        object: 'pg_stat_statements',
        params: {},
        script: loaded
          ? 'CREATE EXTENSION pg_stat_statements;'
          : `ALTER SYSTEM SET shared_preload_libraries = ${sqlString('postgres', libraries)};\nCREATE EXTENSION pg_stat_statements;`,
      },
    ];
  },
};

export const POSTGRES_CHECKS: readonly QueryCheck[] = [
  pgSettings,
  pgWraparound,
  pgReplicationSlots,
  pgHbaTrust,
  pgDeadTuples,
  pgUnusedIndexes,
  pgStatStatements,
];
