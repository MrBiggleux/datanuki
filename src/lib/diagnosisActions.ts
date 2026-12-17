// Diagnostic guidé (#110, phase 3) : la boucle de l'agent. L'IA choisit des lectures dans le
// catalogue (`lib/diagnosis/tools.ts`, testé) ; Datanuki les exécute ici, en lecture seule, sur
// des sessions à part, et lui rend leurs résultats sans données, jusqu'au diagnostic. Sur une
// connexion de production, chaque étape attend l'accord de l'utilisateur.

import { currentLocale, t } from '../i18n';
import { useActivityHistory } from '../store/activityHistory';
import { aiOptions, aiReady, openAiSettings, streamAi } from '../store/assist';
import { connectionById } from '../store/connections';
import {
  useDiagnosis,
  type DiagnosisRun,
  type DiagnosisStep,
  type ToolRun,
} from '../store/diagnosis';
import { useSessions } from '../store/sessions';
import { tabById, useTabs } from '../store/tabs';
import { errorText, notify } from '../store/toasts';
import { loadJobs, loadParameters, loadStorage } from './adminActions';
import { requestContext } from './aiActions';
import { backend } from './backend';
import { diagnosticsPackOf, querySession, reader } from './checkupActions';
import { fillRatio } from './admin/storage';
import {
  checksFor,
  majorVersion,
  runQueryCheck,
  runStructureChecks,
  type CheckContext,
  type CheckResult,
} from './checkup/model';
import { QUERY_CHECKS } from './checkup/queries';
import { STRUCTURE_CHECKS } from './checkup/structure';
import {
  catalogText,
  checkBrief,
  diagnosisTools,
  jobsBrief,
  LIVE_TOOLS,
  localNow,
  MAX_STEPS,
  parametersBrief,
  parseReply,
  READ_TOOLS,
  sessionsBrief,
  stepResults,
  storageBrief,
  structureBrief,
  trendBrief,
  clockTime,
  type DiagnosisToolId,
  type ReadTool,
  type StepBrief,
} from './diagnosis/tools';
import { diagnosisMarkdown } from './diagnosis/report';
import { isProduction } from './safeguards';
import { PROVIDER_DIALECTS } from './sql/dialect';
import type { SessionInfo } from './types';
import { showInSheet } from './worksheetActions';

/** Clé du diagnostic d'une feuille. */
export const diagnosisKey = (tabId: string, sheetId: string) => `${tabId}:${sheetId}`;

/** Ouvre le diagnostic guidé d'un schéma (la feuille déjà ouverte s'il y en a une). */
export function openDiagnosis(tabId: string, schema: string) {
  const tab = tabById(tabId);
  if (!tab) return;
  const open = tab.sheets.find((s) => s.diagnosis?.schema === schema);
  if (open) {
    useTabs.getState().activate(tabId);
    useTabs.getState().activateSheet(tabId, open.id);
    return;
  }
  useTabs.getState().activate(tabId);
  useTabs.getState().addSheet(tabId, {
    title: t('diagnosis.sheetTitle'),
    sql: '',
    diagnosis: { schema },
  });
}

const isReadTool = (id: DiagnosisToolId): id is ReadTool =>
  (READ_TOOLS as readonly string[]).includes(id);

/** Accords attendus (production), par diagnostic. */
const approvals = new Map<string, (ok: boolean) => void>();

/** Réponse de l'utilisateur à l'étape en attente : lire, ou conclure sans lire. */
export function answerStep(key: string, ok: boolean) {
  approvals.get(key)?.(ok);
  approvals.delete(key);
}

/** Lecture d'un outil : texte envoyé au modèle et ce qui est affiché. */
interface ToolOutcome {
  sent: string;
  summary: string;
  checks?: CheckResult[];
  failed?: boolean;
}

/** Résumé affiché d'un contrôle du bilan. */
function checkSummary(result: CheckResult): string {
  if (result.status === 'unavailable') return t('diagnosis.result.unavailable');
  if (result.status === 'failed') return t('diagnosis.result.failed');
  return result.findings.length
    ? t('diagnosis.result.findings', { count: result.findings.length })
    : t('diagnosis.result.noFinding');
}

/** Ce qu'il faut pour lire : la feuille, sa session et le contexte des contrôles. */
interface Reading {
  tabId: string;
  info: SessionInfo;
  schema: string;
  connectionId: string;
  op: string;
  key: string;
}

/** Lit une étape : les contrôles par requête sur une session à part, puis les autres lectures. */
async function readStep(
  reading: Reading,
  step: DiagnosisStep,
  current: () => boolean,
  onTool: (tool: DiagnosisToolId, patch: Partial<ToolRun>) => void,
): Promise<{ tool: string; text: string }[]> {
  const { tabId, info, schema, connectionId, op, key } = reading;
  const dialect = PROVIDER_DIALECTS[info.provider];
  const out: { tool: string; text: string }[] = [];
  const pending = step.tools.filter((tool) => tool.state === 'pending').map((tool) => tool.tool);
  const checkIds = new Set(pending.filter((id) => !isReadTool(id)));
  const checks = checksFor(QUERY_CHECKS, info.provider).filter((c) => checkIds.has(c.id));

  const run = async (tool: DiagnosisToolId, read: () => Promise<ToolOutcome>) => {
    if (!current()) return;
    onTool(tool, { state: 'reading' });
    let outcome: ToolOutcome;
    try {
      outcome = await read();
    } catch (error) {
      outcome = {
        sent: `The read failed: ${errorText(error)}`,
        summary: errorText(error),
        failed: true,
      };
    }
    if (!current()) return;
    onTool(tool, {
      state: outcome.failed ? 'failed' : 'done',
      sent: outcome.sent,
      summary: outcome.summary,
      checks: outcome.checks,
    });
    out.push({ tool, text: outcome.sent });
  };

  if (checks.length) {
    const session = await querySession(connectionId, info.sessionId, info.provider);
    if (!session) {
      for (const check of checks)
        await run(check.id, async () => {
          throw new Error(t('checkup.transactionOpen'));
        });
    } else {
      useDiagnosis.getState().patch(key, { session: session.sessionId });
      const context: CheckContext = {
        provider: info.provider,
        schema,
        version: majorVersion(info.provider, info.server.version),
        locale: currentLocale(),
        diagnosticsPack: diagnosticsPackOf(tabId),
      };
      const read = reader(session.sessionId);
      try {
        for (const check of checks)
          await run(check.id, async () => {
            const result = await runQueryCheck(check, context, read, errorText);
            return {
              sent: checkBrief(result, dialect),
              summary: checkSummary(result),
              checks: [result],
            };
          });
      } finally {
        useDiagnosis.getState().patch(key, { session: undefined });
        if (session.own) void backend.closeSession(session.sessionId).catch(() => undefined);
      }
    }
  }

  for (const tool of pending.filter(isReadTool)) {
    await run(tool, async (): Promise<ToolOutcome> => {
      switch (tool) {
        case 'sessions': {
          const activity = await backend.activity(info.sessionId);
          const others = activity.sessions.filter((s) => !s.current);
          return {
            sent: sessionsBrief(info.provider, activity, dialect),
            summary: t('diagnosis.result.sessions', {
              count: others.length,
              active: others.filter((s) => s.active || s.blockedBy.length).length,
              blocked: others.filter((s) => s.blockedBy.length).length,
            }),
          };
        }
        case 'activityTrend': {
          const samples = useActivityHistory.getState().samples[connectionId] ?? [];
          const minutes = new Set(samples.map((s) => Math.floor(s.at / 60_000))).size;
          return {
            sent: trendBrief(samples, clockTime),
            summary: t('diagnosis.result.trend', { count: minutes }),
          };
        }
        case 'structure': {
          const snapshot = await backend.compareSnapshot(
            info.sessionId,
            schema,
            { design: true, programmable: false },
            op,
            () => undefined,
          );
          const results = runStructureChecks(STRUCTURE_CHECKS, snapshot);
          const count = results.reduce((sum, r) => sum + r.findings.length, 0);
          return {
            sent: structureBrief(results, dialect),
            summary: count
              ? t('diagnosis.result.findings', { count })
              : t('diagnosis.result.noFinding'),
            checks: results,
          };
        }
        case 'parameters': {
          const list = await loadParameters(tabId);
          return {
            sent: parametersBrief(list),
            summary: t('diagnosis.result.parameters', {
              count: list.parameters.filter((p) => p.modified !== false).length,
            }),
          };
        }
        case 'storage': {
          const list = await loadStorage(tabId);
          const fullest = [...list.groups].sort(
            (a, b) => (fillRatio(b) ?? -1) - (fillRatio(a) ?? -1),
          )[0];
          const ratio = fullest ? fillRatio(fullest) : null;
          return {
            sent: storageBrief(list),
            summary:
              fullest && ratio !== null
                ? t('diagnosis.result.storage', {
                    name: fullest.name,
                    percent: Math.round(ratio * 100),
                  })
                : t('diagnosis.result.groups', { count: list.groups.length }),
          };
        }
        case 'jobs': {
          const list = await loadJobs(tabId);
          const jobs = list.jobs.filter((j) => !j.system);
          return {
            sent: jobsBrief(list),
            summary: t('diagnosis.result.jobs', {
              count: jobs.length,
              failed: jobs.filter((j) => j.lastStatus === 'failed').length,
            }),
          };
        }
      }
    });
  }
  // Ordre de la demande (les contrôles sont lus d'abord, sur leur session).
  return step.tools.flatMap((tool) => out.filter((o) => o.tool === tool.tool));
}

/**
 * Lance le diagnostic d'un symptôme : à chaque tour, le modèle demande des lectures du
 * catalogue ou rend son diagnostic ; au plus `MAX_STEPS` étapes de lecture. Rien n'est jamais
 * modifié dans la base.
 */
export async function startDiagnosis(tabId: string, sheetId: string, symptom: string) {
  const text = symptom.trim();
  if (!text) return;
  if (!(await aiReady())) return openAiSettings();
  const key = diagnosisKey(tabId, sheetId);
  const tab = tabById(tabId);
  const sheet = tab?.sheets.find((s) => s.id === sheetId);
  const connectionId = tab?.connectionId;
  if (!sheet?.diagnosis || !connectionId) return;
  useTabs.getState().updateSheet(tabId, sheetId, {
    diagnosis: { ...sheet.diagnosis, symptom: text },
  });
  const info = await useSessions.getState().ensure(tabId);
  if (!info) return;
  const schema = sheet.diagnosis.schema;
  const op = `diagnosis-${crypto.randomUUID()}`;
  const production = isProduction(connectionById(connectionId));
  const store = useDiagnosis.getState();
  const previous = store.runs[key];
  if (previous?.op) await stopDiagnosis(tabId, sheetId);
  store.set(key, {
    symptom: text,
    phase: 'thinking',
    steps: [],
    streaming: '',
    op,
    startedAt: Date.now(),
    production,
  });
  const current = () => useDiagnosis.getState().runs[key]?.op === op;
  const patch = (p: Partial<DiagnosisRun>) => current() && useDiagnosis.getState().patch(key, p);

  const tools = diagnosisTools(info.provider, {
    trend: (useActivityHistory.getState().samples[connectionId]?.length ?? 0) > 0,
  });
  const allowed = tools.map((tool) => tool.id);
  const catalog = catalogText(tools);
  const briefs: StepBrief[] = [];
  /** Étape (1, 2…) où chaque outil a été lu. */
  const readAt = new Map<DiagnosisToolId, number>();
  const reading: Reading = { tabId, info, schema, connectionId, op, key };
  let conclude = false;

  try {
    for (let round = 0; ; round++) {
      const last = conclude || round >= MAX_STEPS;
      patch({ phase: 'thinking', streaming: '' });
      const context = await requestContext(
        tabId,
        [text, ...briefs.map((b) => b.results)].join('\n'),
      );
      if (!context || !current()) return;
      const aiOp = crypto.randomUUID();
      patch({ aiOp });
      const result = await streamAi(
        (opId) =>
          backend.aiSql(
            {
              ...aiOptions(),
              ...context,
              task: {
                kind: 'diagnose',
                symptom: text,
                now: localNow(new Date()),
                tools: catalog,
                steps: briefs,
                last,
              },
            },
            opId,
          ),
        (streaming) => patch({ streaming }),
        aiOp,
      );
      if (!current()) return;
      if (result.cancelled) {
        patch({ phase: 'stopped', op: undefined, aiOp: undefined, finishedAt: Date.now() });
        return;
      }
      const reply = parseReply(result.text, allowed);
      if (reply.kind === 'answer' || last) {
        patch({
          phase: 'done',
          answer: reply.kind === 'answer' ? reply.text : result.text.trim(),
          streaming: '',
          op: undefined,
          aiOp: undefined,
          finishedAt: Date.now(),
        });
        return;
      }
      const n = briefs.length + 1;
      const step: DiagnosisStep = {
        id: crypto.randomUUID(),
        reason: reply.reason,
        unknown: reply.unknown,
        // Déjà lue (et pas en direct) : pas relue, le modèle a son résultat plus haut.
        tools: reply.tools.map((tool) => {
          const at = readAt.get(tool);
          return at !== undefined && !LIVE_TOOLS.has(tool)
            ? { tool, state: 'skipped', already: at }
            : { tool, state: 'pending' };
        }),
        state: production ? 'approval' : 'reading',
      };
      const run = useDiagnosis.getState().runs[key];
      patch({ steps: [...(run?.steps ?? []), step], streaming: '' });
      const hasReads = step.tools.some((tool) => tool.state === 'pending');
      if (production && hasReads) {
        patch({ phase: 'approval' });
        const ok = await new Promise<boolean>((resolve) => approvals.set(key, resolve));
        if (!current()) return;
        if (!ok) {
          useDiagnosis.getState().patchStep(key, step.id, { state: 'declined' });
          briefs.push({
            reason: reply.reason,
            results:
              'The user declined to run these checks on this production server: conclude with the results you have.',
          });
          conclude = true;
          continue;
        }
        useDiagnosis.getState().patchStep(key, step.id, { state: 'reading' });
      }
      patch({ phase: 'reading' });
      const results = hasReads
        ? await readStep(reading, step, current, (tool, p) =>
            useDiagnosis.getState().patchTool(key, step.id, tool, p),
          )
        : [];
      if (!current()) return;
      for (const tool of step.tools) {
        if (tool.state === 'skipped')
          results.push({
            tool: tool.tool,
            text: `Already read at step ${tool.already}: see its results above.`,
          });
        else readAt.set(tool.tool, n);
      }
      useDiagnosis.getState().patchStep(key, step.id, { state: 'done' });
      briefs.push({ reason: reply.reason, results: stepResults(results, reply.unknown) });
    }
  } catch (error) {
    patch({
      phase: 'failed',
      error: errorText(error),
      streaming: '',
      op: undefined,
      aiOp: undefined,
      finishedAt: Date.now(),
    });
  }
}

/** Arrête le diagnostic d'une feuille : la réponse en cours et les lectures en cours. */
export async function stopDiagnosis(tabId: string, sheetId: string) {
  const key = diagnosisKey(tabId, sheetId);
  const run = useDiagnosis.getState().runs[key];
  if (!run?.op) return;
  const { op, aiOp, session } = run;
  // L'état d'abord : ce qui arrive encore est laissé de côté.
  useDiagnosis.getState().patch(key, {
    phase: 'stopped',
    op: undefined,
    aiOp: undefined,
    session: undefined,
    streaming: '',
    finishedAt: Date.now(),
  });
  approvals.get(key)?.(false);
  approvals.delete(key);
  if (aiOp) void backend.aiCancel(aiOp).catch(() => undefined);
  void backend.compareCancel(op).catch(() => undefined);
  if (session) void backend.cancel(session, 'checkup').catch(() => undefined);
}

/** Ouvre une instruction du diagnostic dans une nouvelle feuille de l'onglet (jamais exécutée). */
export function openDiagnosisSql(tabId: string, sql: string) {
  if (sql.trim()) showInSheet(tabId, { title: t('diagnosis.scriptTitle'), sql: `${sql.trim()}\n` });
}

/** Copie le diagnostic d'une feuille en Markdown. */
export async function copyDiagnosis(tabId: string, sheetId: string) {
  const run = useDiagnosis.getState().runs[diagnosisKey(tabId, sheetId)];
  const connectionId = tabById(tabId)?.connectionId;
  if (!run || !connectionId) return;
  const date = new Date(run.startedAt).toLocaleString(currentLocale(), {
    dateStyle: 'short',
    timeStyle: 'short',
  });
  const text = diagnosisMarkdown(t, run, connectionById(connectionId)?.name ?? '', date);
  try {
    await navigator.clipboard.writeText(text);
    notify.flash(t('diagnosis.copied'));
  } catch (error) {
    notify.error(t('diagnosis.copy'), error);
  }
}
