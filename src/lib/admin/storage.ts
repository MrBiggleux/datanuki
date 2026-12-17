// Stockage d'un serveur (#110, phase 3) : tablespaces et fichiers d'Oracle, groupes de fichiers
// et fichiers de la base courante de SQL Server, tablespaces et bases de PostgreSQL, schémas et
// tables de MySQL / MariaDB. Lecture, taux de remplissage, scripts d'agrandissement (taille,
// croissance automatique, fichier ajouté) quand la base le permet. Testé (`storage.test.ts`,
// lignes relevées sur de vrais serveurs).

import { sqlString } from '../ddl/comment';
import { bool, num, text, type CheckRow } from '../checkup/model';
import { quoteIdent } from '../sql/ident';
import type { Provider } from '../types';
import { adminSql, type AdminContext, type AdminScript } from './model';

export type StorageGroupKind =
  'permanent' | 'temporary' | 'undo' | 'log' | 'filegroup' | 'tablespace' | 'schema';

export type StorageItemKind = 'data' | 'temp' | 'log' | 'database' | 'table';

/** Croissance automatique d'un fichier. */
export interface Growth {
  /** Pas en octets, ou en pour cent (SQL Server). */
  bytes?: number;
  percent?: number;
}

export interface StorageItem {
  id: string;
  /** Chemin du fichier, nom logique (SQL Server), base ou table. */
  name: string;
  /** Nom logique d'un fichier de SQL Server. */
  logical?: string;
  path: string | null;
  kind: StorageItemKind;
  /** Octets alloués (taille du fichier, de la base, de la table). */
  size: number | null;
  used: number | null;
  /** Taille maximale en octets ; `null` : sans limite connue. */
  max: number | null;
  unlimited: boolean;
  /** Croissance automatique : `null` si sans objet ; `{}` désactivée. */
  growth: Growth | null;
  status: string | null;
  /** Détails d'une table (MySQL / MariaDB). */
  rows?: number | null;
  engine?: string | null;
  free?: number | null;
}

export interface StorageGroup {
  id: string;
  name: string;
  kind: StorageGroupKind;
  status: string | null;
  /** Octets occupés, alloués et maximum (fichiers compris). */
  used: number | null;
  size: number | null;
  max: number | null;
  system: boolean;
  /** Tablespace Oracle à un seul fichier (BIGFILE) : il s'agrandit, sans fichier ajouté. */
  bigfile?: boolean;
  location?: string | null;
  owner?: string | null;
  items: StorageItem[];
}

export interface StorageList {
  groups: StorageGroup[];
  /** Base courante (SQL Server : ses fichiers seulement). */
  database?: string | null;
}

/* Requêtes. */

/** Les groupes (tablespaces, schémas) ; SQL Server : rien, ses groupes viennent des fichiers. */
export function storageSql(context: AdminContext): string {
  const { provider, version } = context;
  switch (provider) {
    case 'oracle':
      return adminSql(
        'storage',
        `SELECT t.tablespace_name AS name, t.contents, t.status, t.bigfile,
       m.used_space * t.block_size AS used_bytes, m.tablespace_size * t.block_size AS max_bytes
  FROM dba_tablespaces t
  LEFT JOIN dba_tablespace_usage_metrics m ON m.tablespace_name = t.tablespace_name
 ORDER BY t.tablespace_name`,
      );
    case 'postgres':
      // Taille d'un tablespace : droit CREATE sur lui ou pg_read_all_stats (10 et après).
      return adminSql(
        'storage',
        `SELECT t.spcname AS name, pg_get_userbyid(t.spcowner) AS owner,
       pg_tablespace_location(t.oid) AS location,
       CASE WHEN has_tablespace_privilege(t.oid, 'CREATE')${version === null || version >= 10 ? " OR pg_has_role('pg_read_all_stats', 'MEMBER')" : ''}
            THEN pg_tablespace_size(t.oid) END AS used_bytes
  FROM pg_tablespace t
 ORDER BY t.spcname`,
      );
    case 'mysql':
    case 'mariadb':
      return adminSql(
        'storage',
        `SELECT TABLE_SCHEMA AS name, COUNT(*) AS tables,
       SUM(DATA_LENGTH) AS data_bytes, SUM(INDEX_LENGTH) AS index_bytes, SUM(DATA_FREE) AS free_bytes
  FROM information_schema.TABLES
 WHERE TABLE_TYPE = 'BASE TABLE'
 GROUP BY TABLE_SCHEMA
 ORDER BY TABLE_SCHEMA`,
      );
    default:
      return '';
  }
}

/** Le contenu des groupes : fichiers, bases (PostgreSQL), plus grosses tables (MySQL / MariaDB). */
export function storageItemsSql(context: AdminContext): string {
  const { provider } = context;
  switch (provider) {
    case 'oracle':
      return adminSql(
        'storageFiles',
        `SELECT 'data' AS kind, d.tablespace_name, TO_CHAR(d.file_id) AS file_id, d.file_name, d.bytes,
       d.maxbytes, d.maxblocks, d.autoextensible, d.increment_by * (d.bytes / NULLIF(d.blocks, 0)) AS increment_bytes,
       d.status, d.bytes - NVL((SELECT SUM(f.bytes) FROM dba_free_space f WHERE f.file_id = d.file_id), 0) AS used_bytes
  FROM dba_data_files d
UNION ALL
SELECT 'temp', t.tablespace_name, TO_CHAR(t.file_id), t.file_name, t.bytes, t.maxbytes, t.maxblocks,
       t.autoextensible,
       t.increment_by * (t.bytes / NULLIF(t.blocks, 0)), t.status, NULL
  FROM dba_temp_files t
 ORDER BY 2, 3`,
      );
    case 'sql-server':
      // Pages de 8 Kio ; max_size -1 : sans limite ; growth en pages ou en pour cent.
      return adminSql(
        'storageFiles',
        `SELECT DB_NAME() AS database_name, CONVERT(varchar(12), f.file_id) AS file_id, f.name AS logical_name,
       f.physical_name, f.type_desc, ds.name AS filegroup, f.state_desc,
       CAST(f.size AS bigint) * 8192 AS size_bytes,
       CAST(FILEPROPERTY(f.name, 'SpaceUsed') AS bigint) * 8192 AS used_bytes,
       CASE WHEN f.max_size = -1 THEN -1 ELSE CAST(f.max_size AS bigint) * 8192 END AS max_bytes,
       f.growth, CAST(f.is_percent_growth AS int) AS is_percent_growth
  FROM sys.database_files f
  LEFT JOIN sys.data_spaces ds ON ds.data_space_id = f.data_space_id
 ORDER BY f.type, ds.name, f.file_id`,
      );
    case 'postgres':
      return adminSql(
        'storageFiles',
        `SELECT d.datname AS name, t.spcname AS tablespace,
       CASE WHEN has_database_privilege(d.oid, 'CONNECT') THEN pg_database_size(d.oid) END AS size_bytes
  FROM pg_database d
  JOIN pg_tablespace t ON t.oid = d.dattablespace
 WHERE NOT d.datistemplate
 ORDER BY d.datname`,
      );
    case 'mysql':
    case 'mariadb':
      return adminSql(
        'storageFiles',
        `SELECT TABLE_SCHEMA AS table_schema, TABLE_NAME AS table_name, ENGINE AS engine,
       TABLE_ROWS AS table_rows, DATA_LENGTH AS data_bytes, INDEX_LENGTH AS index_bytes,
       DATA_FREE AS free_bytes
  FROM information_schema.TABLES
 WHERE TABLE_TYPE = 'BASE TABLE'
 ORDER BY DATA_LENGTH + INDEX_LENGTH DESC
 LIMIT 1000`,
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

/** MAXSIZE UNLIMITED d'Oracle : 4 194 302 blocs (fichier ordinaire) ou plus (BIGFILE). */
const ORACLE_UNLIMITED_BLOCKS = 4194302;

const sum = (values: (number | null)[]) =>
  values.some((v) => v !== null) ? values.reduce<number>((a, v) => a + (v ?? 0), 0) : null;

/** Taille maximale d'un journal de SQL Server « sans limite » : 2 Tio. */
const LOG_UNLIMITED = 268435456 * 8192;

const MYSQL_SYSTEM = new Set(['mysql', 'sys', 'performance_schema', 'information_schema']);

export function readStorage(
  provider: Provider,
  groupRows: CheckRow[],
  itemRows: CheckRow[],
): StorageList {
  switch (provider) {
    case 'oracle': {
      const files = itemRows.map((row): StorageItem & { group: string } => {
        const max = num(row.maxbytes);
        const autoextend = bool(row.autoextensible);
        return {
          group: text(row.tablespace_name),
          id: `${text(row.kind)}:${text(row.file_id)}`,
          name: text(row.file_name),
          path: nullable(row.file_name),
          kind: text(row.kind) === 'temp' ? 'temp' : 'data',
          size: num(row.bytes),
          used: num(row.used_bytes),
          max: autoextend ? max : num(row.bytes),
          unlimited: autoextend && (num(row.maxblocks) ?? 0) >= ORACLE_UNLIMITED_BLOCKS,
          growth: autoextend ? { bytes: num(row.increment_bytes) ?? undefined } : {},
          status: nullable(row.status),
        };
      });
      const groups = groupRows.map((row): StorageGroup => {
        const name = text(row.name);
        const contents = text(row.contents).toUpperCase();
        const items = files.filter((f) => f.group === name).map(({ group: _, ...f }) => f);
        return {
          id: name,
          name,
          kind: contents === 'TEMPORARY' ? 'temporary' : contents === 'UNDO' ? 'undo' : 'permanent',
          status: nullable(row.status),
          used: num(row.used_bytes),
          size: sum(items.map((f) => f.size)),
          max: num(row.max_bytes),
          system: name === 'SYSTEM' || name === 'SYSAUX',
          bigfile: bool(row.bigfile),
          items,
        };
      });
      return { groups };
    }
    case 'sql-server': {
      const groups = new Map<string, StorageGroup>();
      for (const row of itemRows) {
        const log = text(row.type_desc).toUpperCase() === 'LOG';
        const groupName = log ? 'LOG' : (nullable(row.filegroup) ?? text(row.type_desc));
        const max = num(row.max_bytes);
        const growth = num(row.growth) ?? 0;
        const item: StorageItem = {
          id: text(row.file_id),
          name: text(row.logical_name),
          logical: text(row.logical_name),
          path: nullable(row.physical_name),
          kind: log ? 'log' : 'data',
          size: num(row.size_bytes),
          used: num(row.used_bytes),
          // Journal : 2 Tio (268 435 456 pages), la limite par défaut, vaut « sans limite ».
          max: max === -1 || (log && max === LOG_UNLIMITED) ? null : max,
          unlimited: max === -1 || (log && max === LOG_UNLIMITED),
          growth:
            growth === 0
              ? {}
              : bool(row.is_percent_growth)
                ? { percent: growth }
                : { bytes: growth * 8192 },
          status: nullable(row.state_desc),
        };
        const group = groups.get(groupName) ?? {
          id: groupName,
          name: groupName,
          kind: log ? 'log' : 'filegroup',
          status: null,
          used: null,
          size: null,
          max: null,
          system: false,
          items: [],
        };
        group.items.push(item);
        groups.set(groupName, group);
      }
      for (const group of groups.values()) {
        group.used = sum(group.items.map((i) => i.used));
        group.size = sum(group.items.map((i) => i.size));
        group.max = group.items.some((i) => i.unlimited)
          ? null
          : sum(group.items.map((i) => i.max));
      }
      return {
        groups: [...groups.values()].sort(
          (a, b) => (a.kind === 'log' ? 1 : 0) - (b.kind === 'log' ? 1 : 0),
        ),
        database: nullable(itemRows[0]?.database_name),
      };
    }
    case 'postgres': {
      const groups = groupRows.map((row): StorageGroup => {
        const name = text(row.name);
        return {
          id: name,
          name,
          kind: 'tablespace',
          status: null,
          used: num(row.used_bytes),
          size: num(row.used_bytes),
          max: null,
          system: name === 'pg_default' || name === 'pg_global',
          location: nullable(row.location),
          owner: nullable(row.owner),
          items: itemRows
            .filter((d) => text(d.tablespace) === name)
            .map((d) => ({
              id: text(d.name),
              name: text(d.name),
              path: null,
              kind: 'database',
              size: num(d.size_bytes),
              used: num(d.size_bytes),
              max: null,
              unlimited: false,
              growth: null,
              status: null,
            })),
        };
      });
      return { groups };
    }
    case 'mysql':
    case 'mariadb': {
      const groups = groupRows.map((row): StorageGroup => {
        const name = text(row.name);
        const used = sum([num(row.data_bytes), num(row.index_bytes)]);
        return {
          id: name,
          name,
          kind: 'schema',
          status: null,
          used,
          // DATA_FREE d'un tablespace partagé se répète sur chacune de ses tables : pas
          // additionné.
          size: used,
          max: null,
          system: MYSQL_SYSTEM.has(name.toLowerCase()),
          items: itemRows
            .filter((t) => text(t.table_schema) === name)
            .map((t) => {
              const size = sum([num(t.data_bytes), num(t.index_bytes)]);
              return {
                id: `${name}.${text(t.table_name)}`,
                name: text(t.table_name),
                path: null,
                kind: 'table',
                size,
                used: size,
                max: null,
                unlimited: false,
                growth: null,
                status: null,
                rows: num(t.table_rows),
                engine: nullable(t.engine),
                free: num(t.free_bytes),
              };
            }),
        };
      });
      return { groups };
    }
    default:
      return { groups: [] };
  }
}

/** Part occupée d'un groupe ou d'un fichier, entre 0 et 1 : par rapport au maximum s'il est connu. */
export function fillRatio(entry: Pick<StorageGroup, 'used' | 'size' | 'max'>): number | null {
  const limit = entry.max ?? entry.size;
  if (entry.used === null || !limit) return null;
  return Math.min(1, Math.max(0, entry.used / limit));
}

/* Modification. */

/** Les fichiers se modifient-ils depuis l'écran ? */
export const filesEditable = (provider: Provider) =>
  provider === 'oracle' || provider === 'sql-server';

/** Le groupe accepte-t-il un fichier de plus ? */
export const canAddFile = (provider: Provider, group: StorageGroup) =>
  filesEditable(provider) && !group.bigfile && group.kind !== 'undo';

/** Tailles saisies, en Mio. */
export interface FileDraft {
  /** Nouvelle taille ; `null` : inchangée. */
  size: number | null;
  autoextend: boolean;
  /** Pas de croissance (Mio), ou pour cent (SQL Server). */
  next: number | null;
  nextPercent?: boolean;
  /** Maximum ; `null` : sans limite. */
  max: number | null;
}

export const MIB = 1024 * 1024;

/** Brouillon d'un fichier existant. */
export function fileDraft(item: StorageItem): FileDraft {
  return {
    size: null,
    autoextend:
      !!item.growth && (item.growth.bytes !== undefined || item.growth.percent !== undefined),
    next:
      item.growth?.percent !== undefined
        ? item.growth.percent
        : item.growth?.bytes !== undefined
          ? Math.max(1, Math.round(item.growth.bytes / MIB))
          : 64,
    nextPercent: item.growth?.percent !== undefined,
    max: item.unlimited || item.max === null ? null : Math.round(item.max / MIB),
  };
}

const mb = (value: number) => `${Math.round(value)}M`;

/** Script de la modification d'un fichier : seulement ce qui change. */
export function fileScript(
  context: AdminContext,
  storage: StorageList,
  item: StorageItem,
  draft: FileDraft,
): AdminScript {
  const { provider } = context;
  const before = fileDraft(item);
  const statements: string[] = [];
  const growthChanged =
    draft.autoextend !== before.autoextend ||
    (draft.autoextend &&
      (draft.next !== before.next ||
        draft.max !== before.max ||
        !!draft.nextPercent !== !!before.nextPercent));
  if (provider === 'oracle') {
    const file = `${item.kind === 'temp' ? 'TEMPFILE' : 'DATAFILE'} ${sqlString(provider, item.path ?? item.name)}`;
    if (draft.size !== null) statements.push(`ALTER DATABASE ${file} RESIZE ${mb(draft.size)}`);
    if (growthChanged)
      statements.push(
        draft.autoextend
          ? `ALTER DATABASE ${file} AUTOEXTEND ON NEXT ${mb(draft.next ?? 64)} MAXSIZE ${draft.max === null ? 'UNLIMITED' : mb(draft.max)}`
          : `ALTER DATABASE ${file} AUTOEXTEND OFF`,
      );
  } else if (provider === 'sql-server') {
    const database = quoteIdent(provider, storage.database ?? '');
    const name = `NAME = ${sqlString(provider, item.logical ?? item.name)}`;
    const options: string[] = [];
    if (draft.size !== null) options.push(`SIZE = ${Math.round(draft.size)}MB`);
    if (growthChanged) {
      options.push(
        draft.autoextend
          ? `FILEGROWTH = ${Math.round(draft.next ?? 64)}${draft.nextPercent ? '%' : 'MB'}`
          : 'FILEGROWTH = 0',
      );
      if (draft.autoextend)
        options.push(
          `MAXSIZE = ${draft.max === null ? 'UNLIMITED' : `${Math.round(draft.max)}MB`}`,
        );
    }
    // MODIFY FILE n'accepte qu'une option à la fois : une instruction par option.
    for (const option of options)
      statements.push(`ALTER DATABASE ${database} MODIFY FILE (${name}, ${option})`);
  }
  return { statements };
}

/** Problème d'une saisie : taille inférieure à l'actuelle (réduire demande un SHRINK), maximum trop petit. */
export function fileDraftProblem(
  provider: Provider,
  item: StorageItem,
  draft: FileDraft,
): 'shrink' | 'max' | 'next' | null {
  const current = (item.size ?? 0) / MIB;
  // SQL Server : MODIFY FILE n'agrandit que ; Oracle réduit tant que l'espace est libre.
  if (draft.size !== null && provider === 'sql-server' && draft.size <= current) return 'shrink';
  if (draft.size !== null && draft.size <= 0) return 'shrink';
  if (draft.autoextend && (draft.next === null || draft.next <= 0)) return 'next';
  if (draft.autoextend && draft.max !== null && draft.max < (draft.size ?? current)) return 'max';
  return null;
}

/** Nouveau fichier d'un groupe. */
export interface NewFileDraft {
  /** Chemin (Oracle sans OMF, SQL Server) ; vide sous Oracle : fichier géré par Oracle (OMF). */
  path: string;
  /** Nom logique (SQL Server). */
  logical: string;
  size: number;
  autoextend: boolean;
  next: number;
  max: number | null;
}

/** Fichier proposé : à côté du premier fichier du groupe, numéro suivant. */
export function newFileDraft(
  provider: Provider,
  group: StorageGroup,
  storage: StorageList,
): NewFileDraft {
  const first = group.items.find((i) => i.path);
  const dir = first?.path ? first.path.replace(/[^/\\]*$/, '') : '';
  const extension =
    provider === 'sql-server'
      ? group.kind === 'log'
        ? '.ldf'
        : '.ndf'
      : (first?.path?.match(/\.\w+$/)?.[0] ?? '.dbf');
  const base =
    provider === 'sql-server'
      ? `${storage.database ?? 'base'}_${group.kind === 'log' ? 'log' : group.name.toLowerCase()}`
      : group.name.toLowerCase();
  let n = group.items.length + 1;
  const taken = new Set(group.items.map((i) => (i.path ?? '').toLowerCase()));
  const name = () => `${base}${String(n).padStart(2, '0')}`;
  while (taken.has(`${dir}${name()}${extension}`.toLowerCase())) n++;
  return {
    path: `${dir}${name()}${extension}`,
    logical: name(),
    size: 100,
    autoextend: true,
    next: 64,
    max: null,
  };
}

export function addFileScript(
  context: AdminContext,
  storage: StorageList,
  group: StorageGroup,
  draft: NewFileDraft,
): AdminScript {
  const { provider } = context;
  const growth = draft.autoextend;
  if (provider === 'oracle') {
    const kind = group.kind === 'temporary' ? 'TEMPFILE' : 'DATAFILE';
    const path = draft.path.trim() ? ` ${sqlString(provider, draft.path.trim())}` : '';
    const auto = growth
      ? ` AUTOEXTEND ON NEXT ${mb(draft.next)} MAXSIZE ${draft.max === null ? 'UNLIMITED' : mb(draft.max)}`
      : '';
    return {
      statements: [
        `ALTER TABLESPACE ${quoteIdent(provider, group.name)} ADD ${kind}${path} SIZE ${mb(draft.size)}${auto}`,
      ],
    };
  }
  if (provider === 'sql-server') {
    const options = [
      `NAME = ${sqlString(provider, draft.logical.trim())}`,
      `FILENAME = ${sqlString(provider, draft.path.trim())}`,
      `SIZE = ${Math.round(draft.size)}MB`,
      `FILEGROWTH = ${growth ? `${Math.round(draft.next)}MB` : '0'}`,
      ...(growth
        ? [`MAXSIZE = ${draft.max === null ? 'UNLIMITED' : `${Math.round(draft.max)}MB`}`]
        : []),
    ].join(', ');
    const database = quoteIdent(provider, storage.database ?? '');
    return {
      statements: [
        group.kind === 'log'
          ? `ALTER DATABASE ${database} ADD LOG FILE (${options})`
          : `ALTER DATABASE ${database} ADD FILE (${options}) TO FILEGROUP ${quoteIdent(provider, group.name)}`,
      ],
    };
  }
  return { statements: [] };
}

/** Modèle d'un nouveau tablespace (ouvert dans une feuille). */
export function tablespaceTemplate(provider: Provider): string {
  switch (provider) {
    case 'oracle':
      return `-- Nouveau tablespace (chemin omis : fichier géré par Oracle si db_create_file_dest est réglé).
CREATE TABLESPACE NOM_DU_TABLESPACE
  DATAFILE 'nom_du_tablespace01.dbf' SIZE 100M
  AUTOEXTEND ON NEXT 64M MAXSIZE 10G;
`;
    case 'postgres':
      return `-- Nouveau tablespace : le dossier doit exister, vide, et appartenir au compte du serveur.
CREATE TABLESPACE nom_du_tablespace LOCATION '/chemin/vers/le/dossier';

-- Y placer une base ou une table :
-- ALTER DATABASE ma_base SET TABLESPACE nom_du_tablespace;
-- ALTER TABLE ma_table SET TABLESPACE nom_du_tablespace;
`;
    case 'sql-server':
      return `-- Nouveau groupe de fichiers de la base courante, avec son premier fichier.
ALTER DATABASE CURRENT ADD FILEGROUP [NOM_DU_GROUPE];
ALTER DATABASE CURRENT ADD FILE (
  NAME = N'nom_logique', FILENAME = N'chemin\\nom_logique.ndf',
  SIZE = 100MB, FILEGROWTH = 64MB, MAXSIZE = UNLIMITED
) TO FILEGROUP [NOM_DU_GROUPE];
`;
    default:
      return '';
  }
}
