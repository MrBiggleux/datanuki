import { create } from 'zustand';
import { appendSample, type ActivitySample } from '../lib/activityChart';

interface ActivityHistoryState {
  /** Échantillons par connexion (15 dernières minutes), le temps de la session de l'application. */
  samples: Record<string, ActivitySample[]>;
  record: (connectionId: string, sample: ActivitySample) => void;
}

/**
 * Historique du graphique du centre d'activité : gardé en mémoire seulement (rien n'est écrit sur
 * le disque), il survit à la fermeture du panneau ; les lectures manquées pendant ce temps
 * laissent un trou dans le tracé.
 */
export const useActivityHistory = create<ActivityHistoryState>()((set) => ({
  samples: {},
  record: (connectionId, sample) =>
    set((s) => ({
      samples: {
        ...s.samples,
        [connectionId]: appendSample(s.samples[connectionId] ?? [], sample),
      },
    })),
}));
