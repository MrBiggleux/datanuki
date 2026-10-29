import { highlightCode, tagHighlighter, tags } from '@lezer/highlight';
import { describe, expect, it } from 'vitest';
import { DIALECTS } from './codemirror';

// Mêmes étiquettes que la coloration de l'éditeur (`components/workspace/sqlTheme.ts`).
const highlighter = tagHighlighter([
  { tag: tags.keyword, class: 'keyword' },
  { tag: tags.standard(tags.name), class: 'builtin' },
  { tag: tags.string, class: 'string' },
  { tag: tags.number, class: 'number' },
]);

/** Classe du morceau `word` d'un texte coloré dans un dialecte. */
function classOf(code: string, word: string, dialect: keyof typeof DIALECTS = 'soql') {
  let found: string | undefined;
  highlightCode(
    code,
    DIALECTS[dialect].language.parser.parse(code),
    highlighter,
    (text, classes) => {
      if (found === undefined && text.trim() === word) found = classes;
    },
    () => {},
  );
  return found;
}

const QUERY =
  "SELECT Id, toLabel(Status), COUNT(Id), FIELDS(ALL) FROM Case WHERE CreatedDate = LAST_N_DAYS:30 AND Subject LIKE 'l\\'a%' AND Type INCLUDES ('A') GROUP BY ROLLUP(Status) WITH SECURITY_ENFORCED";

describe('dialecte SOQL', () => {
  it('mots-clés propres au SOQL', () => {
    for (const word of ['SELECT', 'INCLUDES', 'ROLLUP', 'WITH', 'SECURITY_ENFORCED'])
      expect(classOf(QUERY, word)).toBe('keyword');
  });

  it('fonctions et littéraux de date', () => {
    for (const word of ['toLabel', 'COUNT', 'FIELDS', 'LAST_N_DAYS'])
      expect(classOf(QUERY, word)).toBe('builtin');
    expect(classOf(QUERY, '30')).toBe('number');
  });

  it('chaîne avec apostrophe échappée par une barre oblique inverse', () => {
    expect(classOf(QUERY, "'l\\'a%'")).toBe('string');
  });

  it('le SQL standard ne connaît pas ces mots', () => {
    expect(classOf(QUERY, 'INCLUDES', 'sql')).not.toBe('keyword');
    expect(classOf(QUERY, 'LAST_N_DAYS', 'sql')).not.toBe('builtin');
  });
});
