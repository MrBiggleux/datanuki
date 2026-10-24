import { create } from 'zustand';
import { backend } from '../lib/backend';
import type { Diagram } from '../lib/types';

interface DiagramsState {
  /** Tous les diagrammes, les plus récents d'abord. */
  list: Diagram[];
  load: () => Promise<void>;
  /** Enregistre aussitôt (création, renommage). */
  save: (diagram: Diagram) => Promise<Diagram>;
  /**
   * Modification au fil de l'eau (déplacement d'une table…) : appliquée tout de suite à
   * l'affichage, enregistrée après une courte pause.
   */
  update: (id: string, patch: Partial<Diagram>) => void;
  remove: (id: string) => Promise<void>;
  forgetConnection: (connectionId: string) => void;
}

const byDate = (a: Diagram, b: Diagram) => b.updatedAt - a.updatedAt;
const timers = new Map<string, ReturnType<typeof setTimeout>>();

export const useDiagrams = create<DiagramsState>()((set, get) => ({
  list: [],
  async load() {
    set({ list: await backend.listDiagrams() });
  },
  async save(diagram) {
    const saved = await backend.saveDiagram(diagram);
    set((s) => ({ list: [saved, ...s.list.filter((d) => d.id !== saved.id)].sort(byDate) }));
    return saved;
  },
  update(id, patch) {
    set((s) => ({ list: s.list.map((d) => (d.id === id ? { ...d, ...patch } : d)) }));
    clearTimeout(timers.get(id));
    timers.set(
      id,
      setTimeout(() => {
        timers.delete(id);
        const diagram = get().list.find((d) => d.id === id);
        if (diagram) void backend.saveDiagram(diagram).catch(() => undefined);
      }, 600),
    );
  },
  async remove(id) {
    clearTimeout(timers.get(id));
    await backend.deleteDiagram(id);
    set((s) => ({ list: s.list.filter((d) => d.id !== id) }));
  },
  forgetConnection: (connectionId) =>
    set((s) => ({ list: s.list.filter((d) => d.connectionId !== connectionId) })),
}));
