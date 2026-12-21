// Comparaison de schémas : une session dédiée par côté (les onglets de connexion ne sont pas
// touchés), instantanés lus en parallèle par le moteur, différences calculées ici, puis
// données des tables communes, une table à la fois. Tout est annulable.

import { currentLocale, t } from '../i18n';
import { connectionById, useConnections } from '../store/connections';
import {
  compareState,
  dataAvailable,
  useCompare,
  EMPTY_COMPARE,
  type SideState,
} from '../store/compare';
import { tabById, useTabs, type CompareSettings, type CompareSetup } from '../store/tabs';
import { errorText, notify, record } from '../store/toasts';
import { askPassword } from '../store/ui';
import { backend } from './backend';
import { dataPlan, type DataPlan } from './compare/data';
import { diffSchemas, type CompareOptions, type ObjectDiff } from './compare/diff';
import { compareReport, compareReportHtml } from './compare/report';
import { matchRows } from './compare/rows';
import { referencePlan, referenceRows } from './referenceData';
import { readAllRows } from './schemaFileActions';
import { folderData, folderName, limitSnapshot, readSchemaFolder } from './schemaFiles';
import { PROVIDER_DIALECTS } from './sql/dialect';
import {
  isFileProvider,
  type ColumnMeta,
  type DataDiff,
  type Row,
  type SnapshotTable,
} from './types';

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
  const changed = setup[side].connectionId !== connectionId || !!setup[side].folder;
  useTabs.getState().updateCompare(tabId, {
    [side]: { connectionId, schema: changed ? undefined : schema },
  });
  useCompare.getState().patchSide(tabId, side, { snapshot: undefined });
  useCompare.getState().patch(tabId, { diff: undefined, data: {}, phase: 'idle' });
  if (changed && connectionId) void connectSide(tabId, side);
}

/**
 * Un côté devient un dossier de schéma exporté (choisi dans le sélecteur du système) : sa
 * session éventuelle est fermée, le dossier est relu à chaque comparaison.
 */
export async function chooseFolder(tabId: string, side: Side) {
  const folder = await backend.pickDirectory(t('compare.folder.pick'));
  if (!folder || !setupOf(tabId)) return;
  const state = compareState(tabId)[side];
  useTabs.getState().updateCompare(tabId, { [side]: { connectionId: null, folder } });
  useCompare.getState().patchSide(tabId, side, {
    connectionId: undefined,
    session: undefined,
    schemas: undefined,
    snapshot: undefined,
    error: undefined,
    connecting: false,
  });
  useCompare.getState().patch(tabId, { diff: undefined, data: {}, phase: 'idle' });
  await closeSide(state);
}

/** Côté choisi : une connexion ou un dossier. */
export const sideChosen = (side: { connectionId: string | null; folder?: string }) =>
  !!side.connectionId || !!side.folder;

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
  if (!setup || !sideChosen(setup.a) || !sideChosen(setup.b)) return;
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
  const connect = (side: Side) => !!setup[side].folder || connectSide(tabId, side);
  if (!(await connect('a')) || !(await connect('b'))) {
    store.patch(tabId, { phase: 'idle' });
    return;
  }
  const options = { design: setup.settings.design, programmable: setup.settings.programmable };
  const read = async (side: Side) => {
    const folder = setupOf(tabId)?.[side].folder;
    if (folder) {
      // Dossier : relu par le moteur, réduit à ce que la base d'en face lit.
      useCompare.getState().patchSide(tabId, side, { step: 'tables' });
      const content = await backend.readSchemaFolder(folder);
      const snapshot = limitSnapshot(
        readSchemaFolder(content.manifest, content.files, folder),
        options,
      );
      const reference = folderData(content.manifest, content.files);
      useCompare.getState().patchSide(tabId, side, { snapshot, reference, step: undefined });
      return;
    }
    useCompare.getState().patchSide(tabId, side, { reference: undefined });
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
    // Données : entre deux bases, ou avec les données de référence d'un dossier.
    if (setup.settings.data && dataAvailable(compareState(tabId))) await runData(tabId);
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
 * Différences des données d'une table quand un côté au moins est un dossier : lignes du
 * fichier, lignes de la base lues dans la session du côté (au plus `MAX_REFERENCE_ROWS`,
 * jamais masquées : un fichier n'en contient pas), rapprochées comme par le moteur.
 */
async function folderDiff(
  tabId: string,
  sides: [{ table: SnapshotTable }, { table: SnapshotTable }],
  plan: DataPlan,
  ignoreCase: boolean,
): Promise<DataDiff> {
  const started = performance.now();
  const read = async (
    s: Side,
    table: SnapshotTable,
    names: string[],
    sql: string,
  ): Promise<{ columns: Pick<ColumnMeta, 'kind'>[]; rows: Row[] }> => {
    const state = compareState(tabId)[s];
    const data = state.reference?.[table.name];
    if (state.reference) {
      const read = data && referenceRows(data, names, ignoreCase);
      if (!read) throw { code: 'schemaFolder', subject: data?.path ?? table.name };
      return { columns: read.kinds.map((kind) => ({ kind })), rows: read.rows };
    }
    if (!state.session) throw { code: 'cancelled' };
    const rows = await readAllRows(state.session.sessionId, sql);
    if (rows.truncated) throw { code: 'referenceTooMany', subject: table.name };
    if (rows.columns.some((c) => c.masked)) throw { code: 'referenceMasked', subject: table.name };
    return rows;
  };
  const [a, b] = await Promise.all([
    read('a', sides[0].table, plan.columns, plan.sqlA),
    read('b', sides[1].table, plan.columnsB, plan.sqlB),
  ]);
  return {
    ...matchRows(a.columns, a.rows, b.columns, b.rows, plan.keyColumns, MAX_DIFFERENCES),
    elapsed: Math.round(performance.now() - started),
  };
}

/**
 * Données des tables communes (toutes, ou `keys`), une table à la fois : lignes lues en flux
 * des deux côtés par le moteur et rapprochées par leur clé.
 */
export async function runData(tabId: string, keys?: string[]) {
  const setup = setupOf(tabId);
  const state = compareState(tabId);
  if (!setup || !state.diff || !dataAvailable(state)) return;
  const store = useCompare.getState();
  const tables = dataTables(state.diff.objects).filter((o) => !keys || keys.includes(o.key));
  store.patch(tabId, { phase: 'data' });
  for (const o of tables) store.patchData(tabId, o.key, { status: 'pending', diff: undefined });
  for (const o of tables) {
    const current = compareState(tabId);
    if (current.phase !== 'data') return;
    // Un dossier d'un côté au moins : lignes du fichier de données, rapprochées ici.
    const folders = !!current.a.reference || !!current.b.reference;
    const side = (s: Side, table: SnapshotTable) => {
      const reference = current[s].reference;
      return {
        provider: current[s].snapshot!.provider,
        schema: current[s].snapshot!.schema,
        table,
        ...(reference ? { folder: { data: reference[table.name] } } : {}),
      };
    };
    const sides: [ReturnType<typeof side>, ReturnType<typeof side>] = [
      side('a', o.a as SnapshotTable),
      side('b', o.b as SnapshotTable),
    ];
    const plan = folders
      ? referencePlan(sides, setup.settings.ignoreCase)
      : dataPlan(sides, setup.settings.ignoreCase);
    if (!plan) {
      store.patchData(tabId, o.key, { status: 'skipped' });
      continue;
    }
    const op = uid();
    store.patch(tabId, { ops: [...compareState(tabId).ops, op] });
    store.patchData(tabId, o.key, { status: 'running', plan, error: undefined });
    try {
      if (folders) {
        const diff = await folderDiff(tabId, sides, plan, setup.settings.ignoreCase);
        store.patchData(tabId, o.key, { status: 'done', diff });
        continue;
      }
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
  if (connectionId) {
    useTabs.getState().addSheet(useTabs.getState().open(connectionId), { title, sql });
    return;
  }
  // B est un dossier : le script s'ouvre dans l'onglet « Fichiers », dans le dialecte de A.
  const provider = (compareState(tabId).b.snapshot ?? compareState(tabId).a.snapshot)?.provider;
  useTabs.getState().addSheet(useTabs.getState().openFilesTab(), {
    title,
    sql,
    ...(provider ? { dialect: PROVIDER_DIALECTS[provider] } : {}),
  });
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

/** Rapport des différences (Markdown ou HTML), enregistré dans un fichier choisi. */
export async function saveReport(tabId: string, format: 'md' | 'html' = 'md') {
  const setup = setupOf(tabId);
  const state = compareState(tabId);
  if (!setup || !state.diff) return;
  const labels = { a: sideLabel(setup.a, state.a), b: sideLabel(setup.b, state.b) };
  const options = {
    date: new Date().toLocaleString(currentLocale()),
    data: state.data,
    lang: currentLocale(),
  };
  const text =
    format === 'html'
      ? compareReportHtml(state.diff, labels, t, options)
      : compareReport(state.diff, labels, t, options);
  const path = await backend.pickSavePath(
    t('compare.report.save'),
    `${t('compare.report.fileName')}.${format}`,
    format,
  );
  if (!path) return;
  try {
    const info = await backend.writeSqlFile(path, text, 'utf-8');
    notify.success(t('compare.report.saved'), info.path);
  } catch (error) {
    notify.error(t('compare.report.save'), error);
  }
}

/** Nom d'un côté dans le rapport : connexion et schéma, ou dossier. */
export function sideLabel(side: CompareSetup['a'], state: SideState) {
  if (side.folder) return `${folderName(side.folder)} · ${state.snapshot?.schema ?? ''}`;
  const name = (side.connectionId && connectionById(side.connectionId)?.name) || '?';
  return `${name} · ${state.snapshot?.schema ?? side.schema ?? ''}`;
}

/** Nouvel onglet de comparaison ; A : la connexion (et le schéma) donnés, s'il y en a. */
export function openCompare(connectionId?: string | null, schema?: string) {
  useTabs.getState().openCompareTab(connectionId ? { connectionId, schema } : undefined, undefined);
}
