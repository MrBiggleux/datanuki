// Sélection de connexions sur l'accueil (actions groupées) : bascule, plage au Maj+clic dans
// l'ordre affiché, état d'un dossier (aucune, quelques-unes, toutes), étiquettes de la
// sélection. Module sans état, testé (`homeSelection.test.ts`) ; l'état vit dans
// `store/homeSelection.ts`.

import { normalizeTags, type FolderNode } from './connectionList';
import type { SavedConnection } from './types';

/** Ajoute l'identifiant s'il manque, le retire sinon. */
export function toggleId(selected: readonly string[], id: string): string[] {
  return selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id];
}

/**
 * Maj+clic : les connexions entre l'ancre et la cible, dans l'ordre affiché, ajoutées à la
 * sélection. Sans ancre affichée, la cible seule.
 */
export function rangeSelect(
  selected: readonly string[],
  order: readonly string[],
  anchor: string | null,
  target: string,
): string[] {
  const from = anchor === null ? -1 : order.indexOf(anchor);
  const to = order.indexOf(target);
  const range =
    from < 0 || to < 0 ? [target] : order.slice(Math.min(from, to), Math.max(from, to) + 1);
  const out = [...selected];
  for (const id of range) if (!out.includes(id)) out.push(id);
  return out;
}

export type GroupState = 'none' | 'some' | 'all';

/** Case d'un dossier : aucune, quelques-unes ou toutes ses connexions sélectionnées. */
export function groupState(ids: readonly string[], selected: ReadonlySet<string>): GroupState {
  const count = ids.filter((id) => selected.has(id)).length;
  return count === 0 ? 'none' : count === ids.length ? 'all' : 'some';
}

/** Connexions d'un dossier et de ses sous-dossiers, dans l'ordre de l'arborescence. */
export function idsInside(node: FolderNode): string[] {
  return [...node.connections.map((c) => c.id), ...node.folders.flatMap(idsInside)];
}

/**
 * Ordre affiché, pour les plages : en tuiles, chaque dossier (ses connexions puis ses
 * sous-dossiers) puis les connexions sans dossier ; en liste, sous-dossiers d'abord et
 * connexions triées par `sort`. Dossiers repliés sautés.
 */
export function displayOrder(
  root: FolderNode,
  view: 'grid' | 'list',
  closed: (path: string) => boolean,
  sort?: (a: SavedConnection, b: SavedConnection) => number,
): string[] {
  const out: string[] = [];
  const own = (node: FolderNode) =>
    (sort ? [...node.connections].sort(sort) : node.connections).map((c) => c.id);
  const folder = (node: FolderNode) => {
    if (closed(node.path)) return;
    if (view === 'grid') {
      out.push(...own(node));
      node.folders.forEach(folder);
    } else {
      node.folders.forEach(folder);
      out.push(...own(node));
    }
  };
  root.folders.forEach(folder);
  out.push(...own(root));
  return out;
}

/** Étiquettes connues, avec le nombre de connexions sélectionnées qui la portent. */
export function selectionTags(
  all: SavedConnection[],
  selected: ReadonlySet<string>,
): { tag: string; count: number }[] {
  const counts = new Map<string, { tag: string; count: number }>();
  for (const c of all)
    for (const tag of c.tags ?? []) {
      const key = tag.toLowerCase();
      const entry = counts.get(key) ?? { tag, count: 0 };
      if (selected.has(c.id)) entry.count += 1;
      counts.set(key, entry);
    }
  return [...counts.values()].sort((a, b) =>
    a.tag.localeCompare(b.tag, undefined, { sensitivity: 'base' }),
  );
}

/** Étiquettes d'une connexion avec `tag` ajoutée ou retirée (casse ignorée). */
export function withTag(tags: readonly string[] | undefined, tag: string, add: boolean): string[] {
  const rest = (tags ?? []).filter((t) => t.toLowerCase() !== tag.trim().toLowerCase());
  return normalizeTags(add ? [...rest, tag] : rest);
}

/** Valeur commune à la sélection, `undefined` quand elles diffèrent. */
export function common<T>(connections: SavedConnection[], value: (c: SavedConnection) => T) {
  const values = new Set(connections.map(value));
  return values.size === 1 ? [...values][0] : undefined;
}
