import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { APP_VERSION, startupNotice } from '../lib/releaseNotes';
import { useHelp } from './help';

const STORAGE_KEY = 'datanuki.onboarding';

/**
 * Installation d'avant les notes de version : des réglages ou une disposition sont déjà
 * enregistrés (la démo garde ses propres clés `datanuki.demo.*`). Lu au chargement du module, avant que l'application n'écrive quoi que ce soit.
 */
const knownUser = (() => {
  try {
    return Object.keys(localStorage).some(
      (key) =>
        key.startsWith('datanuki.') && key !== STORAGE_KEY && !key.startsWith('datanuki.demo.'),
    );
  } catch {
    return false;
  }
})();

interface OnboardingState {
  /** Dernière version dont les nouveautés ont été montrées (`null` : jamais). */
  seenVersion: string | null;
  /** Version vue avant cette mise à jour : ses successeurs sont marqués « Nouveau ». */
  previousVersion: string | null;
  /** Prise en main rapide affichée. */
  tourOpen: boolean;
  startTour: () => void;
  closeTour: () => void;
  /**
   * Au démarrage : la prise en main après une installation, les notes de version après
   * une mise à jour (une seule fois par version).
   */
  greet: () => void;
}

export const useOnboarding = create<OnboardingState>()(
  persist(
    (set, get) => ({
      seenVersion: null,
      previousVersion: null,
      tourOpen: false,
      startTour: () => set({ tourOpen: true }),
      closeTour: () => set({ tourOpen: false }),
      greet() {
        // Captures d'écran automatisées (navigateur piloté) : pas d'accueil par-dessus.
        if (typeof navigator !== 'undefined' && navigator.webdriver) return;
        const { seenVersion } = get();
        const notice = startupNotice(seenVersion, APP_VERSION, knownUser);
        if (notice === null) return;
        set({ seenVersion: APP_VERSION, previousVersion: seenVersion });
        if (notice === 'tour') set({ tourOpen: true });
        else useHelp.getState().show('releases');
      },
    }),
    {
      name: STORAGE_KEY,
      version: 1,
      partialize: (s) => ({ seenVersion: s.seenVersion }),
    },
  ),
);
