// Tâches planifiées et stockage (#110) dans la démonstration : lignes de la forme de celles des
// vrais serveurs (pg_cron, msdb, DBMS_SCHEDULER, information_schema.EVENTS, DBA_DATA_FILES,
// sys.database_files…), changées par les instructions des écrans (cron.alter_job, sp_start_job,
// DBMS_SCHEDULER.DISABLE, ALTER EVENT, ALTER DATABASE … RESIZE, ADD FILE…). Testé dans
// `demoAdmin.test.ts`.

import { adminIdOf } from '../admin/model';
import type { CheckRow } from '../checkup/model';
import type { ColumnMeta, DbObject, ObjectState, Provider, Row } from '../types';

type Answer = { columns: ColumnMeta[]; rows: Row[] };

function answer(rows: CheckRow[]): Answer {
  const columns = Object.keys(rows[0] ?? {});
  return {
    columns: columns.map((name) => ({ name, typeName: 'text', kind: 'text' })),
    rows: rows.map((row) => columns.map((name) => row[name] ?? null)),
  };
}

const MIB = 1024 * 1024;
const MINUTE = 60_000;

/** Heure UTC (`…Z`) ou heure « du serveur » sans fuseau, à `offset` ms de maintenant. */
const utc = (at: number) => `${new Date(at).toISOString().slice(0, 19)}Z`;
const local = (at: number) => {
  const d = new Date(at);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};

/** Exécution simulée d'une tâche. */
interface DemoRun {
  at: number;
  seconds: number;
  ok: boolean;
  message: string | null;
}

/** Tâche simulée : ce qui ne dépend pas de la base. */
interface DemoJob {
  id: string;
  owner: string;
  name: string;
  enabled: boolean;
  running: boolean;
  system: boolean;
  /** Planification affichée (cron, nom du planning, FREQ=…, intervalle d'un événement). */
  schedule: string | null;
  /** Pas entre deux exécutions (ms) : prochaine exécution et historique. */
  every: number;
  command: string;
  description: string | null;
  runs: DemoRun[];
  /** Message d'un échec simulé ; `null` : réussit. */
  failure: string | null;
  oneTime?: boolean;
}

function history(
  now: number,
  every: number,
  count: number,
  failure: string | null,
  phase: number,
  seconds = 2,
) {
  const runs: DemoRun[] = [];
  // `phase` (entre 0 et 1) décale les tâches : prochaines exécutions à des heures différentes.
  for (let i = count; i >= 1; i--)
    runs.push({
      at: now - i * every + Math.round(every * phase),
      seconds: seconds * (0.7 + ((i * 37) % 10) / 15),
      ok: !failure,
      message: failure,
    });
  return runs;
}

const nextOf = (j: DemoJob, now: number) => {
  const last = j.runs.at(-1)?.at ?? now - j.every / 2;
  let next = last + j.every;
  while (next <= now) next += j.every;
  return next;
};

function demoJobs(provider: Provider, now: number): DemoJob[] {
  const job = (j: Omit<DemoJob, 'running' | 'system' | 'runs'> & Partial<DemoJob>, count = 8) => ({
    running: false,
    system: false,
    ...j,
    runs:
      j.runs ??
      (j.enabled
        ? history(now, j.every, count, j.failure, 0.15 + ((j.name.length * 7) % 10) / 13)
        : []),
  });
  const day = 1440 * MINUTE;
  switch (provider) {
    case 'postgres':
      return [
        job({
          id: '1',
          owner: 'postgres',
          name: 'purge-sessions',
          enabled: true,
          schedule: '*/15 * * * *',
          every: 15 * MINUTE,
          command: 'DELETE FROM app.sessions WHERE expires_at < now()',
          description: null,
          failure: null,
        }),
        job({
          id: '2',
          owner: 'postgres',
          name: 'vacuum-nuit',
          enabled: true,
          schedule: '30 2 * * *',
          every: day,
          command: 'VACUUM (ANALYZE) ventes.commandes',
          description: null,
          failure: null,
        }),
        job({
          id: '3',
          owner: 'reporting',
          name: 'rapport-mensuel',
          enabled: true,
          schedule: '0 6 * * 1',
          every: 7 * day,
          command: 'CALL rapports.calculer_mois()',
          description: null,
          failure: 'ERROR:  relation "rapports.ventes_mois" does not exist',
        }),
        job({
          id: '4',
          owner: 'postgres',
          name: 'export-crm',
          enabled: false,
          schedule: '*/5 * * * *',
          every: 5 * MINUTE,
          command: "COPY (SELECT * FROM crm.contacts) TO PROGRAM 'gzip > /srv/export/crm.gz'",
          description: null,
          failure: null,
        }),
      ];
    case 'sql-server':
      return [
        job({
          id: 'B1F0A1D2-6C61-4E1B-9C8E-1D2A3B4C5D01',
          owner: 'sa',
          name: 'Sauvegarde complète - Ventes',
          enabled: true,
          schedule: 'Chaque nuit à 2 h',
          every: day,
          command:
            "BACKUP DATABASE [Ventes] TO DISK = N'/var/opt/mssql/backup/Ventes.bak' WITH COMPRESSION, INIT",
          description: 'Sauvegarde complète compressée de la base Ventes',
          failure: null,
        }),
        job({
          id: 'B1F0A1D2-6C61-4E1B-9C8E-1D2A3B4C5D02',
          owner: 'sa',
          name: 'Reconstruction des index',
          enabled: true,
          running: true,
          schedule: 'Dimanche 3 h',
          every: 7 * day,
          command: "EXEC dbo.IndexOptimize @Databases = N'USER_DATABASES'",
          description: null,
          failure: null,
        }),
        job({
          id: 'B1F0A1D2-6C61-4E1B-9C8E-1D2A3B4C5D03',
          owner: 'DEMO\\dba',
          name: 'Purge de l’historique',
          enabled: true,
          schedule: 'Toutes les heures',
          every: 60 * MINUTE,
          command:
            'DELETE TOP (5000) FROM dbo.Historique WHERE DateEvenement < DATEADD(MONTH, -6, GETDATE())',
          description: null,
          failure:
            'Executed as user: DEMO\\dba. Transaction (Process ID 61) was deadlocked on lock resources with another process and has been chosen as the deadlock victim. Rerun the transaction. [SQLSTATE 40001] (Error 1205).  The step failed.',
        }),
        job({
          id: 'B1F0A1D2-6C61-4E1B-9C8E-1D2A3B4C5D04',
          owner: 'sa',
          name: 'Import CRM',
          enabled: false,
          schedule: null,
          every: day,
          command: 'EXEC dbo.ImporterContacts',
          description: null,
          failure: null,
        }),
        job({
          id: 'B1F0A1D2-6C61-4E1B-9C8E-1D2A3B4C5D05',
          owner: 'sa',
          name: 'syspolicy_purge_history',
          enabled: true,
          system: true,
          schedule: 'syspolicy_purge_history_schedule',
          every: day,
          command: 'EXECUTE msdb.dbo.sp_syspolicy_purge_history',
          description: null,
          failure: null,
        }),
      ];
    case 'oracle':
      return [
        job({
          id: 'HR.CALCUL_PAIE',
          owner: 'HR',
          name: 'CALCUL_PAIE',
          enabled: true,
          schedule: 'FREQ=MONTHLY;BYMONTHDAY=-1;BYHOUR=22',
          every: 30 * day,
          command: 'BEGIN hr.paie.calculer(SYSDATE); END;',
          description: 'Calcul de la paie du mois',
          failure: null,
        }),
        job({
          id: 'HR.PURGE_AUDIT',
          owner: 'HR',
          name: 'PURGE_AUDIT',
          enabled: true,
          schedule: 'FREQ=DAILY;BYHOUR=3',
          every: day,
          command: 'BEGIN hr.audit_pkg.purger(90); END;',
          description: null,
          failure:
            'ORA-01555: snapshot too old: rollback segment number 9 with name "_SYSSMU9_1650058463$" too small\nORA-06512: at "HR.AUDIT_PKG", line 42',
        }),
        job({
          id: 'HR.REFRESH_MV_VENTES',
          owner: 'HR',
          name: 'REFRESH_MV_VENTES',
          enabled: true,
          running: true,
          schedule: 'FREQ=HOURLY;INTERVAL=1',
          every: 60 * MINUTE,
          command: "BEGIN DBMS_MVIEW.REFRESH('HR.MV_VENTES', 'C'); END;",
          description: null,
          failure: null,
        }),
        job({
          id: 'HR.EXPORT_PAIE',
          owner: 'HR',
          name: 'EXPORT_PAIE',
          enabled: false,
          schedule: 'FREQ=WEEKLY;BYDAY=FRI;BYHOUR=18',
          every: 7 * day,
          command: 'BEGIN hr.paie.exporter; END;',
          description: null,
          failure: null,
        }),
        job({
          id: 'SYS.PURGE_LOG',
          owner: 'SYS',
          name: 'PURGE_LOG',
          enabled: true,
          system: true,
          schedule: 'DAILY_PURGE_SCHEDULE',
          every: day,
          command: 'DBMS_SCHEDULER.AUTO_PURGE',
          description: 'purge log job',
          failure: null,
        }),
      ];
    case 'mysql':
    case 'mariadb':
      return [
        job({
          id: 'boutique.purge_paniers',
          owner: 'boutique',
          name: 'purge_paniers',
          enabled: true,
          schedule: '1 HOUR',
          every: 60 * MINUTE,
          command: 'DELETE FROM paniers WHERE modifie_le < NOW() - INTERVAL 7 DAY',
          description: 'Paniers abandonnés depuis une semaine',
          failure: null,
        }),
        job({
          id: 'boutique.stats_jour',
          owner: 'boutique',
          name: 'stats_jour',
          enabled: true,
          schedule: '1 DAY',
          every: day,
          command: 'CALL calculer_stats(CURRENT_DATE - INTERVAL 1 DAY)',
          description: null,
          failure: null,
        }),
        job({
          id: 'boutique.archive_2025',
          owner: 'boutique',
          name: 'archive_2025',
          enabled: true,
          oneTime: true,
          schedule: null,
          every: 3 * day,
          command: 'CALL archiver_annee(2025)',
          description: null,
          failure: null,
          runs: [],
        }),
        job({
          id: 'boutique.relance_clients',
          owner: 'boutique',
          name: 'relance_clients',
          enabled: false,
          schedule: '1 WEEK',
          every: 7 * day,
          command: 'CALL relancer_clients()',
          description: null,
          failure: null,
        }),
      ];
    default:
      return [];
  }
}

/** Lignes d'une tâche, de la forme lue par `readJobs` pour chaque base. */
function jobRow(provider: Provider, j: DemoJob, now: number): CheckRow {
  const last = j.runs.at(-1) ?? null;
  const failures = j.runs.filter((r) => !r.ok).length;
  const next = j.enabled && !j.oneTime ? nextOf(j, now) : null;
  switch (provider) {
    case 'postgres':
      return {
        id: j.id,
        name: j.name,
        owner: j.owner,
        enabled: j.enabled ? 't' : 'f',
        schedule: j.schedule,
        command: j.command,
        database: 'ventes',
        last_status: j.running ? 'running' : last ? (last.ok ? 'succeeded' : 'failed') : null,
        unfinished: j.running ? 't' : 'f',
        last_run: last ? utc(last.at) : null,
        last_duration: last ? String(last.seconds) : null,
        last_message: last?.message ?? (last ? 'DELETE 0' : null),
        runs: String(j.runs.length),
        failures: String(failures),
      };
    case 'sql-server':
      return {
        id: j.id,
        name: j.name,
        owner: j.owner,
        enabled: j.enabled ? '1' : '0',
        category: j.system ? 'Database Maintenance' : '[Uncategorized (Local)]',
        description: j.description ?? 'No description available.',
        running: j.running ? '1' : '0',
        next_run: next !== null && j.schedule ? local(next) : null,
        last_status: last ? (last.ok ? '1' : '0') : null,
        last_run: last ? local(last.at) : null,
        last_duration: last ? String(Math.round(last.seconds)) : null,
        last_message: last
          ? `The job ${last.ok ? 'succeeded' : 'failed'}.  The Job was invoked by Schedule 12.  The last step to run was step 1.`
          : null,
        step_message: last && !last.ok ? last.message : null,
        schedule: j.schedule,
        command: j.command,
        database_name: j.system ? 'msdb' : 'Ventes',
        runs: String(j.runs.length),
        failures: String(failures),
        is_system: j.system ? '1' : '0',
      };
    case 'oracle':
      return {
        id: j.id,
        owner: j.owner,
        name: j.name,
        enabled: j.enabled ? 'TRUE' : 'FALSE',
        state: j.running ? 'RUNNING' : j.enabled ? 'SCHEDULED' : 'DISABLED',
        schedule: j.schedule,
        schedule_type: j.schedule?.startsWith('FREQ') ? 'CALENDAR' : 'NAMED',
        command: j.command,
        description: j.description,
        category: 'DEFAULT_JOB_CLASS',
        next_run: next !== null ? utc(next) : null,
        last_run: last ? utc(last.at) : null,
        last_duration: last ? String(last.seconds) : null,
        runs: String(j.runs.length),
        failures: String(failures),
        last_status: last ? (last.ok ? 'SUCCEEDED' : 'FAILED') : null,
        last_message: last?.message ?? null,
        is_system: j.system ? 'Y' : 'N',
      };
    default: {
      const [every, field] = (j.schedule ?? '').split(' ');
      const first = j.runs[0]?.at ?? now - j.every / 3;
      return {
        id: j.id,
        owner: j.owner,
        name: j.name,
        definer: 'admin@localhost',
        event_type: j.oneTime ? 'ONE TIME' : 'RECURRING',
        status: j.enabled ? 'ENABLED' : 'DISABLED',
        execute_at: j.oneTime ? local(now + j.every) : null,
        interval_value: j.oneTime ? null : every,
        interval_field: j.oneTime ? null : field,
        starts: j.oneTime ? null : local(first),
        ends: null,
        last_run: last ? local(last.at) : null,
        command: j.command,
        description: j.description ?? '',
      };
    }
  }
}

function runRows(provider: Provider, j: DemoJob): CheckRow[] {
  const runs = j.runs.map((r, i) => ({ ...r, id: String(1000 + i) })).reverse();
  if (j.running)
    runs.unshift({ at: Date.now() - 40_000, seconds: 0, ok: true, message: null, id: '1999' });
  return runs.slice(0, 20).map((r): CheckRow => {
    const running = r.id === '1999';
    switch (provider) {
      case 'postgres':
        return {
          id: r.id,
          status: running ? 'running' : r.ok ? 'succeeded' : 'failed',
          unfinished: running ? 't' : 'f',
          start_time: utc(r.at),
          duration: running ? null : String(r.seconds),
          message: running ? null : (r.message ?? 'DELETE 0'),
        };
      case 'sql-server':
        return {
          id: r.id,
          status: running ? '4' : r.ok ? '1' : '0',
          start_time: local(r.at),
          duration: String(Math.round(r.seconds)),
          message: `The job ${r.ok ? 'succeeded' : 'failed'}.`,
          step_message: r.ok ? null : r.message,
        };
      default:
        return {
          id: r.id,
          status: running ? 'RUNNING' : r.ok ? 'SUCCEEDED' : 'FAILED',
          start_time: utc(r.at),
          duration: String(r.seconds),
          message: r.message,
        };
    }
  });
}

/* Stockage. */

/** Fichier simulé (Oracle, SQL Server). */
interface DemoFile {
  group: string;
  id: number;
  path: string;
  logical: string;
  temp: boolean;
  log: boolean;
  size: number;
  used: number | null;
  autoextend: boolean;
  next: number;
  percent: boolean;
  /** Maximum ; `null` : sans limite. */
  max: number | null;
}

interface DemoStorage {
  /** Oracle : tablespaces (nom, contenu, bigfile). */
  groups: { name: string; contents: string; bigfile: boolean }[];
  files: DemoFile[];
  /** PostgreSQL, MySQL / MariaDB : lignes fixes. */
  groupRows?: CheckRow[];
  itemRows?: CheckRow[];
}

const ORACLE_MAX_BLOCKS = 4194302;
const ORA_DIR = '/opt/oracle/oradata/FREE/RHPDB';

function demoStorage(provider: Provider): DemoStorage {
  const file = (
    f: Partial<DemoFile> & Pick<DemoFile, 'group' | 'id' | 'path' | 'size'>,
  ): DemoFile => ({
    logical: f.path.replace(/^.*[/\\]/, '').replace(/\.\w+$/, ''),
    temp: false,
    log: false,
    used: Math.round(f.size * 0.6),
    autoextend: true,
    next: 10 * MIB,
    percent: false,
    max: null,
    ...f,
  });
  switch (provider) {
    case 'oracle':
      return {
        groups: [
          { name: 'SYSTEM', contents: 'PERMANENT', bigfile: false },
          { name: 'SYSAUX', contents: 'PERMANENT', bigfile: false },
          { name: 'UNDOTBS1', contents: 'UNDO', bigfile: false },
          { name: 'TEMP', contents: 'TEMPORARY', bigfile: false },
          { name: 'USERS', contents: 'PERMANENT', bigfile: false },
          { name: 'HR_DATA', contents: 'PERMANENT', bigfile: false },
          { name: 'HR_INDEX', contents: 'PERMANENT', bigfile: false },
          { name: 'ARCHIVES', contents: 'PERMANENT', bigfile: true },
        ],
        files: [
          file({
            group: 'SYSTEM',
            id: 9,
            path: `${ORA_DIR}/system01.dbf`,
            size: 300 * MIB,
            used: 291 * MIB,
          }),
          file({
            group: 'SYSAUX',
            id: 10,
            path: `${ORA_DIR}/sysaux01.dbf`,
            size: 520 * MIB,
            used: 487 * MIB,
          }),
          file({
            group: 'UNDOTBS1',
            id: 11,
            path: `${ORA_DIR}/undotbs01.dbf`,
            size: 110 * MIB,
            used: 24 * MIB,
          }),
          file({
            group: 'TEMP',
            id: 3,
            temp: true,
            path: `${ORA_DIR}/temp01.dbf`,
            size: 64 * MIB,
            used: null,
          }),
          file({
            group: 'USERS',
            id: 12,
            path: `${ORA_DIR}/users01.dbf`,
            size: 5 * MIB,
            used: 2 * MIB,
          }),
          file({
            group: 'HR_DATA',
            id: 13,
            path: `${ORA_DIR}/hr_data01.dbf`,
            size: 2048 * MIB,
            used: 1980 * MIB,
            autoextend: false,
          }),
          file({
            group: 'HR_DATA',
            id: 14,
            path: `${ORA_DIR}/hr_data02.dbf`,
            size: 1024 * MIB,
            used: 951 * MIB,
            autoextend: false,
          }),
          file({
            group: 'HR_INDEX',
            id: 15,
            path: `${ORA_DIR}/hr_index01.dbf`,
            size: 800 * MIB,
            used: 612 * MIB,
            next: 64 * MIB,
            max: 4096 * MIB,
          }),
          file({
            group: 'ARCHIVES',
            id: 16,
            path: `${ORA_DIR}/archives01.dbf`,
            size: 12 * 1024 * MIB,
            used: 9 * 1024 * MIB,
            next: 1024 * MIB,
            max: 64 * 1024 * MIB,
          }),
        ],
      };
    case 'sql-server':
      return {
        groups: [],
        files: [
          file({
            group: 'PRIMARY',
            id: 1,
            logical: 'Ventes',
            path: '/var/opt/mssql/data/Ventes.mdf',
            size: 1536 * MIB,
            used: 1290 * MIB,
            next: 64 * MIB,
          }),
          file({
            group: 'ARCHIVES',
            id: 3,
            logical: 'Ventes_archives01',
            path: '/var/opt/mssql/data/Ventes_archives01.ndf',
            size: 4096 * MIB,
            used: 3950 * MIB,
            next: 256 * MIB,
            max: 4096 * MIB,
          }),
          file({
            group: 'LOG',
            id: 2,
            log: true,
            logical: 'Ventes_log',
            path: '/var/opt/mssql/data/Ventes_log.ldf',
            size: 512 * MIB,
            used: 96 * MIB,
            next: 10,
            percent: true,
            max: 2 * 1024 * 1024 * MIB,
          }),
        ],
      };
    case 'postgres':
      return {
        groups: [],
        files: [],
        groupRows: [
          { name: 'pg_default', owner: 'postgres', location: null, used_bytes: String(1840 * MIB) },
          { name: 'pg_global', owner: 'postgres', location: null, used_bytes: String(1.2 * MIB) },
          {
            name: 'archives',
            owner: 'postgres',
            location: '/srv/pg/archives',
            used_bytes: String(6.5 * 1024 * MIB),
          },
        ],
        itemRows: [
          { name: 'ventes', tablespace: 'pg_default', size_bytes: String(1420 * MIB) },
          { name: 'reporting', tablespace: 'pg_default', size_bytes: String(398 * MIB) },
          { name: 'postgres', tablespace: 'pg_default', size_bytes: String(7.6 * MIB) },
          { name: 'archives_2024', tablespace: 'archives', size_bytes: String(3.9 * 1024 * MIB) },
          { name: 'archives_2025', tablespace: 'archives', size_bytes: String(2.6 * 1024 * MIB) },
        ],
      };
    case 'mysql':
    case 'mariadb': {
      const table = (schema: string, name: string, rows: number, data: number, index: number) => ({
        table_schema: schema,
        table_name: name,
        engine: provider === 'mariadb' && schema === 'sys' ? 'Aria' : 'InnoDB',
        table_rows: String(rows),
        data_bytes: String(data),
        index_bytes: String(index),
        free_bytes: String(4 * MIB),
      });
      const items = [
        table('boutique', 'commandes', 1_284_000, 412 * MIB, 168 * MIB),
        table('boutique', 'lignes_commande', 4_920_000, 690 * MIB, 241 * MIB),
        table('boutique', 'produits', 18_400, 22 * MIB, 6 * MIB),
        table('boutique', 'clients', 96_000, 41 * MIB, 19 * MIB),
        table('boutique', 'paniers', 12_300, 3 * MIB, 1 * MIB),
        table('stock', 'mouvements', 2_110_000, 310 * MIB, 122 * MIB),
        table('stock', 'entrepots', 12, 16_384, 0),
        table('mysql', 'help_topic', 699, 1.5 * MIB, 0.2 * MIB),
        table('sys', 'sys_config', 6, 16_384, 0),
      ];
      const schemas = ['boutique', 'stock', 'mysql', 'sys'];
      return {
        groups: [],
        files: [],
        itemRows: items,
        groupRows: schemas.map((name) => {
          const own = items.filter((t) => t.table_schema === name);
          const total = (key: 'data_bytes' | 'index_bytes') =>
            String(own.reduce((s, t) => s + Number(t[key]), 0));
          return {
            name,
            tables: String(own.length),
            data_bytes: total('data_bytes'),
            index_bytes: total('index_bytes'),
            free_bytes: String(4 * MIB),
          };
        }),
      };
    }
    default:
      return { groups: [], files: [] };
  }
}

function storageAnswer(provider: Provider, s: DemoStorage, id: 'storage' | 'storageFiles') {
  if (s.groupRows) return answer(id === 'storage' ? s.groupRows : (s.itemRows ?? []));
  if (provider === 'oracle') {
    if (id === 'storage')
      return answer(
        s.groups.map((g) => {
          const files = s.files.filter((f) => f.group === g.name);
          const used = files.reduce((n, f) => n + (f.used ?? 0), 0);
          const max = files.reduce(
            (n, f) => n + (f.autoextend ? (f.max ?? 32 * 1024 * MIB) : f.size),
            0,
          );
          return {
            name: g.name,
            contents: g.contents,
            status: 'ONLINE',
            bigfile: g.bigfile ? 'YES' : 'NO',
            used_bytes: String(used),
            max_bytes: String(max),
          };
        }),
      );
    return answer(
      s.files.map((f) => ({
        kind: f.temp ? 'temp' : 'data',
        tablespace_name: f.group,
        file_id: String(f.id),
        file_name: f.path,
        bytes: String(f.size),
        maxbytes: String(f.autoextend ? (f.max ?? 32 * 1024 * MIB - 8192) : 0),
        maxblocks: String(f.autoextend ? (f.max === null ? ORACLE_MAX_BLOCKS : f.max / 8192) : 0),
        autoextensible: f.autoextend ? 'YES' : 'NO',
        increment_bytes: String(f.autoextend ? f.next : 0),
        status: f.temp ? 'ONLINE' : 'AVAILABLE',
        used_bytes: f.used === null ? null : String(f.used),
      })),
    );
  }
  if (provider === 'sql-server' && id === 'storageFiles')
    return answer(
      s.files.map((f) => ({
        database_name: 'Ventes',
        file_id: String(f.id),
        logical_name: f.logical,
        physical_name: f.path,
        type_desc: f.log ? 'LOG' : 'ROWS',
        filegroup: f.log ? null : f.group,
        state_desc: 'ONLINE',
        size_bytes: String(f.size),
        used_bytes: f.used === null ? null : String(f.used),
        max_bytes: String(f.max === null ? -1 : f.max),
        growth: String(f.autoextend ? (f.percent ? f.next : f.next / 8192) : 0),
        is_percent_growth: f.percent ? '1' : '0',
      })),
    );
  return answer([]);
}

/* État et instructions. */

interface State {
  scheduler: boolean;
  jobs: DemoJob[];
  storage: DemoStorage;
}

const STATES = new Map<Provider, State>();

function stateOf(provider: Provider): State {
  let state = STATES.get(provider);
  if (!state) {
    state = {
      // MySQL : planificateur arrêté, pour montrer le bouton qui le met en marche.
      scheduler: provider !== 'mysql',
      jobs: demoJobs(provider, Date.now()),
      storage: demoStorage(provider),
    };
    STATES.set(provider, state);
  }
  return state;
}

/** Tâches d'un schéma pour l'arborescence (Oracle), dans l'état que montre l'administration. */
export function demoTreeJobs(provider: Provider, schema: string): DbObject[] {
  if (provider !== 'oracle') return [];
  return stateOf(provider)
    .jobs.filter((j) => j.owner === schema)
    .map((j): DbObject => {
      // Arrêtée à la demande (ORA-27365) : ce n'est pas un échec.
      const last = j.runs.at(-1);
      const failed = !j.running && last?.ok === false && !last.message?.startsWith('ORA-27365');
      const states: ObjectState[] = [
        ...(j.running ? (['running'] as const) : j.enabled ? [] : (['disabled'] as const)),
        ...(failed ? (['failed'] as const) : []),
      ];
      return {
        schema,
        name: j.name,
        kind: 'job',
        ...(j.schedule ? { detail: j.schedule } : {}),
        ...(j.description ? { comment: j.description } : {}),
        ...(states.length ? { states } : {}),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Bloc qui recrée une tâche, comme DBMS_METADATA (« PROCOBJ »). */
export function demoJobSource(provider: Provider, schema: string, name: string): string | null {
  const j = stateOf(provider).jobs.find((x) => x.owner === schema && x.name === name);
  if (provider !== 'oracle' || !j) return null;
  const quote = (text: string) => `'${text.replace(/'/g, "''")}'`;
  return `BEGIN
  dbms_scheduler.create_job('"${name}"',
    job_type => 'PLSQL_BLOCK',
    job_action => ${quote(j.command ?? '')},
    repeat_interval => ${quote(j.schedule ?? '')},
    comments => ${j.description ? quote(j.description) : 'NULL'});
${j.enabled ? `  dbms_scheduler.enable('"${name}"');\n` : ''}  COMMIT;
END;
/
`;
}

function probeRow(provider: Provider, state: State): CheckRow {
  const now = Date.now();
  switch (provider) {
    case 'postgres':
      return {
        version: '1.6',
        cron_database: 'ventes',
        cron_timezone: 'GMT',
        current_database: 'ventes',
        server_now: utc(now),
      };
    case 'sql-server':
      return { agent: 'Running' };
    case 'oracle':
      return { job_queue: '40' };
    default:
      return { scheduler: state.scheduler ? 'ON' : 'OFF', server_now: local(now) };
  }
}

/** Nom d'une tâche ou d'un événement dans une instruction (`N'x'`, `'"O"."N"'`, `` `s`.`e` ``). */
const plain = (raw: string) =>
  raw
    .replace(/^N?'|'$/g, '')
    .replace(/''/g, "'")
    .replace(/["`[\]]/g, '');

/** Exécution simulée « maintenant » d'une tâche lancée depuis l'écran. */
function runNow(j: DemoJob) {
  j.runs.push({ at: Date.now(), seconds: 1.2, ok: !j.failure, message: j.failure });
}

function changeJob(provider: Provider, state: State, sql: string): boolean {
  const find = (name: string) =>
    state.jobs.find((j) => j.id === name || j.name === name || `${j.owner}.${j.name}` === name);
  const drop = (j: DemoJob) => (state.jobs = state.jobs.filter((x) => x !== j));
  let m: RegExpExecArray | null;
  switch (provider) {
    case 'postgres': {
      if ((m = /^\s*SELECT\s+cron\.alter_job\((\d+),\s*active\s*:=\s*(true|false)\)/i.exec(sql))) {
        const j = find(m[1]);
        if (j) j.enabled = m[2].toLowerCase() === 'true';
        return true;
      }
      if (
        (m =
          /^\s*UPDATE\s+cron\.job\s+SET\s+active\s*=\s*(true|false)\s+WHERE\s+jobid\s*=\s*(\d+)/i.exec(
            sql,
          ))
      ) {
        const j = find(m[2]);
        if (j) j.enabled = m[1].toLowerCase() === 'true';
        return true;
      }
      if ((m = /^\s*SELECT\s+cron\.unschedule\((\d+)\)/i.exec(sql))) {
        const j = find(m[1]);
        if (j) drop(j);
        return true;
      }
      return false;
    }
    case 'sql-server': {
      m =
        /^\s*EXEC\s+msdb\.dbo\.(sp_start_job|sp_stop_job|sp_update_job|sp_delete_job)\s+@job_name\s*=\s*(N'(?:[^']|'')*')(?:,\s*@enabled\s*=\s*([01]))?/i.exec(
          sql,
        );
      if (!m) return false;
      const j = find(plain(m[2]));
      if (!j) return true;
      switch (m[1].toLowerCase()) {
        case 'sp_start_job':
          runNow(j);
          break;
        case 'sp_stop_job':
          j.running = false;
          j.runs.push({
            at: Date.now(),
            seconds: 3,
            ok: false,
            message: 'The job was stopped prior to completion by User sa.',
          });
          break;
        case 'sp_update_job':
          j.enabled = m[3] === '1';
          break;
        default:
          drop(j);
      }
      return true;
    }
    case 'oracle': {
      m = /DBMS_SCHEDULER\.(RUN_JOB|STOP_JOB|ENABLE|DISABLE|DROP_JOB)\(('(?:[^']|'')*')/i.exec(sql);
      if (!m) return false;
      const j = find(plain(m[2]));
      if (!j) return true;
      switch (m[1].toUpperCase()) {
        case 'RUN_JOB':
          runNow(j);
          break;
        case 'STOP_JOB':
          j.running = false;
          j.runs.push({
            at: Date.now(),
            seconds: 30,
            ok: false,
            message: 'ORA-27365: job has been stopped',
          });
          break;
        case 'ENABLE':
          j.enabled = true;
          break;
        case 'DISABLE':
          j.enabled = false;
          break;
        default:
          drop(j);
      }
      return true;
    }
    case 'mysql':
    case 'mariadb': {
      if (/^\s*SET\s+GLOBAL\s+event_scheduler\s*=\s*ON\s*;?\s*$/i.test(sql)) {
        state.scheduler = true;
        return true;
      }
      if ((m = /^\s*ALTER\s+EVENT\s+(\S+)\s+(ENABLE|DISABLE)\s*;?\s*$/i.exec(sql))) {
        const j = find(plain(m[1]));
        if (j) j.enabled = m[2].toUpperCase() === 'ENABLE';
        return true;
      }
      if ((m = /^\s*DROP\s+EVENT\s+(\S+)\s*;?\s*$/i.exec(sql))) {
        const j = find(plain(m[1]));
        if (j) drop(j);
        return true;
      }
      return false;
    }
    default:
      return false;
  }
}

const megabytes = (value: string) => Number(value) * MIB;

function changeStorage(provider: Provider, storage: DemoStorage, sql: string): boolean {
  let m: RegExpExecArray | null;
  if (provider === 'oracle') {
    if (
      (m = /^\s*ALTER\s+DATABASE\s+(DATAFILE|TEMPFILE)\s+'((?:[^']|'')+)'\s+(.+?)\s*;?\s*$/is.exec(
        sql,
      ))
    ) {
      const f = storage.files.find((x) => x.path === m![2].replace(/''/g, "'"));
      if (!f) return true;
      const action = m[3];
      let a: RegExpExecArray | null;
      if ((a = /^RESIZE\s+(\d+)M$/i.exec(action))) f.size = megabytes(a[1]);
      else if (/^AUTOEXTEND\s+OFF$/i.test(action)) f.autoextend = false;
      else if (
        (a = /^AUTOEXTEND\s+ON\s+NEXT\s+(\d+)M\s+MAXSIZE\s+(UNLIMITED|(\d+)M)$/i.exec(action))
      ) {
        f.autoextend = true;
        f.next = megabytes(a[1]);
        f.max = a[3] ? megabytes(a[3]) : null;
      }
      return true;
    }
    m =
      /^\s*ALTER\s+TABLESPACE\s+"?(\w+)"?\s+ADD\s+(DATAFILE|TEMPFILE)(?:\s+'((?:[^']|'')+)')?\s+SIZE\s+(\d+)M(?:\s+AUTOEXTEND\s+ON\s+NEXT\s+(\d+)M\s+MAXSIZE\s+(UNLIMITED|(\d+)M))?\s*;?\s*$/i.exec(
        sql,
      );
    if (m) {
      const group = m[1].toUpperCase();
      const id = Math.max(0, ...storage.files.map((f) => f.id)) + 1;
      storage.files.push({
        group,
        id,
        path: m[3]?.replace(/''/g, "'") ?? `${ORA_DIR}/o1_mf_${group.toLowerCase()}_${id}.dbf`,
        logical: '',
        temp: m[2].toUpperCase() === 'TEMPFILE',
        log: false,
        size: megabytes(m[4]),
        used: m[2].toUpperCase() === 'TEMPFILE' ? null : MIB,
        autoextend: !!m[5],
        next: m[5] ? megabytes(m[5]) : 0,
        percent: false,
        max: m[7] ? megabytes(m[7]) : null,
      });
      return true;
    }
    return false;
  }
  if (provider === 'sql-server') {
    if (
      (m =
        /^\s*ALTER\s+DATABASE\s+\S+\s+MODIFY\s+FILE\s*\(\s*NAME\s*=\s*N'((?:[^']|'')+)'\s*,\s*(\w+)\s*=\s*([^)]+?)\s*\)\s*;?\s*$/i.exec(
          sql,
        ))
    ) {
      const f = storage.files.find((x) => x.logical === m![1].replace(/''/g, "'"));
      if (!f) return true;
      const value = m[3].trim();
      switch (m[2].toUpperCase()) {
        case 'SIZE':
          f.size = megabytes(value.replace(/MB$/i, ''));
          break;
        case 'FILEGROWTH':
          f.autoextend = value !== '0';
          f.percent = value.endsWith('%');
          f.next = f.percent ? Number(value.slice(0, -1)) : megabytes(value.replace(/MB$/i, ''));
          break;
        case 'MAXSIZE':
          f.max = /^UNLIMITED$/i.test(value) ? null : megabytes(value.replace(/MB$/i, ''));
          break;
      }
      return true;
    }
    m =
      /^\s*ALTER\s+DATABASE\s+\S+\s+ADD\s+(LOG\s+)?FILE\s*\((.+)\)(?:\s+TO\s+FILEGROUP\s+\[?([^\]\s]+)\]?)?\s*;?\s*$/is.exec(
        sql,
      );
    if (m) {
      const option = (name: string) =>
        new RegExp(`${name}\\s*=\\s*(N'(?:[^']|'')*'|[^,]+)`, 'i').exec(m![2])?.[1].trim() ?? '';
      const growth = option('FILEGROWTH');
      const max = option('MAXSIZE');
      storage.files.push({
        group: m[1] ? 'LOG' : (m[3] ?? 'PRIMARY'),
        id: Math.max(0, ...storage.files.map((f) => f.id)) + 1,
        logical: plain(option('NAME')),
        path: plain(option('FILENAME')),
        temp: false,
        log: !!m[1],
        size: megabytes(option('SIZE').replace(/MB$/i, '')),
        used: m[1] ? MIB : 2 * MIB,
        autoextend: growth !== '0' && growth !== '',
        next: megabytes(growth.replace(/MB$/i, '') || '0'),
        percent: false,
        max: !max || /^UNLIMITED$/i.test(max) ? null : megabytes(max.replace(/MB$/i, '')),
      });
      return true;
    }
    return false;
  }
  return false;
}

/**
 * Lecture ou instruction des tâches et du stockage : `null` pour une autre instruction ;
 * sinon les lignes lues (vides pour une modification).
 */
export function demoJobsAndStorage(provider: Provider, sql: string): Answer | null {
  if (!['postgres', 'sql-server', 'oracle', 'mysql', 'mariadb'].includes(provider)) return null;
  const id = adminIdOf(sql);
  const state = stateOf(provider);
  const now = Date.now();
  switch (id) {
    case 'jobsProbe':
      return answer([probeRow(provider, state)]);
    case 'jobs':
      return answer(
        state.jobs
          .map((j) => jobRow(provider, j, now))
          .sort((a, b) => String(a.name).localeCompare(String(b.name))),
      );
    case 'jobRuns': {
      // Tâche désignée par son identifiant ou son nom dans la requête.
      const pgId = /jobid = (\d+)\b/.exec(sql)?.[1];
      const j = state.jobs.find((x) =>
        provider === 'postgres'
          ? x.id === pgId
          : sql.includes(`'${x.id}'`) || sql.includes(`'${x.name}'`),
      );
      return answer(j ? runRows(provider, j) : []);
    }
    case 'storage':
    case 'storageFiles':
      return storageAnswer(provider, state.storage, id);
    case null:
      break;
    default:
      return null;
  }
  if (changeJob(provider, state, sql) || changeStorage(provider, state.storage, sql))
    return answer([]);
  return null;
}
