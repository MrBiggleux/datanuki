import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import type { EngineError } from '../../i18n/errors';
import type {
  BindOutcome,
  BindVariable,
  ColumnInfo,
  CellValue,
  ColumnMeta,
  ConnectionConfig,
  DbObject,
  ExecOutcome,
  ObjectKind,
  Provider,
  Row,
  SavedConnection,
  SavedWorksheet,
  Diagram,
  Relation,
  ReferentialAction,
  SqlFile,
  TableDesign,
  SchemaInfo,
  ValueKind,
} from '../types';
import { DEMO_DATABASES, type DemoDatabase } from './demoData';
import { demoPlan, type QueryPlanRow } from './demoPlan';
import { procedureCall, registerFunctions, substitute, withFunctionCalls } from './demoRoutines';
import type { Backend } from './index';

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
const results = new Map<string, { columns: ColumnMeta[]; rows: Row[] }>();
let counter = 0;

const engineError = (code: string, detail?: string, subject?: string): EngineError => ({
  code,
  detail,
  subject,
});

/** Petite latence, pour voir les indicateurs de chargement comme avec un vrai serveur. */
const latency = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms + Math.random() * ms));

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
    let truncated = false;
    while (stmt.step()) {
      if (rows.length >= maxRows) {
        truncated = true;
        break;
      }
      rows.push(stmt.get() as Row);
    }
    const columns: ColumnMeta[] = names.map((name, i) => {
      const kind = kindOf(rows.slice(0, 50).map((r) => r[i]));
      return { name: upper(provider, name), typeName: typeName(kind, provider), kind };
    });
    const resultId = `r${++counter}`;
    results.set(resultId, { columns, rows });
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

function toSqlite(sql: string): string {
  return (
    sql
      .replace(
        /\bselect\s+top\s+(\d+)\s+([\s\S]*)$/i,
        (_, n: string, rest: string) => `SELECT ${rest.replace(/;\s*$/, '')} LIMIT ${n}`,
      )
      .replace(/\bfetch\s+first\s+(\d+)\s+rows?\s+only\b/gi, 'LIMIT $1')
      .replace(/\b(sysdate|getdate\(\)|now\(\)|current_timestamp)\b/gi, "datetime('now')")
      // Littéraux DATE '…' et TIMESTAMP '…' (Oracle, PostgreSQL) : chaînes pour SQLite.
      .replace(/\b(?:date|timestamp)\s+('(?:[^']|'')*')/gi, '$1')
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

function kindOf(values: CellValue[]): ValueKind {
  const sample = values.find((v) => v !== null);
  if (typeof sample === 'number') return 'number';
  if (typeof sample === 'string') {
    if (DATE.test(sample)) return 'date';
    if (/^[[{]/.test(sample)) return 'json';
  }
  return 'text';
}

function typeName(kind: ValueKind, provider: string): string {
  const names: Record<string, Partial<Record<ValueKind, string>>> = {
    oracle: { number: 'NUMBER', text: 'VARCHAR2', date: 'DATE', json: 'CLOB' },
    postgres: { number: 'numeric', text: 'text', date: 'timestamp', json: 'jsonb' },
    'sql-server': { number: 'decimal', text: 'nvarchar', date: 'datetime2', json: 'nvarchar' },
    mysql: { number: 'decimal', text: 'varchar', date: 'datetime', json: 'json' },
    mariadb: { number: 'decimal', text: 'varchar', date: 'datetime', json: 'longtext' },
    duckdb: { number: 'DECIMAL', text: 'VARCHAR', date: 'TIMESTAMP', json: 'JSON' },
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

const isSqlName = (name: string) => /\.(sql|pls|pks|pkb|prc|fnc|trg|ddl)$/i.test(name);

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
      input.accept = filter.extensions.map((e) => `.${e}`).join(',');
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
  onSqlFilesDropped(callback, onHover) {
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
      const files = [...(e.dataTransfer?.files ?? [])].filter((f) => isSqlName(f.name));
      if (!files.length) return;
      e.preventDefault();
      void Promise.all(files.map(sqlFile)).then(callback);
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
  // Démonstration : les fichiers « écrits » dans le dossier sont téléchargés un à un.
  async pickDirectory() {
    return 'datanuki';
  },
  async pickSavePath(_title, defaultName) {
    return defaultName;
  },

  async listConnections() {
    await latency(20);
    return [...DEMO_DATABASES.map((d) => d.connection), ...userConnections()];
  },
  async saveConnection(config, password) {
    const demo = DEMO_DATABASES.find((d) => d.connection.id === config.id);
    if (demo) {
      Object.assign(demo.connection, config);
      return demo.connection;
    }
    const list = userConnections();
    const saved: SavedConnection = {
      ...config,
      id: config.id || `user-${Date.now().toString(36)}`,
      hasPassword:
        password === undefined ? !!list.find((c) => c.id === config.id)?.hasPassword : !!password,
    };
    const index = list.findIndex((c) => c.id === saved.id);
    if (index >= 0) list[index] = saved;
    else list.push(saved);
    saveUserConnections(list);
    return saved;
  },
  async deleteConnection(id) {
    saveUserConnections(userConnections().filter((c) => c.id !== id));
    storeWorksheets(worksheets().filter((w) => w.connectionId !== id));
    storeDiagrams(diagrams().filter((d) => d.connectionId !== id));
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
  async deleteWorksheet(id) {
    storeWorksheets(worksheets().filter((w) => w.id !== id));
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
  async testConnection(config: ConnectionConfig) {
    await latency(300);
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

  async openSession(connectionId) {
    const demo = DEMO_DATABASES.find((d) => d.connection.id === connectionId);
    if (!demo) {
      await latency(400);
      throw engineError(
        'unreachable',
        'Démonstration : seules les connexions fournies sont joignables.',
      );
    }
    await latency(150);
    const db = await createDatabase(demo);
    const sessionId = `s${++counter}`;
    sessions.set(sessionId, { demo, db, manual: false, open: false });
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

  async execute(sessionId, statement, maxRows, binds) {
    const current = session(sessionId);
    const { demo, db } = current;
    const started = performance.now();
    await latency(40);
    const provider = demo.connection.provider;
    // Variables de liaison (Oracle) : bloc PL/SQL émulé, sinon valeurs écrites dans la requête.
    let sql = statement;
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
        last = runQuery(db, provider, text, maxRows, started);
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
    // Création d'un objet PL/SQL : acceptée sans effet (SQLite ne compile pas le PL/SQL).
    const plsqlUnit =
      provider === 'oracle' &&
      /^\s*create\s+(or\s+replace\s+)?((non)?editionable\s+)?(procedure|function|package|trigger|type)\b/i.test(
        sql,
      );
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
    return runQuery(
      db,
      provider,
      toSqlite(withFunctionCalls(sql, demo.extra).trim().replace(/;\s*$/, '')),
      maxRows,
      started,
    );
  },
  async resultPage(resultId, offset, limit) {
    const result = results.get(resultId);
    if (!result) throw engineError('resultNotFound', undefined, resultId);
    return result.rows.slice(offset, offset + limit);
  },
  async releaseResult(resultId) {
    results.delete(resultId);
  },
  async cancel() {
    throw engineError('cancelUnsupported');
  },
  async setAutoCommit(sessionId, on) {
    session(sessionId).manual = !on;
  },
  async inTransaction(sessionId) {
    return session(sessionId).open;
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
    // Démonstration : le fichier est téléchargé par le navigateur (CSV ; Excel lit ce format).
    const delimiter = options.delimiter || ';';
    const escape = (value: CellValue) => {
      if (value === null) return '';
      const text = String(value);
      return /["\n\r]/.test(text) || text.includes(delimiter)
        ? `"${text.replace(/"/g, '""')}"`
        : text;
    };
    const lines = [
      ...(options.header ? [result.columns.map((c) => escape(c.name)).join(delimiter)] : []),
      ...result.rows.map((row) => row.map(escape).join(delimiter)),
    ];
    const blob = new Blob(['﻿', lines.join('\n'), '\n'], { type: 'text/csv;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = path.replace(/\.xlsx$/, '.csv');
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    return result.rows.length;
  },

  async schemas(sessionId) {
    const { demo } = session(sessionId);
    await latency(30);
    const list: SchemaInfo[] = [
      { name: demo.schema, isDefault: true, isSystem: false },
      ...demo.otherSchemas.map((s) => ({ ...s, isDefault: false })),
    ];
    return list.sort((a, b) => a.name.localeCompare(b.name));
  },
  async objects(sessionId, schema, kind) {
    const { demo, db } = session(sessionId);
    await latency(30);
    if (schema !== demo.schema) return [];
    const provider = demo.connection.provider;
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
        }))
      : [];
    const extra = demo.extra
      .filter((o) => o.kind === kind)
      .map(({ source: _source, ...object }) => object);
    return [...objects, ...extra];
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
      columns: withRowid(
        (db.exec(`PRAGMA table_info("${name}")`)[0]?.values ?? []).map((r) => ({
          name: upper(provider, String(r[1])),
          dataType: String(r[2]) || 'any',
          nullable: r[3] === 0,
          primaryKey: Number(r[5]) > 0,
          default: r[4] === null ? null : String(r[4]),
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
        return {
          schema,
          name: upper(provider, pk ? `${name}_pkey` : index),
          kind: pk ? ('primary-key' as const) : ('index' as const),
          parent: table,
          detail: `${r[2] === 1 && !pk ? 'UNIQUE ' : ''}(${cols.join(', ')})`,
        };
      });
    }
    if (kind === 'foreign-key') {
      const list = db.exec(`PRAGMA foreign_key_list("${name}")`)[0]?.values ?? [];
      return list.map((r) => ({
        schema,
        name: upper(provider, `fk_${name}_${String(r[2])}`),
        kind,
        parent: table,
        detail: `${upper(provider, String(r[3]))} → ${upper(provider, String(r[2]))}(${upper(provider, String(r[4] ?? ''))})`,
      }));
    }
    if (kind === 'trigger') {
      return sqliteObjects(db, 'trigger')
        .filter((t) => t.table === name)
        .map((t) => ({ schema, name: upper(provider, t.name), kind, parent: table }));
    }
    return [];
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
  async objectSource(sessionId, object) {
    const { db, demo } = session(sessionId);
    await latency(40);
    const extra = demo.extra.find((o) => o.name === object.name && o.kind === object.kind);
    if (extra) return extra.source;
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
};
