// L'occasion du jour (kit `@bestiaire/seasons` : Noël, Nouvel An, Pâques, sinon la saison) pour
// les thèmes « Saisons », le logo, l'icône de la fenêtre et le ciel, selon les réglages et la date.
import { useSyncExternalStore } from 'react';
import { dayKey, msUntilTomorrow, type Occasion } from '@bestiaire/seasons';
import { occasionFor } from '../lib/seasons';
import { useSeasons } from '../store/seasons';
import { useSettings } from '../store/settings';

/** Le jour, gardé jusqu'à minuit (heure locale) : l'occasion ne peut changer qu'à ce moment. */
let today = new Date();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;

/** Un nouveau jour (minuit passé, ou l'ordinateur sort de veille) : chaque abonné se re-rend. */
function check() {
  const now = new Date();
  if (dayKey(now) !== dayKey(today)) {
    today = now;
    for (const listener of listeners) listener();
  }
  clearTimeout(timer);
  // Une seconde après minuit, pour que la nouvelle date soit bien le lendemain.
  timer = setTimeout(check, msUntilTomorrow(now) + 1000);
}
const onVisibility = () => {
  if (!document.hidden) check();
};

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    check();
    document.addEventListener('visibilitychange', onVisibility);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    }
  };
}

/**
 * Aujourd'hui (date locale), mis à jour à minuit. Astuce React : `useSyncExternalStore` lit une
 * source hors de React (ici une horloge partagée par tous les composants, un seul minuteur) et
 * re-rend les abonnés quand son instantané change ; l'instantané est le même objet toute la
 * journée, donc aucun rendu en trop.
 */
export const useToday = () => useSyncExternalStore(subscribe, () => today);

/** Occasion montrée par les thèmes « Saisons », le logo et l'icône de la fenêtre. */
export function useOccasion(): Occasion {
  const shown = useSettings((s) => s.seasonShown);
  const hemisphere = useSettings((s) => s.seasonHemisphere);
  const calendar = useSettings((s) => s.seasonCalendar);
  const date = useToday();
  return occasionFor(shown, date, { hemisphere, calendar });
}

/**
 * Le logo porte-t-il l'accessoire de l'occasion ? Celui choisi par les clics sur le logo
 * pendant la session, sinon le réglage « Logo de saison ».
 */
export function useLogoAccessory(): boolean {
  const setting = useSettings((s) => s.seasonalLogo);
  const chosen = useSeasons((s) => s.accessory);
  return chosen ?? setting;
}
