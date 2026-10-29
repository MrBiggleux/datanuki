// Actions de l'écouteur de notifications : démarrer et arrêter l'écoute d'un onglet (sur une
// connexion à part ouverte par le moteur), envoyer une notification d'essai, ou son script dans
// la feuille, copier ce qui a été reçu.

import { t } from '../i18n';
import { stopTabListener, useListeners, type ListenDraft } from '../store/listeners';
import { useSessions } from '../store/sessions';
import { notify } from '../store/toasts';
import { backend } from './backend';
import { insertIntoSheet } from './editors';
import { listenKinds, notificationLine, parseSources, sendScript } from './listen';
import type { ListenKind, Provider } from './types';

/** Saisie gardée d'une connexion, ou celle par défaut de son moteur. */
export function draftFor(draft: ListenDraft | undefined, provider: Provider): ListenDraft {
  const kinds = listenKinds(provider);
  if (draft && kinds.includes(draft.kind)) return draft;
  return {
    kind: kinds[0] ?? 'pg-notify',
    sources: '',
    consumer: '',
    browse: false,
    payload: '',
  };
}

/** Démarre l'écoute de l'onglet ; elle tourne jusqu'à `stopListening` (ou une erreur). */
export async function startListening(tabId: string, draft: ListenDraft) {
  const store = useListeners.getState();
  if (store.active[tabId]) return;
  const sources = parseSources(draft.kind, draft.sources);
  if (!sources.length) {
    notify.flash(t('listen.noSources'));
    return;
  }
  const info = await useSessions.getState().ensure(tabId);
  if (!info) return;
  const opId = crypto.randomUUID();
  store.setActive(tabId, {
    opId,
    kind: draft.kind,
    sources,
    startedAt: Date.now(),
    stopping: false,
  });
  try {
    await backend.listen(
      {
        sessionId: info.sessionId,
        kind: draft.kind,
        sources,
        consumer: draft.consumer.trim() || null,
        browse: draft.browse,
      },
      opId,
      (notification) => useListeners.getState().push(tabId, notification),
    );
  } catch (error) {
    notify.error(t('listen.failed'), error);
  } finally {
    // Une autre écoute a pu prendre la place entre-temps : seule celle-ci est retirée.
    if (useListeners.getState().active[tabId]?.opId === opId)
      useListeners.getState().setActive(tabId, undefined);
  }
}

/** Arrête l'écoute (le moteur rend la main en moins d'une seconde). */
export function stopListening(tabId: string) {
  const listener = useListeners.getState().active[tabId];
  if (!listener || listener.stopping) return;
  useListeners.getState().setActive(tabId, { ...listener, stopping: true });
  stopTabListener(tabId);
}

/** Notification d'essai envoyée par le moteur, à la première source saisie. */
export async function sendTest(tabId: string, draft: ListenDraft) {
  const target = parseSources(draft.kind, draft.sources)[0];
  if (!target) {
    notify.flash(t('listen.noSources'));
    return;
  }
  const info = await useSessions.getState().ensure(tabId);
  if (!info) return;
  try {
    await backend.notifySend({
      sessionId: info.sessionId,
      kind: draft.kind,
      target,
      payload: draft.payload,
    });
    notify.flash(t('listen.sent'));
  } catch (error) {
    notify.error(t('listen.sendFailed'), error);
  }
}

/** Script d'envoi d'essai inséré dans la feuille, à exécuter (ou adapter) depuis elle. */
export function insertSendScript(tabId: string, draft: ListenDraft) {
  const target = parseSources(draft.kind, draft.sources)[0] ?? '';
  const script = sendScript(draft.kind, target || placeholder(draft.kind), draft.payload);
  if (script) insertIntoSheet(tabId, `\n${script}\n`);
}

/** Nom d'exemple quand rien n'est saisi. */
function placeholder(kind: ListenKind): string {
  switch (kind) {
    case 'oracle-change':
      return 'SELECT * FROM ma_table';
    case 'sql-server-queue':
      return 'dbo.MaFile';
    default:
      return 'mon_canal';
  }
}

/** Notifications reçues en texte (une par ligne, des plus anciennes aux plus récentes). */
export function copyReceived(tabId: string) {
  const list = useListeners.getState().received[tabId] ?? [];
  const text = [...list]
    .reverse()
    .map((r) => notificationLine(r.notification, r.at))
    .join('\n');
  void navigator.clipboard.writeText(text).then(() => notify.flash(t('listen.copied')));
}
