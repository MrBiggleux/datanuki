// Mots-clés en plusieurs mots proposés d'un bloc par l'auto-complétion : « ORD » propose
// ORDER BY, « INN » INNER JOIN, « IS » IS NULL / IS NOT NULL… avant le mot seul. Module sans
// état, testé (`phrases.test.ts`).

import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import type { Dialect } from './dialect';

/** Expressions communes à toutes les bases. */
const COMMON = [
  'ORDER BY',
  'GROUP BY',
  'PARTITION BY',
  'INNER JOIN',
  'LEFT JOIN',
  'LEFT OUTER JOIN',
  'RIGHT JOIN',
  'RIGHT OUTER JOIN',
  'FULL OUTER JOIN',
  'CROSS JOIN',
  'UNION ALL',
  'INSERT INTO',
  'DELETE FROM',
  'SELECT DISTINCT',
  'IS NULL',
  'IS NOT NULL',
  'NOT NULL',
  'NOT IN',
  'NOT EXISTS',
  'NOT LIKE',
  'PRIMARY KEY',
  'FOREIGN KEY',
  'CREATE TABLE',
  'CREATE VIEW',
  'CREATE INDEX',
  'ALTER TABLE',
  'DROP TABLE',
  'TRUNCATE TABLE',
  'CASE WHEN',
  'GRANT SELECT ON',
];

/** Expressions propres à une base. */
const BY_DIALECT: Partial<Record<Dialect, string[]>> = {
  plsql: [
    'CREATE OR REPLACE',
    'CONNECT BY',
    'START WITH',
    'FETCH FIRST',
    'ROWS ONLY',
    'MERGE INTO',
    'WHEN MATCHED THEN',
    'WHEN NOT MATCHED THEN',
    'EXECUTE IMMEDIATE',
    'BULK COLLECT INTO',
    'FOR UPDATE',
    'CROSS APPLY',
    'OUTER APPLY',
  ],
  tsql: [
    'CREATE OR ALTER',
    'CROSS APPLY',
    'OUTER APPLY',
    'MERGE INTO',
    'WHEN MATCHED THEN',
    'WHEN NOT MATCHED THEN',
    'SELECT TOP',
    'BEGIN TRANSACTION',
    'SET NOCOUNT ON',
    'OFFSET ROWS',
    'FETCH NEXT',
  ],
  postgres: [
    'CREATE OR REPLACE',
    'ON CONFLICT',
    'DO NOTHING',
    'DO UPDATE SET',
    'FETCH FIRST',
    'LEFT JOIN LATERAL',
    'IS DISTINCT FROM',
    'FOR UPDATE',
  ],
  mysql: ['ON DUPLICATE KEY UPDATE', 'CREATE OR REPLACE', 'FOR UPDATE'],
  sqlite: ['INSERT OR REPLACE INTO', 'ON CONFLICT'],
  sql: ['FETCH FIRST', 'FOR UPDATE'],
};

/** Expressions du dialecte (SOQL : ORDER BY et GROUP BY seulement). */
export function keywordPhrases(dialect: Dialect): string[] {
  if (dialect === 'soql') return ['ORDER BY', 'GROUP BY', 'NOT IN', 'NOT LIKE'];
  return [...new Set([...COMMON, ...(BY_DIALECT[dialect] ?? [])])];
}

/**
 * Expressions qui complètent le texte tapé : le début du premier mot (« ORD »), ou les
 * premiers mots entiers et le début du suivant (« LEFT OU » → LEFT OUTER JOIN).
 */
export function matchingPhrases(phrases: readonly string[], typed: string): string[] {
  const text = typed.replace(/\s+/g, ' ').trimStart().toUpperCase();
  if (!text) return [];
  return phrases.filter((p) => p.startsWith(text) && p !== text);
}

/** Source d'auto-complétion des expressions (en tête, devant le mot-clé seul). */
export function phraseCompletion(dialect: Dialect, upper: boolean) {
  const phrases = keywordPhrases(dialect);
  return (context: CompletionContext): CompletionResult | null => {
    // Jusqu'à trois mots déjà tapés (« LEFT OUTER J »), sans traverser une ligne.
    const before = context.matchBefore(/(?:[A-Za-z]+ +){0,3}[A-Za-z]*$/);
    if (!before || before.from === before.to) return null;
    // Le plus de contexte d'abord (« LEFT OU » → LEFT OUTER JOIN, pas OUTER APPLY), jusqu'au
    // mot en cours seul ; jamais à partir du milieu d'un mot.
    const previous = before.from > 0 ? context.state.sliceDoc(before.from - 1, before.from) : '';
    const words = before.text.split(/(?<= )(?=\S)/);
    for (let start = /[\p{L}\p{N}_$#.]/u.test(previous) ? 1 : 0; start < words.length; start++) {
      const typed = words.slice(start).join('');
      const found = matchingPhrases(phrases, typed);
      if (!found.length) continue;
      // Un seul mot d'une lettre : pas de liste sans demande (Ctrl+Espace).
      if (start === words.length - 1 && !context.explicit && typed.length < 2) return null;
      const from = before.to - typed.length;
      const options: Completion[] = found.map((phrase) => ({
        label: upper ? phrase : phrase.toLowerCase(),
        type: 'keyword',
        boost: 2,
      }));
      return { from, options, validFor: /^[A-Za-z ]*$/ };
    }
    return null;
  };
}
