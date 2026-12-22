// Chaîne de connexion collée dans la fenêtre de connexion : base et format reconnus, champs
// extraits (hôte, port, base, compte…), mot de passe retiré (il va au trousseau) et, quand le
// moteur sait s'en servir, chaîne gardée telle quelle (`ConnectionConfig.connectionString`).

import { parseJdbcUrl, sqlServerAddress } from './connectionImport/common';
import {
  entraMethodOf,
  isFileProvider,
  oraclePrivilege,
  type EntraMethod,
  type OraclePrivilege,
  type Provider,
  type SslMode,
} from './types';

/** Forme de la chaîne. */
export type ConnectionFormat =
  | 'url' // postgresql://, mysql://, mariadb://, sqlserver://
  | 'jdbc' // jdbc:…
  | 'ado' // clé=valeur séparées par « ; » (ADO.NET, ODBC, Npgsql, ODP.NET…)
  | 'libpq' // clé=valeur séparées par des espaces (PostgreSQL)
  | 'oracle' // compte/mot de passe@cible, EZConnect, descripteur, alias TNS
  | 'file'; // chemin d'une base SQLite ou DuckDB

/** Champs de la connexion trouvés dans la chaîne (seulement ceux qu'elle donne). */
export interface ConnectionFields {
  host?: string;
  port?: number | null;
  database?: string;
  /** Oracle : `database` est un SID (`hôte:port:SID`, descripteur `SID=`). */
  sid?: boolean;
  username?: string;
  file?: string;
  /** SQLite : fichier chiffré (`Password=` de Microsoft.Data.Sqlite). */
  encrypted?: boolean;
  ssl?: SslMode;
  integrated?: boolean;
  /** SQL Server : Microsoft Entra ID nommé par `Authentication=`. */
  entra?: EntraMethod;
  /** Oracle : « … as sysdba » (SQL*Plus), `DBA Privilege` (ODP.NET). */
  privilege?: OraclePrivilege;
}

export interface ParsedConnection {
  provider: Provider;
  format: ConnectionFormat;
  fields: ConnectionFields;
  /** Mot de passe trouvé dans la chaîne (retiré de `raw`). */
  password?: string;
  /**
   * Chaîne à garder telle quelle, sans mot de passe, si le moteur sait s'en servir pour
   * cette base ; `null` : seuls les champs extraits sont utilisables.
   */
  raw: string | null;
}

/* ── Paires clé=valeur ────────────────────────────────────────────────────── */

interface Pair {
  key: string;
  value: string;
  /** Étendue de la paire dans le texte (séparateur suivant compris), pour la retirer. */
  start: number;
  end: number;
}

/**
 * Paires `clé=valeur` séparées par `;` (ADO.NET : valeurs entre "…", '…' ou {…}, guillemet
 * doublé pour l'échapper) ou par des espaces (libpq : '…' avec \\ pour échapper).
 */
export function pairs(text: string, separator: ';' | ' '): Pair[] {
  const out: Pair[] = [];
  let i = 0;
  const isSep = (ch: string) => (separator === ';' ? ch === ';' : /\s/.test(ch));
  while (i < text.length) {
    while (i < text.length && (isSep(text[i]) || /\s/.test(text[i]))) i++;
    if (i >= text.length) break;
    const start = i;
    const eq = text.indexOf('=', i);
    if (eq < 0) break;
    const key = text.slice(i, eq).trim().toLowerCase();
    i = eq + 1;
    while (i < text.length && text[i] === ' ' && separator === ';') i++;
    if (separator === ' ') while (i < text.length && /\s/.test(text[i])) i++;
    let value = '';
    const quote = text[i];
    if (quote === '"' || quote === "'" || (quote === '{' && separator === ';')) {
      const close = quote === '{' ? '}' : quote;
      i++;
      while (i < text.length) {
        if (separator === ' ' && text[i] === '\\' && i + 1 < text.length) {
          value += text[i + 1];
          i += 2;
        } else if (text[i] === close) {
          if (text[i + 1] === close) {
            value += close;
            i += 2;
          } else {
            i++;
            break;
          }
        } else value += text[i++];
      }
      while (i < text.length && !isSep(text[i])) i++;
    } else {
      const from = i;
      while (i < text.length && !isSep(text[i])) i++;
      value = text.slice(from, i).trim();
    }
    if (i < text.length) i++;
    out.push({ key, value, start, end: i });
  }
  return out;
}

const PASSWORD_KEYS = ['password', 'pwd'];

/** Texte sans les paires de mot de passe (le reste inchangé). */
function withoutPairs(text: string, list: Pair[], keys: string[]): string {
  let out = text;
  for (const p of [...list].reverse())
    if (keys.includes(p.key)) out = out.slice(0, p.start) + out.slice(p.end);
  return out.trim().replace(/;\s*$/, '');
}

const get = (list: Pair[], ...keys: string[]) =>
  list.find((p) => keys.includes(p.key))?.value.trim();

const toPort = (value: string | undefined) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : null;
};

function sslFrom(list: Pair[]): SslMode | undefined {
  const mode = get(list, 'sslmode', 'ssl mode', 'ssl-mode')?.toLowerCase();
  if (mode) {
    if (mode === 'disable' || mode === 'disabled' || mode === 'none') return 'disable';
    if (mode.startsWith('verify') || mode === 'verifyfull') return 'verify-full';
    if (mode === 'require' || mode === 'required') return 'require';
    return 'prefer';
  }
  const encrypt = get(list, 'encrypt')?.toLowerCase();
  if (encrypt === undefined) return undefined;
  if (['false', 'no', 'optional'].includes(encrypt)) return 'disable';
  const trust = get(list, 'trustservercertificate')?.toLowerCase() === 'true';
  return trust ? 'require' : 'verify-full';
}

/* ── Formats ──────────────────────────────────────────────────────────────── */

const URL_PROVIDERS: Record<string, Provider> = {
  postgres: 'postgres',
  postgresql: 'postgres',
  mysql: 'mysql',
  mariadb: 'mariadb',
  sqlserver: 'sql-server',
  mssql: 'sql-server',
};

/** URL `schéma://compte:mot de passe@hôte:port/base?paramètres`. */
function parseUrl(text: string): ParsedConnection | null {
  const m =
    /^([a-z][a-z0-9+.-]*):\/\/(?:([^:@/?#]*)(?::([^@/?#]*))?@)?([^/?#]*)(?:\/([^?#]*))?(?:\?([^#]*))?/i.exec(
      text,
    );
  const provider = m && URL_PROVIDERS[m[1].toLowerCase()];
  if (!m || !provider) return null;
  const decode = (s: string | undefined) => {
    try {
      return decodeURIComponent(s ?? '');
    } catch {
      return s ?? '';
    }
  };
  const query = (m[6] ?? '').split('&').filter(Boolean);
  const params = query.map((q) => {
    const [k, ...v] = q.split('=');
    return { key: decode(k).toLowerCase(), value: decode(v.join('=')) };
  });
  const param = (...keys: string[]) => params.find((p) => keys.includes(p.key))?.value;
  // Plusieurs hôtes (h1:5432,h2:5432) : le premier pour les champs.
  const first = (m[4] ?? '').split(',')[0];
  const hostPort = /^(\[[^\]]+\]|[^:]*)(?::(\d+))?$/.exec(first);
  const password = m[3] !== undefined ? decode(m[3]) : param('password', 'pwd');
  const kept = query.filter((q) => !PASSWORD_KEYS.includes(decode(q.split('=')[0]).toLowerCase()));
  const raw =
    `${m[1]}://${m[2] ? `${m[2]}@` : ''}${m[4] ?? ''}` +
    (m[5] !== undefined ? `/${m[5]}` : '') +
    (kept.length ? `?${kept.join('&')}` : '');
  const sslmode = param('sslmode', 'ssl-mode');
  return {
    provider,
    format: 'url',
    fields: {
      host: decode(hostPort?.[1] ?? first),
      port: toPort(hostPort?.[2]),
      database: decode(m[5]),
      username: decode(m[2]) || param('user') || '',
      ...(sslmode ? { ssl: sslFrom([{ key: 'sslmode', value: sslmode, start: 0, end: 0 }]) } : {}),
    },
    password: password || undefined,
    // Le moteur relit les URL PostgreSQL et MySQL / MariaDB (pas sqlserver://).
    raw: provider === 'sql-server' ? null : raw,
  };
}

/** URL JDBC ; SQL Server seul gardé tel quel (les autres : champs extraits). */
function parseJdbc(text: string): ParsedConnection | null {
  const parsed = parseJdbcUrl(text);
  if (!parsed?.provider) return null;
  let password: string | undefined;
  let raw = text;
  if (parsed.provider === 'sql-server') {
    const semi = text.indexOf(';');
    if (semi >= 0) {
      const list = pairs(text.slice(semi + 1), ';');
      password = get(list, ...PASSWORD_KEYS);
      raw = `${text.slice(0, semi)};${withoutPairs(text.slice(semi + 1), list, PASSWORD_KEYS)}`;
      raw = raw.replace(/;$/, '');
    }
  } else {
    // jdbc:oracle:thin:compte/mot de passe@…, ?password=… / &password=…
    const thin = /^(jdbc:oracle:[a-z0-9]+:)([^/@]+)\/([^@]+)@/i.exec(text);
    if (thin) password = thin[3];
    const query = /[?&;]password=([^&;]*)/i.exec(text)?.[1];
    if (query !== undefined && password === undefined) {
      try {
        password = decodeURIComponent(query);
      } catch {
        password = query;
      }
    }
  }
  return {
    provider: parsed.provider,
    format: 'jdbc',
    fields: {
      host: parsed.host,
      port: parsed.port,
      database: parsed.database,
      ...(parsed.sid ? { sid: true } : {}),
      username: parsed.username || /^jdbc:oracle:[a-z0-9]+:([^/@]+)\//i.exec(text)?.[1] || '',
      file: parsed.file,
      integrated: parsed.integrated,
      ...(parsed.ssl ? { ssl: parsed.ssl } : {}),
      ...(parsed.entra ? { entra: parsed.entra } : {}),
    },
    password,
    raw: parsed.provider === 'sql-server' ? raw : null,
  };
}

/**
 * Descripteur Oracle sur une ligne (copié d'un tnsnames.ora, sur plusieurs) : blancs autour
 * des parenthèses et des `=` retirés ; miroir de `compact` de `tns.rs`.
 */
export function compactDescriptor(descriptor: string): string {
  return descriptor
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\s*([()=])\s*/g, '$1');
}

/**
 * Descripteur Oracle d'une instance désignée par son SID (EZConnect ne connaît que les noms de
 * service) ; miroir de `address` du pilote Oracle (`drivers/oracle.rs`).
 */
export function sidDescriptor(host: string, port: number | null, sid: string): string {
  return `(DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=${host.trim()})(PORT=${port ?? 1521}))(CONNECT_DATA=(SID=${sid.trim()})))`;
}

/** Cible Oracle : `compte/mot de passe@cible`, EZConnect, descripteur ou alias TNS. */
function parseOracle(input: string): ParsedConnection | null {
  // « … as sysdba » à la fin, comme dans SQL*Plus.
  const as = /\s+as\s+(sys\w+)\s*$/i.exec(input);
  const privilege = as ? oraclePrivilege(as[1]) : null;
  const text = privilege && as ? input.slice(0, as.index) : input;
  const m = /^([^/@()\s]+)(?:\/([^@]*))?@(.+)$/s.exec(text);
  const raw = (m ? m[3] : text).trim();
  const target = raw.startsWith('(') ? compactDescriptor(raw) : raw;
  if (!target || /\s/.test(target.replace(/\([^)]*\)/g, '').trim())) return null;
  const parsed = parseJdbcUrl(`jdbc:oracle:thin:@${target}`);
  const sid = !!parsed?.sid;
  return {
    provider: 'oracle',
    format: 'oracle',
    fields: {
      host: parsed?.host ?? '',
      port: parsed?.port ?? null,
      database: parsed?.database ?? target,
      ...(sid ? { sid } : {}),
      ...(m ? { username: m[1] } : {}),
      ...(privilege ? { privilege } : {}),
    },
    password: m?.[2] || undefined,
    // hôte:port:SID (syntaxe JDBC, inconnue du client Oracle) : descripteur équivalent.
    raw:
      sid && parsed && !target.startsWith('(')
        ? sidDescriptor(parsed.host, parsed.port, parsed.database)
        : target,
  };
}

/** Clé=valeur séparées par « ; » : SQL Server, PostgreSQL (Npgsql), MySQL, Oracle, SQLite. */
function parseAdo(text: string, hint: Provider): ParsedConnection | null {
  const list = pairs(text, ';');
  if (list.length === 0) return null;
  const keys = new Set(list.map((p) => p.key));
  const has = (...k: string[]) => k.some((x) => keys.has(x));
  const dataSource = get(list, 'data source', 'datasource');
  const password = get(list, ...PASSWORD_KEYS);
  const username = get(list, 'user id', 'userid', 'uid', 'user', 'username', 'user name');
  const database = get(list, 'initial catalog', 'database', 'dbname');
  // Base : d'après les clés propres à chaque pilote, sinon celle de la fenêtre.
  let provider: Provider = hint;
  if (dataSource && /\.(duckdb|ddb)$/i.test(dataSource)) provider = 'duckdb';
  else if (dataSource && /\.(db|sqlite3?|s3db)$/i.test(dataSource)) provider = 'sqlite';
  else if (
    has('initial catalog', 'integrated security', 'trusted_connection', 'trustservercertificate')
  )
    provider = 'sql-server';
  else if (
    dataSource &&
    !has('server', 'host') &&
    (/\(description/i.test(dataSource) || hint === 'oracle')
  )
    provider = 'oracle';
  else if (has('host', 'username') && !has('uid') && hint !== 'mysql' && hint !== 'mariadb')
    provider = 'postgres';
  else if (has('uid', 'pwd', 'sslmode') && hint !== 'mariadb' && hint !== 'sql-server')
    provider = hint === 'postgres' ? 'postgres' : 'mysql';
  if (isFileProvider(provider))
    return {
      provider,
      format: 'ado',
      // Microsoft.Data.Sqlite : `Password=` est la clé d'un fichier chiffré.
      fields: {
        file: dataSource ?? '',
        ...(provider === 'sqlite' && password ? { encrypted: true } : {}),
      },
      ...(provider === 'sqlite' && password ? { password } : {}),
      raw: null,
    };
  if (provider === 'oracle') {
    const target = parseOracle(dataSource ?? '');
    // ODP.NET : « User Id=/ » pour l'authentification du système, « DBA Privilege=SYSDBA ».
    const privilege = oraclePrivilege(get(list, 'dba privilege'));
    const os = username === '/';
    return target
      ? {
          ...target,
          format: 'ado',
          fields: {
            ...target.fields,
            username: os ? '' : username,
            ...(os ? { integrated: true } : {}),
            ...(privilege ? { privilege } : {}),
          },
          password,
        }
      : null;
  }
  if (provider === 'sql-server') {
    const server = get(list, 'server', 'data source', 'address', 'addr', 'network address') ?? '';
    const integrated = ['true', 'yes', 'sspi'].includes(
      (get(list, 'integrated security', 'trusted_connection') ?? '').toLowerCase(),
    );
    const address = sqlServerAddress(server);
    const entra = entraMethodOf(get(list, 'authentication'));
    return {
      provider,
      format: 'ado',
      fields: {
        host: address.host,
        port: address.port,
        database: database ?? '',
        username: integrated ? '' : (username ?? ''),
        integrated,
        ...(entra ? { entra } : {}),
        ...(sslFrom(list) ? { ssl: sslFrom(list) } : {}),
      },
      password,
      raw: withoutPairs(text, list, PASSWORD_KEYS),
    };
  }
  // PostgreSQL (Npgsql) ou MySQL (Connector/NET) : champs seulement.
  const host = get(list, 'host', 'server', 'data source') ?? '';
  return {
    provider,
    format: 'ado',
    fields: {
      host: host.split(',')[0],
      port: toPort(get(list, 'port')),
      database: database ?? '',
      username: username ?? '',
      ...(sslFrom(list) ? { ssl: sslFrom(list) } : {}),
    },
    password,
    raw: null,
  };
}

/** Clé=valeur de libpq (`host=… port=… dbname=… user=…`), relue telle quelle par le moteur. */
function parseLibpq(text: string): ParsedConnection | null {
  const list = pairs(text, ' ');
  if (!list.some((p) => ['host', 'hostaddr', 'dbname', 'user'].includes(p.key))) return null;
  return {
    provider: 'postgres',
    format: 'libpq',
    fields: {
      host: (get(list, 'host', 'hostaddr') ?? '').split(',')[0],
      port: toPort(get(list, 'port')?.split(',')[0]),
      database: get(list, 'dbname') ?? '',
      username: get(list, 'user') ?? '',
      ...(sslFrom(list) ? { ssl: sslFrom(list) } : {}),
    },
    password: get(list, 'password'),
    raw: withoutPairs(text, list, ['password']),
  };
}

/**
 * Analyse une chaîne de connexion. `hint` : base choisie dans la fenêtre, pour départager
 * les formats communs à plusieurs bases. `null` si rien n'est reconnu.
 */
export function parseConnectionString(input: string, hint: Provider): ParsedConnection | null {
  const text = input.trim();
  if (!text) return null;
  if (/^jdbc:/i.test(text)) return parseJdbc(text);
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) return parseUrl(text);
  if ((text.includes(';') && text.includes('=')) || /^data\s*source\s*=/i.test(text))
    return parseAdo(text, hint);
  if (/^\s*\(description/i.test(text)) return parseOracle(text);
  if (/^[a-z_]+\s*=/i.test(text) && !text.includes(';')) {
    return parseLibpq(text);
  }
  // Fichier d'une base embarquée.
  if (/\.(duckdb|ddb)$/i.test(text) || (hint === 'duckdb' && /[\\/]/.test(text)))
    return { provider: 'duckdb', format: 'file', fields: { file: text }, raw: null };
  if (/\.(db|sqlite3?|s3db)$/i.test(text) || (hint === 'sqlite' && /[\\/]/.test(text)))
    return { provider: 'sqlite', format: 'file', fields: { file: text }, raw: null };
  // compte/mot de passe@cible, //hôte:port/service, hôte:port/service, alias TNS (Oracle).
  if (hint === 'oracle' || /^[^\s/@]+\/[^@\s]*@/.test(text)) return parseOracle(text);
  return null;
}

/* ── Chaîne construite depuis les champs ─────────────────────────────────── */

/** Champs d'une connexion d'où écrire une chaîne. */
export type StringSource = Pick<
  ConnectionFields,
  'host' | 'port' | 'database' | 'sid' | 'username' | 'file' | 'ssl' | 'integrated' | 'entra'
> & {
  provider: Provider;
  privilege?: OraclePrivilege | null;
  /** Chaîne gardée (Oracle : alias TNS ou descripteur, cible reprise telle quelle). */
  connectionString?: string | null;
};

/** Formats proposés pour une base, le premier étant celui que relit le moteur. */
export function stringFormats(provider: Provider): ConnectionFormat[] {
  switch (provider) {
    case 'sql-server':
      return ['ado', 'jdbc'];
    case 'postgres':
      return ['url', 'libpq', 'ado', 'jdbc'];
    case 'mysql':
    case 'mariadb':
      return ['url', 'ado', 'jdbc'];
    case 'oracle':
      return ['oracle', 'ado', 'jdbc'];
    case 'sqlite':
    case 'duckdb':
      return ['file', 'ado', 'jdbc'];
    default:
      return [];
  }
}

/** Valeur ADO.NET : entre guillemets (doublés) si elle contient un séparateur. */
const adoValue = (v: string) => (/[;"'{}=]|^\s|\s$/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
/** Valeur libpq : entre apostrophes (\\ pour échapper) si elle contient un blanc. */
const libpqValue = (v: string) =>
  v === '' || /[\s'\\]/.test(v) ? `'${v.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'` : v;
/** Valeur JDBC de SQL Server : entre accolades si elle contient « ; ». */
const braced = (v: string) => (/[;{}=]/.test(v) ? `{${v.replace(/}/g, '}}')}}` : v);
const enc = encodeURIComponent;

const join = (
  parts: [string, string | null | undefined][],
  sep: string,
  value: (v: string) => string,
) =>
  parts
    .filter((p): p is [string, string] => p[1] !== undefined && p[1] !== null && p[1] !== '')
    .map(([k, v]) => `${k}=${value(v)}`)
    .join(sep);

const SQL_SERVER_ENTRA: Record<EntraMethod, string> = {
  'azure-cli': 'Active Directory Default',
  'service-principal': 'Active Directory Service Principal',
};

const MYSQL_SSL: Record<SslMode, string | null> = {
  disable: 'DISABLED',
  prefer: null,
  require: 'REQUIRED',
  'verify-full': 'VERIFY_IDENTITY',
};
const MYSQL_ADO_SSL: Record<SslMode, string | null> = {
  disable: 'Disabled',
  prefer: null,
  require: 'Required',
  'verify-full': 'VerifyFull',
};
const NPGSQL_SSL: Record<SslMode, string | null> = {
  disable: 'Disable',
  prefer: null,
  require: 'Require',
  'verify-full': 'VerifyFull',
};

/** Cible Oracle : chaîne gardée, descripteur d'un SID, ou EZConnect `//hôte:port/service`. */
function oracleTarget(s: StringSource): string {
  if (s.connectionString?.trim()) return s.connectionString.trim();
  const host = s.host?.trim() ?? '';
  const database = s.database?.trim() ?? '';
  if (!host) return database;
  if (s.sid) return sidDescriptor(host, s.port ?? null, database);
  return `//${host}${s.port ? `:${s.port}` : ''}${database ? `/${database}` : ''}`;
}

/**
 * Chaîne de connexion complète des champs, dans le format demandé (`stringFormats`) :
 * hôte, port, base, compte, chiffrement, authentification ; le mot de passe seulement s'il est
 * donné (saisi dans la fenêtre : celui du trousseau ne quitte pas le moteur). Relue par
 * `parseConnectionString` (testé dans les deux sens).
 */
export function buildConnectionString(
  s: StringSource,
  format: ConnectionFormat,
  password?: string,
): string {
  const host = s.host?.trim() ?? '';
  const database = s.database?.trim() ?? '';
  const user = s.username?.trim() ?? '';
  const pwd = password || undefined;
  const ssl = s.ssl ?? 'prefer';
  switch (s.provider) {
    case 'sql-server': {
      const [name, instance] = host.split('\\');
      const integrated = !!s.integrated;
      const account = integrated ? undefined : user;
      const secret = integrated ? undefined : pwd;
      const auth = s.entra ? SQL_SERVER_ENTRA[s.entra] : undefined;
      const encrypt = ssl === 'disable' ? 'False' : ssl === 'prefer' ? undefined : 'True';
      const trust = ssl === 'require' ? 'True' : ssl === 'verify-full' ? 'False' : undefined;
      if (format === 'jdbc') {
        const params = join(
          [
            ['instanceName', instance],
            ['databaseName', database],
            ['user', account],
            ['password', secret],
            ['integratedSecurity', integrated ? 'true' : undefined],
            ['authentication', auth?.replace(/\s+/g, '')],
            ['encrypt', encrypt?.toLowerCase()],
            ['trustServerCertificate', trust?.toLowerCase()],
          ],
          ';',
          braced,
        );
        return `jdbc:sqlserver://${name}${s.port ? `:${s.port}` : ''}${params ? `;${params}` : ''}`;
      }
      return join(
        [
          ['Server', `${host}${s.port ? `,${s.port}` : ''}`],
          ['Database', database],
          ['User Id', account],
          ['Password', secret],
          ['Integrated Security', integrated ? 'True' : undefined],
          ['Authentication', auth],
          ['Encrypt', encrypt],
          ['TrustServerCertificate', trust],
        ],
        ';',
        adoValue,
      );
    }
    case 'postgres': {
      const mode = ssl === 'prefer' ? undefined : ssl;
      if (format === 'libpq')
        return join(
          [
            ['host', host],
            ['port', s.port ? String(s.port) : undefined],
            ['dbname', database],
            ['user', user],
            ['password', pwd],
            ['sslmode', mode],
          ],
          ' ',
          libpqValue,
        );
      if (format === 'ado')
        return join(
          [
            ['Host', host],
            ['Port', s.port ? String(s.port) : undefined],
            ['Database', database],
            ['Username', user],
            ['Password', pwd],
            ['SSL Mode', NPGSQL_SSL[ssl] ?? undefined],
          ],
          ';',
          adoValue,
        );
      const address = `${host}${s.port ? `:${s.port}` : ''}`;
      if (format === 'jdbc') {
        const query = join(
          [
            ['user', user],
            ['password', pwd],
            ['sslmode', mode],
          ],
          '&',
          enc,
        );
        return `jdbc:postgresql://${address}/${enc(database)}${query ? `?${query}` : ''}`;
      }
      const account = user ? `${enc(user)}${pwd ? `:${enc(pwd)}` : ''}@` : '';
      return `postgresql://${account}${address}/${enc(database)}${mode ? `?sslmode=${mode}` : ''}`;
    }
    case 'mysql':
    case 'mariadb': {
      const scheme = s.provider;
      const address = `${host}${s.port ? `:${s.port}` : ''}`;
      const mode = MYSQL_SSL[ssl];
      if (format === 'ado')
        return join(
          [
            ['Server', host],
            ['Port', s.port ? String(s.port) : undefined],
            ['Database', database],
            ['Uid', user],
            ['Pwd', pwd],
            ['SslMode', MYSQL_ADO_SSL[ssl] ?? undefined],
          ],
          ';',
          adoValue,
        );
      if (format === 'jdbc') {
        const query = join(
          [
            ['user', user],
            ['password', pwd],
            ['sslMode', mode],
          ],
          '&',
          enc,
        );
        return `jdbc:${scheme}://${address}/${enc(database)}${query ? `?${query}` : ''}`;
      }
      const account = user ? `${enc(user)}${pwd ? `:${enc(pwd)}` : ''}@` : '';
      return `${scheme}://${account}${address}/${enc(database)}${mode ? `?ssl-mode=${mode}` : ''}`;
    }
    case 'oracle': {
      const target = oracleTarget(s);
      const os = !!s.integrated;
      if (format === 'ado')
        return join(
          [
            ['Data Source', target],
            ['User Id', os ? '/' : user],
            ['Password', os ? undefined : pwd],
            ['DBA Privilege', s.privilege?.toUpperCase()],
          ],
          ';',
          adoValue,
        );
      if (format === 'jdbc') {
        const jdbcTarget =
          s.sid && host && !s.connectionString ? `${host}:${s.port ?? 1521}:${database}` : target;
        const account = user && !os ? `${user}${pwd ? `/${pwd}` : ''}` : '';
        return `jdbc:oracle:thin:${account}@${jdbcTarget}`;
      }
      const secret = pwd ? `/${/[\s"/@]/.test(pwd) ? `"${pwd}"` : pwd}` : '';
      const account = user && !os ? `${user}${secret}@` : '';
      return `${account}${target}${s.privilege ? ` as ${s.privilege}` : ''}`;
    }
    case 'sqlite':
    case 'duckdb': {
      const file = s.file?.trim() ?? '';
      if (format === 'ado') return `Data Source=${adoValue(file)}`;
      if (format === 'jdbc') return `jdbc:${s.provider}:${file}`;
      return file;
    }
    default:
      return '';
  }
}
