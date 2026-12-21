import { useEffect, useRef } from 'react';
import { dayKey, greetingOn, SeasonalSky, type Occasion } from '@bestiaire/seasons';
import { useLogoAccessory, useOccasion, useToday } from '../../hooks/useSeason';
import { useSkyState, useThemePalette } from '../../hooks/useTheme';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { drawAppIcon } from '../../lib/seasonIcon';
import { isSeasonal } from '../../lib/themes';
import { useSettings } from '../../store/settings';
import { useToasts } from '../../store/toasts';

/** Clé des vœux déjà montrés (le jour, `AAAA-MM-JJ`). Même clé qu'avant les saisons. */
const GREETED_KEY = 'datanuki.festive.greeted';

/**
 * Saisons et fêtes (kit `@bestiaire/seasons`), monté une fois par `App` : ciel des thèmes
 * « Saisons » quand les animations le permettent (`useSkyState`), vœux du jour (Noël, Nouvel
 * An, Pâques, premier jour d'une saison ; une fois par jour, avec ces thèmes et l'occasion de
 * la date) et icône de la fenêtre coiffée de l'accessoire quand le logo le porte.
 */
export function SeasonalLayer() {
  const t = useT();
  const occasion = useOccasion();
  const palette = useThemePalette();
  const sky = useSkyState() === 'on';
  const accessory = useLogoAccessory();
  const shown = useSettings((s) => s.seasonShown);
  const hemisphere = useSettings((s) => s.seasonHemisphere);
  const calendar = useSettings((s) => s.seasonCalendar);
  const today = useToday();
  const seasonal = isSeasonal(palette);
  // Icône changée au moins une fois : sans accessoire, on ne touche pas à celle d'origine.
  const iconChanged = useRef(false);

  useEffect(() => {
    if (!accessory && !iconChanged.current) return;
    iconChanged.current = true;
    let current = true;
    void drawAppIcon(accessory ? occasion : null)
      .then((icon) => (current ? backend.setAppIcon(icon) : undefined))
      // L'icône d'origine reste ; noté dans le journal pour comprendre pourquoi.
      .catch((error: unknown) => {
        void backend
          .logFrontend('warn', `Icône de saison non posée : ${String(error)}`)
          .catch(() => {});
      });
    return () => {
      current = false;
    };
  }, [accessory, occasion]);

  useEffect(() => {
    if (!seasonal || shown !== 'auto') return;
    const greeting = greetingOn(today, { hemisphere, calendar });
    if (!greeting || localStorage.getItem(GREETED_KEY) === dayKey(today)) return;
    localStorage.setItem(GREETED_KEY, dayKey(today));
    // Hors du centre de notifications : des vœux, pas un évènement à retrouver.
    useToasts.getState().push(
      {
        kind: 'info',
        title: t(`seasons.greeting.${greeting}`),
        detail: t(`seasons.greeting.${greeting}Detail`),
      },
      7000,
    );
  }, [seasonal, shown, today, hemisphere, calendar, t]);

  const onBurst = (burst: Occasion) =>
    useToasts.getState().push({ kind: 'success', title: t(`seasons.burst.${burst}`) }, 3000);

  // Astuce React : `key` recrée le ciel quand l'occasion change (un canevas neuf, sans neige
  // restée sur les pétales).
  return sky ? (
    <SeasonalSky key={occasion} occasion={occasion} palette={palette} onBurst={onBurst} />
  ) : null;
}
