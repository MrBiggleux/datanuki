import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  appendNotification,
  type AppNotification,
  type NewNotification,
} from '../lib/notifications';

interface NotificationsState {
  items: AppNotification[];
  add: (entry: NewNotification) => void;
  markAllRead: () => void;
  remove: (id: string) => void;
  clear: () => void;
}

let counter = 0;

/**
 * Historique des notifications, gardé d'une session à l'autre (borné, voir
 * `MAX_NOTIFICATIONS`). Alimenté par `notify` (`src/store/toasts.ts`) et par les
 * instructions en erreur (`runStatements`), relu dans le centre de notifications.
 */
export const useNotifications = create<NotificationsState>()(
  persist(
    (set) => ({
      items: [],
      add: (entry) =>
        set((s) => ({
          items: appendNotification(
            s.items,
            entry,
            `n${Date.now().toString(36)}${++counter}`,
            Date.now(),
          ),
        })),
      markAllRead: () =>
        set((s) =>
          s.items.some((n) => !n.read) ? { items: s.items.map((n) => ({ ...n, read: true })) } : s,
        ),
      remove: (id) => set((s) => ({ items: s.items.filter((n) => n.id !== id) })),
      clear: () => set({ items: [] }),
    }),
    { name: 'datanuki.notifications', version: 1 },
  ),
);
