// Snippets : portée (toutes les bases, un type de base, une connexion), filtre, champs
// `${nom}` à remplir après l'insertion (syntaxe des snippets de CodeMirror). Module sans
// état, testé (snippets.test.ts).

import type { Provider, Snippet } from './types';
import { cleanFolder, folderTree, type Folder } from './worksheetGroups';

/** Connexion de l'onglet, pour savoir quels snippets s'y appliquent. */
export interface SnippetTarget {
  connectionId: string | null;
  provider: Provider | null;
}

export type SnippetScope = 'all' | 'provider' | 'connection';

export const scopeOf = (snippet: Snippet): SnippetScope =>
  snippet.connectionId ? 'connection' : snippet.provider ? 'provider' : 'all';

/** Le snippet est-il proposé pour cette connexion ? */
export function applies(snippet: Snippet, target: SnippetTarget): boolean {
  switch (scopeOf(snippet)) {
    case 'connection':
      return snippet.connectionId === target.connectionId;
    case 'provider':
      return snippet.provider === target.provider;
    default:
      return true;
  }
}

const matches = (s: Snippet, q: string) =>
  !q ||
  s.name.toLowerCase().includes(q) ||
  s.sql.toLowerCase().includes(q) ||
  (s.folder ?? '').toLowerCase().includes(q) ||
  (s.description ?? '').toLowerCase().includes(q);

/**
 * Snippets rangés par dossier : ceux de la connexion (`all` faux) ou tous, filtrés par le
 * texte (nom, SQL, dossier, description).
 */
export function groupSnippets(
  list: Snippet[],
  target: SnippetTarget,
  filter = '',
  all = false,
  emptyFolders: string[] = [],
): { folders: Folder<Snippet>[]; root: Snippet[]; hidden: number } {
  const q = filter.trim().toLowerCase();
  const shown = list.filter((s) => (all || applies(s, target)) && matches(s, q));
  const hidden = list.filter((s) => !applies(s, target)).length;
  // Dossiers vides : seulement sans filtre (rien à y trouver).
  return { ...folderTree(shown, q ? [] : emptyFolders), hidden: all ? 0 : hidden };
}

/** Le dossier `folder` est-il `path` ou l'un de ses sous-dossiers ? */
export const inFolder = (folder: string | null | undefined, path: string) =>
  !!folder && (folder === path || folder.startsWith(`${path}/`));

/** Dossier après le renommage (ou le déplacement) de `from` en `to` ; inchangé hors de `from`. */
export const movedFolder = (folder: string | null | undefined, from: string, to: string | null) =>
  inFolder(folder, from)
    ? cleanFolder(`${to ?? ''}/${folder!.slice(from.length)}`)
    : (folder ?? null);

/** Noms des champs `${nom}` (ou `${1:nom}`) d'un snippet, sans doublon, dans l'ordre. */
export function snippetFields(sql: string): string[] {
  const names = [...sql.matchAll(/\$\{(?:\d+:)?([^}]*)\}/g)].map((m) => m[1]).filter(Boolean);
  return [...new Set(names)];
}

/** Snippets proposés par l'auto-complétion : ceux de la connexion, par nom. */
export const completionSnippets = (list: Snippet[], target: SnippetTarget) =>
  list.filter((s) => applies(s, target));
