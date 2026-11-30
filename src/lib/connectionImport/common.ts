// Briques communes de l'import des connexions : connexion importée, URL JDBC, chaîne de
// connexion SQL Server (ADO.NET), JSON avec commentaires (réglages de VS Code), couleurs.

import {
  entraMethodOf,
  type ConnectionConfig,
  type EntraMethod,
  type Provider,
  type SslMode,
} from '../types';

/** Outil d'où viennent les connexions. */
export type ImportTool =
  | 'sql-developer'
  | 'dbeaver'
  | 'datagrip'
  | 'ssms'
  | 'azure-data-studio'
  | 'vscode'
  | 'pgadmin'
  | 'mysql-workbench'
  | 'toad'
  | 'tnsnames';

/** Ce qui n'a pas pu être repris tel quel (affiché à côté de la connexion). */
export type ImportNote =
  | 'tns'
  | 'failover'
  | 'ssh'
  | 'azure-auth'
  | 'kerberos'
  | 'no-host'
  | 'guessed'
  | 'instance'
  | 'url'
  | 'string';

/** Connexion lue dans un autre outil, prête à enregistrer (sans identifiant). */
export interface ImportedConnection {
  /** Identité dans la liste de l'import (case à cocher). */
  key: string;
  config: ConnectionConfig;
  /**
   * Mot de passe trouvé, rangé au trousseau seulement si demandé : jeton du moteur
   * (`import-secret:…`) pour ceux qu'il a déchiffrés ou lus (SQL Developer, SSMS, MySQL
   * Workbench, DBeaver, `.pgpass`), le mot de passe restant dans le moteur ; ou mot de passe
   * écrit en clair dans le fichier lu (chaîne de connexion). Passé tel quel à `saveConnection`.
   */
  secret?: string;
  notes: ImportNote[];
  /** Base que Datanuki ne gère pas (nom de l'outil, du pilote ou de l'URL). */
  unsupported?: string;
  /**
   * Oracle par un alias de `tnsnames.ora` : gardée par son alias ou en connexion directe,
   * au choix de l'import (`withTnsChoice`).
   */
  tns?: { alias: string; descriptor: string };
}

export const blankConfig = (provider: Provider): ConnectionConfig => ({
  id: '',
  name: '',
  provider,
  host: '',
  port: null,
  database: '',
  username: '',
  file: '',
  ssl: 'prefer',
  integrated: false,
  color: null,
  folder: null,
});

export const port = (value: unknown): number | null => {
  const n = typeof value === 'number' ? value : Number(String(value ?? '').trim());
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : null;
};

export const text = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '';

/** Base d'après un nom d'outil, de pilote ou d'URL (« postgresql », « mssql », « oracle »…). */
export function providerOf(name: string): Provider | null {
  const n = name.toLowerCase();
  if (/mariadb/.test(n)) return 'mariadb';
  if (/mysql/.test(n)) return 'mysql';
  if (/postgres|pgsql|pgjdbc/.test(n)) return 'postgres';
  if (/sqlserver|sql server|mssql|jtds|microsoft/.test(n)) return 'sql-server';
  if (/oracle|^ora/.test(n)) return 'oracle';
  if (/sqlite/.test(n)) return 'sqlite';
  if (/duckdb/.test(n)) return 'duckdb';
  return null;
}

/** Paramètres `clé=valeur` séparés par `sep` (insensible à la casse des clés). */
function params(textValue: string, sep: RegExp, encoded = false): Map<string, string> {
  const map = new Map<string, string>();
  // Paramètres d'une URL (`?a=1&b=2`) : valeurs encodées (%40…), décodées comme le pilote JDBC.
  const decode = (v: string) => {
    if (!encoded) return v;
    try {
      return decodeURIComponent(v);
    } catch {
      return v;
    }
  };
  for (const part of textValue.split(sep)) {
    const i = part.indexOf('=');
    if (i > 0) map.set(part.slice(0, i).trim().toLowerCase(), decode(part.slice(i + 1).trim()));
  }
  return map;
}

/** SSL d'après les paramètres d'une URL ou d'une chaîne de connexion. */
function sslOf(values: Map<string, string>): SslMode | null {
  const mode = (values.get('sslmode') ?? values.get('ssl-mode') ?? '').toLowerCase();
  if (mode === 'disable' || mode === 'disabled') return 'disable';
  if (mode === 'verify-full' || mode === 'verify_identity') return 'verify-full';
  if (mode === 'require' || mode === 'required' || mode === 'verify-ca') return 'require';
  if (mode) return 'prefer';
  const encrypt = (values.get('encrypt') ?? values.get('ssl') ?? values.get('usessl') ?? '')
    .toLowerCase()
    .trim();
  // Chiffrement refusé (`encrypt=false`), comme `Encrypt=False` d'ADO.NET.
  if (encrypt === 'false' || encrypt === 'no') return 'disable';
  if (encrypt === 'optional') return null;
  if (encrypt) {
    const trust = (values.get('trustservercertificate') ?? '').toLowerCase() === 'true';
    return trust ? 'require' : 'verify-full';
  }
  return null;
}

/**
 * Adresse SQL Server telle que SSMS l'écrit : `tcp:hôte,port`, `hôte\instance`, `(local)`, `.`.
 * Une instance nommée garde son nom dans l'hôte (le pilote interroge SQL Browser).
 */
export function sqlServerAddress(address: string): { host: string; port: number | null } {
  let value = address.trim().replace(/^(tcp|np|lpc):/i, '');
  let portValue: number | null = null;
  const comma = value.lastIndexOf(',');
  if (comma > 0) {
    portValue = port(value.slice(comma + 1));
    value = value.slice(0, comma);
  }
  if (value === '.' || /^\(local(db)?\)/i.test(value))
    value = value.replace(/^(\.|\(local\))/i, 'localhost');
  return { host: value.trim(), port: portValue };
}

/** Chaîne de connexion ADO.NET (SSMS, Azure Data Studio) : serveur, base, compte. */
export function adoConnection(textValue: string) {
  const values = params(textValue, /;/);
  const server = values.get('server') ?? values.get('data source') ?? values.get('address') ?? '';
  const integrated = ['true', 'sspi', 'yes'].includes(
    (values.get('integrated security') ?? values.get('trusted_connection') ?? '').toLowerCase(),
  );
  return {
    ...sqlServerAddress(server),
    database: values.get('initial catalog') ?? values.get('database') ?? '',
    username: integrated
      ? ''
      : (values.get('user id') ?? values.get('uid') ?? values.get('user') ?? ''),
    integrated,
    ssl: sslOf(values),
    /** Mot de passe tel qu'écrit (chiffré par DPAPI dans un fichier de SSMS). */
    password: (values.get('password') ?? values.get('pwd') ?? '').replace(/^"(.*)"$/, '$1'),
  };
}

/**
 * URL JDBC : base, hôte, port, base (ou service Oracle), fichier (SQLite, DuckDB). `null` si
 * l'URL n'est pas reconnue ; `provider` nul pour une base que Datanuki ne gère pas.
 */
export function parseJdbcUrl(url: string): {
  provider: Provider | null;
  host: string;
  port: number | null;
  database: string;
  /** Oracle : `database` est un SID (`hôte:port:SID`, descripteur `SID=`). */
  sid: boolean;
  file: string;
  username: string;
  integrated: boolean;
  ssl: SslMode | null;
  /** SQL Server : Microsoft Entra ID (`authentication=ActiveDirectory…`). */
  entra: EntraMethod | null;
  notes: ImportNote[];
} | null {
  const value = url.trim();
  const m = /^jdbc:([a-z0-9]+)(?::([a-z0-9]+))?:(.*)$/i.exec(value);
  if (!m) return null;
  const [, sub, sub2 = '', rest] = m;
  const out = {
    provider: null as Provider | null,
    host: '',
    port: null as number | null,
    database: '',
    sid: false,
    file: '',
    username: '',
    integrated: false,
    ssl: null as SslMode | null,
    entra: null as EntraMethod | null,
    notes: [] as ImportNote[],
  };
  const kind = sub.toLowerCase();
  if (kind === 'oracle') {
    out.provider = 'oracle';
    const target = rest.replace(/^(thin|oci|oci8|kprb)?:/i, '').replace(/^[^@]*@/, '');
    if (target.trim().startsWith('(')) return { ...out, ...oracleDescriptor(target) };
    const ez = /^(?:\/\/)?([^:/]+)(?::(\d+))?(?:(\/|:)([^?]+))?/.exec(target.trim());
    if (!ez) return out;
    out.host = ez[1];
    out.port = port(ez[2]);
    out.database = (ez[4] ?? '').trim();
    // hôte:port:SID (ancienne syntaxe, propre à JDBC) : connexion par le SID.
    out.sid = ez[3] === ':';
    // Alias TNS seul (jdbc:oracle:thin:@ALIAS).
    if (!ez[2] && !ez[3] && !target.includes('.') && !target.includes('/')) {
      out.host = '';
      out.database = target.trim();
      out.notes.push('tns');
    }
    return out;
  }
  if (kind === 'sqlite' || kind === 'duckdb') {
    out.provider = kind;
    // Tout ce qui suit « jdbc:sqlite: » (un chemin Windows a lui aussi un « : »).
    out.file = value
      .slice(`jdbc:${sub}:`.length)
      .replace(/^\/\/\/?/, kind === 'sqlite' ? '/' : '')
      .replace(/\?.*$/, '');
    if (/^\/[a-z]:\//i.test(out.file)) out.file = out.file.slice(1);
    return out;
  }
  if (kind === 'sqlserver' || (kind === 'jtds' && sub2.toLowerCase() === 'sqlserver')) {
    out.provider = 'sql-server';
    const body = kind === 'jtds' ? rest : `${sub2 ? `${sub2}:` : ''}${rest}`;
    const [address, ...tail] = body.replace(/^\/\//, '').split(';');
    const values = params(tail.join(';'), /;/);
    // jTDS : //hôte:port/base ; Microsoft : //hôte\instance:port;databaseName=…, ou
    // //;serverName=hôte;portNumber=… ; IPv6 entre crochets.
    const jtds = /^(\[[^\]]+\]|[^:/;]+)(?::(\d+))?(?:\/([^;]+))?/.exec(address);
    const hostPart = jtds?.[1] ?? values.get('servername') ?? '';
    const instance = values.get('instancename') ?? values.get('instance');
    out.host = instance ? `${hostPart}\\${instance}` : hostPart;
    out.port = port(jtds?.[2] ?? values.get('portnumber') ?? values.get('port'));
    out.database = values.get('databasename') ?? values.get('database') ?? jtds?.[3] ?? '';
    out.integrated = (values.get('integratedsecurity') ?? '').toLowerCase() === 'true';
    out.entra = entraMethodOf(values.get('authentication'));
    if (out.entra) out.notes.push('azure-auth');
    out.username = values.get('user') ?? '';
    out.ssl = sslOf(values);
    return out;
  }
  const provider =
    kind === 'postgresql' || kind === 'pgsql'
      ? 'postgres'
      : kind === 'mysql'
        ? 'mysql'
        : kind === 'mariadb'
          ? 'mariadb'
          : null;
  const net = /^\/\/(?:([^@/]*)@)?([^/:?,]+)(?::(\d+))?(?:\/([^?;]*))?(?:\?(.*))?/.exec(
    `${sub2 ? `${sub2}:` : ''}${rest}`.replace(/^[a-z]+:(?=\/\/)/i, ''),
  );
  if (!net) return { ...out, provider: provider ?? null };
  out.provider = provider;
  out.username = net[1]?.split(':')[0] ?? '';
  out.host = net[2];
  out.port = port(net[3]);
  out.database = decodeURIComponent(net[4] ?? '');
  const values = params(net[5] ?? '', /&/, true);
  out.ssl = sslOf(values);
  out.username ||= values.get('user') ?? '';
  return out;
}

/**
 * JSON avec commentaires et virgules finales (réglages de VS Code et Azure Data Studio) :
 * nettoyé hors des chaînes, puis lu.
 */
export function parseJsonc(textValue: string): unknown {
  let out = '';
  let i = 0;
  const s = textValue.replace(/^\uFEFF/, '');
  while (i < s.length) {
    const c = s[i];
    if (c === '"') {
      let j = i + 1;
      while (j < s.length && s[j] !== '"') j += s[j] === '\\' ? 2 : 1;
      out += s.slice(i, j + 1);
      i = j + 1;
    } else if (c === '/' && s[i + 1] === '/') {
      while (i < s.length && s[i] !== '\n') i++;
    } else if (c === '/' && s[i + 1] === '*') {
      const end = s.indexOf('*/', i + 2);
      i = end < 0 ? s.length : end + 2;
    } else {
      out += c;
      i++;
    }
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1'));
}

/** Couleur Datanuki la plus proche d'une couleur RVB (couleur des éditeurs de SQL Developer). */
export function nearestColor(r: number, g: number, b: number): string | null {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  // Noir, blanc, gris : couleur par défaut de l'outil, rien à reprendre.
  if (max - min < 24) return max < 40 || max > 230 ? null : 'grey';
  let hue: number;
  const d = max - min;
  if (max === r) hue = ((g - b) / d) % 6;
  else if (max === g) hue = (b - r) / d + 2;
  else hue = (r - g) / d + 4;
  hue = (hue * 60 + 360) % 360;
  if (hue < 18 || hue >= 330) return 'red';
  if (hue < 45) return 'orange';
  if (hue < 70) return 'yellow';
  if (hue < 165) return 'green';
  if (hue < 255) return 'blue';
  return 'purple';
}

/** Couleur Java (entier ARGB signé, « -14336 ») vers la couleur Datanuki la plus proche. */
export function javaColor(value: unknown): string | null {
  const n = Number(value);
  if (!Number.isFinite(n) || value === '' || value === null || value === undefined) return null;
  const argb = n >>> 0;
  return nearestColor((argb >> 16) & 255, (argb >> 8) & 255, argb & 255);
}

/**
 * Hôte, port et service (ou SID) d'un descripteur Oracle
 * `(DESCRIPTION=(ADDRESS=(HOST=…)(PORT=…))(CONNECT_DATA=(SERVICE_NAME=…)))` ; avec plusieurs
 * adresses (RAC, secours), la première.
 */
export function oracleDescriptor(descriptor: string) {
  const all = (key: string) =>
    Array.from(
      descriptor.matchAll(new RegExp(`\\(\\s*${key}\\s*=\\s*([^)\\s]+)`, 'gi')),
      (m) => m[1],
    );
  const hosts = all('HOST');
  const service = all('SERVICE_NAME')[0] ?? '';
  const sid = all('SID')[0] ?? '';
  const notes: ImportNote[] = [];
  if (hosts.length > 1) notes.push('failover');
  return {
    host: hosts[0] ?? '',
    port: port(all('PORT')[0]),
    database: service || sid,
    sid: !service && !!sid,
    notes,
  };
}

/** Alias d'un `tnsnames.ora` (en majuscules) et leur descripteur ; `IFILE` ignoré. */
export function tnsEntries(text: string): Map<string, string> {
  const entries = new Map<string, string>();
  const clean = text.replace(/#[^\n]*/g, '');
  let i = 0;
  while (i < clean.length) {
    const eq = clean.indexOf('=', i);
    if (eq < 0) break;
    // Noms : « ALIAS = » ou « A, B = » en début de ligne.
    const names = clean.slice(i, eq).split('\n').pop() ?? '';
    let start = eq + 1;
    while (/\s/.test(clean[start] ?? '')) start++;
    if (clean[start] !== '(') {
      // IFILE = chemin, ligne mal formée : ligne suivante.
      const next = clean.indexOf('\n', eq);
      i = next < 0 ? clean.length : next + 1;
      continue;
    }
    let depth = 0;
    let end = start;
    for (; end < clean.length; end++) {
      if (clean[end] === '(') depth++;
      else if (clean[end] === ')' && --depth === 0) break;
    }
    const descriptor = clean.slice(start, end + 1);
    for (const name of names.split(','))
      if (name.trim()) entries.set(name.trim().toUpperCase(), descriptor);
    i = end + 1;
  }
  return entries;
}

/** Descripteur d'un alias TNS : nom exact, ou sans domaine (`DWH` pour `DWH.WORLD`). */
export function resolveTns(entries: Map<string, string>, alias: string): string | undefined {
  const name = alias.trim().toUpperCase();
  const bare = (n: string) => n.split('.')[0];
  return entries.get(name) ?? Array.from(entries).find(([key]) => bare(key) === bare(name))?.[1];
}
