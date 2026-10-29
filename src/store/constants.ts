import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ConstantPackage } from '../lib/sql/packages';

/** Clé d'un package : « SCHÉMA.PACKAGE ». */
export const packageKey = (schema: string, name: string) => `${schema}.${name}`;

interface ConstantsState {
  /** Packages de constantes de chaque connexion (« SCHÉMA.PACKAGE »), gardés. */
  flagged: Record<string, string[]>;
  /** Packages reconnus par un motif des réglages mais démarqués, par connexion. */
  excluded: Record<string, string[]>;
  /** Constantes lues, par session puis package (non gardées : relues à la connexion). */
  loaded: Record<string, Record<string, ConstantPackage>>;
  /** Choix d'une connexion (packages marqués, packages reconnus démarqués). */
  setChoices: (connectionId: string, flagged: string[], excluded: string[]) => void;
  put: (sessionId: string, value: ConstantPackage) => void;
  /** Oublie les constantes lues d'une session (package recompilé, relecture demandée). */
  forget: (sessionId: string, key?: string) => void;
}

const NONE: string[] = [];

/**
 * Packages de constantes (Oracle) : leurs constantes remplacent `PKG.CONSTANTE` dans les
 * requêtes avant l'exécution et sont proposées par l'auto-complétion (`lib/constantActions.ts`).
 */
export const useConstants = create<ConstantsState>()(
  persist(
    (set) => ({
      flagged: {},
      loaded: {},
      excluded: {},
      setChoices: (connectionId, flagged, excluded) =>
        set((s) => ({
          flagged: { ...s.flagged, [connectionId]: flagged },
          excluded: { ...s.excluded, [connectionId]: excluded },
        })),
      put: (sessionId, value) =>
        set((s) => ({
          loaded: {
            ...s.loaded,
            [sessionId]: {
              ...s.loaded[sessionId],
              [packageKey(value.schema, value.name)]: value,
            },
          },
        })),
      forget: (sessionId, key) =>
        set((s) => {
          const loaded = { ...s.loaded };
          if (key && loaded[sessionId]) {
            const { [key]: _gone, ...rest } = loaded[sessionId];
            loaded[sessionId] = rest;
          } else delete loaded[sessionId];
          return { loaded };
        }),
    }),
    {
      name: 'datanuki.constantPackages',
      version: 1,
      partialize: (s) => ({ flagged: s.flagged, excluded: s.excluded }),
    },
  ),
);

/** Packages marqués à la main d'une connexion (tableau stable tant qu'ils ne changent pas). */
export const flaggedOf = (s: ConstantsState, connectionId: string | null | undefined) =>
  (connectionId && s.flagged[connectionId]) || NONE;

/** Packages reconnus par un motif mais démarqués pour la connexion (tableau stable). */
export const excludedOf = (s: ConstantsState, connectionId: string | null | undefined) =>
  (connectionId && s.excluded[connectionId]) || NONE;
