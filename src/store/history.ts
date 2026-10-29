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

/** Compteurs d'une connexion (statistiques de l'accueil), gardés quand on vide l'historique. */
export interface QueryStats {
  queries: number;
  errors: number;
  totalMs: number;
  lastQuery?: number;
}

interface HistoryState {
  /** Requêtes exécutées, par connexion, de la plus récente à la plus ancienne. */
  byConnection: Record<string, HistoryEntry[]>;
  /** Toutes les instructions exécutées, par connexion (l'historique, lui, dédoublonne). */
  stats: Record<string, QueryStats>;
  add: (connectionId: string, entry: Omit<HistoryEntry, 'id' | 'at'>) => void;
  clear: (connectionId: string) => void;
}

export const useHistory = create<HistoryState>()(
  persist(
    (set) => ({
      byConnection: {},
      stats: {},
      add: (connectionId, entry) =>
        set((s) => {
          const before = s.stats[connectionId] ?? { queries: 0, errors: 0, totalMs: 0 };
          const stats = {
            ...s.stats,
            [connectionId]: {
              queries: before.queries + 1,
              errors: before.errors + (entry.ok ? 0 : 1),
              totalMs: before.totalMs + entry.ms,
              lastQuery: Date.now(),
            },
          };
          const list = s.byConnection[connectionId] ?? [];
          // Même requête relancée : elle remonte en tête au lieu d'être dupliquée.
          const rest = list.filter((e) => e.sql !== entry.sql);
          const item: HistoryEntry = {
            ...entry,
            id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
            at: Date.now(),
          };
          return {
            stats,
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
