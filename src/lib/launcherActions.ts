// Jump List (Windows) et menu du Dock (macOS) : contenu tenu à jour (connexions, épingles,
// utilisation, langue) et actions reçues du système exécutées. Démarré par `main.tsx`.

import { t } from '../i18n';
import { backend } from './backend';
import { newScript, openSqlFiles } from './fileActions';
import { launcherEntries } from './launcher';
import type { LaunchAction } from './types';
import { useConnections } from '../store/connections';
import { useSettings } from '../store/settings';
import { useTabs } from '../store/tabs';
import { notify } from '../store/toasts';
import { useUi } from '../store/ui';

let sent = '';

/** Envoie le contenu au moteur quand il a changé (titres traduits compris). */
function sync() {
  const { list, pinned, lastUsed, loaded } = useConnections.getState();
  if (!loaded) return;
  const launcher = launcherEntries(t, list, pinned, lastUsed);
  const key = JSON.stringify(launcher);
  if (key === sent) return;
  sent = key;
  backend.setLauncher(launcher).catch(() => {
    // Liste non inscrite (système qui la refuse) : retentée au prochain changement.
    sent = '';
  });
}

/** Connexions chargées et onglets restaurés : l'action du lancement peut s'exécuter. */
function whenReady(): Promise<void> {
  const ready = () => useConnections.getState().loaded && useTabs.persist.hasHydrated();
  if (ready()) return Promise.resolve();
  return new Promise((resolve) => {
    const check = () => {
      if (!ready()) return;
      stopConnections();
      stopTabs();
      resolve();
    };
    const stopConnections = useConnections.subscribe(check);
    const stopTabs = useTabs.persist.onFinishHydration(check);
  });
}

/** Exécute une entrée de la Jump List ou du menu du Dock. */
export function runLaunch(action: LaunchAction) {
  switch (action.kind) {
    case 'new-sheet':
      newScript();
      return;
    case 'open-file':
      void openSqlFiles();
      return;
    case 'new-connection':
      useUi.getState().open({ kind: 'connection', open: true });
      return;
    case 'connect':
      // Connexion supprimée depuis l'inscription de la liste : rien à ouvrir.
      if (!useConnections.getState().list.some((c) => c.id === action.id)) {
        notify.warning(t('home.launcher.unknown'));
        return;
      }
      useTabs.getState().open(action.id);
  }
}

/**
 * Tient la liste à jour et écoute les actions ; celle du lancement (application ouverte par
 * la Jump List) attend que les connexions et les onglets soient prêts.
 */
export function startLauncher() {
  useConnections.subscribe(sync);
  useSettings.subscribe((s, previous) => {
    if (s.language !== previous.language) sync();
  });
  sync();
  backend.onLaunch((action) => void whenReady().then(() => runLaunch(action)));
  void backend
    .takeLaunch()
    .then((action) => action && whenReady().then(() => runLaunch(action)))
    .catch(() => {});
}
