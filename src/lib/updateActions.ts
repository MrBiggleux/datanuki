/**
 * Mises à jour automatiques depuis les releases GitHub : recherche au lancement puis toutes les
 * six heures (réglage `updateCheck`), téléchargement à la demande, installation une fois les
 * transactions réglées et l'espace de travail enregistré. Moteur : `src-tauri/src/updates.rs`.
 */
import { t } from '../i18n';
import { useSettings } from '../store/settings';
import { notify } from '../store/toasts';
import { saveWorkspaceNow } from '../store/tabs';
import { useUi } from '../store/ui';
import { useUpdates } from '../store/updates';
import { appLog } from './appLog';
import { backend } from './backend';
import { confirmQuit } from './transactions';
import { checkDue, FIRST_CHECK_MS, isBusy, TICK_MS } from './updates';

/** Version déjà annoncée par une notification pendant cette session (une seule fois). */
let announced: string | null = null;

/**
 * Recherche une release plus récente. Automatique (`manual` faux) : silencieuse en cas d'échec
 * (hors ligne, proxy, release publiée sans mise à jour automatique), une ligne au journal ;
 * une nouvelle version est annoncée une fois. À la demande : erreur montrée, fenêtre ouverte
 * si une version est trouvée.
 */
export async function checkForUpdates(manual: boolean): Promise<void> {
  const state = useUpdates.getState();
  // Paquet déjà téléchargé ou action en cours : rien à rechercher.
  if (isBusy(state.phase) || state.phase === 'ready') {
    if (manual && state.phase === 'ready') useUi.getState().open({ kind: 'update' });
    return;
  }
  const previous = state.phase;
  state.set({ phase: 'checking', error: null });
  try {
    const info = await backend.updateCheck(useSettings.getState().language);
    useUpdates.getState().set({
      phase: info ? 'available' : 'upToDate',
      info,
      progress: null,
      checkedAt: Date.now(),
    });
    if (!info) return;
    if (manual) {
      useUi.getState().open({ kind: 'update' });
    } else if (info.version !== useUpdates.getState().skipped && announced !== info.version) {
      announced = info.version;
      notify.info(
        t('updates.availableTitle', { version: info.version }),
        t('updates.availableDetail'),
      );
    }
  } catch (error) {
    if (manual) {
      useUpdates.getState().set({ phase: 'failed', error, checkedAt: Date.now() });
      return;
    }
    appLog.warn(`Recherche de mise à jour : ${describe(error)}`);
    // Échec discret : l'état d'avant reste (une version déjà trouvée reste annoncée).
    useUpdates.getState().set({
      phase: previous === 'failed' ? 'idle' : previous,
      checkedAt: Date.now(),
    });
  }
}

/**
 * Télécharge le paquet de la version trouvée et vérifie sa signature (rien n'est installé). Sur
 * Android, le navigateur télécharge l'APK et le système l'installe : l'étape ne change pas.
 */
export async function downloadUpdate(): Promise<boolean> {
  const state = useUpdates.getState();
  if (!state.info || isBusy(state.phase)) return false;
  if (state.info.download) {
    openReleasePage(state.info.download);
    return true;
  }
  if (state.phase === 'ready') return true;
  state.set({ phase: 'downloading', progress: { received: 0, total: null }, error: null });
  try {
    await backend.updateDownload((progress) => useUpdates.getState().set({ progress }));
    useUpdates.getState().set({ phase: 'ready' });
    return true;
  } catch (error) {
    useUpdates.getState().set({ phase: 'failed', error, progress: null });
    return false;
  }
}

/**
 * Installe la mise à jour téléchargée et redémarre : transactions en cours validées ou
 * annulées d'abord (comme à la fermeture), feuilles et onglets enregistrés.
 */
export async function installUpdate(): Promise<void> {
  const state = useUpdates.getState();
  if (state.phase !== 'ready') return;
  if (!(await confirmQuit())) return;
  await saveWorkspaceNow();
  state.set({ phase: 'installing', error: null });
  try {
    // Ne revient qu'en cas d'échec : l'application redémarre sur la nouvelle version.
    await backend.updateInstall();
  } catch (error) {
    // Paquet gardé par le moteur : une nouvelle tentative reste possible.
    useUpdates.getState().set({ phase: 'ready', error });
  }
}

/** N'annonce plus cette version (une plus récente le sera). */
export function skipUpdate(version: string) {
  useUpdates.getState().set({ skipped: version });
  useUi.getState().close();
}

/** Ouvre la page d'une version (ou celle des versions) dans le navigateur. */
export function openReleasePage(url: string) {
  void backend.openUrl(url).catch((error: unknown) => notify.error(t('updates.openFailed'), error));
}

function describe(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    const { code, detail } = error as { code: string; detail?: string };
    return detail ? `${code} (${detail})` : code;
  }
  return String(error);
}

/**
 * Recherche automatique : une première fois peu après le lancement, puis toutes les six heures
 * tant que l'application reste ouverte ; rien si le poste l'interdit (`DATANUKI_UPDATES=off`)
 * ou si le système s'en charge (iPad, Play Store). Renvoie de quoi l'arrêter.
 */
export function startUpdateChecks(): () => void {
  let stopped = false;
  const timers: ReturnType<typeof setTimeout>[] = [];
  const tick = () => {
    if (stopped || !useSettings.getState().updateCheck) return;
    // Échéance comparée à l'horloge : un poste mis en veille rattrape la vérification manquée.
    if (checkDue(useUpdates.getState().checkedAt, Date.now())) void checkForUpdates(false);
  };
  void backend
    .updateStatus()
    .then((status) => {
      useUpdates.getState().set({ status });
      if (stopped || !status.allowed) return;
      timers.push(setTimeout(tick, FIRST_CHECK_MS));
      timers.push(setInterval(tick, TICK_MS));
    })
    .catch(() => undefined);
  return () => {
    stopped = true;
    timers.forEach((timer) => clearTimeout(timer));
  };
}
