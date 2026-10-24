import { create } from 'zustand';
import type { DiagramNode } from '../lib/types';
import { useDiagrams } from './diagrams';

/** Étapes gardées par diagramme. */
const LIMIT = 100;

interface Stacks {
  /** Tables du diagramme avant chaque modification, la plus récente à la fin. */
  past: DiagramNode[][];
  /** Étapes annulées, à rétablir (la prochaine à la fin). */
  future: DiagramNode[][];
}

interface DiagramHistoryState {
  byId: Record<string, Stacks>;
  /** Modification à venir : `before` est l'état à retrouver en l'annulant. */
  record: (id: string, before: DiagramNode[]) => void;
  undo: (id: string) => void;
  redo: (id: string) => void;
  /** Tables retirées de toutes les étapes (table supprimée de la base). */
  drop: (id: string, removed: (node: DiagramNode) => boolean) => void;
}

const EMPTY: Stacks = { past: [], future: [] };
const nodesOf = (id: string) => useDiagrams.getState().list.find((d) => d.id === id)?.nodes;

/**
 * Annuler / rétablir les modifications d'un diagramme (tables ajoutées, retirées, déplacées,
 * disposition automatique) : pile des états précédents, par diagramme, pour la session.
 *
 * Astuce React : l'historique est dans un store zustand plutôt que dans l'état du composant ;
 * il survit au changement de feuille, et une action hors composant (`dropTableFromDiagram`)
 * peut le mettre à jour.
 */
export const useDiagramHistory = create<DiagramHistoryState>()((set, get) => {
  const move = (id: string, from: 'past' | 'future') => {
    const stacks = get().byId[id] ?? EMPTY;
    const target = stacks[from].at(-1);
    const current = nodesOf(id);
    if (!target || !current) return;
    // L'état courant passe sur l'autre pile.
    const next: Stacks =
      from === 'past'
        ? { past: stacks.past.slice(0, -1), future: [...stacks.future, current] }
        : { past: [...stacks.past, current], future: stacks.future.slice(0, -1) };
    set((s) => ({ byId: { ...s.byId, [id]: next } }));
    useDiagrams.getState().update(id, { nodes: target });
  };
  return {
    byId: {},
    record: (id, before) =>
      set((s) => ({
        byId: {
          ...s.byId,
          [id]: { past: [...(s.byId[id]?.past ?? []), before].slice(-LIMIT), future: [] },
        },
      })),
    undo: (id) => move(id, 'past'),
    redo: (id) => move(id, 'future'),
    drop: (id, removed) =>
      set((s) => {
        const stacks = s.byId[id];
        if (!stacks) return s;
        const clean = (list: DiagramNode[][]) =>
          list.map((nodes) => nodes.filter((n) => !removed(n)));
        return {
          byId: { ...s.byId, [id]: { past: clean(stacks.past), future: clean(stacks.future) } },
        };
      }),
  };
});
