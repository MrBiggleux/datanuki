import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { FormatRule } from '../lib/gridFormat';

interface GridFormatsState {
  /** Règles de mise en forme conditionnelle, toutes connexions confondues. */
  rules: FormatRule[];
  add: (rule: Omit<FormatRule, 'id'>) => void;
  remove: (id: string) => void;
  /** Déplace une règle d'un cran (la première qui s'applique l'emporte). */
  move: (id: string, delta: -1 | 1) => void;
}

/** Mise en forme conditionnelle des résultats (`lib/gridFormat.ts`), gardée sur le poste. */
export const useGridFormats = create<GridFormatsState>()(
  persist(
    (set) => ({
      rules: [],
      add: (rule) => set((s) => ({ rules: [...s.rules, { ...rule, id: crypto.randomUUID() }] })),
      remove: (id) => set((s) => ({ rules: s.rules.filter((r) => r.id !== id) })),
      move: (id, delta) =>
        set((s) => {
          const rules = [...s.rules];
          const i = rules.findIndex((r) => r.id === id);
          const j = i + delta;
          if (i < 0 || j < 0 || j >= rules.length) return s;
          [rules[i], rules[j]] = [rules[j], rules[i]];
          return { rules };
        }),
    }),
    { name: 'datanuki.gridFormats', version: 1 },
  ),
);
