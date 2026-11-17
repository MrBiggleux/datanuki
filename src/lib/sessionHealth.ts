// Santé des connexions ouvertes : chaque session inactive est vérifiée régulièrement par le
// moteur (aller-retour borné, connexion rouverte si un pare-feu, le délai d'inactivité du
// profil ou un redémarrage l'a coupée). Effet voulu : la pastille de l'onglet dit l'état
// réel, et la connexion, servie de temps en temps, n'est plus coupée pour inactivité.

import { t } from '../i18n';
import { isEngineError } from '../i18n/errors';
import { connectionById } from '../store/connections';
import { setLost, useSessions, type TabSession } from '../store/sessions';
import { tabById } from '../store/tabs';
import { notify, record } from '../store/toasts';
import { backend } from './backend';
import { isFileProvider, type Provider } from './types';

/** Intervalle des vérifications (bien sous les délais habituels des pare-feux). */
export const HEALTH_EVERY = 4 * 60_000;

/** Bases servies par le réseau (une base en fichier ne se coupe pas). */
const networked = (provider: Provider | undefined) =>
  !!provider && !isFileProvider(provider) && provider !== 'salesforce';

/** Onglets à vérifier : session ouverte sur une base réseau. */
export function tabsToCheck(
  byTab: Record<string, TabSession>,
  providerOf: (tabId: string) => Provider | undefined,
): string[] {
  return Object.entries(byTab)
    .filter(([tabId, s]) => s.status === 'connected' && !!s.info && networked(providerOf(tabId)))
    .map(([tabId]) => tabId);
}

const providerOf = (tabId: string) => {
  const id = tabById(tabId)?.connectionId;
  return id ? connectionById(id)?.provider : undefined;
};

/** Vérifie une session ; l'état de l'onglet suit le résultat. */
export async function checkTab(tabId: string) {
  const session = useSessions.getState().byTab[tabId];
  if (session?.status !== 'connected' || !session.info) return;
  const name = connectionById(tabById(tabId)?.connectionId ?? '')?.name ?? '';
  try {
    const health = await backend.checkSession(session.info.sessionId);
    setLost(tabId, null);
    if (health.transactionLost) {
      useSessions.getState().setTransaction(tabId, { transaction: false });
      notify.error(t('workspace.health.transactionLost', { name }));
    } else if (health.reopened) {
      record('info', t('workspace.health.reopened', { name }));
    }
  } catch (error) {
    // Session oubliée par le moteur (application relancée) : reconnexion à la demande.
    if (isEngineError(error) && error.code === 'sessionNotFound') {
      await useSessions.getState().disconnect(tabId);
      return;
    }
    setLost(tabId, error);
  }
}

let lastRound = 0;

/** Vérifie toutes les sessions réseau ouvertes (l'une après l'autre). */
export async function checkSessions() {
  lastRound = Date.now();
  for (const tabId of tabsToCheck(useSessions.getState().byTab, providerOf)) await checkTab(tabId);
}

/**
 * Vérifications régulières, et au retour sur la fenêtre si la dernière date (poste mis en
 * veille, longue absence). Rend la fonction qui les arrête.
 */
export function startHealthChecks(): () => void {
  lastRound = Date.now();
  const timer = window.setInterval(() => void checkSessions(), HEALTH_EVERY);
  const onFocus = () => {
    if (Date.now() - lastRound >= HEALTH_EVERY) void checkSessions();
  };
  window.addEventListener('focus', onFocus);
  return () => {
    window.clearInterval(timer);
    window.removeEventListener('focus', onFocus);
  };
}
