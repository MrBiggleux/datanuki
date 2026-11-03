// Lecture des connexions de chaque outil : SQL Developer, DBeaver, DataGrip (et IDE
// JetBrains), SSMS, Azure Data Studio, VS Code (mssql), pgAdmin, MySQL Workbench, Toad for
// Oracle. Les mots de
// passe ne sont repris que de DBeaver (chiffrés avec une clé publique connue) et de SQL
// Developer (déchiffrés par le moteur) ; ceux des autres outils restent à saisir à la
// première connexion.

import { DOMParser, type Element } from '@xmldom/xmldom';
import { oraclePrivilege, splitOracleAccount, type Provider, type SslMode } from '../types';
import {
  adoConnection,
  blankConfig,
  javaColor,
  nearestColor,
  oracleDescriptor,
  parseJdbcUrl,
  parseJsonc,
  port,
  providerOf,
  resolveTns,
  sqlServerAddress,
  text,
  tnsEntries,
  type ImportedConnection,
  type ImportNote,
} from './common';
import { parseConnectionString } from '../connectionString';
import { aliasFields, directFields, TNS_NOTES } from '../tns';

type Json = Record<string, unknown>;
const obj = (value: unknown): Json =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {};
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/**
 * Oracle : privilège donné par l'outil, sinon écrit dans le compte (« sys as sysdba »,
 * DataGrip), et authentification du système (`os`). Autres bases : inchangée.
 */
function withOracleAccount(
  c: ImportedConnection,
  privilege?: string,
  os = false,
): ImportedConnection {
  if (c.config.provider !== 'oracle') return c;
  const account = splitOracleAccount(c.config.username);
  return {
    ...c,
    config: {
      ...c.config,
      username: os ? '' : account.username,
      privilege: oraclePrivilege(privilege) ?? account.privilege,
      integrated: c.config.integrated || os,
    },
  };
}

/** Connexion importée à partir d'une URL JDBC (et de ce que l'outil donne à côté). */
function fromJdbc(
  key: string,
  name: string,
  url: string,
  extra: {
    username?: string;
    folder?: string | null;
    fallback?: string;
    color?: string | null;
    /** Adresse donnée par l'outil à côté de l'URL (champs de SQL Developer). */
    address?: { host: string; port: number | null; database: string };
  },
): ImportedConnection {
  // Retours à la ligne (URL longue coupée dans le fichier) retirés.
  const value = url.replace(/\s*[\r\n]+\s*/g, '').trim();
  const hint = extra.fallback ? providerOf(extra.fallback) : null;
  const parsed = parseJdbcUrl(value);
  // Chaîne lue comme dans la fenêtre de connexion : JDBC, mais aussi ADO.NET, URL
  // (sqlserver://, postgresql://…), clé=valeur ; gardée telle quelle quand le moteur sait
  // s'en servir (tous ses paramètres : instance, chiffrement, domaine…), sans mot de passe.
  const string = value
    ? parseConnectionString(value, parsed?.provider ?? hint ?? 'sql-server')
    : null;
  const provider = parsed?.provider ?? string?.provider ?? hint;
  if (!provider)
    return {
      key,
      config: { ...blankConfig('postgres'), name, folder: extra.folder ?? null },
      notes: [],
      unsupported: value || extra.fallback || name,
    };
  const common = {
    ...blankConfig(provider),
    name,
    color: extra.color ?? null,
    folder: extra.folder ?? null,
    connectionString: string?.provider === provider ? string.raw : null,
  };
  const password = string?.provider === provider ? string.password : undefined;
  const fields = parsed?.provider ? parsed : string?.provider === provider ? string.fields : null;
  if (fields) {
    const notes = parsed?.provider ? parsed.notes : [];
    const config = {
      ...common,
      host: fields.host ?? '',
      port: fields.port ?? null,
      database: fields.database ?? '',
      file: fields.file ?? '',
      username: extra.username || fields.username || '',
      integrated: fields.integrated ?? false,
      ssl: fields.ssl ?? 'prefer',
      ...(fields.sid ? { sid: true } : {}),
    };
    if (!config.host && !config.file && !config.connectionString && !notes.includes('tns'))
      notes.push('no-host');
    return { key, config, notes, ...(password ? { password } : {}) };
  }
  // Base connue (pilote) sans URL lisible : adresse donnée par l'outil, sinon déduite du nom
  // (DataGrip nomme par défaut ses connexions « base@hôte »), sinon à compléter. Une chaîne
  // non reconnue est gardée pour être corrigée dans la fenêtre de connexion.
  const at = /^(?:([^@\s]*)@)?([\w.-]+(?:\\[\w$-]+)?)$/.exec(name.trim());
  const guessed = !extra.address?.host && !!at?.[1] && !!at[2];
  const host = extra.address?.host || (guessed ? at[2] : '');
  return {
    key,
    config: {
      ...common,
      host,
      port: extra.address?.port ?? null,
      database: extra.address?.database || (guessed ? at[1] : ''),
      username: extra.username ?? '',
      connectionString: !host && value ? value : null,
    },
    notes: guessed ? ['guessed'] : host ? [] : value ? ['string'] : ['no-host'],
  };
}

/* ── Oracle SQL Developer ─────────────────────────────────────────────────── */

/**
 * `connections.json` (SQL Developer 4.2 et plus, et export « Exporter les connexions ») ou
 * `connections.xml` (versions plus anciennes) : connexions Oracle de base (hôte, port,
 * service ou SID), TNS, URL personnalisée ; autres bases par leur URL JDBC.
 */
/** Ce que le moteur joint à un fichier de SQL Developer. */
export interface SqlDeveloperExtras {
  /** `tnsnames.ora` du poste, pour les connexions par alias TNS. */
  tnsnames?: string;
  /** Mots de passe déchiffrés par le moteur, par nom de connexion. */
  passwords?: Record<string, string>;
}

/**
 * Alias TNS trouvé dans `tnsnames.ora` : remplacé par l'hôte, le port et le service (choix
 * par défaut de `withTnsChoice`, connexion directe), l'alias gardé pour l'autre choix.
 */
function withTns(c: ImportedConnection, entries: Map<string, string>): ImportedConnection {
  const alias = c.config.database;
  const descriptor = c.notes.includes('tns') && resolveTns(entries, alias);
  const target = descriptor ? oracleDescriptor(descriptor) : null;
  if (!descriptor || !target?.host) return c;
  return {
    ...c,
    config: {
      ...c.config,
      host: target.host,
      port: target.port,
      database: target.database,
      ...(target.sid ? { sid: true } : {}),
    },
    notes: [...c.notes.filter((n) => n !== 'tns' && n !== 'no-host'), ...target.notes],
    tns: { alias, descriptor },
  };
}

/**
 * Connexions d'un `tnsnames.ora` : une connexion Oracle par alias (compte à saisir, ou
 * `account` donné pour toutes), nommée comme lui.
 */
export function tnsnames(source: string, account = ''): ImportedConnection[] {
  return Array.from(tnsEntries(source), ([alias, descriptor], i) => ({
    key: `tns-${i}`,
    config: { ...blankConfig('oracle'), name: alias, username: account.trim() },
    notes: [],
    tns: { alias, descriptor },
  }));
}

/**
 * Choix de l'import pour les connexions par alias TNS : gardées par leur alias (suivent les
 * changements de `tnsnames.ora`, adresses de secours comprises) ou directes (sans le
 * fichier : hôte, port et service, ou le descripteur entier s'il en dit plus).
 */
export function withTnsChoice(c: ImportedConnection, keepAlias: boolean): ImportedConnection {
  if (!c.tns) return c;
  const notes = c.notes.filter((n) => !TNS_NOTES.includes(n));
  const fields = keepAlias
    ? aliasFields(c.tns.alias, c.tns.descriptor)
    : directFields(c.tns.descriptor).fields;
  return { ...c, config: { ...c.config, ...fields }, notes };
}

export function sqlDeveloper(
  source: string,
  extras: SqlDeveloperExtras = {},
): ImportedConnection[] {
  const tns = tnsEntries(extras.tnsnames ?? '');
  const infos = sqlDeveloperInfos(source);
  return sqlDeveloperEntries(infos).map((c, i) => {
    const password = extras.passwords?.[infos[i].name];
    return withTns(password ? { ...c, password } : c, tns);
  });
}

/** Connexions d'un fichier de SQL Developer (JSON, ou XML des anciennes versions). */
function sqlDeveloperInfos(source: string): { name: string; info: Json }[] {
  const entries: { name: string; info: Json }[] = [];
  if (source.trimStart().startsWith('<')) {
    const doc = new DOMParser().parseFromString(source, 'text/xml');
    const references = Array.from(doc.getElementsByTagName('Reference'));
    for (const ref of references) {
      const info: Json = {};
      for (const addr of Array.from(ref.getElementsByTagName('StringRefAddr'))) {
        const type = addr.getAttribute('addrType');
        const contents = addr.getElementsByTagName('Contents')[0]?.textContent ?? '';
        if (type) info[type] = contents;
      }
      entries.push({ name: ref.getAttribute('name') ?? text(info.ConnName), info });
    }
  } else {
    for (const c of list(obj(JSON.parse(source)).connections)) {
      const info = obj(obj(c).info);
      entries.push({ name: text(obj(c).name) || text(info.ConnName), info });
    }
  }
  return entries;
}

function sqlDeveloperEntries(infos: { name: string; info: Json }[]): ImportedConnection[] {
  // Rôle (SYSDBA…) et authentification du système d'exploitation.
  return infos.map(({ name, info }, i) =>
    withOracleAccount(
      sqlDeveloperEntry(name, info, i),
      text(info.role ?? info.Role),
      text(info.OS_AUTHENTICATION) === 'true',
    ),
  );
}

function sqlDeveloperEntry(name: string, info: Json, i: number): ImportedConnection {
  const key = `sqldev-${i}`;
  const color = javaColor(info['Connection-Color-For-Editors']);
  const username = text(info.user);
  const type = text(info.RaptorConnectionType) || 'Oracle';
  const folder = text(info.folder) || null;
  if (!/oracle/i.test(type) || text(info.OracleConnectionType) === 'ADVANCED')
    return fromJdbc(key, name, text(info.customUrl), {
      username,
      folder,
      fallback: type,
      color,
      address: {
        host: text(info.hostname),
        port: port(info.port),
        database: text(info.database ?? info.serviceName),
      },
    });
  const notes: ImportNote[] = [];
  const config = {
    ...blankConfig('oracle'),
    name,
    username,
    color,
    folder,
    host: text(info.hostname),
    port: port(info.port),
    database: text(info.serviceName),
  };
  if (!config.database && text(info.sid))
    Object.assign(config, { database: text(info.sid), sid: true });
  const connectionType = text(info.OracleConnectionType);
  if (connectionType === 'TNS') {
    config.database = text(info.TnsEntry ?? info.tnsEntry ?? info.customUrl);
    config.host = '';
    notes.push('tns');
  } else if (connectionType && connectionType !== 'BASIC') notes.push('url');
  if (text(info.KERBEROS_AUTHENTICATION) === 'true') notes.push('kerberos');
  if (!config.host && !notes.includes('tns')) notes.push('no-host');
  return { key, config, notes };
}

/* ── DBeaver ──────────────────────────────────────────────────────────────── */

/** Clé (publique) avec laquelle DBeaver chiffre `credentials-config.json`. */
const DBEAVER_KEY = 'babb4a9f774ab853c96c2d653dfe544a';

/** Identifiants d'un `credentials-config.json` de DBeaver (AES-CBC, clé connue). */
export async function dbeaverCredentials(
  bytes: Uint8Array,
): Promise<Record<string, { user?: string; password?: string }>> {
  if (bytes.length <= 16) return {};
  const raw = new Uint8Array(DBEAVER_KEY.match(/../g)!.map((h) => parseInt(h, 16)));
  const key = await crypto.subtle.importKey('raw', raw, 'AES-CBC', false, ['decrypt']);
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-CBC', iv: bytes.slice(0, 16) },
    key,
    bytes.slice(16),
  );
  const json = obj(JSON.parse(new TextDecoder().decode(plain)));
  const out: Record<string, { user?: string; password?: string }> = {};
  for (const [id, value] of Object.entries(json)) {
    const c = obj(obj(value)['#connection']);
    out[id] = { user: text(c.user) || undefined, password: text(c.password) || undefined };
  }
  return out;
}

const DBEAVER_COLORS: Record<string, string> = { prod: 'red', test: 'orange', dev: 'green' };

/** `data-sources.json` de DBeaver (et ses identifiants, s'ils ont pu être lus). */
export function dbeaver(
  source: string,
  credentials: Record<string, { user?: string; password?: string }> = {},
): ImportedConnection[] {
  const json = obj(JSON.parse(source));
  return Object.entries(obj(json.connections)).map(([id, value]) => {
    const c = obj(value);
    const conf = obj(c.configuration);
    const name = text(c.name) || id;
    const driver = `${text(c.provider)} ${text(c.driver)}`;
    const folder = text(c.folder) || null;
    const color = DBEAVER_COLORS[text(conf.type)] ?? null;
    const credential = credentials[id] ?? {};
    const username = credential.user ?? text(conf.user);
    const url = text(conf.url);
    let imported: ImportedConnection;
    const provider = (url && parseJdbcUrl(url)?.provider) || providerOf(driver);
    if (provider && text(conf.host)) {
      imported = {
        key: `dbeaver-${id}`,
        config: {
          ...blankConfig(provider),
          name,
          host: text(conf.host),
          port: port(conf.port),
          database: text(conf.database),
          username,
          color,
          folder,
        },
        notes: [],
      };
      const fromUrl = url ? parseJdbcUrl(url) : null;
      if (fromUrl) {
        imported.config.integrated = fromUrl.integrated;
        imported.config.ssl = fromUrl.ssl ?? 'prefer';
        imported.notes.push(...fromUrl.notes);
        if (provider === 'sql-server' && fromUrl.host.includes('\\'))
          imported.config.host = fromUrl.host;
      }
      if (provider === 'oracle' && !imported.config.database)
        imported.config.database = text(conf.database);
    } else if (provider === 'sqlite' || provider === 'duckdb') {
      imported = {
        key: `dbeaver-${id}`,
        config: {
          ...blankConfig(provider),
          name,
          file: text(conf.database) || parseJdbcUrl(url)?.file || '',
          color,
          folder,
        },
        notes: [],
      };
    } else {
      imported = fromJdbc(`dbeaver-${id}`, name, url, {
        username,
        folder,
        fallback: driver,
        color,
      });
    }
    if (credential.password) imported.password = credential.password;
    if (obj(obj(conf.handlers)['ssh_tunnel']).enabled === true) imported.notes.push('ssh');
    // Oracle : « Rôle » de DBeaver (SYSDBA…) dans les propriétés du pilote.
    return withOracleAccount(
      imported,
      text(obj(conf['provider-properties'])['@dbeaver-internal-logon@']),
    );
  });
}

/* ── DataGrip et IDE JetBrains ────────────────────────────────────────────── */

/** `dataSources.xml` (et `dataSources.local.xml` pour les noms d'utilisateur). */
export function datagrip(source: string, local = ''): ImportedConnection[] {
  const parse = (xml: string) => new DOMParser().parseFromString(xml, 'text/xml');
  const users = new Map<string, string>();
  const urls = new Map<string, string>();
  if (local.trim())
    for (const ds of Array.from(parse(local).getElementsByTagName('data-source'))) {
      const id = ds.getAttribute('uuid') ?? ds.getAttribute('name') ?? '';
      const user = ds.getElementsByTagName('user-name')[0]?.textContent?.trim();
      if (user) users.set(id, user);
      const url = ds.getElementsByTagName('jdbc-url')[0]?.textContent?.trim();
      if (url) urls.set(id, url);
    }
  const child = (el: Element, tag: string) =>
    el.getElementsByTagName(tag)[0]?.textContent?.trim() ?? '';
  return Array.from(parse(source).getElementsByTagName('data-source')).map((ds, i) => {
    const uuid = ds.getAttribute('uuid') ?? '';
    const name = ds.getAttribute('name') ?? `#${i + 1}`;
    // URL : dans dataSources.xml, sinon dans dataSources.local.xml.
    const url = child(ds, 'jdbc-url') || ds.getAttribute('url') || urls.get(uuid) || '';
    // Oracle : compte « sys as sysdba » (manière de DataGrip de choisir le rôle).
    return withOracleAccount(
      fromJdbc(`datagrip-${uuid || i}`, name, url, {
        username: users.get(uuid) ?? users.get(name),
        folder: ds.getAttribute('group') || null,
        fallback: child(ds, 'driver-ref'),
      }),
    );
  });
}

/* ── SQL Server Management Studio ─────────────────────────────────────────── */

/**
 * Serveurs enregistrés de SSMS (`RegSrvr.xml`, ou export `.regsrvr`) : moteur de base de
 * données seulement, groupes en dossiers ; mot de passe chiffré par DPAPI repris quand le
 * moteur a pu le déchiffrer (Windows, même compte : `passwords`, par valeur chiffrée).
 */
export function ssms(source: string, passwords: Record<string, string> = {}): ImportedConnection[] {
  const doc = new DOMParser().parseFromString(source.replace(/^\uFEFF/, ''), 'text/xml');
  const out: ImportedConnection[] = [];
  const all = Array.from(doc.getElementsByTagName('*'));
  for (const server of all.filter((e) => e.localName === 'RegisteredServer')) {
    const field = (name: string) =>
      Array.from(server.childNodes)
        .filter((n): n is Element => n.nodeType === 1)
        .find((n) => n.localName === name)
        ?.textContent?.trim() ?? '';
    const type = field('ServerType');
    if (type && type !== 'DatabaseEngine') continue;
    // Groupe : chemin du document (/…/ServerGroup/Prod/ServerGroup/Paris/RegisteredServer/…).
    let document: Element | null = server;
    while (document && document.localName !== 'document')
      document = document.parentNode as Element | null;
    const alias = document
      ? (Array.from(document.getElementsByTagName('*')).find((e) => e.localName === 'alias')
          ?.textContent ?? '')
      : '';
    const groups = [...alias.matchAll(/ServerGroup\/([^/]+)/g)]
      .map((m) => decodeURIComponent(m[1]))
      .filter((g) => g !== 'DatabaseEngineServerGroup');
    const ado = adoConnection(field('ConnectionStringWithEncryptedPassword'));
    const address = ado.host ? ado : { ...ado, ...sqlServerAddress(field('ServerName')) };
    out.push({
      key: `ssms-${out.length}`,
      config: {
        ...blankConfig('sql-server'),
        name: field('Name') || address.host,
        host: address.host,
        port: address.port,
        database: ado.database,
        username: ado.username,
        integrated: ado.integrated,
        ssl: ado.ssl ?? 'prefer',
        folder: groups.length ? groups.join(' / ') : null,
      },
      notes: address.host.includes('\\') ? ['instance'] : [],
      ...(ado.password && passwords[ado.password] && !ado.integrated
        ? { password: passwords[ado.password] }
        : {}),
    });
  }
  return out;
}

/* ── Azure Data Studio et VS Code (extension mssql) ───────────────────────── */

const ADS_PROVIDERS: Record<string, Provider> = {
  MSSQL: 'sql-server',
  PGSQL: 'postgres',
  MySQL: 'mysql',
};

/** `settings.json` d'Azure Data Studio (`datasource.connections`) ou de VS Code (`mssql.connections`). */
export function azureDataStudio(source: string): ImportedConnection[] {
  const settings = obj(parseJsonc(source));
  const groups = new Map<string, { name: string; parent?: string }>();
  for (const g of list(settings['datasource.connectionGroups'])) {
    const group = obj(g);
    groups.set(text(group.id), {
      name: text(group.name),
      parent: text(group.parentId) || undefined,
    });
  }
  const folderOf = (id: string): string | null => {
    const names: string[] = [];
    let current = groups.get(id);
    while (current && current.name !== 'ROOT') {
      names.unshift(current.name);
      current = current.parent ? groups.get(current.parent) : undefined;
    }
    return names.length ? names.join(' / ') : null;
  };
  const entries = [
    ...list(settings['datasource.connections']).map((c) => ({
      options: obj(obj(c).options),
      provider: ADS_PROVIDERS[text(obj(c).providerName)] ?? null,
      providerName: text(obj(c).providerName),
      folder: folderOf(text(obj(c).groupId)),
    })),
    ...list(settings['mssql.connections']).map((c) => ({
      options: obj(c),
      provider: 'sql-server' as Provider,
      providerName: 'MSSQL',
      folder: null,
    })),
  ];
  return entries.map(({ options, provider, providerName, folder }, i) => {
    const key = `ads-${i}`;
    const name =
      text(options.connectionName) ||
      text(options.profileName) ||
      text(options.server) ||
      `#${i + 1}`;
    if (!provider)
      return {
        key,
        config: { ...blankConfig('postgres'), name },
        notes: [],
        unsupported: providerName,
      };
    const address =
      provider === 'sql-server'
        ? sqlServerAddress(text(options.server))
        : { host: text(options.host) || text(options.server), port: port(options.port) };
    const auth = text(options.authenticationType);
    const encrypt = text(options.encrypt).toLowerCase();
    const ssl: SslMode =
      encrypt === 'mandatory' || encrypt === 'true' || encrypt === 'strict'
        ? options.trustServerCertificate === true
          ? 'require'
          : 'verify-full'
        : encrypt === 'false' || encrypt === 'optional'
          ? 'prefer'
          : 'prefer';
    return {
      key,
      config: {
        ...blankConfig(provider),
        name,
        host: address.host,
        port: address.port ?? port(options.port),
        database: text(options.database) || text(options.dbname),
        username: auth === 'Integrated' ? '' : text(options.user),
        integrated: auth === 'Integrated',
        ssl,
        folder,
      },
      notes: auth.startsWith('Azure') ? ['azure-auth'] : [],
    };
  });
}

/* ── pgAdmin 4 ────────────────────────────────────────────────────────────── */

const PG_SSL: Record<string, SslMode> = {
  disable: 'disable',
  allow: 'prefer',
  prefer: 'prefer',
  require: 'require',
  'verify-ca': 'require',
  'verify-full': 'verify-full',
};

/** `servers.json` (Outils › Exporter les serveurs ; le moteur lit aussi `pgadmin4.db` ainsi). */
export function pgadmin(source: string): ImportedConnection[] {
  return Object.entries(obj(obj(JSON.parse(source)).Servers)).map(([id, value]) => {
    const s = obj(value);
    const group = text(s.Group);
    return {
      key: `pgadmin-${id}`,
      config: {
        ...blankConfig('postgres'),
        name: text(s.Name) || text(s.Host),
        host: text(s.Host) || text(s.HostAddr),
        port: port(s.Port),
        database: text(s.MaintenanceDB),
        username: text(s.Username),
        ssl: PG_SSL[text(s.SSLMode) || text(obj(s.ConnectionParameters).sslmode)] ?? 'prefer',
        folder: group && group !== 'Servers' ? group : null,
      },
      notes: s.UseSSHTunnel === 1 || s.UseSSHTunnel === true ? ['ssh'] : [],
    };
  });
}

/** `{ password }` quand il y en a un (propriété absente sinon). */
const withPassword = (password: string | undefined) => (password ? { password } : {});

/* ── MySQL Workbench ──────────────────────────────────────────────────────── */

/**
 * Mot de passe d'une connexion de MySQL Workbench dans son coffre (`workbench_user_data.dat`,
 * déchiffré par le moteur sous Windows) : clés `Mysql@hôte:port` + compte, suivies de l'hôte
 * SSH pour une connexion par tunnel.
 */
function workbenchPassword(
  passwords: Record<string, string>,
  host: string,
  port: number | null,
  user: string,
): string | undefined {
  if (!host || !user) return undefined;
  const service = `Mysql@${host}:${port ?? 3306}`;
  const exact = passwords[`${service}\u0002${user}`];
  if (exact) return exact;
  const key = Object.keys(passwords).find(
    (k) => k.startsWith(`${service}@`) && k.endsWith(`\u0002${user}`),
  );
  return key ? passwords[key] : undefined;
}

/** `connections.xml` de MySQL Workbench ; « Groupe/Nom » range la connexion dans un dossier. */
export function mysqlWorkbench(
  source: string,
  passwords: Record<string, string> = {},
): ImportedConnection[] {
  const doc = new DOMParser().parseFromString(source, 'text/xml');
  const values = Array.from(doc.getElementsByTagName('value')).filter(
    (v) => v.getAttribute('struct-name') === 'db.mgmt.Connection',
  );
  return values.map((connection, i) => {
    const own = (key: string) =>
      Array.from(connection.childNodes)
        .filter((n): n is Element => n.nodeType === 1)
        .find((n) => n.getAttribute('key') === key);
    const params = new Map<string, string>();
    for (const p of Array.from(own('parameterValues')?.childNodes ?? []).filter(
      (n): n is Element => n.nodeType === 1,
    ))
      params.set(p.getAttribute('key') ?? '', p.textContent?.trim() ?? '');
    const driver = own('driver')?.textContent ?? '';
    const full = own('name')?.textContent?.trim() || `#${i + 1}`;
    const slash = full.indexOf('/');
    const notes: ImportNote[] = /ssh/i.test(driver) ? ['ssh'] : [];
    return {
      key: `workbench-${i}`,
      config: {
        ...blankConfig('mysql'),
        name: slash > 0 ? full.slice(slash + 1) : full,
        host: params.get('hostName') ?? '',
        port: port(params.get('port')),
        database: params.get('schema') ?? '',
        username: params.get('userName') ?? '',
        ssl: params.get('useSSL') === '0' ? 'disable' : 'prefer',
        folder: slash > 0 ? full.slice(0, slash) : null,
      },
      notes,
      ...withPassword(
        workbenchPassword(
          passwords,
          params.get('hostName') ?? '',
          port(params.get('port')),
          params.get('userName') ?? '',
        ),
      ),
    };
  });
}

/* ── Toad for Oracle ──────────────────────────────────────────────────────── */

/** Couleur Delphi (`TColor`, entier 0x00BBGGRR) ; les couleurs système (négatives) ignorées. */
export function delphiColor(value: string): string | null {
  const n = Number(value);
  if (!value.trim() || !Number.isFinite(n) || n < 0) return null;
  return nearestColor(n & 255, (n >> 8) & 255, (n >> 16) & 255);
}

/**
 * `Connections.xml` de Toad for Oracle (version 12 et suivantes, dossier « User Files ») :
 * une connexion par compte et base, nommée comme dans Toad (« COMPTE@BASE ») ; connexion
 * directe (hôte, port, service ou SID) ou par alias TNS (résolu par `tnsnames.ora` comme pour
 * SQL Developer) ; rôle (SYSDBA…) et couleur repris. Les mots de passe, chiffrés pour le
 * profil Windows par un procédé propre à Toad, ne sont pas lus : ils se saisissent par compte.
 * Lecture tolérante : les noms des éléments ne sont pas documentés par Quest.
 */
export function toad(source: string, extras: { tnsnames?: string } = {}): ImportedConnection[] {
  const doc = new DOMParser().parseFromString(source.replace(/^\uFEFF/, ''), 'text/xml');
  const tns = tnsEntries(extras.tnsnames ?? '');
  const elements = (node: Element) =>
    Array.from(node.childNodes).filter((n): n is Element => n.nodeType === 1);
  const records = Array.from(doc.getElementsByTagName('*')).filter(
    (e) =>
      (e.localName ?? '').toLowerCase() === 'connection' &&
      elements(e).some((c) => /^(user|username|server|host)$/i.test(c.localName ?? '')),
  );
  return records.map((record, i) => {
    const child = (...names: string[]) =>
      elements(record).find((c) =>
        names.some((n) => n.toLowerCase() === (c.localName ?? '').toLowerCase()),
      );
    const field = (...names: string[]) => child(...names)?.textContent?.trim() ?? '';
    const key = `toad-${i}`;
    const user = field('User', 'UserName', 'Login');
    const server = field('Server', 'Database', 'TNSAlias');
    const typeNode = child('ConnectionType');
    const type = typeNode?.textContent?.trim() ?? '';
    const serviceAttr = typeNode?.getAttribute('ServiceName') ?? '';
    const name = field('Alias', 'Name', 'Description') || [user, server].filter(Boolean).join('@');
    const parent = record.parentNode as Element | null;
    const folder =
      (parent?.nodeType === 1 && /^(folder|group|category)$/i.test(parent.localName ?? '')
        ? parent.getAttribute('name') || parent.getAttribute('Name')
        : null) ||
      field('Category', 'Folder', 'Group') ||
      null;
    const kind = record.getAttribute('type') ?? record.getAttribute('Type') ?? '';
    if (kind && !/oracle/i.test(kind))
      return {
        key,
        config: { ...blankConfig('oracle'), name, folder },
        notes: [],
        unsupported: `Toad (${kind})`,
      };
    const notes: ImportNote[] = [];
    const config = {
      ...blankConfig('oracle'),
      name: name || `#${i + 1}`,
      username: user,
      color: delphiColor(field('Color')),
      folder,
    };
    const os = user === '/';
    let host = field('Host');
    let portValue = port(field('Port'));
    const service = field('ServiceName', 'Service');
    let database = service || field('Sid', 'SID');
    // SID : champ « Sid » seul, ou `ServiceName="False"` (case « Service Name » décochée).
    let sid = !service && !!database;
    const direct = /direct/i.test(type) || (!/client|tns|ldap/i.test(type) && !!host);
    if (direct) {
      // Hôte vide : adresse écrite dans « Server » (hôte:port/service, ou hôte:port:SID).
      const written = /^([^:/\s]+)(?::(\d+))?([/:])(.+)$/.exec(server);
      if (!host && written) {
        host = written[1];
        portValue = port(written[2]) ?? portValue;
        if (!database) sid = written[3] === ':';
        database = database || written[4];
      } else if (serviceAttr.toLowerCase() === 'false' && database) sid = true;
      else if (serviceAttr.toLowerCase() === 'true') sid = false;
      if (!host) notes.push('no-host');
      return withOracleAccount(
        {
          key,
          config: { ...config, host, port: portValue, database, ...(sid ? { sid: true } : {}) },
          notes,
        },
        field('ConnectAs', 'ConnectMode', 'Privilege'),
        os,
      );
    }
    // Alias TNS (« Client », et LDAP faute de mieux) : résolu par tnsnames.ora s'il y est.
    notes.push('tns');
    return withOracleAccount(
      withTns({ key, config: { ...config, database: server }, notes }, tns),
      field('ConnectAs', 'ConnectMode', 'Privilege'),
      os,
    );
  });
}
