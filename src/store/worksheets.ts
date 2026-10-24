import { create } from 'zustand';
import { backend } from '../lib/backend';
import type { SavedWorksheet } from '../lib/types';

interface WorksheetsState {
  /** Toutes les feuilles enregistrées, les plus récentes d'abord. */
  list: SavedWorksheet[];
  load: () => Promise<void>;
  save: (worksheet: SavedWorksheet) => Promise<SavedWorksheet>;
  remove: (id: string) => Promise<void>;
  /** Oublie les feuilles d'une connexion supprimée (le moteur les a déjà retirées). */
  forgetConnection: (connectionId: string) => void;
}

const byDate = (a: SavedWorksheet, b: SavedWorksheet) => b.updatedAt - a.updatedAt;

export const useWorksheets = create<WorksheetsState>()((set) => ({
  list: [],
  async load() {
    set({ list: await backend.listWorksheets() });
  },
  async save(worksheet) {
    const saved = await backend.saveWorksheet(worksheet);
    set((s) => ({ list: [saved, ...s.list.filter((w) => w.id !== saved.id)].sort(byDate) }));
    return saved;
  },
  async remove(id) {
    await backend.deleteWorksheet(id);
    set((s) => ({ list: s.list.filter((w) => w.id !== id) }));
  },
  forgetConnection: (connectionId) =>
    set((s) => ({ list: s.list.filter((w) => w.connectionId !== connectionId) })),
}));
