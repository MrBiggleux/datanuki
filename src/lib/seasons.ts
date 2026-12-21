// Saisons et fêtes (kit `@bestiaire/seasons`, vendor/bestiaire/docs/KIT.md) : les règles de
// Datanuki, pures et testées (seasons.test.ts). Le calendrier, le ciel animé, les accessoires
// du logo et les surprises sont dans le kit ; Datanuki garde ses réglages, ses textes et ses
// couleurs (variables `--season-*` de styles/themes.css).
import { occasionOn, type CalendarOptions, type Occasion } from '@bestiaire/seasons';
import { isSeasonal } from './themes';

/** Occasion montrée par les thèmes « Saisons » et le logo : celle de la date, ou une choisie. */
export type SeasonShown = 'auto' | Occasion;

/** Occasion montrée : celle choisie, ou celle de la date. */
export function occasionFor(shown: SeasonShown, date: Date, options: CalendarOptions): Occasion {
  return shown === 'auto' ? occasionOn(date, options) : shown;
}

/**
 * Ciel des thèmes « Saisons » (`<SeasonalSky>` du kit) : il s'anime (`on`), ou la raison pour
 * laquelle il ne s'anime pas, dite par le réglage « Ciel animé ». Seule règle, suivie aussi par
 * `SeasonalLayer`. Reprend `useSnowState` (neige des thèmes des fêtes).
 */
export type SkyState = 'on' | 'off' | 'theme' | 'animations' | 'lite' | 'system';

export function skyState(input: {
  /** Réglage « Ciel animé ». */
  setting: boolean;
  /** Palette affichée (variante d'occasion pour un thème « Saisons »). */
  palette: string;
  /** Réglage « Animations ». */
  animations: boolean;
  /** Affichage allégé actif (chaque image y est dessinée par le processeur). */
  lite: boolean;
  /** Le système demande moins d'animations (`prefers-reduced-motion`). */
  reducedMotion: boolean;
}): SkyState {
  if (!input.setting) return 'off';
  if (!isSeasonal(input.palette)) return 'theme';
  if (!input.animations) return 'animations';
  if (input.lite) return 'lite';
  if (input.reducedMotion) return 'system';
  return 'on';
}
