// « Modéliser avec l'IA » (`ModelerSheet`) : structure lue dans la base, demandes à l'IA,
// changements retenus et script appliqué. L'IA ne propose que des changements structurés
// (`lib/modeler/`) ; le SQL est écrit ici, montré, et n'est exécuté qu'une fois confirmé.

import { t } from '../i18n';
import { aiOptions, streamAi } from '../store/assist';
import { connectionById } from '../store/connections';
import { useHistory } from '../store/history';
import { useModeler } from '../store/modeler';
import { sessionOf, useSessions } from '../store/sessions';
import { useSettings } from '../store/settings';
import { tabById, useTabs, type SessionTab } from '../store/tabs';
import { errorText, notify } from '../store/toasts';
import { confirm } from '../store/ui';
import { databaseLabel } from './aiActions';
import { schemaBudget } from './aiContext';
import { backend } from './backend';
import { afterDdl } from './ddlRefresh';
import { applyChanges, isDone, leftOver, modelTables, type AppliedModel } from './modeler/apply';
import { isDestructive, parseModel, type ModelChange, type ModelRequest } from './modeler/changes';
import { modelScript } from './modeler/script';
import { modelText } from './modeler/text';
import { allowStatements } from './safeguards';
import { PROVIDER_DIALECTS } from './sql/dialect';
import { joinStatements } from './sql/split';
import { refreshTransaction } from './transactions';
import type { Provider, SnapshotTable } from './types';
import { showInSheet } from './worksheetActions';

export const modelerKey = (tabId: string, sheetId: string) => `${tabId}:${sheetId}`;

/** Bases dont Datanuki sait écrire la structure (Salesforce : lecture seule). */
export const modelerSupported = (provider: Provider) => provider !== 'salesforce';

/** Bases où tout le script tient dans une transaction : appliqué en entier, ou pas du tout. */
export const ATOMIC: Provider[] = ['postgres', 'sqlite', 'sql-server', 'duckdb'];

/** Ouvre la modélisation d'un schéma (la feuille déjà ouverte s'il y en a une). */
export function openModeler(tabId: string, schema: string) {
  const tab = tabById(tabId);
  if (!tab) return;
  useTabs.getState().activate(tabId);
  const open = tab.sheets.find((s) => s.modeler?.schema === schema);
  if (open) useTabs.getState().activateSheet(tabId, open.id);
  else
    useTabs.getState().addSheet(tabId, {
      title: t('modeler.sheetTitle'),
      sql: '',
      modeler: { schema, requests: [] },
    });
}

/** Base tout juste créée : la modélisation s'ouvre dès que la connexion est établie. */
export async function modelWhenReady(tabId: string) {
  const info = await useSessions.getState().ensure(tabId);
  if (info) openModeler(tabId, info.server.defaultSchema);
}

const sheetOf = (tabId: string, sheetId: string) =>
  tabById(tabId)?.sheets.find((s) => s.id === sheetId);

const requestsOf = (tabId: string, sheetId: string) =>
  sheetOf(tabId, sheetId)?.modeler?.requests ?? [];

function setRequests(
  tabId: string,
  sheetId: string,
  update: (requests: ModelRequest[]) => ModelRequest[],
) {
  const modeler = sheetOf(tabId, sheetId)?.modeler;
  if (!modeler) return;
  useTabs
    .getState()
    .updateSheet(tabId, sheetId, { modeler: { ...modeler, requests: update(modeler.requests) } });
}

/** Changements remplacés, demande par demande (`null` : changement retiré). */
const mapChanges = (requests: ModelRequest[], change: (c: ModelChange) => ModelChange[]) =>
  requests.map((r) => ({ ...r, changes: r.changes.flatMap(change) }));

/** Modèle obtenu en appliquant les changements retenus à la structure lue. */
export const workingModel = (
  provider: Provider,
  schema: string,
  tables: SnapshotTable[],
  requests: ModelRequest[],
): AppliedModel =>
  applyChanges(
    provider,
    schema,
    modelTables(tables, schema),
    requests.flatMap((r) => r.changes),
    tables.filter((x) => x.kind !== 'table').map((x) => x.name),
  );

/** Relit la structure ; ce qui s'y trouve déjà des changements en attente est marqué appliqué. */
export async function loadModeler(tabId: string, sheetId: string) {
  const key = modelerKey(tabId, sheetId);
  const schema = sheetOf(tabId, sheetId)?.modeler?.schema;
  const { patch } = useModeler.getState();
  if (schema === undefined || useModeler.getState().runs[key]?.reading) return;
  patch(key, { reading: true, readError: undefined });
  try {
    const info = await useSessions.getState().ensure(tabId);
    if (!info) throw { code: 'sessionNotFound' };
    const { tables } = await backend.compareSnapshot(
      info.sessionId,
      schema,
      { design: true, programmable: false },
      crypto.randomUUID(),
      () => undefined,
    );
    // Feuille fermée pendant la lecture : rien à garder.
    if (!sheetOf(tabId, sheetId)) return;
    const requests = requestsOf(tabId, sheetId);
    const model = workingModel(info.provider, schema, tables, requests);
    const done = (c: ModelChange) =>
      !c.done && !!model.outcomes[c.id]?.problem && isDone(info.provider, model.base, c.operation);
    if (requests.some((r) => r.changes.some(done)))
      setRequests(tabId, sheetId, (list) =>
        mapChanges(list, (c) => [done(c) ? { ...c, done: true } : c]),
      );
    patch(key, { tables, reading: false });
  } catch (error) {
    if (sheetOf(tabId, sheetId)) patch(key, { reading: false, readError: errorText(error) });
  }
}

/** Demandes précédentes rappelées au modèle : assez pour « et ajoute-lui… ». */
const RECALLED = 6;

/** Envoie une demande à l'IA ; ses changements s'ajoutent à ceux déjà proposés. */
export async function askModeler(tabId: string, sheetId: string, request: string) {
  const text = request.trim();
  const key = modelerKey(tabId, sheetId);
  const schema = sheetOf(tabId, sheetId)?.modeler?.schema;
  const run = useModeler.getState().runs[key];
  const info = sessionOf(tabId)?.info;
  if (!text || schema === undefined || !info || !run?.tables || run.aiOp) return false;
  const op = crypto.randomUUID();
  const { patch } = useModeler.getState();
  const requests = requestsOf(tabId, sheetId);
  patch(key, { asking: text, received: 0, aiOp: op, askError: undefined });
  const current = () => useModeler.getState().runs[key]?.aiOp === op;
  try {
    const model = workingModel(info.provider, schema, run.tables, requests);
    const local = useSettings.getState().aiProvider === 'local';
    const result = await streamAi(
      (opId) =>
        backend.aiSql(
          {
            ...aiOptions(),
            database: databaseLabel(info.provider, info.server.version),
            schema,
            tables: modelText(model.tables, text, schemaBudget(local)),
            task: {
              kind: 'design-schema',
              instruction: text,
              empty: model.tables.length === 0,
              history: requests.slice(-RECALLED).map((r) => ({ request: r.text, note: r.note })),
            },
          },
          opId,
        ),
      (received) => {
        if (current()) patch(key, { received: received.match(/"op"\s*:/g)?.length ?? 0 });
      },
      op,
    );
    if (!current()) return false;
    if (result.cancelled) {
      patch(key, { asking: undefined, aiOp: undefined });
      return false;
    }
    const answer = parseModel(result.text, () => crypto.randomUUID());
    if (!answer) throw new Error(t('modeler.unreadable'));
    setRequests(tabId, sheetId, (list) => [
      ...list,
      {
        id: op,
        text,
        note: answer.note,
        changes: answer.changes,
        ...(answer.ignored ? { ignored: answer.ignored } : {}),
      },
    ]);
    patch(key, { asking: undefined, aiOp: undefined });
    return true;
  } catch (error) {
    if (current()) patch(key, { asking: undefined, aiOp: undefined, askError: errorText(error) });
    return false;
  }
}

/** Arrête la demande en cours. */
export async function stopModeler(tabId: string, sheetId: string) {
  const key = modelerKey(tabId, sheetId);
  const op = useModeler.getState().runs[key]?.aiOp;
  if (!op) return;
  useModeler.getState().patch(key, { asking: undefined, aiOp: undefined });
  await backend.aiCancel(op).catch(() => undefined);
}

/** Retient ou écarte des changements. */
export const toggleChanges = (tabId: string, sheetId: string, ids: string[], on: boolean) =>
  setRequests(tabId, sheetId, (list) =>
    mapChanges(list, (c) => [ids.includes(c.id) ? { ...c, on } : c]),
  );

/** Retire une demande et ses changements (ceux déjà appliqués restent dans la base). */
export const removeRequest = (tabId: string, sheetId: string, id: string) =>
  setRequests(tabId, sheetId, (list) => list.filter((r) => r.id !== id));

/** Connexion et modèle d'une feuille, si tout est lu. */
function ready(tabId: string, sheetId: string) {
  const schema = sheetOf(tabId, sheetId)?.modeler?.schema;
  const info = sessionOf(tabId)?.info;
  const tables = useModeler.getState().runs[modelerKey(tabId, sheetId)]?.tables;
  const connectionId = (tabById(tabId) as SessionTab | undefined)?.connectionId;
  if (schema === undefined || !info || !tables || !connectionId) return null;
  const requests = requestsOf(tabId, sheetId);
  const model = workingModel(info.provider, schema, tables, requests);
  return { info, connectionId, requests, model, statements: modelScript(model) };
}

/** Script des changements retenus dans une feuille de l'éditeur, à relire ou à garder. */
export function openModelScript(tabId: string, sheetId: string) {
  const state = ready(tabId, sheetId);
  if (!state?.statements.length) return;
  showInSheet(tabId, {
    title: t('modeler.scriptTitle'),
    sql: joinStatements(state.statements, PROVIDER_DIALECTS[state.info.provider]),
  });
}

/** Exécute les instructions l'une après l'autre ; rang et cause du premier échec. */
async function execute(sessionId: string, connectionId: string, statements: string[]) {
  for (const [i, sql] of statements.entries()) {
    const started = Date.now();
    const log = (ok: boolean) =>
      useHistory.getState().add(connectionId, { sql, ms: Date.now() - started, ok });
    try {
      const outcome = await backend.execute(sessionId, sql, 1);
      if (outcome.resultId) void backend.releaseResult(outcome.resultId).catch(() => undefined);
      log(true);
    } catch (error) {
      log(false);
      return { index: i + 1, error };
    }
  }
  return null;
}

/**
 * Applique les changements retenus à la base, script confirmé d'abord. Une seule transaction
 * quand la base le permet ; MySQL, MariaDB et Oracle valident chaque instruction : après un
 * échec, la structure relue dit ce qui est passé, et le reste demeure proposé.
 */
export async function applyModel(tabId: string, sheetId: string) {
  const key = modelerKey(tabId, sheetId);
  const state = ready(tabId, sheetId);
  if (!state?.statements.length || useModeler.getState().runs[key]?.applying) return;
  const { info, connectionId, model, requests, statements } = state;
  const { patch } = useModeler.getState();
  await refreshTransaction(tabId);
  if (sessionOf(tabId)?.transaction) {
    notify.error(t('modeler.apply'), t('modeler.transactionOpen'));
    return;
  }
  const atomic = ATOMIC.includes(info.provider);
  const applied = new Set(
    requests.flatMap((r) =>
      r.changes.filter((c) => model.outcomes[c.id]?.applied).map((c) => c.id),
    ),
  );
  const destructive = requests.some((r) =>
    r.changes.some((c) => applied.has(c.id) && isDestructive(c.operation)),
  );
  const accepted = await new Promise<boolean>((resolve) =>
    confirm({
      title: t('modeler.applyTitle', { name: connectionById(connectionId)?.name ?? '' }),
      message: t(atomic ? 'modeler.applyAtomic' : 'modeler.applySteps', {
        count: statements.length,
      }),
      confirm: t('modeler.apply'),
      danger: destructive,
      script: {
        dialect: PROVIDER_DIALECTS[info.provider],
        statements,
        warnings: destructive ? [t('modeler.applyDestructive')] : undefined,
      },
      onConfirm: () => resolve(true),
      onCancel: () => resolve(false),
    }),
  );
  if (!accepted || !(await allowStatements(tabId, statements))) return;

  patch(key, { applying: true });
  const auto = sessionOf(tabId)?.autoCommit !== false;
  try {
    if (atomic && auto) await backend.setAutoCommit(info.sessionId, false);
    let failure: { index: number; error: unknown } | null;
    try {
      failure = await execute(info.sessionId, connectionId, statements);
      if (atomic) {
        if (failure) await backend.rollback(info.sessionId);
        else await backend.commit(info.sessionId);
      }
    } finally {
      if (atomic && auto) await backend.setAutoCommit(info.sessionId, true);
      await refreshTransaction(tabId);
    }
    if (!failure || !atomic) afterDdl(tabId, info.provider, statements);
    if (!failure) {
      setRequests(tabId, sheetId, (list) =>
        mapChanges(list, (c) => [applied.has(c.id) ? { ...c, done: true } : c]),
      );
      notify.success(t('modeler.applied', { count: applied.size }));
    } else {
      notify.error(
        t(atomic ? 'modeler.failedAtomic' : 'modeler.failedSteps', {
          index: failure.index,
          count: statements.length,
        }),
        failure.error,
      );
    }
    await loadModeler(tabId, sheetId);
    if (failure && !atomic) resume(tabId, sheetId, applied);
  } catch (error) {
    // Validation refusée ou connexion coupée : la structure relue dira ce qu'il en est.
    notify.error(t('modeler.apply'), error);
    await loadModeler(tabId, sheetId);
  } finally {
    patch(key, { applying: false });
  }
}

/** Script arrêté en route : ce qui est passé est marqué, le reste d'une table créée proposé. */
function resume(tabId: string, sheetId: string, applied: Set<string>) {
  const info = sessionOf(tabId)?.info;
  const schema = sheetOf(tabId, sheetId)?.modeler?.schema;
  const tables = useModeler.getState().runs[modelerKey(tabId, sheetId)]?.tables;
  if (!info || schema === undefined || !tables) return;
  const base = modelTables(tables, schema);
  setRequests(tabId, sheetId, (list) =>
    mapChanges(list, (c) => {
      if (!applied.has(c.id) || !(c.done || isDone(info.provider, base, c.operation))) return [c];
      return [
        { ...c, done: true },
        ...leftOver(base, c.operation).map((operation) => ({
          id: crypto.randomUUID(),
          operation,
          reason: t('modeler.leftOver'),
          on: true,
        })),
      ];
    }),
  );
}
