import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { backend } from '../lib/backend';
import { inFolder, movedFolder, movedKeys, type SnippetSort } from '../lib/snippets';
import type { Snippet } from '../lib/types';
import { cleanFolder } from '../lib/worksheetGroups';

interface SnippetsState {
  list: Snippet[];
  load: () => Promise<void>;
  save: (snippet: Snippet) => Promise<Snippet>;
  remove: (id: string) => Promise<void>;
}

/** Snippets (requêtes types), gardés par le moteur (`snippets.json`). */
export const useSnippets = create<SnippetsState>()((set) => ({
  list: [],
  async load() {
    set({ list: await backend.listSnippets() });
  },
  async save(snippet) {
    const saved = await backend.saveSnippet(snippet);
    set((s) => ({ list: [...s.list.filter((x) => x.id !== saved.id), saved] }));
    return saved;
  },
  async remove(id) {
    await backend.deleteSnippet(id);
    set((s) => ({ list: s.list.filter((x) => x.id !== id) }));
  },
}));

interface SnippetFoldersState {
  /** Dossiers créés depuis le panneau, affichés même vides (un dossier rempli l'est déjà). */
  empty: string[];
  /** Couleur choisie pour un dossier (nom d'une couleur des connexions : `--tg-<nom>`). */
  colors: Record<string, string>;
  /** Ordre des snippets dans chaque dossier (les dossiers passent toujours avant). */
  sort: SnippetSort;
  setSort: (sort: SnippetSort) => void;
  add: (path: string) => void;
  /** Couleur d'un dossier (`null` : celle par défaut). */
  setColor: (path: string, color: string | null) => void;
  /** Renomme (ou retire, `to` nul) un dossier et ses sous-dossiers, couleurs comprises. */
  move: (from: string, to: string | null) => void;
}

/**
 * Dossiers des snippets côté interface : dossiers vides (le moteur ne garde que le dossier de
 * chaque snippet) et couleurs. Stockage local, emporté par le transfert de l'environnement.
 */
export const useSnippetFolders = create<SnippetFoldersState>()(
  persist(
    (set) => ({
      empty: [],
      colors: {},
      sort: 'name',
      setSort: (sort) => set({ sort }),
      setColor: (path, color) =>
        set((s) => {
          const { [path]: _, ...others } = s.colors;
          return { colors: color ? { ...others, [path]: color } : others };
        }),
      add: (path) =>
        set((s) => {
          const clean = cleanFolder(path);
          return clean && !s.empty.includes(clean) ? { empty: [...s.empty, clean] } : s;
        }),
      move: (from, to) =>
        set((s) => ({
          empty: [
            ...new Set(
              s.empty.flatMap((p) => {
                if (!inFolder(p, from)) return [p];
                const moved = to === null ? null : movedFolder(p, from, to);
                return moved ? [moved] : [];
              }),
            ),
          ],
          colors: movedKeys(s.colors, from, to),
        })),
    }),
    { name: 'datanuki.snippetFolders', version: 1 },
  ),
);
