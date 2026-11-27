// Exécution des requêtes surveillées (`lib/watches.ts`) : chacune sur sa propre connexion,
// ouverte puis refermée à chaque passage (jamais celle d'une feuille), annulée au-delà de son
// délai, une seule exécution à la fois par surveillance. Une alerte part dans le centre de
// notifications, et la fenêtre demande l'attention du système quand elle n'est pas au
// premier plan.

import { t } from '../i18n';
import { useConnections } from '../store/connections';
import { errorText, notify } from '../store/toasts';
import { useWatches } from '../store/watches';
import { backend } from './backend';
import {
  conditionMet,
  dueWatches,
  isReadQuery,
  resultDigest,
  shouldNotify,
  WATCH_ROWS,
  type Watch,
  type WatchRun,
} from './watches';

/** Vérification des échéances (s). */
const TICK = 15;
/** Exécutions simultanées au plus. */
const PARALLEL = 3;

const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/** La fenêtre clignote dans la barre des tâches (Datanuki n'est pas au premier plan). */
async function requestAttention() {
  if (!isTauri || document.hasFocus()) return;
  try {
    const { getCurrentWindow, UserAttentionType } = await import('@tauri-apps/api/window');
    await getCurrentWindow().requestUserAttention(UserAttentionType.Informational);
  } catch {
    // Sans importance : l'alerte reste dans le centre de notifications.
  }
}

/** Texte d'une valeur pour l'aperçu (une ligne, raccourcie). */
const preview = (value: unknown) => {
  if (value === null || value === undefined) return null;
  const text = String(value).replace(/\s+/g, ' ');
  return text.length > 80 ? `${text.slice(0, 79)}…` : text;
};

/** Exécute une surveillance maintenant ; renvoie son dernier passage. */
export async function runWatch(id: string): Promise<WatchRun | undefined> {
  const store = useWatches.getState();
  const watch = store.watches.find((w) => w.id === id);
  if (!watch || store.running.includes(id)) return undefined;
  const connection = useConnections.getState().list.find((c) => c.id === watch.connectionId);
  const previous = watch.last;
  const started = performance.now();
  store.setRunning(id, true);
  let sessionId: string | null = null;
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let run: WatchRun;
  try {
    if (!connection) throw new Error(t('watches.noConnection'));
    if (!isReadQuery(watch.sql)) throw new Error(t('watches.readOnly'));
    sessionId = (await backend.openSession(watch.connectionId)).sessionId;
    const session = sessionId;
    timer = setTimeout(() => {
      timedOut = true;
      void backend.cancel(session).catch(() => undefined);
    }, watch.timeout * 1000);
    const outcome = await backend.execute(sessionId, watch.sql, WATCH_ROWS);
    if (outcome.resultId) void backend.releaseResult(outcome.resultId).catch(() => undefined);
    const rows = outcome.firstRows;
    const result = {
      rows: outcome.rowCount,
      first: rows[0]?.[0],
      digest: resultDigest(
        outcome.columns.map((c) => c.name),
        rows,
      ),
    };
    run = {
      at: Date.now(),
      ok: true,
      ms: performance.now() - started,
      rows: result.rows,
      value: preview(result.first),
      digest: result.digest,
      alert: conditionMet(watch.condition, result, previous?.digest),
    };
  } catch (error) {
    run = {
      at: Date.now(),
      ok: false,
      ms: performance.now() - started,
      alert: false,
      error: timedOut ? t('watches.timedOut', { seconds: watch.timeout }) : errorText(error),
      // Référence gardée : une erreur passagère ne fait pas croire à un changement.
      digest: previous?.digest,
    };
  } finally {
    if (timer) clearTimeout(timer);
    if (sessionId) await backend.closeSession(sessionId).catch(() => undefined);
    useWatches.getState().setRunning(id, false);
  }
  // La surveillance a pu être supprimée pendant l'exécution.
  if (!useWatches.getState().watches.some((w) => w.id === id)) return run;
  useWatches.getState().patch(id, { last: run });
  report(watch, run, previous);
  return run;
}

/** Alerte ou erreur dans le centre de notifications (une erreur : seulement la première). */
function report(watch: Watch, run: WatchRun, previous?: WatchRun) {
  const source = { connectionId: watch.connectionId };
  if (!run.ok) {
    if (previous?.ok !== false)
      notify.error(t('watches.failed', { name: watch.name }), new Error(run.error), source);
    return;
  }
  if (shouldNotify(watch.condition, run.alert, previous?.alert)) {
    const detail =
      watch.condition.kind === 'value'
        ? t('watches.alertValue', { value: run.value ?? 'NULL' })
        : watch.condition.kind === 'rows'
          ? t('watches.alertRows', { count: run.rows ?? 0 })
          : t('watches.alertChange', { count: run.rows ?? 0 });
    notify.warning(t('watches.alert', { name: watch.name }), detail, source);
    void requestAttention();
  } else if (!run.alert && previous?.alert && watch.condition.kind !== 'change') {
    notify.info(t('watches.cleared', { name: watch.name }), undefined, source);
  }
}

let started = false;

/** Lance la vérification périodique des surveillances (une fois, au démarrage). */
export function startWatches() {
  if (started) return;
  started = true;
  const tick = () => {
    const { watches, running } = useWatches.getState();
    const due = dueWatches(watches, Date.now(), new Set(running));
    const free = Math.max(0, PARALLEL - running.length);
    for (const watch of due.slice(0, free)) void runWatch(watch.id);
  };
  setTimeout(tick, 5_000);
  setInterval(tick, TICK * 1000);
}
