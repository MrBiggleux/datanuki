import { create } from 'zustand';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import { isDataConnection } from '../lib/dataFiles';
import { withHostTrust } from '../lib/ssh';
import { restoredSessions, touched } from '../lib/restoredTabs';
import { forgetSchemaIndex, scheduleIndex } from '../lib/schemaIndex';
import {
  isFileProvider,
  type Relation,
  type RoutineName,
  type SessionInfo,
  type TableColumns,
} from '../lib/types';
import { connectionById, useConnections } from './connections';
import { stopTabListener } from './listeners';
import { autoCommitFor, useSettings } from './settings';
import { onTabReopened, tabById, useTabs } from './tabs';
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
  /** Clés étrangères par schéma (conditions proposées après un JOIN). */
  relations?: Record<string, Relation[]>;
  /** Fonctions, procédures, packages et leurs membres par schéma (auto-complétion). */
  routines?: Record<string, RoutineName[]>;
  /**
   * Validation automatique de chaque instruction ; sinon manuelle (`lib/transactions.ts`).
   * Absente : celle des réglages. Gardée quand la session est rouverte.
   */
  autoCommit?: boolean;
  /** Transaction ouverte : modifications à valider ou annuler. */
  transaction?: boolean;
  /**
   * Connexion trouvée coupée (erreur gardée) : le moteur la rouvre à la prochaine instruction
   * ou vérification (`lib/sessionHealth.ts`) ; pastille de l'onglet en orange d'ici là.
   */
  lost?: unknown;
  /**
   * Connexion en lecture seule dont les modifications sont autorisées pour la session
   * jusqu'à cet instant (ms) ; rétablie ensuite (`lib/safeguards.ts`).
   */
  writableUntil?: number;
}

interface SessionsState {
  byTab: Record<string, TabSession>;
  /** Ouvre la session de l'onglet si besoin ; `null` si l'utilisateur renonce ou en cas d'échec. */
  /**
   * Session de l'onglet, ouverte au besoin ; `password` : mot de passe déjà saisi (assistant),
   * sans le demander dans une fenêtre.
   */
  ensure: (tabId: string, password?: string) => Promise<SessionInfo | null>;
  /** Ferme la session ; l'onglet passe à « déconnecté » (ou est oublié avec `forget`). */
  disconnect: (tabId: string, forget?: boolean) => Promise<void>;
  /** Tables et colonnes d'un schéma (auto-complétion) ; `force` : relues après une modification. */
  loadCompletion: (tabId: string, schema: string, force?: boolean) => Promise<void>;
  /** Mode de validation et état de la transaction de l'onglet. */
  setTransaction: (tabId: string, value: Pick<TabSession, 'autoCommit' | 'transaction'>) => void;
}

const EMPTY: TabSession = { status: 'idle', completion: {} };

/** Lectures de l'auto-complétion en cours, par session et schéma. */
const completing = new Map<string, Promise<void>>();

/** Dernière lecture terminée sans tables (vide ou en échec), par session et schéma. */
const emptyAt = new Map<string, number>();

/** Délai avant de relire un schéma resté sans tables (connexion lente, droits ajoutés…). */
const RETRY_EMPTY = 30_000;

/** Appelés à chaque session ouverte, avant la lecture de l'auto-complétion. */
const openedListeners = new Set<(tabId: string, info: SessionInfo) => Promise<void>>();

/**
 * Travail à faire à l'ouverture de chaque session (fichiers de données rattachés de nouveau…) ;
 * ses erreurs sont à lui : la connexion reste ouverte. Renvoie la fonction de désabonnement.
 */
export function onSessionOpened(listener: (tabId: string, info: SessionInfo) => Promise<void>) {
  openedListeners.add(listener);
  return () => void openedListeners.delete(listener);
}

/** Ouvertures en cours, pour ne pas ouvrir deux sessions pour le même onglet. */
const pending = new Map<string, Promise<SessionInfo | null>>();

export const useSessions = create<SessionsState>()((set, get) => {
  const patch = (tabId: string, value: Partial<TabSession>) =>
    set((s) => ({ byTab: { ...s.byTab, [tabId]: { ...(s.byTab[tabId] ?? EMPTY), ...value } } }));

  const open = async (tabId: string, given?: string): Promise<SessionInfo | null> => {
    const tab = tabById(tabId);
    const connection = tab?.connectionId ? connectionById(tab.connectionId) : undefined;
    if (!tab || !connection) return null;
    let password = given;
    const needsPassword =
      !isFileProvider(connection.provider) && !connection.integrated && !connection.hasPassword;
    if (needsPassword && given === undefined) {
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
      // Clé de serveur SSH inconnue (tunnel) : approuvée par l'utilisateur, puis relancée.
      const info = await withHostTrust(() => backend.openSession(connection.id, password));
      // Validation manuelle (réglage, ou choix gardé de l'onglet) : dès l'ouverture.
      // Choix de l'onglet gardé ; sinon le réglage de ce type de base, ou le réglage général.
      // Fichiers de données (DuckDB en mémoire) : rien à valider, validation automatique.
      const autoCommit =
        get().byTab[tabId]?.autoCommit ??
        (isDataConnection(connection) || autoCommitFor(info.provider));
      if (!autoCommit) await backend.setAutoCommit(info.sessionId, false);
      patch(tabId, { status: 'connected', info, completion: {}, autoCommit, transaction: false });
      useConnections.getState().touch(connection.id);
      // Schéma courant : celui choisi pour la connexion (appliqué par le moteur), sinon
      // celui de l'onglet, sinon celui du compte.
      const schema = connection.schema?.trim()
        ? info.server.defaultSchema
        : tabById(tabId)?.schema || info.server.defaultSchema;
      if (tabById(tabId)?.schema !== schema) useTabs.getState().setSchema(tabId, schema);
      // Avant l'auto-complétion : les objets rattachés (fichiers de données) y figurent.
      for (const listener of openedListeners) await listener(tabId, info).catch(() => undefined);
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

  /**
   * Tables et colonnes du schéma (auto-complétion), puis ses clés étrangères (conditions des
   * JOIN) et ses routines (fonctions, procédures, packages et leurs membres) ; la structure
   * complète pour l'IA suit en arrière-plan. Le moteur les lit sur ses
   * connexions de catalogue, sans attendre les requêtes de la feuille.
   */
  async function readCompletion(tabId: string, info: SessionInfo, schema: string, force: boolean) {
    const sessionId = info.sessionId;
    const put = (value: Partial<TabSession>) =>
      set((s) => {
        const session = s.byTab[tabId];
        if (!session || session.info?.sessionId !== sessionId) return s;
        return { byTab: { ...s.byTab, [tabId]: { ...session, ...value } } };
      });
    try {
      const tables = await backend.completion(sessionId, schema);
      put({ completion: { ...get().byTab[tabId]?.completion, [schema]: tables } });
    } catch (error) {
      // Sans tables, seuls les mots-clés sont proposés : dit, plutôt que de rester muet.
      const connection = tabById(tabId)?.connectionId;
      record(
        'error',
        t('workspace.status.completionFailed', { schema }),
        errorText(error),
        error,
        connection ? { connectionId: connection } : undefined,
      );
    }
    scheduleIndex(sessionId, schema, force);
    try {
      const relations = await backend.relations(sessionId, schema);
      put({ relations: { ...get().byTab[tabId]?.relations, [schema]: relations } });
    } catch {
      // Sans clés étrangères : pas de conditions proposées après un JOIN.
    }
    try {
      const routines = await backend.routines(sessionId, schema);
      put({ routines: { ...get().byTab[tabId]?.routines, [schema]: routines } });
    } catch {
      // Sans routines : ni fonctions ni membres de packages proposés.
    }
  }

  return {
    byTab: {},
    ensure(tabId, password) {
      const current = get().byTab[tabId];
      if (current?.status === 'connected' && current.info) return Promise.resolve(current.info);
      let promise = pending.get(tabId);
      if (!promise) {
        promise = open(tabId, password).finally(() => pending.delete(tabId));
        pending.set(tabId, promise);
      }
      return promise;
    },
    async disconnect(tabId, forget = false) {
      const info = get().byTab[tabId]?.info;
      // L'écoute des notifications tourne sur une connexion à part : arrêtée avec la session.
      stopTabListener(tabId);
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
      if (info) {
        forgetSchemaIndex(info.sessionId);
        await backend.closeSession(info.sessionId).catch(() => undefined);
      }
    },
    setTransaction: (tabId, value) => patch(tabId, value),
    loadCompletion(tabId, schema, force = false) {
      const info = get().byTab[tabId]?.info;
      if (!info) return Promise.resolve();
      const key = `${info.sessionId}\n${schema}`;
      // Déjà lu, avec des tables. Sans tables (lecture vide ou en échec) : relu au plus toutes
      // les 30 s quand l'éditeur en redemande, plutôt que de rester muet pour la session.
      if (!force && get().byTab[tabId]?.completion[schema]?.length) return Promise.resolve();
      if (!force && Date.now() - (emptyAt.get(key) ?? 0) < RETRY_EMPTY)
        return completing.get(key) ?? Promise.resolve();
      // Même lecture déjà en cours (connexion, arborescence, définition…) : attendue.
      const running = completing.get(key);
      if (running && !force) return running;
      const loading = readCompletion(tabId, info, schema, force).finally(() => {
        if (completing.get(key) === loading) completing.delete(key);
        if (get().byTab[tabId]?.completion[schema]?.length) emptyAt.delete(key);
        else emptyAt.set(key, Date.now());
      });
      completing.set(key, loading);
      return loading;
    },
  };
});

export const sessionOf = (tabId: string) => useSessions.getState().byTab[tabId];

/** Connexion de l'onglet trouvée coupée (`lost`), ou de nouveau en état (`null`). */
export function setLost(tabId: string, error: unknown | null) {
  const current = useSessions.getState().byTab[tabId];
  // Rien à changer : le store n'est pas réécrit (pas de rendu pour rien).
  if (!current || current.status !== 'connected' || (error === null && !('lost' in current)))
    return;
  useSessions.setState((s) => {
    const { lost: _, ...rest } = s.byTab[tabId] ?? current;
    return { byTab: { ...s.byTab, [tabId]: error === null ? rest : { ...rest, lost: error } } };
  });
}

/** Titre d'une feuille : nom donné, sinon « Feuille n ». */
export const sheetTitle = (title: string) =>
  title.startsWith('#') ? t('workspace.sheets.title', { n: title.slice(1) }) : title;

// Réglage « Reconnecter automatiquement les onglets restaurés » : désactivé, les onglets
// restaurés restent déconnectés (pas de connexion à l'affichage) jusqu'à une demande (bouton,
// exécution). Suivi jusqu'à la première connexion de chacun, même changé en cours de route.
const untouched = new Set<string>();
function applyRestoredTabs() {
  const { reconnectOnStart } = useSettings.getState();
  useSessions.setState((s) => {
    const byTab = restoredSessions(s.byTab, untouched, reconnectOnStart);
    return byTab === s.byTab ? s : { byTab };
  });
}
function trackRestoredTabs() {
  for (const tab of useTabs.getState().tabs) if (tab.connectionId) untouched.add(tab.id);
  applyRestoredTabs();
}
if (useTabs.persist.hasHydrated()) trackRestoredTabs();
else useTabs.persist.onFinishHydration(trackRestoredTabs);
useSettings.subscribe((state, previous) => {
  if (untouched.size && state.reconnectOnStart !== previous.reconnectOnStart) applyRestoredTabs();
});
useSessions.subscribe((state) => {
  for (const id of untouched) if (touched(state.byTab[id])) untouched.delete(id);
});
// Connexion ouverte à la demande (clic sur la connexion à l'accueil, palette, Jump List…) :
// un onglet restauré laissé déconnecté par le réglage se connecte, comme un nouvel onglet.
onTabReopened((tabId) => {
  if (untouched.has(tabId)) void useSessions.getState().ensure(tabId);
});

// Fermer un onglet ferme sa session.
useTabs.subscribe((state, previous) => {
  for (const tab of previous.tabs) {
    if (!state.tabs.some((t) => t.id === tab.id)) {
      untouched.delete(tab.id);
      void useSessions.getState().disconnect(tab.id, true);
    }
  }
});
