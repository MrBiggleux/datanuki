/**
 * Raccourcis clavier, adaptés au système (repris de Gitsune) :
 * - affichage en symboles sur macOS (⌘⇧S, comme les menus d'Apple), en noms de touches
 *   traduits sous Windows et Linux (Ctrl+Maj+S) ;
 * - « mod » est ⌘ sur macOS et Ctrl ailleurs (comme `Mod-` dans CodeMirror) ;
 * - les touches de fonction (F5, F6, F10), peu pratiques sur un clavier de Mac, ont une
 *   variante macOS ; l'éditeur accepte les deux partout.
 */
import type { Translate } from '../i18n';

export const isMac =
  typeof navigator !== 'undefined' &&
  /Mac|iPhone|iPad|iPod/i.test(
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ??
      navigator.platform ??
      navigator.userAgent,
  );

export interface Combo {
  /** Ctrl (Windows, Linux) ou ⌘ (macOS). */
  mod?: boolean;
  /** Touche Contrôle elle-même, sur tous les systèmes (⌃ sur macOS). */
  ctrl?: boolean;
  shift?: boolean;
  alt?: boolean;
  key: string;
}

/** Raccourci, avec sa variante macOS éventuelle. */
export interface Shortcut extends Combo {
  mac?: Combo;
}

/** Raccourcis de l'application : une seule source pour les touches et leur affichage. */
export const SHORTCUTS = {
  run: { mod: true, key: 'Enter' },
  // Instruction sous le curseur, toutes les lignes (sans la limite des réglages).
  runAll: { mod: true, alt: true, key: 'Enter' },
  // Écrire une requête avec l'IA (comme l'édition en ligne des éditeurs à IA).
  aiWrite: { mod: true, key: 'K' },
  runScript: { key: 'F5', mac: { mod: true, shift: true, key: 'Enter' } },
  explain: { key: 'F10', mac: { mod: true, key: 'E' } },
  analyze: { key: 'F6', mac: { mod: true, shift: true, key: 'E' } },
  cancel: { mod: true, key: '.' },
  // Mise en forme de la sélection ou de l'instruction sous le curseur.
  format: { mod: true, shift: true, key: 'F' },
  // Repli du code : section sous le curseur, tout replier, tout déplier.
  foldToggle: { mod: true, alt: true, key: 'M', mac: { mod: true, ctrl: true, key: 'M' } },
  foldAll: { mod: true, alt: true, key: 'K', mac: { mod: true, ctrl: true, key: 'K' } },
  unfoldAll: { mod: true, alt: true, key: 'J', mac: { mod: true, ctrl: true, key: 'J' } },
  // Aller à la définition du nom sous le curseur (Ctrl+clic à la souris) ; F12 annule la
  // transaction, comme dans SQL Developer.
  definition: { alt: true, key: 'F12', mac: { mod: true, key: 'B' } },
  // Transaction : valider, annuler (F11, F12 comme SQL Developer).
  commit: { key: 'F11', mac: { mod: true, shift: true, key: 'C' } },
  rollback: { key: 'F12', mac: { mod: true, shift: true, key: 'R' } },
  complete: { ctrl: true, key: 'Space' },
  save: { mod: true, key: 'S' },
  saveAs: { mod: true, shift: true, key: 'S' },
  open: { mod: true, key: 'O' },
  newSheet: { mod: true, key: 'T' },
  closeSheet: { mod: true, key: 'W' },
  nextTab: { ctrl: true, key: 'Tab' },
  settings: { mod: true, key: ',' },
  // Palette de commandes et « Aller à… » (objets, feuilles, connexions), comme VS Code.
  palette: { mod: true, shift: true, key: 'P' },
  goTo: { mod: true, key: 'P' },
  // Aide intégrée ; F1 est réservée par macOS : ⌘⇧? comme le menu Aide des applications Mac.
  help: { key: 'F1', mac: { mod: true, shift: true, key: '?' } },
  copy: { mod: true, key: 'C' },
  // Recherche dans la feuille ou les résultats ; ⌘H masque l'application sur macOS.
  find: { mod: true, key: 'F' },
  findNext: { key: 'F3', mac: { mod: true, key: 'G' } },
  replace: { mod: true, key: 'H', mac: { mod: true, alt: true, key: 'F' } },
  // Diagramme : annuler, rétablir (⌘⇧Z sur macOS ; les deux formes sont acceptées partout).
  undo: { mod: true, key: 'Z' },
  selectAll: { mod: true, key: 'A' },
  redo: { mod: true, key: 'Y', mac: { mod: true, shift: true, key: 'Z' } },
  // Diagramme : table retirée ou relation supprimée ; table supprimée de la base.
  removeSelection: { key: 'Delete', mac: { key: 'Backspace' } },
  dropTable: { shift: true, key: 'Delete', mac: { mod: true, key: 'Backspace' } },
  // Panneaux ancrables : affichés, ou leur zone repliée. Sur macOS, ⌥ change la lettre
  // produite : ⌘⌃ à la place.
  toggleObjects: { mod: true, alt: true, key: 'L', mac: { mod: true, ctrl: true, key: 'L' } },
  toggleResults: { mod: true, alt: true, key: 'R', mac: { mod: true, ctrl: true, key: 'R' } },
  toggleConsole: { mod: true, alt: true, key: 'O', mac: { mod: true, ctrl: true, key: 'O' } },
  toggleTerminal: { mod: true, alt: true, key: 'T', mac: { mod: true, ctrl: true, key: 'T' } },
} satisfies Record<string, Shortcut>;

export type ShortcutName = keyof typeof SHORTCUTS;

/* ── Profils et touches personnelles ─────────────────────────────────────── */

/** Profils de touches : ceux de Datanuki, ou ceux d'un outil dont on a l'habitude. */
export type KeymapProfile = 'datanuki' | 'sqldeveloper' | 'toad' | 'ssms' | 'dbeaver';
export const KEYMAP_PROFILES: KeymapProfile[] = [
  'datanuki',
  'sqldeveloper',
  'toad',
  'ssms',
  'dbeaver',
];

/**
 * Touches d'un profil qui diffèrent de celles de Datanuki (exécution, plan, mise en forme,
 * transaction) ; le reste ne change pas. Les variantes macOS (⌘) restent celles de Datanuki
 * quand l'outil n'en a pas.
 */
export const PROFILES: Record<KeymapProfile, Partial<Record<ShortcutName, Shortcut>>> = {
  datanuki: {},
  // Oracle SQL Developer : F9 exécute aussi l'instruction, Ctrl+F7 met en forme, Ctrl+R
  // remplace, Autotrace (F6), plan (F10), Valider / Annuler (F11 / F12) comme Datanuki.
  sqldeveloper: {
    run: { key: 'F9', mac: { mod: true, key: 'Enter' } },
    format: { ctrl: true, key: 'F7', mac: { mod: true, shift: true, key: 'F' } },
    replace: { mod: true, key: 'R', mac: { mod: true, alt: true, key: 'F' } },
  },
  // Toad for Oracle : F9 exécute l'instruction, F5 le script, Ctrl+E le plan (Ctrl+Maj+F met
  // en forme, comme Datanuki). Pas de touches de transaction par défaut : celles de Datanuki
  // restent.
  toad: {
    run: { key: 'F9', mac: { mod: true, key: 'Enter' } },
    explain: { mod: true, key: 'E' },
    analyze: { mod: true, shift: true, key: 'E' },
  },
  // SQL Server Management Studio : F5 exécute la sélection ou le script, Ctrl+L le plan
  // estimé, Ctrl+M le plan réel, Ctrl+E exécute aussi.
  ssms: {
    run: { mod: true, key: 'E' },
    explain: { mod: true, key: 'L' },
    analyze: { mod: true, key: 'M' },
  },
  // DBeaver : Ctrl+Entrée l'instruction, Alt+X le script, Ctrl+Maj+E le plan, Ctrl+Maj+F la
  // mise en forme.
  dbeaver: {
    runScript: { alt: true, key: 'X' },
    explain: { mod: true, shift: true, key: 'E' },
    analyze: { key: 'F6', mac: { mod: true, alt: true, key: 'E' } },
  },
};

/** Profil choisi et touches changées par l'utilisateur (réglage `keymap`). */
export interface Keymap {
  profile: KeymapProfile;
  /** Touches personnelles, une seule combinaison pour tous les systèmes (« mod » : ⌘ ou Ctrl). */
  custom: Partial<Record<ShortcutName, Combo>>;
}

export const DEFAULT_KEYMAP: Keymap = { profile: 'datanuki', custom: {} };

/** Commandes dont l'utilisateur peut changer les touches (les autres suivent le système). */
export const REBINDABLE: ShortcutName[] = [
  'run',
  'runAll',
  'runScript',
  'explain',
  'analyze',
  'cancel',
  'format',
  'foldToggle',
  'foldAll',
  'unfoldAll',
  'definition',
  'commit',
  'rollback',
  'complete',
  'aiWrite',
  'save',
  'saveAs',
  'open',
  'newSheet',
  'closeSheet',
  'settings',
  'palette',
  'goTo',
  'help',
  'replace',
  'toggleObjects',
  'toggleResults',
  'toggleConsole',
  'toggleTerminal',
];

let current: Keymap = DEFAULT_KEYMAP;

/** Touches en vigueur (appelé quand le réglage change, `store/settings.ts`). */
export function setKeymap(keymap: Keymap) {
  current = keymap;
}

/** Combinaison d'une commande pour un jeu de touches donné, sur un système donné. */
export function resolveCombo(name: ShortcutName, mac: boolean, keymap: Keymap): Combo {
  const custom = keymap.custom[name];
  if (custom) return custom;
  const shortcut: Shortcut = PROFILES[keymap.profile][name] ?? SHORTCUTS[name];
  return mac && shortcut.mac ? shortcut.mac : shortcut;
}

/** Combinaison en vigueur sur ce système. */
export const comboOf = (name: ShortcutName, mac = isMac): Combo => resolveCombo(name, mac, current);

/** Même combinaison (touches et modificateurs identiques) ? */
export const sameCombo = (a: Combo, b: Combo) =>
  a.key.toLowerCase() === b.key.toLowerCase() &&
  !!a.mod === !!b.mod &&
  !!a.ctrl === !!b.ctrl &&
  !!a.shift === !!b.shift &&
  !!a.alt === !!b.alt;

/** Commandes qui ont déjà cette combinaison sur ce système (hors `except`). */
export function conflicts(
  combo: Combo,
  keymap: Keymap,
  mac = isMac,
  except?: ShortcutName,
): ShortcutName[] {
  return (Object.keys(SHORTCUTS) as ShortcutName[]).filter(
    (name) => name !== except && sameCombo(resolveCombo(name, mac, keymap), combo),
  );
}

/**
 * Combinaison d'un évènement clavier (capture d'une touche dans les réglages) : `null` pour une
 * touche de modification seule. Sur macOS, ⌘ devient « mod » ; ailleurs, Ctrl.
 */
export function comboFromEvent(
  e: { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean },
  mac = isMac,
): Combo | null {
  if (['Control', 'Shift', 'Alt', 'Meta', 'OS', 'AltGraph', 'CapsLock'].includes(e.key))
    return null;
  const key = e.key === ' ' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key;
  return {
    key,
    ...((mac ? e.metaKey : e.ctrlKey) ? { mod: true } : {}),
    ...(mac && e.ctrlKey ? { ctrl: true } : {}),
    ...(e.shiftKey ? { shift: true } : {}),
    ...(e.altKey ? { alt: true } : {}),
  };
}

/**
 * Touche au format de CodeMirror (`Mod-Shift-e`, `F5`, `Alt-F12`) : « Mod » y est ⌘ sur macOS
 * et Ctrl ailleurs, comme ici.
 */
export function codeMirrorKey(combo: Combo): string {
  const key = combo.key.length === 1 ? combo.key.toLowerCase() : combo.key;
  return [combo.mod && 'Mod', combo.ctrl && 'Ctrl', combo.alt && 'Alt', combo.shift && 'Shift', key]
    .filter(Boolean)
    .join('-');
}

/**
 * Touches CodeMirror d'une commande : celle de ce système et celle de l'autre (l'éditeur
 * accepte les deux, comme avant les profils), sans doublon.
 */
export function editorKeys(name: ShortcutName, keymap: Keymap = current): string[] {
  return [
    ...new Set([
      codeMirrorKey(resolveCombo(name, isMac, keymap)),
      codeMirrorKey(resolveCombo(name, !isMac, keymap)),
    ]),
  ];
}

/** Jeu de touches en vigueur. */
export const currentKeymap = () => current;

let capturingKeys = false;

/** Touches en cours de saisie (réglages › Clavier) : les raccourcis globaux se taisent. */
export function setCapturing(on: boolean) {
  capturingKeys = on;
}

export const isCapturing = () => capturingKeys;

/** Touches nommées : symbole macOS et clé de traduction (`common.keys.*`) ailleurs. */
const NAMED: Record<
  string,
  { mac: string; key: 'enter' | 'tab' | 'escape' | 'space' | 'delete' | 'backspace' }
> = {
  Enter: { mac: '↩', key: 'enter' },
  Tab: { mac: '⇥', key: 'tab' },
  Escape: { mac: '⎋', key: 'escape' },
  Space: { mac: 'Space', key: 'space' },
  Delete: { mac: '⌦', key: 'delete' },
  Backspace: { mac: '⌫', key: 'backspace' },
};

/** Touches d'un raccourci, une par une (pour des `<kbd>` séparés). */
export function comboKeys(combo: Combo, t: Translate, mac = isMac): string[] {
  const named = NAMED[combo.key];
  if (mac) {
    return [
      ...(combo.ctrl ? ['⌃'] : []),
      ...(combo.alt ? ['⌥'] : []),
      ...(combo.shift ? ['⇧'] : []),
      ...(combo.mod ? ['⌘'] : []),
      named?.mac ?? combo.key.toUpperCase(),
    ];
  }
  return [
    ...(combo.mod || combo.ctrl ? [t('common.keys.ctrl')] : []),
    ...(combo.alt ? [t('common.keys.alt')] : []),
    ...(combo.shift ? [t('common.keys.shift')] : []),
    named ? t(`common.keys.${named.key}`) : combo.key.toUpperCase(),
  ];
}

/** Raccourci en texte : « ⌘⇧S » sur macOS, « Ctrl+Maj+S » ailleurs. */
export const formatCombo = (combo: Combo, t: Translate, mac = isMac) =>
  comboKeys(combo, t, mac).join(mac ? '' : '+');

/** Raccourci nommé en texte, pour ce système. */
export const shortcutText = (name: ShortcutName, t: Translate, mac = isMac) =>
  formatCombo(comboOf(name, mac), t, mac);

/** Libellé suivi du raccourci entre parenthèses (infobulles des boutons). */
export const withShortcut = (label: string, name: ShortcutName, t: Translate) =>
  `${label} (${shortcutText(name, t)})`;

/** L'évènement clavier correspond-il à la combinaison (« mod » selon le système) ? */
export function matchesCombo(
  e: { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean },
  combo: Combo,
  mac = isMac,
) {
  const control = mac ? !!combo.ctrl === e.ctrlKey : !!(combo.ctrl || combo.mod) === e.ctrlKey;
  return (
    e.key.toLowerCase() === combo.key.toLowerCase() &&
    !!combo.shift === e.shiftKey &&
    !!combo.alt === e.altKey &&
    (!mac || !!combo.mod === e.metaKey) &&
    control
  );
}

/** Raccourci nommé, dans sa forme du système ou dans l'autre (comme l'éditeur). */
export const matchesShortcut = (
  e: Parameters<typeof matchesCombo>[0],
  name: ShortcutName,
  mac = isMac,
) => matchesCombo(e, comboOf(name, mac), mac) || matchesCombo(e, comboOf(name, !mac), mac);

/**
 * Touche « mod » d'un évènement clavier : ⌘ sur macOS (Ctrl y reste la touche Contrôle),
 * Ctrl ailleurs.
 */
export const hasMod = (e: { ctrlKey: boolean; metaKey: boolean }, mac = isMac) =>
  mac ? e.metaKey : e.ctrlKey;
