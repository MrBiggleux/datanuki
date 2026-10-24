// Concepteur de vue : CREATE OR REPLACE (ou équivalent) dans la syntaxe de chaque base, et
// requête d'une vue existante retrouvée dans sa définition.

import { qualifiedName } from '../sql/ident';
import type { Provider } from '../types';

export interface ViewDraft {
  schema: string;
  name: string;
  /** Requête de la vue (SELECT…), sans point-virgule final. */
  query: string;
}

/** Requête d'une vue, d'après sa définition (CREATE … VIEW nom AS requête). */
export function viewQuery(definition: string): string {
  const match = /\bAS\s+(?=(SELECT|WITH|VALUES|\()\b|\()/i.exec(definition);
  const query = match ? definition.slice(match.index + match[0].length) : definition;
  return query
    .replace(/\s*(?:^\s*(?:GO|\/)\s*$\s*)+$/im, '')
    .trim()
    .replace(/;+$/, '')
    .trim();
}

/**
 * Instructions qui créent ou remplacent la vue ; `previous` : nom actuel d'une vue
 * existante (renommée : l'ancienne est supprimée après la création de la nouvelle).
 */
export function viewStatements(
  provider: Provider,
  draft: ViewDraft,
  previous?: { schema: string; name: string },
): string[] {
  const name = qualifiedName(provider, { schema: draft.schema, name: draft.name.trim() });
  const query = draft.query.trim().replace(/;+$/, '');
  const statements: string[] = [];
  switch (provider) {
    case 'sql-server':
      statements.push(`CREATE OR ALTER VIEW ${name} AS\n${query}`);
      break;
    case 'sqlite':
      statements.push(`DROP VIEW IF EXISTS ${name}`, `CREATE VIEW ${name} AS\n${query}`);
      break;
    default:
      statements.push(`CREATE OR REPLACE VIEW ${name} AS\n${query}`);
  }
  if (previous && previous.name !== draft.name.trim()) {
    statements.push(`DROP VIEW ${qualifiedName(provider, previous)}`);
  }
  return statements;
}
