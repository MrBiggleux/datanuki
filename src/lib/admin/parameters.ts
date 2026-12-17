// Paramètres du serveur (#110, phase 3) : lecture par base, et script d'une modification
// (`ALTER SYSTEM … SCOPE` d'Oracle, `ALTER SYSTEM` + rechargement de PostgreSQL, `sp_configure`
// et configurations de la base de SQL Server, `SET GLOBAL` / `SET PERSIST` de MySQL et MariaDB).
// Requêtes et instructions essayées sur de vrais serveurs (PostgreSQL 16, SQL Server 2022,
// Oracle 23ai, MySQL 8.4, MariaDB 10.11) ; testé dans `parameters.test.ts` sur leurs lignes.

import { sqlString } from '../ddl/comment';
import { bool, num, text, type CheckRow } from '../checkup/model';
import type { Provider } from '../types';
import { adminSql, splitList, type AdminContext, type AdminScript } from './model';

/** Nature d'une valeur, pour le champ de saisie. */
export type ParamKind = 'boolean' | 'integer' | 'number' | 'enum' | 'text';

/**
 * Portée d'une modification : en mémoire (jusqu'au redémarrage), dans le fichier de paramètres
 * (au prochain démarrage) ou les deux. PostgreSQL et SQL Server n'en ont qu'une (le fichier
 * `postgresql.auto.conf` relu, `RECONFIGURE`), MariaDB la mémoire seulement.
 */
export type ParamScope = 'both' | 'memory' | 'file';

export interface ServerParameter {
  name: string;
  /** Valeur en vigueur, telle que le serveur l'affiche (« 128MB », « 4G », « ON »…). */
  value: string;
  kind: ParamKind;
  /** Valeurs permises (liste d'un énuméré). */
  values?: string[];
  min?: number;
  max?: number;
  /** Valeur par défaut (inconnue : `null`). */
  defaultValue: string | null;
  /** Valeur changée par rapport au défaut (inconnu : `null`). */
  modified: boolean | null;
  /** Prise en compte au redémarrage seulement. */
  restart: boolean;
  /** Oracle : prise en compte par les nouvelles sessions (`DEFERRED`). */
  deferred?: boolean;
  /** Ne se change pas depuis une session (valeur interne, base enfichable…). */
  readOnly: boolean;
  /** Valeur changée, en attente d'un redémarrage (`null` : aucune ; texte vide : inconnue). */
  pending: string | null;
  category: string | null;
  description: string | null;
  /** SQL Server : option du serveur ou configuration de la base courante. */
  level: 'server' | 'database';
  /** SQL Server : option avancée (visible après « show advanced options »). */
  advanced?: boolean;
}

/** Ce que la lecture apprend du serveur, en plus des paramètres. */
export interface ParameterList {
  parameters: ServerParameter[];
  /** Oracle : instance démarrée avec un SPFILE (sinon, SCOPE = MEMORY seulement). */
  spfile?: boolean;
  /** Oracle : connecté à une base enfichable (PDB). */
  pdb?: boolean;
  /** SQL Server : options avancées déjà affichées (`show advanced options` à 1). */
  advancedShown?: boolean;
}

/** Paramètres de liste de PostgreSQL : un littéral par élément (`GUC_LIST_INPUT`). */
const PG_LISTS = new Set([
  'search_path',
  'shared_preload_libraries',
  'session_preload_libraries',
  'local_preload_libraries',
  'temp_tablespaces',
  'unix_socket_directories',
  'listen_addresses',
  'log_destination',
  'wal_consistency_checking',
  'debug_io_direct',
]);

/** Paramètres de liste d'Oracle : un littéral par élément. */
const ORACLE_LISTS = new Set([
  'control_files',
  'db_file_name_convert',
  'log_file_name_convert',
  'pdb_file_name_convert',
]);

/** Requête des paramètres, selon la base et sa version. */
export function parametersSql(context: AdminContext): string {
  const { provider, version } = context;
  switch (provider) {
    case 'postgres':
      return adminSql(
        'parameters',
        `SELECT name, current_setting(name) AS display, setting, unit, vartype, context, category,
       short_desc, boot_val, reset_val, min_val, max_val,
       array_to_string(enumvals, ',') AS enum_values, pending_restart
  FROM pg_settings
 ORDER BY name`,
      );
    case 'sql-server': {
      const scoped =
        version === null || version >= 13
          ? `
UNION ALL
SELECT 'database', name, CAST(value AS nvarchar(400)), CAST(value AS nvarchar(400)), NULL, NULL,
       1, 0, NULL, CAST(SQL_VARIANT_PROPERTY(value, 'BaseType') AS nvarchar(30)),
       ${version === null || version >= 15 ? 'is_value_default' : 'NULL'}
  FROM sys.database_scoped_configurations`
          : '';
      return adminSql(
        'parameters',
        `SELECT 'server' AS level, name, CAST(value AS nvarchar(400)) AS value,
       CAST(value_in_use AS nvarchar(400)) AS value_in_use,
       CAST(minimum AS nvarchar(30)) AS min_value, CAST(maximum AS nvarchar(30)) AS max_value,
       CAST(is_dynamic AS int) AS is_dynamic, CAST(is_advanced AS int) AS is_advanced,
       CAST(description AS nvarchar(400)) AS description, NULL AS value_type,
       NULL AS is_default
  FROM sys.configurations${scoped}`,
      );
    }
    case 'oracle':
      // V$SYSTEM_PARAMETER : valeurs de l'instance (V$PARAMETER : celles de la session).
      return adminSql(
        'parameters',
        `SELECT p.name, p.type, p.display_value, p.isdefault, p.ismodified,
       p.issys_modifiable, ${version === null || version >= 12 ? 'p.ispdb_modifiable' : "'TRUE' AS ispdb_modifiable"},
       ${version === null || version >= 18 ? 'p.default_value' : 'NULL AS default_value'}, p.description,
       (SELECT LISTAGG(sp.display_value, ', ') WITHIN GROUP (ORDER BY sp.ordinal)
          FROM v$spparameter sp
         WHERE sp.name = p.name AND sp.isspecified = 'TRUE') AS spfile_value,
       SYS_CONTEXT('USERENV', 'CON_ID') AS con_id
  FROM v$system_parameter p
 ORDER BY p.name`,
      );
    case 'mariadb':
      return adminSql(
        'parameters',
        `SELECT LOWER(variable_name) AS name, global_value, global_value_origin, default_value,
       variable_type, numeric_min_value, numeric_max_value, enum_value_list, read_only,
       variable_comment
  FROM information_schema.system_variables
 WHERE variable_scope <> 'SESSION ONLY'
 ORDER BY variable_name`,
      );
    case 'mysql':
      return adminSql(
        'parameters',
        version !== null && version < 8
          ? `SELECT LOWER(variable_name) AS name, variable_value AS value, NULL AS source,
       NULL AS min_value, NULL AS max_value, NULL AS persisted
  FROM performance_schema.global_variables
 ORDER BY variable_name`
          : `SELECT v.variable_name AS name, g.variable_value AS value, v.variable_source AS source,
       v.min_value, v.max_value, p.variable_value AS persisted
  FROM performance_schema.variables_info v
  JOIN performance_schema.global_variables g ON g.variable_name = v.variable_name
  LEFT JOIN performance_schema.persisted_variables p ON p.variable_name = v.variable_name
 ORDER BY v.variable_name`,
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

const PG_MEMORY: Record<string, number> = {
  B: 1,
  kB: 1024,
  '8kB': 8 * 1024,
  MB: 1024 ** 2,
  '16MB': 16 * 1024 ** 2,
};
const PG_TIME: Record<string, number> = { us: 0.001, ms: 1, s: 1000, min: 60_000 };

/**
 * Valeur brute de `pg_settings` (dans l'unité de la colonne `unit`) écrite comme PostgreSQL
 * l'affiche : la plus grande unité qui tombe juste (16384 × 8kB → « 128MB »).
 */
export function pgUnitValue(raw: string, unit: string | null): string {
  const n = Number(raw);
  if (!unit || !Number.isFinite(n) || n <= 0 || !Number.isInteger(n)) return raw;
  if (unit in PG_MEMORY) {
    const bytes = n * PG_MEMORY[unit];
    for (const [name, size] of [
      ['TB', 1024 ** 4],
      ['GB', 1024 ** 3],
      ['MB', 1024 ** 2],
      ['kB', 1024],
    ] as const)
      if (bytes % size === 0) return `${bytes / size}${name}`;
    return `${bytes}B`;
  }
  if (unit in PG_TIME) {
    const ms = n * PG_TIME[unit];
    for (const [name, size] of [
      ['d', 86_400_000],
      ['h', 3_600_000],
      ['min', 60_000],
      ['s', 1000],
      ['ms', 1],
    ] as const)
      if (ms % size === 0) return `${ms / size}${name}`;
    return `${ms}ms`;
  }
  return raw;
}

function postgresParameter(row: CheckRow): ServerParameter {
  const vartype = text(row.vartype);
  const unit = nullable(row.unit);
  const context = text(row.context);
  return {
    name: text(row.name),
    value: text(row.display),
    kind:
      vartype === 'bool'
        ? 'boolean'
        : vartype === 'integer'
          ? 'integer'
          : vartype === 'real'
            ? 'number'
            : vartype === 'enum'
              ? 'enum'
              : 'text',
    values: vartype === 'enum' ? text(row.enum_values).split(',').filter(Boolean) : undefined,
    min: num(row.min_val) ?? undefined,
    max: num(row.max_val) ?? undefined,
    defaultValue: row.boot_val === null ? null : pgUnitValue(text(row.boot_val), unit),
    modified: text(row.reset_val) !== text(row.boot_val),
    restart: context === 'postmaster',
    readOnly: context === 'internal',
    pending: bool(row.pending_restart) ? '' : null,
    category: nullable(row.category),
    description: nullable(row.short_desc),
    level: 'server',
  };
}

function sqlServerParameter(row: CheckRow): ServerParameter {
  const level = text(row.level) === 'database' ? 'database' : 'server';
  const value = text(row.value_in_use);
  const configured = text(row.value);
  const min = num(row.min_value);
  const max = num(row.max_value);
  const type = text(row.value_type).toLowerCase();
  const kind: ParamKind =
    level === 'database'
      ? type === 'bit'
        ? 'boolean'
        : type === 'int' || type === 'bigint'
          ? 'integer'
          : 'text'
      : min === 0 && max === 1
        ? 'boolean'
        : 'integer';
  return {
    name: text(row.name),
    // Configurations de la base : interrupteurs lus 0 / 1, écrits ON / OFF.
    value: level === 'database' && kind === 'boolean' ? (bool(value) ? 'ON' : 'OFF') : value,
    kind,
    min: min ?? undefined,
    max: max ?? undefined,
    defaultValue: null,
    modified:
      row.is_default === null || row.is_default === undefined ? null : !bool(row.is_default),
    restart: !bool(row.is_dynamic),
    readOnly: false,
    pending: level === 'server' && configured !== value ? configured : null,
    category: null,
    description: nullable(row.description),
    level,
    advanced: bool(row.is_advanced),
  };
}

/** Valeur d'Oracle comparable (casse, guillemets et espaces ignorés). */
const oracleComparable = (value: string) => value.replace(/['"\s]/g, '').toUpperCase();

function oracleParameter(row: CheckRow, pdb: boolean): ServerParameter {
  const type = num(row.type);
  const sys = text(row.issys_modifiable).toUpperCase();
  const value = text(row.display_value);
  const spfile = nullable(row.spfile_value);
  return {
    name: text(row.name),
    value,
    kind: type === 1 ? 'boolean' : type === 3 || type === 6 ? 'integer' : 'text',
    defaultValue: nullable(row.default_value),
    modified: !bool(row.isdefault) || text(row.ismodified).toUpperCase() !== 'FALSE',
    restart: sys === 'FALSE',
    deferred: sys === 'DEFERRED',
    readOnly: pdb && !bool(row.ispdb_modifiable),
    pending:
      spfile !== null && oracleComparable(spfile) !== oracleComparable(value) ? spfile : null,
    category: null,
    description: nullable(row.description),
    level: 'server',
  };
}

function mariadbParameter(row: CheckRow): ServerParameter {
  const type = text(row.variable_type).toUpperCase();
  const origin = text(row.global_value_origin).toUpperCase();
  const readOnly = bool(row.read_only);
  const values = nullable(row.enum_value_list)?.split(',');
  return {
    name: text(row.name),
    value: text(row.global_value),
    kind:
      type === 'BOOLEAN'
        ? 'boolean'
        : type === 'ENUM'
          ? 'enum'
          : /INT/.test(type)
            ? 'integer'
            : type === 'DOUBLE'
              ? 'number'
              : 'text',
    values: type === 'ENUM' ? values : undefined,
    min: num(row.numeric_min_value) ?? undefined,
    max: num(row.numeric_max_value) ?? undefined,
    defaultValue: row.default_value === null ? null : text(row.default_value),
    modified: origin !== 'COMPILE-TIME' && origin !== 'AUTO',
    // Variable en lecture seule : seulement par le fichier de configuration, au redémarrage.
    restart: readOnly,
    readOnly,
    pending: null,
    category: null,
    description: nullable(row.variable_comment),
    level: 'server',
  };
}

function mysqlParameter(row: CheckRow): ServerParameter {
  const value = text(row.value);
  const min = num(row.min_value);
  const max = num(row.max_value);
  const ranged = min !== null && max !== null && max > min;
  const persisted = nullable(row.persisted);
  const source = text(row.source).toUpperCase();
  return {
    name: text(row.name),
    value,
    kind: /^(ON|OFF)$/i.test(value)
      ? 'boolean'
      : ranged && /^-?\d+$/.test(value)
        ? 'integer'
        : /^-?\d+(\.\d+)?$/.test(value)
          ? 'number'
          : 'text',
    min: ranged ? min : undefined,
    max: ranged ? max : undefined,
    defaultValue: null,
    modified: source ? source !== 'COMPILED' : null,
    restart: false,
    readOnly: false,
    pending:
      persisted !== null && persisted.toUpperCase() !== value.toUpperCase() ? persisted : null,
    category: null,
    description: null,
    level: 'server',
  };
}

/** Paramètres lus, dans l'ordre des noms (configurations de la base de SQL Server après). */
export function readParameters(provider: Provider, rows: CheckRow[]): ParameterList {
  switch (provider) {
    case 'postgres':
      return { parameters: rows.map(postgresParameter) };
    case 'sql-server': {
      const parameters = rows.map(sqlServerParameter);
      parameters.sort(
        (a, b) =>
          (a.level === b.level ? 0 : a.level === 'server' ? -1 : 1) ||
          a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
      );
      return {
        parameters,
        advancedShown: parameters.some(
          (p) => p.name === 'show advanced options' && p.value === '1',
        ),
      };
    }
    case 'oracle': {
      const pdb = (num(rows[0]?.con_id) ?? 0) > 1;
      const parameters = rows.map((row) => oracleParameter(row, pdb));
      const spfile = parameters.find((p) => p.name === 'spfile');
      return { parameters, pdb, spfile: !!spfile?.value.trim() };
    }
    case 'mariadb':
      return { parameters: rows.map(mariadbParameter) };
    case 'mysql':
      return { parameters: rows.map(mysqlParameter) };
    default:
      return { parameters: [] };
  }
}

/* Modification. */

/**
 * Portées proposées pour un paramètre, la première par défaut ; aucune : il ne se change pas
 * depuis une session.
 */
export function scopesFor(
  context: AdminContext,
  parameter: ServerParameter,
  list: Pick<ParameterList, 'spfile'>,
): ParamScope[] {
  if (parameter.readOnly) return [];
  switch (context.provider) {
    case 'oracle':
      if (list.spfile === false) return parameter.restart ? [] : ['memory'];
      return parameter.restart ? ['file'] : ['both', 'memory', 'file'];
    case 'mysql':
      return context.version !== null && context.version < 8
        ? ['memory']
        : ['both', 'memory', 'file'];
    default:
      return ['both'];
  }
}

/** Valeur saisie vérifiée selon la nature du paramètre ; `null` si elle ne convient pas. */
export function checkValue(provider: Provider, parameter: ServerParameter, input: string) {
  const value = input.trim();
  if (!value) return parameter.kind === 'text' ? value : null;
  switch (parameter.kind) {
    case 'boolean':
      return /^(on|off|true|false|yes|no|1|0)$/i.test(value) ? value : null;
    case 'integer':
      // Unités permises : PostgreSQL (« 64MB », « 5min »), Oracle (« 2G »).
      if (provider === 'postgres') return /^-?\d+\s*[a-zA-Z]*$/.test(value) ? value : null;
      if (provider === 'oracle') return /^\d+[KMGTP]?$/i.test(value) ? value : null;
      return /^-?\d+$/.test(value) ? value : null;
    case 'number':
      return /^-?\d+(\.\d+)?\s*[a-zA-Z]*$/.test(value) ? value : null;
    case 'enum':
      return parameter.values?.some((v) => v.toLowerCase() === value.toLowerCase()) ? value : null;
    default:
      return value;
  }
}

const isOn = (value: string) => /^(on|true|yes|1)$/i.test(value.trim());

/** Valeur écrite dans l'instruction, selon la base et la nature du paramètre. */
export function parameterLiteral(
  provider: Provider,
  parameter: ServerParameter,
  value: string,
): string {
  const v = value.trim();
  switch (provider) {
    case 'postgres':
      // Liste : un littéral par élément, guillemets doubles retirés (`'$user', 'public'`).
      if (PG_LISTS.has(parameter.name))
        return splitList(v)
          .map((item) => sqlString(provider, item.replace(/^"(.*)"$/, '$1')))
          .join(', ');
      return sqlString(provider, v);
    case 'oracle':
      if (parameter.kind === 'boolean') return isOn(v) ? 'TRUE' : 'FALSE';
      if (parameter.kind === 'integer') return v.toUpperCase();
      // Valeur déjà entre guillemets : écrite telle quelle (listes particulières).
      if (/^'/.test(v)) return v;
      if (ORACLE_LISTS.has(parameter.name))
        return splitList(v)
          .map((item) => sqlString(provider, item))
          .join(', ');
      return sqlString(provider, v);
    case 'sql-server':
      if (parameter.level === 'database') {
        if (parameter.kind === 'boolean') return isOn(v) ? 'ON' : 'OFF';
        if (parameter.kind === 'integer' || /^[A-Z_]+$/i.test(v)) return v.toUpperCase();
        return sqlString(provider, v);
      }
      return parameter.kind === 'boolean' ? (isOn(v) ? '1' : '0') : v;
    case 'mysql':
    case 'mariadb':
      // Nombres sans guillemets (« Incorrect argument type » sinon), le reste en texte.
      if (/^-?\d+(\.\d+)?$/.test(v)) return v;
      if (parameter.kind === 'boolean') return isOn(v) ? 'ON' : 'OFF';
      return sqlString(provider, v);
    default:
      return sqlString(provider, v);
  }
}

const ORACLE_SCOPES: Record<ParamScope, string> = {
  both: 'BOTH',
  memory: 'MEMORY',
  file: 'SPFILE',
};
const MYSQL_SCOPES: Record<ParamScope, string> = {
  both: 'PERSIST',
  memory: 'GLOBAL',
  file: 'PERSIST_ONLY',
};

/** Script qui donne `value` au paramètre (`null` : remise à sa valeur par défaut). */
export function parameterScript(
  context: AdminContext,
  list: Pick<ParameterList, 'advancedShown'>,
  parameter: ServerParameter,
  value: string | null,
  scope: ParamScope,
): AdminScript {
  const { provider } = context;
  const name = parameter.name;
  switch (provider) {
    case 'postgres': {
      const set =
        value === null
          ? `ALTER SYSTEM RESET ${name}`
          : `ALTER SYSTEM SET ${name} = ${parameterLiteral(provider, parameter, value)}`;
      // Paramètre lu au démarrage : rien à recharger, le redémarrage le prendra.
      return { statements: parameter.restart ? [set] : [set, 'SELECT pg_reload_conf()'] };
    }
    case 'oracle': {
      if (value === null) {
        // RESET en mémoire : Oracle 12c et après, pour un paramètre modifiable à chaud.
        const resetScope =
          parameter.restart ||
          (context.version !== null && context.version < 12) ||
          scope === 'file'
            ? 'SPFILE'
            : ORACLE_SCOPES[scope];
        return { statements: [`ALTER SYSTEM RESET ${name} SCOPE = ${resetScope}`] };
      }
      const deferred = parameter.deferred && scope !== 'file' ? ' DEFERRED' : '';
      return {
        statements: [
          `ALTER SYSTEM SET ${name} = ${parameterLiteral(provider, parameter, value)}${deferred} SCOPE = ${ORACLE_SCOPES[scope]}`,
        ],
      };
    }
    case 'sql-server': {
      // Pas de valeur par défaut lue pour SQL Server : aucune remise à zéro (`canReset`).
      if (value === null) return { statements: [] };
      if (parameter.level === 'database')
        return {
          statements: [
            `ALTER DATABASE SCOPED CONFIGURATION SET ${name} = ${parameterLiteral(provider, parameter, value)}`,
          ],
        };
      const statements: string[] = [];
      if (parameter.advanced && !list.advancedShown)
        statements.push("EXEC sp_configure 'show advanced options', 1", 'RECONFIGURE');
      statements.push(
        `EXEC sp_configure ${sqlString(provider, name)}, ${parameterLiteral(provider, parameter, value)}`,
        'RECONFIGURE',
      );
      return { statements };
    }
    case 'mysql':
    case 'mariadb': {
      const kind = provider === 'mariadb' ? 'GLOBAL' : MYSQL_SCOPES[scope];
      if (value === null) {
        if (kind === 'GLOBAL') return { statements: [`SET GLOBAL ${name} = DEFAULT`] };
        const reset = `RESET PERSIST IF EXISTS ${name}`;
        return {
          statements: kind === 'PERSIST' ? [reset, `SET GLOBAL ${name} = DEFAULT`] : [reset],
        };
      }
      return {
        statements: [`SET ${kind} ${name} = ${parameterLiteral(provider, parameter, value)}`],
      };
    }
    default:
      return { statements: [] };
  }
}

/**
 * Le paramètre a-t-il une remise à sa valeur par défaut ? SQL Server ne dit pas ses valeurs
 * par défaut : non.
 */
export const canReset = (provider: Provider, parameter: ServerParameter) =>
  !parameter.readOnly && provider !== 'sql-server';

/** Filtre de la liste : texte cherché dans le nom, la valeur et la description. */
export interface ParameterFilter {
  search: string;
  modified?: boolean;
  pending?: boolean;
  category?: string | null;
}

export function filterParameters(
  parameters: ServerParameter[],
  filter: ParameterFilter,
): ServerParameter[] {
  const words = filter.search.toLowerCase().split(/\s+/).filter(Boolean);
  return parameters.filter((p) => {
    if (filter.modified && !p.modified) return false;
    if (filter.pending && p.pending === null) return false;
    if (filter.category && p.category !== filter.category) return false;
    if (!words.length) return true;
    const hay = `${p.name} ${p.value} ${p.description ?? ''}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** Catégories présentes (PostgreSQL), dans l'ordre de la liste. */
export const categoriesOf = (parameters: ServerParameter[]) => [
  ...new Set(parameters.flatMap((p) => (p.category ? [p.category] : []))),
];
