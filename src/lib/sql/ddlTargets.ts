// Objets touchés par une instruction DDL tapée dans une feuille (CREATE, ALTER, DROP, COMMENT…) :
// de quoi relire dans l'arborescence les seuls dossiers concernés. Une lecture par jetons, sans
// analyse complète : une instruction inconnue ne touche rien, et l'arborescence reste telle
// quelle. Sans état et testé (`ddlTargets.test.ts`).

import type { ObjectKind, Provider } from '../types';
import { tokenize } from './outline';

export interface DdlTarget {
  /** Catégories de l'arborescence à relire. */
  kinds: ObjectKind[];
  /** Schéma tel qu'il est écrit (guillemets compris) ; absent : le schéma courant. */
  schema?: string;
  /** Nom tel qu'il est écrit ; absent quand toute la catégorie est concernée. */
  name?: string;
  /** Table dont les colonnes, index, clés et déclencheurs ont changé, telle qu'écrite. */
  table?: string;
  /** La table n'existe plus sous ce nom (supprimée ou renommée). */
  gone?: boolean;
  /** Oracle : les objets qui en dépendent peuvent être devenus invalides. */
  dependents?: boolean;
  /** Un schéma ou une base a été créé, modifié ou supprimé. */
  schemas?: boolean;
}

type Tokens = ReturnType<typeof tokenize>;

const KINDS: Record<string, ObjectKind> = {
  TABLE: 'table',
  VIEW: 'view',
  INDEX: 'index',
  TRIGGER: 'trigger',
  FUNCTION: 'function',
  AGGREGATE: 'function',
  MACRO: 'function',
  PROCEDURE: 'procedure',
  PROC: 'procedure',
  PACKAGE: 'package',
  SEQUENCE: 'sequence',
  TYPE: 'type',
  DOMAIN: 'type',
  SYNONYM: 'synonym',
  EVENT: 'event',
};

/** Mots qui désignent un schéma, au sens de l'arborescence. */
const SCHEMA_WORDS = new Set(['SCHEMA', 'DATABASE', 'USER']);

/** Objets dont le changement invalide ceux qui s'en servent (Oracle). */
const REFERENCED = new Set<ObjectKind>([
  'table',
  'view',
  'materialized-view',
  'package',
  'procedure',
  'function',
  'type',
  'synonym',
  'sequence',
]);

/** Jetons lus au plus entre CREATE et la sorte d'objet (OR REPLACE, DEFINER = …, UNIQUE). */
const MAX_OPTIONS = 14;

interface Name {
  schema?: string;
  name: string;
  /** Jeton suivant. */
  next: number;
}

/** Nom qualifié à partir du jeton `k` : `nom`, `schéma.nom`, `base.schéma.nom`, `base..nom`. */
function nameAt(tokens: Tokens, k: number): Name | null {
  const parts: string[] = [];
  for (;;) {
    const token = tokens[k];
    if (!token || (token.kind !== 'word' && token.kind !== 'quoted')) return null;
    parts.push(token.text);
    k++;
    const dot = tokens[k]?.text;
    if (dot !== '.' && dot !== '..') break;
    if (dot === '..') parts.push('');
    k++;
  }
  const name = parts.pop()!;
  const schema = parts.pop();
  return { ...(schema ? { schema } : {}), name, next: k };
}

/** Saute IF EXISTS, IF NOT EXISTS, CONCURRENTLY et ONLY devant un nom. */
function skipOptions(tokens: Tokens, k: number) {
  for (;;) {
    const up = tokens[k]?.up;
    if (up === 'IF') k += tokens[k + 1]?.up === 'NOT' ? 3 : 2;
    else if (up === 'CONCURRENTLY' || up === 'ONLY' || up === 'ONLINE') k++;
    else return k;
  }
}

/** Table temporaire d'une session (`#t`, TEMP) : absente de l'arborescence. */
const isTemporary = (name: string) => /^\[?#/.test(name);

const has = (tokens: Tokens, from: number, ...words: string[]) =>
  tokens.slice(from).some((token) => words.includes(token.up));

/** Nom qui suit ON (table d'un index, d'un déclencheur). */
function onTable(tokens: Tokens, from: number): Name | null {
  const on = tokens.findIndex((token, i) => i >= from && token.up === 'ON');
  return on < 0 ? null : nameAt(tokens, skipOptions(tokens, on + 1));
}

/** Instruction qui commence au jeton `start` par CREATE, ALTER ou DROP. */
function changeAt(tokens: Tokens, start: number, provider: Provider): DdlTarget[] {
  const verb = tokens[start].up;
  // ALTER et DROP sont suivis de la sorte d'objet ; CREATE peut l'être d'options.
  const last = start + (verb === 'CREATE' ? MAX_OPTIONS : 3);
  let k = start + 1;
  let temporary = false;
  while (k <= last && tokens[k] && !KINDS[tokens[k].up] && !SCHEMA_WORDS.has(tokens[k].up)) {
    if (tokens[k].text === '(') return [];
    if (tokens[k].up === 'TEMP' || tokens[k].up === 'TEMPORARY')
      temporary = provider !== 'oracle' || tokens[k - 1].up === 'PRIVATE';
    k++;
  }
  const word = tokens[k];
  if (!word || k > last || temporary) return [];
  if (SCHEMA_WORDS.has(word.up)) {
    // `ALTER DATABASE …` règle surtout la base elle-même : rien à relire.
    return verb === 'ALTER' && word.up === 'DATABASE' ? [] : [{ kinds: [], schemas: true }];
  }
  let kind = KINDS[word.up];
  if (kind === 'view' && tokens[k - 1].up === 'MATERIALIZED') kind = 'materialized-view';
  if (kind === 'trigger' && tokens[k - 1].up === 'EVENT') return [];
  const body = (kind === 'package' || kind === 'type') && tokens[k + 1]?.up === 'BODY';
  if (body) k++;
  k = skipOptions(tokens, k + 1);
  const found: DdlTarget[] = [];
  // DROP TABLE a, b : plusieurs noms.
  for (;;) {
    const named = nameAt(tokens, k);
    if (!named || isTemporary(named.name)) break;
    found.push(describe(tokens, provider, verb, kind, named, body));
    if (verb !== 'DROP' || tokens[named.next]?.text !== ',') break;
    k = named.next + 1;
  }
  return found;
}

function describe(
  tokens: Tokens,
  provider: Provider,
  verb: string,
  kind: ObjectKind,
  named: Name,
  body: boolean,
): DdlTarget {
  const kinds: ObjectKind[] = [kind];
  const target: DdlTarget = {
    kinds,
    ...(named.schema ? { schema: named.schema } : {}),
    name: named.name,
  };
  if (kind === 'table') {
    target.table = named.name;
    // Index des clés et séquences des colonnes viennent et partent avec leur table.
    if (verb !== 'ALTER') kinds.push('index', 'sequence');
    else if (has(tokens, named.next, 'CONSTRAINT', 'PRIMARY', 'UNIQUE', 'INDEX', 'MOVE'))
      kinds.push('index');
    if (verb === 'DROP' || (verb === 'ALTER' && has(tokens, named.next, 'TRIGGER', 'TRIGGERS')))
      kinds.push('trigger');
    if (verb === 'DROP' && has(tokens, named.next, 'CASCADE'))
      kinds.push('view', 'materialized-view');
  }
  if (kind === 'index' || kind === 'trigger') {
    const table = onTable(tokens, named.next);
    if (table) {
      target.table = table.name;
      if (!target.schema && table.schema) target.schema = table.schema;
    }
  }
  if (kind === 'view' || kind === 'materialized-view') target.table = named.name;
  // RENAME TO : l'objet change de nom ; RENAME COLUMN le laisse en place.
  const rename = tokens.findIndex((token, i) => i >= named.next && token.up === 'RENAME');
  const renamed = rename >= 0 && tokens[rename + 1]?.up === 'TO';
  if (target.table === named.name && (verb === 'DROP' || renamed)) target.gone = true;
  // Un corps recompilé, une table neuve ne dérangent personne.
  const fresh = verb === 'CREATE' && (kind === 'table' || kind === 'sequence');
  if (provider === 'oracle' && REFERENCED.has(kind) && !body && !fresh) target.dependents = true;
  return target;
}

/** `SELECT … INTO nouvelle_table` (SQL Server, PostgreSQL). */
function selectInto(tokens: Tokens, start: number): DdlTarget[] {
  let depth = 0;
  for (let i = start + 1; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.text === '(') depth++;
    else if (token.text === ')') depth--;
    else if (depth === 0 && token.text === ';') return [];
    else if (depth === 0 && token.up === 'INTO') {
      if (['INSERT', 'MERGE', 'TEMP', 'TEMPORARY'].includes(tokens[i - 1].up)) return [];
      const named = nameAt(tokens, tokens[i + 1]?.up === 'TABLE' ? i + 2 : i + 1);
      if (!named || /^[@#]|^\[#/.test(named.name) || /^temp(orary)?$/i.test(named.name)) return [];
      return [
        {
          kinds: ['table'],
          ...(named.schema ? { schema: named.schema } : {}),
          name: named.name,
          table: named.name,
        },
      ];
    }
  }
  return [];
}

/** Verbes particuliers, au jeton `k`. */
function otherAt(tokens: Tokens, k: number, provider: Provider): DdlTarget[] {
  const next = tokens[k + 1]?.up;
  switch (tokens[k].up) {
    case 'COMMENT': {
      // COMMENT ON TABLE t, COMMENT ON COLUMN [schéma.]t.colonne.
      if (next !== 'ON') return [];
      const word = tokens[k + 2]?.up;
      const at = word === 'MATERIALIZED' ? k + 4 : k + 3;
      if (word === 'COLUMN') {
        const parts = nameParts(tokens, at);
        if (parts.length < 2) return [];
        const [schema, table] = parts.length > 2 ? parts.slice(-3) : [undefined, parts[0]];
        return [{ kinds: ['table', 'view'], ...(schema ? { schema } : {}), table }];
      }
      const named = nameAt(tokens, at);
      if (!named || !['TABLE', 'VIEW', 'MATERIALIZED'].includes(word)) return [];
      return [
        {
          kinds:
            word === 'TABLE' ? ['table', 'view'] : [word === 'VIEW' ? 'view' : 'materialized-view'],
          ...(named.schema ? { schema: named.schema } : {}),
          name: named.name,
        },
      ];
    }
    case 'ENABLE':
    case 'DISABLE': {
      // SQL Server : DISABLE TRIGGER nom | ALL ON table.
      if (next !== 'TRIGGER') return [];
      const table = onTable(tokens, k + 2);
      return [
        {
          kinds: ['trigger'],
          ...(table?.schema ? { schema: table.schema } : {}),
          ...(table ? { table: table.name } : {}),
        },
      ];
    }
    case 'REFRESH':
    case 'REINDEX': {
      const refresh = tokens[k].up === 'REFRESH';
      if (refresh ? next !== 'MATERIALIZED' : next !== 'INDEX' && next !== 'TABLE') return [];
      const named = nameAt(tokens, skipOptions(tokens, refresh ? k + 3 : k + 2));
      if (!named) return [];
      return [
        {
          kinds: [refresh ? 'materialized-view' : 'index'],
          ...(named.schema ? { schema: named.schema } : {}),
          name: named.name,
          ...(next === 'TABLE' ? { table: named.name } : {}),
        },
      ];
    }
    case 'RENAME': {
      // RENAME ancien TO nouveau (Oracle), RENAME TABLE a TO b (MySQL, MariaDB).
      const named = nameAt(tokens, next === 'TABLE' ? k + 2 : k + 1);
      return named
        ? [
            {
              kinds: next === 'TABLE' ? ['table'] : ['table', 'view', 'sequence', 'synonym'],
              ...(named.schema ? { schema: named.schema } : {}),
              table: named.name,
              gone: true,
              ...(provider === 'oracle' ? { dependents: true } : {}),
            },
          ]
        : [];
    }
    case 'FLASHBACK':
      return next === 'TABLE' ? [{ kinds: ['table', 'index', 'trigger'], dependents: true }] : [];
    case 'EXEC':
    case 'EXECUTE': {
      if (!/^sp_rename$/i.test(tokens[k + 1]?.text ?? '')) return [];
      // Premier argument : 'schéma.objet' ou 'schéma.table.colonne'.
      const raw = tokens.slice(k + 2).find((token) => token.kind === 'string');
      const inner = raw ? tokenize(raw.text.slice(1, -1)) : [];
      const parts = nameParts(inner, 0);
      return [
        {
          kinds: ['table', 'view', 'procedure', 'function', 'trigger', 'type'],
          ...(parts.length > 1 ? { schema: parts[0] } : {}),
          ...(parts.length ? { table: parts[parts.length > 1 ? 1 : 0] } : {}),
        },
      ];
    }
    default:
      return [];
  }
}

/** Parties d'un nom à points, à partir du jeton `k`. */
function nameParts(tokens: Tokens, k: number): string[] {
  const parts: string[] = [];
  while (tokens[k]?.kind === 'word' || tokens[k]?.kind === 'quoted') {
    parts.push(tokens[k].text);
    if (tokens[k + 1]?.text !== '.') break;
    k += 2;
  }
  return parts;
}

/** Appels d'un bloc PL/SQL qui changent l'état d'objets. */
const CALLS: [RegExp, DdlTarget][] = [
  [/\bdbms_mview\s*\.\s*refresh/i, { kinds: ['materialized-view'] }],
  [/\bdbms_utility\s*\.\s*compile_schema\b/i, { kinds: [], dependents: true }],
];

/** Tâche planifiée citée par un appel de DBMS_SCHEDULER : `'HR.PURGE'`, `job_name => 'PURGE'`. */
const JOB_CALL = /\bdbms_scheduler\s*\.\s*\w+\s*\(\s*(?:(?:job_)?name\s*=>\s*)?(?:'([^']*)')?/gi;

function jobCalls(sql: string): DdlTarget[] {
  return [...sql.matchAll(JOB_CALL)].map(([, name]) => {
    const parts = nameParts(tokenize(name ?? ''), 0);
    return { kinds: ['job'], ...(parts.length > 1 ? { schema: parts[0] } : {}) };
  });
}

/** Verbes de `otherAt`, reconnus en tête d'instruction. */
const CHANGES = new Set(['CREATE', 'ALTER', 'DROP']);

/** Objets touchés par une instruction (un lot entier pour SQL Server) ; vide : rien à relire. */
export function ddlTargets(sql: string, provider: Provider): DdlTarget[] {
  const tokens = tokenize(sql);
  const first = tokens[0]?.up;
  if (!first) return [];
  if (provider === 'oracle' && ['BEGIN', 'DECLARE', 'EXEC', 'EXECUTE', 'CALL'].includes(first))
    return [
      ...CALLS.flatMap(([pattern, target]) => (pattern.test(sql) ? [target] : [])),
      ...jobCalls(sql),
    ];
  const at = (k: number) =>
    CHANGES.has(tokens[k].up) ? changeAt(tokens, k, provider) : otherAt(tokens, k, provider);
  const into = provider === 'sql-server' || provider === 'postgres';
  if (provider !== 'sql-server')
    return into && (first === 'SELECT' || first === 'WITH') ? selectInto(tokens, 0) : at(0);
  // SQL Server : un lot, dont les instructions se suivent sans séparateur obligatoire. Le code
  // d'un module (procédure, fonction, déclencheur, vue) occupe tout le sien.
  const module = at(0);
  if (
    CHANGES.has(first) &&
    first !== 'DROP' &&
    module.some((x) =>
      x.kinds.some((kind) => ['procedure', 'function', 'trigger', 'view'].includes(kind)),
    ) &&
    !module.some((x) => x.kinds[0] === 'table')
  )
    return module;
  return tokens.flatMap((token, k) => {
    if (token.kind !== 'word') return [];
    if (token.up === 'SELECT') return selectInto(tokens, k);
    // `ALTER TABLE t ENABLE TRIGGER x` : déjà compté avec sa table.
    if ((token.up === 'ENABLE' || token.up === 'DISABLE') && k > 0 && !startsHere(tokens, k))
      return [];
    return at(k);
  });
}

/** ENABLE ou DISABLE en tête d'instruction : ni après un nom de table, ni dans une option. */
const startsHere = (tokens: Tokens, k: number) => {
  let i = k - 1;
  while (i >= 0 && tokens[i].text !== ';' && !CHANGES.has(tokens[i].up)) i--;
  return i < 0 || tokens[i].text === ';' || tokens[i + 1]?.up !== 'TABLE';
};
