// Santé des connexions ouvertes : chaque session inactive est vérifiée régulièrement par le
// moteur (aller-retour borné, connexion rouverte si un pare-feu, le délai d'inactivité du
// profil ou un redémarrage l'a coupée). Effet voulu : la pastille de l'onglet dit l'état
// réel, et la connexion, servie de temps en temps, n'est plus coupée pour inactivité.

import { t } from '../i18n';
import { isEngineError } from '../i18n/errors';
import { connectionById } from '../store/connections';
import { setLost, useSessions, type TabSession } from '../store/sessions';
import { isMobile } from '../store/platform';
import { tabById } from '../store/tabs';
import { notify, record } from '../store/toasts';
import { backend } from './backend';
import { isFileProvider, type Provider } from './types';

/** Intervalle des vérifications (bien sous les délais habituels des pare-feux). */
export const HEALTH_EVERY = 4 * 60_000;

/** Absence à partir de laquelle iOS a pu suspendre l'application. */
export const SUSPENDED_AFTER = 5_000;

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

/**
 * Faut-il vérifier au retour sur l'application ? Sur une tablette, elle est suspendue quelques
 * secondes après son départ et ses connexions sont souvent coupées : toujours, après une absence
 * qui a pu suffire. Ailleurs, elle continue de tourner : seulement si la dernière vérification date.
 */
export function checkOnReturn(
  mobile: boolean,
  away: number | null,
  sinceLastRound: number,
): boolean {
  return (mobile && away !== null && away >= SUSPENDED_AFTER) || sinceLastRound >= HEALTH_EVERY;
}

/** Vérifie toutes les sessions réseau ouvertes (l'une après l'autre). */
export async function checkSessions() {
  lastRound = Date.now();
  for (const tabId of tabsToCheck(useSessions.getState().byTab, providerOf)) await checkTab(tabId);
}

/** Vérification en cours : un retour pendant qu'elle dure ne la double pas. */
let round: Promise<void> | null = null;
const check = () => (round ??= checkSessions().finally(() => (round = null)));

/**
 * Vérifications régulières, et au retour sur la fenêtre (`checkOnReturn`). Rend la fonction qui
 * les arrête.
 */
export function startHealthChecks(): () => void {
  lastRound = Date.now();
  let hiddenAt: number | null = null;
  const timer = window.setInterval(() => void check(), HEALTH_EVERY);
  const onReturn = () => {
    if (document.visibilityState === 'hidden') return;
    const away = hiddenAt === null ? null : Date.now() - hiddenAt;
    hiddenAt = null;
    if (checkOnReturn(isMobile(), away, Date.now() - lastRound)) void check();
  };
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') hiddenAt = Date.now();
    else onReturn();
  };
  window.addEventListener('focus', onReturn);
  document.addEventListener('visibilitychange', onVisibility);
  const stopWarning = warnOpenTransactions();
  return () => {
    window.clearInterval(timer);
    window.removeEventListener('focus', onReturn);
    document.removeEventListener('visibilitychange', onVisibility);
    stopWarning();
  };
}

/**
 * Tablette : une transaction ouverte ne survit pas toujours à un changement d'application. Dit dès
 * qu'elle s'ouvre, une fois par connexion : au moment de partir, il est trop tard pour le lire.
 */
function warnOpenTransactions(): () => void {
  const warned = new Set<string>();
  return useSessions.subscribe((state, previous) => {
    if (!isMobile() || state.byTab === previous.byTab) return;
    for (const tabId of tabsToCheck(state.byTab, providerOf)) {
      const session = state.byTab[tabId];
      const id = session.info!.sessionId;
      if (!session.transaction || previous.byTab[tabId]?.transaction || warned.has(id)) continue;
      warned.add(id);
      const name = connectionById(tabById(tabId)?.connectionId ?? '')?.name ?? '';
      notify.warning(
        t('workspace.health.openOnTablet', { name }),
        t('workspace.health.openOnTabletDetail'),
      );
    }
  });
}
