import { describe, expect, it } from 'vitest';
import {
  isRunbookFile,
  isRunbookText,
  newRunbook,
  parseRunbook,
  replaceCell,
  RUNBOOK_MARK,
} from './runbook';

const doc = `# Clôture du mois

Vérifier les écritures avant la clôture.

\`\`\`sql
SELECT COUNT(*) FROM journal WHERE closed = 0
\`\`\`

Puis corriger :

\`\`\`plsql
BEGIN
  close_month(:month);
END;
\`\`\`

\`\`\`json
{ "not": "sql" }
\`\`\`
`;

describe('runbooks', () => {
  it('découpe le document en cellules', () => {
    const cells = parseRunbook(doc);
    expect(cells.map((c) => c.kind)).toEqual(['markdown', 'sql', 'markdown', 'sql', 'markdown']);
    const sql = cells.filter((c) => c.kind === 'sql');
    expect(sql.map((c) => c.index)).toEqual([1, 2]);
    expect(sql[0].text).toBe('SELECT COUNT(*) FROM journal WHERE closed = 0');
    expect(sql[1].text).toBe('BEGIN\n  close_month(:month);\nEND;');
    // Un bloc d'un autre langage reste du Markdown.
    expect(cells.at(-1)).toMatchObject({ kind: 'markdown' });
    expect((cells.at(-1) as { text: string }).text).toContain('```json');
    // Positions : le texte de la cellule dans le document.
    expect(doc.slice(sql[0].from, sql[0].to)).toBe(sql[0].text);
  });

  it('remplace le texte d’une cellule', () => {
    const cell = parseRunbook(doc).find((c) => c.kind === 'sql' && c.index === 1);
    if (cell?.kind !== 'sql') throw new Error('cellule');
    const next = replaceCell(doc, cell, 'SELECT 42\n');
    expect(parseRunbook(next).find((c) => c.kind === 'sql')).toMatchObject({ text: 'SELECT 42' });
    expect(next).toContain('Vérifier les écritures');
  });

  it('reconnaît un fichier de runbook', () => {
    expect(isRunbookFile('cloture.runbook.md', '# vide')).toBe(true);
    expect(isRunbookFile('notes.md', doc)).toBe(true);
    expect(isRunbookFile('notes.md', '# Sans SQL')).toBe(false);
    expect(isRunbookFile('script.sql', doc)).toBe(false);
  });

  it('écrit un nouveau runbook exécutable', () => {
    const text = newRunbook({ title: 'T', intro: 'I', check: 'C', fix: 'F' });
    expect(parseRunbook(text).filter((c) => c.kind === 'sql')).toHaveLength(2);
    expect(isRunbookText(text)).toBe(true);
    expect(isRunbookFile('sans-nom.md', text)).toBe(true);
    expect(parseRunbook(text)[0]).toEqual({ kind: 'markdown', text: '# T\n\nI\n\n## 1. C' });
    // Commentaires imbriqués : aucun `<!--` ne reste dans le texte affiché.
    expect(parseRunbook('A <!<!-- x -->-- y --> B')[0]).toEqual({ kind: 'markdown', text: 'A  B' });
    // La marque seule n'est pas une cellule.
    expect(parseRunbook(`${RUNBOOK_MARK}\n\`\`\`sql\nSELECT 1\n\`\`\``)).toHaveLength(1);
  });
});
