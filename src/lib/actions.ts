// Actions des feuilles : exécution (instruction, script), annulation, plan d'exécution,
// export, ouverture du code d'un objet. Elles mettent à jour les stores (résultats, console,
// historique) et signalent les erreurs.

import { t } from '../i18n';
import { isEngineError } from '../i18n/errors';
import { connectionById } from '../store/connections';
import { useHistory } from '../store/history';
import { nextId, resultsOf, useResults, type ConsoleLine, type Run } from '../store/results';
import { sessionOf, useSessions } from '../store/sessions';
import { useSettings } from '../store/settings';
import { tabById, useTabs } from '../store/tabs';
import { askText } from '../store/ui';
import { errorText, notify, record, useToasts } from '../store/toasts';
import { backend } from './backend';
import { formatDuration } from './format';
import { qualifiedName, quoteIdent, selectTop } from './sql/ident';
import { splitStatements } from './sql/split';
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
import { refreshTransaction, setAutoCommit } from './transactions';
import type { BindVariable, DbObject, ExecOutcome, ExportFormat } from './types';

/** Lignes lues par appel quand la suite d'un résultat est chargée en arrière-plan. */
const PAGE = 2000;

/** Résultats encore gardés par le moteur, par feuille (libérés à la prochaine exécution). */
const liveResults = new Map<string, string[]>();

function releaseResults(sheetId: string) {
  for (const id of liveResults.get(sheetId) ?? [])
    void backend.releaseResult(id).catch(() => undefined);
  liveResults.delete(sheetId);
}

const isCancelled = (error: unknown) => isEngineError(error) && error.code === 'cancelled';

/** Lit la suite d'un résultat, page par page, sans bloquer l'affichage. */
async function loadRemaining(sheetId: string, run: Run) {
  const outcome = run.outcome;
  if (!outcome?.resultId) return;
  let offset = outcome.firstRows.length;
  while (offset < outcome.rowCount) {
    const rows = await backend.resultPage(outcome.resultId, offset, PAGE).catch(() => null);
    // Résultat libéré entre-temps (nouvelle exécution) : on s'arrête.
    if (!rows || rows.length === 0) return;
    useResults.getState().appendRows(sheetId, run.id, rows);
    offset += rows.length;
  }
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

/** Toutes les lignes d'un résultat. */
async function allRows(outcome: ExecOutcome) {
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
  if (targets.length === 0 || outcome.rowCount === 0) return;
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

/**
 * Exécute des instructions dans une feuille, l'une après l'autre (`script` : plusieurs
 * instructions, résultats et console). Une seule instruction : son résultat s'affiche.
 * Oracle : les commandes SQL*Plus sont traitées ici (`parseSqlPlus`), un script appelé
 * (@fichier, @@fichier, START) est lu et ses instructions exécutées à la suite.
 */
export async function runStatements(tabId: string, sheetId: string, statements: string[]) {
  if (statements.length === 0 || resultsOf(sheetId).running) return;
  const tab = tabById(tabId);
  const connectionId = tab?.connectionId;
  const info = await useSessions.getState().ensure(tabId);
  if (!tab || !connectionId || !info) return;
  const { maxRows } = useSettings.getState();
  let { stopOnError } = useSettings.getState();
  const store = useResults.getState();
  /** Ligne de la console, recopiée dans le fichier de SPOOL s'il y en a un. */
  const text = textOf(info.sessionId);
  const log: Log = (line, feedback = false) => {
    store.log(sheetId, line);
    if (feedback && !text.feedback) return;
    spools
      .get(info.sessionId)
      ?.lines.push(line.detail ? `${line.text}\n${line.detail}` : line.text);
  };
  const oracle = connectionById(connectionId)?.provider === 'oracle';
  const sqlplus = (sql: string) => (oracle ? parseSqlPlus(sql) : null);
  // Une commande SQL*Plus (sauf EXEC) n'a pas de résultat : la console en rend compte.
  const script =
    statements.length > 1 || statements.some((sql) => (sqlplus(sql)?.kind ?? 'exec') !== 'exec');
  // Dossier de la feuille (fichier .sql) : référence des chemins relatifs des scripts appelés.
  const sheetFile = tab.sheets.find((s) => s.id === sheetId)?.file?.path;
  // Démonstration : les fichiers ne sont connus que par leur nom (`readSqlFile`).
  const sheetDir = (sheetFile && directoryOf(sheetFile)) || (backend.filesByPath ? null : '.');

  releaseResults(sheetId);
  store.patch(sheetId, {
    runs: [],
    activeRun: 0,
    running: true,
    panel: script ? 'console' : 'results',
  });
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
  const binds = bindingsOf(info.sessionId);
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
    record('error', title, `${errorText(error)}\n\n${clip(sql)}`, error, {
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
            index: count,
            sql,
            status: 'done',
            outcome,
            rows: outcome.firstRows,
            startedAt: Date.now(),
          };
          useResults.setState((st) => {
            const current = st.bySheet[sheetId];
            return {
              bySheet: {
                ...st.bySheet,
                [sheetId]: { ...current, runs: [...current.runs, printed] },
              },
            };
          });
          if (outcome.resultId)
            liveResults.set(sheetId, [...(liveResults.get(sheetId) ?? []), outcome.resultId]);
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
          const path = resolveScript(command.path, sheetDir, 'lst');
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
        if (pending.depth === 0) useHistory.getState().add(connectionId, { sql, ms: 0, ok: true });
        ok++;
      } catch (error) {
        const text = t('workspace.console.scriptFailed', { path: path ?? command.path });
        log({ level: 'error', text, detail: errorText(error), sql });
        failed(error, sql, text);
        if (stopAfterError()) break;
      }
      continue;
    }
    const run: Run = {
      id: nextId(),
      index: count,
      sql,
      status: 'running',
      rows: [],
      startedAt: Date.now(),
    };
    useResults.setState((s) => {
      const current = s.bySheet[sheetId];
      return {
        bySheet: {
          ...s.bySheet,
          [sheetId]: { ...current, runs: [...current.runs, run], activeRun: run.id },
        },
      };
    });
    try {
      const executed = command?.kind === 'exec' ? command.sql : sql;
      const declared = oracle ? [...binds.values()].map(({ cursor: _, ...b }) => b) : [];
      const outcome = await backend.execute(
        info.sessionId,
        executed,
        maxRows,
        declared.length ? declared : undefined,
      );
      const object = oracle ? compiledObject(executed) : null;
      if (object) compiled.set(info.sessionId, object);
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
      for (const o of [outcome, ...more])
        if (o.resultId) liveResults.set(sheetId, [...(liveResults.get(sheetId) ?? []), o.resultId]);
      const done: Run = {
        ...run,
        status: 'done',
        outcome,
        rows: outcome.firstRows,
        ...(more.length ? { set: 1 } : {}),
      };
      store.patchRun(sheetId, run.id, done);
      // Jeux suivants : un résultat de plus chacun, à la suite de l'instruction.
      const sets: Run[] = more.map((set, k) => ({
        ...done,
        id: nextId(),
        set: k + 2,
        outcome: set,
        rows: set.firstRows,
      }));
      if (sets.length)
        useResults.setState((s) => {
          const current = s.bySheet[sheetId];
          return {
            bySheet: { ...s.bySheet, [sheetId]: { ...current, runs: [...current.runs, ...sets] } },
          };
        });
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
      useHistory.getState().add(connectionId, {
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
      // Création avec erreurs de compilation : SHOW ERRORS la désigne aussi.
      const object = oracle ? compiledObject(sql) : null;
      if (object) compiled.set(info.sessionId, object);
      log({
        level: 'error',
        text: cancelled ? t('workspace.console.cancelled') : t('workspace.console.failed'),
        detail: cancelled ? undefined : errorText(error),
        sql,
      });
      useHistory.getState().add(connectionId, { sql, ms: Date.now() - run.startedAt, ok: false });
      // Session perdue (serveur redémarré, application relancée) : reconnexion à la demande.
      if (isEngineError(error) && error.code === 'sessionNotFound') {
        await useSessions.getState().disconnect(tabId);
        break;
      }
      if (cancelled || stopAfterError()) break;
    }
  }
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
  const withRows = runs.filter((r) => r.outcome?.resultId).at(-1);
  store.patch(sheetId, {
    running: false,
    ...(script && withRows ? { activeRun: withRows.id, panel: 'results' } : {}),
  });
}

export async function cancelRun(tabId: string) {
  const info = sessionOf(tabId)?.info;
  if (!info) return;
  try {
    await backend.cancel(info.sessionId);
  } catch (error) {
    notify.error(t('workspace.toolbar.cancel'), error);
  }
}

export async function explain(tabId: string, sheetId: string, sql: string, analyze: boolean) {
  const info = await useSessions.getState().ensure(tabId);
  if (!info || !sql.trim()) return;
  const store = useResults.getState();
  store.patch(sheetId, { panel: 'plan', plan: { status: 'loading', sql, analyze } });
  try {
    const plan = await backend.explain(info.sessionId, sql, analyze);
    store.patch(sheetId, { plan: { status: 'done', sql, analyze, plan } });
  } catch (error) {
    store.patch(sheetId, { plan: { status: 'error', sql, analyze, error } });
  }
}

export async function exportRun(run: Run, format: ExportFormat, name: string) {
  const resultId = run.outcome?.resultId;
  if (!resultId) return;
  const safe = name.replace(/[\\/:*?"<>|#]+/g, '_').trim() || 'resultats';
  const path = await backend.pickSavePath(
    t('workspace.results.exportTitle'),
    `${safe}.${format}`,
    format,
  );
  if (!path) return;
  const toast = useToasts
    .getState()
    .push({ kind: 'progress', title: t('workspace.results.export'), progress: null });
  try {
    const { csvDelimiter } = useSettings.getState();
    const count = await backend.exportResult(resultId, path, {
      format,
      delimiter: csvDelimiter,
      header: true,
      sheetName: name.slice(0, 31),
    });
    const title = t('workspace.results.exported', { count });
    useToasts.getState().update(toast, { kind: 'success', title, detail: path }, 4000);
    record('success', title, path);
  } catch (error) {
    const detail = errorText(error);
    useToasts.getState().update(toast, { kind: 'error', title: t('errors.export'), detail }, 8000);
    record('error', t('errors.export'), detail, error);
  }
}

/** Ouvre le code source (ou la définition) d'un objet dans une nouvelle feuille. */
export async function openSource(tabId: string, object: DbObject) {
  const info = await useSessions.getState().ensure(tabId);
  if (!info) return;
  try {
    const sql = await backend.objectSource(info.sessionId, object);
    const tab = tabById(tabId);
    const existing = tab?.sheets.find(
      (s) =>
        s.source?.name === object.name &&
        s.source.schema === object.schema &&
        s.source.kind === object.kind,
    );
    if (existing) {
      useTabs.getState().updateSheet(tabId, existing.id, { sql });
      useTabs.getState().activateSheet(tabId, existing.id);
      return;
    }
    useTabs.getState().addSheet(tabId, {
      title: object.name,
      sql,
      source: { schema: object.schema, name: object.name, kind: object.kind },
    });
  } catch (error) {
    notify.error(t('workspace.tree.menu.source'), error);
  }
}

/** Affiche les données d'une table ou d'une vue : SELECT limité, exécuté tout de suite. */
export async function showData(tabId: string, object: DbObject, count = false) {
  const tab = tabById(tabId);
  const connection = tab?.connectionId ? connectionById(tab.connectionId) : undefined;
  if (!tab || !connection) return;
  const table = qualifiedName(connection.provider, object);
  const sql = count
    ? `SELECT COUNT(*) FROM ${table}`
    : selectTop(connection.provider, table, Math.min(useSettings.getState().maxRows, 1000));
  const active = tab.sheets.find((s) => s.id === tab.activeSheet);
  const reuse = active && !active.sql.trim() && !active.source;
  const sheetId = reuse
    ? active.id
    : useTabs.getState().addSheet(tabId, { title: count ? '' : object.name });
  useTabs.getState().updateSheet(tabId, sheetId, { sql, selection: [0, 0] });
  await runStatements(tabId, sheetId, [sql]);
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
