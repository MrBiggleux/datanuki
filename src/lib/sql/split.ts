import type { Dialect } from './dialect';

/** Instruction d'un script : texte et position dans la feuille. */
export interface Statement {
  /** Début (premier caractère utile) et fin (avant le séparateur), en index du texte. */
  from: number;
  to: number;
  text: string;
}

/**
 * Découpe un script en instructions, comme SQL Developer ou SSMS :
 * - `;` sépare les instructions, sauf dans les chaînes, identifiants entre guillemets ou
 *   crochets, commentaires et chaînes `$tag$…$tag$` de PostgreSQL ;
 * - SQL Server : une ligne `GO` sépare les lots ; une procédure, une fonction, un
 *   déclencheur, une vue, un bloc BEGIN … END ou un lot qui commence par DECLARE (ses
 *   variables n'existent que dans le lot) va jusqu'au `GO` suivant ;
 * - Oracle : un bloc PL/SQL (BEGIN, DECLARE, CREATE PROCEDURE/PACKAGE/…) va jusqu'à une
 *   ligne `/` ; une commande SQL*Plus (PROMPT, SET, SPOOL, EXEC… : `sqlplusCommand`) tient
 *   sur sa ligne, sans `;` ;
 * - SQLite : un CREATE TRIGGER va jusqu'au `END;`.
 * - MySQL / MariaDB : `DELIMITER` change le séparateur (comme le client `mysql`) ; sans lui,
 *   une procédure, une fonction, un déclencheur ou un évènement va jusqu'au `END` de son bloc
 *   BEGIN ; `#` commence un commentaire, `\` échappe dans les chaînes.
 * - Sans `;` (comme SQL Developer ou DataGrip), hors bloc et hors parenthèses : une **ligne
 *   vide** termine l'instruction, sauf si ce qui précède appelle une suite (virgule, AND,
 *   FROM…) ou si ce qui suit en est une (FROM, WHERE, JOIN, UNION…) ; une **ligne qui commence
 *   par une nouvelle instruction** (SELECT, INSERT, UPDATE, DELETE, WITH…) aussi, sauf
 *   `INSERT INTO t … SELECT`, `CREATE … AS SELECT`, `WITH x AS (…) SELECT`, `IF … SELECT`…
 *   La règle de la ligne vide se désactive (`SplitOptions.blankLines`, réglage
 *   `blankLineSplit`) : comme Toad sans « ligne vide = fin d'instruction », une ligne vide
 *   n'est alors qu'un blanc.
 */
/**
 * Commande SQL*Plus d'une ligne de script Oracle (mot-clé en minuscules, `@` pour un script
 * appelé), sinon `null`. Exécutée par l'interface (`parseSqlPlus` de `sqlplus.ts`) ; même
 * liste que `sqlplus` du pilote Oracle.
 */
export function sqlplusCommand(line: string): string | null {
  const text = line.trim();
  if (text.startsWith('@')) return '@';
  // `$ commande` (Windows) et `! commande` (Unix) : abréviations de HOST.
  if (text.startsWith('$') || text.startsWith('!')) return 'host';
  const [word = '', next = ''] = text.toLowerCase().split(/\s+/);
  // SET TRANSACTION, SET ROLE, SET CONSTRAINTS : du SQL.
  if (word === 'set' && /^(transaction|role|constraints?)$/.test(next)) return null;
  return SQLPLUS_COMMANDS.has(word) ? word : null;
}

/** Délimiteurs fermants des chaînes q'[…]' d'Oracle (les autres se ferment par eux-mêmes). */
const Q_CLOSERS: Record<string, string> = { '[': ']', '(': ')', '{': '}', '<': '>' };

const SQLPLUS_COMMANDS = new Set([
  'prompt',
  'pro',
  'rem',
  'remark',
  'exec',
  'execute',
  'set',
  'spool',
  'spo',
  'show',
  'sho',
  'define',
  'def',
  'undefine',
  'undef',
  'whenever',
  'column',
  'col',
  'ttitle',
  'btitle',
  'break',
  'compute',
  'clear',
  'cl',
  'pause',
  'host',
  'connect',
  'conn',
  'disconnect',
  'disc',
  'accept',
  'acc',
  'variable',
  'var',
  'print',
  'timing',
  'start',
  'sta',
  'exit',
  'quit',
  'desc',
  'descr',
  'descri',
  'describ',
  'describe',
]);

/** Mots qui commencent une instruction (en tête de ligne : fin de la précédente). */
const STARTERS = new Set([
  'select',
  'insert',
  'update',
  'delete',
  'merge',
  'with',
  'create',
  'alter',
  'drop',
  'truncate',
  'grant',
  'revoke',
  'call',
  'exec',
  'execute',
  'commit',
  'rollback',
  'declare',
  'begin',
  'comment',
  'analyze',
  'vacuum',
  'explain',
  'replace',
  'upsert',
  'show',
  'use',
]);

/** Dernier élément qui appelle une suite : l'instruction continue après une ligne vide. */
const CONTINUES_AFTER = new Set([
  ...',(+-*/=<>|.%&^~!:'.split(''),
  ...(
    'select from where and or not join on by in as set values into union all intersect ' +
    'except minus having group order inner left right full outer cross case when then else ' +
    'between like ilike is distinct top with insert update delete merge using for exists ' +
    'table view returning output partition over limit offset fetch escape any some apply ' +
    'lateral natural unique index procedure function trigger replace create alter drop ' +
    'grant revoke exec execute call explain'
  ).split(' '),
]);

/** Début de la suite d'une instruction : après une ligne vide, elle continue. */
const CONTINUES_BEFORE = new Set([
  ...',)+-*/=<>|.%&^'.split(''),
  ...(
    'from where and or join inner left right full cross outer on group order having union ' +
    'intersect except minus set values when then else end as limit offset fetch returning ' +
    'output into using natural lateral apply window qualify connect start pivot unpivot for ' +
    'partition over escape like ilike between in is not'
  ).split(' '),
]);

/** Premiers mots après lesquels SELECT, WITH ou VALUES en tête de ligne font partie de l'instruction. */
const QUERY_INSIDE = new Set([
  'insert',
  'create',
  'alter',
  'replace',
  'merge',
  'upsert',
  'explain',
]);

/** Instructions dont la ligne suivante appartient encore à elles (droits, flux de contrôle). */
const NEVER_SPLIT_AFTER = new Set(['grant', 'revoke', 'if', 'else', 'while', 'explain']);

/** Options du découpage. */
export interface SplitOptions {
  /** Une ligne vide termine une instruction sans `;` (voir `splitStatements`). */
  blankLines: boolean;
}

/** Options par défaut : celles des réglages (`store/settings.ts`), sinon la ligne vide compte. */
let defaults: SplitOptions = { blankLines: true };

/** Options du découpage par défaut, suivies par les réglages (comme `setKeymap`). */
export function setSplitOptions(options: SplitOptions) {
  defaults = options;
}

export function splitStatements(
  text: string,
  dialect: Dialect,
  options: SplitOptions = defaults,
): Statement[] {
  const statements: Statement[] = [];
  let hasContent = false;
  let firstContent = -1;
  // Premiers mots de l'instruction (pour reconnaître les blocs) et dernier mot lu.
  let words: string[] = [];
  let lastWord = '';
  let beginBlock = false;
  // MySQL : profondeur des blocs BEGIN / CASE … END d'une routine, séparateur courant.
  let depth = 0;
  let afterEnd = false;
  let delimiter = ';';
  // Parenthèses ouvertes et dernier élément utile (mot en minuscules, ou ponctuation) : une
  // instruction sans `;` ne se coupe qu'entière (`implicitEnd`).
  let parens = 0;
  let lastSig = '';
  let i = 0;
  const n = text.length;

  const finish = (end: number) => {
    if (hasContent) {
      let to = end;
      while (to > firstContent && /\s/.test(text[to - 1])) to--;
      statements.push({ from: firstContent, to, text: text.slice(firstContent, to) });
    }
    hasContent = false;
    firstContent = -1;
    words = [];
    lastWord = '';
    beginBlock = false;
    depth = 0;
    afterEnd = false;
    parens = 0;
    lastSig = '';
  };

  /**
   * Fin d'instruction sans `;` au début de la ligne `at` : ligne vide entre deux instructions
   * complètes, ou ligne qui commence une nouvelle instruction.
   */
  const implicitEnd = (at: number): boolean => {
    if (!hasContent || parens > 0 || delimiter !== ';' || blockMode()) return false;
    if (CONTINUES_AFTER.has(lastSig) || NEVER_SPLIT_AFTER.has(words[0] ?? '')) return false;
    let lineEnd = text.indexOf('\n', at);
    if (lineEnd < 0) lineEnd = n;
    const line = text.slice(at, lineEnd).trim();
    if (line === '') {
      // Ligne vide sans effet (réglage) : l'instruction continue.
      if (!options.blankLines) return false;
      // Ce qui suit les lignes vides : la suite de l'instruction, ou une autre.
      const rest = text.slice(lineEnd).trimStart();
      if (!rest || rest.startsWith('--') || rest.startsWith('/*')) return true;
      const next = /^[A-Za-z_]+/.exec(rest)?.[0].toLowerCase() ?? rest[0];
      return !CONTINUES_BEFORE.has(next);
    }
    const first = /^[A-Za-z_]+/.exec(line)?.[0].toLowerCase();
    if (!first || !STARTERS.has(first)) return false;
    // SQL*Plus EXEC (Oracle) : déjà une commande d'une ligne.
    if (dialect === 'plsql' && (first === 'exec' || first === 'execute')) return false;
    // Corps d'une routine créée (CREATE FUNCTION … RETURNS INT puis BEGIN, DECLARE).
    if (
      (first === 'begin' || first === 'declare') &&
      (words[0] === 'create' || words[0] === 'alter')
    )
      return false;
    // INSERT INTO t (…) SELECT, CREATE … AS SELECT, WITH x AS (…) SELECT.
    if (
      (first === 'select' || first === 'with' || first === 'values') &&
      (QUERY_INSIDE.has(words[0] ?? '') || lastSig === ')')
    )
      return false;
    return true;
  };

  const blockMode = () => {
    const [a, b, c, d] = words;
    const created = (kinds: string[], skip: string[]) => {
      if (a !== 'create' && a !== 'alter') return false;
      let k = 1;
      while (k < words.length && skip.includes(words[k])) k++;
      return kinds.includes(words[k]);
    };
    switch (dialect) {
      case 'plsql':
        return (
          a === 'begin' ||
          a === 'declare' ||
          created(
            ['procedure', 'function', 'package', 'trigger', 'type'],
            ['or', 'replace', 'editionable', 'noneditionable'],
          )
        );
      case 'tsql':
        return (
          beginBlock ||
          a === 'declare' ||
          created(['procedure', 'proc', 'function', 'trigger', 'view'], ['or', 'alter'])
        );
      case 'sqlite':
        // CREATE [TEMP] TRIGGER : le `;` ne termine qu'après END.
        return (
          a === 'create' &&
          (b === 'trigger' || ((b === 'temp' || b === 'temporary') && c === 'trigger')) &&
          lastWord !== 'end' &&
          d !== undefined
        );
      case 'mysql':
        return depth > 0;
      default:
        return false;
    }
  };

  /** MySQL : CREATE [DEFINER = …] PROCEDURE | FUNCTION | TRIGGER | EVENT. */
  const mysqlRoutine = () =>
    words[0] === 'create' &&
    !['table', 'view', 'index', 'database', 'schema', 'user'].includes(words[1]) &&
    words.slice(1, 6).some((w) => ['procedure', 'function', 'trigger', 'event'].includes(w));

  /** Ligne séparatrice (`GO`, `/`) commençant en `at` : renvoie la fin de la ligne. */
  const separatorLine = (at: number): number | null => {
    if (dialect !== 'tsql' && dialect !== 'plsql' && dialect !== 'mysql') return null;
    let end = text.indexOf('\n', at);
    if (end < 0) end = n;
    const line = text.slice(at, end).trim();
    if (dialect === 'tsql' && /^go(\s+\d+)?$/i.test(line)) return end;
    if (dialect === 'plsql' && line === '/') return end;
    if (dialect === 'mysql') {
      const change = /^delimiter\s+(\S+)/i.exec(line);
      if (change) {
        delimiter = change[1];
        return end;
      }
    }
    return null;
  };

  const content = (at: number) => {
    if (!hasContent) {
      hasContent = true;
      firstContent = at;
    }
  };

  while (i < n) {
    const ch = text[i];
    const next = text[i + 1];

    // Début de ligne : séparateur de lot ou de bloc.
    if (i === 0 || text[i - 1] === '\n') {
      const end = separatorLine(i);
      if (end !== null) {
        finish(i);
        i = end + 1;
        continue;
      }
      // Sans `;` : ligne vide, ou nouvelle instruction en tête de ligne.
      if (implicitEnd(i)) finish(i);
      // Oracle : commande SQL*Plus en tête d'instruction, jusqu'à la fin de sa ligne.
      if (dialect === 'plsql' && !hasContent) {
        let lineEnd = text.indexOf('\n', i);
        if (lineEnd < 0) lineEnd = n;
        const line = text.slice(i, lineEnd);
        if (line.trim() && sqlplusCommand(line)) {
          content(i + line.length - line.trimStart().length);
          finish(lineEnd);
          i = lineEnd + 1;
          continue;
        }
      }
    }

    if ((ch === '-' && next === '-') || (ch === '#' && dialect === 'mysql')) {
      const end = text.indexOf('\n', i);
      i = end < 0 ? n : end;
      continue;
    }
    if (ch === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? n : end + 2;
      continue;
    }
    // Séparateur choisi par DELIMITER (MySQL) : `//`, `$$`…
    if (delimiter !== ';' && text.startsWith(delimiter, i)) {
      finish(i);
      i += delimiter.length;
      continue;
    }
    // Oracle : chaîne q'…' (et nq'…'), délimiteur au choix ([, (, {, < fermés par leur pendant,
    // tout autre caractère par lui-même) : `q'/a'b/'` ne se termine qu'à `/'`, une apostrophe
    // à l'intérieur ne ferme rien (installation d'utPLSQL : `q'/(\'|\||…/'`).
    if (dialect === 'plsql' && /[qQnN]/.test(ch) && !/[A-Za-z0-9_$#]/.test(text[i - 1] ?? '')) {
      const quote = /[nN]/.test(ch) && /[qQ]/.test(next ?? '') ? i + 2 : i + 1;
      if (quote <= i + 2 && /[qQ]/.test(text[quote - 1]) && text[quote] === "'" && quote + 1 < n) {
        const delimiter = text[quote + 1];
        const closing = (Q_CLOSERS[delimiter] ?? delimiter) + "'";
        const end = text.indexOf(closing, quote + 2);
        content(i);
        i = end < 0 ? n : end + closing.length;
        lastWord = '';
        lastSig = "'";
        continue;
      }
    }
    if (ch === "'" || ch === '"' || (ch === '[' && dialect === 'tsql') || ch === '`') {
      content(i);
      const close = ch === '[' ? ']' : ch;
      let j = i + 1;
      while (j < n) {
        if (text[j] === '\\' && (dialect === 'mysql' || dialect === 'soql') && ch !== '`') {
          j += 2;
          continue;
        }
        if (text[j] === close) {
          // Guillemet doublé : caractère échappé.
          if (text[j + 1] === close) {
            j += 2;
            continue;
          }
          break;
        }
        j++;
      }
      i = j + 1;
      lastWord = '';
      lastSig = ch;
      continue;
    }
    if (ch === '$' && dialect === 'postgres') {
      const tag = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(text.slice(i, i + 64));
      if (tag) {
        content(i);
        const end = text.indexOf(tag[0], i + tag[0].length);
        i = end < 0 ? n : end + tag[0].length;
        lastSig = '$';
        continue;
      }
    }
    if (/[A-Za-z_]/.test(ch)) {
      content(i);
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_$#]/.test(text[j])) j++;
      const word = text.slice(i, j).toLowerCase();
      if (words.length < 8) words.push(word);
      if (dialect === 'mysql' && mysqlRoutine()) {
        // Le mot qui suit END (END IF, END CASE…) n'ouvre pas de bloc.
        if (afterEnd) afterEnd = false;
        else if (word === 'begin' || word === 'case') depth++;
        else if (word === 'end' && depth > 0) {
          // END IF, END LOOP… ferment des blocs non comptés ; END et END CASE, si.
          const following = /^\s*([A-Za-z]+)/.exec(text.slice(j, j + 40))?.[1]?.toLowerCase();
          if (!['if', 'loop', 'while', 'repeat'].includes(following ?? '')) depth--;
          afterEnd = true;
        }
      }
      if (dialect === 'tsql' && word === 'begin' && !beginBlock) {
        const following = /^\s*([A-Za-z]+)/.exec(text.slice(j, j + 40))?.[1]?.toLowerCase();
        beginBlock = !['tran', 'transaction', 'distributed'].includes(following ?? '');
      }
      lastWord = word;
      lastSig = word;
      i = j;
      continue;
    }
    if (ch === ';' && delimiter === ';') {
      afterEnd = false;
      if (!blockMode()) {
        finish(i);
        i++;
        continue;
      }
      lastWord = '';
      i++;
      continue;
    }
    if (!/\s/.test(ch)) {
      content(i);
      lastWord = '';
      lastSig = ch;
      if (ch === '(') parens++;
      else if (ch === ')' && parens > 0) parens--;
    }
    i++;
  }
  finish(n);
  return statements;
}

/**
 * Instruction à exécuter pour une position du curseur : celle qui le contient, sinon celle
 * qui se termine juste avant sur la même ligne (curseur après le `;`), sinon la suivante.
 */
export function statementAt(statements: Statement[], text: string, pos: number) {
  const inside = statements.find((s) => pos >= s.from && pos <= s.to);
  if (inside) return inside;
  const before = statements.filter((s) => s.to <= pos).at(-1);
  if (before && !text.slice(before.to, pos).includes('\n')) return before;
  // Curseur sur une ligne vide entre deux instructions : la précédente si elle est collée
  // au-dessus, sinon la suivante.
  if (before && !/\n\s*\n/.test(text.slice(before.to, pos))) return before;
  return statements.find((s) => s.from >= pos) ?? before ?? null;
}

/**
 * Script lisible et ré-exécutable fait d'instructions sans séparateur : `;` après chacune
 * (sauf si elle en finit déjà une, comme le `END;` d'un bloc), bloc PL/SQL suivi de `/`,
 * lot SQL Server qui déclare des variables suivi de `GO` (ré-exécuté d'un seul tenant).
 */
export function joinStatements(statements: string[], dialect: Dialect): string {
  return statements
    .map((s) => {
      if (dialect === 'plsql' && /^\s*(declare|begin)\b/i.test(s)) return `${s}\n/`;
      // Commande SQL*Plus (VARIABLE, PRINT…) : une ligne, sans `;`.
      if (dialect === 'plsql' && sqlplusCommand(s)) return s;
      const terminated = /;\s*$/.test(s) ? s : `${s};`;
      return dialect === 'tsql' && /^\s*declare\b/i.test(s) ? `${terminated}\nGO` : terminated;
    })
    .join('\n\n');
}
