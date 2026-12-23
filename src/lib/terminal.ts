/**
 * Panneau Terminal (#112) : fonctions pures (testées dans `terminal.test.ts`) — noms des
 * interpréteurs, onglets numérotés, choix de l'onglet (SQL*Plus connecté ou non, outil de la
 * base de l'onglet), touches que le terminal laisse à l'application.
 */
import type { MessageKey, Translate } from '../i18n';
import { matchesShortcut, type ShortcutName } from './shortcuts';
import { directoryOf } from './sql/sqlplus';
import {
  isEncryptedFile,
  type Provider,
  type SavedConnection,
  type TerminalInfo,
  type TerminalProfile,
  type TerminalScript,
} from './types';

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

/** Terminal vu par ses onglets : outil, connexion de l'outil, titre du programme. */
export interface LabeledTerminal {
  shell: string;
  /** Connexion de l'outil (« SQL*Plus · RH », « psql · Ventes »). */
  connectionName?: string | null;
  /** Script exécuté à l'ouverture (« SQL*Plus · RH · deploie.sql »). */
  scriptName?: string | null;
  title: string | null;
}

/**
 * Libellés des onglets : le titre demandé par le programme s'il y en a un, sinon le nom de
 * l'interpréteur (et de la connexion de l'outil), numéroté quand il revient (« bash »,
 * « bash (2) »).
 */
export function terminalLabels(
  items: readonly LabeledTerminal[],
  name: (shell: string) => string,
): string[] {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const base = [name(item.shell), item.connectionName, item.scriptName]
      .filter(Boolean)
      .join(' · ');
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    const label = n > 1 ? `${base} (${n})` : base;
    const title = item.title?.trim();
    return title ? title : label;
  });
}

/**
 * Outil de chaque type de base, toujours connecté (miroir de `Tool::for_provider` de
 * `crates/datanuki-core/src/dbcli.rs`) ; Oracle : SQL*Plus. Ni DuckDB (un seul processus ouvre
 * son fichier, et Datanuki le tient), ni Salesforce.
 */
export const PROVIDER_TOOLS: Partial<Record<Provider, string>> = {
  postgres: 'psql',
  'sql-server': 'sqlcmd',
  mysql: 'mysql',
  mariadb: 'mysql',
  sqlite: 'sqlite3',
};

/** Nom affiché d'un outil pour une base : `mariadb` pour MariaDB (le moteur lance ce client d'abord). */
export const toolName = (tool: string, provider: Provider) =>
  tool === 'mysql' && provider === 'mariadb' ? 'mariadb' : tool;

/**
 * Raison d'un terminal connecté refusé (le moteur refuse de même, `check_connected`) ;
 * `missing` : outil absent du poste.
 */
export type TerminalRefusal = 'readOnly' | 'masked' | 'encrypted' | 'missing';

type TerminalConnection = Pick<
  SavedConnection,
  'id' | 'name' | 'provider' | 'readOnly' | 'masking' | 'environment' | 'encrypted'
>;

/**
 * Terminal connecté permis (SQL*Plus ou outil d'une base) ? Lecture seule : l'outil peut tout
 * modifier ; masquage (de la connexion ou imposé au poste) : il montrerait les données en clair ;
 * SQLite chiffré : `sqlite3` ne sait pas l'ouvrir.
 */
export function connectedRefusal(
  connection: TerminalConnection,
  maskForced: boolean,
): Exclude<TerminalRefusal, 'missing'> | null {
  if (connection.readOnly) return 'readOnly';
  if (maskForced || connection.masking?.enabled) return 'masked';
  if (isEncryptedFile(connection)) return 'encrypted';
  return null;
}

/** Entrée du choix d'un terminal. */
export interface TerminalChoice {
  /** Profil du moteur ; pour un outil, `shell` est son nom affiché (`mariadb`). */
  profile: TerminalProfile;
  /** Outil connecté à cette connexion ; `null` : interpréteur, ou SQL*Plus sans connexion. */
  connection: TerminalConnection | null;
  refusal: TerminalRefusal | null;
}

/**
 * Choix de l'onglet : les interpréteurs du poste, puis l'outil de la base de l'onglet
 * connecté à elle (SQL*Plus pour Oracle, psql, sqlcmd, mysql ou sqlite3 ; grisé s'il manque)
 * et SQL*Plus sans connexion (`/nolog`), s'il est installé.
 */
export function terminalChoices(
  info: Pick<TerminalInfo, 'profiles' | 'maskForced'>,
  connection: TerminalConnection | null | undefined,
): TerminalChoice[] {
  const choices: TerminalChoice[] = info.profiles
    .filter((p) => p.kind === 'shell')
    .map((profile) => ({ profile, connection: null, refusal: null }));
  const tool = connection && PROVIDER_TOOLS[connection.provider];
  if (connection && tool) {
    const found = info.profiles.find((p) => p.kind === 'tool' && p.shell === tool);
    const shell = toolName(tool, connection.provider);
    choices.push({
      profile: found
        ? { ...found, shell }
        : { id: `tool:${tool}`, kind: 'tool', shell, program: '', default: false },
      connection,
      refusal: found ? connectedRefusal(connection, info.maskForced) : 'missing',
    });
  }
  const sqlplus = info.profiles.find((p) => p.kind === 'sqlplus');
  if (!sqlplus) return choices;
  if (connection?.provider === 'oracle')
    choices.push({
      profile: sqlplus,
      connection,
      refusal: connectedRefusal(connection, info.maskForced),
    });
  choices.push({ profile: sqlplus, connection: null, refusal: null });
  return choices;
}

/** Une liste du panneau sans terminal ouvert. */
export interface ChoiceGroup {
  kind: 'shells' | 'databases';
  choices: TerminalChoice[];
}

/**
 * Choix rangés en listes : interpréteurs, puis outils des bases (dans l'ordre du menu). Une liste
 * vide n'est pas montrée ; `download` : le téléchargement de SQL*Plus y prend une ligne.
 */
export function choiceGroups(choices: TerminalChoice[], download: boolean): ChoiceGroup[] {
  const shells = choices.filter((c) => c.profile.kind === 'shell');
  const databases = choices.filter((c) => c.profile.kind !== 'shell');
  const groups: ChoiceGroup[] = [];
  if (shells.length) groups.push({ kind: 'shells', choices: shells });
  if (databases.length || download) groups.push({ kind: 'databases', choices: databases });
  return groups;
}

/** Nom affiché de l'outil d'un choix (« SQL*Plus », « psql », « mariadb »). */
export const choiceTool = (t: Translate, choice: TerminalChoice) =>
  shellName(t, choice.profile.shell);

/**
 * Libellé d'un choix (« bash », « SQL*Plus · RH », « psql · Ventes », « SQL*Plus sans
 * connexion »).
 */
export function choiceLabel(t: Translate, choice: TerminalChoice): string {
  if (choice.profile.kind === 'shell') return shellName(t, choice.profile.shell);
  if (!choice.connection) return t('terminal.sqlplusGeneric');
  return choice.profile.kind === 'sqlplus'
    ? t('terminal.sqlplusConnected', { name: choice.connection.name })
    : t('terminal.toolConnected', { tool: choiceTool(t, choice), name: choice.connection.name });
}

/** Infobulle d'un choix : raison d'un refus, sinon le programme lancé. */
export const choiceTitle = (t: Translate, choice: TerminalChoice) =>
  choice.refusal && choice.connection
    ? t(`terminal.refused.${choice.refusal}`, {
        name: choice.connection.name,
        tool: choiceTool(t, choice),
      })
    : choice.profile.program;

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

/** Feuille vue par « Exécuter dans SQL*Plus ». */
export interface RunnableSheet {
  title: string;
  sql: string;
  file?: { path: string; name: string };
  savedSql?: string;
}

/** Ce que « Exécuter dans SQL*Plus » lance, et sous quel nom. */
export interface SqlplusRun {
  script: TerminalScript;
  /** Nom du fichier, sinon de la feuille. */
  name: string;
  /** Sélection seulement. */
  selection: boolean;
}

/**
 * « Exécuter dans SQL*Plus » : la sélection, sinon toute la feuille. Le fichier lié lui-même
 * s'il est enregistré tel quel (`@fichier` : ses `@@` restent relatifs à son dossier), sinon le
 * texte, lancé depuis le dossier du fichier (ses `@` relatifs). `filesByPath` : le moteur lit
 * les fichiers par leur chemin (pas la démo). `null` : rien à exécuter.
 */
export function sqlplusRun(
  sheet: RunnableSheet,
  selected: string | null,
  filesByPath: boolean,
): SqlplusRun | null {
  const selection = !!selected?.trim();
  const text = selection ? selected! : sheet.sql;
  if (!text.trim()) return null;
  const file = filesByPath ? sheet.file : undefined;
  const name = sheet.file?.name ?? sheet.title;
  if (file && !selection && sheet.sql === sheet.savedSql)
    return { script: { file: file.path }, name, selection };
  return { script: { text, dir: file ? directoryOf(file.path) : null }, name, selection };
}
