// Sections repliables d'un script (flèches de la marge de l'éditeur, « Tout replier ») :
// unités PL/SQL, blocs, conditions, boucles, requêtes et leurs clauses (structure de
// `outline.ts`), blocs BEGIN … END des autres bases, parenthèses et commentaires sur plusieurs
// lignes. Sans état et testé (`folds.test.ts`) ; tolérant au code en cours de frappe.

import type { Dialect } from './dialect';
import { outline, tokenize, type OutlineNode } from './outline';

/** Texte caché une fois la section repliée : de la fin de sa première ligne à sa fin. */
export interface FoldRange {
  from: number;
  to: number;
}

/** Au-delà, pas de repli : le découpage de tout le texte ralentirait la frappe. */
export const MAX_FOLD_LENGTH = 1_000_000;

/** Mots qui suivent le END d'un bloc (`END IF`, `END LOOP`…) et n'en ouvrent pas un autre. */
const END_WORDS = new Set(['IF', 'LOOP', 'CASE', 'WHILE', 'REPEAT', 'FOR', 'TRY', 'CATCH']);

/** Blocs d'un code, par leurs mots-clés : BEGIN, CASE, IF … THEN, boucles, jusqu'au END. */
function blocks(text: string): FoldRange[] {
  const tokens = tokenize(text);
  const out: FoldRange[] = [];
  const open: number[] = [];
  // Mot-clé qui annonce un bloc (IF avant son THEN, FOR ou WHILE avant LOOP ou DO).
  let head: { word: string; from: number } | null = null;
  for (let i = 0; i < tokens.length; i++) {
    const { up, from, to, kind } = tokens[i];
    if (up === ';') head = null;
    if (kind !== 'word') continue;
    const next = tokens[i + 1]?.up ?? '';
    if (up === 'END') {
      const start = open.pop();
      // `END IF`, `END LOOP`, `END nom` : le mot fait partie de la fin du bloc.
      if (END_WORDS.has(next)) i++;
      if (start !== undefined)
        out.push({ from: start, to: END_WORDS.has(next) ? tokens[i].to : to });
    } else if (up === 'BEGIN') {
      // BEGIN TRANSACTION (ou BEGIN; de PostgreSQL) n'ouvre pas un bloc.
      if (!['TRAN', 'TRANSACTION', 'WORK', ';', ''].includes(next)) open.push(from);
    } else if (up === 'CASE') open.push(from);
    else if (up === 'IF' || up === 'FOR' || up === 'WHILE') head = { word: up, from };
    else if (up === 'THEN' && head?.word === 'IF') {
      open.push(head.from);
      head = null;
    } else if (up === 'LOOP' || (up === 'DO' && head?.word === 'WHILE')) {
      open.push(head && head.word !== 'IF' ? head.from : from);
      head = null;
    } else if (up === 'REPEAT' && next !== '(') open.push(from);
  }
  return out;
}

/** Parenthèses et commentaires : lus caractère par caractère, chaînes sautées. */
function brackets(text: string): FoldRange[] {
  const out: FoldRange[] = [];
  const open: number[] = [];
  let comment: FoldRange | null = null;
  const closeComment = () => {
    if (comment) out.push(comment);
    comment = null;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') continue;
    if (c === '-' && text[i + 1] === '-') {
      // Lignes de commentaire qui se suivent : une seule section.
      const end = text.indexOf('\n', i);
      const to = end < 0 ? text.length : end;
      if (comment) comment.to = to;
      else if (!text.slice(text.lastIndexOf('\n', i - 1) + 1, i).trim()) comment = { from: i, to };
      i = to;
      continue;
    }
    closeComment();
    if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      const to = end < 0 ? text.length : end + 2;
      out.push({ from: i, to });
      i = to - 1;
    } else if (c === "'" || c === '"' || c === '`') {
      const end = text.indexOf(c, i + 1);
      i = end < 0 ? text.length : end;
    } else if (c === '(') open.push(i);
    else if (c === ')') {
      const start = open.pop();
      if (start === undefined) continue;
      out.push({ from: start, to: i + 1 });
      // Sous-requête sur ses propres lignes : repliable seule, depuis son SELECT.
      const inner = text.slice(start + 1, i);
      if (/^\s*(select|with)\b/i.test(inner))
        out.push({
          from: start + 1 + /^\s*/.exec(inner)![0].length,
          to: start + 1 + inner.trimEnd().length,
        });
    }
  }
  closeComment();
  return out;
}

const flatten = (nodes: OutlineNode[]): FoldRange[] =>
  nodes.flatMap((n) => [{ from: n.from, to: n.to }, ...flatten(n.children)]);

/** Dernière ligne qui ferme la section (`END emp_pkg;`, `);`, `* /`) : laissée visible. */
const CLOSING = /^[ \t]*(end\b|\)|\*\/)/i;

/**
 * Sections repliables, une par ligne au plus (la plus longue de celles qui y commencent), dans
 * l'ordre du texte. La première ligne reste visible ; la fin aussi quand elle ferme la section :
 * `PROCEDURE x IS … END x;`.
 */
export function foldRanges(text: string, dialect: Dialect): FoldRange[] {
  if (text.length > MAX_FOLD_LENGTH) return [];
  const byLine = new Map<number, FoldRange>();
  for (const { from, to } of [
    ...flatten(outline(text, dialect)),
    ...blocks(text),
    ...brackets(text),
  ]) {
    const lineEnd = text.indexOf('\n', from);
    if (lineEnd < 0 || lineEnd >= to) continue;
    // Ligne de fin gardée : on cache jusqu'à son premier caractère utile.
    const last = text.lastIndexOf('\n', to - 1) + 1;
    const closing = CLOSING.test(text.slice(last, to));
    const hidden = closing ? last + /^[ \t]*/.exec(text.slice(last, to))![0].length : to;
    // Rien à cacher entre la première ligne et sa fin (`(` puis `)`).
    if (!text.slice(lineEnd, hidden).trim()) continue;
    const known = byLine.get(lineEnd);
    if (!known || known.to < hidden) byLine.set(lineEnd, { from: lineEnd, to: hidden });
  }
  return [...byLine.values()].sort((a, b) => a.from - b.from);
}
