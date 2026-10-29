// Comparaison de schémas : une session dédiée par côté (les onglets de connexion ne sont pas
// touchés), instantanés lus en parallèle par le moteur, différences calculées ici, puis
// données des tables communes, une table à la fois. Tout est annulable.

import { t } from '../i18n';
import { connectionById, useConnections } from '../store/connections';
import { compareState, useCompare, EMPTY_COMPARE, type SideState } from '../store/compare';
import { tabById, useTabs, type CompareSettings, type CompareSetup } from '../store/tabs';
import { errorText, notify, record } from '../store/toasts';
import { askPassword } from '../store/ui';
import { backend } from './backend';
import { dataPlan } from './compare/data';
import { diffSchemas, type CompareOptions, type ObjectDiff } from './compare/diff';
import { isFileProvider, type SnapshotTable } from './types';

type Side = 'a' | 'b';

/** Différences gardées par table (les compteurs, eux, comptent tout). */
export const MAX_DIFFERENCES = 1000;

const uid = () => `cmp${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const isCancelled = (error: unknown) => (error as { code?: string })?.code === 'cancelled';

export const compareOptions = (settings: CompareSettings): CompareOptions => ({
  ignoreCase: settings.ignoreCase,
  ignoreWhitespace: settings.ignoreWhitespace,
  comments: settings.comments,
  columnOrder: settings.columnOrder,
});

const setupOf = (tabId: string): CompareSetup | undefined => tabById(tabId)?.compare;

async function closeSide(state: SideState) {
  if (state.session) await backend.closeSession(state.session.sessionId).catch(() => undefined);
}

/**
 * Session du côté choisi, ouverte au besoin (mot de passe demandé s'il n'est pas au
 * trousseau), et ses schémas ; le schéma par défaut du serveur est retenu s'il n'y en a pas.
 */
export async function connectSide(tabId: string, side: Side): Promise<boolean> {
  const setup = setupOf(tabId);
  const connectionId = setup?.[side].connectionId;
  const connection = connectionId ? connectionById(connectionId) : undefined;
  if (!setup || !connection) return false;
  const store = useCompare.getState();
  const current = compareState(tabId)[side];
  if (current.connectionId === connection.id && current.session && current.schemas) return true;
  if (current.connecting) return false;
  await closeSide(current);
  let password: string | undefined;
  if (!isFileProvider(connection.provider) && !connection.integrated && !connection.hasPassword) {
    const answer = await askPassword(connection);
    if (!answer) return false;
    if (answer.remember) await useConnections.getState().save(connection, answer.password);
    else password = answer.password;
  }
  store.patchSide(tabId, side, {
    connectionId: connection.id,
    session: undefined,
    schemas: undefined,
    snapshot: undefined,
    connecting: true,
    error: undefined,
  });
  try {
    const session = await backend.openSession(connection.id, password);
    const schemas = await backend.schemas(session.sessionId);
    store.patchSide(tabId, side, { session, schemas, connecting: false });
    useConnections.getState().touch(connection.id);
    const chosen = setupOf(tabId)?.[side];
    if (chosen && !schemas.some((s) => s.name === chosen.schema))
      useTabs.getState().updateCompare(tabId, {
        [side]: { ...chosen, schema: session.server.defaultSchema },
      });
    return true;
  } catch (error) {
    store.patchSide(tabId, side, { connecting: false, error });
    record(
      'error',
      t('workspace.status.failed', { name: connection.name }),
      errorText(error),
      error,
      {
        connectionId: connection.id,
      },
    );
    return false;
  }
}

/** Change la connexion ou le schéma d'un côté ; une autre connexion ouvre sa session. */
export function chooseSide(
  tabId: string,
  side: Side,
  connectionId: string | null,
  schema?: string,
) {
  const setup = setupOf(tabId);
  if (!setup) return;
  const changed = setup[side].connectionId !== connectionId;
  useTabs.getState().updateCompare(tabId, {
    [side]: { connectionId, schema: changed ? undefined : schema },
  });
  useCompare.getState().patchSide(tabId, side, { snapshot: undefined });
  useCompare.getState().patch(tabId, { diff: undefined, data: {}, phase: 'idle' });
  if (changed && connectionId) void connectSide(tabId, side);
}

/** Recalcule les différences à partir des instantanés déjà lus (réglages, inversion). */
export function recompute(tabId: string) {
  const setup = setupOf(tabId);
  const state = compareState(tabId);
  if (!setup || !state.a.snapshot || !state.b.snapshot) return;
  const diff = diffSchemas(state.a.snapshot, state.b.snapshot, compareOptions(setup.settings));
  const selected = diff.objects.some((o) => o.key === state.selected)
    ? state.selected
    : diff.objects.find((o) => o.status !== 'same')?.key;
  useCompare.getState().patch(tabId, { diff, selected });
}

/** Réglages modifiés : relecture nécessaire (index, routines…) ou simple nouveau calcul. */
export function changeSettings(tabId: string, patch: Partial<CompareSettings>) {
  const setup = setupOf(tabId);
  if (!setup) return;
  useTabs.getState().updateCompare(tabId, { settings: { ...setup.settings, ...patch } });
  if ('design' in patch || 'programmable' in patch) {
    useCompare.getState().patchSide(tabId, 'a', { snapshot: undefined });
    useCompare.getState().patchSide(tabId, 'b', { snapshot: undefined });
    useCompare.getState().patch(tabId, { diff: undefined, data: {}, phase: 'idle' });
  } else recompute(tabId);
}

/** Inverse A et B : la référence devient la base comparée, sans rien relire. */
export function swapSides(tabId: string) {
  const setup = setupOf(tabId);
  if (!setup) return;
  useTabs.getState().updateCompare(tabId, { a: setup.b, b: setup.a });
  const state = compareState(tabId);
  useCompare.getState().patch(tabId, { a: state.b, b: state.a, data: {}, excluded: [] });
  recompute(tabId);
}

/** Tables présentes des deux côtés : celles dont les données se comparent. */
export const dataTables = (objects: ObjectDiff[]) =>
  objects.filter((o) => o.kind === 'table' && o.a && o.b);

/** Lit les deux schémas (en parallèle), compare, puis les données si elles sont demandées. */
export async function runCompare(tabId: string) {
  const setup = setupOf(tabId);
  if (!setup?.a.connectionId || !setup.b.connectionId) return;
  const store = useCompare.getState();
  store.patch(tabId, {
    phase: 'reading',
    error: undefined,
    diff: undefined,
    data: {},
    excluded: [],
    elapsed: undefined,
  });
  const started = performance.now();
  // L'un après l'autre : deux demandes de mot de passe ne s'affichent pas en même temps.
  if (!(await connectSide(tabId, 'a')) || !(await connectSide(tabId, 'b'))) {
    store.patch(tabId, { phase: 'idle' });
    return;
  }
  const options = { design: setup.settings.design, programmable: setup.settings.programmable };
  const read = async (side: Side) => {
    const state = compareState(tabId)[side];
    const schema = setupOf(tabId)?.[side].schema ?? state.session!.server.defaultSchema;
    const op = uid();
    useCompare.getState().patch(tabId, { ops: [...compareState(tabId).ops, op] });
    try {
      const snapshot = await backend.compareSnapshot(
        state.session!.sessionId,
        schema,
        options,
        op,
        (step) => useCompare.getState().patchSide(tabId, side, { step }),
      );
      useCompare.getState().patchSide(tabId, side, { snapshot, step: undefined });
    } finally {
      useCompare.getState().patch(tabId, { ops: compareState(tabId).ops.filter((o) => o !== op) });
    }
  };
  try {
    await Promise.all([read('a'), read('b')]);
    recompute(tabId);
    store.patch(tabId, { elapsed: Math.round(performance.now() - started) });
    if (setup.settings.data) await runData(tabId);
    else store.patch(tabId, { phase: 'done' });
  } catch (error) {
    store.patchSide(tabId, 'a', { step: undefined });
    store.patchSide(tabId, 'b', { step: undefined });
    if (isCancelled(error)) store.patch(tabId, { phase: 'cancelled' });
    else {
      store.patch(tabId, { phase: 'error', error });
      notify.error(t('compare.failed'), error);
    }
  }
}

/**
 * Données des tables communes (toutes, ou `keys`), une table à la fois : lignes lues en flux
 * des deux côtés par le moteur et rapprochées par leur clé.
 */
export async function runData(tabId: string, keys?: string[]) {
  const setup = setupOf(tabId);
  const state = compareState(tabId);
  if (!setup || !state.diff || !state.a.session || !state.b.session) return;
  const store = useCompare.getState();
  const tables = dataTables(state.diff.objects).filter((o) => !keys || keys.includes(o.key));
  store.patch(tabId, { phase: 'data' });
  for (const o of tables) store.patchData(tabId, o.key, { status: 'pending', diff: undefined });
  for (const o of tables) {
    const current = compareState(tabId);
    if (current.phase !== 'data') return;
    const plan = dataPlan(
      [
        {
          provider: current.a.snapshot!.provider,
          schema: current.a.snapshot!.schema,
          table: o.a as SnapshotTable,
        },
        {
          provider: current.b.snapshot!.provider,
          schema: current.b.snapshot!.schema,
          table: o.b as SnapshotTable,
        },
      ],
      setup.settings.ignoreCase,
    );
    if (!plan) {
      store.patchData(tabId, o.key, { status: 'skipped' });
      continue;
    }
    const op = uid();
    store.patch(tabId, { ops: [...compareState(tabId).ops, op] });
    store.patchData(tabId, o.key, { status: 'running', plan, error: undefined });
    try {
      const diff = await backend.compareData(
        {
          sessionA: current.a.session!.sessionId,
          sqlA: plan.sqlA,
          sessionB: current.b.session!.sessionId,
          sqlB: plan.sqlB,
          keyColumns: plan.keyColumns,
          maxDifferences: MAX_DIFFERENCES,
        },
        op,
        (progress) => useCompare.getState().patchData(tabId, o.key, { progress }),
      );
      store.patchData(tabId, o.key, { status: 'done', diff, progress: undefined });
    } catch (error) {
      if (isCancelled(error)) {
        store.patchData(tabId, o.key, { status: 'pending', progress: undefined });
        store.patch(tabId, { phase: 'cancelled' });
        return;
      }
      store.patchData(tabId, o.key, { status: 'error', error, progress: undefined });
    } finally {
      store.patch(tabId, { ops: compareState(tabId).ops.filter((x) => x !== op) });
    }
  }
  store.patch(tabId, { phase: 'done' });
}

/** Arrête la lecture en cours (requêtes annulées des deux côtés). */
export async function cancelCompare(tabId: string) {
  const state = compareState(tabId);
  useCompare.getState().patch(tabId, { phase: state.diff ? 'cancelled' : 'idle' });
  await Promise.all([
    ...state.ops.map((op) => backend.compareCancel(op).catch(() => undefined)),
    ...[state.a.session, state.b.session].map(
      (s) => s && backend.cancel(s.sessionId).catch(() => undefined),
    ),
  ]);
}

/** Onglet fermé : sessions fermées, état oublié. */
export async function closeCompare(tabId: string) {
  const state = compareState(tabId);
  if (state === EMPTY_COMPARE) return;
  useCompare.getState().forget(tabId);
  await Promise.all([closeSide(state.a), closeSide(state.b)]);
}

/** Script à relire dans une nouvelle feuille de la connexion B (jamais exécuté d'office). */
export function scriptToSheet(tabId: string, sql: string, title: string) {
  const connectionId = setupOf(tabId)?.b.connectionId;
  if (!connectionId) return;
  const target = useTabs.getState().open(connectionId);
  useTabs.getState().addSheet(target, { title, sql });
}

/** Script enregistré dans un fichier .sql. */
export async function saveScript(sql: string, name: string) {
  const safe = name.replace(/[\\/:*?"<>|#]+/g, '_').trim() || 'synchronisation';
  const path = await backend.pickSavePath(t('compare.script.save'), `${safe}.sql`, 'sql');
  if (!path) return;
  try {
    const info = await backend.writeSqlFile(path, sql, 'utf-8');
    notify.success(t('compare.script.saved'), info.path);
  } catch (error) {
    notify.error(t('compare.script.save'), error);
  }
}

/** Nouvel onglet de comparaison ; A : la connexion (et le schéma) donnés, s'il y en a. */
export function openCompare(connectionId?: string | null, schema?: string) {
  useTabs.getState().openCompareTab(connectionId ? { connectionId, schema } : undefined, undefined);
}
