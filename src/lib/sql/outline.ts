// Structure d'un script (panneau « Structure », comme l'Outline de DBeaver) : pour le PL/SQL,
// unités (package, corps, procédure, fonction, déclencheur), membres, paramètres,
// déclarations, blocs et conditions (IF, boucles, CASE, gestionnaires d'exception) et les
// requêtes du code ; pour une requête, ses clauses (WITH, SELECT et ses colonnes, FROM et
// ses jointures, WHERE et ses conditions, GROUP BY, HAVING, ORDER BY…). Chaque nœud garde sa
// position dans le texte (aller à l'élément, élément sous le curseur). Sans état et testé
// (`outline.test.ts`) ; un découpage approché, tolérant au code incomplet en cours de frappe.

import type { Dialect } from './dialect';
import { splitStatements } from './split';

export type OutlineKind =
  | 'statement'
  | 'package'
  | 'package-body'
  | 'procedure'
  | 'function'
  | 'trigger'
  | 'type'
  | 'parameter'
  | 'variable'
  | 'constant'
  | 'cursor'
  | 'exception'
  | 'type-decl'
  | 'block'
  | 'if'
  | 'elsif'
  | 'else'
  | 'loop'
  | 'case'
  | 'when'
  | 'handler'
  | 'exceptions'
  | 'sql'
  | 'cte'
  | 'select'
  | 'column'
  | 'from'
  | 'table'
  | 'join'
  | 'on'
  | 'where'
  | 'condition'
  | 'group'
  | 'having'
  | 'order'
  | 'limit'
  | 'set-op'
  | 'into'
  | 'values'
  | 'set';

export interface OutlineNode {
  kind: OutlineKind;
  label: string;
  /** Précision affichée en discret (type d'une variable, alias…). */
  detail?: string;
  from: number;
  to: number;
  children: OutlineNode[];
}

/* ── Jetons ──────────────────────────────────────────────────────────────── */

interface Token {
  /** Mot en majuscules (mot-clé ou nom), sinon le texte du symbole ou de la chaîne. */
  up: string;
  text: string;
  kind: 'word' | 'quoted' | 'string' | 'number' | 'symbol';
  from: number;
  to: number;
}

const WORD = /[\p{L}_$#@][\p{L}\p{N}_$#@]*/uy;

/** Jetons d'un texte (commentaires et blancs ignorés), positions absolues (`offset`). */
export function tokenize(text: string, offset = 0): Token[] {
  const out: Token[] = [];
  let i = 0;
  const push = (kind: Token['kind'], from: number, to: number) => {
    const raw = text.slice(from, to);
    out.push({
      kind,
      text: raw,
      up: kind === 'word' ? raw.toUpperCase() : raw,
      from: from + offset,
      to: to + offset,
    });
  };
  while (i < text.length) {
    const c = text[i];
    if (/\s/.test(c)) {
      i++;
    } else if (c === '-' && text[i + 1] === '-') {
      const end = text.indexOf('\n', i);
      i = end < 0 ? text.length : end;
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 2;
    } else if (c === "'") {
      let j = i + 1;
      while (j < text.length && !(text[j] === "'" && text[j + 1] !== "'"))
        j += text[j] === "'" ? 2 : 1;
      push('string', i, Math.min(j + 1, text.length));
      i = j + 1;
    } else if (c === '"' || c === '`' || c === '[') {
      const close = c === '[' ? ']' : c;
      const end = text.indexOf(close, i + 1);
      const to = end < 0 ? text.length : end + 1;
      push('quoted', i, to);
      i = to;
    } else if (/\d/.test(c)) {
      const m = /\d+(\.\d+)?([eE][-+]?\d+)?/y;
      m.lastIndex = i;
      const found = m.exec(text);
      const to = i + (found?.[0].length ?? 1);
      push('number', i, to);
      i = to;
    } else {
      WORD.lastIndex = i;
      const word = WORD.exec(text);
      if (word) {
        push('word', i, i + word[0].length);
        i += word[0].length;
      } else {
        const two = text.slice(i, i + 2);
        const len = ['<=', '>=', '<>', '!=', ':=', '=>', '||', '..', '<<', '>>'].includes(two)
          ? 2
          : 1;
        push('symbol', i, i + len);
        i += len;
      }
    }
  }
  return out;
}

/* ── Utilitaires ─────────────────────────────────────────────────────────── */

const MAX_LABEL = 80;
const short = (text: string) => {
  const one = text.replace(/\s+/g, ' ').trim();
  return one.length > MAX_LABEL ? `${one.slice(0, MAX_LABEL - 1)}…` : one;
};

const node = (
  kind: OutlineKind,
  label: string,
  from: number,
  to: number,
  children: OutlineNode[] = [],
  detail?: string,
): OutlineNode => ({ kind, label, from, to, children, ...(detail ? { detail } : {}) });

/** Texte d'origine entre deux jetons (inclus). */
const span = (source: string, base: number, a: Token | undefined, b: Token | undefined) =>
  a && b ? source.slice(a.from - base, b.to - base) : '';

/* ── PL/SQL ──────────────────────────────────────────────────────────────── */

const SQL_START = new Set([
  'SELECT',
  'INSERT',
  'UPDATE',
  'DELETE',
  'MERGE',
  'WITH',
  'OPEN',
  'FETCH',
  'EXECUTE',
]);

class Plsql {
  i = 0;
  constructor(
    private t: Token[],
    private source: string,
    private base: number,
  ) {}

  private at(k = 0) {
    return this.t[this.i + k];
  }
  private is(word: string, k = 0) {
    return this.at(k)?.up === word;
  }
  private text(a: Token | undefined, b: Token | undefined) {
    return span(this.source, this.base, a, b);
  }

  /** Avance jusqu'au `;` de l'instruction (parenthèses et CASE … END sautés) ; renvoie le dernier jeton. */
  private skipStatement(): Token | undefined {
    let depth = 0;
    let cases = 0;
    let last = this.at();
    while (this.i < this.t.length) {
      const tok = this.t[this.i];
      if (tok.up === '(') depth++;
      else if (tok.up === ')') depth = Math.max(0, depth - 1);
      else if (tok.up === 'CASE') cases++;
      else if (tok.up === 'END' && cases > 0) cases--;
      else if (tok.up === ';' && depth === 0 && cases === 0) {
        this.i++;
        return tok;
      }
      // END d'un bloc sans `;` avant lui (code incomplet) : on s'arrête avant.
      else if (tok.up === 'END' && depth === 0 && tok !== last) return last;
      last = tok;
      this.i++;
    }
    return last;
  }

  /** En-tête `name (params) [RETURN type]` puis IS/AS ou `;`. */
  private subprogram(kind: 'procedure' | 'function'): OutlineNode | null {
    const start = this.at();
    this.i++;
    const nameTok = this.at();
    if (!nameTok) return null;
    this.i++;
    // Nom qualifié (schéma.nom).
    let name = nameTok.text;
    while (this.is('.') && this.at(1)) {
      name += `.${this.at(1).text}`;
      this.i += 2;
    }
    const params: OutlineNode[] = [];
    if (this.is('(')) {
      let depth = 0;
      let partStart = this.i + 1;
      for (; this.i < this.t.length; this.i++) {
        const tok = this.at();
        if (tok.up === '(') depth++;
        else if (tok.up === ')' || (tok.up === ',' && depth === 1)) {
          const first = this.t[partStart];
          const last = this.t[this.i - 1];
          if (
            first &&
            last &&
            partStart <= this.i - 1 &&
            (first.kind === 'word' || first.kind === 'quoted')
          )
            params.push(
              node(
                'parameter',
                first.text,
                first.from,
                last.to,
                [],
                short(this.text(this.t[partStart + 1], last)),
              ),
            );
          partStart = this.i + 1;
          if (tok.up === ')' && --depth === 0) {
            this.i++;
            break;
          }
        }
      }
    }
    let returns: string | undefined;
    if (this.is('RETURN')) {
      const from = this.at(1);
      this.i++;
      while (
        this.i < this.t.length &&
        ![
          'IS',
          'AS',
          ';',
          'PIPELINED',
          'DETERMINISTIC',
          'RESULT_CACHE',
          'PARALLEL_ENABLE',
        ].includes(this.at().up)
      )
        this.i++;
      returns = short(this.text(from, this.at(-1)));
    }
    while (this.i < this.t.length && !['IS', 'AS', ';'].includes(this.at().up)) this.i++;
    const detail = returns ? `RETURN ${returns}` : undefined;
    if (this.is(';') || this.i >= this.t.length) {
      const end = this.at() ?? this.at(-1);
      this.i++;
      return node(kind, name, start.from, end.to, params, detail);
    }
    // Corps : IS / AS, déclarations, BEGIN … END.
    this.i++;
    if (this.is('LANGUAGE') || this.is('EXTERNAL')) {
      const end = this.skipStatement();
      return node(kind, name, start.from, end?.to ?? start.to, params, detail);
    }
    const decls = this.declarations(['BEGIN']);
    const body = this.is('BEGIN') ? this.block() : null;
    return node(
      kind,
      name,
      start.from,
      body?.to ?? decls.at(-1)?.to ?? start.to,
      [...params, ...decls, ...(body?.children ?? [])],
      detail,
    );
  }

  /** Déclarations jusqu'à un des mots `stop` (BEGIN, END) au premier niveau. */
  declarations(stop: string[]): OutlineNode[] {
    const out: OutlineNode[] = [];
    while (this.i < this.t.length && !stop.includes(this.at().up)) {
      const tok = this.at();
      if (tok.up === 'PROCEDURE' || tok.up === 'FUNCTION') {
        const sub = this.subprogram(tok.up === 'PROCEDURE' ? 'procedure' : 'function');
        if (sub) out.push(sub);
        continue;
      }
      if (tok.up === 'PRAGMA' || tok.up === ';') {
        this.skipStatement();
        continue;
      }
      const name = this.at(1);
      const first = tok;
      const end = this.skipStatement();
      const to = end?.to ?? first.to;
      if (first.up === 'CURSOR' && name) out.push(node('cursor', name.text, first.from, to));
      else if ((first.up === 'TYPE' || first.up === 'SUBTYPE') && name)
        out.push(node('type-decl', name.text, first.from, to));
      else if (name?.up === 'EXCEPTION') out.push(node('exception', first.text, first.from, to));
      else if (name?.up === 'CONSTANT')
        out.push(
          node('constant', first.text, first.from, to, [], short(this.textAfter(name, end))),
        );
      else if (first.kind === 'word' || first.kind === 'quoted')
        out.push(
          node('variable', first.text, first.from, to, [], short(this.textAfter(first, end))),
        );
    }
    return out;
  }

  /** Type d'une déclaration : du jeton après `after` jusqu'à `:=`, DEFAULT ou `;`. */
  private textAfter(after: Token, end: Token | undefined) {
    const from = after.from - this.base + after.text.length;
    const text = this.source.slice(from, (end?.from ?? after.to) - this.base);
    return text.split(/:=|\bDEFAULT\b/i)[0];
  }

  /** Bloc BEGIN … END (jeton courant : BEGIN) : ses structures, son EXCEPTION. */
  block(): OutlineNode {
    const begin = this.at();
    this.i++;
    const children = this.statements(['END', 'EXCEPTION']);
    if (this.is('EXCEPTION')) {
      const ex = this.at();
      this.i++;
      const handlers = this.handlers();
      children.push(
        node('exceptions', 'EXCEPTION', ex.from, handlers.at(-1)?.to ?? ex.to, handlers),
      );
    }
    const end = this.endOf();
    return node('block', 'BEGIN', begin.from, end?.to ?? begin.to, children);
  }

  /** END [nom] ; (jeton courant : END) ; renvoie le dernier jeton. */
  private endOf(extra?: string): Token | undefined {
    if (!this.is('END')) return this.at(-1);
    this.i++;
    if (extra && this.is(extra)) this.i++;
    else if (
      this.at() &&
      this.at().kind !== 'symbol' &&
      !['IF', 'LOOP', 'CASE'].includes(this.at().up)
    )
      this.i++;
    if (this.is(';')) {
      this.i++;
      return this.at(-1);
    }
    return this.at(-1);
  }

  /** WHEN … THEN … d'une section EXCEPTION, jusqu'à END. */
  private handlers(): OutlineNode[] {
    const out: OutlineNode[] = [];
    while (this.is('WHEN')) {
      const when = this.at();
      this.i++;
      const condFrom = this.at();
      while (this.i < this.t.length && !this.is('THEN')) this.i++;
      const label = `WHEN ${short(this.text(condFrom, this.at(-1)))}`;
      this.i++;
      const children = this.statements(['WHEN', 'END']);
      out.push(node('handler', label, when.from, this.at(-1)?.to ?? when.to, children));
    }
    return out;
  }

  /** Instructions jusqu'à un des mots `stop` (au début d'une instruction). */
  statements(stop: string[]): OutlineNode[] {
    const out: OutlineNode[] = [];
    while (this.i < this.t.length) {
      const tok = this.at();
      // Fin de la structure appelante (END, ELSE, WHEN…) : c'est à elle de la lire.
      if (stop.includes(tok.up)) return out;
      if (tok.up === '<<') {
        while (this.i < this.t.length && !this.is('>>')) this.i++;
        this.i++;
        continue;
      }
      if (tok.up === 'IF') out.push(this.ifNode());
      else if (tok.up === 'LOOP' || ((tok.up === 'FOR' || tok.up === 'WHILE') && this.loopAhead()))
        out.push(this.loopNode());
      else if (tok.up === 'CASE') out.push(this.caseNode());
      else if (tok.up === 'BEGIN') out.push(this.block());
      else if (tok.up === 'DECLARE') {
        const declare = this.at();
        this.i++;
        const decls = this.declarations(['BEGIN']);
        const body = this.is('BEGIN') ? this.block() : null;
        out.push(
          node('block', 'DECLARE', declare.from, body?.to ?? declare.to, [
            ...decls,
            ...(body?.children ?? []),
          ]),
        );
      } else if (SQL_START.has(tok.up) && !(tok.up === 'OPEN' || tok.up === 'FETCH')) {
        const first = tok;
        const end = this.skipStatement();
        out.push(
          node('sql', sqlLabel(this.t, this.t.indexOf(first)), first.from, end?.to ?? first.to),
        );
      } else if (tok.up === 'END') {
        return out;
      } else {
        this.skipStatement();
      }
    }
    return out;
  }

  /** FOR … LOOP / WHILE … LOOP : un LOOP suit avant le prochain `;`. */
  private loopAhead() {
    for (let k = this.i + 1; k < this.t.length; k++) {
      if (this.t[k].up === 'LOOP') return true;
      if (this.t[k].up === ';') return false;
    }
    return false;
  }

  private ifNode(): OutlineNode {
    const start = this.at();
    this.i++;
    const cond = this.at();
    while (this.i < this.t.length && !this.is('THEN')) this.i++;
    const label = `IF ${short(this.text(cond, this.at(-1)))}`;
    this.i++;
    const children = this.statements(['ELSIF', 'ELSE', 'END']);
    while (this.is('ELSIF') || this.is('ELSE')) {
      const branch = this.at();
      this.i++;
      if (branch.up === 'ELSIF') {
        const c = this.at();
        while (this.i < this.t.length && !this.is('THEN')) this.i++;
        const l = `ELSIF ${short(this.text(c, this.at(-1)))}`;
        this.i++;
        const inner = this.statements(['ELSIF', 'ELSE', 'END']);
        children.push(node('elsif', l, branch.from, this.at(-1)?.to ?? branch.to, inner));
      } else {
        const inner = this.statements(['END']);
        children.push(node('else', 'ELSE', branch.from, this.at(-1)?.to ?? branch.to, inner));
      }
    }
    const end = this.endOf('IF');
    return node('if', label, start.from, end?.to ?? start.to, children);
  }

  private loopNode(): OutlineNode {
    const start = this.at();
    while (this.i < this.t.length && !this.is('LOOP')) this.i++;
    const label = start.up === 'LOOP' ? 'LOOP' : `${short(this.text(start, this.at()))}`;
    this.i++;
    const children = this.statements(['END']);
    const end = this.endOf('LOOP');
    return node('loop', label, start.from, end?.to ?? start.to, children);
  }

  private caseNode(): OutlineNode {
    const start = this.at();
    this.i++;
    const selector = this.is('WHEN') ? '' : ` ${short(this.text(this.at(), this.at()))}`;
    while (this.i < this.t.length && !this.is('WHEN') && !this.is('END')) this.i++;
    const children: OutlineNode[] = [];
    while (this.is('WHEN') || this.is('ELSE')) {
      const branch = this.at();
      this.i++;
      let label = 'ELSE';
      if (branch.up === 'WHEN') {
        const c = this.at();
        while (this.i < this.t.length && !this.is('THEN')) this.i++;
        label = `WHEN ${short(this.text(c, this.at(-1)))}`;
        this.i++;
      }
      const inner = this.statements(['WHEN', 'ELSE', 'END']);
      children.push(node('when', label, branch.from, this.at(-1)?.to ?? branch.to, inner));
    }
    const end = this.endOf('CASE');
    return node('case', `CASE${selector}`, start.from, end?.to ?? start.to, children);
  }
}

/** Libellé d'une requête du code : `SELECT … INTO v FROM employees` → « SELECT employees ». */
function sqlLabel(tokens: Token[], index: number): string {
  const verb = tokens[index].up;
  const target = (after: string) => {
    for (let k = index; k < tokens.length && tokens[k].up !== ';'; k++)
      if (tokens[k].up === after && tokens[k + 1] && tokens[k + 1].kind !== 'symbol') {
        let name = tokens[k + 1].text;
        if (tokens[k + 2]?.up === '.' && tokens[k + 3]) name += `.${tokens[k + 3].text}`;
        return name;
      }
    return '';
  };
  switch (verb) {
    case 'INSERT':
    case 'MERGE':
      return `${verb} ${target('INTO')}`.trim();
    case 'UPDATE':
      return `UPDATE ${target('UPDATE')}`.trim();
    case 'DELETE':
      return `DELETE ${target('FROM') || target('DELETE')}`.trim();
    case 'EXECUTE':
      return 'EXECUTE IMMEDIATE';
    default:
      return `${verb === 'WITH' ? 'WITH' : 'SELECT'} ${target('FROM')}`.trim();
  }
}

/** Unité PL/SQL d'une instruction CREATE (ou bloc anonyme), sinon `null`. */
function plsqlUnit(tokens: Token[], source: string, base: number): OutlineNode | null {
  let k = 0;
  if (tokens[k]?.up === 'CREATE') {
    k++;
    if (tokens[k]?.up === 'OR' && tokens[k + 1]?.up === 'REPLACE') k += 2;
    while (
      ['EDITIONABLE', 'NONEDITIONABLE', 'EDITIONING', 'FORCE', 'NOFORCE'].includes(
        tokens[k]?.up ?? '',
      )
    )
      k++;
  }
  const head = tokens[k]?.up;
  const parser = new Plsql(tokens, source, base);
  if (head === 'DECLARE' || head === 'BEGIN') {
    parser.i = k;
    const children = parser.statements([]);
    const first = tokens[0];
    const block = children[0];
    return block ? { ...block, label: head } : node('block', head, first.from, tokens.at(-1)!.to);
  }
  if (head === 'PROCEDURE' || head === 'FUNCTION') {
    parser.i = k;
    const declarations = parser.declarations([]);
    const unit = declarations[0];
    return unit ? { ...unit, from: tokens[0].from } : null;
  }
  if (head === 'PACKAGE' || (head === 'TYPE' && tokens[k + 1]?.up === 'BODY')) {
    const body = tokens[k + 1]?.up === 'BODY';
    let n = k + (body ? 2 : 1);
    let name = tokens[n]?.text ?? '';
    if (tokens[n + 1]?.up === '.' && tokens[n + 2]) {
      name += `.${tokens[n + 2].text}`;
      n += 2;
    }
    // Jusqu'à IS / AS (AUTHID, ACCESSIBLE BY… sautés).
    while (n < tokens.length && !['IS', 'AS'].includes(tokens[n].up)) n++;
    parser.i = n + 1;
    const members = parser.declarations(['BEGIN', 'END']);
    // Section d'initialisation d'un corps de package.
    if (parser.i < tokens.length && tokens[parser.i].up === 'BEGIN') members.push(parser.block());
    return node(
      head === 'TYPE' ? 'type' : body ? 'package-body' : 'package',
      `${head === 'TYPE' ? 'TYPE BODY' : body ? 'PACKAGE BODY' : 'PACKAGE'} ${name}`,
      tokens[0].from,
      tokens.at(-1)!.to,
      members,
    );
  }
  if (head === 'TRIGGER') {
    const name = tokens[k + 1]?.text ?? '';
    let n = k + 2;
    while (n < tokens.length && !['BEGIN', 'DECLARE', 'COMPOUND'].includes(tokens[n].up)) n++;
    parser.i = n;
    const children = parser.statements([]);
    return node('trigger', `TRIGGER ${name}`, tokens[0].from, tokens.at(-1)!.to, children);
  }
  return null;
}

/* ── Requêtes ────────────────────────────────────────────────────────────── */

const CLAUSES = new Set([
  'SELECT',
  'FROM',
  'WHERE',
  'GROUP',
  'HAVING',
  'ORDER',
  'LIMIT',
  'OFFSET',
  'FETCH',
  'UNION',
  'INTERSECT',
  'EXCEPT',
  'MINUS',
  'WINDOW',
  'QUALIFY',
  'CONNECT',
  'START',
  'RETURNING',
  'SET',
  'VALUES',
  'INTO',
  'USING',
  'ON',
  'WHEN',
  'FOR',
]);
const JOIN_WORDS = new Set([
  'JOIN',
  'INNER',
  'LEFT',
  'RIGHT',
  'FULL',
  'CROSS',
  'NATURAL',
  'OUTER',
  'APPLY',
]);

/** Découpe des jetons au premier niveau de parenthèses selon `split` (virgules, AND…). */
function splitTop(tokens: Token[], isSep: (t: Token) => boolean): Token[][] {
  const parts: Token[][] = [];
  let current: Token[] = [];
  let depth = 0;
  for (const tok of tokens) {
    if (tok.up === '(') depth++;
    if (tok.up === ')') depth--;
    if (depth === 0 && isSep(tok)) {
      if (current.length) parts.push(current);
      current = [];
    } else current.push(tok);
  }
  if (current.length) parts.push(current);
  return parts;
}

class Query {
  constructor(
    private source: string,
    private base: number,
  ) {}

  private text(tokens: Token[]) {
    return span(this.source, this.base, tokens[0], tokens.at(-1));
  }

  /** Clauses de premier niveau d'une requête. */
  outline(tokens: Token[]): OutlineNode[] {
    // Sections : chaque mot de clause au premier niveau de parenthèses commence une section.
    const sections: { word: string; tokens: Token[] }[] = [];
    let depth = 0;
    let caseDepth = 0;
    for (let k = 0; k < tokens.length; k++) {
      const tok = tokens[k];
      if (tok.up === '(') depth++;
      if (tok.up === ')') depth--;
      if (depth === 0 && tok.up === 'CASE') caseDepth++;
      if (depth === 0 && tok.up === 'END' && caseDepth > 0) caseDepth--;
      const starts =
        depth === 0 &&
        caseDepth === 0 &&
        (k === 0 ||
          (CLAUSES.has(tok.up) &&
            !(tok.up === 'ON' && sections.at(-1)?.word === 'FROM') &&
            !(tok.up === 'FETCH' && tokens[k - 1]?.up === 'BULK') &&
            !(tok.up === 'INTO' && ['INSERT', 'MERGE'].includes(sections.at(-1)?.word ?? '')) &&
            !(tok.up === 'SET' && sections.at(-1)?.word === 'ON') &&
            !(tok.up === 'FOR' && tokens[k + 1]?.up !== 'UPDATE') &&
            !(tok.up === 'START' && tokens[k + 1]?.up !== 'WITH') &&
            !(
              tok.up === 'WHEN' &&
              sections.at(-1)?.word !== 'ON' &&
              sections.at(-1)?.word !== 'WHEN'
            )));
      if (starts) sections.push({ word: tok.up, tokens: [tok] });
      else sections.at(-1)?.tokens.push(tok);
    }
    const out: OutlineNode[] = [];
    for (const s of sections) {
      const first = s.tokens[0];
      const last = s.tokens.at(-1)!;
      const rest = s.tokens.slice(1);
      const range = [first.from, last.to] as const;
      switch (s.word) {
        case 'WITH':
          out.push(node('cte', 'WITH', ...range, this.ctes(rest)));
          break;
        case 'SELECT': {
          const cols = this.columns(rest);
          out.push(
            node('select', `SELECT (${cols.map((c) => c.label).join(', ')})`, ...range, cols),
          );
          break;
        }
        case 'FROM':
          out.push(node('from', 'FROM', ...range, this.sources(rest)));
          break;
        case 'WHERE':
        case 'HAVING':
          out.push(
            node(s.word === 'WHERE' ? 'where' : 'having', s.word, ...range, this.conditions(rest)),
          );
          break;
        case 'GROUP':
        case 'ORDER': {
          const items = rest[0]?.up === 'BY' ? rest.slice(1) : rest;
          out.push(
            node(
              s.word === 'GROUP' ? 'group' : 'order',
              `${s.word} BY`,
              ...range,
              [],
              short(this.text(items)),
            ),
          );
          break;
        }
        case 'UNION':
        case 'INTERSECT':
        case 'EXCEPT':
        case 'MINUS': {
          const all = rest[0]?.up === 'ALL' || rest[0]?.up === 'DISTINCT';
          out.push(
            node(
              'set-op',
              all ? `${s.word} ${rest[0].up}` : s.word,
              ...range,
              this.outline(all ? rest.slice(1) : rest),
            ),
          );
          break;
        }
        case 'INSERT':
        case 'MERGE':
        case 'UPDATE':
        case 'DELETE': {
          const target = rest.find((t) => t.kind !== 'symbol' && !['INTO', 'FROM'].includes(t.up));
          out.push(node('statement', `${s.word} ${target?.text ?? ''}`.trim(), ...range));
          break;
        }
        case 'SET':
          out.push(
            node(
              'set',
              'SET',
              ...range,
              this.columns(rest).map((c) => ({ ...c, kind: 'column' as const })),
            ),
          );
          break;
        case 'VALUES':
          out.push(node('values', 'VALUES', ...range));
          break;
        case 'ON':
          out.push(node('on', 'ON', ...range, this.conditions(rest)));
          break;
        case 'LIMIT':
        case 'OFFSET':
        case 'FETCH':
          out.push(node('limit', short(this.text(s.tokens)), ...range));
          break;
        default:
          out.push(node('statement', short(this.text(s.tokens)), ...range));
      }
    }
    return out;
  }

  /** CTE `nom [(colonnes)] AS ( requête )`, séparées par des virgules. */
  private ctes(tokens: Token[]): OutlineNode[] {
    const out: OutlineNode[] = [];
    // `RECURSIVE` de PostgreSQL et MySQL.
    const list = tokens[0]?.up === 'RECURSIVE' ? tokens.slice(1) : tokens;
    for (const part of splitTop(list, (t) => t.up === ',')) {
      const name = part[0];
      const open = part.findIndex((t, k) => t.up === '(' && part[k - 1]?.up === 'AS');
      const inner = open >= 0 ? this.inside(part, open) : [];
      out.push(
        node(
          'cte',
          name?.text ?? '?',
          part[0].from,
          part.at(-1)!.to,
          inner.length ? this.outline(inner) : [],
        ),
      );
    }
    // La requête principale suit la dernière CTE : séparée par `outline` (SELECT au niveau 0).
    return out;
  }

  /** Jetons entre la parenthèse `open` et sa fermante. */
  private inside(tokens: Token[], open: number): Token[] {
    let depth = 0;
    for (let k = open; k < tokens.length; k++) {
      if (tokens[k].up === '(') depth++;
      if (tokens[k].up === ')' && --depth === 0) return tokens.slice(open + 1, k);
    }
    return tokens.slice(open + 1);
  }

  /** Colonnes d'un SELECT : alias, sinon nom de colonne, sinon expression. */
  private columns(tokens: Token[]): OutlineNode[] {
    const list = ['DISTINCT', 'ALL', 'TOP', 'UNIQUE'].includes(tokens[0]?.up ?? '')
      ? tokens.slice(1)
      : tokens;
    return splitTop(list, (t) => t.up === ',').map((part) => {
      const last = part.at(-1)!;
      const prev = part.at(-2);
      const name = (t: Token | undefined) => !!t && (t.kind === 'word' || t.kind === 'quoted');
      // Nom simple ou qualifié (`a.b.c`) : son dernier mot.
      const simple =
        part.length % 2 === 1 && part.every((t, k) => (k % 2 ? t.up === '.' : name(t)));
      // Alias : `expr AS nom`, ou `expr nom` (après un nom, une parenthèse, un littéral).
      const aliased =
        !simple &&
        name(last) &&
        !!prev &&
        (prev.up === 'AS' ||
          name(prev) ||
          prev.up === ')' ||
          prev.kind === 'number' ||
          prev.kind === 'string');
      if (simple) return node('column', last.text, part[0].from, last.to);
      if (!aliased) return node('column', short(this.text(part)), part[0].from, last.to);
      const expr = part.slice(0, prev?.up === 'AS' ? -2 : -1);
      return node('column', last.text, part[0].from, last.to, [], short(this.text(expr)));
    });
  }

  /** Sources d'un FROM : tables (alias), sous-requêtes, jointures et leurs ON. */
  private sources(tokens: Token[]): OutlineNode[] {
    const out: OutlineNode[] = [];
    // Découpe en éléments : virgules, ou mots de jointure au premier niveau.
    const items: Token[][] = [];
    let current: Token[] = [];
    let depth = 0;
    for (const tok of tokens) {
      if (tok.up === '(') depth++;
      if (tok.up === ')') depth--;
      const joinStart =
        depth === 0 && JOIN_WORDS.has(tok.up) && !JOIN_WORDS.has(current.at(-1)?.up ?? '');
      if (depth === 0 && (tok.up === ',' || joinStart)) {
        if (current.length) items.push(current);
        current = tok.up === ',' ? [] : [tok];
      } else current.push(tok);
    }
    if (current.length) items.push(current);
    for (const item of items) {
      let k = 0;
      while (JOIN_WORDS.has(item[k]?.up ?? '')) k++;
      const join =
        k > 0
          ? item
              .slice(0, k)
              .map((t) => t.up)
              .join(' ')
          : null;
      const onAt = item.findIndex((t, n) => n >= k && (t.up === 'ON' || t.up === 'USING'));
      const target = item.slice(k, onAt < 0 ? undefined : onAt);
      const source = this.source_(target);
      const range = [item[0].from, item.at(-1)!.to] as const;
      if (!join) {
        out.push(source);
        continue;
      }
      const children = [source];
      if (onAt >= 0) {
        const cond = item.slice(onAt + 1);
        children.push(
          node('on', item[onAt].up, item[onAt].from, item.at(-1)!.to, this.conditions(cond)),
        );
      }
      out.push(node('join', `${join} ${source.label}`, ...range, children));
    }
    return out;
  }

  /** Une table (`schéma.table alias`) ou une sous-requête entre parenthèses. */
  private source_(tokens: Token[]): OutlineNode {
    const range = [tokens[0]?.from ?? 0, tokens.at(-1)?.to ?? 0] as const;
    if (tokens[0]?.up === '(') {
      const inner = this.inside(tokens, 0);
      const after = tokens.slice(inner.length + 2).filter((t) => t.up !== 'AS');
      return node(
        'table',
        after[0] ? `(…) ${after[0].text}` : '(…)',
        ...range,
        this.outline(inner),
      );
    }
    const parts: string[] = [];
    let k = 0;
    while (tokens[k] && tokens[k].kind !== 'symbol') {
      parts.push(tokens[k].text);
      if (tokens[k + 1]?.up !== '.') break;
      k += 2;
    }
    const rest = tokens.slice(k + 1).filter((t) => t.up !== 'AS');
    const alias = rest[0] && rest[0].kind !== 'symbol' ? rest[0].text : undefined;
    return node('table', alias ? `${parts.join('.')} ${alias}` : parts.join('.'), ...range);
  }

  /** Conditions séparées par AND au premier niveau. */
  private conditions(tokens: Token[]): OutlineNode[] {
    let between = 0;
    const parts = splitTop(tokens, (t) => {
      if (t.up === 'BETWEEN') between++;
      if (t.up === 'AND') {
        if (between > 0) {
          between--;
          return false;
        }
        return true;
      }
      return false;
    });
    if (parts.length <= 1 && !tokens.length) return [];
    return parts.map((p) => node('condition', short(this.text(p)), p[0].from, p.at(-1)!.to));
  }
}

/* ── Script ──────────────────────────────────────────────────────────────── */

/** Structure d'un script : un nœud par instruction (unité PL/SQL ou requête). */
export function outline(text: string, dialect: Dialect): OutlineNode[] {
  const out: OutlineNode[] = [];
  for (const statement of splitStatements(text, dialect)) {
    const tokens = tokenize(statement.text, statement.from);
    if (!tokens.length) continue;
    const unit = plsqlUnit(tokens, text, 0);
    if (unit) {
      out.push(unit);
      continue;
    }
    const head = tokens[0].up;
    if (['SELECT', 'WITH', 'INSERT', 'UPDATE', 'DELETE', 'MERGE', '('].includes(head)) {
      const children = new Query(text, 0).outline(tokens);
      out.push(
        node('statement', statementLabel(tokens), tokens[0].from, tokens.at(-1)!.to, children),
      );
    } else {
      out.push(
        node(
          'statement',
          short(span(text, 0, tokens[0], tokens[Math.min(tokens.length - 1, 6)])),
          tokens[0].from,
          tokens.at(-1)!.to,
        ),
      );
    }
  }
  return out;
}

/** Libellé d'une requête : « WITH operations AS (…) », « SELECT … FROM orders »… */
function statementLabel(tokens: Token[]): string {
  if (tokens[0].up === 'WITH') {
    const name = tokens[1]?.up === 'RECURSIVE' ? tokens[2] : tokens[1];
    return `WITH ${name?.text ?? ''}`.trim();
  }
  return sqlLabel(tokens, 0);
}

/** Chemin des nœuds qui contiennent une position (du plus haut au plus profond). */
export function outlinePath(nodes: OutlineNode[], pos: number): OutlineNode[] {
  for (const n of nodes)
    if (pos >= n.from && pos <= n.to) return [n, ...outlinePath(n.children, pos)];
  return [];
}

/** Nœuds dont le libellé contient le texte cherché, avec leurs ancêtres. */
export function filterOutline(nodes: OutlineNode[], query: string): OutlineNode[] {
  const q = query.trim().toLowerCase();
  if (!q) return nodes;
  const out: OutlineNode[] = [];
  for (const n of nodes) {
    const children = filterOutline(n.children, q);
    if (children.length || n.label.toLowerCase().includes(q) || n.detail?.toLowerCase().includes(q))
      out.push({
        ...n,
        children: children.length ? children : n.label.toLowerCase().includes(q) ? n.children : [],
      });
  }
  return out;
}
