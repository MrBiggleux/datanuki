// Aide intégrée (reprise de Makeneko) : sujets, blocs de contenu, et textes par langue
// (`fr.ts`, `en.ts`, `sr.ts`).
//
// Le contenu est des données : chaque langue fournit tous les sujets (TypeScript le
// vérifie). Dans les textes, `code`, **gras** et [lien](#sujet) sont mis en forme, et
// `{key:run}` devient le raccourci du système (`lib/shortcuts.ts` : Ctrl+Entrée, ⌘↩…).

import type { ShortcutName } from '../lib/shortcuts';

/** Sujets, dans l'ordre du sommaire. */
export const HELP_TOPICS = [
  'start',
  'connections',
  'editor',
  'results',
  'dataFiles',
  'copy',
  'subset',
  'params',
  'snippets',
  'panels',
  'transactions',
  'safeguards',
  'multiRun',
  'watches',
  'runbooks',
  'terminal',
  'shortcuts',
  'releases',
  'constants',
  'oracle',
  'plans',
  'design',
  'compare',
  'tools',
  'checkup',
  'diagnosis',
  'admin',
  'notifications',
  'unitTests',
  'salesforce',
  'ai',
  'transfer',
] as const;

export type HelpTopicId = (typeof HELP_TOPICS)[number];

/** Parties du sommaire : utiliser Datanuki au quotidien, ou aller plus loin. */
export type HelpGroup = 'use' | 'advanced';

export const TOPIC_GROUP: Record<HelpTopicId, HelpGroup> = {
  start: 'use',
  connections: 'use',
  editor: 'use',
  results: 'use',
  dataFiles: 'use',
  copy: 'use',
  subset: 'use',
  params: 'use',
  snippets: 'use',
  panels: 'use',
  transactions: 'use',
  safeguards: 'use',
  multiRun: 'use',
  watches: 'use',
  runbooks: 'use',
  terminal: 'use',
  shortcuts: 'use',
  releases: 'use',
  constants: 'advanced',
  oracle: 'advanced',
  plans: 'advanced',
  design: 'advanced',
  compare: 'advanced',
  tools: 'advanced',
  checkup: 'advanced',
  diagnosis: 'advanced',
  admin: 'advanced',
  notifications: 'advanced',
  unitTests: 'advanced',
  salesforce: 'advanced',
  ai: 'advanced',
  transfer: 'advanced',
};

export type HelpBlock =
  | { type: 'p'; text: string }
  /** Intertitre. */
  | { type: 'h'; text: string }
  | { type: 'list'; items: string[] }
  /** Étapes numérotées. */
  | { type: 'steps'; items: string[] }
  /** Extrait à copier ; `title` : fichier ou contexte (« Terminal », « Build.yml »). */
  | { type: 'code'; code: string; title?: string }
  /** Encadré : conseil ou mise en garde. */
  | { type: 'tip'; text: string }
  | { type: 'table'; head: string[]; rows: string[][] }
  /** Tableau des raccourcis clavier, construit depuis `lib/shortcuts.ts`. */
  | { type: 'shortcuts' }
  /** Bouton qui lance la prise en main rapide (`TourDialog`). */
  | { type: 'tour'; label: string }
  /** Notes de version, lues dans CHANGELOG.md (voir `lib/releaseNotes.ts`). */
  | { type: 'releases' };

export interface HelpTopicContent {
  title: string;
  /** Une phrase, sous le titre et dans le sommaire filtré. */
  summary: string;
  /** Mots-clés supplémentaires pour la recherche. */
  keywords?: string;
  blocks: HelpBlock[];
}

export interface HelpContent {
  title: string;
  search: string;
  noResults: string;
  groups: Record<HelpGroup, string>;
  copy: string;
  copied: string;
  /** Tableau des raccourcis : en-têtes, et gestes sans raccourci déclaré. */
  shortcuts: {
    head: [string, string];
    extra: [string, string][];
  };
  /** Nom de chaque raccourci de `lib/shortcuts.ts` (tableau des raccourcis). */
  shortcutNames: Record<ShortcutName, string>;
  topics: Record<HelpTopicId, HelpTopicContent>;
  /**
   * Notes de version (le texte des changements vient de CHANGELOG.md, en anglais, ou de sa
   * traduction `help/changelog/<langue>.md`).
   */
  releases: {
    installed: string;
    isNew: string;
    /** Note sous le titre (langue du changelog…), éventuellement vide. */
    note: string;
    empty: string;
    /** Version pas encore traduite (texte anglais d'origine) ; vide en anglais. */
    untranslated: string;
    /** Titres des sections du changelog, par emoji de section (`✨`, `🐛`…). */
    sections: Record<string, string>;
  };
  /** Prise en main rapide : un assistant de quelques étapes. */
  tour: TourContent;
}

/** Action proposée par une étape de la prise en main. */
export type TourAction = 'newConnection' | 'importConnections' | 'help' | 'releases';

export interface TourStep {
  /** Icône (voir `TourDialog`). */
  icon: 'welcome' | 'connection' | 'editor' | 'results' | 'panels' | 'ai' | 'done';
  title: string;
  text: string;
  points?: string[];
  actions?: { action: TourAction; label: string }[];
}

export interface TourContent {
  title: string;
  /** « Étape {current} sur {total} ». */
  step: string;
  previous: string;
  next: string;
  skip: string;
  finish: string;
  steps: TourStep[];
}
