// Bilan de santé (#110) : lecture de la structure du schéma, contrôles, scripts et rapport.
// La logique est dans `lib/checkup/` (testée) ; ici, la session de l'onglet et les fichiers.

import { currentLocale, t } from '../i18n';
import { useCheckup, useCheckupIgnored, ignoredOf } from '../store/checkup';
import { useConnections } from '../store/connections';
import { useSessions } from '../store/sessions';
import { notify } from '../store/toasts';
import { askText } from '../store/ui';
import { useTabs, tabById } from '../store/tabs';
import { backend } from './backend';
import { findingKey, runStructureChecks, type Finding } from './checkup/model';
import { checkScript, checkupMarkdown } from './checkup/report';
import { STRUCTURE_CHECKS } from './checkup/structure';
import { showInSheet } from './worksheetActions';

const isCancelled = (error: unknown) => (error as { code?: string })?.code === 'cancelled';

/** Clé du bilan d'une feuille. */
export const checkupKey = (tabId: string, sheetId: string) => `${tabId}:${sheetId}`;

/** Ouvre le bilan de santé d'un schéma dans une feuille de l'onglet (la même s'il est ouvert). */
export function openCheckup(tabId: string, schema: string) {
  const tab = tabById(tabId);
  if (!tab) return;
  const open = tab.sheets.find((s) => s.checkup?.schema === schema);
  if (open) {
    useTabs.getState().activateSheet(tabId, open.id);
    return;
  }
  showInSheet(tabId, { title: t('checkup.sheetTitle', { schema }), sql: '', checkup: { schema } });
}

/**
 * Lit la structure du schéma (instantané groupé de la comparaison : index, clés, colonnes) sur
 * une connexion de lecture, puis lance les contrôles. Rien n'est modifié dans la base.
 */
export async function runCheckup(tabId: string, sheetId: string, schema: string) {
  const key = checkupKey(tabId, sheetId);
  const sessionId = useSessions.getState().byTab[tabId]?.info?.sessionId;
  if (!sessionId) return;
  const store = useCheckup.getState();
  const op = `checkup-${crypto.randomUUID()}`;
  store.patch(key, { phase: 'reading', step: undefined, error: undefined, op });
  const started = performance.now();
  // Une lecture arrêtée ou remplacée (feuille fermée, relancée) ne touche plus à l'état.
  const current = () => useCheckup.getState().runs[key]?.op === op;
  try {
    const snapshot = await backend.compareSnapshot(
      sessionId,
      schema,
      { design: true, programmable: false },
      op,
      (step) => useCheckup.getState().patch(key, { step }),
    );
    if (!current()) return;
    const results = runStructureChecks(STRUCTURE_CHECKS, snapshot);
    useCheckup.getState().patch(key, {
      phase: 'done',
      results,
      step: undefined,
      op: undefined,
      at: Date.now(),
      elapsed: Math.round(performance.now() - started),
    });
  } catch (error) {
    if (!current()) return;
    useCheckup
      .getState()
      .patch(key, { phase: isCancelled(error) ? 'cancelled' : 'error', error, op: undefined });
  }
}

/** Arrête la lecture en cours. */
export async function cancelCheckup(tabId: string, sheetId: string) {
  const op = useCheckup.getState().runs[checkupKey(tabId, sheetId)]?.op;
  if (op) await backend.compareCancel(op).catch(() => undefined);
}

/** Corrections proposées, ouvertes dans une nouvelle feuille (jamais exécutées d'office). */
export function openFixScript(tabId: string, title: string, findings: Finding[]) {
  if (!findings.some((f) => f.script)) return;
  useTabs.getState().addSheet(tabId, {
    title: t('checkup.scriptTitle', { check: title }),
    sql: checkScript(t, findings),
  });
}

const connectionOf = (tabId: string) => tabById(tabId)?.connectionId ?? null;

/** Ignore un constat pour cette connexion, avec un motif facultatif. */
export async function ignoreFinding(tabId: string, finding: Finding) {
  const connectionId = connectionOf(tabId);
  if (!connectionId) return;
  const reason = await askText({
    title: t('checkup.ignoreTitle'),
    label: t('checkup.ignoreReason'),
    value: '',
    confirm: t('checkup.ignore'),
    raw: true,
  });
  if (reason === null) return;
  useCheckupIgnored.getState().ignore(connectionId, findingKey(finding), reason.trim());
}

export function restoreFinding(tabId: string, finding: Finding) {
  const connectionId = connectionOf(tabId);
  if (connectionId) useCheckupIgnored.getState().restore(connectionId, findingKey(finding));
}

/** Rapport Markdown du bilan d'une feuille (constats ignorés et leurs motifs à la fin). */
function report(tabId: string, sheetId: string, schema: string): string | null {
  const run = useCheckup.getState().runs[checkupKey(tabId, sheetId)];
  if (!run?.results) return null;
  const connectionId = connectionOf(tabId);
  const connection = useConnections.getState().list.find((c) => c.id === connectionId);
  const ignored = ignoredOf(useCheckupIgnored.getState(), connectionId);
  return checkupMarkdown(t, {
    connection: connection?.name ?? '',
    schema,
    date: new Date(run.at ?? Date.now()).toLocaleString(currentLocale()),
    results: run.results,
    ignoredReason: (f) => ignored[findingKey(f)]?.reason,
  });
}

export async function copyCheckupReport(tabId: string, sheetId: string, schema: string) {
  const text = report(tabId, sheetId, schema);
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    notify.flash(t('checkup.copied'));
  } catch (error) {
    notify.error(t('checkup.copy'), error);
  }
}

export async function exportCheckupReport(tabId: string, sheetId: string, schema: string) {
  const text = report(tabId, sheetId, schema);
  if (!text) return;
  const path = await backend.pickSavePath(
    t('checkup.export'),
    `${t('checkup.fileName', { schema })}.md`,
    'md',
  );
  if (!path) return;
  try {
    await backend.writeBinaryFile(path, new TextEncoder().encode(text));
    notify.flash(t('checkup.exported'));
  } catch (error) {
    notify.error(t('checkup.export'), error);
  }
}
