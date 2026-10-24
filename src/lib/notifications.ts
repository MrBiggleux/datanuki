/**
 * Centre de notifications : historique des erreurs et des évènements de Datanuki (comme
 * dans Gitsune). Fonctions pures, testées à part (`notifications.test.ts`) ; le store est
 * dans `src/store/notifications.ts`.
 */

export type NotificationKind = 'error' | 'warning' | 'info' | 'success';

/** Où l'évènement a eu lieu : un clic sur la notification y ramène. */
export interface NotificationSource {
  /** Connexion concernée (son onglet est ouvert s'il a été fermé depuis). */
  connectionId: string;
  /** Onglet et feuille d'une instruction en erreur (console affichée). */
  tabId?: string;
  sheetId?: string;
}

export interface AppNotification {
  id: string;
  /** Dernière occurrence (ms). */
  at: number;
  kind: NotificationKind;
  /** Message affiché (déjà traduit). */
  title: string;
  /** Précision : message d'erreur du moteur ou du serveur, instruction concernée… */
  detail?: string;
  /** Code d'erreur du moteur (`sql`, `unreachable`…). */
  code?: string;
  source?: NotificationSource;
  /** Occurrences successives du même message, réunies. */
  count: number;
  read: boolean;
}

export type NewNotification = Omit<AppNotification, 'id' | 'at' | 'count' | 'read'>;

/** Notifications gardées au plus (les plus anciennes sont oubliées). */
export const MAX_NOTIFICATIONS = 300;

/** Identité d'un message, pour réunir les répétitions. */
const key = (n: NewNotification) =>
  JSON.stringify([
    n.kind,
    n.title,
    n.detail ?? null,
    n.code ?? null,
    n.source?.connectionId ?? null,
    n.source?.sheetId ?? null,
  ]);

/**
 * Ajoute une notification en tête de l'historique. Le même message que la plus récente
 * (même erreur à chaque nouvel essai) incrémente son compteur au lieu de s'empiler.
 */
export function appendNotification(
  list: AppNotification[],
  entry: NewNotification,
  id: string,
  at: number,
  max = MAX_NOTIFICATIONS,
): AppNotification[] {
  const last = list[0];
  if (last && key(last) === key(entry)) {
    return [{ ...last, at, count: last.count + 1, read: false }, ...list.slice(1)];
  }
  return [{ ...entry, id, at, count: 1, read: false }, ...list].slice(0, max);
}

/** Texte complet d'une notification (copie, journal). */
export const notificationText = (n: Pick<AppNotification, 'title' | 'detail'>) =>
  n.detail ? `${n.title}\n${n.detail}` : n.title;
