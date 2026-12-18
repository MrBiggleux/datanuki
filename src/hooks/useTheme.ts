import { useLayoutEffect, useSyncExternalStore } from 'react';
import { liteActive, useRenderEnv } from '../lib/renderMode';
import { isFestive } from '../lib/festive';
import { HIGH_CONTRAST_THEMES, themeFor, type ThemeKind } from '../lib/themes';
import { CODE_FONTS, ROW_HEIGHTS, useSettings } from '../store/settings';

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

/** Palette affichée : contraste élevé, ou thème choisi pour la famille affichée. */
export function useThemePalette(): string {
  const lightTheme = useSettings((s) => s.lightTheme);
  const darkTheme = useSettings((s) => s.darkTheme);
  const kind = useThemeKind();
  const highContrast = useHighContrast();
  return highContrast
    ? HIGH_CONTRAST_THEMES[kind]
    : themeFor(kind, kind === 'dark' ? darkTheme : lightTheme);
}

/** Thème des fêtes affiché (palette `festive-*`, lib/festive.ts). */
export function useFestiveTheme(): boolean {
  return isFestive(useThemePalette());
}

/**
 * Neige des thèmes des fêtes : elle tombe (`falling`), ou la raison pour laquelle elle ne tombe
 * pas, montrée par le réglage « Neige des fêtes ». Seule règle, suivie aussi par `Festive`.
 */
export type SnowState = 'falling' | 'off' | 'theme' | 'animations' | 'lite' | 'system';

export function useSnowState(): SnowState {
  const snowfall = useSettings((s) => s.snowfall);
  const animations = useSettings((s) => s.animations);
  const festive = useFestiveTheme();
  const lite = useLiteMode();
  const reduced = useMedia(motionQuery);
  if (!snowfall) return 'off';
  if (!festive) return 'theme';
  if (!animations) return 'animations';
  if (lite) return 'lite';
  if (reduced) return 'system';
  return 'falling';
}

/**
 * Applique les réglages d'apparence sur `<html>` : thème (`data-palette`, `data-kind`, voir
 * styles/themes.css), animations (`data-motion`), affichage allégé (`data-lite`), focus
 * renforcé (`data-focus`) et variables CSS.
 */
export function useTheme(): ThemeKind {
  const { accent, density, codeFont, codeSize, strongFocus } = useSettings();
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
    root.dataset.focus = strongFocus || highContrast ? 'strong' : 'normal';
    // Accent personnalisé ignoré en contraste élevé : celui du thème est choisi pour être lisible.
    if (accent && !highContrast) root.style.setProperty('--accent', accent);
    else root.style.removeProperty('--accent');
    root.style.setProperty('--font-code', CODE_FONTS[codeFont] ?? CODE_FONTS.system);
    root.style.setProperty('--code-size', `${codeSize}px`);
    root.style.setProperty('--row-height', `${ROW_HEIGHTS[density]}px`);
  }, [
    kind,
    palette,
    accent,
    density,
    codeFont,
    codeSize,
    animations,
    lite,
    strongFocus,
    highContrast,
  ]);

  return kind;
}
