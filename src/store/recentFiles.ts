import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/** Fichier .sql ouvert récemment, avec la connexion dans laquelle il l'a été (ou aucune). */
export interface RecentFile {
  path: string;
  name: string;
  connectionId: string | null;
  openedAt: number;
}

/** Nombre de fichiers retenus. */
const KEEP = 12;

interface RecentFilesState {
  list: RecentFile[];
  /** Ajoute (ou remonte) le fichier en tête de liste. */
  add: (file: Omit<RecentFile, 'openedAt'>) => void;
  remove: (path: string) => void;
  forgetConnection: (connectionId: string) => void;
}

/** Fichiers récents (menu « + ») : seulement quand le moteur relit un fichier par son chemin. */
export const useRecentFiles = create<RecentFilesState>()(
  persist(
    (set) => ({
      list: [],
      add: (file) =>
        set((s) => ({
          list: [
            { ...file, openedAt: Date.now() },
            ...s.list.filter((f) => f.path !== file.path),
          ].slice(0, KEEP),
        })),
      remove: (path) => set((s) => ({ list: s.list.filter((f) => f.path !== path) })),
      // Les fichiers d'une connexion supprimée restent, rouverts sans connexion.
      forgetConnection: (connectionId) =>
        set((s) => ({
          list: s.list.map((f) =>
            f.connectionId === connectionId ? { ...f, connectionId: null } : f,
          ),
        })),
    }),
    { name: 'datanuki.recentFiles', version: 1 },
  ),
);
