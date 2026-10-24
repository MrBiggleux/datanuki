import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface HistoryEntry {
  id: string;
  sql: string;
  at: number;
  ms: number;
  ok: boolean;
  rows?: number;
  affected?: number | null;
}

const MAX_ENTRIES = 300;

interface HistoryState {
  /** Requêtes exécutées, par connexion, de la plus récente à la plus ancienne. */
  byConnection: Record<string, HistoryEntry[]>;
  add: (connectionId: string, entry: Omit<HistoryEntry, 'id' | 'at'>) => void;
  clear: (connectionId: string) => void;
}

export const useHistory = create<HistoryState>()(
  persist(
    (set) => ({
      byConnection: {},
      add: (connectionId, entry) =>
        set((s) => {
          const list = s.byConnection[connectionId] ?? [];
          // Même requête relancée : elle remonte en tête au lieu d'être dupliquée.
          const rest = list.filter((e) => e.sql !== entry.sql);
          const item: HistoryEntry = {
            ...entry,
            id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
            at: Date.now(),
          };
          return {
            byConnection: {
              ...s.byConnection,
              [connectionId]: [item, ...rest].slice(0, MAX_ENTRIES),
            },
          };
        }),
      clear: (connectionId) =>
        set((s) => ({ byConnection: { ...s.byConnection, [connectionId]: [] } })),
    }),
    { name: 'datanuki.history', version: 1 },
  ),
);
