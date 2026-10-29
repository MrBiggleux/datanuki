import { useLayoutEffect, useSyncExternalStore } from 'react';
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

/** Animations actives : réglage de l'application et préférence du système. */
export function useAnimations() {
  const enabled = useSettings((s) => s.animations);
  const reduced = useMedia(motionQuery);
  return enabled && !reduced;
}

/** Contraste élevé : réglage de l'application, ou préférence du système. */
export function useHighContrast() {
  const contrast = useSettings((s) => s.contrast);
  const systemMore = useMedia(contrastQuery);
  const forced = useMedia(forcedColorsQuery);
  return contrast === 'more' || (contrast === 'system' && (systemMore || forced));
}

/**
 * Applique les réglages d'apparence sur `<html>` : thème (`data-palette`, `data-kind`, voir
 * styles/themes.css), focus renforcé (`data-focus`) et variables CSS.
 */
export function useTheme(): ThemeKind {
  const { lightTheme, darkTheme, accent, density, codeFont, codeSize, strongFocus } = useSettings();
  const animations = useAnimations();
  const kind = useThemeKind();
  const highContrast = useHighContrast();
  const palette = highContrast
    ? HIGH_CONTRAST_THEMES[kind]
    : themeFor(kind, kind === 'dark' ? darkTheme : lightTheme);

  // Avant l'affichage (astuce React : `useLayoutEffect`), pour ne jamais montrer un
  // instant l'ancien thème.
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.kind = kind;
    root.dataset.palette = palette;
    root.dataset.motion = animations ? 'on' : 'off';
    root.dataset.focus = strongFocus || highContrast ? 'strong' : 'normal';
    // Accent personnalisé ignoré en contraste élevé : celui du thème est choisi pour être lisible.
    if (accent && !highContrast) root.style.setProperty('--accent', accent);
    else root.style.removeProperty('--accent');
    root.style.setProperty('--font-code', CODE_FONTS[codeFont] ?? CODE_FONTS.system);
    root.style.setProperty('--code-size', `${codeSize}px`);
    root.style.setProperty('--row-height', `${ROW_HEIGHTS[density]}px`);
  }, [kind, palette, accent, density, codeFont, codeSize, animations, strongFocus, highContrast]);

  return kind;
}
