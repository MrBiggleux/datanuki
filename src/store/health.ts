import { create } from 'zustand';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import type { ConnectionCheck } from '../lib/types';
import { notify } from './toasts';

/**
 * Vérification des connexions (accueil) : dernier résultat de chacune, gardé en mémoire le
 * temps du lancement (une base qui répondait hier n'en dit rien aujourd'hui).
 */
interface HealthState {
  results: Record<string, ConnectionCheck>;
  /** Connexions en cours de vérification. */
  running: Record<string, true>;
  /** Fin de la dernière vérification (ms). */
  checkedAt: number | null;
}

/** État affiché d'une connexion : résultat, vérification en cours ou rien encore. */
export type HealthStatus = ConnectionCheck['status'] | 'running' | 'unknown';

export function healthStatus(check: ConnectionCheck | undefined, running: boolean): HealthStatus {
  return running ? 'running' : (check?.status ?? 'unknown');
}

export const useHealth = create<HealthState>()(() => ({
  results: {},
  running: {},
  checkedAt: null,
}));

/**
 * Vérifie des connexions ; chaque résultat s'affiche dès qu'il arrive. Une connexion déjà en
 * cours de vérification n'est pas relancée.
 */
export async function checkConnections(ids: string[]) {
  const pending = ids.filter((id) => !useHealth.getState().running[id]);
  if (pending.length === 0) return;
  useHealth.setState((s) => {
    const results = { ...s.results };
    const running = { ...s.running };
    for (const id of pending) {
      delete results[id];
      running[id] = true;
    }
    return { results, running };
  });
  const finish = (id: string, check?: ConnectionCheck) =>
    useHealth.setState((s) => {
      const running = { ...s.running };
      delete running[id];
      return { running, results: check ? { ...s.results, [id]: check } : s.results };
    });
  try {
    await backend.checkConnections(pending, (check) => finish(check.id, check));
  } catch (error) {
    notify.error(t('check.title'), error);
  } finally {
    // Connexion supprimée entre-temps, ou erreur : plus rien en cours.
    for (const id of pending) if (useHealth.getState().running[id]) finish(id);
    useHealth.setState({ checkedAt: Date.now() });
  }
}

/** Garde le résultat d'une vérification faite ailleurs (fenêtre de la connexion). */
export function recordCheck(check: ConnectionCheck) {
  useHealth.setState((s) => ({ results: { ...s.results, [check.id]: check } }));
}

/** Oublie le résultat d'une connexion (modifiée : mot de passe, serveur…). */
export function forgetCheck(id: string) {
  if (!(id in useHealth.getState().results)) return;
  useHealth.setState((s) => {
    const results = { ...s.results };
    delete results[id];
    return { results };
  });
}
