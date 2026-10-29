import { create } from 'zustand';
import { backend } from '../lib/backend';

/** Résultat d'une requête, côté d'une comparaison. */
export interface ComparedResult {
  /** Identifiant du résultat gardé par le moteur. */
  resultId: string;
  sql: string;
  columns: string[];
  rows: number;
  /** Lignes lues seulement en partie (limite de lignes). */
  truncated: boolean;
  /** Connexion du résultat (nom affiché). */
  connection: string;
  at: number;
}

interface ResultCompareState {
  /** Résultat retenu (côté A), gardé par le moteur même si sa requête est réexécutée. */
  retained: ComparedResult | null;
  retain: (result: ComparedResult) => Promise<void>;
  clear: () => void;
}

/** Résultat retenu pour être comparé à un autre (avant / après, ou entre deux bases). */
export const useResultCompare = create<ResultCompareState>()((set, get) => ({
  retained: null,
  async retain(result) {
    // Copie gardée par le moteur : l'original est libéré quand la requête est réexécutée.
    const resultId = await backend.retainResult(result.resultId);
    const previous = get().retained;
    if (previous) void backend.releaseResult(previous.resultId).catch(() => undefined);
    set({ retained: { ...result, resultId } });
  },
  clear() {
    const previous = get().retained;
    if (previous) void backend.releaseResult(previous.resultId).catch(() => undefined);
    set({ retained: null });
  },
}));
