import { logoClick } from '@bestiaire/seasons';
import { create } from 'zustand';

/**
 * Surprises des saisons, le temps de la session (rien n'est gardé) : l'accessoire du logo mis
 * ou ôté par cinq clics rapprochés (`logoClick` du kit `@bestiaire/seasons`). La rafale du code
 * Konami et le passant rare vivent dans le ciel du kit (`<SeasonalSky>`).
 */
interface SeasonsState {
  /** Accessoire choisi par les clics sur le logo ; `null` : le réglage « Logo de saison ». */
  accessory: boolean | null;
  /** Instants des derniers clics sur le logo (`performance.now()`). */
  clicks: number[];
  /**
   * Un clic sur le logo, qui porte l'accessoire ou non (`shown`) ; le cinquième rapproché le
   * lui met ou le lui ôte. Vrai quand l'accessoire vient d'être mis.
   */
  clickLogo: (now: number, shown: boolean) => boolean;
}

export const useSeasons = create<SeasonsState>()((set, get) => ({
  accessory: null,
  clicks: [],
  clickLogo: (now, shown) => {
    const { clicks, toggle } = logoClick(get().clicks, now);
    set(toggle ? { clicks, accessory: !shown } : { clicks });
    return toggle && !shown;
  },
}));
