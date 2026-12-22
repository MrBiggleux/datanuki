// Commandes SQL*Plus d'un script Oracle, traitées par l'interface comme SQL Developer
// (`runStatements`) : PROMPT affiché, EXEC en bloc PL/SQL, script appelé (@, @@, START) lu
// et exécuté à la suite, EXIT, WHENEVER SQLERROR, variables de substitution (DEFINE,
// UNDEFINE, ACCEPT, SET DEFINE, &1 des scripts appelés : `substitution.ts`), variables de
// liaison (VARIABLE, PRINT : liées par le moteur aux instructions qui les citent), mise en
// forme de la sortie texte (COLUMN, SET LINESIZE, PAGESIZE… : `spool.ts`), les autres
// DESCRIBE traduit en requêtes sur le dictionnaire (`describe.ts`), les autres ignorées. Le découpage (une commande par ligne) est fait par `splitStatements`
// (`sqlplusCommand`).

import type { BindKind } from '../types';
import type { ColumnFormat } from './spool';
import { type DescribeTarget, describeTarget } from './describe';
import { sqlplusCommand } from './split';

export type SqlPlus =
  /** PROMPT : texte affiché dans la console. */
  | { kind: 'prompt'; text: string }
  /** EXEC procédure(…) : le bloc PL/SQL à exécuter. */
  | { kind: 'exec'; sql: string }
  /**
   * @fichier, START fichier ; `nested` (@@) : chemin relatif au script qui l'appelle ;
   * `args` : valeurs de &1, &2…
   */
  | { kind: 'run'; path: string; nested: boolean; args: string[] }
  /** DEFINE nom = valeur ; sans valeur : l'afficher ; sans nom : les lister toutes. */
  | { kind: 'define'; name?: string; value?: string }
  /** UNDEFINE nom… */
  | { kind: 'undefine'; names: string[] }
  /** ACCEPT nom [DEFAULT valeur] [PROMPT 'texte'] : valeur demandée à l'utilisateur. */
  | { kind: 'accept'; name: string; prompt?: string; default?: string }
  /**
   * VARIABLE nom type [= valeur] ; sans type : l'afficher ; sans nom : les lister toutes.
   * `invalid` : type non pris en charge (texte écrit).
   */
  | {
      kind: 'variable';
      name?: string;
      type?: { kind: BindKind; size?: number };
      value?: string;
      invalid?: string;
    }
  /** PRINT [nom…] : valeur des variables de liaison (toutes sans nom). */
  | { kind: 'print'; names: string[] }
  /** SHOW USER, SHOW ALL ou SHOW réglage (LINESIZE, AUTOCOMMIT…). */
  | { kind: 'show'; what: 'user' | 'all' | ShowSetting }
  /** SHOW ERRORS [type [schéma.]nom] : erreurs de compilation (du dernier objet créé sans objet). */
  | { kind: 'showErrors'; object?: CompiledObject }
  /** SPOOL fichier [APPEND] : sortie recopiée ; SPOOL OFF : fichier écrit ; SPOOL seul : état. */
  | { kind: 'spool'; action: 'start'; path: string; append: boolean }
  | { kind: 'spool'; action: 'off' | 'status' }
  /**
   * COLUMN nom options ; sans option : l'afficher ; sans nom : les lister toutes. `clear` :
   * réglages de la colonne effacés (avant ceux donnés ensuite).
   */
  | { kind: 'column'; name?: string; format?: ColumnFormat; clear?: boolean }
  /** CLEAR COLUMNS : tous les réglages COLUMN effacés. */
  | { kind: 'clearColumns' }
  /** SET option valeur [option valeur…] ; `ignored` : options sans effet ici, signalées. */
  | { kind: 'set'; options: SetOptions; ignored: string[] }
  /** EXIT, QUIT : fin de l'exécution. */
  | { kind: 'exit' }
  /** DESCRIBE [schéma.]objet : colonnes ou arguments, lus dans le dictionnaire (`describe.ts`). */
  | { kind: 'describe'; target?: DescribeTarget }
  /** WHENEVER SQLERROR EXIT (`stop`) ou CONTINUE. */
  | { kind: 'whenever'; stop: boolean }
  /** SET, SPOOL, REM… : sans effet ici ; `report` : signalée dans la console. */
  | { kind: 'ignored'; report: boolean };

/** Commande SQL*Plus d'une instruction (script Oracle), sinon `null`. */
export function parseSqlPlus(sql: string): SqlPlus | null {
  const text = sql.trim();
  const command = sqlplusCommand(text);
  if (!command) return null;
  const rest = text.replace(/^(@@?|\S+)\s*/, '');
  switch (command) {
    case '@':
    case 'start':
    case 'sta': {
      const [path = '', ...args] = words(rest.replace(/;\s*$/, ''));
      return { kind: 'run', path, args, nested: text.startsWith('@@') };
    }
    case 'define':
    case 'def': {
      const match = /^([^\s=]+)\s*(?:=\s*(.*))?$/s.exec(rest.replace(/;\s*$/, ''));
      if (!match) return { kind: 'define' };
      const value = match[2]?.trim();
      return value === undefined
        ? { kind: 'define', name: match[1] }
        : { kind: 'define', name: match[1], value: unquote(value) };
    }
    case 'undefine':
    case 'undef':
      return { kind: 'undefine', names: words(rest.replace(/;\s*$/, '')) };
    case 'accept':
    case 'acc':
      return accept(rest);
    case 'variable':
    case 'var':
      return variable(rest.replace(/;\s*$/, ''));
    case 'print':
      return {
        kind: 'print',
        names: words(rest.replace(/;\s*$/, '')).map((name) => name.replace(/^:/, '')),
      };
    case 'prompt':
    case 'pro':
      return { kind: 'prompt', text: rest };
    case 'exec':
    case 'execute':
      return { kind: 'exec', sql: `BEGIN ${rest.replace(/;\s*$/, '')}; END;` };
    case 'exit':
    case 'quit':
      return { kind: 'exit' };
    case 'desc':
    case 'descr':
    case 'descri':
    case 'describ':
    case 'describe': {
      const target = describeTarget(rest);
      return target ? { kind: 'describe', target } : { kind: 'describe' };
    }
    case 'whenever': {
      // WHENEVER OSERROR : sans objet ici.
      const [what = '', action = ''] = rest.toLowerCase().split(/\s+/);
      return what === 'sqlerror'
        ? { kind: 'whenever', stop: action === 'exit' }
        : { kind: 'ignored', report: false };
    }
    case 'rem':
    case 'remark':
      return { kind: 'ignored', report: false };
    case 'spool':
    case 'spo': {
      const [path = '', option = ''] = words(rest.replace(/;\s*$/, ''));
      if (!path) return { kind: 'spool', action: 'status' };
      if (/^(off|out)$/i.test(path)) return { kind: 'spool', action: 'off' };
      return { kind: 'spool', action: 'start', path, append: /^app/i.test(option) };
    }
    case 'column':
    case 'col':
      return column(rest.replace(/;\s*$/, ''));
    case 'clear':
    case 'cl':
      if (/^col/i.test(rest)) return { kind: 'clearColumns' };
      return { kind: 'ignored', report: false };
    case 'set':
      return set(rest.replace(/;\s*$/, ''));
    case 'show':
    case 'sho': {
      const match = /^err(?:o(?:r(?:s)?)?)?(?:\s+(.+?))?\s*;?$/is.exec(rest);
      if (match) {
        if (!match[1]) return { kind: 'showErrors' };
        const object = objectName(match[1]);
        return object ? { kind: 'showErrors', object } : { kind: 'showErrors' };
      }
      const word = (words(rest.replace(/;\s*$/, ''))[0] ?? '').toLowerCase();
      if (word === 'user' || word === 'all') return { kind: 'show', what: word };
      const setting = SHOW_SETTINGS.find(([full, min]) => abbreviates(word, full, min));
      if (setting) return { kind: 'show', what: setting[0] };
      break;
    }
  }
  // Erreurs de compilation signalées à la création (SHOW ERRORS a son propre traitement).
  const silent = /^sho(w)?\s+err/i.test(text);
  return { kind: 'ignored', report: !silent };
}

/** Mots d'une commande, ceux entre guillemets (simples ou doubles) gardés entiers. */
function words(text: string): string[] {
  return [...text.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
}

/** Valeur sans ses guillemets. */
function unquote(value: string) {
  const match = /^"(.*)"$|^'(.*)'$/s.exec(value.trim());
  return match ? (match[1] ?? match[2]) : value.trim();
}

/** Objet PL/SQL ou vue, comme ALL_ERRORS le désigne (noms en majuscules hors guillemets). */
export interface CompiledObject {
  type: string;
  owner?: string;
  name: string;
}

const OBJECT_TYPES =
  /^(procedure|function|trigger|view|package\s+body|package|type\s+body|type|java\s+source|java\s+class|dimension)\s+(.+)$/is;

/** `type [schéma.]nom` (SHOW ERRORS, CREATE …) ; `null` sans type reconnu. */
function objectName(text: string): CompiledObject | null {
  const match = OBJECT_TYPES.exec(text.trim());
  if (!match) return null;
  const type = match[1].toUpperCase().replace(/\s+/g, ' ');
  // Nom, éventuellement qualifié et entre guillemets, jusqu'à un espace, `(` ou `;`.
  const parts = /^((?:"[^"]+"|[^\s."(;]+)(?:\.(?:"[^"]+"|[^\s."(;]+))?)/.exec(match[2].trim());
  if (!parts) return null;
  const names = parts[1]
    .match(/"[^"]+"|[^."]+/g)!
    .map((part) => (part.startsWith('"') ? part.slice(1, -1) : part.toUpperCase()));
  const name = names.pop()!;
  return names.length ? { type, owner: names[0], name } : { type, name };
}

/** Objet créé par une instruction CREATE [OR REPLACE] (pour SHOW ERRORS), sinon `null`. */
export function compiledObject(sql: string): CompiledObject | null {
  // Commentaires de tête sautés un à un (une expression régulière répétée peut ralentir).
  sql = sql.trimStart();
  while (sql.startsWith('--') || sql.startsWith('/*')) {
    const line = sql.startsWith('--');
    const end = sql.indexOf(line ? '\n' : '*/');
    if (end < 0) return null;
    sql = sql.slice(end + (line ? 1 : 2)).trimStart();
  }
  const match =
    /^\s*create\s+(?:or\s+replace\s+)?(?:(?:non)?editionable\s+)?(?:(?:no)?force\s+)?(?:editioning\s+)?([\s\S]+)$/i.exec(
      sql,
    );
  return match ? objectName(match[1]) : null;
}

const BIND_TYPE =
  /^(number|binary_float|binary_double|varchar2|nvarchar2|char|nchar|clob|nclob|refcursor)\s*(?:\(\s*(\d+)\s*(?:char|byte)?\s*\))?$/i;

/** VARIABLE nom [type [= valeur]] (valeur : Oracle 12.2 et suivants). */
function variable(rest: string): SqlPlus {
  const match = /^(\S+)\s*([^=]*?)\s*(?:=\s*(.*))?$/s.exec(rest.trim());
  if (!match) return { kind: 'variable' };
  const [, name, typeText, valueText] = match;
  if (!typeText) return { kind: 'variable', name };
  const type = BIND_TYPE.exec(typeText);
  if (!type) return { kind: 'variable', name, invalid: typeText };
  const kind = type[1].toLowerCase().replace('_', '-') as BindKind;
  return {
    kind: 'variable',
    name,
    type: type[2] ? { kind, size: Number(type[2]) } : { kind },
    ...(valueText === undefined ? {} : { value: unquote(valueText) }),
  };
}

/** Options de SET prises en compte. */
export interface SetOptions {
  /** DEFINE (et SCAN) : OFF (`null`), ON (`&`) ou caractère de substitution. */
  define?: string | null;
  linesize?: number;
  pagesize?: number;
  heading?: boolean;
  null?: string;
  colsep?: string;
  feedback?: boolean;
  /** AUTOCOMMIT : ON, IMMEDIATE ou n > 0 (validation automatique), OFF ou 0 (manuelle). */
  autocommit?: boolean;
}

/** `word` abrège `full` (au moins `min` lettres), comme les options de SQL*Plus. */
const abbreviates = (word: string, full: string, min: number) =>
  word.length >= min && full.startsWith(word);

/** Réglages que SHOW affiche (SHOW ALL : tous, dans cet ordre), avec leur abréviation minimale. */
export const SHOW_SETTINGS = [
  ['autocommit', 4],
  ['colsep', 4],
  ['define', 3],
  ['feedback', 4],
  ['heading', 3],
  ['linesize', 3],
  ['null', 4],
  ['pagesize', 5],
  ['serveroutput', 9],
  ['spool', 3],
] as const;

export type ShowSetting = (typeof SHOW_SETTINGS)[number][0];

/** Options de SET sans objet ici, ignorées sans message. */
const SILENT_SET: [string, number][] = [
  ['verify', 3],
  ['concat', 3],
  ['echo', 4],
  ['termout', 4],
  ['trimspool', 5],
  ['trimout', 5],
  ['timing', 4],
  ['time', 4],
  ['sqlblanklines', 5],
  ['tab', 3],
  ['wrap', 3],
  ['newpage', 4],
  ['arraysize', 3],
  ['pause', 3],
];

/** Mots qui suivent SET SERVEROUTPUT ON : SIZE n, UNLIMITED, FORMAT WRAPPED… */
const SERVEROUTPUT_ARGS =
  /^(on|off|size|unl(imited)?|\d+|for(mat)?|wra(pped)?|wor(d_wrapped)?|tru(ncated)?)$/i;

const onOff = (value = '') => !/^(off|0)$/i.test(value);

/** SET option valeur [option valeur…]. */
function set(rest: string): SqlPlus {
  const tokens = words(rest);
  const options: SetOptions = {};
  const ignored: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const word = tokens[i].toLowerCase();
    if (abbreviates(word, 'serveroutput', 9)) {
      // DBMS_OUTPUT toujours relevé.
      while (i + 1 < tokens.length && SERVEROUTPUT_ARGS.test(tokens[i + 1])) i++;
      continue;
    }
    const value = tokens[++i];
    if (abbreviates(word, 'define', 3) || word === 'scan') {
      const lower = (value ?? '').toLowerCase();
      options.define =
        lower === 'off' ? null : lower === 'on' || (value ?? '').length !== 1 ? '&' : value;
    } else if (abbreviates(word, 'linesize', 3))
      options.linesize = Math.max(1, Number(value) || 80);
    else if (abbreviates(word, 'pagesize', 5)) options.pagesize = Math.max(0, Number(value) || 0);
    else if (abbreviates(word, 'heading', 3)) options.heading = onOff(value);
    else if (word === 'null') options.null = value ?? '';
    else if (abbreviates(word, 'colsep', 4)) options.colsep = value ?? ' ';
    else if (abbreviates(word, 'feedback', 4)) options.feedback = onOff(value);
    else if (abbreviates(word, 'autocommit', 4)) options.autocommit = onOff(value);
    else if (!SILENT_SET.some(([full, min]) => abbreviates(word, full, min)))
      ignored.push(tokens[i - 1].toUpperCase());
  }
  return { kind: 'set', options, ignored };
}

/** COLUMN [nom [options…]]. */
function column(rest: string): SqlPlus {
  const [name, ...tokens] = words(rest);
  if (!name) return { kind: 'column' };
  if (tokens.length === 0) return { kind: 'column', name };
  const format: ColumnFormat = {};
  let clear = false;
  for (let i = 0; i < tokens.length; i++) {
    const word = tokens[i].toLowerCase();
    if (abbreviates(word, 'heading', 3)) format.heading = tokens[++i] ?? '';
    else if (abbreviates(word, 'format', 3)) format.format = tokens[++i];
    else if (abbreviates(word, 'noprint', 5)) format.noprint = true;
    else if (abbreviates(word, 'print', 3)) format.noprint = false;
    else if (abbreviates(word, 'null', 3)) format.null = tokens[++i] ?? '';
    else if (abbreviates(word, 'new_value', 5) || abbreviates(word, 'old_value', 5))
      format.newValue = tokens[++i];
    else if (abbreviates(word, 'truncated', 3)) format.truncated = true;
    else if (abbreviates(word, 'wrapped', 3) || abbreviates(word, 'word_wrapped', 3))
      format.truncated = false;
    else if (abbreviates(word, 'clear', 3)) clear = true;
    else if (word === 'on') format.off = false;
    else if (word === 'off') format.off = true;
    // JUSTIFY, LIKE, ALIAS, ENTMAP : leur argument est sauté.
    else if (/^(jus|like|ali|ent)/.test(word)) i++;
  }
  return clear ? { kind: 'column', name, format, clear } : { kind: 'column', name, format };
}

/** ACCEPT nom [NUM|CHAR|DATE] [FOR[MAT] f] [DEF[AULT] d] [PROMPT 'texte' | NOPR[OMPT]] [HIDE]. */
function accept(rest: string): SqlPlus {
  const [name = '', ...options] = words(rest.replace(/;\s*$/, ''));
  const result: SqlPlus = { kind: 'accept', name };
  for (let i = 0; i < options.length; i++) {
    const option = options[i].toLowerCase();
    if (/^pro(m(pt?)?)?$/.test(option)) result.prompt = options[++i];
    else if (/^def(a(u(lt?)?)?)?$/.test(option)) result.default = options[++i];
    else if (/^for(m(at?)?)?$/.test(option)) i++;
  }
  return result;
}

const isAbsolute = (path: string) => /^([a-zA-Z]:)?[\\/]/.test(path);

/** Dossier d'un chemin (`null` sans dossier). */
export function directoryOf(path: string): string | null {
  const end = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return end > 0 ? path.slice(0, end) : end === 0 ? path.slice(0, 1) : null;
}

/**
 * Chemin complet d'un script appelé, comme SQL*Plus : `.sql` ajouté sans extension, chemin
 * relatif résolu depuis `base` (dossier du script appelant ou de la feuille) ; `null` si
 * aucun dossier ne permet de le résoudre.
 */
export function resolveScript(path: string, base: string | null, extension = 'sql'): string | null {
  const name = path.split(/[\\/]/).pop() ?? '';
  const file = name.includes('.') ? path : `${path}.${extension}`;
  if (isAbsolute(file)) return file;
  if (!base) return null;
  const separator = base.includes('\\') && !base.includes('/') ? '\\' : '/';
  return `${base.replace(/[\\/]$/, '')}${separator}${file.replace(/^\.[\\/]/, '')}`;
}
