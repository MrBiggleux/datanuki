import { create } from 'zustand';
import { BLIZZARD_MS, logoClick } from '../lib/festive';

/**
 * Surprises des thèmes des fêtes, le temps de la session (rien n'est gardé) : bonnet du logo,
 * tempête de neige et passage du traîneau demandés par le code Konami. Lu image par image par
 * `Snowfall` à travers `getState()`, sans abonnement : aucun rendu React pendant l'animation.
 */
interface FestiveState {
  /**
   * Bonnet du Père Noël choisi par 5 clics rapprochés sur le logo ; `null` : celui de la saison
   * (`hatSeason`, réglage `seasonalHat`).
   */
  hat: boolean | null;
  /** Instants des derniers clics sur le logo (`performance.now()`). */
  clicks: number[];
  /** Fin de la tempête de neige (`performance.now()`), 0 : pas de tempête. */
  blizzardUntil: number;
  /** Passage du traîneau demandé, pris en compte à l'image suivante. */
  sleighRequested: boolean;
  /**
   * Un clic sur le logo, qui porte le bonnet ou non (`shown`) ; le cinquième rapproché le lui
   * met ou le lui ôte. Vrai quand le bonnet vient d'être mis.
   */
  clickLogo: (now: number, shown: boolean) => boolean;
  /** Tempête de neige, et le traîneau passe. */
  storm: (now: number) => void;
  takeSleigh: () => boolean;
}

export const useFestive = create<FestiveState>()((set, get) => ({
  hat: null,
  clicks: [],
  blizzardUntil: 0,
  sleighRequested: false,
  clickLogo: (now, shown) => {
    const { clicks, hat } = logoClick(get().clicks, now);
    set(hat ? { clicks, hat: !shown } : { clicks });
    return hat && !shown;
  },
  storm: (now) => set({ blizzardUntil: now + BLIZZARD_MS, sleighRequested: true }),
  takeSleigh: () => {
    if (!get().sleighRequested) return false;
    set({ sleighRequested: false });
    return true;
  },
}));
