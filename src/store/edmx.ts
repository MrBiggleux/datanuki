import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface EdmxLinksState {
  /** EDMX attaché à chaque connexion (hors diagramme : le diagramme garde le sien). */
  byConnection: Record<string, string>;
  attach: (connectionId: string, path: string) => void;
  detach: (connectionId: string) => void;
}

export const useEdmxLinks = create<EdmxLinksState>()(
  persist(
    (set) => ({
      byConnection: {},
      attach: (connectionId, path) =>
        set((s) => ({ byConnection: { ...s.byConnection, [connectionId]: path } })),
      detach: (connectionId) =>
        set((s) => {
          const byConnection = { ...s.byConnection };
          delete byConnection[connectionId];
          return { byConnection };
        }),
    }),
    { name: 'datanuki.edmx', version: 1 },
  ),
);
