/**
 * Où écrire le SQL proposé par l'IA dans une feuille : à la place de la sélection, de
 * l'instruction sous le curseur, ou à la suite de celle-ci (nouvelle requête, séparée par une
 * ligne vide ; l'instruction précédente reçoit son `;` s'il lui manque).
 */
import type { Dialect } from './sql/dialect';
import { splitStatements, statementAt } from './sql/split';

export type WriteMode = 'new' | 'edit' | 'selection';

export interface WriteTarget {
  /** Texte remplacé : de `from` à `to` (vide pour une insertion). */
  from: number;
  to: number;
  /** Texte avant et après la proposition (séparateurs). */
  prefix: string;
  suffix: string;
  /** Texte d'origine, envoyé au modèle pour être modifié (vide : nouvelle requête). */
  current: string;
}

/** Mode proposé d'abord : la sélection si elle existe, sinon une nouvelle requête. */
export const defaultMode = (selection: { from: number; to: number }): WriteMode =>
  selection.from !== selection.to ? 'selection' : 'new';

export function writeTarget(
  text: string,
  dialect: Dialect,
  selection: { from: number; to: number; head: number },
  mode: WriteMode,
): WriteTarget {
  if (mode === 'selection' && selection.from !== selection.to)
    return {
      from: selection.from,
      to: selection.to,
      prefix: '',
      suffix: '',
      current: text.slice(selection.from, selection.to),
    };
  const statement = statementAt(splitStatements(text, dialect), text, selection.head);
  if (mode === 'edit' && statement)
    return {
      from: statement.from,
      to: statement.to,
      prefix: '',
      suffix: '',
      current: text.slice(statement.from, statement.to),
    };
  // Nouvelle requête : après l'instruction sous le curseur (son `;` compris), sinon au curseur.
  let at = statement ? statement.to : selection.head;
  const terminator = /^[ \t]*;/.exec(text.slice(at));
  if (statement && terminator) at += terminator[0].length;
  const before = text.slice(0, at);
  const after = text.slice(at);
  if (!before.trim()) {
    return { from: at, to: at, prefix: '', suffix: after.trim() ? '\n\n' : '', current: '' };
  }
  const terminated = /[;/]\s*$/.test(before) || (dialect === 'tsql' && /\bgo\s*$/i.test(before));
  const lines = /\n*$/.exec(before.replace(/[ \t]+$/, ''))?.[0].length ?? 0;
  const prefix = `${terminated || !statement ? '' : ';'}${'\n'.repeat(Math.max(0, 2 - lines))}`;
  return { from: at, to: at, prefix, suffix: after.trim() ? '\n\n' : '\n', current: '' };
}
