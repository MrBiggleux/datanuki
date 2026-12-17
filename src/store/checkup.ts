import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { CheckId, CheckResult, CheckupCategory } from '../lib/checkup/model';
import type { SavedCheckupSnapshot, SnapshotStep } from '../lib/types';

/** Bilan de santé d'une feuille : lecture en cours, résultats (non gardé). */
export interface CheckupRun {
  phase: 'reading' | 'done' | 'cancelled';
  /** Étape de la lecture de la structure. */
  step?: SnapshotStep;
  /** Résultats, à mesure qu'ils arrivent (ordre du catalogue). */
  results?: CheckResult[];
  /** Contrôles pas encore terminés. */
  pending?: { id: CheckId; category: CheckupCategory }[];
  /** Fin du bilan (ms depuis l'époque) et durée (ms). */
  at?: number;
  elapsed?: number;
  /** Lecture en cours, pour l'arrêter (`compareCancel`). */
  op?: string;
  /** Session des contrôles par requête en cours, pour arrêter le contrôle en cours. */
  session?: string;
  /** Constats en cours de correction (`findingKey`). */
  fixing?: string[];
  /** Instantané enregistré pour ce bilan (mis à jour après des corrections). */
  snapshotId?: string;
  /** Bilans précédents du schéma, les plus récents d'abord (`previousSnapshots`). */
  history?: SavedCheckupSnapshot[];
  /** Bilan précédent choisi pour la comparaison ; par défaut, le plus récent. */
  baseline?: string;
}

interface CheckupState {
  /** Par feuille (`tabId:sheetId`). */
  runs: Record<string, CheckupRun>;
  patch: (key: string, value: Partial<CheckupRun>) => void;
  forget: (key: string) => void;
}

/** Bilans des feuilles ouvertes (relus à la réouverture : non persistés). */
export const useCheckup = create<CheckupState>()((set) => ({
  runs: {},
  patch: (key, value) =>
    set((s) => ({
      runs: { ...s.runs, [key]: { ...(s.runs[key] ?? { phase: 'reading' }), ...value } },
    })),
  forget: (key) =>
    set((s) => {
      const { [key]: _gone, ...rest } = s.runs;
      return { runs: rest };
    }),
}));

/** Constat ignoré : motif (éventuellement vide) et date. */
export interface IgnoredFinding {
  reason: string;
  at: number;
}

interface IgnoredState {
  /** Par connexion, puis par clé de constat (`findingKey`). */
  byConnection: Record<string, Record<string, IgnoredFinding>>;
  ignore: (connectionId: string, key: string, reason: string) => void;
  restore: (connectionId: string, key: string) => void;
  forgetConnection: (connectionId: string) => void;
}

const NONE: Record<string, IgnoredFinding> = {};

/** Constats ignorés du bilan de santé, gardés par connexion (stockage local). */
export const useCheckupIgnored = create<IgnoredState>()(
  persist(
    (set) => ({
      byConnection: {},
      ignore: (connectionId, key, reason) =>
        set((s) => ({
          byConnection: {
            ...s.byConnection,
            [connectionId]: { ...s.byConnection[connectionId], [key]: { reason, at: Date.now() } },
          },
        })),
      restore: (connectionId, key) =>
        set((s) => {
          const { [key]: _gone, ...rest } = s.byConnection[connectionId] ?? NONE;
          return { byConnection: { ...s.byConnection, [connectionId]: rest } };
        }),
      forgetConnection: (connectionId) =>
        set((s) => {
          const { [connectionId]: _gone, ...rest } = s.byConnection;
          return { byConnection: rest };
        }),
    }),
    { name: 'datanuki.checkupIgnored', version: 1 },
  ),
);

/** Constats ignorés d'une connexion (objet stable tant qu'ils ne changent pas). */
export const ignoredOf = (s: IgnoredState, connectionId: string | null | undefined) =>
  (connectionId && s.byConnection[connectionId]) || NONE;
