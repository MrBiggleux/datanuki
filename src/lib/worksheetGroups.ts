// Feuilles enregistrées d'une connexion rangées pour la liste : épinglées d'abord, puis par
// dossier (« a/b » : imbriqués), puis à la racine. Module sans état, testé
// (worksheetGroups.test.ts).

import type { SavedWorksheet } from './types';

/** Dossier saisi ramené à sa forme rangée (« a / b/ » → « a/b ») ; vide : aucun. */
export function cleanFolder(text: string | null | undefined): string | null {
  const parts = (text ?? '')
    .split('/')
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length ? parts.join('/') : null;
}

/** Élément rangé par dossier (feuille enregistrée, snippet). */
interface Filed {
  name: string;
  folder?: string | null;
}

export interface Folder<T> {
  path: string;
  /** Profondeur (0 : dossier de premier niveau). */
  depth: number;
  /** Éléments rangés directement dans ce dossier. */
  items: T[];
  /** Éléments de ce dossier et de ses sous-dossiers. */
  total: number;
}

export type WorksheetFolder = Folder<SavedWorksheet>;

/**
 * Éléments rangés par dossier (« a/b » : imbriqués ; parents créés au besoin, un parent
 * avant ses enfants), triés par nom ; ceux sans dossier à part (`root`). `empty` : dossiers
 * affichés même vides (créés avant d'y ranger quoi que ce soit).
 */
export function folderTree<T extends Filed>(
  items: T[],
  empty: string[] = [],
): { folders: Folder<T>[]; root: T[] } {
  const byName = (a: T, b: T) => a.name.localeCompare(b.name);
  const folders = new Map<string, Folder<T>>();
  const folder = (path: string) => {
    let entry = folders.get(path);
    if (!entry) {
      entry = { path, depth: path.split('/').length - 1, items: [], total: 0 };
      folders.set(path, entry);
    }
    return entry;
  };
  const root: T[] = [];
  for (const item of items) {
    const path = cleanFolder(item.folder);
    if (!path) {
      root.push(item);
      continue;
    }
    folder(path).items.push(item);
    const parts = path.split('/');
    for (let i = 1; i <= parts.length; i++) folder(parts.slice(0, i).join('/')).total++;
  }
  for (const path of empty) {
    const parts = cleanFolder(path)?.split('/') ?? [];
    for (let i = 1; i <= parts.length; i++) folder(parts.slice(0, i).join('/'));
  }
  for (const entry of folders.values()) entry.items.sort(byName);
  return {
    // « a » avant « a/b » avant « b » : l'ordre des chemins, partie par partie.
    folders: [...folders.values()].sort((a, b) => {
      const pa = a.path.split('/');
      const pb = b.path.split('/');
      for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
        const c = pa[i].localeCompare(pb[i]);
        if (c) return c;
      }
      return pa.length - pb.length;
    }),
    root,
  };
}

export interface WorksheetGroups {
  pinned: SavedWorksheet[];
  /** Dossiers dans l'ordre d'affichage (un parent avant ses enfants). */
  folders: WorksheetFolder[];
  root: SavedWorksheet[];
}

const matches = (w: SavedWorksheet, q: string) =>
  !q ||
  w.name.toLowerCase().includes(q) ||
  w.sql.toLowerCase().includes(q) ||
  (w.folder ?? '').toLowerCase().includes(q);

/** Feuilles de la connexion, filtrées par le texte (nom, SQL, dossier), puis rangées. */
export function groupWorksheets(
  list: SavedWorksheet[],
  connectionId: string | null,
  filter = '',
): WorksheetGroups {
  const q = filter.trim().toLowerCase();
  const mine = list.filter((w) => w.connectionId === connectionId && matches(w, q));
  const pinned = mine.filter((w) => w.pinned).sort((a, b) => a.name.localeCompare(b.name));
  return { pinned, ...folderTree(mine.filter((w) => !w.pinned)) };
}

/** Dossiers existants des feuilles de la connexion (suggestions au rangement). */
export function worksheetFolders(list: SavedWorksheet[], connectionId: string | null): string[] {
  const paths = new Set<string>();
  for (const w of list) {
    const path = w.connectionId === connectionId ? cleanFolder(w.folder) : null;
    if (path) paths.add(path);
  }
  return [...paths].sort((a, b) => a.localeCompare(b));
}

/** Un dossier (ou l'un de ses parents) est-il replié ? */
export const hiddenBy = (path: string, collapsed: ReadonlySet<string>) => {
  const parts = path.split('/');
  for (let i = 1; i < parts.length; i++)
    if (collapsed.has(parts.slice(0, i).join('/'))) return true;
  return false;
};

/** Nom de fichier tiré du nom d'une feuille (caractères interdits sous Windows remplacés). */
export const sqlFileName = (name: string) =>
  `${name.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'feuille'}.sql`;
