import { EditorState } from '@codemirror/state';
import { CompletionContext } from '@codemirror/autocomplete';
import { describe, expect, it } from 'vitest';
import { keywordPhrases, matchingPhrases, phraseCompletion } from './phrases';

const complete = (doc: string, dialect: 'plsql' | 'tsql' | 'postgres' = 'plsql', upper = true) => {
  const state = EditorState.create({ doc });
  const result = phraseCompletion(dialect, upper)(new CompletionContext(state, doc.length, false));
  return result && { from: result.from, labels: result.options.map((o) => o.label) };
};

describe('mots-clés composés', () => {
  it('liste les expressions de chaque dialecte', () => {
    expect(keywordPhrases('plsql')).toContain('CONNECT BY');
    expect(keywordPhrases('tsql')).toContain('CROSS APPLY');
    expect(keywordPhrases('postgres')).not.toContain('CROSS APPLY');
    expect(keywordPhrases('soql')).toContain('ORDER BY');
  });

  it('retrouve les expressions commencées', () => {
    const phrases = keywordPhrases('plsql');
    expect(matchingPhrases(phrases, 'ord')).toEqual(['ORDER BY']);
    expect(matchingPhrases(phrases, 'left  ou')).toEqual(['LEFT OUTER JOIN']);
    expect(matchingPhrases(phrases, 'ORDER BY')).toEqual([]);
  });

  it('propose ORDER BY, INNER JOIN… à la frappe, en gardant le contexte', () => {
    expect(complete('SELECT * FROM emp ORD')).toEqual({ from: 18, labels: ['ORDER BY'] });
    expect(complete('SELECT * FROM emp e INN')?.labels).toEqual(['INNER JOIN']);
    expect(complete('SELECT * FROM emp e LEFT OU')).toEqual({
      from: 20,
      labels: ['LEFT OUTER JOIN'],
    });
    expect(complete('WHERE x IS N')?.labels).toEqual(['IS NULL', 'IS NOT NULL']);
    expect(complete('select * from t gro', 'postgres', false)?.labels).toEqual(['group by']);
    // Une lettre seule, ou le milieu d'un identifiant : rien.
    expect(complete('SELECT O')).toBeNull();
    expect(complete('SELECT x_ord')).toBeNull();
  });
});
