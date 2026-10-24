import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { systemLanguage, type Language } from '../i18n/languages';
import { DEFAULT_THEMES } from '../lib/themes';

export type ThemeMode = 'system' | 'dark' | 'light';
export type Density = 'compact' | 'normal' | 'comfortable';

/** Polices du code (éditeur SQL, résultats, plans). */
export const CODE_FONTS = {
  system: 'ui-monospace, "Cascadia Code", "SF Mono", Menlo, Consolas, "Liberation Mono", monospace',
  jetbrains: '"JetBrains Mono", ui-monospace, monospace',
  fira: '"Fira Code", ui-monospace, monospace',
};
export type CodeFont = keyof typeof CODE_FONTS;

/** Hauteur d'une ligne (arborescence, grille de résultats), en px, selon la densité. */
export const ROW_HEIGHTS: Record<Density, number> = { compact: 22, normal: 26, comfortable: 32 };

export const MAX_ROWS_CHOICES = [100, 500, 1000, 5000, 10_000, 50_000, 100_000];

export interface SettingsState {
  /** Langue de l'interface (par défaut : celle du système si disponible, sinon l'anglais). */
  language: Language;
  theme: ThemeMode;
  darkTheme: string;
  lightTheme: string;
  /** Couleur d'accent personnalisée (vide : celle du thème). */
  accent: string;
  density: Density;
  codeFont: CodeFont;
  codeSize: number;
  /** Animations de l'interface (désactivées aussi si le système le demande). */
  animations: boolean;
  /** Lignes lues au plus par requête. */
  maxRows: number;
  /** Mots-clés proposés en majuscules par l'auto-complétion. */
  uppercaseKeywords: boolean;
  /** Surligne l'instruction que Ctrl+Entrée exécutera. */
  highlightStatement: boolean;
  lineNumbers: boolean;
  /** Séparateur des exports CSV. */
  csvDelimiter: ';' | ',' | '\t';
  /** Un script s'arrête à la première erreur. */
  stopOnError: boolean;
  /**
   * Validation automatique des nouvelles sessions ; sinon les modifications attendent
   * Valider ou Annuler (comme SQL Developer pour Oracle). Modifiable ensuite par onglet.
   */
  autoCommit: boolean;
  set: (patch: Partial<Omit<SettingsState, 'set'>>) => void;
}

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      language: systemLanguage(),
      theme: 'system',
      darkTheme: DEFAULT_THEMES.dark,
      lightTheme: DEFAULT_THEMES.light,
      accent: '',
      density: 'normal',
      codeFont: 'system',
      codeSize: 13,
      animations: true,
      maxRows: 1000,
      uppercaseKeywords: true,
      highlightStatement: true,
      lineNumbers: true,
      csvDelimiter: systemLanguage() === 'en' ? ',' : ';',
      stopOnError: true,
      autoCommit: true,
      set: (patch) => set(patch),
    }),
    { name: 'datanuki.settings', version: 1 },
  ),
);
