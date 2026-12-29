import { TOUCH_MODES, type TouchMode } from '../lib/touch';
import { isOccasion, type FeastCalendar, type Hemisphere } from '@bestiaire/seasons';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { systemLanguage, type Language } from '../i18n/languages';
import { DEFAULT_THEMES, LEGACY_THEMES } from '../lib/themes';
import type { SeasonShown } from '../lib/seasons';
import { DEFAULT_LOCAL_URL, DEFAULT_MODELS, type AiProvider } from '../lib/assist';
import type { AiService, ExportFormat, Provider } from '../lib/types';
import { DEFAULT_KEYMAP, setKeymap, type Keymap } from '../lib/shortcuts';
import type { LiteMode } from '../lib/renderMode';
import type { AiSamplesMode } from '../lib/aiSamples';
import { setSplitOptions } from '../lib/sql/split';

export type ThemeMode = 'system' | 'dark' | 'light';
export type Density = 'compact' | 'normal' | 'comfortable';
/** Contraste élevé : selon le système (`prefers-contrast`, couleurs forcées), oui, non. */
export type ContrastMode = 'system' | 'more' | 'normal';
/** Enregistrement automatique : jamais, feuilles enregistrées, ou aussi les fichiers .sql. */
export type AutoSaveMode = 'off' | 'worksheets' | 'all';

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

/** Hémisphères et calendriers des fêtes proposés (réglages des saisons). */
export const HEMISPHERES: readonly Hemisphere[] = ['north', 'south'];
export const FEAST_CALENDARS: readonly FeastCalendar[] = ['western', 'orthodox'];

/** Noms d'objets dans l'éditeur : sans distinction, en couleurs, en couleurs avec l'icône. */
export const OBJECT_NAMES_MODES = ['none', 'colors', 'icons'] as const;
export type ObjectNamesMode = (typeof OBJECT_NAMES_MODES)[number];

export interface SettingsState {
  /** Langue de l'interface (par défaut : celle du système si disponible, sinon l'anglais). */
  language: Language;
  theme: ThemeMode;
  darkTheme: string;
  lightTheme: string;
  /** Couleur d'accent personnalisée (vide : celle du thème). */
  accent: string;
  density: Density;
  /** Cibles agrandies pour le doigt (`auto` : selon l'écran). */
  touchMode: TouchMode;
  codeFont: CodeFont;
  codeSize: number;
  /** Animations de l'interface (désactivées aussi si le système le demande). */
  animations: boolean;
  /**
   * Affichage allégé (sans flou, grandes ombres ni animations) : automatique sans carte
   * graphique ou à distance (lib/renderMode.ts), toujours, ou jamais.
   */
  liteMode: LiteMode;
  /**
   * Saisons et fêtes (kit `@bestiaire/seasons`, lib/seasons.ts) : occasion des thèmes « Saisons »
   * et du logo, `auto` selon la date (Noël, Nouvel An, Pâques, sinon la saison).
   */
  seasonShown: SeasonShown;
  /** Hémisphère des saisons (au sud, elles sont inversées ; les fêtes gardent leurs dates). */
  seasonHemisphere: Hemisphere;
  /** Calendrier des fêtes : occidental, ou orthodoxe (Pâques julienne, Noël le 7 janvier). */
  seasonCalendar: FeastCalendar;
  /**
   * Ciel animé des thèmes « Saisons » (neige, pétales, feuilles…) ; jamais sans animations ni
   * en affichage allégé. Remplace `snowfall` (neige des thèmes des fêtes).
   */
  seasonalSky: boolean;
  /**
   * Accessoire de l'occasion sur le logo et l'icône de la fenêtre (bonnet, chapeau de fête,
   * oreilles de lapin…), quel que soit le thème. Remplace `seasonalHat` (bonnet de Noël).
   */
  seasonalLogo: boolean;
  /**
   * Recherche automatique des mises à jour (releases GitHub, au lancement puis toutes les six
   * heures : `lib/updateActions.ts`) ; la recherche à la demande reste possible.
   */
  updateCheck: boolean;
  /** Thème à contraste élevé : selon le système, toujours ou jamais. */
  contrast: ContrastMode;
  /** Contour de focus épais sur l'élément actif au clavier. */
  strongFocus: boolean;
  /** Lignes lues au plus par requête. */
  maxRows: number;
  /**
   * Carte des résultats sur les tuiles d'OpenStreetMap (en ligne) plutôt que le seul fond
   * embarqué : la zone affichée est demandée à tile.openstreetmap.org.
   */
  mapTiles: boolean;
  /**
   * Dates avec fuseau (timestamptz, TIMESTAMP WITH TIME ZONE, datetimeoffset) montrées dans le
   * fuseau du poste ; sinon telles que stockées.
   */
  localTimes: boolean;
  /** Mots-clés proposés en majuscules par l'auto-complétion. */
  uppercaseKeywords: boolean;
  /**
   * Valeurs d'une colonne proposées dans `WHERE col = '…` (lues dans la table : requête
   * DISTINCT limitée, `lib/valueCompletionActions.ts`).
   */
  valueCompletion: boolean;
  /**
   * Fenêtre d'un snippet : auto-complétion avec les tables, colonnes et routines du schéma
   * courant de l'onglet d'où elle est ouverte, quelle que soit la portée du snippet.
   */
  snippetCompletion: boolean;
  /**
   * Packages de constantes reconnus par leur nom, pour toutes les connexions Oracle
   * (`*CONSTANTS`, `/^K_.+$/` ; `lib/constantPatterns.ts`).
   */
  constantPatterns: string[];
  /**
   * Dossier du `tnsnames.ora` (Oracle) ; vide : emplacements habituels (`TNS_ADMIN`,
   * `ORACLE_HOME`, Instant Client). Transmis au moteur (`tns.rs`) au démarrage et à chaque
   * changement (`App`).
   */
  tnsDirectory: string;
  /**
   * Dossier d'Oracle Instant Client ; vide : emplacements du système (PATH, ldconfig, ~/lib
   * sous macOS). Pris en compte avant la première connexion Oracle.
   */
  oracleClientDirectory: string;
  /**
   * Bibliothèque d'équipe : dossier de snippets partagés (le clone d'un dépôt Git) ; vide :
   * aucune. Lu et écrit par le moteur (`library.rs`), Git reste à l'utilisateur.
   */
  teamLibrary: string;
  /** Collection d'équipe : dossier des connexions partagées, chiffrées ; vide : aucune. */
  teamConnections: string;
  /** Source de la bibliothèque d'équipe : un dossier (`teamLibrary`) ou une table d'une base. */
  teamLibrarySource: 'folder' | 'database';
  /** Source « base » : connexion enregistrée et table (vide : `DATANUKI_SNIPPETS`). */
  teamLibraryConnection: string;
  teamLibraryTable: string;
  /**
   * Une ligne vide termine une instruction sans `;` (comme SQL Developer) ; sinon (habitude de
   * Toad) seuls `;`, `/`, `GO` et une nouvelle instruction en tête de ligne la terminent
   * (`lib/sql/split.ts`).
   */
  blankLineSplit: boolean;
  /** Surligne l'instruction que Ctrl+Entrée exécutera. */
  highlightStatement: boolean;
  /** Avec `highlightStatement` : toutes les instructions délimitées (fine bordure à gauche). */
  statementGuides: boolean;
  /**
   * Noms d'objets de la base dans l'éditeur (tables, vues, packages…) : comme le reste du texte,
   * ou aux couleurs de l'arborescence, avec ou sans son icône (`hooks/useObjectNames.ts`).
   */
  objectNames: ObjectNamesMode;
  lineNumbers: boolean;
  /** Séparateur des exports CSV. */
  csvDelimiter: ';' | ',' | '\t';
  /** Dernier format d'export choisi (proposé à l'export suivant). */
  exportFormat: ExportFormat;
  /** Valeur NULL écrite dans un export CSV ou Markdown (vide, ou « NULL »). */
  exportNullText: '' | 'NULL';
  /** Un script s'arrête à la première erreur. */
  stopOnError: boolean;
  /**
   * Instructions risquées (UPDATE / DELETE sans WHERE, TRUNCATE, DROP…) confirmées sur toutes
   * les connexions ; sinon seulement en production (`lib/safeguards.ts`).
   */
  confirmRiskyEverywhere: boolean;
  /**
   * Feuilles liées réécrites après une pause dans la frappe (lib/autoSave.ts). Les feuilles
   * non enregistrées sont gardées dans tous les cas avec l'espace de travail.
   */
  autoSave: AutoSaveMode;
  /**
   * Validation automatique des nouvelles sessions ; sinon (par défaut) les modifications
   * attendent Valider ou Annuler (comme SQL Developer et Toad). Modifiable ensuite par onglet.
   */
  autoCommit: boolean;
  /** Profil de touches et touches changées (`lib/shortcuts.ts`, section Clavier). */
  keymap: Keymap;
  /** Validation automatique par type de base, à la place de `autoCommit` (`autoCommitFor`). */
  autoCommitByProvider: Partial<Record<Provider, boolean>>;
  /**
   * Au lancement, les onglets restaurés rouvrent leur connexion quand on les affiche ; sinon
   * ils restent déconnectés jusqu'à une demande (bouton, exécution d'une requête).
   */
  reconnectOnStart: boolean;
  /**
   * Page montrée au lancement : l'accueil (les onglets restent ouverts, chacun chargé et
   * connecté à sa première visite) ou le dernier onglet affiché.
   */
  startPage: 'home' | 'last';
  /**
   * Fonctions IA affichées (écrire du SQL, expliquer, optimiser), désactivées par défaut :
   * rien de ce qui touche à l'IA n'apparaît tant qu'elles ne sont pas activées dans
   * Réglages › IA.
   */
  aiEnabled: boolean;
  /** Fournisseur des aides IA. */
  aiProvider: AiProvider;
  /** Modèle choisi pour chaque fournisseur (garde le choix en passant de l'un à l'autre). */
  aiModels: Partial<Record<AiService, string>>;
  /** Adresse de l'API du serveur de modèles local (LM Studio, Ollama…). */
  aiLocalUrl: string;
  /** Adresse du point d'accès compatible OpenAI (sa clé est au trousseau). */
  aiCompatibleUrl: string;
  /**
   * Échantillon de données joint aux demandes d'écriture et à la discussion (quelques lignes des
   * tables utiles, colonnes sensibles masquées) : jamais, au choix à chaque demande (case
   * décochée au départ), ou d'office (case cochée, décochable).
   */
  aiSamples: AiSamplesMode;
  /** Lignes lues par table pour l'échantillon. */
  aiSampleRows: number;
  set: (patch: Partial<Omit<SettingsState, 'set'>>) => void;
}

/** Réglages des thèmes des fêtes, avant les saisons (version 2 et précédentes). */
interface FestiveSettings {
  snowfall?: boolean;
  seasonalHat?: boolean;
}

/**
 * Réglages gardés par une version précédente.
 * - Version 2 : validation manuelle par défaut (la valeur gardée était celle d'origine,
 *   automatique, sauf choix contraire : elle passe en manuelle une fois).
 * - Version 3 : saisons (kit `@bestiaire/seasons`) ; les thèmes des fêtes deviennent les thèmes
 *   « Saisons », la neige le ciel animé, le bonnet de saison le logo de saison (choix gardés).
 */
export function migrateSettings(stored: unknown, version: number): SettingsState {
  let state = (stored ?? {}) as Partial<SettingsState> & FestiveSettings;
  if (version < 2) state = { ...state, autoCommit: false };
  if (version < 3) {
    const { snowfall, seasonalHat, ...rest } = state;
    state = {
      ...rest,
      ...(snowfall !== undefined && { seasonalSky: snowfall }),
      ...(seasonalHat !== undefined && { seasonalLogo: seasonalHat }),
      ...(state.darkTheme && { darkTheme: LEGACY_THEMES[state.darkTheme] ?? state.darkTheme }),
      ...(state.lightTheme && {
        lightTheme: LEGACY_THEMES[state.lightTheme] ?? state.lightTheme,
      }),
    };
  }
  return state as SettingsState;
}

/**
 * Valeurs gardées relues avec les réglages par défaut (option `merge` de `persist`) : une valeur
 * inconnue des saisons ou des noms d'objets (version suivante, fichier modifié) reprend celle
 * par défaut.
 */
export function mergeSettings(stored: unknown, current: SettingsState): SettingsState {
  const state = { ...current, ...(stored as Partial<SettingsState>) };
  return {
    ...state,
    seasonShown:
      state.seasonShown === 'auto' || isOccasion(state.seasonShown) ? state.seasonShown : 'auto',
    seasonHemisphere: HEMISPHERES.includes(state.seasonHemisphere)
      ? state.seasonHemisphere
      : 'north',
    touchMode: TOUCH_MODES.includes(state.touchMode) ? state.touchMode : 'auto',
    objectNames: OBJECT_NAMES_MODES.includes(state.objectNames) ? state.objectNames : 'none',
    seasonCalendar: FEAST_CALENDARS.includes(state.seasonCalendar)
      ? state.seasonCalendar
      : 'western',
  };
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
      touchMode: 'auto',
      codeFont: 'system',
      codeSize: 13,
      animations: true,
      liteMode: 'auto',
      seasonShown: 'auto',
      seasonHemisphere: 'north',
      seasonCalendar: 'western',
      seasonalSky: true,
      seasonalLogo: true,
      updateCheck: true,
      contrast: 'system',
      strongFocus: false,
      maxRows: 1000,
      mapTiles: false,
      localTimes: true,
      uppercaseKeywords: true,
      valueCompletion: true,
      snippetCompletion: true,
      constantPatterns: [],
      tnsDirectory: '',
      oracleClientDirectory: '',
      teamLibrary: '',
      teamConnections: '',
      teamLibrarySource: 'folder',
      teamLibraryConnection: '',
      teamLibraryTable: '',
      blankLineSplit: true,
      highlightStatement: true,
      statementGuides: false,
      objectNames: 'none',
      lineNumbers: true,
      csvDelimiter: systemLanguage() === 'en' ? ',' : ';',
      exportFormat: 'xlsx',
      exportNullText: '',
      stopOnError: true,
      confirmRiskyEverywhere: false,
      autoSave: 'worksheets',
      autoCommit: false,
      autoCommitByProvider: {},
      keymap: DEFAULT_KEYMAP,
      reconnectOnStart: true,
      startPage: 'home',
      aiEnabled: false,
      aiProvider: 'anthropic',
      aiModels: { ...DEFAULT_MODELS },
      aiLocalUrl: DEFAULT_LOCAL_URL,
      aiCompatibleUrl: '',
      aiSamples: 'ask',
      aiSampleRows: 5,
      set: (patch) => set(patch),
    }),
    {
      name: 'datanuki.settings',
      version: 3,
      migrate: migrateSettings,
      merge: mergeSettings,
    },
  ),
);

/** Validation automatique d'une nouvelle session sur ce type de base (réglage de la base, sinon général). */
export function autoCommitFor(provider: Provider | undefined): boolean {
  const { autoCommit, autoCommitByProvider } = useSettings.getState();
  return (provider && autoCommitByProvider[provider]) ?? autoCommit;
}

// Touches en vigueur pour l'affichage et les raccourcis (`comboOf`) : suivent le réglage, et ses
// valeurs gardées dès leur relecture.
setKeymap(useSettings.getState().keymap ?? DEFAULT_KEYMAP);
useSettings.subscribe((s) => setKeymap(s.keymap ?? DEFAULT_KEYMAP));
// Découpage des scripts (Ctrl+Entrée, scripts, structure…) : la règle de la ligne vide suit le
// réglage.
const splitSetting = (s: SettingsState) =>
  setSplitOptions({ blankLines: s.blankLineSplit ?? true });
splitSetting(useSettings.getState());
useSettings.subscribe(splitSetting);
