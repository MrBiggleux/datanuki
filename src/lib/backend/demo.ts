import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';
import { zipKind } from '../zip';
import { oleKind, readCfb } from '../cfb';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import type { EngineError } from '../../i18n/errors';
import type {
  ActivitySession,
  Prerequisites,
  ReadOptions,
  BindOutcome,
  BindVariable,
  ColumnInfo,
  CellValue,
  ColumnMeta,
  ConnectionConfig,
  DbObject,
  ExecOutcome,
  MaskingConfig,
  ExportOptions,
  ObjectKind,
  ObjectState,
  Provider,
  Row,
  SavedConnection,
  SavedWorksheet,
  Snippet,
  SavedAiAnswer,
  SavedCheckupSnapshot,
  EnvironmentSummary,
  Diagram,
  Relation,
  ReferentialAction,
  SqlFile,
  TableDesign,
  TriggerInfo,
  SchemaInfo,
  ValueKind,
  InvalidObject,
  LaunchAction,
} from '../types';
import { CATEGORIES, needsPassword } from '../types';
import { demoTerminal, setDemoConnectionLookup } from './demoTerminal';
import { textDependencies } from '../dependencies';
import {
  DEMO_SNIPPETS,
  deleteDemoLibrary,
  demoDbLibrary,
  demoLibrary,
  saveDemoLibrary,
} from './demoSnippets';
import { createdDatabase, rememberCreated, wasCreated } from './demoCreated';
import { DEMO_DATABASES, type DemoDatabase, type DemoObject } from './demoData';
import { demoCompiledUnits, demoCreate, demoPart, demoParts } from './demoCompile';
import {
  attachRecords,
  dataFilesDatabase,
  jsonRecords,
  keepDataFile,
  keptDataFile,
} from './demoDataFiles';
import { DATA_FILE_EXTENSIONS, dataFileKind, isDataPath } from '../dataFiles';
import { exportText } from '../exportText';
import { COMMENTS } from '../ddl/comment';
import { triggerHeader } from '../ddl/trigger';
import { demoComment, interceptComment, seedComments } from './demoComments';
import { copyDdl, rememberCopy, replayCopies, tableDdl } from './demoCopy';
import {
  changeDemoPassphrase,
  forgetDemoCollection,
  openDemoCollection,
  publishDemo,
  readDemoCollection,
  receiveDemo,
  removeFromDemoCollection,
  takeDemo,
  type SaveDemo,
} from './demoCollection';
import { sharedId } from '../receivedConnections';
import { demoJobSource, demoTreeJobs } from './demoAdminJobs';
import { demoStateChange, withDemoState } from './demoStates';
import { demoPlan, type QueryPlanRow } from './demoPlan';
import {
  procedureCall,
  registerFunctions,
  routineNames,
  substitute,
  withFunctionCalls,
} from './demoRoutines';
import { demoAi } from './demoAi';
import { demoAdmin } from './demoAdmin';
import { demoCheckup, demoCheckupFix } from './demoCheckup';
import { demoUtplsql } from './demoUtplsql';
import { demoDataChanged, demoListen, demoListenStop, demoNotify } from './demoListen';
import { compareResultRows, demoSnapshot } from './demoCompare';
import { matchRows } from '../compare/rows';
import {
  demoForgetSecrets,
  demoImportFile,
  demoImportSources,
  demoResolveSecret,
  demoTnsFile,
} from './demoImport';
import { openEnvironment, sealEnvironment } from './demoEnvironment';
import { openShare, sealShare, sharePreview } from './demoShare';
import type { Backend } from './index';
import { maskResult } from './demoMasking';
import { anonymizedRows, collectDemo, subsetScript, type DemoSubset } from './demoSubset';
import {
  demoDebugBreakpoints,
  demoDebugStart,
  demoDebugStep,
  demoDebugStop,
  demoDebugValues,
  demoUnitLines,
} from './demoDebug';
import { fold } from '../sql/values';
import { RELEASES_URL } from '../updates';
import { isMobile } from '../../store/platform';
import { DESCRIBE_TAG } from '../sql/describe';

/**
 * Moteur de démonstration : de vraies bases SQLite dans le navigateur (sql.js, WebAssembly),
 * présentées comme des connexions SQL Server, PostgreSQL, Oracle et SQLite. Les requêtes
 * s'exécutent vraiment ; les objets propres à chaque base (packages, séquences…) sont
 * simulés. Les connexions ajoutées sont gardées dans le stockage local du navigateur.
 */

const FIRST_PAGE = 200;
const STORE_KEY = 'datanuki.demo.connections';

let sqlJs: Promise<SqlJsStatic> | null = null;
const loadSqlJs = () => (sqlJs ??= initSqlJs({ locateFile: () => wasmUrl }));

interface DemoSession {
  demo: DemoDatabase;
  db: Database;
  /** Validation manuelle : une modification ouvre une transaction SQLite. */
  manual: boolean;
  /** Transaction ouverte (BEGIN de la validation manuelle ou de l'utilisateur). */
  open: boolean;
  /** Connexion en lecture seule, comme le moteur : `PRAGMA query_only` de SQLite. */
  readOnly?: boolean;
}

/** BEGIN de gestion des transactions (pas un bloc BEGIN … END). */
const BEGIN_TRANSACTION =
  /^\s*(begin(\s*;?\s*$|\s+(tran|transaction|work|isolation|read|deferred|immediate|exclusive)\b)|start\s+transaction\b)/i;
const END_TRANSACTION = /^\s*(commit|end|abort|rollback(?!\s+(work\s+)?to\b))\b/i;

/**
 * Validation manuelle simulée, comme le moteur : instruction qui ouvre une transaction (ni
 * lecture, ni gestion des transactions, ni réglage).
 */
const opensTransaction = (sql: string) =>
  /^\s*select\b/i.test(sql)
    ? /\bfor\s+update\b/i.test(sql)
    : !BEGIN_TRANSACTION.test(sql) &&
      !/^\s*(show|explain|pragma|values|describe|desc|start|commit|end|rollback|abort|savepoint|release|set|use)\b/i.test(
        sql,
      );

const sessions = new Map<string, DemoSession>();
/** Résultats gardés : lignes envoyées à l'interface, et valeurs d'origine (octets des BLOB). */
interface DemoResult {
  columns: ColumnMeta[];
  rows: Row[];
  raw?: unknown[][];
  /** Résultat limité : le même avec plus de lignes (sql.js relit, là où le moteur continue). */
  again?: (maxRows: number) => ExecOutcome;
}
const results = new Map<string, DemoResult>();

/** Aperçu hexadécimal d'un BLOB, comme le moteur (`hex_preview`). */
function hexPreview(bytes: Uint8Array): string {
  const head = Array.from(bytes.subarray(0, 64), (b) =>
    b.toString(16).padStart(2, '0').toUpperCase(),
  );
  if (bytes.length <= 64) return `0x${head.join('')}`;
  // Comme `blob_preview` du moteur : la nature d'une archive (document Word…) ou d'un
  // conteneur OLE (.doc, .msg…) après la taille.
  const cfb = readCfb(bytes);
  const ole = cfb && oleKind(cfb);
  const kind = zipKind(bytes) ?? (ole && ole !== 'ole' ? ole : null);
  return `0x${head.join('')}… (${bytes.length} octets${kind ? `, ${kind}` : ''})`;
}
/**
 * Unités invalides sans erreur (une dépendance a changé), par connexion : valides une fois
 * recompilées. Celles qui ont des erreurs se lisent dans leur code (`demoErrors`).
 */
const staleUnits = new Map<string, Set<string>>();

function staleOf(connectionId: string) {
  let stale = staleUnits.get(connectionId);
  if (!stale) staleUnits.set(connectionId, (stale = new Set(['PAYROLL_PKG|PACKAGE'])));
  return stale;
}

/** État de compilation d'un objet de la démonstration Oracle. */
function demoCompiled(demo: DemoDatabase, object: DemoObject) {
  const stale = [...staleOf(demo.connection.id)]
    .filter((key) => key.startsWith(`${object.name}|`))
    .map((key) => key.slice(object.name.length + 1));
  return demoCompiledUnits(object, stale);
}

/** Objets PL/SQL de la démonstration (ceux qui se compilent). */
const COMPILED_KINDS: ObjectKind[] = ['package', 'type', 'procedure', 'function', 'trigger'];

/** L'objet avec ses états : erreurs de compilation, déclencheur désactivé, clé, index. */
function demoState(demo: DemoDatabase, object: DbObject): DbObject {
  const states: ObjectState[] = [];
  const code = object.invalid && demo.extra.find((o) => o.name === object.name);
  if (code && demoCompiled(demo, code).some((unit) => unit.errors.length)) states.push('error');
  if (
    object.kind === 'trigger' &&
    disabledTriggers.get(demo.connection.id)?.has(object.name.toLowerCase())
  )
    states.push('disabled');
  return states.length ? { ...object, states } : withDemoState(demo.connection.id, object);
}

function demoInvalid(demo: DemoDatabase): InvalidObject[] {
  return demo.extra
    .filter((o) => COMPILED_KINDS.includes(o.kind))
    .flatMap((o) =>
      demoCompiled(demo, o)
        .filter((unit) => !unit.valid)
        .map((unit) => ({
          object: { schema: o.schema, name: o.name, kind: o.kind, invalid: true },
          objectType: unit.objectType,
          errors: unit.errors,
        })),
    );
}

/** Comparaisons en cours (une comparaison retirée d'ici est annulée). */
const comparing = new Set<string>();
let counter = 0;

/** Exports complets en cours (annulés en retirant leur identifiant). */
const exporting = new Set<string>();

/** Fichier d'export téléchargé par le navigateur (Excel : CSV, qu'il ouvre). */
function downloadExport(
  path: string,
  columns: ColumnMeta[],
  rows: CellValue[][],
  options: ExportOptions,
) {
  // Parquet : moteur seulement (choix caché dans la démonstration).
  if (options.format === 'parquet') throw engineError('unsupported', undefined, 'parquet');
  const csv = options.format === 'xlsx' || options.format === 'csv';
  const type = {
    csv: 'text/csv',
    xlsx: 'text/csv',
    json: 'application/json',
    sql: 'application/sql',
    markdown: 'text/markdown',
  }[options.format];
  const blob = new Blob(
    [exportText(columns, rows, csv ? { ...options, format: 'csv' } : options)],
    {
      type: `${type};charset=utf-8`,
    },
  );
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = path.replace(/\.xlsx$/, '.csv');
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/** Clés de serveurs SSH approuvées (tunnel simulé : approuver une fois par page suffit). */
const trustedSshHosts = new Set<string>();
const DEMO_SSH_FINGERPRINT = 'SHA256:q2nA1Xe0bKc3U7mJ8zR4vL6tWd9sYf5hPgN0oIaEk1M';

/** Tunnel SSH simulé : clé du serveur à approuver la première fois, comme le moteur. */
function demoTunnel(connection: ConnectionConfig) {
  const ssh = connection.ssh;
  if (!ssh || !connection.provider || connection.provider === 'sqlite') return;
  const label = `${ssh.host.trim()}:${ssh.port ?? 22}`;
  if (!trustedSshHosts.has(label)) throw engineError('sshUnknownHost', DEMO_SSH_FINGERPRINT, label);
}

const engineError = (code: string, detail?: string, subject?: string): EngineError => ({
  code,
  detail,
  subject,
});

/** Petite latence, pour voir les indicateurs de chargement comme avec un vrai serveur. */
const latency = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms + Math.random() * ms));

/** Attente demandée par la requête : `pg_sleep(n)`, `SLEEP(n)`, `DBMS_SESSION.SLEEP(n)`. */
const SLEEP_CALL =
  /\b(?:pg_sleep|sleep|dbms_session\.sleep|dbms_lock\.sleep)\s*\(\s*([\d.]+)\s*\)/gi;
/** `WAITFOR DELAY 'hh:mm:ss'` de SQL Server. */
const WAITFOR = /^\s*waitfor\s+delay\s+'(\d+):(\d+):(\d+(?:\.\d+)?)'\s*;?\s*$/i;

/** Secondes d'attente simulées par une instruction (requêtes longues de la démonstration). */
function sleepSeconds(sql: string): number {
  const waitfor = WAITFOR.exec(sql);
  if (waitfor) return Number(waitfor[1]) * 3600 + Number(waitfor[2]) * 60 + Number(waitfor[3]);
  return [...sql.matchAll(SLEEP_CALL)].reduce((sum, m) => sum + Number(m[1]), 0);
}

/** Attentes en cours, par session et exécution : `cancel` les interrompt. */
const sleeping = new Map<string, () => void>();

/** Attend `seconds` ; rejetée par `cancel` de cette exécution (ou de la session). */
function demoSleep(sessionId: string, run: string | undefined, seconds: number) {
  const key = `${sessionId}|${run ?? crypto.randomUUID()}`;
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      sleeping.delete(key);
      resolve();
    }, seconds * 1000);
    sleeping.set(key, () => {
      clearTimeout(timer);
      sleeping.delete(key);
      reject(engineError('cancelled'));
    });
  });
}

function userConnections(): SavedConnection[] {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY) ?? '[]') as SavedConnection[];
  } catch {
    return [];
  }
}

const WORKSHEETS_KEY = 'datanuki.demo.worksheets';

/** Feuilles de démonstration, proposées tant qu'aucune feuille n'a été enregistrée. */
function demoWorksheets(): SavedWorksheet[] {
  const at = (hours: number) => Date.now() - hours * 3600_000;
  const sheet = (id: string, connectionId: string, name: string, sql: string, hours: number) => ({
    id,
    connectionId,
    name,
    sql,
    schema: null,
    createdAt: at(hours + 48),
    updatedAt: at(hours),
  });
  return [
    sheet(
      'demo-ws-1',
      'demo-oracle',
      'Masse salariale par service',
      `SELECT d.department_name AS service, COUNT(*) AS employes, ROUND(AVG(e.salary), 2) AS salaire_moyen
FROM employees e
JOIN departments d ON d.department_id = e.department_id
GROUP BY d.department_name
ORDER BY employes DESC;`,
      2,
    ),
    sheet(
      'demo-ws-2',
      'demo-oracle',
      'Ancienneté des managers',
      `SELECT m.last_name, m.hire_date, COUNT(e.employee_id) AS equipe
FROM employees m
JOIN employees e ON e.manager_id = m.employee_id
GROUP BY m.last_name, m.hire_date
ORDER BY m.hire_date;`,
      30,
    ),
    sheet(
      'demo-ws-3',
      'demo-sqlserver',
      'Chiffre d’affaires par ville',
      `SELECT TOP 20 c.city, COUNT(*) AS commandes, SUM(o.total) AS chiffre
FROM orders o
JOIN customers c ON c.id = o.customer_id
WHERE o.status <> 'annulée'
GROUP BY c.city
ORDER BY chiffre DESC;`,
      5,
    ),
  ];
}

function worksheets(): SavedWorksheet[] {
  try {
    const stored = localStorage.getItem(WORKSHEETS_KEY);
    return stored === null ? demoWorksheets() : (JSON.parse(stored) as SavedWorksheet[]);
  } catch {
    return demoWorksheets();
  }
}

function storeWorksheets(list: SavedWorksheet[]) {
  try {
    localStorage.setItem(WORKSHEETS_KEY, JSON.stringify(list));
  } catch {
    // Stockage indisponible : feuilles gardées le temps de la page.
  }
}

const SNIPPETS_KEY = 'datanuki.demo.snippets';

function snippets(): Snippet[] {
  try {
    const stored = localStorage.getItem(SNIPPETS_KEY);
    return stored === null ? DEMO_SNIPPETS : (JSON.parse(stored) as Snippet[]);
  } catch {
    return DEMO_SNIPPETS;
  }
}

function storeSnippets(list: Snippet[]) {
  try {
    localStorage.setItem(SNIPPETS_KEY, JSON.stringify(list));
  } catch {
    // Stockage indisponible : snippets gardés le temps de la page.
  }
}

const ANSWERS_KEY = 'datanuki.demo.aiAnswers';

function aiAnswers(): SavedAiAnswer[] {
  try {
    return JSON.parse(localStorage.getItem(ANSWERS_KEY) ?? '[]') as SavedAiAnswer[];
  } catch {
    return [];
  }
}

function storeAiAnswers(list: SavedAiAnswer[]) {
  try {
    localStorage.setItem(ANSWERS_KEY, JSON.stringify(list));
  } catch {
    // Stockage indisponible : historique gardé le temps de la page.
  }
}

const CHECKUPS_KEY = 'datanuki.demo.checkups';
/** Instantanés gardés au plus par connexion et par schéma (comme `checkups.rs`). */
const MAX_CHECKUPS = 30;

function checkups(): SavedCheckupSnapshot[] {
  try {
    return JSON.parse(localStorage.getItem(CHECKUPS_KEY) ?? '[]') as SavedCheckupSnapshot[];
  } catch {
    return [];
  }
}

function storeCheckups(list: SavedCheckupSnapshot[]) {
  try {
    localStorage.setItem(CHECKUPS_KEY, JSON.stringify(list));
  } catch {
    // Stockage indisponible : instantanés gardés le temps de la page.
  }
}

/** Environnement de la démonstration (même contenu que celui du moteur). */
interface DemoEnvironment {
  appVersion: string;
  exportedAt: number;
  connections: SavedConnection[];
  passwords: Record<string, string>;
  aiKeys: Record<string, string>;
  worksheets: SavedWorksheet[];
  snippets: Snippet[];
  diagrams: Diagram[];
  answers: SavedAiAnswer[];
  checkups?: SavedCheckupSnapshot[];
  ui: Record<string, string>;
}

/** Interrogations de l'autorisation Salesforce simulée. */
/** Azure CLI simulée : compte connecté, règles de pare-feu ajoutées (serveur → date). */
let azureAccount: string | null = null;
/** Dossier d’Instant Client choisi dans les réglages (démonstration : le client « se charge »). */
let demoClientDirectory: string | null = null;
const azureRules = new Map<string, number>();
/** Adresse IP du poste vue par Azure (plage réservée à la documentation). */
const DEMO_IP = '203.0.113.42';

let salesforcePolls = 0;

/** Fichiers d'environnement exportés ou choisis pendant la session (chemin → texte). */
const environmentFiles = new Map<string, string>();

async function readEnvironment(path: string, password: string) {
  const text = environmentFiles.get(path);
  if (text === undefined) throw engineError('fileNotFound', undefined, path);
  return openEnvironment<Partial<DemoEnvironment>>(text, password);
}

const environmentSummary = (env: Partial<DemoEnvironment>): EnvironmentSummary => ({
  appVersion: env.appVersion ?? '',
  exportedAt: env.exportedAt ?? 0,
  connections: env.connections?.length ?? 0,
  passwords: Object.keys(env.passwords ?? {}).length,
  aiKeys: Object.keys(env.aiKeys ?? {}).length,
  worksheets: env.worksheets?.length ?? 0,
  snippets: env.snippets?.length ?? 0,
  diagrams: env.diagrams?.length ?? 0,
  answers: env.answers?.length ?? 0,
  checkups: env.checkups?.length ?? 0,
  ui: Object.keys(env.ui ?? {}).length,
});

const DIAGRAMS_KEY = 'datanuki.demo.diagrams';

function diagrams(): Diagram[] {
  try {
    return JSON.parse(localStorage.getItem(DIAGRAMS_KEY) ?? '[]') as Diagram[];
  } catch {
    return [];
  }
}

function storeDiagrams(list: Diagram[]) {
  try {
    localStorage.setItem(DIAGRAMS_KEY, JSON.stringify(list));
  } catch {
    // Stockage indisponible : diagrammes gardés le temps de la page.
  }
}

const EDITED_KEY = 'datanuki.demo.edited';

/** Connexions de démonstration modifiées (nom, couleur, schémas affichés…), par identifiant. */
/** Connexions fournies modifiées (et mot de passe saisi ou non : `hasPassword`). */
type EditedDemoConnection = ConnectionConfig & { hasPassword?: boolean };

function editedDemoConnections(): Record<string, EditedDemoConnection> {
  try {
    return JSON.parse(localStorage.getItem(EDITED_KEY) ?? '{}') as Record<
      string,
      EditedDemoConnection
    >;
  } catch {
    return {};
  }
}

function saveEditedDemoConnection(config: EditedDemoConnection) {
  try {
    localStorage.setItem(
      EDITED_KEY,
      JSON.stringify({ ...editedDemoConnections(), [config.id]: config }),
    );
  } catch {
    // Stockage indisponible : modification gardée le temps de la page.
  }
}

function saveUserConnections(list: SavedConnection[]) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(list));
  } catch {
    // Stockage indisponible (navigation privée) : connexions gardées le temps de la page.
  }
}

async function createDatabase(demo: DemoDatabase): Promise<Database> {
  const SQL = await loadSqlJs();
  const db = new SQL.Database();
  const { schema, rows } = demo.script();
  db.exec('BEGIN');
  db.exec(schema);
  for (const [sql, values] of rows) {
    const stmt = db.prepare(sql);
    for (const row of values) stmt.run(row as never);
    stmt.free();
  }
  db.exec('COMMIT');
  registerFunctions(db, demo.extra);
  // Valeurs proposées sans casse ni accents (`lib/sql/values.ts`) : TRANSLATE de PostgreSQL et
  // d'Oracle, `strip_accents` de DuckDB, et les collations « sans accents » réécrites par
  // `toSqlite`, que SQLite n'a pas.
  db.create_function('translate', (text: unknown, from: unknown, to: unknown) => {
    if (typeof text !== 'string') return text;
    const target = Array.from(String(to));
    const source = Array.from(String(from));
    return Array.from(text, (ch) => {
      const i = source.indexOf(ch);
      return i < 0 ? ch : (target[i] ?? '');
    }).join('');
  });
  db.create_function('strip_accents', (text: unknown) =>
    typeof text === 'string' ? fold(text) : text,
  );
  return db;
}

/**
 * Instruction exécutée par SQLite (déjà ramenée à sa syntaxe) : lignes gardées pour la
 * pagination, ou nombre de lignes modifiées.
 */
function runQuery(
  db: Database,
  provider: Provider,
  sql: string,
  maxRows: number,
  started: number,
  masking?: MaskingConfig | null,
): ExecOutcome {
  let stmt;
  try {
    stmt = db.prepare(sql);
  } catch (e) {
    throw engineError('sql', (e as Error).message);
  }
  try {
    const names = stmt.getColumnNames();
    if (names.length === 0) {
      stmt.step();
      const affected = db.getRowsModified();
      return {
        resultId: null,
        columns: [],
        firstRows: [],
        rowCount: 0,
        truncated: false,
        affected,
        messages: [],
        elapsedMs: performance.now() - started,
      };
    }
    const rows: Row[] = [];
    const raw: unknown[][] = [];
    let truncated = false;
    while (stmt.step()) {
      if (rows.length >= maxRows) {
        truncated = true;
        break;
      }
      const values = stmt.get();
      raw.push(values);
      rows.push(values.map((v) => (v instanceof Uint8Array ? hexPreview(v) : v)) as Row);
    }
    // Colonnes booléennes de la démo (0 / 1 dans SQLite) : de vrais booléens, sauf sous
    // Oracle qui n'en a pas.
    const flags = names.map(
      (name, i) =>
        provider !== 'oracle' &&
        BOOL_COLUMNS.has(name.toLowerCase()) &&
        raw.every((r) => r[i] === null || r[i] === 0 || r[i] === 1),
    );
    for (const row of rows)
      flags.forEach((flag, i) => {
        if (flag && row[i] !== null) row[i] = row[i] === 1;
      });
    const columns: ColumnMeta[] = names.map((name, i) => {
      const sample = raw.slice(0, 50).map((r) => r[i]);
      const kind = flags[i] ? 'bool' : kindOf(sample);
      // Texte long ou sur plusieurs lignes : le type des textes longs de la base (CLOB…).
      const long =
        kind === 'text' &&
        sample.some((v) => typeof v === 'string' && (v.length > 200 || v.includes('\n')));
      const zoned = sample.some((v) => typeof v === 'string' && ZONED_DATE.test(v));
      return {
        name: upper(provider, name),
        typeName:
          (zoned && ZONED_TYPES[provider]) ||
          (long && LONG_TEXT[provider]) ||
          typeName(kind, provider),
        kind: zoned ? 'date' : kind,
      };
    });
    // Masquage des données de la connexion, comme le moteur : avant de garder le résultat.
    maskResult(masking, columns, rows);
    const resultId = `r${++counter}`;
    const again = (limit: number) => runQuery(db, provider, sql, limit, performance.now(), masking);
    results.set(resultId, { columns, rows, raw, ...(truncated ? { again } : {}) });
    return {
      resultId,
      columns,
      firstRows: rows.slice(0, FIRST_PAGE),
      rowCount: rows.length,
      truncated,
      affected: null,
      messages: [],
      elapsedMs: performance.now() - started,
    };
  } catch (e) {
    throw engineError('sql', (e as Error).message);
  } finally {
    stmt.free();
  }
}

function session(id: string): DemoSession {
  const s = sessions.get(id);
  if (!s) throw engineError('sessionNotFound', undefined, id);
  return s;
}

/** Syntaxe propre à chaque base, ramenée à celle de SQLite pour la démonstration. */
/**
 * SQLite : une clé primaire d'une seule colonne INTEGER est l'alias du rowid, attribué à
 * l'insertion (colonne auto-incrémentée, comme le moteur la signale).
 */
function withRowid(columns: ColumnInfo[]): ColumnInfo[] {
  const keys = columns.filter((c) => c.primaryKey);
  if (keys.length === 1 && keys[0].dataType.toUpperCase() === 'INTEGER')
    keys[0].autoIncrement = true;
  return columns;
}

/** Début de période de la frise (`lib/dataView.ts`), en SQLite. */
const SQLITE_BUCKETS: Record<string, (c: string) => string> = {
  hour: (c) => `strftime('%Y-%m-%d %H:00:00', ${c})`,
  day: (c) => `date(${c})`,
  week: (c) => `date(${c}, 'weekday 1', '-7 days')`,
  month: (c) => `strftime('%Y-%m-01', ${c})`,
  year: (c) => `strftime('%Y-01-01', ${c})`,
};
const ORACLE_UNITS: Record<string, string> = {
  HH: 'hour',
  DD: 'day',
  IW: 'week',
  MM: 'month',
  YYYY: 'year',
};

function toSqlite(sql: string): string {
  return (
    sql
      // Frise de la feuille « Données » : TRUNC d'Oracle, date_trunc de PostgreSQL,
      // DATEADD/DATEDIFF de SQL Server.
      .replace(/\bTRUNC\(([^(),]+), '(HH|DD|IW|MM|YYYY)'\)/g, (_, c: string, u: string) =>
        SQLITE_BUCKETS[ORACLE_UNITS[u]](c),
      )
      .replace(/\bdate_trunc\('(\w+)', ([^(),]+)\)/g, (_, u: string, c: string) =>
        (SQLITE_BUCKETS[u] ?? SQLITE_BUCKETS.day)(c),
      )
      .replace(/\bDATEADD\((\w+), DATEDIFF\(\1, 0, ([^(),]+)\), 0\)/g, (_, u: string, c: string) =>
        (SQLITE_BUCKETS[u] ?? SQLITE_BUCKETS.day)(c),
      )
      .replace(
        /\bselect\s+(distinct\s+)?top\s+(\d+)\s+([\s\S]*)$/i,
        (_, distinct: string | undefined, n: string, rest: string) =>
          `SELECT ${distinct ?? ''}${rest.replace(/;\s*$/, '')} LIMIT ${n}`,
      )
      .replace(/\bfetch\s+first\s+(\d+)\s+rows?\s+only\b/gi, 'LIMIT $1')
      // Comparaison sans accents (valeurs proposées, `lib/sql/values.ts`) : SQL Server et MySQL
      // par une collation, ici par `strip_accents` (LIKE de SQLite ignore déjà la casse ASCII).
      .replace(
        /CAST\(([^()]*) AS NVARCHAR\(4000\)\) COLLATE Latin1_General_CI_AI/gi,
        'strip_accents(CAST($1 AS TEXT))',
      )
      .replace(
        /CONVERT\(([^()]*) USING utf8mb4\) COLLATE utf8mb4_general_ci/gi,
        'strip_accents(CAST($1 AS TEXT))',
      )
      .replace(/\b(sysdate|getdate\(\)|now\(\)|current_timestamp)\b/gi, "datetime('now')")
      // Littéraux DATE '…' et TIMESTAMP '…' (Oracle, PostgreSQL) : chaînes pour SQLite.
      .replace(/\b(?:date|timestamp)\s+('(?:[^']|'')*')/gi, '$1')
      // Chaînes Unicode de SQL Server (N'…') : chaînes ordinaires pour SQLite.
      .replace(/\bN('(?:[^']|'')*')/g, '$1')
      // TO_CHAR(colonne) d'Oracle : texte de la valeur.
      .replace(/\bto_char\s*\(([^(),]*)\)/gi, 'CAST($1 AS TEXT)')
      .replace(/\bnvl\s*\(/gi, 'ifnull(')
      .replace(/\bisnull\s*\(/gi, 'ifnull(')
      .replace(/\[([^\]]+)\]/g, '"$1"')
      .replace(/\b(dbo|public|hr)\./gi, '')
      // Arguments nommés (Oracle, PostgreSQL : `nom => valeur`) : SQLite ne les connaît pas.
      .replace(/\b[A-Za-z_][\w$#]*\s*=>\s*/g, '')
      .replace(/::\w+/g, '')
  );
}

const DATE = /^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}(:\d{2})?)?$/;
/** Date avec décalage (« 2026-03-12 09:15:00+00:00 ») : colonne datée avec fuseau. */
const ZONED_DATE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2}(\.\d+)?)?\s*[+-]\d{2}:\d{2}$/;

/** Colonnes rangées en 0 / 1 par SQLite et montrées comme des booléens. */
const BOOL_COLUMNS = new Set(['vip']);

function kindOf(values: unknown[]): ValueKind {
  const sample = values.find((v) => v !== null);
  if (sample instanceof Uint8Array) return 'binary';
  if (typeof sample === 'number') return 'number';
  if (typeof sample === 'string') {
    if (DATE.test(sample)) return 'date';
    if (/^[[{]/.test(sample)) return 'json';
  }
  return 'text';
}

/** Type des dates avec fuseau par base (démonstration). */
const ZONED_TYPES: Record<string, string> = {
  oracle: 'TIMESTAMP WITH TIME ZONE',
  postgres: 'timestamptz',
  'sql-server': 'datetimeoffset',
  duckdb: 'TIMESTAMPTZ',
};

/** Type des textes longs par base, pour les colonnes de la démonstration. */
const LONG_TEXT: Record<string, string> = {
  oracle: 'CLOB',
  'sql-server': 'nvarchar(max)',
  mysql: 'longtext',
  mariadb: 'longtext',
};

function typeName(kind: ValueKind, provider: string): string {
  const names: Record<string, Partial<Record<ValueKind, string>>> = {
    oracle: { number: 'NUMBER', text: 'VARCHAR2', date: 'DATE', json: 'CLOB', binary: 'BLOB' },
    postgres: {
      bool: 'boolean',
      number: 'numeric',
      text: 'text',
      date: 'timestamp',
      json: 'jsonb',
      binary: 'bytea',
    },
    'sql-server': {
      bool: 'bit',
      number: 'decimal',
      text: 'nvarchar',
      date: 'datetime2',
      json: 'nvarchar',
      binary: 'varbinary',
    },
    mysql: { number: 'decimal', text: 'varchar', date: 'datetime', json: 'json', binary: 'blob' },
    mariadb: {
      number: 'decimal',
      text: 'varchar',
      date: 'datetime',
      json: 'longtext',
      binary: 'blob',
    },
    duckdb: { number: 'DECIMAL', text: 'VARCHAR', date: 'TIMESTAMP', json: 'JSON', binary: 'BLOB' },
  };
  return names[provider]?.[kind] ?? kind;
}

/** Messages de DBMS_OUTPUT d'un bloc PL/SQL de démonstration. */
/** `:nom` d'une variable de liaison déclarée remplacé par sa valeur, en littéral SQL. */
function inlineBinds(sql: string, binds: BindVariable[]): string {
  const byName = new Map(binds.map((b) => [b.name.toUpperCase(), b]));
  return sql.replace(/'(?:[^']|'')*'|:(\w+)/g, (match, name?: string) => {
    const bind = name && byName.get(name.toUpperCase());
    if (!bind) return match;
    if (bind.value === undefined) return 'NULL';
    return /number|binary/.test(bind.kind) ? bind.value : `'${bind.value.replace(/'/g, "''")}'`;
  });
}

/**
 * Bloc PL/SQL avec variables de liaison, émulé : `:nom := expression;` (évaluée par SQLite)
 * et `OPEN :curseur FOR requête;` (son résultat), dans l'ordre ; le reste est sans effet.
 */
function bindBlock(
  db: Database,
  sql: string,
  binds: BindVariable[],
  maxRows: number,
  started: number,
): ExecOutcome {
  const current = binds.map((b) => ({ ...b }));
  const out = new Map<string, BindOutcome>();
  const body = sql.replace(/^\s*(declare[\s\S]*?)?begin\b/i, '').replace(/end\s*;?\s*\/?\s*$/i, '');
  for (const part of body.split(';')) {
    const assign = /^\s*:(\w+)\s*:=\s*([\s\S]+)$/.exec(part);
    const open = /^\s*open\s+:(\w+)\s+for\s+([\s\S]+)$/i.exec(part);
    const name = (assign ?? open)?.[1];
    const bind = name && current.find((b) => b.name.toUpperCase() === name.toUpperCase());
    if (!bind) continue;
    if (assign) {
      const value = db.exec(`SELECT ${toSqlite(inlineBinds(assign[2].trim(), current))}`)[0]
        ?.values[0]?.[0];
      bind.value = value === null || value === undefined ? undefined : String(value);
      out.set(bind.name, { name: bind.name, value: bind.value ?? null });
    } else if (open) {
      const cursor = runQuery(
        db,
        'oracle',
        toSqlite(inlineBinds(open[2].trim(), current)),
        maxRows,
        started,
      );
      out.set(bind.name, { name: bind.name, value: null, cursor });
    }
  }
  return {
    resultId: null,
    columns: [],
    firstRows: [],
    rowCount: 0,
    truncated: false,
    affected: null,
    messages: plsqlOutput(sql),
    elapsedMs: performance.now() - started,
    binds: [...out.values()],
  };
}

function plsqlOutput(sql: string): string[] {
  return [...sql.matchAll(/put_line\s*\(\s*'((?:[^']|'')*)'/gi)].map((m) =>
    m[1].replace(/''/g, "'"),
  );
}

/** Débogages simulés : session de chacun, code de l'unité et du bloc par session. */
const demoDebugSessions = new Map<string, string>();
const demoDebugContext = new Map<string, { lines: string[]; block: string[] }>();

function tableCount(db: Database, table: string): number {
  try {
    const result = db.exec(`SELECT count(*) FROM "${table.replace(/"/g, '""')}"`);
    return Number(result[0]?.values[0]?.[0] ?? 0);
  } catch {
    return 1000;
  }
}

function sqliteObjects(db: Database, type: string): { name: string; table: string }[] {
  const result = db.exec(
    `SELECT name, tbl_name FROM sqlite_master WHERE type = '${type}' AND name NOT LIKE 'sqlite_%' AND name <> 'dual' ORDER BY name`,
  );
  return (result[0]?.values ?? []).map(([name, table]) => ({
    name: String(name),
    table: String(table),
  }));
}

/**
 * Contraintes CHECK d'un CREATE TABLE de SQLite : `[CONSTRAINT nom] CHECK (condition)`, hors
 * chaînes (le moteur réel fait de même dans `drivers/mod.rs`).
 */
export function parseChecks(table: string, ddl: string): { name: string; expression: string }[] {
  const checks: { name: string; expression: string }[] = [];
  const masked = ddl.replace(/'(?:[^']|'')*'/g, (m) => ' '.repeat(m.length));
  const pattern = /(?:\bCONSTRAINT\s+("[^"]+"|`[^`]+`|\[[^\]]+\]|\w+)\s+)?\bCHECK\s*\(/gi;
  for (const match of masked.matchAll(pattern)) {
    const open = match.index + match[0].length;
    let depth = 1;
    let end = open;
    while (end < masked.length && depth > 0) {
      if (masked[end] === '(') depth++;
      else if (masked[end] === ')') depth--;
      end++;
    }
    if (depth) continue;
    checks.push({
      name: match[1]?.replace(/^["`[]|["`\]]$/g, '') ?? `ck_${table}_${checks.length + 1}`,
      expression: ddl.slice(open, end - 1).trim(),
    });
  }
  return checks;
}

const ACTIONS: Record<string, ReferentialAction> = {
  CASCADE: 'cascade',
  RESTRICT: 'restrict',
  'SET NULL': 'set-null',
  'SET DEFAULT': 'set-default',
};

/** Démonstration : un fichier « enregistré » est téléchargé par le navigateur. */
function download(name: string, blob: Blob) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  return { path: name, name, modified: Date.now() };
}

/**
 * Clés étrangères ajoutées par ALTER TABLE … ADD CONSTRAINT … FOREIGN KEY, que SQLite ne sait
 * pas faire : gardées à part (par base de démonstration) et rendues avec les autres.
 */
const addedKeys = new Map<string, Relation[]>();
/** Clés supprimées par ALTER TABLE … DROP CONSTRAINT (« table|clé » en minuscules). */
const droppedKeys = new Map<string, Set<string>>();
const DROP_FOREIGN_KEY =
  /^\s*alter\s+table\s+(\S+)\s+drop\s+(?:constraint|foreign\s+key)\s+(\S+?)\s*;?\s*$/i;
const DROP_TABLE = /^\s*drop\s+table\s+(\S+?)\s*;?\s*$/i;
/** Activation d'un déclencheur, écrite par chaque base (`lib/ddl/trigger.ts`). */
const TOGGLE_TRIGGER =
  /^\s*(?:alter\s+table\s+\S+\s+(enable|disable)\s+trigger\s+(\S+)|(enable|disable)\s+trigger\s+(\S+)\s+on\s+\S+|alter\s+trigger\s+(\S+)\s+(enable|disable))\s*;?\s*$/i;
/** DROP TRIGGER (… ON table sous PostgreSQL, inconnu de SQLite). */
const DROP_TRIGGER = /^\s*drop\s+trigger\s+(\S+)\s+on\s+\S+\s*;?\s*$/i;
/** Tous les déclencheurs d'une table (PostgreSQL USER, SQL Server ALL ON, Oracle ALL TRIGGERS). */
const TOGGLE_TABLE_TRIGGERS =
  /^\s*(?:alter\s+table\s+(\S+)\s+(enable|disable)\s+(?:trigger\s+(?:user|all)|all\s+triggers)|(enable|disable)\s+trigger\s+all\s+on\s+(\S+))\s*;?\s*$/i;
/**
 * Maintenance acceptée sans effet par la démonstration : index reconstruits, contraintes
 * activées, statistiques, vues matérialisées rafraîchies.
 */
const MAINTENANCE =
  /^\s*(?:alter\s+index\s+.+\s+rebuild|reindex\b|alter\s+table\s+\S+\s+(?:(?:enable|disable)\s+constraint|(?:with\s+check\s+)?(?:no)?check\s+constraint)\b|optimize\s+table\b|analyze\b|update\s+statistics\b|refresh\s+materialized\s+view\b)/i;
/** Déclencheurs désactivés de la démonstration (SQLite ne sait pas le faire), par connexion. */
const disabledTriggers = new Map<string, Set<string>>([
  ['demo-oracle', new Set(['secure_employees'])],
]);
const keyId = (k: { table: string; name: string }) =>
  `${k.table.toLowerCase()}|${k.name.toLowerCase()}`;
const kept = (connectionId: string) => {
  const dropped = droppedKeys.get(connectionId);
  return (k: { table: string; name: string }) => !dropped?.has(keyId(k));
};
const ADD_FOREIGN_KEY =
  /^\s*alter\s+table\s+(\S+)\s+add\s+constraint\s+(\S+)\s+foreign\s+key\s*\(([^)]*)\)\s*references\s+(\S+)\s*\(([^)]*)\)/i;
const bareName = (name: string) =>
  name
    .trim()
    .split('.')
    .pop()!
    .replace(/^["`[]|["`\]]$/g, '');

const upper = (provider: string, name: string) =>
  provider === 'oracle' ? name.toUpperCase() : name;

/** Fichier choisi ou déposé dans le navigateur, lu comme un fichier .sql. */
async function sqlFile(file: File): Promise<SqlFile> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  // BOM UTF-16 (scripts SSMS) ou UTF-8 ; le reste est lu en UTF-8.
  const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe;
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  const text = new TextDecoder(utf16 ? 'utf-16le' : 'utf-8').decode(bytes);
  const read: SqlFile = {
    path: file.name,
    name: file.name,
    text,
    encoding: utf16 ? 'utf-16le' : bom ? 'utf-8-bom' : 'utf-8',
    modified: file.lastModified,
  };
  openedFiles.set(file.name.toLowerCase(), read);
  return read;
}

/**
 * Fichiers ouverts ou déposés pendant la démonstration, par nom : relus par `readSqlFile`
 * (scripts appelés par @ dans une feuille Oracle).
 */
const openedFiles = new Map<string, SqlFile>();

/**
 * Dossiers de schéma « écrits » pendant la démonstration (chemin → fichiers), en mémoire :
 * un export puis une comparaison avec le dossier fonctionnent comme avec le moteur.
 */
const schemaFolders = new Map<string, Map<string, string>>();

const isSqlName = (name: string) => /\.(sql|pls|pks|pkb|prc|fnc|trg|ddl)$/i.test(name);

/** Activité de démonstration : sessions d'applications, dont une qui en bloque deux. */
const demoStarted = Date.now();
const endedSessions = new Set<string>();
/** Attentes des sessions de passage de la démo, par base (graphique du centre d'activité). */
const DEMO_WAITS: Partial<Record<Provider, (string | null)[]>> = {
  'sql-server': [null, null, 'PAGEIOLATCH_SH', 'WRITELOG', 'ASYNC_NETWORK_IO', 'CXPACKET', null],
  postgres: [null, null, 'IO:DataFileRead', 'LWLock:WALWrite', 'Client:ClientWrite', null],
  oracle: [null, null, 'db file sequential read', 'log file sync', 'SQL*Net more data to client'],
  mysql: [null, 'executing', 'Sending to client', 'waiting for handler commit'],
  mariadb: [null, 'executing', 'Sending to client', 'waiting for handler commit'],
};

/**
 * Sessions de passage de la démo : quelques requêtes courtes qui vont et viennent d'une lecture à
 * l'autre (5 s), pour que le graphique des sessions actives bouge ; même tirage pour un même
 * instant.
 */
function demoPassingSessions(provider: Provider, now: number): ActivitySession[] {
  const waits = DEMO_WAITS[provider];
  if (!waits) return [];
  const tick = Math.floor(now / 5000);
  const count = Math.round(2 + 1.6 * Math.sin(tick / 4) + ((tick * 7) % 3));
  return Array.from({ length: Math.max(0, count) }, (_, i) => {
    const id = String(200 + ((tick + i * 13) % 50));
    return {
      id,
      killId: id,
      user: 'app_ventes',
      program: 'Ventes.Api',
      host: `web-0${(i % 3) + 1}`,
      database: null,
      state: 'running',
      active: true,
      query: 'SELECT id, status FROM orders WHERE customer_id = @p1',
      elapsedMs: 40 + ((tick * 31 + i * 17) % 900),
      wait: waits[(tick + i * 5) % waits.length],
      blockedBy: [],
      current: false,
    };
  });
}

const demoActivity: ActivitySession[] = [
  {
    id: '52',
    killId: '52',
    user: 'app_ventes',
    program: 'Ventes.Api',
    host: 'web-01',
    database: null,
    state: 'running',
    active: true,
    query: "UPDATE orders SET status = 'shipped' WHERE created_at < '2026-01-01'",
    elapsedMs: 94_000,
    wait: null,
    blockedBy: [],
    current: false,
  },
  {
    id: '61',
    killId: '61',
    user: 'app_ventes',
    program: 'Ventes.Api',
    host: 'web-02',
    database: null,
    state: 'suspended',
    active: true,
    query: 'SELECT * FROM orders WHERE id = 4182 FOR UPDATE',
    elapsedMs: 41_000,
    wait: 'LCK_M_U',
    blockedBy: ['52'],
    current: false,
  },
  {
    id: '63',
    killId: '63',
    user: 'batch',
    program: 'Facturation',
    host: 'batch-01',
    database: null,
    state: 'suspended',
    active: true,
    query: 'DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE status = 0)',
    elapsedMs: 12_000,
    wait: 'LCK_M_X',
    blockedBy: ['52'],
    current: false,
  },
  {
    id: '71',
    killId: '71',
    user: 'reporting',
    program: 'Power BI',
    host: 'bi-01',
    database: null,
    state: 'sleeping',
    active: false,
    query: null,
    elapsedMs: 600_000,
    wait: null,
    blockedBy: [],
    current: false,
  },
  {
    id: '74',
    killId: '74',
    user: 'datanuki',
    program: 'Datanuki',
    host: 'poste-dev',
    database: null,
    state: 'running',
    active: true,
    query: 'SELECT … FROM sys.dm_exec_sessions',
    elapsedMs: 0,
    wait: null,
    blockedBy: [],
    current: true,
  },
];

/** Fichiers choisis pour un import (démonstration : pas de chemin, le fichier lui-même). */
const dataFiles = new Map<string, File>();
const importing = new Set<string>();

/** Sous-ensembles trouvés, gardés jusqu'à leur oubli. */
const subsets = new Map<string, DemoSubset>();

/** CSV de démonstration : séparateur reconnu (« ; », « , », tabulation), guillemets doublés. */
async function readDataFile(options: ReadOptions) {
  const file = dataFiles.get(options.path);
  if (!file) throw engineError('fileNotFound', options.path);
  const text = (await file.text()).replace(/^\uFEFF/, '');
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  const delimiter =
    options.delimiter && options.delimiter !== ''
      ? options.delimiter.replace('\\t', '\t')
      : ([';', '\t', ','].find((d) => first.includes(d)) ?? ',');
  const records: (string | null)[][] = [];
  let row: (string | null)[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === delimiter) {
      row.push(cell || null);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell || null);
      if (row.some((v) => v)) records.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  row.push(cell || null);
  if (row.some((v) => v)) records.push(row);
  const width = Math.max(0, ...records.map((r) => r.length));
  const header = options.header ? records.shift() : undefined;
  const columns = Array.from({ length: width }, (_, i) => header?.[i]?.trim() || `#${i + 1}`);
  return { columns, rows: records, delimiter: delimiter === '\t' ? '\\t' : delimiter };
}

/** Schémas d'une base de démonstration : le sien, puis ceux simulés à côté. */
function demoSchemas(demo: (typeof DEMO_DATABASES)[number]): SchemaInfo[] {
  const list: SchemaInfo[] = [
    { name: demo.schema, isDefault: true, isSystem: false },
    ...demo.otherSchemas.map((s) => ({ ...s, isDefault: false })),
  ];
  return list.sort((a, b) => a.name.localeCompare(b.name));
}

/** Mise à jour simulée par la démonstration (stockage local). */
const DEMO_UPDATE_FLAG = 'datanuki.demo.update';

/** Notes de la mise à jour simulée, par langue (anglais à défaut). */
const DEMO_UPDATE_NOTES: Record<string, string> = {
  en: `### ✨ New features

- Automatic updates from the releases published on GitHub.

### 🐛 Fixes

- DESC / DESCRIBE on Oracle shows the columns instead of error ORA-00900.`,
  fr: `### ✨ Nouveautés

- Mises à jour automatiques depuis les versions publiées sur GitHub.

### 🐛 Corrections

- DESC / DESCRIBE sur Oracle affiche les colonnes au lieu de l’erreur ORA-00900.`,
  sr: `### ✨ Novosti

- Automatska ažuriranja iz izdanja objavljenih na GitHub-u.

### 🐛 Ispravke

- DESC / DESCRIBE na Oracle-u prikazuje kolone umesto greške ORA-00900.`,
};

/** Version mineure suivante (0.8.1 → 0.9.0). */
function nextMinor(version: string): string {
  const [major = 0, minor = 0] = version.split('.').map((n) => Number.parseInt(n, 10) || 0);
  return `${major}.${minor + 1}.0`;
}

/** Connexion reçue (partage, collection) enregistrée avec sa provenance. */
const saveReceived: SaveDemo = async (config, password, origin) => {
  const saved = await demoBackend.saveConnection(config, password);
  const demo = DEMO_DATABASES.find((d) => d.connection.id === saved.id);
  if (demo) demo.connection.origin = origin;
  else {
    const list = userConnections();
    saveUserConnections(list.map((c) => (c.id === saved.id ? { ...c, origin } : c)));
  }
  return { ...saved, origin };
};

export const demoBackend: Backend = {
  kind: 'demo',
  // Dans le navigateur, un fichier ne peut pas être relu par son chemin.
  filesByPath: false,

  openSqlFiles() {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.multiple = true;
      input.accept = '.sql,.pls,.pks,.pkb,.prc,.fnc,.trg,.ddl,text/plain';
      // Dans le document (certains navigateurs l'exigent), invisible ; retiré après le choix.
      input.hidden = true;
      document.body.append(input);
      const done = (files: SqlFile[]) => {
        input.remove();
        resolve(files);
      };
      input.addEventListener(
        'change',
        () => void Promise.all([...(input.files ?? [])].map(sqlFile)).then(done),
      );
      input.addEventListener('cancel', () => done([]));
      input.click();
    });
  },
  openTextFile(_title, filter) {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      if (!filter.allFiles) input.accept = filter.extensions.map((e) => `.${e}`).join(',');
      input.hidden = true;
      document.body.append(input);
      const done = (file: SqlFile | null) => {
        input.remove();
        resolve(file);
      };
      input.addEventListener('change', () => {
        const file = input.files?.[0];
        if (file) void sqlFile(file).then(done);
        else done(null);
      });
      input.addEventListener('cancel', () => done(null));
      input.click();
    });
  },
  // Pas de fichiers de journal : la console du navigateur en tient lieu.
  async logFrontend(level, message) {
    console[level === 'info' ? 'info' : level](`[journal] ${message}`);
  },
  async openLogDir() {
    return false;
  },
  async readSqlFile(path) {
    const file = openedFiles.get((path.split(/[\\/]/).pop() ?? '').toLowerCase());
    if (!file) throw engineError('fileNotFound', undefined, path);
    return file;
  },
  async writeSqlFile(path, text, encoding) {
    // Démonstration : le fichier est téléchargé par le navigateur.
    const name = path.split(/[\\/]/).pop() || 'requete.sql';
    const content = encoding === 'utf-8-bom' ? ['\ufeff', text] : [text];
    return download(
      /\.\w+$/.test(name) ? name : `${name}.sql`,
      new Blob(content, { type: 'application/sql;charset=utf-8' }),
    );
  },
  async writeSchemaFolder(folder, files) {
    await latency(60);
    const current = schemaFolders.get(folder) ?? new Map<string, string>();
    const previous = current.has('datanuki-schema.json');
    const next = new Map(files.map((f) => [f.path, f.text]));
    let written = 0;
    let unchanged = 0;
    for (const f of files) {
      if (current.get(f.path) === f.text) unchanged++;
      else written++;
    }
    const removed = previous ? [...current.keys()].filter((p) => !next.has(p)).length : 0;
    schemaFolders.set(folder, previous ? next : new Map([...current, ...next]));
    return { written, unchanged, removed };
  },
  async readSchemaFolder(folder) {
    await latency(40);
    const files = schemaFolders.get(folder);
    const manifest = files?.get('datanuki-schema.json');
    if (!files || manifest === undefined) throw engineError('schemaFolder', undefined, folder);
    return {
      manifest,
      files: Object.fromEntries(
        [...files].filter(
          ([path]) => path.endsWith('.sql') || (path.startsWith('data/') && path.endsWith('.json')),
        ),
      ),
    };
  },
  async writeBinaryFile(path, data) {
    const name = path.split(/[\\/]/).pop() || 'fichier';
    return download(name, new Blob([data as BlobPart]));
  },
  async fileModified() {
    return null;
  },
  onCloseRequested(_confirm, pending) {
    // Navigateur : seulement son avertissement générique avant de quitter la page.
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (!pending()) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  },
  // Geste retour simulé : `window.dispatchEvent(new Event('datanuki:back'))`.
  onBackButton(callback) {
    window.addEventListener('datanuki:back', callback);
    return () => window.removeEventListener('datanuki:back', callback);
  },
  async leaveApp() {},
  async setAppIcon(icon) {
    // Navigateur : l'icône de l'onglet.
    const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!link) return;
    link.type = 'image/png';
    link.href = icon.toDataURL('image/png');
  },
  onFilesDropped(callback, onHover) {
    // Le survol cesse quand plus aucun `dragover` n'arrive (sortie de la fenêtre).
    let timer: ReturnType<typeof setTimeout> | undefined;
    const over = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      onHover?.(true);
      clearTimeout(timer);
      timer = setTimeout(() => onHover?.(false), 200);
    };
    const drop = (e: DragEvent) => {
      clearTimeout(timer);
      onHover?.(false);
      const dropped = [...(e.dataTransfer?.files ?? [])];
      const files = dropped.filter((f) => isSqlName(f.name));
      // Fichiers de données : pas de chemin dans le navigateur, le fichier lui-même est gardé.
      const data = dropped
        .filter((f) => !isSqlName(f.name) && isDataPath(f.name))
        .map((f) => {
          const path = `demo/${f.name}`;
          dataFiles.set(path, f);
          void keepDataFile(path, f);
          return path;
        });
      if (!files.length && !data.length) return;
      e.preventDefault();
      void Promise.all(files.map(sqlFile)).then((sql) => callback({ sql, data }));
    };
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  },

  async pickDatabaseFile(_title, provider) {
    return provider === 'duckdb' ? '~/Documents/ventes.duckdb' : '~/Documents/boutique.db';
  },
  // Démonstration : d'après le nom du fichier.
  async sqliteEncrypted(path) {
    return /chiffr|crypt|cipher|coffre/i.test(path);
  },
  async createDatabaseFile(provider, path, name) {
    await latency(250);
    const file = path ?? `~/Datanuki/${name.trim()}.${provider}`;
    if (wasCreated(file) && userConnections().some((c) => c.file === file))
      throw engineError('fileExists', undefined, file);
    rememberCreated(file);
    return file;
  },
  // Démonstration : les fichiers « écrits » dans le dossier sont téléchargés un à un.
  async pickDirectory() {
    return 'datanuki';
  },
  async pickZipFile() {
    return 'utPLSQL.zip';
  },
  async pickSavePath(_title, defaultName) {
    return defaultName;
  },

  async listConnections() {
    await latency(20);
    const edited = editedDemoConnections();
    for (const demo of DEMO_DATABASES) Object.assign(demo.connection, edited[demo.connection.id]);
    return [...DEMO_DATABASES.map((d) => ({ ...d.connection })), ...userConnections()];
  },
  async saveConnection(config, typed, sshSecret) {
    // Jeton d'un mot de passe trouvé par l'import : remplacé, comme par le moteur (oublié :
    // enregistrée sans mot de passe).
    const password = typed === undefined ? undefined : demoResolveSecret(typed);
    const demo = DEMO_DATABASES.find((d) => d.connection.id === config.id);
    if (demo) {
      Object.assign(demo.connection, config);
      if (password !== undefined) demo.connection.hasPassword = !!password;
      if (sshSecret !== undefined) demo.connection.hasSshSecret = !!sshSecret && !!config.ssh;
      saveEditedDemoConnection({ ...config, hasPassword: demo.connection.hasPassword });
      // Nouvel objet : les composants qui lisent la connexion voient le changement.
      return { ...demo.connection };
    }
    const list = userConnections();
    const known = list.find((c) => c.id === config.id)?.origin;
    const saved: SavedConnection = {
      ...config,
      // Tenue par le « moteur » : ce que l'interface en dit ne compte pas.
      origin: known,
      // Tiré au hasard : un partage importé en enregistre plusieurs dans la même milliseconde.
      id: config.id || `user-${crypto.randomUUID()}`,
      hasPassword:
        password === undefined ? !!list.find((c) => c.id === config.id)?.hasPassword : !!password,
      hasSshSecret:
        !!config.ssh &&
        (sshSecret === undefined
          ? !!list.find((c) => c.id === config.id)?.hasSshSecret
          : !!sshSecret),
    };
    const index = list.findIndex((c) => c.id === saved.id);
    if (index >= 0) list[index] = saved;
    else list.push(saved);
    saveUserConnections(list);
    return saved;
  },
  async deriveConnection(sourceId, database, name, folder) {
    const all = [...DEMO_DATABASES.map((d) => d.connection), ...userConnections()];
    const source = all.find((c) => c.id === sourceId);
    if (!source) throw engineError('missingParameter', undefined, sourceId);
    const saved: SavedConnection = {
      ...source,
      id: `user-${crypto.randomUUID()}`,
      name,
      folder,
      database,
      schema: null,
      schemaFilter: null,
      origin: undefined,
    };
    saveUserConnections([...userConnections(), saved]);
    rememberCreated(saved.id);
    return saved;
  },
  async deleteConnection(id) {
    saveUserConnections(userConnections().filter((c) => c.id !== id));
    storeWorksheets(worksheets().filter((w) => w.connectionId !== id));
    storeDiagrams(diagrams().filter((d) => d.connectionId !== id));
    storeCheckups(checkups().filter((c) => c.connectionId !== id));
  },

  async listWorksheets(connectionId) {
    return worksheets()
      .filter((w) => !connectionId || w.connectionId === connectionId)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  },
  async saveWorksheet(worksheet) {
    const name = worksheet.name.trim();
    if (!name) throw engineError('missingParameter', undefined, 'name');
    const list = worksheets();
    const now = Date.now();
    const existing = list.find((w) => worksheet.id && w.id === worksheet.id);
    const saved: SavedWorksheet = {
      ...worksheet,
      name,
      id: worksheet.id || `ws-${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    storeWorksheets(existing ? list.map((w) => (w.id === saved.id ? saved : w)) : [...list, saved]);
    return saved;
  },
  async listSnippets() {
    await latency(20);
    return snippets();
  },
  async saveSnippet(snippet) {
    const name = snippet.name.trim();
    if (!name) throw engineError('missingParameter', undefined, 'name');
    const list = snippets();
    const now = Date.now();
    const existing = list.find((s) => snippet.id && s.id === snippet.id);
    const saved: Snippet = {
      ...snippet,
      name,
      id: snippet.id || `sn-${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    storeSnippets(existing ? list.map((s) => (s.id === saved.id ? saved : s)) : [...list, saved]);
    return saved;
  },
  async deleteSnippet(id) {
    storeSnippets(snippets().filter((s) => s.id !== id));
  },
  async listLibrarySnippets() {
    await latency(60);
    return demoLibrary();
  },
  async saveLibrarySnippet(_dir, snippet) {
    if (!snippet.name.trim()) throw engineError('missingParameter', undefined, 'name');
    return saveDemoLibrary(snippet);
  },
  async deleteLibrarySnippet(_dir, id) {
    deleteDemoLibrary(id);
  },
  async dbLibrarySnippets() {
    await latency(150);
    return demoDbLibrary.created
      ? { exists: true, snippets: demoLibrary() }
      : { exists: false, snippets: [] };
  },
  async createDbLibrary() {
    await latency(200);
    demoDbLibrary.created = true;
  },
  async saveDbLibrarySnippet(_connectionId, _table, snippet) {
    if (!snippet.name.trim()) throw engineError('missingParameter', undefined, 'name');
    return saveDemoLibrary(snippet);
  },
  async deleteDbLibrarySnippet(_connectionId, _table, id) {
    deleteDemoLibrary(id);
  },
  // Démonstration : autorisation simulée, donnée à la troisième interrogation.
  async salesforceDeviceStart(_host, clientId) {
    if (!clientId.trim()) throw engineError('missingParameter', undefined, 'clientId');
    await latency(200);
    salesforcePolls = 0;
    return {
      userCode: 'DEMO-4821',
      verificationUri: 'https://login.salesforce.com/setup/connect',
      deviceCode: 'demo',
      interval: 1,
    };
  },
  async salesforceDevicePoll() {
    await latency(100);
    salesforcePolls += 1;
    return salesforcePolls < 3
      ? { status: 'pending' }
      : { status: 'done', grant: 'salesforce-grant:demo', username: 'vous@exemple.com' };
  },
  async azureStatus() {
    await latency(200);
    return { installed: true, account: azureAccount };
  },
  async azureLogin() {
    // `az login` : le navigateur s'ouvre, l'utilisateur se connecte.
    await latency(1500);
    azureAccount = 'vous@exemple.onmicrosoft.com';
    return { installed: true, account: azureAccount };
  },
  async azureFindServer(host) {
    await latency(700);
    if (!azureAccount) throw engineError('azureLogin');
    const name = host.split('.')[0].toLowerCase();
    const subscriptionId = '00000000-0000-4000-8000-000000000000';
    return {
      id: `/subscriptions/${subscriptionId}/resourceGroups/rg-bibliotheque/providers/Microsoft.Sql/servers/${name}`,
      name,
      resourceGroup: 'rg-bibliotheque',
      subscriptionId,
      subscriptionName: 'Démonstration',
      account: azureAccount,
    };
  },
  async azureAddFirewallRule(serverId) {
    await latency(900);
    if (!azureAccount) throw engineError('azureLogin');
    azureRules.set(serverId.split('/').pop() ?? '', Date.now());
  },
  async shareConnections(ids, passphrase, includePasswords, expiresInHours) {
    const list = await this.listConnections();
    const connections = ids.map((id) => {
      const saved = list.find((c) => c.id === id);
      if (!saved) throw engineError('objectNotFound', undefined, id);
      const { hasPassword, hasSshSecret: _ssh, origin: _origin, ...config } = saved;
      return {
        origin: sharedId(saved),
        config: { ...config, id: '' },
        // Démonstration : les mots de passe ne sont pas gardés ; celui des bases est « demo ».
        ...(includePasswords && hasPassword ? { password: 'demo' } : {}),
      };
    });
    const sharedAt = Date.now();
    return sealShare(
      {
        connections,
        sharedAt,
        ...(expiresInHours !== null ? { expiresAt: sharedAt + expiresInHours * 3_600_000 } : {}),
      },
      passphrase,
    );
  },
  async inspectShare(text, passphrase) {
    return sharePreview(await openShare(text, passphrase));
  },
  async importShare(text, passphrase, picks) {
    const shared = await openShare(text, passphrase);
    const saved: SavedConnection[] = [];
    for (const { index, name, replace } of picks) {
      const { config, password, origin } = shared.connections[index];
      saved.push(
        await receiveDemo(
          {
            config: { ...config, name: name.trim() || config.name },
            password,
            ...(origin ? { origin: { id: origin } } : {}),
          },
          replace,
          await this.listConnections(),
          saveReceived,
        ),
      );
    }
    return { saved, failed: [] };
  },
  async readCollection(dir) {
    await latency(60);
    return readDemoCollection(dir);
  },
  async openCollection(dir, passphrase, create) {
    await latency(200);
    openDemoCollection(dir, passphrase, create);
  },
  async changeCollectionPassphrase(dir, passphrase) {
    await latency(200);
    changeDemoPassphrase(dir, passphrase);
  },
  async forgetCollection(dir) {
    forgetDemoCollection(dir);
  },
  async publishConnections(dir, items, includePasswords) {
    await latency(150);
    return publishDemo(dir, items, includePasswords, await this.listConnections(), saveReceived);
  },
  async takeConnections(dir, picks) {
    await latency(150);
    return takeDemo(dir, picks, await this.listConnections(), saveReceived);
  },
  async removeFromCollection(dir, ids) {
    removeFromDemoCollection(dir, ids);
  },
  // Démonstration : pas de fichiers du poste, le chemin habituel est proposé.
  pickKeyFile: async () => '~/.ssh/id_ed25519',
  pickEnvironmentFile: (title) =>
    new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.datanuki,.json';
      input.title = title;
      input.onchange = () => {
        const file = input.files?.[0];
        if (!file) return resolve(null);
        void file.text().then((text) => {
          const path = `demo:${file.name}`;
          environmentFiles.set(path, text);
          resolve(path);
        });
      };
      input.oncancel = () => resolve(null);
      input.click();
    }),
  async exportEnvironment(path, password, _secrets, ui) {
    // La démonstration n'a ni mots de passe ni clés au trousseau.
    const env: DemoEnvironment = {
      appVersion: __APP_VERSION__,
      exportedAt: Date.now(),
      connections: userConnections(),
      passwords: {},
      aiKeys: {},
      worksheets: worksheets(),
      snippets: snippets(),
      diagrams: diagrams(),
      answers: aiAnswers(),
      checkups: checkups(),
      ui,
    };
    const text = await sealEnvironment(env, password);
    const name = path.split(/[\\/]/).pop() || 'datanuki-environnement.datanuki';
    environmentFiles.set(`demo:${name}`, text);
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    link.download = name;
    link.click();
    URL.revokeObjectURL(link.href);
    return environmentSummary(env);
  },
  async inspectEnvironment(path, password) {
    return environmentSummary(await readEnvironment(path, password));
  },
  async importEnvironment(path, password) {
    const env = await readEnvironment(path, password);
    const merge = <T extends { id: string }>(current: T[], added: T[]) => [
      ...current.filter((x) => !added.some((a) => a.id === x.id)),
      ...added,
    ];
    try {
      localStorage.setItem(
        STORE_KEY,
        JSON.stringify(merge(userConnections(), env.connections ?? [])),
      );
    } catch {
      // Stockage indisponible : rien à garder.
    }
    storeWorksheets(merge(worksheets(), env.worksheets ?? []));
    storeSnippets(merge(snippets(), env.snippets ?? []));
    storeDiagrams(merge(diagrams(), env.diagrams ?? []));
    storeAiAnswers(merge(aiAnswers(), env.answers ?? []));
    storeCheckups(merge(checkups(), env.checkups ?? []));
    return { summary: environmentSummary(env), ui: env.ui ?? {} };
  },
  async listAiAnswers(connectionId) {
    return aiAnswers()
      .filter((a) => a.connectionId === connectionId)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  },
  async saveAiAnswer(answer) {
    const list = aiAnswers();
    const now = Date.now();
    const existing = list.find((a) => a.id === answer.id);
    const saved = { ...answer, createdAt: existing?.createdAt ?? now, updatedAt: now };
    // 300 réponses au plus par connexion, comme le moteur.
    const others = list.filter((a) => a.id !== answer.id);
    const mine = [saved, ...others.filter((a) => a.connectionId === answer.connectionId)]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 300);
    storeAiAnswers([...others.filter((a) => a.connectionId !== answer.connectionId), ...mine]);
    return saved;
  },
  async deleteAiAnswer(id) {
    storeAiAnswers(aiAnswers().filter((a) => a.id !== id));
  },
  async clearAiAnswers(connectionId) {
    storeAiAnswers(aiAnswers().filter((a) => a.connectionId !== connectionId));
  },
  async listCheckupSnapshots(connectionId) {
    return checkups()
      .filter((c) => c.connectionId === connectionId)
      .sort((a, b) => b.at - a.at);
  },
  async saveCheckupSnapshot(snapshot) {
    const list = checkups();
    const now = Date.now();
    const old = list.find((c) => c.id === snapshot.id);
    const saved: SavedCheckupSnapshot = {
      ...snapshot,
      id: snapshot.id || crypto.randomUUID(),
      createdAt: old?.createdAt ?? now,
      updatedAt: now,
    };
    const others = list.filter((c) => c.id !== saved.id);
    // Les plus anciens du même schéma au-delà de la limite sont oubliés.
    const same = [
      saved,
      ...others.filter((c) => c.connectionId === saved.connectionId && c.name === saved.name),
    ]
      .sort((a, b) => b.at - a.at)
      .slice(MAX_CHECKUPS);
    storeCheckups([...others.filter((c) => !same.includes(c)), saved]);
    return saved;
  },
  async deleteCheckupSnapshot(id) {
    storeCheckups(checkups().filter((c) => c.id !== id));
  },
  async deleteWorksheet(id) {
    storeWorksheets(worksheets().filter((w) => w.id !== id));
  },

  // Démonstration : espace de travail dans le stockage local du navigateur.
  async loadWorkspace() {
    return localStorage.getItem('datanuki.demo.workspace');
  },
  async saveWorkspace(text) {
    localStorage.setItem('datanuki.demo.workspace', text);
  },

  async listDiagrams(connectionId) {
    return diagrams()
      .filter((d) => !connectionId || d.connectionId === connectionId)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  },
  async saveDiagram(diagram) {
    const name = diagram.name.trim();
    if (!name) throw engineError('missingParameter', undefined, 'name');
    const list = diagrams();
    const now = Date.now();
    const existing = list.find((d) => diagram.id && d.id === diagram.id);
    const saved: Diagram = {
      ...diagram,
      name,
      id: diagram.id || `dg-${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    storeDiagrams(existing ? list.map((d) => (d.id === saved.id ? saved : d)) : [...list, saved]);
    return saved;
  },
  async deleteDiagram(id) {
    storeDiagrams(diagrams().filter((d) => d.id !== id));
  },
  async checkConnections(ids, onResult) {
    const all = [...DEMO_DATABASES.map((d) => d.connection), ...userConnections()];
    await Promise.all(
      ids.map(async (id, i) => {
        const c = all.find((x) => x.id === id);
        if (!c) return;
        const demo = DEMO_DATABASES.find((d) => d.connection.id === id);
        if (needsPassword(c) && !c.hasPassword) {
          await latency(60);
          return onResult({ id, status: 'missing-password', ms: null, version: null, error: null });
        }
        // Démonstration : l'entrepôt ne répond pas (délai dépassé), les autres bases fournies
        // répondent, une connexion ajoutée est injoignable.
        const slow = id === 'demo-mariadb' || !demo;
        const ms = slow ? 1800 + i * 40 : 40 + ((i * 37) % 160);
        await latency(ms);
        onResult(
          slow
            ? {
                id,
                status: 'failed',
                ms,
                version: null,
                error: engineError('unreachable', demo ? '15 s' : `${c.host || c.file}`),
              }
            : { id, status: 'ok', ms, version: demo!.version, error: null },
        );
      }),
    );
  },
  async connectionSchemas(config) {
    await latency(200);
    const demo = DEMO_DATABASES.find((d) => d.connection.id === config.id);
    if (!demo) throw engineError('unreachable', 'Démonstration : connexion non joignable.');
    demoTunnel(config);
    return demoSchemas(demo);
  },
  async testConnection(config: ConnectionConfig) {
    await latency(300);
    demoTunnel(config);
    const demo = DEMO_DATABASES.find((d) => d.connection.id === config.id);
    if (!demo)
      throw engineError(
        'unreachable',
        `${config.host || config.file} : connexion impossible depuis la démonstration`,
      );
    return {
      version: demo.version,
      defaultSchema: demo.schema,
      database: demo.connection.database,
    };
  },

  async tnsFile() {
    await latency(120);
    return demoTnsFile();
  },
  async setTnsDirectory() {},
  async setOracleClientDirectory(dir) {
    demoClientDirectory = dir;
  },
  async prerequisites() {
    // Démonstration : le poste du navigateur, Instant Client absent tant qu'aucun dossier
    // n'est choisi (message réel d'ODPI-C sous Linux).
    const platform = navigator.userAgent;
    const os = /Windows/.test(platform) ? 'windows' : /Mac/.test(platform) ? 'macos' : 'linux';
    await latency(300);
    return {
      os,
      arch: /arm|aarch64/i.test(platform) ? 'aarch64' : 'x86_64',
      distribution:
        os === 'linux'
          ? { id: 'ubuntu', like: ['debian'], version: '24.04', name: 'Ubuntu 24.04.1 LTS' }
          : null,
      oracle: demoClientDirectory
        ? {
            version: '23.6.0.24.10',
            error: null,
            directory: demoClientDirectory,
            restartNeeded: false,
          }
        : {
            version: null,
            error:
              os === 'windows'
                ? 'DPI-1047: Cannot locate a 64-bit Oracle Client library: "The specified module could not be found". See https://oracle.github.io/odpi/doc/installation.html#windows for help'
                : os === 'macos'
                  ? 'DPI-1047: Cannot locate a 64-bit Oracle Client library: "dlopen(libclntsh.dylib, 0x0001): tried: \'libclntsh.dylib\' (no such file)". See https://oracle.github.io/odpi/doc/installation.html#macos for help'
                  : 'DPI-1047: Cannot locate a 64-bit Oracle Client library: "libclntsh.so: cannot open shared object file: No such file or directory". See https://oracle.github.io/odpi/doc/installation.html#linux for help',
            directory: null,
            restartNeeded: false,
          },
      libaio:
        os === 'linux'
          ? { found: false, t64Only: '/usr/lib/x86_64-linux-gnu/libaio.so.1t64' }
          : null,
      keyringError: null,
      azureCli: false,
    } satisfies Prerequisites;
  },
  // Navigateur : pas de session à distance détectable, seul le moteur WebGL compte.
  async displayInfo() {
    // `localStorage['datanuki.demo.mobile'] = 'on'` : la démo se présente comme sur un iPad.
    const mobile = localStorage.getItem('datanuki.demo.mobile') === 'on';
    return { remoteSession: false, softwareRendering: false, mobile };
  },
  // utPLSQL s'installe sur un vrai Oracle : rien à préparer dans la démo (SQLite).
  async utplsqlDownload() {
    throw engineError('unsupported');
  },
  async utplsqlOpen() {
    throw engineError('unsupported');
  },
  async findImportSources() {
    await latency(200);
    return demoImportSources();
  },
  async readImportSource(path, key) {
    await latency(80);
    const file = demoImportFile(path, key);
    if (!file) throw engineError('fileNotFound', undefined, path);
    return file;
  },
  async forgetImportSecrets() {
    demoForgetSecrets();
  },

  async openSession(connectionId) {
    // « Fichiers de données » (DuckDB en mémoire) : base vide où les fichiers déposés entrent.
    const demo =
      DEMO_DATABASES.find((d) => d.connection.id === connectionId) ??
      dataFilesDatabase(userConnections().find((c) => c.id === connectionId)) ??
      createdDatabase(userConnections().find((c) => c.id === connectionId));
    if (!demo) {
      await latency(400);
      throw engineError(
        'unreachable',
        'Démonstration : seules les connexions fournies sont joignables.',
      );
    }
    await latency(150);
    // Azure SQL derrière son pare-feu : refus d'Azure (erreur 40615) tant que la règle ajoutée
    // n'est pas prise en compte (quelques secondes ici, jusqu'à cinq minutes chez Azure).
    if (demo.azureFirewall) {
      const server = demo.connection.host.split('.')[0];
      const since = azureRules.get(server);
      if (since === undefined || Date.now() - since < 6000)
        throw engineError(
          'sql',
          `Cannot open server '${server}' requested by the login. Client with IP address '${DEMO_IP}' is not allowed to access the server.  To enable access, use the Azure Management Portal or run sp_set_firewall_rule on the master database to create a firewall rule for this IP address or address range.  It may take up to five minutes for this change to take effect.`,
        );
    }
    demoTunnel(demo.connection);
    const db = await createDatabase(demo);
    replayCopies(demo.connection.id, db);
    if (demo.comments) seedComments(demo.connection.id, demo.comments);
    const sessionId = `s${++counter}`;
    const readOnly = !!demo.connection.readOnly;
    // Lecture seule appliquée par la base, comme `Driver::set_read_only` du moteur.
    if (readOnly) db.exec('PRAGMA query_only = ON');
    sessions.set(sessionId, { demo, db, manual: false, open: false, readOnly });
    return {
      sessionId,
      provider: demo.connection.provider,
      server: {
        version: demo.version,
        defaultSchema: demo.schema,
        database: demo.connection.database,
      },
    };
  },
  async closeSession(sessionId) {
    sessions.get(sessionId)?.db.close();
    sessions.delete(sessionId);
  },

  async execute(sessionId, statement, maxRows, binds, run) {
    const current = session(sessionId);
    const { demo, db } = current;
    const started = performance.now();
    await latency(40);
    // Requête longue simulée : l'attente, puis l'instruction sans elle.
    const seconds = sleepSeconds(statement);
    if (seconds > 0) {
      await demoSleep(sessionId, run, seconds);
      if (WAITFOR.test(statement))
        return {
          resultId: null,
          columns: [],
          firstRows: [],
          rowCount: 0,
          truncated: false,
          affected: null,
          messages: [],
          elapsedMs: performance.now() - started,
        };
    }
    const provider = demo.connection.provider;
    // Bilan de santé : vues d'administration simulées (droit refusé : erreur du serveur).
    const checkup = demoCheckup(provider, statement);
    if (checkup) {
      await demoSleep(sessionId, run, 0.15);
      if ('denied' in checkup) throw engineError('sql', checkup.denied);
      return {
        resultId: null,
        columns: checkup.columns,
        firstRows: checkup.rows,
        rowCount: checkup.rows.length,
        truncated: false,
        affected: null,
        messages: [],
        elapsedMs: performance.now() - started,
      };
    }
    // Administration : paramètres, comptes et rôles simulés ; les modifications les changent.
    const admin = demoAdmin(provider, statement);
    if (admin) {
      await demoSleep(sessionId, run, 0.1);
      return {
        resultId: null,
        columns: admin.columns,
        firstRows: admin.rows,
        rowCount: admin.rows.length,
        truncated: false,
        affected: null,
        messages: [],
        elapsedMs: performance.now() - started,
      };
    }
    // utPLSQL (Oracle) : version, suites et exécution simulées.
    const ut = provider === 'oracle' ? demoUtplsql(statement) : null;
    if (ut) {
      if (/\but\.run\s*\(/i.test(statement)) await demoSleep(sessionId, run, 0.8);
      return {
        resultId: null,
        columns: ut.columns,
        firstRows: ut.rows,
        rowCount: ut.rows.length,
        truncated: false,
        affected: null,
        messages: [],
        elapsedMs: performance.now() - started,
      };
    }
    // Variables de liaison (Oracle) : bloc PL/SQL émulé, sinon valeurs écrites dans la requête.
    let sql = /^\s*(begin|declare)\b/i.test(statement)
      ? statement
      : statement.replace(SLEEP_CALL, 'NULL');
    if (provider === 'oracle' && binds?.length) {
      if (/^\s*(begin|declare)\b/i.test(sql)) return bindBlock(db, sql, binds, maxRows, started);
      sql = inlineBinds(sql, binds);
    }
    // Transaction : ouverte par la validation manuelle avant une modification, ou par
    // BEGIN, fermée par COMMIT / ROLLBACK (exécutés ensuite par SQLite).
    if (current.manual && !current.open && opensTransaction(sql)) {
      db.exec('BEGIN');
      current.open = true;
    }
    if (BEGIN_TRANSACTION.test(sql)) current.open = true;
    else if (END_TRANSACTION.test(sql)) current.open = false;
    // Appel d'une procédure de démonstration : son émulation, instruction par instruction.
    const call = procedureCall(sql, demo.extra);
    if (call) {
      const run = call.routine.run!;
      if (run.error) throw engineError('sql', run.error);
      let last: ExecOutcome = {
        resultId: null,
        columns: [],
        firstRows: [],
        rowCount: 0,
        truncated: false,
        affected: null,
        messages: [],
        elapsedMs: 0,
      };
      const sets: ExecOutcome[] = [];
      for (const statement of run.sql) {
        const text = toSqlite(substitute(call.routine, statement, call.values));
        last = runQuery(db, provider, text, maxRows, started, demo.connection.masking);
        if (last.resultId) sets.push(last);
      }
      // Résultat : les jeux de lignes renvoyés (le premier, puis les suivants), sinon la
      // dernière instruction.
      const [first, ...more] = sets;
      const outcome = first ? { ...first, ...(more.length ? { more } : {}) } : last;
      const message = run.message
        ? db.exec(`SELECT ${toSqlite(substitute(call.routine, run.message, call.values))}`)
        : [];
      return {
        ...outcome,
        messages: message.length ? [String(message[0].values[0]?.[0] ?? '')] : [],
        elapsedMs: performance.now() - started,
      };
    }
    // Bloc PL/SQL (sortie DBMS_OUTPUT simulée) ; USE de MySQL (base courante) : sans effet.
    const use = /^\s*use\s/i.test(sql) && (provider === 'mysql' || provider === 'mariadb');
    // Création d'un objet PL/SQL : acceptée (SQLite ne compile pas le PL/SQL).
    const plsqlUnit =
      provider === 'oracle' &&
      /^\s*create\s+(or\s+replace\s+)?((non)?editionable\s+)?(procedure|function|package|trigger|type)\b/i.test(
        sql,
      );
    // Objet connu de la démonstration : son code est remplacé, ses erreurs de compilation
    // signalées comme le fait le moteur (ORA-24344), et corrigées de même.
    const created = plsqlUnit ? demoCreate(demo.extra, sql) : null;
    if (created) {
      staleOf(demo.connection.id).delete(`${created.object.name}|${created.objectType}`);
      if (created.errors.length)
        throw engineError(
          'sql',
          `ORA-24344: success with compilation error\n${created.errors
            .map((e) => `${e.line}/${e.position} ${e.text}`)
            .join('\n')}`,
        );
    }
    if (use || plsqlUnit || (provider === 'oracle' && /^\s*(begin|declare)\b/i.test(sql))) {
      return {
        resultId: null,
        columns: [],
        firstRows: [],
        rowCount: 0,
        truncated: false,
        affected: use ? 0 : null,
        messages: use || plsqlUnit ? [] : plsqlOutput(sql),
        elapsedMs: performance.now() - started,
      } satisfies ExecOutcome;
    }
    // Commentaires (COMMENT ON, MS_Description, COMMENT de MySQL) : gardés en mémoire.
    const comment = interceptComment(demo.connection.id, provider, sql);
    if (comment.handled)
      return {
        resultId: null,
        columns: [],
        firstRows: [],
        rowCount: 0,
        truncated: false,
        affected: 0,
        messages: [],
        elapsedMs: performance.now() - started,
      } satisfies ExecOutcome;
    // Nom qualifié par le schéma de la démonstration (boutique.notes, stock.…) : la base
    // SQLite n'a pas ce schéma.
    if (/^\w+$/.test(demo.schema))
      sql = comment.sql.replace(
        new RegExp(`(^|[\\s(,])[\`"\\[]?${demo.schema}[\`"\\]]?\\.`, 'gi'),
        '$1',
      );
    else sql = comment.sql;
    // CREATE OR REPLACE / OR ALTER VIEW : SQLite supprime puis recrée la vue.
    const replaced = /^\s*create\s+or\s+(?:replace|alter)\s+view\s+(\S+)/i.exec(sql);
    if (replaced) {
      db.exec(`DROP VIEW IF EXISTS ${toSqlite(replaced[1])}`);
      sql = sql.replace(/\bor\s+(?:replace|alter)\s+/i, '');
    }
    const fk = ADD_FOREIGN_KEY.exec(sql);
    if (fk) {
      const list = (n: string) => n.split(',').map(bareName);
      const keys = addedKeys.get(demo.connection.id) ?? [];
      keys.push({
        name: bareName(fk[2]),
        schema: demo.schema,
        table: bareName(fk[1]),
        columns: list(fk[3]),
        refSchema: demo.schema,
        refTable: bareName(fk[4]),
        refColumns: list(fk[5]),
      });
      addedKeys.set(demo.connection.id, keys);
      return {
        resultId: null,
        columns: [],
        firstRows: [],
        rowCount: 0,
        truncated: false,
        affected: 0,
        messages: [],
        elapsedMs: performance.now() - started,
      } satisfies ExecOutcome;
    }
    const drop = DROP_FOREIGN_KEY.exec(sql);
    if (drop) {
      const key = { table: bareName(drop[1]), name: bareName(drop[2]) };
      const added = addedKeys.get(demo.connection.id) ?? [];
      const index = added.findIndex((k) => keyId(k) === keyId(key));
      if (index >= 0) added.splice(index, 1);
      else {
        const dropped = droppedKeys.get(demo.connection.id) ?? new Set<string>();
        dropped.add(keyId(key));
        droppedKeys.set(demo.connection.id, dropped);
      }
      return {
        resultId: null,
        columns: [],
        firstRows: [],
        rowCount: 0,
        truncated: false,
        affected: 0,
        messages: [],
        elapsedMs: performance.now() - started,
      } satisfies ExecOutcome;
    }
    const done = (affected: number | null): ExecOutcome => ({
      resultId: null,
      columns: [],
      firstRows: [],
      rowCount: 0,
      truncated: false,
      affected,
      messages: [],
      elapsedMs: performance.now() - started,
    });
    // Corrections du bilan de santé : la réponse du contrôle relancé change.
    if (demoCheckupFix(provider, sql)) return done(null);
    // « Nouvelle base » : la connexion créée ensuite ouvre une base vide (`demoCreated.ts`).
    if (/^\s*create\s+(?:database|sequence)\s/i.test(sql)) return done(null);
    if (MAINTENANCE.test(sql)) {
      demoStateChange(demo.connection.id, sql);
      return done(null);
    }
    // Tous les déclencheurs d'une table, retenus un par un.
    const tableToggle = TOGGLE_TABLE_TRIGGERS.exec(sql);
    if (tableToggle) {
      const action = (tableToggle[2] ?? tableToggle[4]).toLowerCase();
      const table = bareName(tableToggle[1] ?? tableToggle[5]);
      const names = db.exec(
        "SELECT name FROM sqlite_master WHERE type = 'trigger' AND lower(tbl_name) = lower(?)",
        [table],
      );
      const set = disabledTriggers.get(demo.connection.id) ?? new Set<string>();
      const extra = demo.extra.filter(
        (o) => o.kind === 'trigger' && o.parent?.toLowerCase() === table.toLowerCase(),
      );
      for (const name of [...(names[0]?.values.flat() ?? []), ...extra.map((o) => o.name)]) {
        if (action === 'disable') set.add(String(name).toLowerCase());
        else set.delete(String(name).toLowerCase());
      }
      disabledTriggers.set(demo.connection.id, set);
      return done(null);
    }
    // Déclencheur activé ou désactivé : retenu pour le concepteur (il se déclenche toujours).
    const toggle = TOGGLE_TRIGGER.exec(sql);
    if (toggle) {
      const action = (toggle[1] ?? toggle[3] ?? toggle[6]).toLowerCase();
      const name = bareName(toggle[2] ?? toggle[4] ?? toggle[5]).toLowerCase();
      const set = disabledTriggers.get(demo.connection.id) ?? new Set<string>();
      if (action === 'disable') set.add(name);
      else set.delete(name);
      disabledTriggers.set(demo.connection.id, set);
      return {
        resultId: null,
        columns: [],
        firstRows: [],
        rowCount: 0,
        truncated: false,
        affected: null,
        messages: [],
        elapsedMs: performance.now() - started,
      } satisfies ExecOutcome;
    }
    const dropTrigger = DROP_TRIGGER.exec(sql);
    if (dropTrigger) sql = `DROP TRIGGER ${dropTrigger[1]}`;
    // DESCRIBE (`describe.ts`) : tables et vues de la base SQLite, types écrits comme Oracle.
    if (provider === 'oracle' && sql.includes(DESCRIBE_TAG)) {
      const name = (/'((?:[^']|'')*)' AS name/.exec(sql) ??
        /table_name = '((?:[^']|'')*)'/.exec(sql))?.[1];
      const lower = `'${(name ?? '').toLowerCase()}'`;
      const query = sql.includes(`${DESCRIBE_TAG} resolve`)
        ? `SELECT '${demo.schema}' AS owner, upper(name) AS object_name, CASE type WHEN 'table' THEN 'TABLE' ELSE 'VIEW' END AS object_type FROM sqlite_master WHERE lower(name) = ${lower} AND type IN ('table', 'view') LIMIT 1`
        : sql.includes(`${DESCRIBE_TAG} columns`)
          ? `SELECT upper(name) AS "Name", CASE WHEN "notnull" OR pk > 0 THEN 'NOT NULL' END AS "Null?", CASE upper(type) WHEN 'INTEGER' THEN 'NUMBER(38)' WHEN 'REAL' THEN 'NUMBER' WHEN 'TEXT' THEN 'VARCHAR2(4000)' WHEN '' THEN 'VARCHAR2(4000)' ELSE upper(type) END AS "Type" FROM pragma_table_info(${lower}) ORDER BY cid`
          : 'SELECT \'\' AS "Name" WHERE 0';
      return runQuery(db, provider, query, maxRows, started);
    }
    // ALL_ERRORS (SHOW ERRORS) : la démonstration ne compile pas le PL/SQL, aucune erreur.
    if (provider === 'oracle' && /\bfrom\s+all_errors\b/i.test(sql))
      return runQuery(
        db,
        provider,
        "SELECT 0 AS line, 0 AS position, '' AS text WHERE 0",
        maxRows,
        started,
      );
    // Table supprimée : ses clés ajoutées partent avec elle.
    const droppedTable = DROP_TABLE.exec(sql);
    if (droppedTable) {
      const name = bareName(droppedTable[1]).toLowerCase();
      const added = addedKeys.get(demo.connection.id);
      if (added)
        addedKeys.set(
          demo.connection.id,
          added.filter((k) => k.table.toLowerCase() !== name),
        );
    }
    const outcome = runQuery(
      db,
      provider,
      tableDdl(sql) ?? toSqlite(withFunctionCalls(sql, demo.extra).trim().replace(/;\s*$/, '')),
      maxRows,
      started,
      demo.connection.masking,
    );
    // Écoutes CQN de la connexion : la modification leur est signalée.
    demoDataChanged(demo.connection.id, sql, outcome.affected);
    return outcome;
  },
  async openCellFile(resultId, row, column, extension) {
    // Navigateur : le contenu ouvert dans un nouvel onglet (lecteur PDF, image…).
    const bytes = await demoBackend.cellBytes(resultId, row, column);
    const types: Record<string, string> = {
      pdf: 'application/pdf',
      png: 'image/png',
      svg: 'image/svg+xml',
    };
    const url = URL.createObjectURL(
      new Blob([bytes as BlobPart], { type: types[extension] ?? 'application/octet-stream' }),
    );
    window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  },
  async cellBytes(resultId, row, column) {
    const result = results.get(resultId);
    if (!result) throw engineError('resultNotFound', undefined, resultId);
    const value = result.raw?.[row]?.[column];
    if (value === null || value === undefined) return new Uint8Array();
    if (value instanceof Uint8Array) return value.slice();
    throw engineError('unsupported', undefined, 'bytes');
  },
  async fetchMore(resultId, maxRows) {
    const result = results.get(resultId);
    if (!result?.again) return null;
    await latency(60);
    const outcome = result.again(result.rows.length + maxRows);
    const longer = results.get(outcome.resultId!)!;
    results.delete(outcome.resultId!);
    results.set(resultId, longer);
    const { rowCount, truncated, elapsedMs } = outcome;
    return { rowCount, truncated, elapsedMs };
  },
  async resultPage(resultId, offset, limit) {
    const result = results.get(resultId);
    if (!result) throw engineError('resultNotFound', undefined, resultId);
    return result.rows.slice(offset, offset + limit);
  },
  async retainResult(resultId) {
    const result = results.get(resultId);
    if (!result) throw engineError('resultNotFound', undefined, resultId);
    const id = crypto.randomUUID();
    results.set(id, result);
    return id;
  },
  async compareResults(resultA, resultB, key, maxDifferences) {
    const a = results.get(resultA);
    const b = results.get(resultB);
    if (!a || !b) throw engineError('resultNotFound', undefined, a ? resultB : resultA);
    await latency(30);
    return compareResultRows(a, b, key, maxDifferences);
  },
  async releaseResult(resultId) {
    results.delete(resultId);
  },
  async runState() {
    // Démonstration : les requêtes simulées s'exécutent toutes en même temps.
    return 'started' as const;
  },
  async cancel(sessionId, run) {
    // Seules les attentes simulées s'annulent (les autres requêtes sont immédiates).
    const keys = [...sleeping.keys()].filter((key) =>
      run ? key === `${sessionId}|${run}` : key.startsWith(`${sessionId}|`),
    );
    if (!keys.length && !run) throw engineError('cancelUnsupported');
    for (const key of keys) sleeping.get(key)?.();
  },
  async setAutoCommit(sessionId, on) {
    session(sessionId).manual = !on;
  },
  async trustSshHost(host, fingerprint) {
    if (fingerprint !== DEMO_SSH_FINGERPRINT)
      throw engineError('sshHostKeyChanged', fingerprint, host);
    trustedSshHosts.add(host);
  },
  async setSessionWritable(sessionId, on) {
    const s = session(sessionId);
    if (s.readOnly) s.db.exec(`PRAGMA query_only = ${on ? 'OFF' : 'ON'}`);
  },
  async inTransaction(sessionId) {
    return session(sessionId).open;
  },
  async checkSession(sessionId) {
    // Bases locales en WebAssembly : jamais coupées.
    session(sessionId);
    return { reopened: false, transactionLost: false };
  },
  async commit(sessionId) {
    const s = session(sessionId);
    if (s.open) s.db.exec('COMMIT');
    s.open = false;
  },
  async rollback(sessionId) {
    const s = session(sessionId);
    if (s.open) s.db.exec('ROLLBACK');
    s.open = false;
  },
  async explain(sessionId, sql, analyze) {
    const { demo, db } = session(sessionId);
    await latency(analyze ? 250 : 80);
    const query = toSqlite(withFunctionCalls(sql, demo.extra).trim().replace(/;\s*$/, ''));
    let rows: QueryPlanRow[];
    try {
      const result = db.exec(`EXPLAIN QUERY PLAN ${query}`);
      rows = (result[0]?.values ?? []).map((r) => [Number(r[0]), Number(r[1]), String(r[3])]);
    } catch (e) {
      throw engineError('sql', (e as Error).message);
    }
    // Alias des tables (« FROM orders o ») pour retrouver leur taille.
    const aliases: Record<string, string> = {};
    for (const m of query.matchAll(/\b(?:from|join)\s+"?(\w+)"?(?:\s+(?:as\s+)?(\w+))?/gi)) {
      if (m[2] && !/^(where|join|on|left|right|inner|group|order|limit)$/i.test(m[2]))
        aliases[m[2].toLowerCase()] = m[1];
    }
    return demoPlan(
      demo.connection.provider,
      rows,
      (table) => tableCount(db, table),
      aliases,
      analyze,
    );
  },
  async exportResult(resultId, path, options) {
    const result = results.get(resultId);
    if (!result) throw engineError('resultNotFound', undefined, resultId);
    // Démonstration : le fichier est téléchargé par le navigateur (Excel : un CSV, qu'il ouvre).
    downloadExport(path, result.columns, result.rows, options);
    return result.rows.length;
  },

  async exportQuery(sessionId, sql, path, options, opId, onProgress) {
    exporting.add(opId);
    try {
      const outcome = await this.execute(sessionId, sql, Number.MAX_SAFE_INTEGER);
      const result = outcome.resultId ? results.get(outcome.resultId) : undefined;
      if (!result) throw engineError('export', 'no result set');
      // Progression simulée, par lots, annulable comme dans le moteur.
      const total = result.rows.length;
      for (let done = 0; done < total; done += 2000) {
        if (!exporting.has(opId)) throw engineError('cancelled');
        onProgress(Math.min(total, done + 2000));
        await latency(60);
      }
      if (!exporting.has(opId)) throw engineError('cancelled');
      onProgress(total);
      downloadExport(path, result.columns, result.rows, options);
      if (outcome.resultId) results.delete(outcome.resultId);
      return { rows: total, truncated: false };
    } finally {
      exporting.delete(opId);
    }
  },
  async exportCancel(opId) {
    exporting.delete(opId);
  },

  async schemas(sessionId) {
    const { demo } = session(sessionId);
    await latency(30);
    return demoSchemas(demo);
  },
  async objects(sessionId, schema, kind) {
    const { demo, db } = session(sessionId);
    await latency(30);
    if (schema !== demo.schema) return [];
    const provider = demo.connection.provider;
    if (kind === 'job') return demoTreeJobs(provider, schema);
    const fromSqlite: Partial<Record<ObjectKind, string>> = {
      table: 'table',
      view: 'view',
      trigger: 'trigger',
      ...(provider === 'sqlite' || provider === 'oracle' || provider === 'duckdb'
        ? { index: 'index' }
        : {}),
    };
    const type = fromSqlite[kind];
    const objects: DbObject[] = type
      ? sqliteObjects(db, type).map(({ name, table }) => ({
          schema,
          name: upper(provider, name),
          kind,
          ...(kind === 'trigger' || kind === 'index' ? { parent: upper(provider, table) } : {}),
          // Tables et vues : leur commentaire (pas sous SQLite, ni pour une vue MySQL).
          ...((kind === 'table' || (kind === 'view' && COMMENTS[provider].view)) &&
          COMMENTS[provider].table
            ? { comment: demoComment(demo.connection.id, name) }
            : {}),
        }))
      : [];
    const extra = demo.extra
      .filter((o) => o.kind === kind)
      .map((o) => {
        const { source: _source, ...object } = o;
        if (provider !== 'oracle' || !COMPILED_KINDS.includes(kind)) return object;
        const units = demoCompiled(demo, o);
        const parts = demoParts(units);
        return { ...object, invalid: units.some((u) => !u.valid), ...(parts ? { parts } : {}) };
      });
    return [...objects, ...extra].map((o) => demoState(demo, o));
  },
  async columns(sessionId, _schema, table) {
    const { db, demo } = session(sessionId);
    await latency(20);
    const result = db.exec(`PRAGMA table_info("${table.toLowerCase()}")`);
    return withRowid(
      (result[0]?.values ?? []).map((r) => ({
        name: upper(demo.connection.provider, String(r[1])),
        dataType: String(r[2]) || 'any',
        nullable: r[3] === 0,
        primaryKey: Number(r[5]) > 0,
        default: r[4] === null ? null : String(r[4]),
        comment: demoComment(demo.connection.id, table, String(r[1])),
      })),
    );
  },
  async schemaColumns(sessionId, schema) {
    const { db, demo } = session(sessionId);
    await latency(40);
    if (schema !== demo.schema) return [];
    const provider = demo.connection.provider;
    return [...sqliteObjects(db, 'table'), ...sqliteObjects(db, 'view')].map(({ name }) => ({
      table: upper(provider, name),
      comment: demoComment(demo.connection.id, name),
      columns: withRowid(
        (db.exec(`PRAGMA table_info("${name}")`)[0]?.values ?? []).map((r) => ({
          name: upper(provider, String(r[1])),
          dataType: String(r[2]) || 'any',
          nullable: r[3] === 0,
          primaryKey: Number(r[5]) > 0,
          default: r[4] === null ? null : String(r[4]),
          comment: demoComment(demo.connection.id, name, String(r[1])),
        })),
      ),
    }));
  },
  async tableObjects(sessionId, schema, table, kind) {
    const { db, demo } = session(sessionId);
    await latency(20);
    const provider = demo.connection.provider;
    const name = table.toLowerCase();
    if (kind === 'index') {
      const list = db.exec(`PRAGMA index_list("${name}")`)[0]?.values ?? [];
      return list.map((r) => {
        const index = String(r[1]);
        const cols = (db.exec(`PRAGMA index_info("${index}")`)[0]?.values ?? []).map((c) =>
          upper(provider, String(c[2])),
        );
        const pk = r[3] === 'pk';
        return demoState(demo, {
          schema,
          name: upper(provider, pk ? `${name}_pkey` : index),
          kind: pk ? ('primary-key' as const) : ('index' as const),
          parent: table,
          detail: `${r[2] === 1 && !pk ? 'UNIQUE ' : ''}(${cols.join(', ')})`,
        });
      });
    }
    if (kind === 'foreign-key') {
      const list = db.exec(`PRAGMA foreign_key_list("${name}")`)[0]?.values ?? [];
      return list.map((r) =>
        demoState(demo, {
          schema,
          name: upper(provider, `fk_${name}_${String(r[2])}`),
          kind,
          parent: table,
          detail: `${upper(provider, String(r[3]))} → ${upper(provider, String(r[2]))}(${upper(provider, String(r[4] ?? ''))})`,
        }),
      );
    }
    if (kind === 'trigger') {
      const triggers = await demoBackend.objects(sessionId, schema, 'trigger');
      return triggers.filter((t) => t.parent?.toLowerCase() === name);
    }
    return [];
  },
  async tableStates(sessionId, schema) {
    const { db, demo } = session(sessionId);
    if (schema !== demo.schema) return [];
    // Index : seulement quand ils n'ont pas leur propre catégorie, comme le moteur.
    const kinds: ObjectKind[] = CATEGORIES[demo.connection.provider].includes('index')
      ? ['foreign-key']
      : ['foreign-key', 'index'];
    const lists = await Promise.all(
      sqliteObjects(db, 'table').flatMap(({ name }) =>
        kinds.map((kind) =>
          demoBackend.tableObjects(sessionId, schema, upper(demo.connection.provider, name), kind),
        ),
      ),
    );
    return lists.flat().filter((o) => o.states?.length);
  },
  async completion(sessionId, schema) {
    const { db, demo } = session(sessionId);
    if (schema !== demo.schema) return [];
    const provider = demo.connection.provider;
    const tables = [
      ...sqliteObjects(db, 'table').map((o) => ({ ...o, kind: 'table' as const })),
      ...sqliteObjects(db, 'view').map((o) => ({ ...o, kind: 'view' as const })),
    ];
    return tables.map(({ name, kind }) => ({
      table: upper(provider, name),
      kind,
      columns: (db.exec(`PRAGMA table_info("${name}")`)[0]?.values ?? []).map((r) =>
        upper(provider, String(r[1])),
      ),
    }));
  },
  async routines(sessionId, schema) {
    const { demo } = session(sessionId);
    await latency(60);
    return routineNames(demo.extra.filter((o) => o.schema === schema));
  },
  async compileState(sessionId, object) {
    const { demo } = session(sessionId);
    await latency(30);
    const extra = demo.extra.find((o) => o.name === object.name && o.kind === object.kind);
    if (demo.connection.provider !== 'oracle' || !extra || !COMPILED_KINDS.includes(object.kind))
      return [];
    return demoCompiled(demo, extra);
  },
  async objectSource(sessionId, object, part) {
    const { db, demo } = session(sessionId);
    await latency(40);
    if (object.kind === 'job') {
      const job = demoJobSource(demo.connection.provider, object.schema, object.name);
      if (!job) throw engineError('objectNotFound', undefined, object.name);
      return job;
    }
    const extra = demo.extra.find((o) => o.name === object.name && o.kind === object.kind);
    if (extra) {
      const text = part ? demoPart(extra.source, part) : extra.source;
      if (text === null) throw engineError('objectNotFound', undefined, object.name);
      return text;
    }
    const result = db.exec(
      `SELECT sql FROM sqlite_master WHERE lower(name) = lower('${object.name.replace(/'/g, "''")}')`,
    );
    const sql = result[0]?.values[0]?.[0];
    if (typeof sql !== 'string') throw engineError('objectNotFound', undefined, object.name);
    return `${sql};\n`;
  },
  async relations(sessionId, schema) {
    const { db, demo } = session(sessionId);
    await latency(30);
    if (schema !== demo.schema) return [];
    const provider = demo.connection.provider;
    const relations: Relation[] = [];
    for (const { name: table } of sqliteObjects(db, 'table')) {
      const keys = db.exec(`PRAGMA foreign_key_list("${table}")`)[0]?.values ?? [];
      for (const [, seq, target, from, to] of keys) {
        const name = upper(provider, `fk_${table}_${target}`);
        const last = relations.at(-1);
        if (seq !== 0 && last?.name === name) {
          last.columns.push(upper(provider, String(from)));
          last.refColumns.push(upper(provider, String(to ?? 'id')));
          continue;
        }
        relations.push({
          name,
          schema,
          table: upper(provider, table),
          columns: [upper(provider, String(from))],
          refSchema: schema,
          refTable: upper(provider, String(target)),
          refColumns: [upper(provider, String(to ?? 'id'))],
        });
      }
    }
    return [...relations, ...(addedKeys.get(demo.connection.id) ?? [])].filter(
      kept(demo.connection.id),
    );
  },
  async objectComment(sessionId, object) {
    const { demo } = session(sessionId);
    await latency(15);
    // SQLite n'a pas de commentaires ; MySQL, pas sur les vues.
    const provider = demo.connection.provider;
    if (provider === 'sqlite') return null;
    if ((provider === 'mysql' || provider === 'mariadb') && object.kind !== 'table') return null;
    return demoComment(demo.connection.id, object.name);
  },
  // Débogueur PL/SQL simulé (demoDebug.ts) : l'unité ouverte et le bloc sont gardés pour
  // suivre les lignes.
  // Instant Client : téléchargement simulé (rien n'est installé dans le navigateur).
  async maskingForced() {
    return false;
  },
  // Ni Jump List ni Dock dans un navigateur ; une action se simule par l'évènement
  // `datanuki:launch` de la fenêtre (outils de développement, tests de bout en bout).
  async setLauncher() {},
  async takeLaunch() {
    return null;
  },
  onLaunch(callback) {
    const handler = (e: Event) => callback((e as CustomEvent<LaunchAction>).detail);
    window.addEventListener('datanuki:launch', handler);
    return () => window.removeEventListener('datanuki:launch', handler);
  },
  // Mises à jour : aucune, sauf si `datanuki.demo.update` est posé dans le stockage local
  // (captures d'écran, essais de l'interface) ; l'installation « redémarre » la page.
  async updateStatus() {
    return { allowed: true, policy: { disabled: false }, currentVersion: __APP_VERSION__ };
  },
  async updateCheck(language) {
    await latency(400);
    if (!localStorage.getItem(DEMO_UPDATE_FLAG)) return null;
    return {
      version: nextMinor(__APP_VERSION__),
      currentVersion: __APP_VERSION__,
      date: new Date().toISOString(),
      notes: DEMO_UPDATE_NOTES[language] ?? DEMO_UPDATE_NOTES.en,
      // Tablette simulée : comme sur Android, le paquet se télécharge dans le navigateur.
      download: isMobile() ? RELEASES_URL : null,
    };
  },
  async updateDownload(onProgress) {
    const total = 18_874_368;
    for (let i = 1; i <= 12; i++) {
      await latency(150);
      onProgress({ received: Math.round((total * i) / 12), total });
    }
  },
  async updateInstall() {
    await latency(400);
    localStorage.removeItem(DEMO_UPDATE_FLAG);
    location.reload();
  },
  async oracleClientPackage() {
    return { size: 76_612_271, version: '23.26' };
  },
  async oracleClientInstall(path, onProgress) {
    const total = 76_612_271;
    for (let i = 1; i <= 10; i++) {
      await latency(120);
      if (!path) onProgress({ received: Math.round((total * i) / 10), total });
    }
    return { dir: '/demo/oracle-client/instantclient_23_26', version: '23.26' };
  },
  async unitSource(sessionId, unit) {
    const { demo } = session(sessionId);
    await latency(30);
    const kind = /BODY/i.test(unit.kind) ? 'package' : unit.kind.toLowerCase();
    const extra = demo.extra.find(
      (o) => o.name.toUpperCase() === unit.name.toUpperCase() && o.kind === kind,
    );
    if (!extra) throw engineError('objectNotFound', undefined, unit.name);
    return demoUnitLines(extra.source, unit.kind);
  },
  async debugStart(request) {
    const { demo } = session(request.sessionId);
    if (demo.connection.provider !== 'oracle')
      throw engineError('unsupported', undefined, 'debugger');
    await latency(300);
    // Unité appelée : celle des points d'arrêt, sinon la première citée par le bloc.
    const unit =
      request.breakpoints[0]?.unit ??
      demo.extra
        .filter((o) => ['procedure', 'function', 'package'].includes(o.kind))
        .map((o) => ({
          owner: o.schema,
          name: o.name,
          kind: o.kind === 'package' ? 'PACKAGE BODY' : o.kind.toUpperCase(),
        }))
        .find((u) => new RegExp(String.raw`\b${u.name}\b`, 'i').test(request.block)) ??
      null;
    const lines = unit ? await demoBackend.unitSource(request.sessionId, unit).catch(() => []) : [];
    demoDebugContext.set(request.sessionId, { lines, block: request.block.split('\n') });
    const started = demoDebugStart(request.block, request.breakpoints, unit, lines);
    demoDebugSessions.set(started.id, request.sessionId);
    return started;
  },
  async debugStep(id, action) {
    await latency(120);
    const context = demoDebugContext.get(demoDebugSessions.get(id) ?? '');
    return demoDebugStep(id, action, context?.lines ?? [], context?.block ?? []);
  },
  async debugValues(id, frame, names) {
    await latency(40);
    return demoDebugValues(id, frame, names);
  },
  async debugBreakpoints(id, breakpoints) {
    return demoDebugBreakpoints(id, breakpoints);
  },
  async debugStop(id) {
    await latency(60);
    return demoDebugStop(id);
  },
  async tableStats(sessionId, _schema, table) {
    const { demo, db } = session(sessionId);
    await latency(60);
    const provider = demo.connection.provider;
    if (provider === 'sqlite' || provider === 'duckdb') return null;
    // Dates fixes selon la table (heure du serveur), une table jamais analysée sous Oracle.
    const seed = [...table.toLowerCase()].reduce((n, c) => n + c.charCodeAt(0), 0);
    if (provider === 'oracle' && seed % 5 === 0) {
      return {
        analyzed: null,
        autoAnalyzed: null,
        rows: null,
        modified: null,
        stale: null,
        locked: false,
      };
    }
    const at = new Date(Date.now() - ((seed % 9) * 86_400_000 + (seed % 7) * 3_600_000));
    const pad = (n: number) => String(n).padStart(2, '0');
    const text = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}:${pad(at.getMinutes())}:${pad(at.getSeconds())}`;
    const rows = tableCount(db, table.toLowerCase());
    return {
      // PostgreSQL : le plus souvent, l'autovacuum seul.
      analyzed: provider === 'postgres' ? null : text,
      autoAnalyzed: provider === 'postgres' ? text : null,
      rows,
      modified:
        provider === 'oracle' || provider === 'postgres'
          ? seed % 4 === 0
            ? Math.ceil(rows / 3)
            : 0
          : null,
      stale: provider === 'oracle' ? seed % 4 === 0 : null,
      locked: provider === 'oracle' ? false : null,
    };
  },
  async tableDesignPart(sessionId, schema, table, part) {
    // Lectures plus ou moins longues, comme sur un serveur : chaque partie arrive à son tour.
    await latency(part === 'indexes' ? 150 : part === 'foreign-keys' ? 400 : 700);
    if (part === 'triggers') {
      const { db, demo } = session(sessionId);
      const provider = demo.connection.provider;
      const disabled = disabledTriggers.get(demo.connection.id);
      const rows =
        db.exec(
          `SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND lower(tbl_name) = lower(?) ORDER BY name`,
          [table],
        )[0]?.values ?? [];
      // Script SQLite tel quel, ou code PL/SQL de la démonstration.
      const extra = demo.extra
        .filter((o) => o.kind === 'trigger' && o.parent === table)
        .map((o) => [o.name, o.source.replace(/\s*\/\s*$/, '')]);
      const triggers = [...rows, ...extra].map(([name, sql]): TriggerInfo => {
        const { timing, events } = triggerHeader(String(sql));
        return {
          name: upper(provider, String(name)),
          timing: timing ?? 'before',
          events,
          forEachRow: provider !== 'sql-server',
          enabled: !disabled?.has(String(name).toLowerCase()),
          definition: `${String(sql).trim().replace(/;$/, '')};\n`,
        };
      });
      return { indexes: [], foreignKeys: [], checks: [], triggers };
    }
    const design = await demoBackend.tableDesign(sessionId, schema, table);
    return {
      indexes: part === 'indexes' ? design.indexes : [],
      foreignKeys: part === 'foreign-keys' ? design.foreignKeys : [],
      checks: part === 'checks' ? design.checks : [],
    };
  },
  async tableDesign(sessionId, _schema, table) {
    const { db, demo } = session(sessionId);
    await latency(20);
    const provider = demo.connection.provider;
    const name = table.toLowerCase();
    const rows = (sql: string) => db.exec(sql)[0]?.values ?? [];
    const design: TableDesign = { indexes: [], foreignKeys: [], checks: [] };
    for (const [, index, unique, origin] of rows(`PRAGMA index_list("${name}")`).reverse()) {
      if (origin === 'pk') continue;
      design.indexes.push({
        name: upper(provider, String(index)),
        columns: rows(`PRAGMA index_info("${String(index)}")`).map((c) =>
          upper(provider, String(c[2])),
        ),
        unique: unique === 1,
        constraint: origin === 'u',
      });
    }
    // SQLite donne les clés de la dernière à la première, colonnes dans l'ordre.
    const keys = rows(`PRAGMA foreign_key_list("${name}")`).sort(
      (a, b) => Number(a[0]) - Number(b[0]) || Number(a[1]) - Number(b[1]),
    );
    for (const [, seq, target, from, to, onUpdate, onDelete] of keys) {
      const keyName = upper(provider, `fk_${name}_${String(target)}`);
      const last = design.foreignKeys.at(-1);
      if (seq !== 0 && last) {
        last.columns.push(upper(provider, String(from)));
        last.refColumns.push(upper(provider, String(to ?? 'id')));
        continue;
      }
      design.foreignKeys.push({
        name: keyName,
        columns: [upper(provider, String(from))],
        refSchema: demo.schema,
        refTable: upper(provider, String(target)),
        refColumns: [upper(provider, String(to ?? 'id'))],
        onDelete: ACTIONS[String(onDelete)] ?? 'no-action',
        onUpdate: ACTIONS[String(onUpdate)] ?? 'no-action',
      });
    }
    const ddl = rows(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = '${name}'`);
    design.checks = parseChecks(name, String(ddl[0]?.[0] ?? '')).map((c) => ({
      ...c,
      name: upper(provider, c.name),
    }));
    for (const k of addedKeys.get(demo.connection.id) ?? [])
      if (k.table.toLowerCase() === name)
        design.foreignKeys.push({ ...k, onDelete: 'no-action', onUpdate: 'no-action' });
    design.foreignKeys = design.foreignKeys.filter((k) =>
      kept(demo.connection.id)({ table: name, name: k.name }),
    );
    return design;
  },
  async routineColumns(sessionId, object) {
    const { demo } = session(sessionId);
    await latency(20);
    return demo.extra.find((o) => o.name === object.name && o.kind === object.kind)?.columns ?? [];
  },
  async parameters(sessionId, object) {
    const { demo } = session(sessionId);
    await latency(20);
    const extra = demo.extra.find((o) => o.name === object.name && o.kind === object.kind);
    if (!extra?.params) throw engineError('unsupported', undefined, object.name);
    return extra.params;
  },
  async compareSnapshot(sessionId, schema, options, opId, onStep) {
    const { demo } = session(sessionId);
    comparing.add(opId);
    try {
      return await demoSnapshot(
        demoBackend,
        sessionId,
        demo.connection.provider,
        schema,
        options,
        () => !comparing.has(opId),
        onStep,
      );
    } catch (error) {
      if ((error as EngineError)?.code === 'cancelled') throw engineError('cancelled');
      throw error;
    } finally {
      comparing.delete(opId);
    }
  },
  async compareData(request, opId, onProgress) {
    if (request.sessionA === request.sessionB)
      throw engineError('unsupported', undefined, request.sessionB);
    const started = performance.now();
    comparing.add(opId);
    try {
      // Toutes les lignes de chaque côté (bases de démonstration : quelques milliers).
      const read = async (sessionId: string, sql: string) => {
        const outcome = await demoBackend.execute(sessionId, sql, Number.MAX_SAFE_INTEGER);
        const rest = outcome.resultId
          ? await demoBackend.resultPage(
              outcome.resultId,
              outcome.firstRows.length,
              outcome.rowCount,
            )
          : [];
        if (outcome.resultId) await demoBackend.releaseResult(outcome.resultId);
        return { columns: outcome.columns, rows: [...outcome.firstRows, ...rest] };
      };
      const a = await read(request.sessionA, request.sqlA);
      onProgress({ rowsA: a.rows.length, rowsB: 0 });
      const b = await read(request.sessionB, request.sqlB);
      onProgress({ rowsA: a.rows.length, rowsB: b.rows.length });
      if (!comparing.has(opId)) throw engineError('cancelled');
      const diff = matchRows(
        a.columns,
        a.rows,
        b.columns,
        b.rows,
        request.keyColumns,
        request.maxDifferences,
      );
      return { ...diff, elapsed: Math.round(performance.now() - started) };
    } finally {
      comparing.delete(opId);
    }
  },
  async compareCancel(opId) {
    comparing.delete(opId);
  },
  // Activité : sessions simulées (une requête longue en bloque deux autres).
  async dependenciesPart(sessionId, object, direction) {
    const all = await demoBackend.dependencies(sessionId, object);
    // Comme un serveur : « Employé par » (tout le schéma à parcourir) arrive après.
    if (direction === 'used-by') await latency(250);
    return direction === 'uses' ? { uses: all.uses, usedBy: [] } : { uses: [], usedBy: all.usedBy };
  },
  async dependencies(sessionId, object) {
    // Relevé par le texte, comme le moteur pour SQLite (`by_text`).
    await latency(40);
    return textDependencies(object, {
      relations: (schema) => demoBackend.relations(sessionId, schema),
      objects: (schema, kind) => demoBackend.objects(sessionId, schema, kind),
      source: (o) => demoBackend.objectSource(sessionId, o),
    });
  },
  async invalidObjects(sessionId, schema) {
    const { demo } = session(sessionId);
    await latency(60);
    if (demo.connection.provider !== 'oracle')
      throw engineError('unsupported', undefined, 'invalid-objects');
    return demoInvalid(demo).filter((o) => o.object.schema === schema);
  },
  async recompile(sessionId, schema, name, objectType) {
    const { demo } = session(sessionId);
    await latency(300);
    // La spécification se recompile ; le corps garde son erreur (table absente de la démo).
    staleOf(demo.connection.id).delete(`${name}|${objectType}`);
    const found = demoInvalid(demo).find(
      (o) => o.object.schema === schema && o.object.name === name && o.objectType === objectType,
    );
    return { valid: !found, errors: found?.errors ?? [] };
  },
  async activity(sessionId) {
    const { demo } = session(sessionId);
    await latency(80);
    if (demo.connection.provider === 'sqlite') throw engineError('unsupported', 'activity');
    const now = Date.now();
    const db = demo.connection.database || demo.schema;
    const sessions = demoActivity
      .filter((s) => !endedSessions.has(s.id))
      .map((s) => ({
        ...s,
        database: db,
        elapsedMs: s.elapsedMs === null ? null : s.elapsedMs + (now - demoStarted),
        blockedBy: s.blockedBy.filter((b) => !endedSessions.has(b)),
        active: s.active || s.blockedBy.some((b) => !endedSessions.has(b)),
      }));
    return {
      sessions: [...sessions, ...demoPassingSessions(demo.connection.provider, now)],
      limited: false,
    };
  },
  async endSession(_sessionId, killId) {
    await latency(120);
    const target = demoActivity.find((s) => s.killId === killId);
    if (target) endedSessions.add(target.id);
  },
  // Import de données : fichier choisi dans le navigateur, CSV seulement (pas de classeur).
  pickDataFile: (title) =>
    new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.csv,.tsv,.txt';
      input.title = title;
      input.onchange = () => {
        const file = input.files?.[0];
        if (!file) return resolve(null);
        const path = `demo:${file.name}`;
        dataFiles.set(path, file);
        resolve(path);
      };
      input.oncancel = () => resolve(null);
      input.click();
    }),
  pickOpenDataFiles: (title) =>
    new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.multiple = true;
      input.accept = DATA_FILE_EXTENSIONS.map((e) => `.${e}`).join(',');
      input.title = title;
      input.onchange = () =>
        resolve(
          [...(input.files ?? [])].map((file) => {
            const path = `demo/${file.name}`;
            dataFiles.set(path, file);
            void keepDataFile(path, file);
            return path;
          }),
        );
      input.oncancel = () => resolve([]);
      input.click();
    }),
  async attachDataFile(sessionId, path) {
    const { db } = session(sessionId);
    await latency(80);
    const kind = dataFileKind(path);
    if (!kind) throw engineError('unsupported', undefined, path);
    // Démonstration : ni Parquet ni classeur (DuckDB et calamine du moteur seulement).
    if (kind === 'parquet' || kind === 'workbook' || /\.gz$/i.test(path))
      throw engineError('unsupported', undefined, path);
    const file = dataFiles.get(path) ?? keptDataFile(path);
    if (!file) throw engineError('fileNotFound', undefined, path);
    dataFiles.set(path, file);
    try {
      if (kind === 'json') {
        const { columns, rows } = jsonRecords(await file.text());
        return attachRecords(db, path, columns, rows);
      }
      const { columns, rows } = await readDataFile({ path, header: true });
      return attachRecords(db, path, columns, rows);
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error) throw error;
      throw engineError('sql', error instanceof Error ? error.message : String(error));
    }
  },
  // Démonstration : pas d'ATTACH (sql.js n'atteint pas les autres bases), entrée cachée.
  async attachConnection() {
    throw engineError('unsupported', undefined, 'attach');
  },
  async detachDatabase() {
    throw engineError('unsupported', undefined, 'attach');
  },
  async previewDataFile(options) {
    const { columns, rows, delimiter } = await readDataFile(options);
    return {
      sheets: [],
      sheet: null,
      delimiter,
      encoding: 'utf-8',
      columns,
      rows: rows.slice(0, 50),
      total: rows.length,
    };
  },
  async importData(request, opId, onProgress) {
    const { rows } = await readDataFile(request.read);
    importing.add(opId);
    const names = request.columns.map((c) => c.name).join(', ');
    const value = (cell: string | null | undefined, kind: string) => {
      if (cell === null || cell === undefined || (cell === '' && request.emptyAsNull))
        return 'NULL';
      const number = cell.replace(/[\s\u00a0]/g, '').replace(',', '.');
      if (kind === 'number' && /^[-+]?\d*\.?\d+$/.test(number)) return number;
      return `'${cell.replace(/'/g, "''")}'`;
    };
    try {
      await demoBackend.execute(request.sessionId, 'BEGIN', 1);
      if (request.truncate)
        await demoBackend.execute(request.sessionId, `DELETE FROM ${request.table}`, 1);
      let done = 0;
      for (let i = 0; i < rows.length; i += 200) {
        if (!importing.has(opId)) throw engineError('cancelled');
        const batch = rows
          .slice(i, i + 200)
          .map((row) => `(${request.columns.map((c) => value(row[c.source], c.kind)).join(', ')})`);
        await demoBackend.execute(
          request.sessionId,
          `INSERT INTO ${request.table} (${names}) VALUES ${batch.join(', ')}`,
          1,
        );
        done += batch.length;
        onProgress(done);
      }
      await demoBackend.execute(request.sessionId, 'COMMIT', 1);
      return { rows: done };
    } catch (error) {
      await demoBackend.execute(request.sessionId, 'ROLLBACK', 1).catch(() => undefined);
      throw error;
    } finally {
      importing.delete(opId);
    }
  },
  async importCancel(opId) {
    importing.delete(opId);
  },
  async copyTable(request, opId, onProgress) {
    const source = session(request.sourceSession);
    const target = session(request.targetSession);
    if (target.demo.connection.readOnly) throw engineError('copyReadOnly');
    const outcome = await demoBackend.execute(
      request.sourceSession,
      request.query,
      Number.MAX_SAFE_INTEGER,
    );
    const read = outcome.resultId ? results.get(outcome.resultId) : undefined;
    if (!read) throw engineError('export', 'no result set');
    if (outcome.resultId) results.delete(outcome.resultId);
    // Valeurs d'origine (octets des BLOB), sauf dans les colonnes masquées.
    const raw = source.db.exec(toSqlite(request.query))[0]?.values;
    const { columns } = request;
    const rows = read.rows.map((row, i) =>
      columns.map((c) => {
        const meta = read.columns[c.source];
        if (!meta.masked) return raw?.[i]?.[c.source] ?? row[c.source];
        return c.kind === 'text' ? row[c.source] : null;
      }),
    );
    const names = columns.map((c) => c.name).join(', ');
    const insert = toSqlite(
      `INSERT INTO ${request.table} (${names}) VALUES (${columns.map(() => '?').join(', ')})`,
    );
    const run = (db: Database, statements: string[]) => {
      for (const sql of statements) {
        const text = copyDdl(toSqlite(sql));
        // Clés étrangères ajoutées après coup, commentaires, séquences : sans équivalent ici.
        if (/^\s*CREATE\b/i.test(text)) db.exec(text);
      }
    };
    const write = (db: Database, from: number, to: number) => {
      const statement = db.prepare(insert);
      try {
        for (const row of rows.slice(from, to)) statement.run(row as never);
      } finally {
        statement.free();
      }
    };
    importing.add(opId);
    const { db } = target;
    try {
      db.exec('BEGIN');
      run(db, request.prepare);
      if (request.emptyFirst) db.exec(toSqlite(`DELETE FROM ${request.table}`));
      for (let i = 0; i < rows.length; i += 200) {
        if (!importing.has(opId)) throw engineError('cancelled');
        write(db, i, i + 200);
        onProgress(Math.min(rows.length, i + 200));
        await latency(40);
      }
      run(db, request.finish);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error instanceof Error ? engineError('sql', error.message) : error;
    } finally {
      importing.delete(opId);
    }
    const replay = (other: Database) => {
      other.exec('SAVEPOINT copie');
      try {
        run(other, request.prepare);
        if (request.emptyFirst) other.exec(toSqlite(`DELETE FROM ${request.table}`));
        write(other, 0, rows.length);
        run(other, request.finish);
      } catch {
        // Table déjà changée dans cette session : elle garde son état.
        other.exec('ROLLBACK TO copie');
      }
      other.exec('RELEASE copie');
    };
    rememberCopy(target.demo.connection.id, replay);
    for (const other of sessions.values())
      if (other !== target && other.demo.connection.id === target.demo.connection.id)
        replay(other.db);
    return {
      rows: rows.length,
      masked: columns.map((c) => read.columns[c.source]).flatMap((c) => (c.masked ? [c.name] : [])),
    };
  },
  async copyCancel(opId) {
    importing.delete(opId);
  },
  async subsetCollect(request, opId, onProgress) {
    const { db, demo } = session(request.sessionId);
    importing.add(opId);
    try {
      await latency(120);
      const { subset, found } = collectDemo(
        request,
        (sql) => {
          try {
            return (db.exec(toSqlite(sql))[0]?.values ?? []) as Row[];
          } catch (error) {
            throw engineError('sql', (error as Error).message);
          }
        },
        demo.connection.masking,
      );
      // Avancement simulé, pour voir la recherche comme sur un vrai serveur.
      const total = found.rows.reduce((a, b) => a + b, 0);
      for (const share of [0.3, 0.7, 1]) {
        if (!importing.has(opId)) throw engineError('cancelled');
        onProgress(Math.round(total * share));
        await latency(90);
      }
      const id = `subset-${++counter}`;
      subsets.set(id, subset);
      return { id, ...found };
    } finally {
      importing.delete(opId);
    }
  },
  async subsetWrite(request, opId, onProgress) {
    const subset = subsets.get(request.subset);
    if (!subset) throw engineError('sessionNotFound');
    const rows = anonymizedRows(subset, request.tables);
    const source = session(subset.request.sessionId);
    const written = rows.map((r) => r.length);
    const skipped = rows.map(() => 0);
    importing.add(opId);
    const pace = async (done: number) => {
      onProgress(done);
      await latency(60);
      if (!importing.has(opId)) throw engineError('cancelled');
    };
    try {
      if (!request.targetSession) {
        let done = 0;
        for (const count of written) await pace((done += count));
        const text = subsetScript(source.demo.connection.provider, subset, request, rows);
        const link = document.createElement('a');
        link.href = URL.createObjectURL(
          new Blob([text], { type: 'application/sql;charset=utf-8' }),
        );
        link.download = request.path ?? 'subset.sql';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        return { rows: written, skipped, protected: [] };
      }
      const target = session(request.targetSession);
      if (target.demo.connection.readOnly) throw engineError('copyReadOnly');
      const write = (db: Database, at: number) => {
        const table = request.tables[at];
        const key = subset.request.tables[table.index].key;
        const own = table.columns.filter((c) => key.includes(c.source));
        const exists = db.prepare(
          toSqlite(
            `SELECT 1 FROM ${table.table} WHERE ${own.map((c) => `${c.name} = ?`).join(' AND ')}`,
          ),
        );
        const insert = db.prepare(
          toSqlite(
            `INSERT INTO ${table.table} (${table.columns.map((c) => c.name).join(', ')}) VALUES (${table.columns.map(() => '?').join(', ')})`,
          ),
        );
        let count = 0;
        try {
          for (const row of rows[at]) {
            if (request.skipExisting) {
              const found = exists.getAsObject(own.map((c) => row[c.source]) as never);
              if (Object.values(found).some((v) => v !== undefined && v !== null)) continue;
            }
            insert.run(table.columns.map((c) => row[c.source]) as never);
            count++;
          }
        } finally {
          exists.free();
          insert.free();
        }
        return count;
      };
      const prepare = (db: Database) => {
        for (const sql of request.tables.flatMap((t) => t.prepare)) {
          const text = copyDdl(toSqlite(sql));
          if (/^\s*CREATE\b/i.test(text)) db.exec(text);
        }
      };
      const { db } = target;
      try {
        db.exec('BEGIN');
        prepare(db);
        let done = 0;
        for (let i = 0; i < request.tables.length; i++) {
          written[i] = write(db, i);
          skipped[i] = rows[i].length - written[i];
          await pace((done += rows[i].length));
        }
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error instanceof Error ? engineError('sql', error.message) : error;
      }
      const replay = (other: Database) => {
        other.exec('SAVEPOINT extrait');
        try {
          prepare(other);
          request.tables.forEach((_, i) => write(other, i));
        } catch {
          other.exec('ROLLBACK TO extrait');
        }
        other.exec('RELEASE extrait');
      };
      rememberCopy(target.demo.connection.id, replay);
      for (const other of sessions.values())
        if (other !== target && other.demo.connection.id === target.demo.connection.id)
          replay(other.db);
      return { rows: written, skipped, protected: [] };
    } finally {
      importing.delete(opId);
    }
  },
  async subsetForget(id) {
    subsets.delete(id);
  },
  async listen(request, opId, onNotification) {
    const { demo } = session(request.sessionId);
    await latency(120);
    return demoListen(demo.connection.id, demo.connection.provider, request, opId, onNotification);
  },
  async listenStop(opId) {
    demoListenStop(opId);
  },
  async notifySend(message) {
    const { demo } = session(message.sessionId);
    await latency(60);
    demoNotify(demo.connection.id, demo.connection.provider, message);
  },
  ...demoAi,
  ...demoTerminal,
};

// SQL*Plus connecté de la démo : connexions de la démo (refus et compte comme le moteur).
setDemoConnectionLookup(async (id) =>
  (await demoBackend.listConnections()).find((c) => c.id === id),
);
