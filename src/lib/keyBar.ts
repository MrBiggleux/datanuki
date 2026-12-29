// Barre au-dessus du clavier à l'écran : les caractères du SQL, à deux ou trois appuis sur un
// clavier d'iPad, et ce que ce clavier n'a pas (Tab, flèches, annuler). Un caractère se comporte
// comme s'il était tapé : guillemets et parenthèses fermés, ou posés autour de la sélection ;
// suggestions proposées. Testé sur l'état de CodeMirror, sans vue.

import { acceptCompletion, insertBracket, startCompletion } from '@codemirror/autocomplete';
import { cursorCharLeft, cursorCharRight, indentMore, redo, undo } from '@codemirror/commands';
import type { EditorState, Transaction } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

/** Caractères proposés, des plus courants aux moins courants. */
export const SQL_KEYS = [
  '*',
  ',',
  ';',
  "'",
  '(',
  ')',
  '=',
  '.',
  '_',
  '"',
  '%',
  '<',
  '>',
  '-',
  '|',
  ':',
] as const;

/** Ce que ferait ce caractère s'il était tapé. */
export function typed(state: EditorState, text: string): Transaction {
  return (
    insertBracket(state, text) ??
    state.update(state.replaceSelection(text), { userEvent: 'input.type', scrollIntoView: true })
  );
}

export function typeKey(view: EditorView, text: string) {
  if (view.state.readOnly) return;
  view.dispatch(typed(view.state, text));
}

export const KEY_COMMANDS = {
  tab: (view: EditorView) => acceptCompletion(view) || indentMore(view),
  complete: startCompletion,
  undo,
  redo,
  left: cursorCharLeft,
  right: cursorCharRight,
} satisfies Record<string, (view: EditorView) => boolean>;
export type KeyCommand = keyof typeof KEY_COMMANDS;
