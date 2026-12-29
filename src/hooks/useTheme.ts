import { useLayoutEffect, useSyncExternalStore } from 'react';
import { liteActive, useRenderEnv } from '../lib/renderMode';
import { skyState, type SkyState } from '../lib/seasons';
import { HIGH_CONTRAST_THEMES, seasonalPalette, themeFor, type ThemeKind } from '../lib/themes';
import { useRowHeight, useTouch } from './useTouch';
import { CODE_FONTS, useSettings } from '../store/settings';
import { useOccasion } from './useSeason';

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const contrastQuery = window.matchMedia('(prefers-contrast: more)');
const forcedColorsQuery = window.matchMedia('(forced-colors: active)');

/** Suit une media query (astuce React : `useSyncExternalStore` pour une source externe). */
function useMedia(query: MediaQueryList) {
  return useSyncExternalStore(
    (notify) => {
      query.addEventListener('change', notify);
      return () => query.removeEventListener('change', notify);
    },
    () => query.matches,
  );
}

/** Famille affichée : celle du mode choisi, ou celle du système. */
export function useThemeKind(): ThemeKind {
  const theme = useSettings((s) => s.theme);
  const systemDark = useMedia(darkQuery);
  return theme === 'system' ? (systemDark ? 'dark' : 'light') : theme;
}

/**
 * Affichage allégé actif (Réglages › Apparence) : choisi, ou automatique sans carte
 * graphique ou dans une session à distance (voir lib/renderMode.ts).
 */
export function useLiteMode(): boolean {
  const mode = useSettings((s) => s.liteMode);
  // Astuce React : deux sélecteurs étroits (un booléen chacun) plutôt que tout l'objet ;
  // le composant ne se re-rend que si l'un d'eux change.
  const software = useRenderEnv((s) => s.software);
  const remote = useRenderEnv((s) => s.remote);
  return liteActive(mode, { software, remote });
}

/**
 * Animations actives : réglage de l'application et préférence du système ; aucune en
 * affichage allégé (chaque image y est dessinée par le processeur).
 */
export function useAnimations() {
  const enabled = useSettings((s) => s.animations);
  const reduced = useMedia(motionQuery);
  const lite = useLiteMode();
  return enabled && !reduced && !lite;
}

/** Contraste élevé : réglage de l'application, ou préférence du système. */
export function useHighContrast() {
  const contrast = useSettings((s) => s.contrast);
  const systemMore = useMedia(contrastQuery);
  const forced = useMedia(forcedColorsQuery);
  return contrast === 'more' || (contrast === 'system' && (systemMore || forced));
}

/**
 * Palette affichée : contraste élevé, ou thème choisi pour la famille affichée (pour un thème
 * « Saisons », la variante de l'occasion du jour).
 */
export function useThemePalette(): string {
  const lightTheme = useSettings((s) => s.lightTheme);
  const darkTheme = useSettings((s) => s.darkTheme);
  const kind = useThemeKind();
  const highContrast = useHighContrast();
  const occasion = useOccasion();
  return highContrast
    ? HIGH_CONTRAST_THEMES[kind]
    : seasonalPalette(themeFor(kind, kind === 'dark' ? darkTheme : lightTheme), occasion);
}

/**
 * Ciel des thèmes « Saisons » : il s'anime, ou la raison pour laquelle il ne s'anime pas
 * (lib/seasons.ts `skyState`), montrée par le réglage « Ciel animé ».
 */
export function useSkyState(): SkyState {
  const setting = useSettings((s) => s.seasonalSky);
  const animations = useSettings((s) => s.animations);
  const palette = useThemePalette();
  const lite = useLiteMode();
  const reducedMotion = useMedia(motionQuery);
  return skyState({ setting, palette, animations, lite, reducedMotion });
}

/**
 * Applique les réglages d'apparence sur `<html>` : thème (`data-palette`, `data-kind`, voir
 * styles/themes.css), animations (`data-motion`), affichage allégé (`data-lite`), focus
 * renforcé (`data-focus`) et variables CSS.
 */
export function useTheme(): ThemeKind {
  const { accent, codeFont, codeSize, strongFocus } = useSettings();
  const rowHeight = useRowHeight();
  const touch = useTouch();
  const animations = useAnimations();
  const lite = useLiteMode();
  const kind = useThemeKind();
  const highContrast = useHighContrast();
  const palette = useThemePalette();

  // Avant l'affichage (astuce React : `useLayoutEffect`), pour ne jamais montrer un
  // instant l'ancien thème.
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.kind = kind;
    root.dataset.palette = palette;
    root.dataset.motion = animations ? 'on' : 'off';
    // Affichage allégé : sans flou ni grandes ombres (styles/app.css, styles/themes.css).
    if (lite) root.dataset.lite = 'on';
    else delete root.dataset.lite;
    // Au doigt : cibles agrandies (styles/touch.css).
    if (touch) root.dataset.touch = 'on';
    else delete root.dataset.touch;
    root.dataset.focus = strongFocus || highContrast ? 'strong' : 'normal';
    // Accent personnalisé ignoré en contraste élevé : celui du thème est choisi pour être lisible.
    if (accent && !highContrast) root.style.setProperty('--accent', accent);
    else root.style.removeProperty('--accent');
    root.style.setProperty('--font-code', CODE_FONTS[codeFont] ?? CODE_FONTS.system);
    root.style.setProperty('--code-size', `${codeSize}px`);
    root.style.setProperty('--row-height', `${rowHeight}px`);
  }, [
    kind,
    palette,
    accent,
    rowHeight,
    touch,
    codeFont,
    codeSize,
    animations,
    lite,
    strongFocus,
    highContrast,
  ]);

  return kind;
}
