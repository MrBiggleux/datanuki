import { closeBrackets } from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { SQL_KEYS, typed } from './keyBar';

/** Texte où `|` marque le curseur, ou les deux bords de la sélection. */
function after(text: string, key: string) {
  const [anchor, head = anchor] = [...text.matchAll(/\|/g)].map((m, i) => m.index - i);
  const state = EditorState.create({
    doc: text.replaceAll('|', ''),
    selection: { anchor, head },
    extensions: [closeBrackets()],
  });
  const next = typed(state, key).state;
  const { from, to } = next.selection.main;
  const doc = next.doc.toString();
  return `${doc.slice(0, from)}|${doc.slice(from, to)}${from === to ? '' : '|'}${doc.slice(to)}`;
}

describe('touches SQL au-dessus du clavier', () => {
  it('ferme parenthèses et guillemets, comme à la frappe', () => {
    expect(after('SELECT COUNT|', '(')).toBe('SELECT COUNT(|)');
    expect(after('WHERE a = |', "'")).toBe("WHERE a = '|'");
  });

  it('entoure la sélection', () => {
    expect(after('WHERE a = |Paris|', "'")).toBe("WHERE a = '|Paris|'");
  });

  it('pose un caractère ordinaire à la place de la sélection', () => {
    expect(after('SELECT |', '*')).toBe('SELECT *|');
    expect(after('SELECT |x|', '*')).toBe('SELECT *|');
  });

  it('chaque touche une seule fois', () => {
    expect(new Set(SQL_KEYS).size).toBe(SQL_KEYS.length);
  });
});
