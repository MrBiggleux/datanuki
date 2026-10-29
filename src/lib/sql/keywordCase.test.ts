import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { DIALECTS } from './codemirror';
import { uppercaseKeywordsOnType } from './keywordCase';

/** Tape `typed` à la fin de `doc` (frappe au clavier, ou collage avec `paste`). */
function type(doc: string, typed: string, paste = false) {
  const state = EditorState.create({
    doc,
    extensions: [DIALECTS.postgres.language, uppercaseKeywordsOnType()],
  });
  return state.update({
    changes: { from: doc.length, insert: typed },
    selection: { anchor: doc.length + typed.length },
    userEvent: paste ? 'input.paste' : 'input.type',
  }).state;
}

describe('mots-clés en majuscules pendant la frappe', () => {
  it('mot-clé ou type terminé par une espace, une ponctuation, une ligne', () => {
    expect(type('select', ' ').doc.toString()).toBe('SELECT ');
    expect(type('SELECT * from', '\n').doc.toString()).toBe('SELECT * FROM\n');
    expect(type('cast(x as integer', ')').doc.toString()).toBe('cast(x as INTEGER)');
    expect(type('select', ' ').selection.main.head).toBe(7);
  });

  it('noms, chaînes, commentaires, après un point, texte collé : inchangés', () => {
    expect(type('SELECT clients', ' ').doc.toString()).toBe('SELECT clients ');
    expect(type("SELECT 'from", ' ').doc.toString()).toBe("SELECT 'from ");
    expect(type('-- select', ' ').doc.toString()).toBe('-- select ');
    expect(type('SELECT "from', ' ').doc.toString()).toBe('SELECT "from ');
    expect(type('SELECT t.order', ' ').doc.toString()).toBe('SELECT t.order ');
    expect(type('select', ' ', true).doc.toString()).toBe('select ');
  });
});
