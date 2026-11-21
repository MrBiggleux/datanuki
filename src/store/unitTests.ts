import { create } from 'zustand';
import type { UtInstall, UtItem, UtMissing, UtResult } from '../lib/utplsql';

/** Tests utPLSQL d'un onglet : arbre des suites du schéma, dernière exécution. */
export interface UnitTestsTab {
  status: 'loading' | 'ready' | 'missing' | 'error';
  /** Schéma dont les suites sont affichées. */
  owner: string;
  /** Version d'utPLSQL (« v.3.2.3.4508 »). */
  version?: string;
  /** Installation trouvée : v3 ou v2, schéma de ses objets. */
  install?: UtInstall;
  tree: UtItem[];
  error?: unknown;
  /** utPLSQL introuvable (`missing`) : pourquoi (non installé, droit manquant…). */
  missing?: UtMissing;
  /** Chemins en cours d'exécution (vide : rien ne tourne). */
  running: string[];
  /** Résultats par chemin, gardés d'une exécution à l'autre (les chemins relancés remplacés). */
  results: Record<string, UtResult>;
  /** Résumé de la dernière exécution. */
  last?: { summary: UtResult | null; paths: string[]; at: number };
  selected?: string;
  /** Tag choisi : arbre réduit à ses tests, exécutions limitées à eux (`a_tags`). */
  tag: string;
  /** Éléments repliés (tout est déplié par défaut). */
  collapsed: Record<string, true>;
}

export const EMPTY_UNIT_TESTS: UnitTestsTab = {
  status: 'loading',
  owner: '',
  tree: [],
  running: [],
  results: {},
  collapsed: {},
  tag: '',
};

interface UnitTestsState {
  byTab: Record<string, UnitTestsTab | undefined>;
  patch: (tabId: string, patch: Partial<UnitTestsTab>) => void;
  toggle: (tabId: string, path: string) => void;
  forget: (tabId: string) => void;
}

export const useUnitTests = create<UnitTestsState>()((set) => ({
  byTab: {},
  patch: (tabId, patch) =>
    set((s) => ({
      byTab: { ...s.byTab, [tabId]: { ...(s.byTab[tabId] ?? EMPTY_UNIT_TESTS), ...patch } },
    })),
  toggle: (tabId, path) =>
    set((s) => {
      const current = s.byTab[tabId] ?? EMPTY_UNIT_TESTS;
      const collapsed = { ...current.collapsed };
      if (collapsed[path]) delete collapsed[path];
      else collapsed[path] = true;
      return { byTab: { ...s.byTab, [tabId]: { ...current, collapsed } } };
    }),
  forget: (tabId) =>
    set((s) => {
      const byTab = { ...s.byTab };
      delete byTab[tabId];
      return { byTab };
    }),
}));

export const unitTestsOf = (tabId: string) =>
  useUnitTests.getState().byTab[tabId] ?? EMPTY_UNIT_TESTS;
