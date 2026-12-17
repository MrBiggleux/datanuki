/**
 * Terminaux du panneau (#112) : un émulateur xterm.js par terminal (`TerminalView` du kit,
 * gardé ici, hors de React : la sortie continue d'arriver quand le panneau est caché), relié au
 * programme lancé par le moteur. Chargé avec le panneau (`React.lazy`), pas au démarrage.
 * SQL*Plus et outils des bases connectés : le moteur lit la connexion et son mot de passe
 * lui-même ; ici, la confirmation d'une base de production et la note « session à part ».
 */
import { readTerminalTheme, TerminalView, type TerminalRenderer } from '@bestiaire/terminal';
import { t } from '../i18n';
import { describeError } from '../i18n/errors';
import { useLayout } from '../store/layout';
import { useSettings } from '../store/settings';
import { useTabs } from '../store/tabs';
import { useTerminals, type TerminalItem } from '../store/terminals';
import { notify } from '../store/toasts';
import { confirm } from '../store/ui';
import { backend } from './backend';
import { liteActive, useRenderEnv } from './renderMode';
import { isProduction } from './safeguards';
import { isMac } from './shortcuts';
import { connectedRefusal, shellName, terminalAppKey, toolName } from './terminal';
import type { SavedConnection, TerminalEvent, TerminalInfo } from './types';

const views = new Map<string, TerminalView>();
/** Abonnements d'un terminal à son émulateur (saisie, taille, titre). */
const links = new Map<string, (() => void)[]>();

/** Émulateur d'un terminal. */
export const viewOf = (key: string) => views.get(key);

const ESC = '\x1b';
const note = (text: string, color = 2) => `\r\n${ESC}[${color}m${text}${ESC}[0m\r\n`;

const item = (key: string) => useTerminals.getState().items.find((i) => i.key === key);

let infoRequest: Promise<TerminalInfo> | null = null;

/** Profils de ce poste (lus une fois). */
export function loadTerminalProfiles(): Promise<TerminalInfo> {
  const known = useTerminals.getState().info;
  if (known) return Promise.resolve(known);
  infoRequest ??= backend.terminalProfiles().then(
    (info) => {
      useTerminals.getState().setInfo(info);
      return info;
    },
    (error: unknown) => {
      infoRequest = null;
      throw error;
    },
  );
  return infoRequest;
}

/** Rendu : DOM en affichage léger (sans processeur graphique), WebGL sinon. */
function renderer(): TerminalRenderer {
  const env = useRenderEnv.getState();
  return liteActive(useSettings.getState().liteMode, env) ? 'dom' : 'webgl';
}

/** Police du code (réglage Apparence, variable `--font-code` posée par useTheme). */
const codeFont = () =>
  getComputedStyle(document.documentElement).getPropertyValue('--font-code').trim() || undefined;

/** Couleurs, police et rendu relus après un changement de thème ou de réglage. */
export function refreshTerminalLook() {
  const theme = readTerminalTheme();
  const font = codeFont();
  const mode = renderer();
  for (const view of views.values()) {
    view.setTheme(theme);
    view.setFont(font, useSettings.getState().codeSize);
    view.setRenderer(mode);
  }
}

let watching = false;

/** Un onglet fermé ferme ses terminaux (arrête leurs programmes). */
function watchTabs() {
  if (watching) return;
  watching = true;
  useTabs.subscribe((state, previous) => {
    if (state.tabs === previous.tabs) return;
    const open = new Set(state.tabs.map((tab) => tab.id));
    for (const i of useTerminals.getState().items) if (!open.has(i.tabId)) closeTerminal(i.key);
  });
}

function unlink(key: string) {
  for (const stop of links.get(key) ?? []) stop();
  links.delete(key);
}

function onEvent(key: string, event: TerminalEvent) {
  if (event.kind !== 'exit') return;
  const current = item(key);
  if (!current) return;
  unlink(key);
  useTerminals.getState().patch(key, { status: 'exited', exitCode: event.code, id: null });
  views.get(key)?.write(note(t('terminal.exited', { code: event.code ?? '?' })));
}

/** Lance le programme du terminal `key` dans son émulateur. */
async function launch(key: string) {
  const view = views.get(key);
  const current = item(key);
  if (!view || !current) return;
  const { patch } = useTerminals.getState();
  patch(key, { status: 'starting', exitCode: null, id: null });
  // Outil connecté : sa propre session, pas celle des feuilles de l'onglet.
  if (current.connectionName)
    view.write(
      note(
        t('terminal.sessionNote', {
          tool: shellName(t, current.shell),
          name: current.connectionName,
        }),
      ).slice(2),
    );
  let id: number;
  try {
    id = await backend.terminalOpen(
      current.profile,
      view.size,
      (bytes) => view.write(bytes),
      (event) => onEvent(key, event),
      current.connection
        ? { connection: current.connection, confirmed: current.confirmed }
        : undefined,
    );
  } catch (error) {
    patch(key, { status: 'failed' });
    view.write(note(describeError(error, t), 31));
    return;
  }
  // Fermé pendant le lancement : le programme s'arrête aussitôt.
  if (!item(key)) {
    void backend.terminalClose(id);
    return;
  }
  if (item(key)?.status === 'starting') patch(key, { id, status: 'running' });
  const write = (bytes: Uint8Array) => {
    if (item(key)?.status === 'running') void backend.terminalWrite(id, bytes).catch(() => {});
  };
  const resize = (cols: number, rows: number) => {
    if (item(key)?.status === 'running')
      void backend.terminalResize(id, cols, rows).catch(() => {});
  };
  links.set(key, [
    view.onInput(write),
    view.onResize(({ cols, rows }) => resize(cols, rows)),
    view.onTitle((title) => patch(key, { title: title || null })),
  ]);
  // Taille ajustée pendant le lancement : le programme la reçoit maintenant.
  resize(view.size.cols, view.size.rows);
}

let counter = 0;

/** Confirmation attendue : `true` si l'utilisateur accepte. */
const ask = (title: string, message: string, label: string) =>
  new Promise<boolean>((resolve) =>
    confirm({
      title,
      message,
      confirm: label,
      danger: true,
      onConfirm: () => resolve(true),
      onCancel: () => resolve(false),
    }),
  );

/**
 * Ouvre un terminal dans l'onglet `tabId` (profil par défaut si aucun n'est donné) et
 * montre le panneau. `connection` : SQL*Plus ou l'outil de la base connecté à cette connexion
 * (production : confirmée d'abord ; lecture seule ou masquée : refusé, comme par le moteur).
 * Un outil (`tool:psql`…) est toujours connecté.
 */
export async function openTerminal(
  tabId: string,
  profileId?: string,
  connection?: SavedConnection | null,
) {
  const info = await loadTerminalProfiles();
  if (!info.allowed) return;
  const profile =
    info.profiles.find((p) => p.id === profileId) ??
    info.profiles.find((p) => p.default) ??
    info.profiles[0];
  if (!profile) return;
  const connected = profile.kind !== 'shell' && connection ? connection : null;
  if (profile.kind === 'tool' && !connected) return;
  const shell =
    profile.kind === 'tool' && connected
      ? toolName(profile.shell, connected.provider)
      : profile.shell;
  const tool = shellName(t, shell);
  if (connected) {
    const refusal = connectedRefusal(connected, info.maskForced);
    if (refusal) {
      notify.warning(t(`terminal.refused.${refusal}`, { name: connected.name, tool }));
      return;
    }
  }
  const confirmed =
    !!connected &&
    isProduction(connected) &&
    (await ask(
      t('terminal.productionTitle', { tool }),
      t('terminal.productionMessage', { name: connected.name, tool }),
      t('terminal.productionConfirm', { tool }),
    ));
  if (connected && isProduction(connected) && !confirmed) return;
  watchTabs();
  const key = `term-${Date.now().toString(36)}-${(counter++).toString(36)}`;
  const view = new TerminalView({
    fontFamily: codeFont(),
    fontSize: useSettings.getState().codeSize,
    renderer: renderer(),
    theme: readTerminalTheme(),
    appShortcut: (e) => terminalAppKey(e, isMac),
    platform: { mac: isMac, windows: /Win/.test(navigator.platform) },
  });
  views.set(key, view);
  const entry: TerminalItem = {
    key,
    tabId,
    profile: profile.id,
    shell,
    connection: connected?.id ?? null,
    connectionName: connected?.name ?? null,
    confirmed,
    id: null,
    status: 'starting',
    exitCode: null,
    title: null,
  };
  useTerminals.getState().add(entry);
  useLayout.getState().show('terminal');
  await launch(key);
}

/**
 * Télécharge SQL*Plus depuis le site d'Oracle (taille et SHA-256 vérifiées par le moteur),
 * puis relit les profils : SQL*Plus apparaît dans le choix des terminaux.
 */
export async function installSqlplus() {
  const store = useTerminals.getState();
  if (store.installing) return;
  useTerminals.setState({ installing: { received: 0, total: store.info?.sqlplusDownload ?? 0 } });
  try {
    const installed = await backend.terminalSqlplusInstall((progress) =>
      useTerminals.setState({ installing: progress }),
    );
    infoRequest = null;
    useTerminals.getState().setInfo(null);
    await loadTerminalProfiles();
    notify.success(t('terminal.sqlplusInstalled', { version: installed.version ?? '' }));
  } catch (error) {
    notify.error(t('terminal.sqlplusInstallFailed'), error);
  } finally {
    useTerminals.setState({ installing: null });
  }
}

/** Relance le programme d'un terminal terminé (même émulateur, écran effacé). */
export async function restartTerminal(key: string) {
  const view = views.get(key);
  if (!view || item(key)?.status === 'running') return;
  unlink(key);
  view.xterm.reset();
  useTerminals.getState().patch(key, { title: null });
  await launch(key);
}

/** Ferme un terminal : arrête son programme et libère son émulateur. */
export function closeTerminal(key: string) {
  const current = item(key);
  unlink(key);
  if (current?.id != null) void backend.terminalClose(current.id).catch(() => {});
  views.get(key)?.dispose();
  views.delete(key);
  useTerminals.getState().remove(key);
}

/** Efface l'écran et l'historique d'un terminal (le programme continue). */
export function clearTerminal(key: string) {
  views.get(key)?.clear();
  views.get(key)?.focus();
}
