import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Watch } from '../lib/watches';

/**
 * Requêtes surveillées (`lib/watches.ts`), gardées entre deux lancements (stockage local,
 * repris par le transfert d'environnement), et celles en cours d'exécution (non gardées).
 */
interface WatchesState {
  watches: Watch[];
  running: string[];
  save: (watch: Watch) => void;
  patch: (id: string, patch: Partial<Watch>) => void;
  remove: (id: string) => void;
  setRunning: (id: string, on: boolean) => void;
}

export const useWatches = create<WatchesState>()(
  persist(
    (set) => ({
      watches: [],
      running: [],
      save: (watch) =>
        set((s) => ({
          watches: s.watches.some((w) => w.id === watch.id)
            ? s.watches.map((w) => (w.id === watch.id ? watch : w))
            : [...s.watches, watch],
        })),
      patch: (id, patch) =>
        set((s) => ({ watches: s.watches.map((w) => (w.id === id ? { ...w, ...patch } : w)) })),
      remove: (id) => set((s) => ({ watches: s.watches.filter((w) => w.id !== id) })),
      setRunning: (id, on) =>
        set((s) => ({
          running: on
            ? [...s.running.filter((r) => r !== id), id]
            : s.running.filter((r) => r !== id),
        })),
    }),
    {
      name: 'datanuki.watches',
      version: 1,
      partialize: (s) => ({ watches: s.watches }),
    },
  ),
);
