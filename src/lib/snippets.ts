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

/** Élément glissé dans le panneau des snippets : un snippet, ou un dossier (chemin). */
export type SnippetDragged =
  | { kind: 'snippet'; id: string; label: string; folder: string | null }
  | { kind: 'folder'; path: string; label: string };

/** Dossier parent d'un chemin (`''` : la racine). */
const parentOf = (path: string) => path.split('/').slice(0, -1).join('/');

/**
 * Le dossier `target` (`''` : la racine) accepte-t-il l'élément glissé ? Pas sa place
 * actuelle, ni un dossier dans lui-même ou dans l'un de ses sous-dossiers.
 */
export function acceptsDrop(dragged: SnippetDragged, target: string): boolean {
  if (dragged.kind === 'snippet') return (dragged.folder ?? '') !== target;
  return target !== parentOf(dragged.path) && !inFolder(target, dragged.path);
}

/** Nouveau chemin d'un dossier déposé dans `target` (`''` : la racine). */
export const droppedFolder = (path: string, target: string) =>
  cleanFolder(target ? `${target}/${path.split('/').pop()}` : path.split('/').pop());

/**
 * Valeurs par dossier (couleurs) après le renommage ou le déplacement de `from` en `to`
 * (`null` : supprimé) : sous-dossiers compris ; la valeur déjà fixée à l'arrivée l'emporte.
 */
export function movedKeys<T>(
  values: Record<string, T>,
  from: string,
  to: string | null,
): Record<string, T> {
  const kept: Record<string, T> = {};
  const moved: Record<string, T> = {};
  for (const [path, value] of Object.entries(values)) {
    if (!inFolder(path, from)) kept[path] = value;
    else if (to !== null) {
      const target = movedFolder(path, from, to);
      if (target) moved[target] = value;
    }
  }
  return { ...moved, ...kept };
}

/** Noms des champs `${nom}` (ou `${1:nom}`) d'un snippet, sans doublon, dans l'ordre. */
export function snippetFields(sql: string): string[] {
  const names = [...sql.matchAll(/\$\{(?:\d+:)?([^}]*)\}/g)].map((m) => m[1]).filter(Boolean);
  return [...new Set(names)];
}

/** Snippets proposés par l'auto-complétion : ceux de la connexion, par nom. */
export const completionSnippets = (list: Snippet[], target: SnippetTarget) =>
  list.filter((s) => applies(s, target));

/** Ordre des snippets dans chaque dossier (les dossiers restent par ordre alphabétique). */
export type SnippetSort = 'name' | 'updated' | 'created';

export const SNIPPET_SORTS: SnippetSort[] = ['name', 'updated', 'created'];

/** Ligne du panneau : un dossier, ou un snippet à sa profondeur. */
export type SnippetRow =
  | { kind: 'folder'; folder: Folder<Snippet> }
  | { kind: 'snippet'; snippet: Snippet; depth: number };

/**
 * Lignes du panneau, toujours dans le même ordre à chaque niveau : les sous-dossiers (par
 * ordre alphabétique) puis les snippets (selon `sort`) ; rien sous un dossier replié.
 */
export function snippetRows(
  groups: { folders: Folder<Snippet>[]; root: Snippet[] },
  sort: SnippetSort,
  collapsed: ReadonlySet<string> = new Set(),
): SnippetRow[] {
  const byName = (a: Snippet, b: Snippet) => a.name.localeCompare(b.name);
  const order = (a: Snippet, b: Snippet) =>
    sort === 'updated'
      ? b.updatedAt - a.updatedAt || byName(a, b)
      : sort === 'created'
        ? b.createdAt - a.createdAt || byName(a, b)
        : byName(a, b);
  const snippets = (list: Snippet[], depth: number): SnippetRow[] =>
    [...list].sort(order).map((snippet) => ({ kind: 'snippet', snippet, depth }));
  const rows: SnippetRow[] = [];
  const walk = (parent: string | null) => {
    const depth = parent === null ? 0 : parent.split('/').length;
    for (const folder of groups.folders) {
      const inside = parent === null || folder.path.startsWith(`${parent}/`);
      if (folder.depth !== depth || !inside) continue;
      rows.push({ kind: 'folder', folder });
      if (collapsed.has(folder.path)) continue;
      walk(folder.path);
      rows.push(...snippets(folder.items, depth + 1));
    }
  };
  walk(null);
  rows.push(...snippets(groups.root, 0));
  return rows;
}
