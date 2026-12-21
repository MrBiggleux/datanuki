// Onglets restaurés au lancement et réglage « Reconnecter automatiquement les onglets
// restaurés » (`reconnectOnStart`) : tant qu'un onglet restauré n'a jamais été connecté, il
// suit le réglage, même changé en cours de route.

import type { TabSession } from '../store/sessions';

/** Session d'un onglet restauré laissé déconnecté par le réglage. */
const closed = (): TabSession => ({ status: 'disconnected', completion: {} });

/** Laissé déconnecté par le réglage (jamais ouvert : pas d'information de session). */
const keptClosed = (session: TabSession | undefined) =>
  session?.status === 'disconnected' && !session.info && !session.error;

/**
 * Sessions des onglets restaurés `untouched` (jamais connectés depuis le lancement) selon le
 * réglage : désactivé, déconnectés (pas de connexion à l'affichage) ; activé, sans session
 * (connexion à l'affichage). `byTab` rendu tel quel quand rien ne change.
 */
export function restoredSessions(
  byTab: Record<string, TabSession>,
  untouched: Iterable<string>,
  reconnect: boolean,
): Record<string, TabSession> {
  let next = byTab;
  const change = (f: (copy: Record<string, TabSession>) => void) => {
    if (next === byTab) next = { ...byTab };
    f(next);
  };
  for (const id of untouched) {
    const session = byTab[id];
    if (reconnect && keptClosed(session)) change((copy) => delete copy[id]);
    else if (!reconnect && (!session || session.status === 'idle'))
      change((copy) => (copy[id] = closed()));
  }
  return next;
}

/** Onglet restauré désormais ouvert (connexion demandée) : il ne suit plus le réglage. */
export const touched = (session: TabSession | undefined) =>
  !!session && session.status !== 'idle' && !keptClosed(session);
