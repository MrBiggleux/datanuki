import { mapSteps, recordStep, redoStep, undoStep, type UndoStacks } from '@bestiaire/diagram';
import { create } from 'zustand';
import type { DiagramNode } from '../lib/types';
import { useDiagrams } from './diagrams';

type Stacks = UndoStacks<DiagramNode[]>;

interface DiagramHistoryState {
  /** Tables du diagramme avant chaque modification (`past`), étapes à rétablir (`future`). */
  byId: Record<string, Stacks>;
  /** Modification à venir : `before` est l'état à retrouver en l'annulant. */
  record: (id: string, before: DiagramNode[]) => void;
  undo: (id: string) => void;
  redo: (id: string) => void;
  /** Tables retirées de toutes les étapes (table supprimée de la base). */
  drop: (id: string, removed: (node: DiagramNode) => boolean) => void;
}

const nodesOf = (id: string) => useDiagrams.getState().list.find((d) => d.id === id)?.nodes;

/**
 * Annuler / rétablir les modifications d'un diagramme (tables ajoutées, retirées, déplacées,
 * disposition automatique) : pile des états précédents, par diagramme, pour la session. La
 * pile elle-même (100 étapes) vient du kit du Bestiaire (`@bestiaire/diagram`).
 *
 * Astuce React : l'historique est dans un store zustand plutôt que dans l'état du composant ;
 * il survit au changement de feuille, et une action hors composant (`dropTableFromDiagram`)
 * peut le mettre à jour.
 */
export const useDiagramHistory = create<DiagramHistoryState>()((set, get) => {
  const move = (id: string, step: typeof undoStep<DiagramNode[]>) => {
    const current = nodesOf(id);
    if (!current) return;
    // L'état courant passe sur l'autre pile.
    const result = step(get().byId[id], current);
    if (!result) return;
    set((s) => ({ byId: { ...s.byId, [id]: result.stacks } }));
    useDiagrams.getState().update(id, { nodes: result.state });
  };
  return {
    byId: {},
    record: (id, before) =>
      set((s) => ({ byId: { ...s.byId, [id]: recordStep(s.byId[id], before) } })),
    undo: (id) => move(id, undoStep),
    redo: (id) => move(id, redoStep),
    drop: (id, removed) =>
      set((s) => {
        const stacks = s.byId[id];
        if (!stacks) return s;
        const clean = mapSteps(stacks, (nodes) => nodes.filter((n) => !removed(n)));
        return { byId: { ...s.byId, [id]: clean } };
      }),
  };
});
