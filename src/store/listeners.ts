import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { backend } from '../lib/backend';
import { MAX_RECEIVED } from '../lib/listen';
import type { DbNotification, ListenKind } from '../lib/types';

/** Saisie du panneau, gardée par connexion. */
export interface ListenDraft {
  kind: ListenKind;
  /** Sources telles que saisies (`parseSources`). */
  sources: string;
  /** File AQ multi-consommateurs : abonné. */
  consumer: string;
  /** File AQ : parcourir sans retirer. */
  browse: boolean;
  /** Contenu de la notification d'essai. */
  payload: string;
}

/** Écoute en cours d'un onglet (une par session). */
export interface ActiveListener {
  opId: string;
  kind: ListenKind;
  sources: string[];
  startedAt: number;
  /** Arrêt demandé, pas encore confirmé par le moteur. */
  stopping: boolean;
}

export interface Received {
  id: number;
  at: number;
  notification: DbNotification;
}

interface ListenersState {
  drafts: Record<string, ListenDraft>;
  /** Par onglet. */
  active: Record<string, ActiveListener | undefined>;
  received: Record<string, Received[] | undefined>;
  /** Notifications arrivées depuis le dernier coup d'œil au panneau (pastille). */
  unseen: Record<string, number | undefined>;
  setDraft: (connectionId: string, draft: ListenDraft) => void;
  setActive: (tabId: string, listener: ActiveListener | undefined) => void;
  push: (tabId: string, notification: DbNotification) => void;
  clear: (tabId: string) => void;
  markSeen: (tabId: string) => void;
}

let nextId = 1;

/**
 * Écouteur de notifications de la base : saisie par connexion (gardée), écoute en cours et
 * notifications reçues par onglet (`lib/listenActions.ts`).
 */
export const useListeners = create<ListenersState>()(
  persist(
    (set) => ({
      drafts: {},
      active: {},
      received: {},
      unseen: {},
      setDraft: (connectionId, draft) =>
        set((s) => ({ drafts: { ...s.drafts, [connectionId]: draft } })),
      setActive: (tabId, listener) => set((s) => ({ active: { ...s.active, [tabId]: listener } })),
      push: (tabId, notification) =>
        set((s) => {
          const list = s.received[tabId] ?? [];
          const item = { id: nextId++, at: Date.now(), notification };
          // Les plus récentes d'abord ; les plus anciennes partent au-delà de la limite.
          const next = [item, ...list].slice(0, MAX_RECEIVED);
          return {
            received: { ...s.received, [tabId]: next },
            unseen: { ...s.unseen, [tabId]: (s.unseen[tabId] ?? 0) + 1 },
          };
        }),
      clear: (tabId) =>
        set((s) => ({
          received: { ...s.received, [tabId]: [] },
          unseen: { ...s.unseen, [tabId]: 0 },
        })),
      markSeen: (tabId) =>
        set((s) => (s.unseen[tabId] ? { unseen: { ...s.unseen, [tabId]: 0 } } : s)),
    }),
    {
      name: 'datanuki.listeners',
      version: 1,
      // Seule la saisie survit au redémarrage : une écoute ne reprend jamais d'elle-même.
      partialize: (s) => ({ drafts: s.drafts }),
    },
  ),
);

/** Arrête l'écoute d'un onglet (session fermée, onglet fermé). */
export function stopTabListener(tabId: string) {
  const listener = useListeners.getState().active[tabId];
  if (listener) void backend.listenStop(listener.opId).catch(() => undefined);
}
