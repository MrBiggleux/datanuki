import { create } from 'zustand';
import { t } from '../i18n';
import { describeError, isEngineError } from '../i18n/errors';
import { appLog } from '../lib/appLog';
import type { NotificationKind, NotificationSource } from '../lib/notifications';
import { useNotifications } from './notifications';

export type ToastKind = 'info' | 'success' | 'error' | 'progress';

export interface Toast {
  id: string;
  kind: ToastKind;
  title: string;
  detail?: string;
  /** Progression 0–1, `null` : indéterminée. */
  progress?: number | null;
}

interface ToastsState {
  toasts: Toast[];
  push: (toast: Omit<Toast, 'id'>, ms?: number) => string;
  update: (id: string, patch: Partial<Toast>, ms?: number) => void;
  dismiss: (id: string) => void;
}

let counter = 0;
const timers = new Map<string, ReturnType<typeof setTimeout>>();

export const useToasts = create<ToastsState>()((set, get) => ({
  toasts: [],
  push(toast, ms) {
    const id = `t${++counter}`;
    set((s) => ({ toasts: [...s.toasts.slice(-4), { ...toast, id }] }));
    if (ms)
      timers.set(
        id,
        setTimeout(() => get().dismiss(id), ms),
      );
    return id;
  },
  update(id, patch, ms) {
    set((s) => ({ toasts: s.toasts.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));
    clearTimeout(timers.get(id));
    if (ms)
      timers.set(
        id,
        setTimeout(() => get().dismiss(id), ms),
      );
  },
  dismiss(id) {
    clearTimeout(timers.get(id));
    timers.delete(id);
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },
}));

/** Message d'une erreur du moteur (erreur structurée côté Tauri, `Error` côté démo), traduit. */
export const errorText = (error: unknown) => describeError(error, t);

/** Entrée de l'historique (centre de notifications) ; les erreurs vont aussi au journal. */
export function record(
  kind: NotificationKind,
  title: string,
  detail?: string,
  error?: unknown,
  source?: NotificationSource,
) {
  const code = isEngineError(error) ? error.code : undefined;
  useNotifications.getState().add({ kind, title, detail, code, source });
  if (kind === 'error')
    appLog.error(`${title}${code ? ` [${code}]` : ''}${detail ? ` : ${detail}` : ''}`);
}

export const notify = {
  /** Retour immédiat sans intérêt pour l'historique (« Copié »…) : notification seule. */
  flash: (title: string) => useToasts.getState().push({ kind: 'success', title }, 2500),
  info: (title: string, detail?: string, source?: NotificationSource) => {
    record('info', title, detail, undefined, source);
    return useToasts.getState().push({ kind: 'info', title, detail }, 3500);
  },
  success: (title: string, detail?: string, source?: NotificationSource) => {
    record('success', title, detail, undefined, source);
    return useToasts.getState().push({ kind: 'success', title, detail }, 3000);
  },
  /** Alerte à remarquer (requête surveillée…) : gardée comme avertissement. */
  warning: (title: string, detail?: string, source?: NotificationSource) => {
    record('warning', title, detail, undefined, source);
    return useToasts.getState().push({ kind: 'error', title, detail }, 8000);
  },
  error: (title: string, error?: unknown, source?: NotificationSource) => {
    const detail = error === undefined ? undefined : errorText(error);
    record('error', title, detail, error, source);
    return useToasts.getState().push({ kind: 'error', title, detail }, 8000);
  },
};

/** Lance une action et signale son échec ; renvoie `undefined` en cas d'erreur. */
export async function attempt<T>(title: string, action: () => Promise<T>): Promise<T | undefined> {
  try {
    return await action();
  } catch (error) {
    notify.error(title, error);
    return undefined;
  }
}
