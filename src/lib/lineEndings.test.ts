import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { clampSelection, normalizeLineEndings } from './lineEndings';

describe('fins de ligne', () => {
  it('ramène \\r\\n et \\r à \\n, comme CodeMirror', () => {
    const text = 'CREATE PROCEDURE p\r\nAS\rSELECT 1\nGO\n';
    expect(normalizeLineEndings(text)).toBe('CREATE PROCEDURE p\nAS\nSELECT 1\nGO\n');
    expect(normalizeLineEndings(text).length).toBe(EditorState.create({ doc: text }).doc.length);
    expect(normalizeLineEndings('SELECT 1')).toBe('SELECT 1');
  });

  it('borne une sélection au document (source SQL Server en fins de ligne Windows)', () => {
    // Source rendue par OBJECT_DEFINITION, `GO` ajouté par le moteur : la fin du texte brut
    // dépassait le document et faisait planter l'éditeur.
    const text = 'CREATE PROCEDURE p\r\nAS\r\nSELECT 1\nGO\n';
    const doc = EditorState.create({ doc: text }).doc;
    const selection = clampSelection(undefined, doc.length);
    expect(selection).toEqual({ anchor: doc.length, head: doc.length });
    expect(() => EditorState.create({ doc: text, selection })).not.toThrow();
    expect(clampSelection([5, 999], 10)).toEqual({ anchor: 5, head: 10 });
    expect(clampSelection([-3, Number.NaN], 10)).toEqual({ anchor: 0, head: 10 });
  });
});
