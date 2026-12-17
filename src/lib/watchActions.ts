// Exécution des requêtes surveillées (`lib/watches.ts`) : chacune sur sa propre connexion,
// ouverte puis refermée à chaque passage (jamais celle d'une feuille), annulée au-delà de son
// délai, une seule exécution à la fois par surveillance. Une alerte part dans le centre de
// notifications, et la fenêtre demande l'attention du système quand elle n'est pas au
// premier plan.

import { t } from '../i18n';
import { ignoredOf, useCheckupIgnored } from '../store/checkup';
import { useConnections } from '../store/connections';
import { errorText, notify } from '../store/toasts';
import { useWatches } from '../store/watches';
import { backend } from './backend';
import { compareWithSnapshot, previousSnapshots } from './checkup/history';
import { checkupSupported, findingKey, summarize, type Finding } from './checkup/model';
import { findingText, summaryText } from './checkup/report';
import { CheckupTimedOut, collectCheckup, storeSnapshot } from './checkupActions';
import { PROVIDER_DIALECTS } from './sql/dialect';
import {
  checkupAlert,
  conditionMet,
  dueWatches,
  isCheckupWatch,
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
  if (isCheckupWatch(watch)) return runCheckupWatch(watch);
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

/** Constats cités au plus dans la notification d'un bilan surveillé. */
const CITED = 3;

/**
 * Bilan de santé surveillé : bilan sans feuille (`collectCheckup`), enregistré comme un bilan
 * ouvert à la main, puis comparé au précédent ; alerte sur les constats nouveaux ou aggravés à
 * partir de la gravité choisie (constats ignorés de la connexion exclus).
 */
async function runCheckupWatch(
  watch: Watch & { condition: { kind: 'checkup'; schema: string } },
): Promise<WatchRun> {
  const { schema, severity } = watch.condition;
  const connection = useConnections.getState().list.find((c) => c.id === watch.connectionId);
  const previous = watch.last;
  const started = performance.now();
  useWatches.getState().setRunning(watch.id, true);
  let run: WatchRun;
  let alerts: Finding[] = [];
  try {
    if (!connection) throw new Error(t('watches.noConnection'));
    if (!checkupSupported(connection.provider)) throw new Error(t('watches.checkup.unsupported'));
    const [{ info, results, at }, list] = await Promise.all([
      collectCheckup(watch.connectionId, schema, watch.timeout * 1000),
      backend.listCheckupSnapshots(watch.connectionId).catch(() => []),
    ]);
    const ignored = ignoredOf(useCheckupIgnored.getState(), watch.connectionId);
    const isIgnored = (f: Finding) => findingKey(f) in ignored;
    const base = previousSnapshots(list, schema)[0];
    const diff = base
      ? compareWithSnapshot(base, results, PROVIDER_DIALECTS[info.provider], isIgnored)
      : null;
    alerts = checkupAlert(diff, severity);
    // Gardé comme un bilan ouvert à la main : la feuille du bilan le compare aussi.
    await storeSnapshot(undefined, watch.connectionId, schema, info, at, results).catch(
      () => undefined,
    );
    const summary = summarize(results, isIgnored);
    run = {
      at: Date.now(),
      ok: true,
      ms: performance.now() - started,
      rows: summary.counts.critical + summary.counts.warning + summary.counts.info,
      value: summaryText(t, summary),
      alert: alerts.length > 0,
      findings: alerts.length,
    };
  } catch (error) {
    run = {
      at: Date.now(),
      ok: false,
      ms: performance.now() - started,
      alert: false,
      error:
        error instanceof CheckupTimedOut
          ? t('watches.timedOut', { seconds: watch.timeout })
          : errorText(error),
    };
  } finally {
    useWatches.getState().setRunning(watch.id, false);
  }
  if (!useWatches.getState().watches.some((w) => w.id === watch.id)) return run;
  useWatches.getState().patch(watch.id, { last: run });
  if (!run.ok) report(watch, run, previous);
  else if (alerts.length) {
    const cited = alerts.slice(0, CITED).map((f) => findingText(t, f));
    if (alerts.length > CITED)
      cited.push(t('watches.checkup.more', { count: alerts.length - CITED }));
    notify.warning(
      t('watches.checkup.alert', { name: watch.name, count: alerts.length }),
      cited.join(' · '),
      { connectionId: watch.connectionId },
    );
    void requestAttention();
  }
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
