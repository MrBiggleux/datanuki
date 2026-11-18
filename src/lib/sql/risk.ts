// Nature d'une instruction pour les garde-fous des connexions (`lib/safeguards.ts`) : modifie-t-elle
// la base (refusée en lecture seule), et est-elle risquée (confirmation en production) ?
// Lecture des mots hors chaînes, identifiants entre guillemets et commentaires, avec la
// profondeur des parenthèses : un WHERE de sous-requête ne protège pas un UPDATE.

/** Instruction risquée, confirmée avant d'être envoyée à une base de production. */
export type RiskKind =
  'update-all' | 'delete-all' | 'truncate' | 'drop' | 'alter' | 'grant' | 'commit';

export interface StatementRisk {
  /** Modifie la base (données, structure, droits) ou peut le faire (bloc, procédure). */
  writes: boolean;
  /** Risquée : confirmée en production ; `null` sinon. */
  risk: RiskKind | null;
}

interface Token {
  /** Mot en majuscules, ou signe de ponctuation (`(`, `)`, `=`, `,`…). */
  text: string;
  word: boolean;
  /** Parenthèses ouvertes avant lui. */
  depth: number;
}

/** Mots et ponctuation de l'instruction, chaînes, identifiants cités et commentaires ôtés. */
function tokens(sql: string): Token[] {
  const out: Token[] = [];
  let depth = 0;
  let i = 0;
  const n = sql.length;
  while (i < n) {
    const c = sql[i];
    const next = sql[i + 1];
    if (c === '-' && next === '-') {
      while (i < n && sql[i] !== '\n') i++;
    } else if (c === '/' && next === '*') {
      const end = sql.indexOf('*/', i + 2);
      i = end < 0 ? n : end + 2;
    } else if (c === "'" || c === '"' || c === '`') {
      // Guillemet doublé : échappé (`'it''s'`).
      i++;
      while (i < n) {
        if (sql[i] === c && sql[i + 1] === c) i += 2;
        else if (sql[i] === c) break;
        else i++;
      }
      i++;
    } else if (c === '[') {
      const end = sql.indexOf(']', i + 1);
      i = end < 0 ? n : end + 1;
    } else if (c === '$' && /^\$[A-Za-z_]*\$/.test(sql.slice(i))) {
      // Chaîne `$tag$ … $tag$` de PostgreSQL (corps de fonction, DO).
      const tag = /^\$[A-Za-z_]*\$/.exec(sql.slice(i))![0];
      const end = sql.indexOf(tag, i + tag.length);
      i = end < 0 ? n : end + tag.length;
    } else if (/[A-Za-z_]/.test(c)) {
      const start = i;
      while (i < n && /[\w$#]/.test(sql[i])) i++;
      out.push({ text: sql.slice(start, i).toUpperCase(), word: true, depth });
    } else if (c === '(') {
      out.push({ text: c, word: false, depth });
      depth++;
      i++;
    } else if (c === ')') {
      depth = Math.max(0, depth - 1);
      out.push({ text: c, word: false, depth });
      i++;
    } else {
      if (!/\s/.test(c)) out.push({ text: c, word: false, depth });
      i++;
    }
  }
  return out;
}

/** Instructions qui ne font que lire, ou qui règlent la session sans rien modifier. */
const READS = new Set([
  'SELECT',
  'VALUES',
  'TABLE',
  'SHOW',
  'DESCRIBE',
  'DESC',
  'USE',
  'LISTEN',
  'UNLISTEN',
  'FETCH',
  'CLOSE',
  'MOVE',
  'PRINT',
  'HELP',
  'ROLLBACK',
  'SAVEPOINT',
  'RELEASE',
  'ABORT',
  'START',
]);

/** BEGIN suivi de l'un de ces mots : début de transaction, pas un bloc. */
const TRANSACTION_WORDS = new Set([
  'TRAN',
  'TRANSACTION',
  'WORK',
  'ISOLATION',
  'READ',
  'DEFERRED',
  'IMMEDIATE',
  'EXCLUSIVE',
  'DISTRIBUTED',
]);

const DML = new Set(['INSERT', 'UPDATE', 'DELETE', 'MERGE']);

const READ: StatementRisk = { writes: false, risk: null };
const WRITE: StatementRisk = { writes: true, risk: null };

/** UPDATE ou DELETE (au rang `at`) sans WHERE à sa profondeur : toutes les lignes. */
function dmlRisk(list: Token[], at: number): StatementRisk {
  const keyword = list[at];
  if (keyword.text !== 'UPDATE' && keyword.text !== 'DELETE') return WRITE;
  const where = list
    .slice(at + 1)
    .some((t) => t.word && t.text === 'WHERE' && t.depth === keyword.depth);
  if (where) return WRITE;
  return { writes: true, risk: keyword.text === 'UPDATE' ? 'update-all' : 'delete-all' };
}

/** Nature de l'instruction (une seule, sans son `;`). */
export function statementRisk(sql: string): StatementRisk {
  const list = tokens(sql);
  const words = list.filter((t) => t.word);
  const first = words[0]?.text;
  if (!first) return READ;
  const second = words[1]?.text;
  const has = (word: string) => words.some((t) => t.text === word);
  switch (first) {
    case 'SELECT': {
      // SELECT … INTO nouvelle_table (SQL Server, PostgreSQL), INTO OUTFILE (MySQL) ; FOR
      // UPDATE pose des verrous (refusé aussi par une session en lecture seule).
      const top = words.filter((t) => t.depth === words[0].depth).map((t) => t.text);
      const forUpdate = top.some((w, i) => w === 'FOR' && top[i + 1] === 'UPDATE');
      return top.includes('INTO') || forUpdate ? WRITE : READ;
    }
    case 'WITH': {
      // Instruction principale après les CTE (à la profondeur de WITH) ; une CTE qui modifie
      // (PostgreSQL : `WITH d AS (DELETE … RETURNING *) SELECT …`) modifie aussi.
      const main = list.findIndex(
        (t) => t.word && t.depth === words[0].depth && (DML.has(t.text) || t.text === 'SELECT'),
      );
      if (main >= 0 && DML.has(list[main].text)) return dmlRisk(list, main);
      return words.some((t) => DML.has(t.text)) ? WRITE : READ;
    }
    case 'UPDATE':
    case 'DELETE':
      return dmlRisk(list, list.indexOf(words[0]));
    case 'TRUNCATE':
      return { writes: true, risk: 'truncate' };
    case 'DROP':
      return { writes: true, risk: 'drop' };
    case 'ALTER':
      // ALTER SESSION (Oracle) : réglage de la session seulement.
      return second === 'SESSION' ? READ : { writes: true, risk: 'alter' };
    case 'GRANT':
    case 'REVOKE':
      return { writes: true, risk: 'grant' };
    case 'COMMIT':
      return { writes: false, risk: 'commit' };
    case 'END':
      // END / END TRANSACTION de PostgreSQL : COMMIT.
      return !second || second === 'TRANSACTION' || second === 'WORK'
        ? { writes: false, risk: 'commit' }
        : WRITE;
    case 'BEGIN':
      return !second || TRANSACTION_WORDS.has(second) ? READ : WRITE;
    case 'DECLARE':
      // DECLARE c CURSOR (PostgreSQL) ; sinon un bloc (PL/SQL, T-SQL), qui peut modifier.
      return words.some((t, i) => i > 0 && t.text === 'CURSOR') ? READ : WRITE;
    case 'SET':
      // Réglage de session, sauf celui qui lèverait la lecture seule de la session.
      return has('QUERY_ONLY') ||
        has('DEFAULT_TRANSACTION_READ_ONLY') ||
        has('TRANSACTION_READ_ONLY') ||
        words.some((t, i) => t.text === 'READ' && words[i + 1]?.text === 'WRITE')
        ? WRITE
        : READ;
    case 'PRAGMA':
      // PRAGMA nom = valeur change un réglage (query_only compris) ; sans valeur : lecture.
      return list.some((t) => t.text === '=') || has('QUERY_ONLY') ? WRITE : READ;
    case 'EXPLAIN': {
      // EXPLAIN ANALYZE exécute l'instruction (PostgreSQL, MySQL) ; sinon lecture du plan.
      if (!has('ANALYZE')) return READ;
      const inner = list.findIndex(
        (t) => t.word && (DML.has(t.text) || t.text === 'SELECT' || t.text === 'WITH'),
      );
      return inner < 0 ? READ : statementRisk(sqlFrom(list, inner));
    }
    case 'WAITFOR':
      // WAITFOR (RECEIVE …) retire des messages d'une file Service Broker.
      return has('RECEIVE') ? WRITE : READ;
    default:
      // Mot inconnu : supposé modifier (prudence).
      return READS.has(first) ? READ : WRITE;
  }
}

/** Texte reconstitué à partir d'un mot (assez pour classer de nouveau). */
function sqlFrom(list: Token[], at: number) {
  return list
    .slice(at)
    .map((t) => t.text)
    .join(' ');
}
