/**
 * Panneau Terminal (#112) : fonctions pures (testées dans `terminal.test.ts`) — noms des
 * interpréteurs, onglets numérotés, choix de l'onglet (SQL*Plus connecté ou non), touches que
 * le terminal laisse à l'application.
 */
import type { MessageKey, Translate } from '../i18n';
import { matchesShortcut, type ShortcutName } from './shortcuts';
import type { SavedConnection, TerminalInfo, TerminalProfile } from './types';

/** Interpréteurs dont le nom est traduit (« Invite de commandes »…). */
const SHELL_NAMES = [
  'pwsh',
  'powershell',
  'cmd',
  'git-bash',
  'zsh',
  'bash',
  'fish',
  'sh',
  'sqlplus',
];

/** Nom affiché d'un interpréteur. */
export const shellName = (t: Translate, shell: string) =>
  SHELL_NAMES.includes(shell) ? t(`terminal.shells.${shell}` as MessageKey) : shell;

/** Terminal vu par ses onglets : outil, connexion de SQL*Plus, titre du programme. */
export interface LabeledTerminal {
  shell: string;
  /** Connexion de SQL*Plus (« SQL*Plus · RH »). */
  connectionName?: string | null;
  title: string | null;
}

/**
 * Libellés des onglets : le titre demandé par le programme s'il y en a un, sinon le nom de
 * l'interpréteur (et de la connexion de SQL*Plus), numéroté quand il revient (« bash »,
 * « bash (2) »).
 */
export function terminalLabels(
  items: readonly LabeledTerminal[],
  name: (shell: string) => string,
): string[] {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const base = item.connectionName
      ? `${name(item.shell)} · ${item.connectionName}`
      : name(item.shell);
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    const label = n > 1 ? `${base} (${n})` : base;
    const title = item.title?.trim();
    return title ? title : label;
  });
}

/** Raison d'un SQL*Plus connecté refusé (le moteur refuse de même, `check_connected`). */
export type SqlPlusRefusal = 'readOnly' | 'masked';

type TerminalConnection = Pick<
  SavedConnection,
  'id' | 'name' | 'provider' | 'readOnly' | 'masking' | 'environment'
>;

/**
 * SQL*Plus connecté permis ? Lecture seule : SQL*Plus peut tout modifier ; masquage (de la
 * connexion ou imposé au poste) : il montrerait les données en clair.
 */
export function sqlplusRefusal(
  connection: TerminalConnection,
  maskForced: boolean,
): SqlPlusRefusal | null {
  if (connection.readOnly) return 'readOnly';
  if (maskForced || connection.masking?.enabled) return 'masked';
  return null;
}

/** Entrée du choix d'un terminal. */
export interface TerminalChoice {
  profile: TerminalProfile;
  /** SQL*Plus connecté à cette connexion ; `null` : interpréteur, ou SQL*Plus sans connexion. */
  connection: TerminalConnection | null;
  refusal: SqlPlusRefusal | null;
}

/**
 * Choix de l'onglet : les interpréteurs du poste, puis SQL*Plus connecté à la connexion de
 * l'onglet (Oracle) et SQL*Plus sans connexion (`/nolog`), s'il est installé.
 */
export function terminalChoices(
  info: Pick<TerminalInfo, 'profiles' | 'maskForced'>,
  connection: TerminalConnection | null | undefined,
): TerminalChoice[] {
  const choices: TerminalChoice[] = info.profiles
    .filter((p) => p.kind === 'shell')
    .map((profile) => ({ profile, connection: null, refusal: null }));
  const sqlplus = info.profiles.find((p) => p.kind === 'sqlplus');
  if (!sqlplus) return choices;
  if (connection?.provider === 'oracle')
    choices.push({
      profile: sqlplus,
      connection,
      refusal: sqlplusRefusal(connection, info.maskForced),
    });
  choices.push({ profile: sqlplus, connection: null, refusal: null });
  return choices;
}

/** Libellé d'un choix (« bash », « SQL*Plus · RH », « SQL*Plus sans connexion »). */
export function choiceLabel(t: Translate, choice: TerminalChoice): string {
  if (choice.profile.kind !== 'sqlplus') return shellName(t, choice.profile.shell);
  return choice.connection
    ? t('terminal.sqlplusConnected', { name: choice.connection.name })
    : t('terminal.sqlplusGeneric');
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
