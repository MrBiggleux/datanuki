import { create } from 'zustand';
import {
  NO_CHANGES,
  type EditTarget,
  type GridChanges,
  type ReadOnlyReason,
} from '../lib/gridEdit';

/** Modification d'un résultat (onglet de résultats d'une feuille). */
export interface GridEditState {
  /** Table modifiable, raison de la lecture seule, ou recherche en cours. */
  target: EditTarget | ReadOnlyReason | 'loading';
  changes: GridChanges;
  /** Changements en cours d'application. */
  applying?: boolean;
}

interface GridEditsState {
  /** Par résultat : `feuille:numéro de l'onglet` (`editKey`). */
  byRun: Record<string, GridEditState>;
  put: (key: string, patch: Partial<GridEditState>) => void;
  forget: (key: string) => void;
}

const EMPTY: GridEditState = { target: 'loading', changes: NO_CHANGES };

export const editKey = (sheetId: string, runId: number) => `${sheetId}:${runId}`;

export const useGridEdits = create<GridEditsState>()((set) => ({
  byRun: {},
  put: (key, patch) =>
    set((s) => ({
      byRun: {
        ...s.byRun,
        [key]: { ...(s.byRun[key] ?? EMPTY), ...patch },
      },
    })),
  forget: (key) =>
    set((s) => {
      const byRun = { ...s.byRun };
      delete byRun[key];
      return { byRun };
    }),
}));
