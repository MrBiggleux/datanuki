// Thèmes de l'application : la liste ; les couleurs sont dans styles/themes.css.
import { OCCASIONS, type Occasion } from '@bestiaire/seasons';

export type ThemeKind = 'light' | 'dark';

export interface ThemeInfo {
  id: string;
  kind: ThemeKind;
  /** Nom propre (Darcula, Nord…) ; sinon traduit (`common.themes.<id>`, voir themeName.ts). */
  name?: string;
}

export const THEMES: ThemeInfo[] = [
  { id: 'datanuki-dark', kind: 'dark' },
  { id: 'darcula', kind: 'dark', name: 'Darcula' },
  { id: 'one-dark', kind: 'dark', name: 'One Dark' },
  { id: 'nord', kind: 'dark', name: 'Nord' },
  { id: 'solarized-dark', kind: 'dark' },
  { id: 'github-dark', kind: 'dark' },
  { id: 'seasonal-dark', kind: 'dark' },
  { id: 'high-contrast-dark', kind: 'dark' },
  { id: 'datanuki-light', kind: 'light' },
  { id: 'intellij-light', kind: 'light' },
  { id: 'github-light', kind: 'light' },
  { id: 'solarized-light', kind: 'light' },
  { id: 'seasonal-light', kind: 'light' },
  { id: 'high-contrast-light', kind: 'light' },
];

/** Thèmes du contraste élevé (réglage d'accessibilité ou préférence du système). */
export const HIGH_CONTRAST_THEMES: Record<ThemeKind, string> = {
  dark: 'high-contrast-dark',
  light: 'high-contrast-light',
};

export const DEFAULT_THEMES: Record<ThemeKind, string> = {
  dark: 'datanuki-dark',
  light: 'datanuki-light',
};

/** Thème de cette famille : celui choisi s'il existe (et est de la bonne famille). */
export function themeFor(kind: ThemeKind, id: string | undefined) {
  const theme = THEMES.find((t) => t.id === id);
  return theme?.kind === kind ? theme.id : DEFAULT_THEMES[kind];
}

/**
 * Thèmes « Saisons » : leurs couleurs suivent l'occasion du jour (Noël, Nouvel An, Pâques,
 * sinon la saison : kit `@bestiaire/seasons`), une palette par famille et par occasion dans
 * styles/themes.css. Ils remplacent les thèmes des fêtes (`festive-dark`, `festive-light`).
 */
export const SEASONAL_THEMES: Record<ThemeKind, string> = {
  dark: 'seasonal-dark',
  light: 'seasonal-light',
};

/** Thèmes des fêtes d'avant les saisons : un choix gardé passe au thème « Saisons ». */
export const LEGACY_THEMES: Record<string, string> = {
  'festive-dark': SEASONAL_THEMES.dark,
  'festive-light': SEASONAL_THEMES.light,
};

/** Thème « Saisons » (celui choisi, ou la variante d'une occasion) ? */
export const isSeasonal = (id: string) => id.startsWith('seasonal-');

/**
 * Palette appliquée pour un thème : la variante de l'occasion pour un thème « Saisons »
 * (`seasonal-dark-christmas`…), le thème lui-même sinon.
 */
export const seasonalPalette = (id: string, occasion: Occasion) =>
  id === SEASONAL_THEMES.dark || id === SEASONAL_THEMES.light ? `${id}-${occasion}` : id;

/** Toutes les variantes des thèmes « Saisons » (une par famille et par occasion). */
export const SEASONAL_VARIANTS = Object.values(SEASONAL_THEMES).flatMap((id) =>
  OCCASIONS.map((occasion) => seasonalPalette(id, occasion)),
);
