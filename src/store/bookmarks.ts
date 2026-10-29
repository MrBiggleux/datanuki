import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { DbObject } from '../lib/types';

/** Objet mis en signet : de quoi le retrouver dans l'arborescence. */
export type Bookmark = Pick<DbObject, 'schema' | 'name' | 'kind' | 'parent' | 'detail'>;

const same = (a: Bookmark, b: Bookmark) =>
  a.schema === b.schema && a.name === b.name && a.kind === b.kind && a.parent === b.parent;

interface BookmarksState {
  /** Signets par connexion, dans l'ordre d'ajout. */
  byConnection: Record<string, Bookmark[]>;
  toggle: (connectionId: string, object: DbObject) => void;
  forgetConnection: (connectionId: string) => void;
}

const NONE: Bookmark[] = [];

/** Signets de l'arborescence : objets d'une connexion gardés en tête, tous schémas confondus. */
export const useBookmarks = create<BookmarksState>()(
  persist(
    (set) => ({
      byConnection: {},
      toggle: (connectionId, object) =>
        set((s) => {
          const list = s.byConnection[connectionId] ?? NONE;
          const mark: Bookmark = {
            schema: object.schema,
            name: object.name,
            kind: object.kind,
            ...(object.parent ? { parent: object.parent } : {}),
            ...(object.detail ? { detail: object.detail } : {}),
          };
          const next = list.some((b) => same(b, mark))
            ? list.filter((b) => !same(b, mark))
            : [...list, mark];
          return { byConnection: { ...s.byConnection, [connectionId]: next } };
        }),
      forgetConnection: (connectionId) =>
        set((s) => {
          const { [connectionId]: _gone, ...rest } = s.byConnection;
          return { byConnection: rest };
        }),
    }),
    { name: 'datanuki.bookmarks', version: 1 },
  ),
);

/** Signets d'une connexion (tableau stable tant qu'ils ne changent pas). */
export const bookmarksOf = (s: BookmarksState, connectionId: string) =>
  s.byConnection[connectionId] ?? NONE;

export const isBookmarked = (list: Bookmark[], object: DbObject) =>
  list.some((b) => same(b, object));
