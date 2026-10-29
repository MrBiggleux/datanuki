import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { backend } from '../lib/backend';
import { inFolder, movedFolder } from '../lib/snippets';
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
  add: (path: string) => void;
  /** Renomme (ou retire, `to` nul) un dossier et ses sous-dossiers. */
  move: (from: string, to: string | null) => void;
}

/** Dossiers vides des snippets (le moteur ne garde que le dossier de chaque snippet). */
export const useSnippetFolders = create<SnippetFoldersState>()(
  persist(
    (set) => ({
      empty: [],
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
        })),
    }),
    { name: 'datanuki.snippetFolders', version: 1 },
  ),
);
