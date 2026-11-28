// Journal des modifications faites dans la grille, par connexion, de la plus récente à la
// plus ancienne (`lib/editJournal.ts`). Gardé sur ce poste (et transféré avec l'environnement,
// comme l'historique des requêtes) : il contient les valeurs modifiées.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { JournalEntry } from '../lib/editJournal';

const MAX_ENTRIES = 100;

interface EditJournalState {
  byConnection: Record<string, JournalEntry[]>;
  add: (connectionId: string, entry: Omit<JournalEntry, 'id' | 'at'>) => void;
  remove: (connectionId: string, id: string) => void;
  clear: (connectionId: string) => void;
}

export const useEditJournal = create<EditJournalState>()(
  persist(
    (set) => ({
      byConnection: {},
      add: (connectionId, entry) =>
        set((s) => {
          const item: JournalEntry = {
            ...entry,
            id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
            at: Date.now(),
          };
          const list = s.byConnection[connectionId] ?? [];
          return {
            byConnection: {
              ...s.byConnection,
              [connectionId]: [item, ...list].slice(0, MAX_ENTRIES),
            },
          };
        }),
      remove: (connectionId, id) =>
        set((s) => ({
          byConnection: {
            ...s.byConnection,
            [connectionId]: (s.byConnection[connectionId] ?? []).filter((e) => e.id !== id),
          },
        })),
      clear: (connectionId) =>
        set((s) => ({ byConnection: { ...s.byConnection, [connectionId]: [] } })),
    }),
    { name: 'datanuki.editJournal', version: 1 },
  ),
);
