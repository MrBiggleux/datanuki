import { describe, expect, it } from 'vitest';
import { parseBlocks, parseInline, sqlBlocks } from './markdown';

describe('Markdown des réponses de l’IA', () => {
  it('texte, code et gras', () => {
    expect(parseInline('La colonne `nme` est **inconnue** ici')).toEqual([
      { kind: 'text', text: 'La colonne ' },
      { kind: 'code', text: 'nme' },
      { kind: 'text', text: ' est ' },
      { kind: 'bold', text: 'inconnue' },
      { kind: 'text', text: ' ici' },
    ]);
  });

  it('paragraphes, titres, listes et blocs de code', () => {
    const blocks = parseBlocks(
      [
        '## Cause',
        'La colonne n’existe pas,',
        'elle s’appelle `name`.',
        '',
        '```sql',
        'SELECT name',
        'FROM customers;',
        '```',
        '- un',
        '  suite',
        '- deux',
        '1. premier',
      ].join('\n'),
    );
    expect(blocks).toEqual([
      { kind: 'heading', text: 'Cause' },
      { kind: 'paragraph', text: 'La colonne n’existe pas, elle s’appelle `name`.' },
      { kind: 'code', lang: 'sql', code: 'SELECT name\nFROM customers;', open: false },
      { kind: 'list', ordered: false, items: ['un suite', 'deux'] },
      { kind: 'list', ordered: true, items: ['premier'] },
    ]);
  });

  it('bloc de code encore ouvert (réponse en cours) et blocs SQL', () => {
    expect(parseBlocks('Voici :\n```sql\nSELECT 1').at(-1)).toEqual({
      kind: 'code',
      lang: 'sql',
      code: 'SELECT 1',
      open: true,
    });
    const answer = '```sql\nSELECT 1;\n```\n```\nSELECT 2;\n```\n```json\n{}\n```\n```sql\nSELECT';
    expect(sqlBlocks(answer)).toEqual(['SELECT 1;', 'SELECT 2;']);
  });
});
