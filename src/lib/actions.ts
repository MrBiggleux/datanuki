// Actions des feuilles : exécution (instruction, script), annulation, plan d'exécution,
// export, ouverture du code d'un objet. Elles mettent à jour les stores (résultats, console,
// historique) et signalent les erreurs.

import { t } from '../i18n';
import { isEngineError } from '../i18n/errors';
import { connectionById } from '../store/connections';
import { useHistory, type HistoryEntry } from '../store/history';
import { editKey, useGridEdits } from '../store/gridEdits';
import { useLayout } from '../store/layout';
import { carryGridState } from '../store/gridStates';
import {
  keptRuns,
  MAX_PLANS,
  nextId,
  replacedRuns,
  resultsOf,
  sameQuery,
  useResults,
  type ConsoleLine,
  type PlanRecord,
  type Run,
} from '../store/results';
import { sessionOf, setLost, sheetTitle, useSessions } from '../store/sessions';
import { useSettings } from '../store/settings';
import { useCompile } from '../store/compile';
import { tabById, useTabs, type Sheet, type SheetSource } from '../store/tabs';
import { treeOf, useTree } from '../store/tree';
import { askParameters, askText, confirm } from '../store/ui';
import { errorText, notify, record } from '../store/toasts';
import { backend } from './backend';
import { withConstants } from './constantActions';
import { useConstants } from '../store/constants';
import { afterCompile } from './compileActions';
import { afterDdl } from './ddlRefresh';
import { digest } from './gridLayout';
import { changeCount } from './gridEdit';
import { mayCloseRuns, mayDropEdits } from './pendingEdits';
import { formatDuration } from './format';
import { shortcutText } from './shortcuts';
import { EditorView } from '@codemirror/view';
import { normalizeLineEndings } from './lineEndings';
import { documentQuery } from './documentQuery';
import { editorOf } from './editors';
import { qualifiedName, quoteIdent, selectTop } from './sql/ident';
import { splitStatements } from './sql/split';
import {
  describedObject,
  describeSql,
  resolveSql,
  targetText,
  type DescribeTarget,
} from './sql/describe';
import { unwrapPlsql } from './sql/unwrap';
import {
  columnFormat,
  formatTable,
  newTextSettings,
  type ColumnFormat,
  type SpoolState,
  type TextSettings,
} from './sql/spool';
import {
  compiledObject,
  directoryOf,
  parseSqlPlus,
  resolveScript,
  SHOW_SETTINGS,
  type CompiledObject,
  type ShowSetting,
} from './sql/sqlplus';
import { newSubstitutions, substitute, type Substitutions } from './sql/substitution';
import { applyParams, findParams, paramLiteral, paramNames } from './sql/params';
import { PROVIDER_DIALECTS } from './sql/dialect';
import { allowStatements } from './safeguards';
import { refreshTransaction, setAutoCommit } from './transactions';
import type { BindVariable, DbObject, ExecOutcome, Provider, SourcePart } from './types';

/** Lignes lues par appel quand la suite d'un résultat est chargée en arrière-plan. */
const PAGE = 2000;

/**
 * Lignes lues au plus par « Toutes les lignes » : sans limite (le moteur compare le nombre de
 * lignes lues à ce maximum, qui reste un entier exact en JavaScript).
 */
export const ALL_ROWS = Number.MAX_SAFE_INTEGER;

/** Résultats des onglets fermés : libérés dans le moteur. */
function release(runs: Run[]) {
  for (const run of runs) {
    const id = run.outcome?.resultId;
    if (id) void backend.releaseResult(id).catch(() => undefined);
  }
}

/**
 * Ajoute l'onglet de résultats d'une instruction (la même requête reprend le sien, voir
 * `withRun`, avec son tri et ses filtres) ; les onglets remplacés sont libérés.
 */
function addRun(sheetId: string, run: Run) {
  const removed = useResults.getState().addRun(sheetId, run);
  const replaced = removed.find((r) => sameQuery(r, run));
  if (replaced) carryGridState(editKey(sheetId, replaced.id), editKey(sheetId, run.id));
  release(removed);
}

/**
 * Simple lecture, qu'on peut exécuter de nouveau pour lire toutes ses lignes (SELECT, WITH
 * sans modification, VALUES, TABLE, SHOW, PRAGMA).
 */
export function isQuery(sql: string) {
  const text = sql.replace(/^(?:\s+|--[^\n]*|\/\*[\s\S]*?\*\/|\()*/, '');
  const first = /^[a-z]+/i.exec(text)?.[0].toLowerCase();
  if (first === 'with') return !/\b(insert|update|delete|merge)\b/i.test(text);
  return ['select', 'values', 'table', 'show', 'pragma'].includes(first ?? '');
}

const isCancelled = (error: unknown) => isEngineError(error) && error.code === 'cancelled';

/** Lectures en cours (`loadRemaining`), par résultat. */
const loading = new Map<string, Promise<void>>();

/**
 * Lit les lignes d'un résultat après les `from` premières, page par page, sans bloquer
 * l'affichage ; à la suite d'une lecture du même résultat encore en cours.
 */
function loadRemaining(sheetId: string, run: Run, from = run.outcome?.firstRows.length ?? 0) {
  const outcome = run.outcome;
  const resultId = outcome?.resultId;
  if (!outcome || !resultId) return Promise.resolve();
  const read = async () => {
    let offset = from;
    while (offset < outcome.rowCount) {
      const rows = await backend.resultPage(resultId, offset, PAGE).catch(() => null);
      // Résultat libéré entre-temps (nouvelle exécution) : on s'arrête.
      if (!rows || rows.length === 0) return;
      useResults.getState().appendRows(sheetId, run.id, rows);
      offset += rows.length;
    }
  };
  const done = (loading.get(resultId) ?? Promise.resolve()).then(read).finally(() => {
    if (loading.get(resultId) === done) loading.delete(resultId);
  });
  loading.set(resultId, done);
  return done;
}

/** Instruction tronquée pour le détail d'une notification. */
const clip = (sql: string) => {
  const text = sql.trim();
  return text.length > 2000 ? `${text.slice(0, 2000)}…` : text;
};

/** Variables de substitution (SQL*Plus) par session. */
const substitutions = new Map<string, Substitutions>();

function substitutionsOf(sessionId: string) {
  let state = substitutions.get(sessionId);
  if (!state) substitutions.set(sessionId, (state = newSubstitutions()));
  return state;
}

/** Variable de liaison (VARIABLE) et, pour un REFCURSOR ouvert, son résultat en attente de PRINT. */
interface Binding extends BindVariable {
  cursor?: ExecOutcome;
}

/** Variables de liaison (SQL*Plus) par session, par nom en majuscules. */
const bindings = new Map<string, Map<string, Binding>>();

function bindingsOf(sessionId: string) {
  let state = bindings.get(sessionId);
  if (!state) bindings.set(sessionId, (state = new Map()));
  return state;
}

/** Type d'une variable de liaison, écrit comme dans SQL*Plus (VARCHAR2(30)). */
const bindTypeText = (b: BindVariable) =>
  `${b.kind.replace('-', '_').toUpperCase()}${b.size ? `(${b.size})` : ''}`;

/**
 * Ligne écrite dans la console d'une exécution ; `feedback` : compte rendu (« 3 lignes
 * lues »…) que SET FEEDBACK OFF retire du fichier de SPOOL.
 */
type Log = (line: Omit<ConsoleLine, 'id' | 'at'>, feedback?: boolean) => void;

/** Réglages de la sortie texte (COLUMN, SET LINESIZE…), par session. */
const texts = new Map<string, TextSettings>();

function textOf(sessionId: string) {
  let state = texts.get(sessionId);
  if (!state) texts.set(sessionId, (state = newTextSettings()));
  return state;
}

/** COLUMN nom : ses réglages, écrits comme une commande COLUMN. */
function columnText(name: string, format: ColumnFormat) {
  const quote = (text: string) => `'${text.replace(/'/g, "''")}'`;
  return [
    `COLUMN ${name} ${format.off ? 'OFF' : 'ON'}`,
    format.heading !== undefined && `HEADING ${quote(format.heading)}`,
    format.format && `FORMAT ${format.format}`,
    format.noprint && 'NOPRINT',
    format.null !== undefined && `NULL ${quote(format.null)}`,
    format.newValue && `NEW_VALUE ${format.newValue}`,
    format.truncated && 'TRUNCATED',
  ]
    .filter(Boolean)
    .join(' ');
}

/** Toutes les lignes d'un résultat (le moteur n'en envoie que la première page). */
export async function allRows(outcome: ExecOutcome) {
  let rows = outcome.firstRows;
  while (outcome.resultId && rows.length < outcome.rowCount) {
    const page = await backend.resultPage(outcome.resultId, rows.length, PAGE).catch(() => []);
    if (page.length === 0) break;
    rows = [...rows, ...page];
  }
  return rows;
}

/**
 * COLUMN … NEW_VALUE variable : la variable de substitution reçoit la valeur de la colonne
 * dans la dernière ligne (sans ligne : inchangée).
 */
async function applyNewValues(outcome: ExecOutcome, settings: TextSettings, state: Substitutions) {
  const targets = outcome.columns
    .map((column, i) => ({ i, variable: columnFormat(settings, column.name)?.newValue }))
    .filter((x): x is { i: number; variable: string } => Boolean(x.variable));
  if (targets.length === 0) return;
  // Aucune ligne : comme SQL*Plus, la variable garde sa valeur, et devient définie (vide) si
  // elle ne l'était pas. Les scripts s'en servent pour qu'un argument absent (`&1`) ne soit
  // pas demandé : `COLUMN 1 NEW_VALUE 1` puis `SELECT NULL "1" FROM dual WHERE 1 = 0`
  // (installation d'utPLSQL).
  if (outcome.rowCount === 0) {
    for (const { variable } of targets) {
      const name = variable.toUpperCase();
      if (!state.values.has(name)) state.values.set(name, '');
    }
    return;
  }
  const last =
    outcome.rowCount <= outcome.firstRows.length || !outcome.resultId
      ? outcome.firstRows.at(-1)
      : (await backend.resultPage(outcome.resultId, outcome.rowCount - 1, 1).catch(() => []))[0];
  if (!last) return;
  for (const { i, variable } of targets)
    state.values.set(variable.toUpperCase(), last[i] === null ? '' : String(last[i]));
}

/** Fichier de SPOOL ouvert, par session. */
const spools = new Map<string, SpoolState>();
/** Dernier objet PL/SQL ou vue créé, par session (SHOW ERRORS sans objet). */
const compiled = new Map<string, CompiledObject>();

/** Écrit le fichier de SPOOL (tout son texte ; le fichier est remplacé). */
async function writeSpool(spool: SpoolState, log: Log) {
  try {
    await backend.writeSqlFile(spool.path, `${spool.lines.join('\n')}\n`, 'utf-8');
  } catch (error) {
    log({
      level: 'error',
      text: t('workspace.console.spoolFailed', { path: spool.path }),
      detail: errorText(error),
    });
  }
}

/** Toutes les lignes d'un résultat, en texte mis en forme (SPOOL). */
async function resultText(outcome: ExecOutcome, settings: TextSettings) {
  return formatTable(outcome.columns, await allRows(outcome), settings);
}

/** SHOW USER : utilisateur de la session (SELECT USER), sinon celui de la connexion. */
async function currentUser(sessionId: string, connectionId: string) {
  try {
    const outcome = await backend.execute(sessionId, 'SELECT USER FROM dual', 1);
    if (outcome.resultId) void backend.releaseResult(outcome.resultId).catch(() => undefined);
    const user = outcome.firstRows[0]?.[0];
    if (user !== null && user !== undefined) return String(user);
  } catch {
    // Démonstration (SQLite) : pas de USER ; l'identifiant de la connexion en tient lieu.
  }
  return connectionById(connectionId)?.username ?? '';
}

/** SHOW ERRORS : erreurs de compilation d'un objet (ALL_ERRORS), dans la console. */
async function showErrors(sessionId: string, object: CompiledObject, log: Log) {
  const quote = (text: string) => `'${text.replace(/'/g, "''")}'`;
  const owner = object.owner ? quote(object.owner) : "SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA')";
  const outcome = await backend.execute(
    sessionId,
    `SELECT line, position, text FROM all_errors WHERE owner = ${owner} AND name = ${quote(object.name)} AND type = ${quote(object.type)} ORDER BY sequence`,
    1000,
  );
  if (outcome.resultId) void backend.releaseResult(outcome.resultId).catch(() => undefined);
  const name = `${object.type} ${object.owner ? `${object.owner}.` : ''}${object.name}`;
  if (outcome.firstRows.length === 0) {
    log({ level: 'ok', text: t('workspace.console.noErrors', { name }) });
    return;
  }
  log({
    level: 'error',
    text: t('workspace.console.errorsFor', { name }),
    detail: outcome.firstRows
      .map(([line, position, text]) => `${line}/${position} ${String(text ?? '').trim()}`)
      .join('\n'),
  });
}

/**
 * DESCRIBE : objet trouvé comme SQL*Plus (schéma, synonymes), puis requête qui le décrit ;
 * erreur si l'objet n'existe pas ou n'est pas visible.
 */
async function describeQuery(sessionId: string, target: DescribeTarget, run: string) {
  if (target.dbLink) throw new Error(t('workspace.console.describeLink'));
  const found = await backend.execute(sessionId, resolveSql(target), 1, undefined, run);
  if (found.resultId) void backend.releaseResult(found.resultId).catch(() => undefined);
  const object = describedObject(found.firstRows[0]);
  if (!object)
    throw new Error(t('workspace.console.describeMissing', { name: targetText(target) }));
  return describeSql(object);
}

/** Valeur d'une variable de substitution non définie, demandée comme SQL*Plus. */
const askVariable = (name: string) =>
  askText({
    title: t('workspace.substitution.title'),
    label: t('workspace.substitution.label', { name }),
    value: '',
    confirm: t('common.ok'),
    raw: true,
  });

/** DEFINE : définit une variable, l'affiche (nom seul) ou les liste toutes (sans nom). */
function defineCommand(log: Log, state: Substitutions, name?: string, value?: string) {
  const show = (key: string) =>
    log({ level: 'notice', text: `DEFINE ${key} = "${state.values.get(key)}"` });
  if (name === undefined) {
    if (state.values.size === 0) log({ level: 'info', text: t('workspace.console.noVariables') });
    for (const key of state.values.keys()) show(key);
    return;
  }
  const key = name.toUpperCase();
  if (value !== undefined) state.values.set(key, value);
  else if (state.values.has(key)) show(key);
  else log({ level: 'info', text: t('workspace.console.undefinedVariable', { name }) });
}

/** Scripts appelés imbriqués au plus (comme SQL*Plus). */
const MAX_SCRIPT_DEPTH = 20;

/** Instruction à exécuter : texte, script dont elle vient (chemin) et profondeur d'appel. */
interface Pending {
  sql: string;
  script?: string;
  depth: number;
}

/** Options d'une exécution (`runStatements`). */
export interface RunOptions {
  /** Toutes les lignes des résultats, sans la limite des réglages. */
  all?: boolean;
  /**
   * Variables de substitution définies avant la première instruction (Oracle), comme des
   * DEFINE : un assistant passe ainsi les arguments d'un script sans les écrire dans la feuille.
   */
  defines?: Record<string, string>;
  /**
   * Noms des variables de `defines` secrètes (mots de passe) : leur valeur est masquée dans la
   * console, l'historique et les notifications, et oubliée après l'exécution.
   */
  secrets?: string[];
}

/** Bilan d'une exécution : instructions réussies sur le total, arrêt avant la fin. */
export interface RunSummary {
  ok: number;
  count: number;
  /** Arrêtée (erreur avec WHENEVER SQLERROR EXIT, annulation, EXIT) avant la dernière. */
  stopped: boolean;
}

/** Texte où chaque valeur secrète est remplacée par des étoiles. */
export function maskSecrets(text: string, secrets: readonly string[]): string {
  let masked = text;
  for (const secret of secrets) if (secret) masked = masked.split(secret).join('********');
  return masked;
}

/**
 * Exécute des instructions dans une feuille, l'une après l'autre (`script` : plusieurs
 * instructions, résultats et console). Une seule instruction : son résultat s'affiche.
 * Oracle : les commandes SQL*Plus sont traitées ici (`parseSqlPlus`), un script appelé
 * (@fichier, @@fichier, START) est lu et ses instructions exécutées à la suite.
 */
export async function runStatements(
  tabId: string,
  sheetId: string,
  statements: string[],
  options: RunOptions = {},
): Promise<RunSummary | null> {
  if (statements.length === 0) return null;
  // Exécution déjà en cours sur la feuille : dit plutôt qu'ignoré en silence.
  if (resultsOf(sheetId).running) {
    notify.flash(t('workspace.results.stillRunning', { keys: shortcutText('cancel', t) }));
    return null;
  }
  // Modifications en attente dans la grille d'un résultat que cette exécution remplace.
  if (!(await mayDropEdits(sheetId, replacedRuns(resultsOf(sheetId).runs, statements))))
    return null;
  // Garde-fous de la connexion : lecture seule, instructions risquées en production.
  if (!(await allowStatements(tabId, statements))) {
    useResults.getState().log(sheetId, { level: 'info', text: t('safeguards.cancelled') });
    useLayout.getState().show('console');
    return null;
  }
  try {
    return await executeStatements(tabId, sheetId, statements, options);
  } catch (error) {
    notify.error(t('workspace.console.failed'), error);
    return null;
  } finally {
    // Quoi qu'il arrive (commande SQL*Plus, SPOOL, saisie d'une variable en échec…), la
    // feuille n'est plus « en cours » : sinon plus aucune exécution n'y serait possible.
    if (resultsOf(sheetId).running) useResults.getState().patch(sheetId, { running: false });
  }
}

/**
 * Instruction avec ses paramètres remplacés par leurs valeurs : celles gardées avec la feuille,
 * demandées (puis gardées) si l'une manque ; `null` si l'utilisateur renonce.
 */
async function withParams(
  tabId: string,
  sheetId: string,
  sql: string,
  provider: Provider,
  exclude: Set<string> | undefined,
  log: Log,
): Promise<string | null> {
  const found = findParams(sql, PROVIDER_DIALECTS[provider], exclude);
  if (found.length === 0) return sql;
  const names = paramNames(found);
  const stored = tabById(tabId)?.sheets.find((s) => s.id === sheetId)?.params ?? {};
  let values = stored;
  if (names.some((name) => !stored[name])) {
    const known = Object.fromEntries(names.filter((n) => stored[n]).map((n) => [n, stored[n]]));
    const answer = await askParameters({ tabId, sql, names, values: known });
    if (!answer) return null;
    values = { ...stored, ...answer };
    useTabs.getState().updateSheet(tabId, sheetId, { params: values });
  }
  log({
    level: 'info',
    text: t('workspace.console.params', {
      values: names.map((n) => `${n} = ${paramLiteral(provider, values[n])}`).join(', '),
    }),
  });
  return applyParams(sql, found, values, provider);
}

async function executeStatements(
  tabId: string,
  sheetId: string,
  statements: string[],
  options: RunOptions,
): Promise<RunSummary | null> {
  const tab = tabById(tabId);
  const connectionId = tab?.connectionId;
  const info = await useSessions.getState().ensure(tabId);
  if (!tab || !connectionId || !info) return null;
  // Mode « Toutes les lignes » de la feuille : vaut pour toutes ses exécutions.
  const allRows = options.all || !!tab.sheets.find((s) => s.id === sheetId)?.allRows;
  const maxRows = allRows ? ALL_ROWS : useSettings.getState().maxRows;
  let { stopOnError } = useSettings.getState();
  const store = useResults.getState();
  /** Ligne de la console, recopiée dans le fichier de SPOOL s'il y en a un. */
  const text = textOf(info.sessionId);
  // Valeurs secrètes (mots de passe d'un assistant) : jamais affichées ni gardées.
  const secretValues = (options.secrets ?? [])
    .map((name) => options.defines?.[name] ?? '')
    .filter(Boolean);
  const hide = (value: string) => maskSecrets(value, secretValues);
  const log: Log = (raw, feedback = false) => {
    const line = secretValues.length
      ? {
          ...raw,
          text: hide(raw.text),
          ...(raw.detail ? { detail: hide(raw.detail) } : {}),
          ...(raw.sql ? { sql: hide(raw.sql) } : {}),
        }
      : raw;
    store.log(sheetId, line);
    if (feedback && !text.feedback) return;
    spools
      .get(info.sessionId)
      ?.lines.push(line.detail ? `${line.text}\n${line.detail}` : line.text);
  };
  const provider = connectionById(connectionId)?.provider ?? 'sqlite';
  const oracle = provider === 'oracle';
  const sqlplus = (sql: string) => (oracle ? parseSqlPlus(sql) : null);
  // Une commande SQL*Plus (sauf EXEC et DESCRIBE) n'a pas de résultat : la console en rend
  // compte.
  const script =
    statements.length > 1 ||
    statements.some((sql) => !['exec', 'describe'].includes(sqlplus(sql)?.kind ?? 'exec'));
  // Dossier de la feuille (fichier .sql) : référence des chemins relatifs des scripts appelés.
  const sheetFile = tab.sheets.find((s) => s.id === sheetId)?.file?.path;
  // Démonstration : les fichiers ne sont connus que par leur nom (`readSqlFile`).
  const sheetDir = (sheetFile && directoryOf(sheetFile)) || (backend.filesByPath ? null : '.');

  // Jeux de résultats des exécutions précédentes gardés en onglets ; le reste est retiré.
  const previous = resultsOf(sheetId);
  const kept = keptRuns(previous.runs);
  release(kept.removed);
  const batch = nextId();
  store.patch(sheetId, { runs: kept.runs, running: true });
  // Script : la console suit son déroulement ; une instruction : son résultat.
  useLayout.getState().show(script ? 'console' : 'results');
  if (script)
    log(
      {
        level: 'info',
        text: t('workspace.console.started', { count: statements.length }),
      },
      true,
    );

  // Variables de substitution de la session (gardées d'une exécution à l'autre, comme dans
  // SQL*Plus ; une nouvelle session repart de zéro).
  const variables = substitutionsOf(info.sessionId);
  for (const [name, value] of Object.entries(options.defines ?? {}))
    variables.values.set(name.toUpperCase(), value);
  const binds = bindingsOf(info.sessionId);
  /** Historique de la connexion, valeurs secrètes masquées. */
  const remember = (entry: Omit<HistoryEntry, 'id' | 'at'>) =>
    useHistory.getState().add(connectionId, { ...entry, sql: hide(entry.sql) });
  /** SHOW réglage : sa valeur, écrite comme SQL*Plus (`linesize 80`). */
  const showSetting = (name: ShowSetting): string => {
    const onOff = (on: boolean) => (on ? 'ON' : 'OFF');
    const spool = spools.get(info.sessionId);
    switch (name) {
      case 'autocommit':
        return `autocommit ${onOff(sessionOf(tabId)?.autoCommit !== false)}`;
      case 'colsep':
        return `colsep "${text.colsep}"`;
      case 'define':
        return variables.prefix
          ? `define "${variables.prefix}" (hex ${variables.prefix.charCodeAt(0).toString(16)})`
          : 'define OFF';
      case 'feedback':
        return `feedback ${onOff(text.feedback)}`;
      case 'heading':
        return `heading ${onOff(text.heading)}`;
      case 'linesize':
        return `linesize ${text.linesize}`;
      case 'null':
        return `null "${text.null}"`;
      case 'pagesize':
        // Sans SET PAGESIZE, titres une seule fois : comme la plus grande page de SQL*Plus.
        return `pagesize ${text.pagesize ?? 50000}`;
      case 'serveroutput':
        // DBMS_OUTPUT toujours relevé.
        return 'serveroutput ON';
      case 'spool':
        return spool ? `spool ON "${spool.path}"` : 'spool OFF';
    }
  };
  const started = performance.now();
  // Exécutée : une feuille d'aperçu est gardée.
  useTabs.getState().pinSheet(tabId, sheetId);
  /** Instructions de la feuille qui ont créé un objet compilé (Oracle), réussies ou non. */
  const compiledSql: string[] = [];
  /** Instructions envoyées à la base : celles qui changent la structure relisent l'arborescence. */
  const sent: string[] = [];
  let failures = false;
  const queue: Pending[] = statements.map((sql) => ({ sql, depth: 0 }));
  let ok = 0;
  let count = 0;
  // Instruction en erreur : gardée dans le centre de notifications (sans notification
  // flottante : la console et les résultats l'affichent déjà) et dans le journal.
  const name = connectionById(connectionId)?.name ?? '';
  const failed = (
    error: unknown,
    sql: string,
    title = t('notifications.statementFailed', { name }),
  ) =>
    record('error', title, hide(`${errorText(error)}\n\n${clip(sql)}`), error, {
      connectionId,
      tabId,
      sheetId,
    });
  /** Échec d'une instruction d'un script : faut-il s'arrêter ? (message à la console) */
  const stopAfterError = () => {
    if (!script || !stopOnError) return false;
    if (queue.length) log({ level: 'error', text: t('workspace.console.stopped', { n: count }) });
    return true;
  };
  while (queue.length) {
    const pending = queue.shift()!;
    count++;
    // Oracle : variables de substitution remplacées d'abord (`@&1`, `PROMPT &x` compris).
    let sql = pending.sql;
    if (oracle && !/^\s*rem(ark)?(\s|$)/i.test(sql)) {
      const replaced = await substitute(sql, variables, askVariable);
      if (replaced === null) {
        log({ level: 'info', text: t('workspace.console.substitutionCancelled') });
        break;
      }
      sql = replaced;
    }
    const command = sqlplus(sql);
    if (command?.kind === 'prompt') {
      log({ level: 'notice', text: command.text });
      ok++;
      continue;
    }
    if (command?.kind === 'ignored') {
      if (command.report)
        log({
          level: 'info',
          text: t('workspace.console.sqlplusIgnored', { command: sql.trim() }),
        });
      ok++;
      continue;
    }
    if (command?.kind === 'set') {
      const { define, autocommit, ...options } = command.options;
      if (define !== undefined) variables.prefix = define;
      Object.assign(text, options);
      // SET AUTOCOMMIT : mode Auto / Manuel de l'onglet, comme son bouton (une transaction
      // ouverte est d'abord validée ou annulée, au choix de l'utilisateur).
      if (autocommit !== undefined && sessionOf(tabId)?.autoCommit !== autocommit) {
        const changed = await setAutoCommit(tabId, autocommit);
        log({
          level: 'info',
          text: changed
            ? t(autocommit ? 'workspace.console.autoCommitOn' : 'workspace.console.autoCommitOff')
            : t('workspace.console.autoCommitKept'),
        });
      }
      if (command.ignored.length)
        log({
          level: 'info',
          text: t('workspace.console.sqlplusIgnored', {
            command: `SET ${command.ignored.join(' ')}`,
          }),
        });
      ok++;
      continue;
    }
    if (command?.kind === 'column') {
      if (!command.name) {
        if (text.columns.size === 0) log({ level: 'info', text: t('workspace.console.noColumns') });
        text.columns.forEach((format, name) =>
          log({ level: 'notice', text: columnText(name, format) }),
        );
      } else {
        const key = command.name.toUpperCase();
        if (!command.format) {
          const format = text.columns.get(key);
          log(
            format
              ? { level: 'notice', text: columnText(key, format) }
              : {
                  level: 'info',
                  text: t('workspace.console.undefinedColumn', { name: command.name }),
                },
          );
        } else {
          const base = command.clear ? {} : (text.columns.get(key) ?? {});
          const format = { ...base, ...command.format };
          if (Object.keys(format).length) text.columns.set(key, format);
          else text.columns.delete(key);
        }
      }
      ok++;
      continue;
    }
    if (command?.kind === 'clearColumns') {
      text.columns.clear();
      ok++;
      continue;
    }
    if (command?.kind === 'define') {
      defineCommand(log, variables, command.name, command.value);
      ok++;
      continue;
    }
    if (command?.kind === 'undefine') {
      for (const name of command.names) variables.values.delete(name.toUpperCase());
      ok++;
      continue;
    }
    if (command?.kind === 'accept') {
      const value = await askText({
        title: t('workspace.substitution.title'),
        label: command.prompt || t('workspace.substitution.label', { name: command.name }),
        value: command.default ?? '',
        confirm: t('common.ok'),
        raw: true,
      });
      if (value === null) {
        log({ level: 'info', text: t('workspace.console.substitutionCancelled') });
        break;
      }
      variables.values.set(command.name.toUpperCase(), value);
      ok++;
      continue;
    }
    if (command?.kind === 'variable') {
      if (command.invalid !== undefined) {
        log({
          level: 'error',
          text: t('workspace.console.bindType', { type: command.invalid }),
          sql,
        });
        if (stopAfterError()) break;
        continue;
      }
      const show = (b: Binding) =>
        log({ level: 'notice', text: `VARIABLE ${b.name} ${bindTypeText(b)}` });
      if (!command.name) {
        if (binds.size === 0) log({ level: 'info', text: t('workspace.console.noBinds') });
        binds.forEach(show);
      } else if (!command.type) {
        const bind = binds.get(command.name.toUpperCase());
        if (bind) show(bind);
        else
          log({
            level: 'info',
            text: t('workspace.console.undefinedBind', { name: command.name }),
          });
      } else {
        const key = command.name.toUpperCase();
        const old = binds.get(key)?.cursor?.resultId;
        if (old) void backend.releaseResult(old).catch(() => undefined);
        binds.set(key, {
          name: key,
          kind: command.type.kind,
          ...(command.type.size ? { size: command.type.size } : {}),
          ...(command.value === undefined ? {} : { value: command.value }),
        });
      }
      ok++;
      continue;
    }
    if (command?.kind === 'print') {
      const names = command.names.length
        ? command.names.map((n) => n.toUpperCase())
        : [...binds.keys()];
      if (names.length === 0) log({ level: 'info', text: t('workspace.console.noBinds') });
      for (const name of names) {
        const bind = binds.get(name);
        if (!bind) {
          log({
            level: 'info',
            text: t('workspace.console.undefinedBind', { name }),
          });
        } else if (bind.kind !== 'refcursor') {
          log({ level: 'notice', text: `${name} = ${bind.value ?? 'NULL'}` });
        } else if (!bind.cursor) {
          log({
            level: 'info',
            text: t('workspace.console.cursorClosed', { name }),
          });
        } else {
          // Curseur lu une fois, comme dans SQL*Plus : son résultat devient celui de PRINT.
          const outcome = bind.cursor;
          delete bind.cursor;
          const spool = spools.get(info.sessionId);
          if (spool) spool.lines.push(await resultText(outcome, text));
          const printed: Run = {
            id: nextId(),
            batch,
            index: count,
            sql: hide(sql),
            status: 'done',
            outcome,
            rows: outcome.firstRows,
            startedAt: Date.now(),
          };
          addRun(sheetId, printed);
          log(
            {
              level: 'ok',
              text: `${name} · ${t('workspace.console.rows', { count: outcome.rowCount })}`,
            },
            true,
          );
          void loadRemaining(sheetId, printed);
        }
      }
      ok++;
      continue;
    }
    if (command?.kind === 'show') {
      const settings = command.what === 'all' ? SHOW_SETTINGS.map(([name]) => name) : [];
      if (command.what !== 'all' && command.what !== 'user') settings.push(command.what);
      for (const name of settings) log({ level: 'notice', text: showSetting(name) });
      if (command.what === 'user' || command.what === 'all') {
        const user = await currentUser(info.sessionId, connectionId);
        log({ level: 'notice', text: t('workspace.console.showUser', { user }) });
      }
      ok++;
      continue;
    }
    if (command?.kind === 'showErrors') {
      const object = command.object ?? compiled.get(info.sessionId);
      if (!object) log({ level: 'info', text: t('workspace.console.noCompiled') });
      else {
        try {
          await showErrors(info.sessionId, object, log);
        } catch (error) {
          log({
            level: 'error',
            text: t('workspace.console.failed'),
            detail: errorText(error),
            sql,
          });
        }
      }
      ok++;
      continue;
    }
    if (command?.kind === 'spool') {
      const current = spools.get(info.sessionId);
      if (command.action === 'status') {
        log({
          level: 'info',
          text: current
            ? t('workspace.console.spooling', { path: current.path })
            : t('workspace.console.notSpooling'),
        });
      } else {
        // Fichier précédent écrit et fermé (SPOOL OFF, ou nouveau SPOOL).
        if (current) {
          spools.delete(info.sessionId);
          await writeSpool(current, log);
          log({ level: 'info', text: t('workspace.console.spoolClosed', { path: current.path }) });
        }
        if (command.action === 'start') {
          // Chemin relatif : au dossier de la feuille, sinon à celui du script appelant (comme
          // `@`) ; un script d'installation lancé d'une feuille sans fichier écrit ainsi ses
          // fichiers à côté de lui (utPLSQL : `spool params.sql.tmp` puis `@params.sql.tmp`).
          const caller = pending.script ? directoryOf(pending.script) : null;
          const path = resolveScript(command.path, sheetDir ?? caller, 'lst');
          if (!path) {
            log({ level: 'error', text: t('workspace.console.scriptRelative'), sql });
            if (stopAfterError()) break;
            continue;
          }
          // APPEND : le contenu existant est gardé en tête du fichier.
          const existing = command.append
            ? await backend.readSqlFile(path).then(
                (file) => [file.text.replace(/\n$/, '')],
                () => [],
              )
            : [];
          // Message avant l'ouverture : il n'est pas recopié dans le fichier.
          log({ level: 'info', text: t('workspace.console.spoolStarted', { path }) });
          spools.set(info.sessionId, { path, lines: existing });
        }
      }
      ok++;
      continue;
    }
    if (command?.kind === 'whenever') {
      stopOnError = command.stop;
      ok++;
      continue;
    }
    if (command?.kind === 'exit') {
      ok++;
      if (queue.length) log({ level: 'info', text: t('workspace.console.exit') });
      break;
    }
    if (command?.kind === 'run') {
      // @@ : relatif au script appelant ; @ et START : à la feuille, sinon au script appelant.
      const caller = pending.script ? directoryOf(pending.script) : null;
      const path = resolveScript(
        command.path,
        command.nested ? (caller ?? sheetDir) : (sheetDir ?? caller),
      );
      try {
        if (!command.path) throw new Error(t('workspace.console.scriptMissing'));
        if (!path) throw new Error(t('workspace.console.scriptRelative'));
        if (pending.depth >= MAX_SCRIPT_DEPTH)
          throw new Error(t('workspace.console.scriptDepth', { max: MAX_SCRIPT_DEPTH }));
        const file = await backend.readSqlFile(path);
        const inner = splitStatements(file.text, 'plsql').map((s) => ({
          sql: s.text,
          script: file.path,
          depth: pending.depth + 1,
        }));
        queue.unshift(...inner);
        // Arguments du script : &1, &2…
        command.args.forEach((arg, i) => variables.values.set(String(i + 1), arg));
        log(
          {
            level: 'info',
            text: t('workspace.console.script', { path: file.path, count: inner.length }),
            sql,
          },
          true,
        );
        if (pending.depth === 0) remember({ sql, ms: 0, ok: true });
        ok++;
      } catch (error) {
        const text = t('workspace.console.scriptFailed', { path: path ?? command.path });
        log({ level: 'error', text, detail: errorText(error), sql });
        failed(error, sql, text);
        if (stopAfterError()) break;
      }
      continue;
    }
    // DESCRIBE sans nom : son usage, comme SQL*Plus.
    const describe = command?.kind === 'describe' ? command.target : undefined;
    if (command?.kind === 'describe' && !describe) {
      log({ level: 'info', text: t('workspace.console.describeUsage') });
      ok++;
      continue;
    }
    // Instruction d'un script appelé (@fichier) : garde-fous vérifiés à son tour (celles de
    // la feuille l'ont été avant l'exécution).
    if (pending.depth > 0 && !(await allowStatements(tabId, [sql]))) {
      log({ level: 'info', text: t('safeguards.cancelled'), sql });
      break;
    }
    // Paramètres (`:id`, `@p0`, `?`, `$1`… d'une requête reprise d'un journal) : valeurs de
    // la feuille, demandées si l'une manque. Les variables VARIABLE d'Oracle restent liées.
    // DESCRIBE : ni paramètres ni constantes, la requête est écrite à l'exécution.
    const withValues = describe
      ? sql
      : await withParams(
          tabId,
          sheetId,
          command?.kind === 'exec' ? command.sql : sql,
          provider,
          oracle ? new Set(binds.keys()) : undefined,
          log,
        );
    if (withValues === null) {
      log({ level: 'info', text: t('workspace.console.paramsCancelled') });
      break;
    }
    // Constantes des packages marqués (`PKG.CONSTANTE`) : remplacées par leur valeur.
    const executed = describe
      ? withValues
      : await withConstants(tabId, withValues, (text) => log({ level: 'info', text }));
    // Valeur secrète dans l'instruction : texte masqué, et pas de requête gardée pour la relire
    // (tri, pages suivantes), qui la contiendrait.
    const secret = hide(executed) !== executed;
    const run: Run = {
      id: nextId(),
      batch,
      index: count,
      sql: hide(sql),
      status: 'running',
      rows: [],
      startedAt: Date.now(),
      ...(!command && !secret && isQuery(executed) ? { query: executed } : {}),
    };
    addRun(sheetId, run);
    try {
      const declared =
        oracle && !describe ? [...binds.values()].map(({ cursor: _, ...b }) => b) : [];
      // DESCRIBE : la requête qui décrit l'objet, gardée pour le tri et les lignes suivantes.
      const described = describe
        ? await describeQuery(info.sessionId, describe, runName(sheetId))
        : null;
      const outcome = await backend.execute(
        info.sessionId,
        described ?? executed,
        maxRows,
        declared.length ? declared : undefined,
        runName(sheetId),
        true,
        // Images, PDF… : leur contenu n'est lu qu'à l'ouverture.
        described ? null : documentsOf(tabId, executed),
      );
      sent.push(executed);
      const object = oracle ? compiledObject(executed) : null;
      if (object) compiled.set(info.sessionId, object);
      if (object && pending.depth === 0) compiledSql.push(executed);
      // Package recompilé : ses constantes seront relues.
      if (object && /^package/i.test(object.type)) useConstants.getState().forget(info.sessionId);
      const spool = spools.get(info.sessionId);
      if (spool && outcome.resultId) spool.lines.push(await resultText(outcome, text));
      if (oracle && outcome.resultId) await applyNewValues(outcome, text, variables);
      // Variables de liaison modifiées (`:x := …`, OPEN :curseur FOR …).
      for (const bound of outcome.binds ?? []) {
        const bind = binds.get(bound.name.toUpperCase());
        if (!bind) continue;
        if (bind.kind === 'refcursor') {
          if (bind.cursor?.resultId)
            void backend.releaseResult(bind.cursor.resultId).catch(() => undefined);
          bind.cursor = bound.cursor;
        } else {
          bind.value = bound.value ?? undefined;
        }
      }
      const more = outcome.more ?? [];
      // Valeur secrète lue par une requête (`SELECT '&&2' …` d'un script d'installation) :
      // masquée dans la grille (NEW_VALUE l'a déjà reçue telle quelle).
      const shown = secretValues.length
        ? {
            ...outcome,
            firstRows: outcome.firstRows.map((row) =>
              row.map((cell) => (typeof cell === 'string' ? hide(cell) : cell)),
            ),
          }
        : outcome;
      const done: Run = {
        ...run,
        status: 'done',
        outcome: shown,
        rows: shown.firstRows,
        ...(described ? { query: described } : {}),
        ...(more.length ? { set: 1 } : {}),
      };
      store.patchRun(sheetId, run.id, done);
      // Connexion trouvée coupée puis rouverte par le moteur, l'instruction relancée : dit
      // dans la console ; l'onglet est de nouveau en état.
      if (outcome.reconnected) log({ level: 'info', text: t('workspace.console.reconnected') });
      setLost(tabId, null);
      // Jeux suivants : un résultat de plus chacun, à la suite de l'instruction.
      const sets: Run[] = more.map((set, k) => ({
        ...done,
        id: nextId(),
        set: k + 2,
        outcome: set,
        rows: set.firstRows,
      }));
      for (const set of sets) addRun(sheetId, set);
      ok++;
      const summary = outcome.resultId
        ? t('workspace.console.rows', { count: outcome.rowCount })
        : outcome.affected !== null
          ? t('workspace.console.affected', { count: outcome.affected })
          : t('workspace.console.done');
      log({ level: 'ok', text: `${summary} · ${formatDuration(outcome.elapsedMs)}`, sql }, true);
      for (const set of sets)
        log(
          {
            level: 'ok',
            text: `${t('workspace.console.set', { n: set.set! })} · ${t('workspace.console.rows', { count: set.outcome!.rowCount })}`,
          },
          true,
        );
      for (const message of outcome.messages) log({ level: 'notice', text: message });
      remember({
        sql,
        ms: outcome.elapsedMs,
        ok: true,
        rows: outcome.resultId ? outcome.rowCount : undefined,
        affected: outcome.affected,
      });
      for (const r of [done, ...sets]) void loadRemaining(sheetId, r);
    } catch (error) {
      store.patchRun(sheetId, run.id, { status: 'error', error });
      const cancelled = isCancelled(error);
      if (!cancelled) failed(error, sql);
      // Un lot de SQL Server en échec a pu exécuter ses premières instructions.
      sent.push(sql);
      failures = true;
      // Création avec erreurs de compilation : SHOW ERRORS la désigne aussi.
      const object = oracle ? compiledObject(sql) : null;
      if (object) compiled.set(info.sessionId, object);
      if (object && pending.depth === 0) compiledSql.push(sql);
      log({
        level: 'error',
        text: cancelled ? t('workspace.console.cancelled') : t('workspace.console.failed'),
        detail: cancelled ? undefined : errorText(error),
        sql,
      });
      remember({ sql, ms: Date.now() - run.startedAt, ok: false });
      // Session perdue (serveur redémarré, application relancée) : reconnexion à la demande.
      if (isEngineError(error) && error.code === 'sessionNotFound') {
        await useSessions.getState().disconnect(tabId);
        break;
      }
      // Connexion coupée sous l'instruction : pastille de l'onglet en orange jusqu'à sa
      // réouverture (instruction suivante, ou vérification régulière).
      if (isEngineError(error) && error.code === 'connectionLost') setLost(tabId, error);
      // Transaction perdue (connexion rouverte) : la suite s'exécuterait hors d'elle.
      const lost = isEngineError(error) && error.code === 'transactionLost';
      if (lost) setLost(tabId, null);
      if (cancelled || lost || stopAfterError()) break;
    }
  }
  const stopped = queue.length > 0;
  // Erreurs de compilation montrées dans le code (ou effacées une fois corrigées).
  if (compiledSql.length) void afterCompile(tabId, sheetId, compiledSql);
  // Objet créé, modifié ou supprimé par ces instructions : ses dossiers de l'arborescence relus.
  afterDdl(tabId, provider, sent, { failed: failures });
  // Valeurs secrètes oubliées : une exécution suivante de la feuille les redemanderait.
  for (const name of options.secrets ?? []) variables.values.delete(name.toUpperCase());
  if (script) {
    log(
      {
        level: ok === count ? 'ok' : 'info',
        text: t('workspace.console.total', {
          ok,
          count,
          time: formatDuration(performance.now() - started),
        }),
      },
      true,
    );
  }
  // SPOOL encore ouvert : fichier écrit à jour (la démonstration attend SPOOL OFF, chaque
  // écriture y étant un téléchargement).
  const spool = spools.get(info.sessionId);
  if (spool && backend.filesByPath) await writeSpool(spool, log);
  // Transaction ouverte ou fermée par ces instructions : indicateur de la barre d'outils.
  void refreshTransaction(tabId);
  const runs = resultsOf(sheetId).runs;
  // Après un script : le dernier résultat avec des lignes, s'il y en a un.
  const withRows = runs.filter((r) => r.batch === batch && r.outcome?.resultId).at(-1);
  store.patch(sheetId, {
    running: false,
    ...(script && withRows ? { activeRun: withRows.id } : {}),
  });
  if (script && withRows) useLayout.getState().show('results');
  return { ok, count, stopped };
}

/** Nom de l'exécution en cours de chaque feuille, pour l'annuler seule (`cancelRun`). */
const executions = new Map<string, string>();
let executionCount = 0;

/** Nom de l'exécution en cours (ou dernière) d'une feuille. */
export const currentRun = (sheetId: string) => executions.get(sheetId);

/** Nouveau nom d'exécution pour une instruction de la feuille. */
function runName(sheetId: string): string {
  const name = `${sheetId}#${++executionCount}`;
  executions.set(sheetId, name);
  return name;
}

/**
 * Annule l'instruction en cours de la feuille, et elle seule : celle d'une autre feuille de
 * la même connexion continue (le moteur l'exécute sur une connexion de plus).
 */
export async function cancelRun(tabId: string, sheetId: string) {
  const info = sessionOf(tabId)?.info;
  const run = executions.get(sheetId);
  if (!info || !run) return;
  try {
    await backend.cancel(info.sessionId, run);
  } catch (error) {
    notify.error(t('workspace.toolbar.cancel'), error);
  }
}

export async function explain(tabId: string, sheetId: string, sql: string, analyze: boolean) {
  const info = await useSessions.getState().ensure(tabId);
  if (!info || !sql.trim()) return;
  const store = useResults.getState();
  store.patch(sheetId, { plan: { status: 'loading', sql, analyze } });
  useLayout.getState().show('plan');
  try {
    const plan = await backend.explain(info.sessionId, sql, analyze);
    // Historique de la feuille : le plan précédent reste disponible pour la comparaison.
    const record: PlanRecord = { id: nextId(), sql, analyze, plan, at: Date.now() };
    const plans = [record, ...(resultsOf(sheetId).plans ?? [])].slice(0, MAX_PLANS);
    store.patch(sheetId, { plan: { status: 'done', sql, analyze, plan, id: record.id }, plans });
  } catch (error) {
    store.patch(sheetId, { plan: { status: 'error', sql, analyze, error } });
  }
}

/** Requête simple dont les documents peuvent attendre leur ouverture (`documentQuery`). */
function documentsOf(tabId: string, sql: string) {
  const tab = tabById(tabId);
  const provider = tab?.connectionId ? connectionById(tab.connectionId)?.provider : undefined;
  const schema = tab?.schema ?? sessionOf(tabId)?.info?.server.defaultSchema ?? '';
  return documentQuery(sql, provider, schema);
}

/**
 * Exécute de nouveau la requête d'un onglet, sans limite de lignes. Plusieurs jeux de
 * résultats (SQL Server…) : celui de l'onglet ; les autres sont libérés.
 */
async function executeAll(
  tabId: string,
  sessionId: string,
  sheetId: string | undefined,
  query: string,
  set = 1,
  limit = ALL_ROWS,
) {
  // Variables de liaison de la session (Oracle, VARIABLE), comme à la première exécution.
  const declared = [...(bindings.get(sessionId)?.values() ?? [])].map(({ cursor: _, ...b }) => b);
  const outcome = await backend.execute(
    sessionId,
    query,
    limit,
    declared.length ? declared : undefined,
    sheetId && runName(sheetId),
    true,
    documentsOf(tabId, query),
  );
  const sets = [outcome, ...(outcome.more ?? [])];
  const wanted = sets[set - 1] ?? outcome;
  for (const other of sets)
    if (other !== wanted && other.resultId)
      void backend.releaseResult(other.resultId).catch(() => undefined);
  return wanted;
}

/** Toutes les lignes d'un résultat limité par les réglages (lues en arrière-plan). */
export function fetchAllRows(tabId: string, sheetId: string, runId: number) {
  return fetchRows(tabId, sheetId, runId, ALL_ROWS);
}

/** Lignes suivantes d'un résultat limité : autant que la limite des réglages. */
export function fetchMoreRows(tabId: string, sheetId: string, runId: number) {
  return fetchRows(tabId, sheetId, runId, useSettings.getState().maxRows);
}

/**
 * Suite d'un résultat, là où sa lecture s'était arrêtée dans la base ; `false` : elle n'y est plus
 * ouverte, la requête est à relancer.
 */
async function continueRun(sheetId: string, run: Run, count: number) {
  const { outcome } = run;
  if (!outcome?.resultId) return false;
  const more = await backend
    .fetchMore(outcome.resultId, count, runName(sheetId))
    .catch((error: unknown) => {
      // Session rouverte depuis : ses résultats ne sont plus dans le moteur.
      if (isEngineError(error) && /^(result|session)NotFound$/.test(error.code)) return null;
      throw error;
    });
  if (!more) return false;
  const current = resultsOf(sheetId).runs.find((r) => r.id === run.id);
  if (!current?.outcome) return true;
  const { rowCount, truncated, elapsedMs } = more;
  // Même résultat, complété : la grille garde sa position, son tri et ses modifications.
  const done: Run = { ...current, outcome: { ...current.outcome, rowCount, truncated } };
  useResults.getState().patchRun(sheetId, run.id, { outcome: done.outcome, fetching: false });
  logRows(sheetId, run, count, rowCount, elapsedMs);
  void loadRemaining(sheetId, done, outcome.rowCount);
  return true;
}

const logRows = (sheetId: string, run: Run, asked: number, count: number, ms: number) =>
  useResults.getState().log(sheetId, {
    level: 'ok',
    text: `${t(asked === ALL_ROWS ? 'workspace.console.allRows' : 'workspace.console.moreRows', { count })} · ${formatDuration(ms)}`,
    sql: run.query,
  });

/**
 * Lit `count` lignes de plus : la suite de la lecture si la base la garde ouverte, sinon la requête
 * exécutée de nouveau avec une limite relevée (l'ordre des lignes est alors celui de cette
 * nouvelle lecture).
 */
async function fetchRows(tabId: string, sheetId: string, runId: number, count: number) {
  const run = resultsOf(sheetId).runs.find((r) => r.id === runId);
  if (!run?.query || !run.outcome || run.fetching || resultsOf(sheetId).running) return;
  const info = await useSessions.getState().ensure(tabId);
  if (!info) return;
  const all = count === ALL_ROWS;
  const limit = all ? ALL_ROWS : run.outcome.rowCount + count;
  const store = useResults.getState();
  store.patch(sheetId, { running: true });
  store.patchRun(sheetId, runId, { fetching: true, fetchStartedAt: Date.now() });
  try {
    if (await continueRun(sheetId, run, count)) return;
    // Une nouvelle lecture peut changer l'ordre des lignes : les modifications en attente, repérées
    // par leur place, porteraient sur d'autres.
    const edits = useGridEdits.getState().byRun[editKey(sheetId, runId)];
    if (edits && changeCount(edits.changes) > 0) {
      store.patchRun(sheetId, runId, { fetching: false });
      notify.warning(t('workspace.results.fetchEdits'), t('workspace.results.fetchEditsHelp'));
      return;
    }
    const outcome = await executeAll(tabId, info.sessionId, sheetId, run.query, run.set, limit);
    const current = resultsOf(sheetId).runs.find((r) => r.id === runId);
    if (!current) {
      // Onglet fermé pendant la lecture.
      if (outcome.resultId) void backend.releaseResult(outcome.resultId).catch(() => undefined);
      return;
    }
    release([current]);
    const done: Run = {
      ...current,
      outcome: { ...outcome, more: [], messages: [], affected: null },
      rows: outcome.firstRows,
      fetching: false,
    };
    store.patchRun(sheetId, runId, done);
    logRows(sheetId, run, count, outcome.rowCount, outcome.elapsedMs);
    void loadRemaining(sheetId, done);
  } catch (error) {
    store.patchRun(sheetId, runId, { fetching: false });
    if (!isCancelled(error))
      notify.error(
        all
          ? t('workspace.results.fetchAll')
          : t('workspace.results.fetchMore', { count: useSettings.getState().maxRows }),
        error,
      );
  } finally {
    store.patch(sheetId, { running: false });
  }
}

/** Un onglet en cours d'exécution reste ouvert (son instruction n'est pas finie). */
const closable = (r: Run) => r.status !== 'running' && !r.fetching;

/** Ferme des onglets de résultats (et libère leurs résultats dans le moteur). */
export function closeRuns(sheetId: string, close: (run: Run) => boolean) {
  release(useResults.getState().removeRuns(sheetId, (r) => closable(r) && close(r)));
}

/** Fermeture demandée par l'utilisateur : confirmée si une grille a des modifications en attente. */
export async function confirmCloseRuns(sheetId: string, close: (run: Run) => boolean) {
  const runs = resultsOf(sheetId).runs.filter((r) => closable(r) && close(r));
  if (await mayCloseRuns(sheetId, runs)) closeRuns(sheetId, close);
}

/** Façon d'ouvrir le code d'un objet (`openSource`). */
export interface SourceOptions {
  /** Position où placer le curseur dans ce code (une procédure d'un package), montrée. */
  at?: (sql: string) => number | null;
  /** Spécification ou corps seulement (package, type d'Oracle). */
  part?: SourcePart;
  /**
   * Aperçu (un clic dans l'arborescence) : dans la feuille d'aperçu de l'onglet ; `keep`
   * (double-clic) : dans cette même feuille, qui n'est alors plus un aperçu.
   */
  preview?: boolean | 'keep';
  /** Feuille à remplacer si son texte n'a pas été modifié (Spec | Body de la barre). */
  into?: string;
}

/** Dernière ouverture demandée par onglet : la réponse d'un aperçu dépassé est ignorée. */
const lastOpening = new Map<string, number>();

/** Titre de la feuille d'un objet : « EMP_PKG (body) » pour une partie seulement. */
const sourceTitle = (name: string, part?: SourcePart) => (part ? `${name} (${part})` : name);

/** Texte de la feuille modifié depuis sa lecture (d'une ancienne version : supposé modifié). */
const isEdited = (sheet: Sheet, fresh?: string) =>
  sheet.sql !== fresh && sheet.source?.digest !== digest(sheet.sql);

/** Curseur placé et montré, une fois l'éditeur monté ou remis à jour. */
function revealAt(sheetId: string, offset: number) {
  requestAnimationFrame(() => {
    const view = editorOf(sheetId);
    if (!view) return;
    const pos = Math.min(offset, view.state.doc.length);
    view.dispatch({
      selection: { anchor: pos },
      effects: EditorView.scrollIntoView(pos, { y: 'center' }),
    });
    view.focus();
  });
}

/**
 * Ouvre le code source (ou la définition) d'un objet dans une feuille : celle qui le montre
 * déjà, l'aperçu de l'onglet, sinon une nouvelle. Un texte modifié dans la feuille n'est jamais
 * remplacé : elle est seulement affichée.
 */
export async function openSource(tabId: string, object: DbObject, options: SourceOptions = {}) {
  const { at, part, into } = options;
  const preview = options.preview === true;
  const token = (lastOpening.get(tabId) ?? 0) + 1;
  lastOpening.set(tabId, token);
  const info = await useSessions.getState().ensure(tabId);
  if (!info) return;
  try {
    // Fins de ligne Windows (OBJECT_DEFINITION de SQL Server…) ramenées à `\n`, comme dans
    // l'éditeur : positions (`at`) et texte enregistré s'accordent avec son document.
    const sql = normalizeLineEndings(await backend.objectSource(info.sessionId, object, part));
    // Un autre objet a été ouvert entre-temps : cet aperçu n'est plus attendu.
    if (preview && lastOpening.get(tabId) !== token) return;
    if (preview && !sql.trim()) return notify.flash(noDefinition(object.name));
    const store = useTabs.getState();
    const sheets = tabById(tabId)?.sheets ?? [];
    const shown = sheets.find(
      (s) =>
        s.source?.name === object.name &&
        s.source.schema === object.schema &&
        s.source.kind === object.kind &&
        s.source.part === part,
    );
    if (shown && isEdited(shown, sql)) {
      store.activateSheet(tabId, shown.id);
      if (!preview) store.pinSheet(tabId, shown.id);
      const offset = at?.(shown.sql) ?? null;
      if (offset !== null) revealAt(shown.id, offset);
      return;
    }
    const offset = at?.(sql) ?? null;
    const source: SheetSource = {
      schema: object.schema,
      name: object.name,
      kind: object.kind,
      ...(part ? { part } : {}),
      digest: digest(sql),
    };
    const target =
      shown ??
      sheets.find((s) => s.id === into && !isEdited(s)) ??
      (options.preview ? sheets.find((s) => s.preview && !isEdited(s)) : undefined);
    let sheetId: string;
    if (target) {
      // Autre objet : les erreurs du précédent ne sont plus celles de ce texte.
      if (target !== shown) useCompile.getState().forget(target.id);
      store.updateSheet(tabId, target.id, {
        sql,
        source,
        // Autre objet dans la même feuille : son titre, et son texte depuis le début.
        ...(target === shown
          ? {}
          : { title: sourceTitle(object.name, part), selection: [0, 0] as [number, number] }),
        ...(offset === null ? {} : { selection: [offset, offset] as [number, number] }),
        ...(preview ? {} : { preview: target.id === into && !!target.preview }),
      });
      store.activateSheet(tabId, target.id);
      sheetId = target.id;
    } else {
      sheetId = store.addSheet(tabId, {
        title: sourceTitle(object.name, part),
        sql,
        selection: offset === null ? undefined : [offset, offset],
        source,
        ...(preview ? { preview: true } : {}),
      });
    }
    if (offset !== null) revealAt(sheetId, offset);
  } catch (error) {
    // Un simple clic sur un objet sans définition lisible : dit sans erreur à garder.
    if (preview && isEngineError(error) && NO_DEFINITION.includes(error.code))
      notify.flash(noDefinition(object.name));
    else notify.error(t('workspace.tree.menu.source'), error);
  }
}

const NO_DEFINITION = ['unsupported', 'objectNotFound'];
const noDefinition = (name: string) => t('workspace.tree.noDefinition', { name });

/** Relit la définition de l'objet d'une feuille ; confirmé si son texte a été modifié. */
export function reloadSource(tabId: string, sheetId: string) {
  const sheet = tabById(tabId)?.sheets.find((s) => s.id === sheetId);
  const { source } = sheet ?? {};
  if (!sheet || !source) return;
  const reload = async () => {
    const info = await useSessions.getState().ensure(tabId);
    if (!info) return;
    try {
      const sql = normalizeLineEndings(
        await backend.objectSource(info.sessionId, source as DbObject, source.part),
      );
      // Nouvel objet `source` même pour un texte identique : les erreurs sont relues aussi.
      useTabs
        .getState()
        .updateSheet(tabId, sheetId, { sql, source: { ...source, digest: digest(sql) } });
    } catch (error) {
      notify.error(t('workspace.sheets.reloadSource'), error);
    }
  };
  if (!isEdited(sheet)) return void reload();
  confirm({
    title: t('workspace.sheets.reloadSource'),
    message: t('workspace.sheets.reloadSourceBody', { name: sheetTitle(sheet.title) }),
    confirm: t('workspace.sheets.reloadSourceConfirm'),
    danger: true,
    onConfirm: reload,
  });
}

/**
 * Code wrappé de la feuille (source d'un objet Oracle, script .plb) : déchiffré dans une
 * nouvelle feuille, la feuille d'origine restant telle quelle.
 */
export async function unwrapSheet(tabId: string, sheetId: string) {
  const sheet = tabById(tabId)?.sheets.find((s) => s.id === sheetId);
  if (!sheet) return;
  try {
    const { text } = await unwrapPlsql(sheet.sql);
    useTabs.getState().addSheet(tabId, {
      title: t('workspace.editor.unwrappedTitle', { name: sheetTitle(sheet.title) }),
      // Exécuté, ce code remplacerait l'objet wrappé par sa version lisible : dit en tête.
      sql: `-- ${t('workspace.editor.unwrappedNote')}\n${text}`,
      selection: [0, 0],
      dialect: sheet.dialect,
    });
  } catch (error) {
    notify.error(t('workspace.editor.unwrapFailed'), error);
  }
}

/** Affiche les données d'une table ou d'une vue : SELECT limité, exécuté tout de suite. */
export async function showData(tabId: string, object: DbObject, count = false) {
  const tab = tabById(tabId);
  const connection = tab?.connectionId ? connectionById(tab.connectionId) : undefined;
  if (!tab || !connection) return;
  const table = qualifiedName(connection.provider, object);
  const limit = Math.min(useSettings.getState().maxRows, 1000);
  const sql = count
    ? connection.provider === 'salesforce'
      ? `SELECT COUNT() FROM ${table}`
      : `SELECT COUNT(*) FROM ${table}`
    : selectTop(connection.provider, table, limit);
  const active = tab.sheets.find((s) => s.id === tab.activeSheet);
  const reuse = active && !active.sql.trim() && !active.source;
  const sheetId = reuse
    ? active.id
    : useTabs.getState().addSheet(tabId, { title: count ? '' : object.name });
  useTabs.getState().updateSheet(tabId, sheetId, { sql, selection: [0, 0] });
  await runStatements(tabId, sheetId, [sql]);
  // Lignes limitées par la requête elle-même : « Toutes les lignes » lit la table entière.
  const run = resultsOf(sheetId).runs.find((r) => r.id === resultsOf(sheetId).activeRun);
  if (
    !count &&
    connection.provider !== 'salesforce' &&
    run?.sql === sql &&
    run.outcome &&
    run.outcome.rowCount >= limit
  )
    useResults.getState().patchRun(sheetId, run.id, {
      query: `SELECT * FROM ${table}`,
      outcome: { ...run.outcome, truncated: true },
    });
}

/**
 * Autre schéma cité dans une feuille (`HR.`, `FROM hr.employees`) : ses tables et colonnes
 * lues pour l'auto-complétion. Nom écrit rapproché de la liste des schémas (casse exacte) ;
 * inconnu, il est écrit comme la base range un nom simple (majuscules d'Oracle, minuscules
 * de PostgreSQL).
 */
export async function loadOtherSchema(tabId: string, written: string) {
  // Liste des schémas pour la casse exacte, sans l'attendre : sur un gros dictionnaire elle
  // peut être longue à lire, et la casse d'Oracle (majuscules) ou de PostgreSQL (minuscules)
  // suffit le plus souvent.
  void useTree.getState().loadSchemas(tabId);
  const known = (treeOf(tabId).schemas?.items ?? []).find(
    (s) => s.name === written || s.name.toLowerCase() === written.toLowerCase(),
  );
  const tab = tabById(tabId);
  const provider = tab?.connectionId ? connectionById(tab.connectionId)?.provider : undefined;
  const simple = /^[A-Za-z_][A-Za-z0-9_$#]*$/.test(written);
  const schema =
    known?.name ??
    (simple && provider === 'oracle'
      ? written.toUpperCase()
      : simple && provider === 'postgres'
        ? written.toLowerCase()
        : written);
  await useSessions.getState().loadCompletion(tabId, schema);
}

/**
 * Schéma choisi dans la barre d'outils : auto-complétion de ce schéma ; pour MySQL et MariaDB,
 * c'est aussi la base courante (`USE`), comme le schéma par défaut de MySQL Workbench.
 */
export async function switchSchema(tabId: string, schema: string) {
  useTabs.getState().setSchema(tabId, schema);
  void useSessions.getState().loadCompletion(tabId, schema);
  const tab = tabById(tabId);
  const provider = tab?.connectionId ? connectionById(tab.connectionId)?.provider : undefined;
  const info = useSessions.getState().byTab[tabId]?.info;
  if (!info || (provider !== 'mysql' && provider !== 'mariadb')) return;
  try {
    await backend.execute(info.sessionId, `USE ${quoteIdent(provider, schema)}`, 1);
  } catch (error) {
    notify.error(t('workspace.toolbar.schema'), error);
  }
}
