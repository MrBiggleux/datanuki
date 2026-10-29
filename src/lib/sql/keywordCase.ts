// Mots-clés en majuscules pendant la frappe (réglage « Mots-clés en majuscules ») : le mot
// qui précède une espace, un retour à la ligne ou une ponctuation tapée est réécrit en
// majuscules si la coloration y voit un mot-clé ou un type (`select` → `SELECT`). Rien dans
// une chaîne, un commentaire, un nom entre délimiteurs ou après un point (`t.status`), ni
// pour un texte collé. Dans la même transaction : une seule annulation défait les deux.

import { syntaxTree } from '@codemirror/language';
import { EditorState, type Extension } from '@codemirror/state';

/** Caractère qui termine un mot (espace, ponctuation…). */
const ENDS_WORD = /^[^\p{L}\p{N}_$#@]/u;
const WORD_BEFORE = /(^|[^\p{L}\p{N}_$#@.])([\p{L}_][\p{L}\p{N}_$#]*)$/u;
/** Nœuds de lang-sql mis en majuscules. */
const UPPER_NODES = new Set(['Keyword', 'Type']);

/** Mot-clé terminé en `pos` dans `state`, à mettre en majuscules : son étendue, sinon `null`. */
export function keywordBefore(
  state: EditorState,
  pos: number,
): { from: number; to: number } | null {
  const line = state.doc.lineAt(pos);
  const match = WORD_BEFORE.exec(line.text.slice(0, pos - line.from));
  if (!match) return null;
  const word = match[2];
  if (word === word.toUpperCase()) return null;
  const node = syntaxTree(state).resolveInner(pos, -1);
  if (!UPPER_NODES.has(node.name) || node.to !== pos) return null;
  return { from: pos - word.length, to: pos };
}

/** Extension de l'éditeur (à placer dans un Compartment pour suivre le réglage). */
export function uppercaseKeywordsOnType(): Extension {
  return EditorState.transactionFilter.of((tr) => {
    if (!tr.docChanged || !tr.isUserEvent('input.type') || tr.isUserEvent('input.type.compose'))
      return tr;
    const upper: { from: number; to: number; insert: string }[] = [];
    tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
      if (fromA !== toA || !ENDS_WORD.test(inserted.toString())) return;
      const word = keywordBefore(tr.startState, fromA);
      if (word)
        upper.push({
          ...word,
          insert: tr.startState.sliceDoc(word.from, word.to).toUpperCase(),
        });
    });
    if (!upper.length) return tr;
    // Majuscules appliquées après la frappe (`sequential`), même longueur : le curseur reste.
    return [tr, { changes: tr.startState.changes(upper).map(tr.changes), sequential: true }];
  });
}
