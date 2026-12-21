import { create } from 'zustand';
import type { DataPlan } from '../lib/compare/data';
import type { ReferenceData } from '../lib/referenceData';
import type { SchemaDiff } from '../lib/compare/diff';
import type {
  DataDiff,
  DataProgress,
  SchemaInfo,
  SchemaSnapshot,
  SessionInfo,
  SnapshotStep,
} from '../lib/types';

/** Côté d'une comparaison en cours : session dédiée, schémas, instantané lu. */
export interface SideState {
  /** Connexion de la session ouverte (une autre connexion choisie la remplace). */
  connectionId?: string;
  session?: SessionInfo;
  schemas?: SchemaInfo[];
  connecting?: boolean;
  error?: unknown;
  /** Étape de la lecture du schéma en cours. */
  step?: SnapshotStep;
  snapshot?: SchemaSnapshot;
  /** Côté dossier : données de référence relues, par table (`data/<table>.json`). */
  reference?: Record<string, ReferenceData>;
}

/**
 * Données comparables : chaque côté est une base ouverte ou un dossier (ses données de
 * référence ; une table sans fichier est sautée).
 */
export const dataAvailable = (state: { a: SideState; b: SideState }) =>
  [state.a, state.b].every((side) => !!side.session || !!side.reference);

/** Données d'une table : requêtes, lecture en cours, différences. */
export interface TableDataState {
  status: 'pending' | 'running' | 'done' | 'error' | 'skipped';
  plan?: DataPlan;
  diff?: DataDiff;
  progress?: DataProgress;
  error?: unknown;
}

export type ComparePhase = 'idle' | 'reading' | 'data' | 'done' | 'error' | 'cancelled';

export interface CompareState {
  phase: ComparePhase;
  a: SideState;
  b: SideState;
  diff?: SchemaDiff;
  error?: unknown;
  /** Objet affiché dans le détail (clé de `ObjectDiff`). */
  selected?: string;
  /** Objets laissés hors du script de synchronisation. */
  excluded: string[];
  /** Données par table (clé de `ObjectDiff`). */
  data: Record<string, TableDataState>;
  /** Comparaisons en cours, pour les arrêter. */
  ops: string[];
  /** Durée de la dernière comparaison (ms). */
  elapsed?: number;
}

export const EMPTY_COMPARE: CompareState = {
  phase: 'idle',
  a: {},
  b: {},
  excluded: [],
  data: {},
  ops: [],
};

interface CompareStore {
  byTab: Record<string, CompareState>;
  patch: (tabId: string, patch: Partial<CompareState>) => void;
  patchSide: (tabId: string, side: 'a' | 'b', patch: Partial<SideState>) => void;
  patchData: (tabId: string, key: string, patch: Partial<TableDataState>) => void;
  forget: (tabId: string) => void;
}

/**
 * État des comparaisons en cours, par onglet (non gardé : les sessions et les instantanés
 * ne survivent pas à un redémarrage ; la comparaison se relance en un clic).
 */
export const useCompare = create<CompareStore>()((set) => {
  const current = (byTab: Record<string, CompareState>, tabId: string) =>
    byTab[tabId] ?? EMPTY_COMPARE;
  return {
    byTab: {},
    patch: (tabId, patch) =>
      set((s) => ({ byTab: { ...s.byTab, [tabId]: { ...current(s.byTab, tabId), ...patch } } })),
    patchSide: (tabId, side, patch) =>
      set((s) => {
        const state = current(s.byTab, tabId);
        return {
          byTab: { ...s.byTab, [tabId]: { ...state, [side]: { ...state[side], ...patch } } },
        };
      }),
    patchData: (tabId, key, patch) =>
      set((s) => {
        const state = current(s.byTab, tabId);
        const data = {
          ...state.data,
          [key]: { ...(state.data[key] ?? { status: 'pending' as const }), ...patch },
        };
        return { byTab: { ...s.byTab, [tabId]: { ...state, data } } };
      }),
    forget: (tabId) =>
      set((s) => {
        const byTab = { ...s.byTab };
        delete byTab[tabId];
        return { byTab };
      }),
  };
});

export const compareState = (tabId: string) => useCompare.getState().byTab[tabId] ?? EMPTY_COMPARE;

/** Lignes qui diffèrent dans une table (modifiées ou d'un seul côté). */
export function dataSummary(data: TableDataState | undefined) {
  const d = data?.diff;
  return d ? d.changed + d.onlyA + d.onlyB : 0;
}
