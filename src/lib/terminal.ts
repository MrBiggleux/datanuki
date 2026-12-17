/**
 * Panneau Terminal (#112) : fonctions pures (testées dans `terminal.test.ts`) — noms des
 * interpréteurs, onglets numérotés, touches que le terminal laisse à l'application.
 */
import type { MessageKey, Translate } from '../i18n';
import { matchesShortcut, type ShortcutName } from './shortcuts';

/** Interpréteurs dont le nom est traduit (« Invite de commandes »…). */
const SHELL_NAMES = ['pwsh', 'powershell', 'cmd', 'git-bash', 'zsh', 'bash', 'fish', 'sh'];

/** Nom affiché d'un interpréteur. */
export const shellName = (t: Translate, shell: string) =>
  SHELL_NAMES.includes(shell) ? t(`terminal.shells.${shell}` as MessageKey) : shell;

/**
 * Libellés des onglets : le titre demandé par le programme s'il y en a un, sinon le nom de
 * l'interpréteur, numéroté quand il revient (« bash », « bash (2) »).
 */
export function terminalLabels(
  items: readonly { shell: string; title: string | null }[],
  name: (shell: string) => string,
): string[] {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const base = name(item.shell);
    const n = (seen.get(item.shell) ?? 0) + 1;
    seen.set(item.shell, n);
    const label = n > 1 ? `${base} (${n})` : base;
    const title = item.title?.trim();
    return title ? title : label;
  });
}

/**
 * Touche tapée dans un terminal que l'application peut prendre : sur macOS, les combinaisons
 * de ⌘ (Contrôle reste au programme) ; ailleurs, Ctrl+Maj ou Ctrl+Alt (Ctrl seul appartient
 * au programme : Ctrl+W efface un mot, Ctrl+R cherche dans l'historique…), F1, Ctrl+Tab.
 */
export function terminalLetsThrough(
  e: { key: string; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey: boolean },
  mac: boolean,
): boolean {
  if (e.key === 'F1') return true;
  if (mac) return e.metaKey;
  if (e.ctrlKey && e.key === 'Tab') return true;
  return e.ctrlKey && (e.shiftKey || e.altKey);
}

/** Raccourcis globaux de l'application (`useShortcuts`) qui restent actifs dans un terminal. */
export const TERMINAL_APP_SHORTCUTS: readonly ShortcutName[] = [
  'help',
  'palette',
  'goTo',
  'settings',
  'newSheet',
  'closeSheet',
  'save',
  'saveAs',
  'open',
  'toggleObjects',
  'toggleResults',
  'toggleConsole',
  'toggleTerminal',
];

/** Touche du terminal à laisser à l'application (jamais envoyée au programme). */
export function terminalAppKey(
  e: { key: string; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey: boolean },
  mac: boolean,
): boolean {
  if (!terminalLetsThrough(e, mac)) return false;
  if (e.ctrlKey && e.key === 'Tab') return true;
  if (mac && e.metaKey && /^[1-9]$/.test(e.key)) return true;
  return TERMINAL_APP_SHORTCUTS.some((name) => matchesShortcut(e, name, mac));
}

/** Élément dans un terminal (le focus clavier y est). */
export const inTerminal = (target: EventTarget | null) =>
  !!target &&
  typeof (target as Partial<Element>).closest === 'function' &&
  !!(target as Element).closest('.bl-terminal');
