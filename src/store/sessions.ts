import { create } from 'zustand';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import { isFileProvider, type SessionInfo, type TableColumns } from '../lib/types';
import { connectionById, useConnections } from './connections';
import { useSettings } from './settings';
import { tabById, useTabs } from './tabs';
import { errorText, record } from './toasts';
import { askPassword } from './ui';

/**
 * État de la session d'un onglet. `idle` : jamais ouverte (connexion automatique à l'affichage) ;
 * `disconnected` : fermée par l'utilisateur (ou perdue), rouverte seulement à sa demande.
 */
export type SessionStatus = 'idle' | 'connecting' | 'connected' | 'error' | 'disconnected';

export interface TabSession {
  status: SessionStatus;
  info?: SessionInfo;
  error?: unknown;
  /** Tables et colonnes par schéma, pour l'auto-complétion. */
  completion: Record<string, TableColumns[]>;
  /**
   * Validation automatique de chaque instruction ; sinon manuelle (`lib/transactions.ts`).
   * Absente : celle des réglages. Gardée quand la session est rouverte.
   */
  autoCommit?: boolean;
  /** Transaction ouverte : modifications à valider ou annuler. */
  transaction?: boolean;
}

interface SessionsState {
  byTab: Record<string, TabSession>;
  /** Ouvre la session de l'onglet si besoin ; `null` si l'utilisateur renonce ou en cas d'échec. */
  ensure: (tabId: string) => Promise<SessionInfo | null>;
  /** Ferme la session ; l'onglet passe à « déconnecté » (ou est oublié avec `forget`). */
  disconnect: (tabId: string, forget?: boolean) => Promise<void>;
  /** Tables et colonnes d'un schéma (auto-complétion) ; `force` : relues après une modification. */
  loadCompletion: (tabId: string, schema: string, force?: boolean) => Promise<void>;
  /** Mode de validation et état de la transaction de l'onglet. */
  setTransaction: (tabId: string, value: Pick<TabSession, 'autoCommit' | 'transaction'>) => void;
}

const EMPTY: TabSession = { status: 'idle', completion: {} };

/** Ouvertures en cours, pour ne pas ouvrir deux sessions pour le même onglet. */
const pending = new Map<string, Promise<SessionInfo | null>>();

export const useSessions = create<SessionsState>()((set, get) => {
  const patch = (tabId: string, value: Partial<TabSession>) =>
    set((s) => ({ byTab: { ...s.byTab, [tabId]: { ...(s.byTab[tabId] ?? EMPTY), ...value } } }));

  const open = async (tabId: string): Promise<SessionInfo | null> => {
    const tab = tabById(tabId);
    const connection = tab?.connectionId ? connectionById(tab.connectionId) : undefined;
    if (!tab || !connection) return null;
    let password: string | undefined;
    const needsPassword =
      !isFileProvider(connection.provider) && !connection.integrated && !connection.hasPassword;
    if (needsPassword) {
      const answer = await askPassword(connection);
      if (!answer) {
        patch(tabId, { status: 'idle' });
        return null;
      }
      if (answer.remember) await useConnections.getState().save(connection, answer.password);
      else password = answer.password;
    }
    patch(tabId, { status: 'connecting', error: undefined });
    try {
      const info = await backend.openSession(connection.id, password);
      // Validation manuelle (réglage, ou choix gardé de l'onglet) : dès l'ouverture.
      const autoCommit = get().byTab[tabId]?.autoCommit ?? useSettings.getState().autoCommit;
      if (!autoCommit) await backend.setAutoCommit(info.sessionId, false);
      patch(tabId, { status: 'connected', info, completion: {}, autoCommit, transaction: false });
      useConnections.getState().touch(connection.id);
      // Schéma courant : celui choisi pour l'onglet, sinon celui du serveur.
      const schema = tabById(tabId)?.schema ?? info.server.defaultSchema;
      if (!tabById(tabId)?.schema) useTabs.getState().setSchema(tabId, schema);
      void get().loadCompletion(tabId, schema);
      return info;
    } catch (error) {
      patch(tabId, { status: 'error', error, info: undefined });
      record(
        'error',
        t('workspace.status.failed', { name: connection.name }),
        errorText(error),
        error,
        {
          connectionId: connection.id,
        },
      );
      return null;
    }
  };

  return {
    byTab: {},
    ensure(tabId) {
      const current = get().byTab[tabId];
      if (current?.status === 'connected' && current.info) return Promise.resolve(current.info);
      let promise = pending.get(tabId);
      if (!promise) {
        promise = open(tabId).finally(() => pending.delete(tabId));
        pending.set(tabId, promise);
      }
      return promise;
    },
    async disconnect(tabId, forget = false) {
      const info = get().byTab[tabId]?.info;
      set((s) => {
        const byTab = { ...s.byTab };
        if (forget) delete byTab[tabId];
        else
          byTab[tabId] = {
            status: 'disconnected',
            completion: {},
            autoCommit: s.byTab[tabId]?.autoCommit,
          };
        return { byTab };
      });
      if (info) await backend.closeSession(info.sessionId).catch(() => undefined);
    },
    setTransaction: (tabId, value) => patch(tabId, value),
    async loadCompletion(tabId, schema, force = false) {
      const info = get().byTab[tabId]?.info;
      if (!info || (!force && get().byTab[tabId]?.completion[schema])) return;
      try {
        const tables = await backend.completion(info.sessionId, schema);
        set((s) => {
          const session = s.byTab[tabId];
          if (!session) return s;
          return {
            byTab: {
              ...s.byTab,
              [tabId]: { ...session, completion: { ...session.completion, [schema]: tables } },
            },
          };
        });
      } catch {
        // Sans auto-complétion des tables : les mots-clés restent proposés.
      }
    },
  };
});

export const sessionOf = (tabId: string) => useSessions.getState().byTab[tabId];

/** Titre d'une feuille : nom donné, sinon « Feuille n ». */
export const sheetTitle = (title: string) =>
  title.startsWith('#') ? t('workspace.sheets.title', { n: title.slice(1) }) : title;

// Fermer un onglet ferme sa session.
useTabs.subscribe((state, previous) => {
  for (const tab of previous.tabs) {
    if (!state.tabs.some((t) => t.id === tab.id))
      void useSessions.getState().disconnect(tab.id, true);
  }
});
