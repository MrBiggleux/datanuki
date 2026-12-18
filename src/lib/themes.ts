// Thèmes de l'application : la liste ; les couleurs sont dans styles/themes.css.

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
  { id: 'festive-dark', kind: 'dark' },
  { id: 'high-contrast-dark', kind: 'dark' },
  { id: 'datanuki-light', kind: 'light' },
  { id: 'intellij-light', kind: 'light' },
  { id: 'github-light', kind: 'light' },
  { id: 'solarized-light', kind: 'light' },
  { id: 'festive-light', kind: 'light' },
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
