// Bibliothèque d'équipe : snippets partagés dans un dossier (le clone d'un dépôt Git), lus
// et écrits par le moteur (`library.rs`) ; Git reste à l'utilisateur. Module sans état,
// testé (`library.test.ts`).

import type { SavedConnection, Snippet } from './types';

/** Préfixe des identifiants des snippets d'équipe (chemin du fichier dans le dossier). */
export const TEAM_PREFIX = 'team:';

export const isTeamSnippet = (snippet: Pick<Snippet, 'id' | 'library'>) =>
  !!snippet.library || snippet.id.startsWith(TEAM_PREFIX);

/** Chemin du fichier d'un snippet d'équipe, relatif au dossier de la bibliothèque. */
export const teamPath = (snippet: Pick<Snippet, 'id'>) =>
  snippet.id.startsWith(TEAM_PREFIX) ? snippet.id.slice(TEAM_PREFIX.length) : '';

/**
 * Snippet personnel publié dans la bibliothèque d'équipe : une connexion n'a de sens que sur
 * ce poste, sa portée devient le type de base de cette connexion.
 */
export function toTeam(snippet: Snippet, connections: SavedConnection[]): Snippet {
  const connection = snippet.connectionId
    ? connections.find((c) => c.id === snippet.connectionId)
    : undefined;
  return {
    ...snippet,
    id: '',
    library: true,
    connectionId: '',
    provider: connection ? connection.provider : (snippet.provider ?? null),
  };
}

/** Snippet d'équipe copié dans les snippets personnels (nouvel identifiant à l'enregistrement). */
export const toPersonal = (snippet: Snippet): Snippet => ({
  ...snippet,
  id: '',
  library: undefined,
});

/** Où vit un snippet : les snippets personnels du poste, ou la bibliothèque d'équipe. */
export type SnippetHome = 'personal' | 'team';

export const snippetHome = (snippet: Pick<Snippet, 'id' | 'library'>): SnippetHome =>
  isTeamSnippet(snippet) ? 'team' : 'personal';

/**
 * Brouillon (sans identifiant) placé dans les snippets personnels ou la bibliothèque d'équipe :
 * déjà là, inchangé ; sinon converti (`toTeam`, `toPersonal`).
 */
export function draftIn(
  draft: Snippet,
  home: SnippetHome,
  connections: SavedConnection[],
): Snippet {
  if (snippetHome(draft) === home) return draft;
  return home === 'team' ? toTeam(draft, connections) : toPersonal(draft);
}

/**
 * Copie d'un snippet, à enregistrer : brouillon sans identifiant, nommé `name`, au même endroit
 * que l'original (la fenêtre propose de la ranger ailleurs).
 */
export function duplicateSnippet(snippet: Snippet, name: string): Snippet {
  const home = snippetHome(snippet);
  return { ...snippet, id: '', name, library: home === 'team' ? true : undefined };
}
