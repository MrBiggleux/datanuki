// Bilan de santé (#110) : lecture de la structure du schéma, contrôles par requête, scripts et
// rapport. La logique est dans `lib/checkup/` (testée) ; ici, les sessions et les fichiers.

import { currentLocale, t } from '../i18n';
import { useCheckup, useCheckupIgnored, ignoredOf } from '../store/checkup';
import { useConnections } from '../store/connections';
import { useHistory } from '../store/history';
import { useSessions } from '../store/sessions';
import { errorText, notify } from '../store/toasts';
import { askText, confirm } from '../store/ui';
import { useTabs, tabById } from '../store/tabs';
import { useTree } from '../store/tree';
import { askAi } from './aiActions';
import { backend } from './backend';
import { findingBrief, summaryBrief, withoutData } from './checkup/ai';
import {
  baselineOf,
  compareWithSnapshot,
  findingMarks,
  previousSnapshots,
  snapshotResults,
} from './checkup/history';
import {
  applicable,
  fixStatements,
  removesObjects,
  replaceResults,
  settleDelay,
  stillReported,
} from './checkup/fixes';
import {
  checksFor,
  findingKey,
  majorVersion,
  rowObjects,
  runQueryCheck,
  runStructureChecks,
  type CheckContext,
  type CheckResult,
  type CheckupCategory,
  type Finding,
} from './checkup/model';
import { QUERY_CHECKS } from './checkup/queries';
import { checkScript, checkupMarkdown, findingText } from './checkup/report';
import { remediationRunbook } from './checkup/runbook';
import { STRUCTURE_CHECKS } from './checkup/structure';
import { allowStatements, isWritable } from './safeguards';
import { PROVIDER_DIALECTS } from './sql/dialect';
import { refreshTransaction } from './transactions';
import type { Provider, SessionInfo } from './types';
import { showInSheet } from './worksheetActions';

const isCancelled = (error: unknown) => (error as { code?: string })?.code === 'cancelled';

const connectionOf = (tabId: string) => tabById(tabId)?.connectionId ?? null;

/** Diagnostics Pack d'Oracle déclaré sous licence pour la connexion de l'onglet. */
export function diagnosticsPackOf(tabId: string): boolean {
  const id = connectionOf(tabId);
  return !!useConnections.getState().list.find((c) => c.id === id)?.diagnosticsPack;
}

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

/** Ce que les contrôles par requête savent de la base de l'onglet. */
function checkContext(tabId: string, info: SessionInfo, schema: string): CheckContext {
  return {
    provider: info.provider,
    schema,
    version: majorVersion(info.provider, info.server.version),
    locale: currentLocale(),
    diagnosticsPack: diagnosticsPackOf(tabId),
  };
}

/** Nom de l'exécution des contrôles par requête (annulable sans toucher aux feuilles). */
const RUN = 'checkup';
/** Lignes lues au plus par contrôle (les requêtes ne rendent que des constats). */
const MAX_ROWS = 1000;

/**
 * Session des contrôles par requête : une session à part, fermée à la fin, pour qu'une lecture
 * refusée n'annule jamais la transaction d'une feuille (PostgreSQL abandonne la transaction à
 * la première erreur). Sans elle (mot de passe saisi à la connexion, non gardé) : la session de
 * l'onglet, sauf transaction PostgreSQL ouverte.
 */
export async function querySession(
  connectionId: string | null,
  tabSession: string,
  provider: Provider,
): Promise<{ sessionId: string; own: boolean } | null> {
  if (connectionId) {
    try {
      return { sessionId: (await backend.openSession(connectionId)).sessionId, own: true };
    } catch {
      // Mot de passe non gardé, refus du serveur… : la session de l'onglet.
    }
  }
  if (provider === 'postgres' && (await backend.inTransaction(tabSession).catch(() => true)))
    return null;
  return { sessionId: tabSession, own: false };
}

/**
 * Bilan d'un schéma : la structure (instantané groupé de la comparaison, sur des connexions de
 * lecture) et, en même temps, les contrôles par requête de la base, l'un après l'autre. Les
 * résultats s'affichent à mesure ; rien n'est modifié dans la base.
 */
export async function runCheckup(tabId: string, sheetId: string, schema: string) {
  const key = checkupKey(tabId, sheetId);
  const info = useSessions.getState().byTab[tabId]?.info;
  if (!info) return;
  const { sessionId, provider } = info;
  const context = checkContext(tabId, info, schema);
  const queries = checksFor(QUERY_CHECKS, provider);
  const checks = [...queries, ...STRUCTURE_CHECKS];
  const order = checks.map((c) => c.id);
  const op = `checkup-${crypto.randomUUID()}`;
  const connectionId = connectionOf(tabId);
  useCheckup.getState().patch(key, {
    phase: 'reading',
    step: undefined,
    results: [],
    pending: checks.map((c) => ({ id: c.id, category: c.category })),
    op,
    session: undefined,
    snapshotId: undefined,
  });
  // Bilans précédents, relus pour la comparaison « depuis la dernière fois ».
  if (connectionId) void loadHistory(key, connectionId, schema);
  const started = performance.now();
  // Une lecture arrêtée ou remplacée (feuille fermée, relancée) ne touche plus à l'état.
  const current = () => useCheckup.getState().runs[key]?.op === op;
  const add = (results: CheckResult[]) => {
    if (!current()) return;
    const run = useCheckup.getState().runs[key];
    const done = new Set(results.map((r) => r.id));
    const all = [...(run?.results ?? []), ...results];
    all.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
    useCheckup.getState().patch(key, {
      results: all,
      pending: (run?.pending ?? []).filter((p) => !done.has(p.id)),
    });
  };

  const structure = async () => {
    try {
      const snapshot = await backend.compareSnapshot(
        sessionId,
        schema,
        { design: true, programmable: false },
        op,
        (step) => current() && useCheckup.getState().patch(key, { step }),
      );
      add(runStructureChecks(STRUCTURE_CHECKS, snapshot));
    } catch (error) {
      if (isCancelled(error)) return;
      // Structure illisible : ses contrôles en échec, ceux par requête continuent.
      add(
        STRUCTURE_CHECKS.map((c) => ({
          id: c.id,
          category: c.category,
          status: 'failed' as const,
          findings: [],
          error: errorText(error),
        })),
      );
    }
  };

  const byQuery = async () => {
    if (!queries.length) return;
    const session = await querySession(connectionOf(tabId), sessionId, provider);
    if (!session) {
      add(
        queries.map((c) => ({
          id: c.id,
          category: c.category,
          status: 'unavailable' as const,
          findings: [],
          error: t('checkup.transactionOpen'),
        })),
      );
      return;
    }
    if (!current()) {
      if (session.own) void backend.closeSession(session.sessionId).catch(() => undefined);
      return;
    }
    useCheckup.getState().patch(key, { session: session.sessionId });
    const read = reader(session.sessionId);
    try {
      for (const check of queries) {
        if (!current()) return;
        add([await runQueryCheck(check, context, read, errorText)]);
      }
    } finally {
      if (session.own) void backend.closeSession(session.sessionId).catch(() => undefined);
    }
  };

  await Promise.all([structure(), byQuery()]);
  if (!current()) return;
  useCheckup.getState().patch(key, {
    phase: 'done',
    pending: [],
    step: undefined,
    op: undefined,
    session: undefined,
    at: Date.now(),
    elapsed: Math.round(performance.now() - started),
  });
  if (connectionId) await saveSnapshot(key, connectionId, schema, info);
}

/** Bilans précédents du schéma (sans celui de ce bilan), pour la comparaison. */
async function loadHistory(key: string, connectionId: string, schema: string) {
  const list = await backend.listCheckupSnapshots(connectionId).catch(() => []);
  const run = useCheckup.getState().runs[key];
  if (!run) return;
  const history = previousSnapshots(list, schema, run.snapshotId);
  useCheckup.getState().patch(key, {
    history,
    // Bilan choisi effacé (ou jamais choisi) : le plus récent.
    baseline: history.some((s) => s.id === run.baseline) ? run.baseline : undefined,
  });
}

/**
 * Enregistre le bilan d'une feuille (nouvel instantané, ou celui de ce bilan après des
 * corrections) : résultats sans erreurs de lecture ni littéraux (`snapshotResults`).
 */
async function saveSnapshot(key: string, connectionId: string, schema: string, info: SessionInfo) {
  const run = useCheckup.getState().runs[key];
  if (!run?.results || run.phase !== 'done') return;
  try {
    const saved = await storeSnapshot(
      run.snapshotId,
      connectionId,
      schema,
      info,
      run.at ?? Date.now(),
      run.results,
    );
    const now = useCheckup.getState().runs[key];
    if (!now) return;
    useCheckup.getState().patch(key, {
      snapshotId: saved.id,
      history: now.history?.filter((s) => s.id !== saved.id),
    });
  } catch {
    // Historique indisponible : le bilan reste affiché, sans comparaison la prochaine fois.
  }
}

/**
 * Enregistre un instantané de bilan (nouveau sans `id`) : résultats sans erreurs de lecture ni
 * littéraux (`snapshotResults`).
 */
export function storeSnapshot(
  id: string | undefined,
  connectionId: string,
  schema: string,
  info: Pick<SessionInfo, 'provider' | 'server'>,
  at: number,
  results: CheckResult[],
) {
  return backend.saveCheckupSnapshot({
    id: id ?? '',
    connectionId,
    name: schema,
    provider: info.provider,
    serverVersion: info.server.version,
    at,
    results: snapshotResults(results, PROVIDER_DIALECTS[info.provider]),
    createdAt: 0,
    updatedAt: 0,
  });
}

/** Bilan sans feuille arrêté au-delà de son délai. */
export class CheckupTimedOut extends Error {
  constructor() {
    super('timeout');
  }
}

/**
 * Bilan d'un schéma sans feuille (surveillance) : une connexion à part, ouverte puis refermée,
 * les contrôles par requête l'un après l'autre puis la structure ; arrêté au-delà de
 * `timeoutMs` (`CheckupTimedOut`). Rien n'est modifié dans la base.
 */
export async function collectCheckup(
  connectionId: string,
  schema: string,
  timeoutMs: number,
): Promise<{ info: SessionInfo; results: CheckResult[]; at: number }> {
  const info = await backend.openSession(connectionId);
  const op = `checkup-watch-${crypto.randomUUID()}`;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    void backend.compareCancel(op).catch(() => undefined);
    void backend.cancel(info.sessionId, RUN).catch(() => undefined);
  }, timeoutMs);
  try {
    const connection = useConnections.getState().list.find((c) => c.id === connectionId);
    const context: CheckContext = {
      provider: info.provider,
      schema,
      version: majorVersion(info.provider, info.server.version),
      locale: currentLocale(),
      diagnosticsPack: !!connection?.diagnosticsPack,
    };
    const queries = checksFor(QUERY_CHECKS, info.provider);
    const order = [...queries, ...STRUCTURE_CHECKS].map((c) => c.id);
    const results: CheckResult[] = [];
    const read = reader(info.sessionId);
    for (const check of queries) {
      if (timedOut) throw new CheckupTimedOut();
      results.push(await runQueryCheck(check, context, read, errorText));
    }
    try {
      const snapshot = await backend.compareSnapshot(
        info.sessionId,
        schema,
        { design: true, programmable: false },
        op,
        () => undefined,
      );
      results.push(...runStructureChecks(STRUCTURE_CHECKS, snapshot));
    } catch (error) {
      if (timedOut) throw new CheckupTimedOut();
      results.push(
        ...STRUCTURE_CHECKS.map((c) => ({
          id: c.id,
          category: c.category,
          status: 'failed' as const,
          findings: [],
          error: errorText(error),
        })),
      );
    }
    if (timedOut) throw new CheckupTimedOut();
    results.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
    return { info, results, at: Date.now() };
  } finally {
    clearTimeout(timer);
    void backend.closeSession(info.sessionId).catch(() => undefined);
  }
}

/** Oublie un bilan précédent de l'historique du schéma. */
export async function deleteCheckupSnapshot(tabId: string, sheetId: string, id: string) {
  const key = checkupKey(tabId, sheetId);
  try {
    await backend.deleteCheckupSnapshot(id);
  } catch (error) {
    notify.error(t('checkup.since.delete'), error);
    return;
  }
  const run = useCheckup.getState().runs[key];
  if (!run) return;
  useCheckup.getState().patch(key, {
    history: run.history?.filter((s) => s.id !== id),
    baseline: run.baseline === id ? undefined : run.baseline,
  });
}

/** Choisit le bilan précédent auquel comparer celui de la feuille. */
export function chooseBaseline(tabId: string, sheetId: string, id: string) {
  useCheckup.getState().patch(checkupKey(tabId, sheetId), { baseline: id });
}

/** Lecture des lignes d'un contrôle par requête dans une session (exécution nommée). */
export const reader = (sessionId: string) => async (sql: string) => {
  const outcome = await backend.execute(sessionId, sql, MAX_ROWS, undefined, RUN);
  if (outcome.resultId) void backend.releaseResult(outcome.resultId).catch(() => undefined);
  return rowObjects(outcome.columns, outcome.firstRows);
};

/** Arrête le bilan en cours : lecture de la structure et contrôle par requête en cours. */
export async function cancelCheckup(tabId: string, sheetId: string) {
  const key = checkupKey(tabId, sheetId);
  const run = useCheckup.getState().runs[key];
  if (!run?.op) return;
  const { op, session } = run;
  // L'état d'abord : les résultats qui arrivent encore sont laissés de côté.
  useCheckup
    .getState()
    .patch(key, { phase: 'cancelled', op: undefined, pending: [], session: undefined });
  await Promise.all([
    backend.compareCancel(op).catch(() => undefined),
    session ? backend.cancel(session, RUN).catch(() => undefined) : undefined,
  ]);
}

/** Corrections proposées, ouvertes dans une nouvelle feuille (jamais exécutées d'office). */
export function openFixScript(tabId: string, title: string, findings: Finding[]) {
  if (!findings.some((f) => f.script)) return;
  useTabs.getState().addSheet(tabId, {
    title: t('checkup.scriptTitle', { check: title }),
    sql: checkScript(t, findings),
  });
}

/**
 * Session des corrections : une session à part, en validation automatique (chaque instruction
 * validée aussitôt : ALTER DATABASE, VACUUM, sp_configure… refusent une transaction ouverte, et
 * le DDL d'Oracle validerait celle d'une feuille), fermée à la fin. Sans elle : la session de
 * l'onglet, si aucune transaction n'y est ouverte.
 */
export async function fixSession(
  tabId: string,
  tabSession: string,
): Promise<{ sessionId: string; own: boolean } | null> {
  const connectionId = connectionOf(tabId);
  if (connectionId) {
    let sessionId: string | null = null;
    try {
      sessionId = (await backend.openSession(connectionId)).sessionId;
      await backend.setAutoCommit(sessionId, true);
      // Connexion en lecture seule : modifications autorisées un moment pour l'onglet
      // (`allowStatements`), donc pour cette session aussi.
      if (isWritable(tabId)) await backend.setSessionWritable(sessionId, true);
      return { sessionId, own: true };
    } catch {
      if (sessionId) void backend.closeSession(sessionId).catch(() => undefined);
    }
  }
  if (await backend.inTransaction(tabSession).catch(() => true)) return null;
  return { sessionId: tabSession, own: false };
}

/**
 * Applique les corrections sûres de constats (`checkup/fixes.ts`) : script confirmé, garde-fous
 * de la connexion (lecture seule, production), instructions une à une sur une session à part
 * (arrêt à la première erreur), puis contrôles concernés relancés : un constat corrigé
 * disparaît du bilan, un constat encore signalé est dit.
 */
export async function applyFixes(
  tabId: string,
  sheetId: string,
  schema: string,
  title: string,
  findings: Finding[],
) {
  const key = checkupKey(tabId, sheetId);
  const info = useSessions.getState().byTab[tabId]?.info;
  const fixes = applicable(findings);
  if (!info || !fixes.length || useCheckup.getState().runs[key]?.phase === 'reading') return;
  const statements = fixStatements(info.provider, fixes);
  const ok = await new Promise<boolean>((resolve) =>
    confirm({
      title: t('checkup.fix.title', { check: title }),
      message: t('checkup.fix.confirm', { count: statements.length }),
      confirm: t('checkup.fix.run'),
      danger: removesObjects(fixes),
      script: { dialect: PROVIDER_DIALECTS[info.provider], statements },
      onConfirm: () => resolve(true),
      onCancel: () => resolve(false),
    }),
  );
  if (!ok || !(await allowStatements(tabId, statements))) return;

  const keys = new Set(fixes.map(findingKey));
  const setFixing = (on: boolean) => {
    const run = useCheckup.getState().runs[key];
    if (!run) return;
    const others = (run.fixing ?? []).filter((k) => !keys.has(k));
    useCheckup.getState().patch(key, { fixing: on ? [...others, ...keys] : others });
  };
  setFixing(true);
  try {
    const session = await fixSession(tabId, info.sessionId);
    if (!session) {
      notify.error(title, t('checkup.fix.transactionOpen'));
      return;
    }
    let failure: { index: number; error: unknown } | null = null;
    let pending = false;
    try {
      const connectionId = connectionOf(tabId);
      for (const [i, sql] of statements.entries()) {
        const started = Date.now();
        try {
          const outcome = await backend.execute(session.sessionId, sql, 1);
          if (outcome.resultId) void backend.releaseResult(outcome.resultId).catch(() => undefined);
          if (connectionId)
            useHistory.getState().add(connectionId, { sql, ms: Date.now() - started, ok: true });
        } catch (error) {
          if (connectionId)
            useHistory.getState().add(connectionId, { sql, ms: Date.now() - started, ok: false });
          failure = { index: i + 1, error };
          break;
        }
      }
      // Session de l'onglet en validation manuelle : la correction attend Valider.
      if (!session.own) {
        await refreshTransaction(tabId);
        pending = await backend.inTransaction(session.sessionId).catch(() => false);
      }
      if (failure)
        notify.error(
          t('checkup.fix.failed', { check: title, index: failure.index, count: statements.length }),
          failure.error,
        );
      else if (pending) notify.info(title, t('checkup.fix.commitPending'));
      // Contrôles relancés, même après une erreur : les premières corrections ont pu passer.
      const delay = settleDelay(statements);
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
      const fresh = await recheck(tabId, info, schema, session.sessionId, fixes);
      const run = useCheckup.getState().runs[key];
      if (run?.results && run.phase !== 'reading') {
        useCheckup.getState().patch(key, { results: replaceResults(run.results, fresh) });
        // L'instantané du bilan suit les corrections : le prochain bilan part de là.
        const connectionId = connectionOf(tabId);
        if (connectionId && fresh.length) void saveSnapshot(key, connectionId, schema, info);
      }
      if (!failure && !pending && fresh.length) {
        const still = stillReported(fixes, fresh);
        if (still.length) notify.warning(title, t('checkup.fix.still', { count: still.length }));
        else notify.success(title, t('checkup.fix.done', { count: fixes.length }));
      }
    } finally {
      if (session.own) void backend.closeSession(session.sessionId).catch(() => undefined);
    }
    // Index créés, supprimés ou reconstruits : dossiers des tables relus dans l'arborescence.
    for (const table of new Set(fixes.flatMap((f) => (f.table ? [f.table] : []))))
      void useTree.getState().loadTableObjects(tabId, schema, table, 'index', true);
  } finally {
    setFixing(false);
  }
}

/** Relance les contrôles des constats corrigés ; rien si la lecture échoue. */
async function recheck(
  tabId: string,
  info: SessionInfo,
  schema: string,
  sessionId: string,
  fixes: Finding[],
): Promise<CheckResult[]> {
  const ids = new Set(fixes.map((f) => f.check));
  const context = checkContext(tabId, info, schema);
  const queries = QUERY_CHECKS.filter((c) => ids.has(c.id));
  const structure = STRUCTURE_CHECKS.filter((c) => ids.has(c.id));
  const results: CheckResult[] = [];
  for (const check of queries)
    results.push(await runQueryCheck(check, context, reader(sessionId), errorText));
  if (structure.length) {
    try {
      const snapshot = await backend.compareSnapshot(
        info.sessionId,
        schema,
        { design: true, programmable: false },
        `checkup-fix-${crypto.randomUUID()}`,
        () => undefined,
      );
      results.push(...runStructureChecks(structure, snapshot));
    } catch {
      // Structure illisible : l'ancien résultat reste affiché.
    }
  }
  // Une relecture refusée ne remplace pas un résultat lu.
  return results.filter((r) => r.status === 'passed' || r.status === 'findings');
}

/**
 * Explique un constat avec l'IA (panneau « Assistant IA » de la feuille du bilan) : contrôle,
 * constat et correction proposée, texte des requêtes sans ses littéraux, structure des tables
 * concernées ; jamais de données.
 */
export function explainFinding(
  tabId: string,
  sheetId: string,
  finding: Finding,
  category: CheckupCategory,
) {
  const provider = useSessions.getState().byTab[tabId]?.info?.provider;
  if (!provider) return;
  const dialect = PROVIDER_DIALECTS[provider];
  const safe = withoutData(finding, dialect);
  void askAi(tabId, sheetId, {
    kind: 'explain-finding',
    sql: safe.script ?? '',
    title: `${t(`checkup.checks.${finding.check}.title`)} — ${findingText(t, safe)}`,
    finding: findingBrief(finding, category, dialect),
  });
}

/** Résume le bilan d'une feuille avec l'IA : plan d'action priorisé (constats ignorés exclus). */
export function summarizeCheckup(tabId: string, sheetId: string, schema: string) {
  const provider = useSessions.getState().byTab[tabId]?.info?.provider;
  const results = useCheckup.getState().runs[checkupKey(tabId, sheetId)]?.results;
  if (!provider || !results) return;
  const run = useCheckup.getState().runs[checkupKey(tabId, sheetId)];
  const ignored = ignoredOf(useCheckupIgnored.getState(), connectionOf(tabId));
  const isIgnored = (f: Finding) => findingKey(f) in ignored;
  const dialect = PROVIDER_DIALECTS[provider];
  // Comparaison avec le bilan précédent choisi : nouveaux et aggravés d'abord, progrès cités.
  const base = baselineOf(run?.history, run?.baseline);
  void askAi(tabId, sheetId, {
    kind: 'checkup-summary',
    sql: '',
    title: t('checkup.ai.summaryTitle', { schema }),
    findings: summaryBrief(results, isIgnored, dialect, {
      since: base
        ? {
            date: new Date(base.at).toISOString(),
            diff: compareWithSnapshot(base, results, dialect, isIgnored),
          }
        : undefined,
    }),
  });
}

/**
 * Runbook de remédiation du bilan d'une feuille, ouvert dans une nouvelle feuille : contrôles
 * en défaut du plus grave au moins grave, chacun avec sa requête de vérification, ses
 * corrections à relire et son contrôle (constats ignorés exclus). Rien n'est exécuté.
 */
export function openRemediationRunbook(tabId: string, sheetId: string, schema: string) {
  const run = useCheckup.getState().runs[checkupKey(tabId, sheetId)];
  const info = useSessions.getState().byTab[tabId]?.info;
  if (!run?.results || !info) return;
  const connectionId = connectionOf(tabId);
  const connection = useConnections.getState().list.find((c) => c.id === connectionId);
  const ignored = ignoredOf(useCheckupIgnored.getState(), connectionId);
  const isIgnored = (f: Finding) => findingKey(f) in ignored;
  const base = run.phase === 'done' ? baselineOf(run.history, run.baseline) : undefined;
  const marks = base
    ? findingMarks(
        compareWithSnapshot(base, run.results, PROVIDER_DIALECTS[info.provider], isIgnored),
      )
    : undefined;
  useTabs.getState().addSheet(tabId, {
    title: t('checkup.runbook.title', { schema }),
    sql: remediationRunbook(t, {
      connection: connection?.name ?? '',
      schema,
      date: new Date(run.at ?? Date.now()).toLocaleString(currentLocale()),
      results: run.results,
      isIgnored,
      context: checkContext(tabId, info, schema),
      marks,
    }),
    runbook: true,
    selection: [0, 0],
  });
}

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
  const provider = useSessions.getState().byTab[tabId]?.info?.provider;
  const base = run.phase === 'done' ? baselineOf(run.history, run.baseline) : undefined;
  const diff =
    base && provider
      ? compareWithSnapshot(
          base,
          run.results,
          PROVIDER_DIALECTS[provider],
          (f) => findingKey(f) in ignored,
        )
      : undefined;
  return checkupMarkdown(t, {
    connection: connection?.name ?? '',
    schema,
    date: new Date(run.at ?? Date.now()).toLocaleString(currentLocale()),
    results: run.results,
    ignoredReason: (f) => ignored[findingKey(f)]?.reason,
    since:
      base && diff
        ? {
            date: new Date(base.at).toLocaleString(currentLocale()),
            diff,
            marks: findingMarks(diff),
          }
        : undefined,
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
