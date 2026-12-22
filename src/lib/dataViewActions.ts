// Actions de la feuille « Données » (`lib/dataView.ts`) : ouverture depuis l'arborescence,
// lecture de la table avec ses filtres et son tri (dans la session de l'onglet, grille
// modifiable), filtres ajoutés depuis une cellule, frise temporelle (requêtes de comptage
// dans une exécution nommée, sans toucher aux résultats de la feuille).

import { mayDropEdits } from './pendingEdits';
import { backend } from './backend';
import {
  bucketFor,
  dataQuery,
  kindOf,
  nextOrder,
  parseDate,
  rangeQuery,
  timelineQuery,
  type Bucket,
  type DataFilter,
  type DataOrder,
  type DataView,
  type ValueKind,
} from './dataView';
import { closeRuns, runStatements } from './actions';
import type { CellValue, ColumnInfo, DbObject } from './types';
import { connectionById } from '../store/connections';
import { resultsOf, useResults } from '../store/results';
import { sessionOf, useSessions } from '../store/sessions';
import { useSettings } from '../store/settings';
import { tabById, useTabs } from '../store/tabs';
import { showInSheet } from './worksheetActions';

/** Colonnes lues par table (le temps de l'onglet). */
const columnsCache = new Map<string, Promise<ColumnInfo[]>>();

export async function tableColumns(tabId: string, object: DbObject): Promise<ColumnInfo[]> {
  const sessionId =
    sessionOf(tabId)?.info?.sessionId ?? (await useSessions.getState().ensure(tabId))?.sessionId;
  if (!sessionId) return [];
  const key = `${sessionId}\n${object.schema}\n${object.name}`;
  let found = columnsCache.get(key);
  if (!found) {
    found = backend.columns(sessionId, object.schema, object.name).catch(() => {
      columnsCache.delete(key);
      return [];
    });
    columnsCache.set(key, found);
  }
  return found;
}

export const kindsOf = (columns: ColumnInfo[]) =>
  new Map<string, ValueKind>(columns.map((c) => [c.name.toLowerCase(), kindOf(c.dataType)]));

const viewOf = (tabId: string, sheetId: string) =>
  tabById(tabId)?.sheets.find((s) => s.id === sheetId)?.data;

/** Ouvre (ou affiche) la feuille « Données » d'une table ou d'une vue, et la lit. */
export async function openDataEditor(tabId: string, object: DbObject) {
  const tab = tabById(tabId);
  if (!tab) return;
  const open = tab.sheets.find(
    (s) => s.data && s.data.object.schema === object.schema && s.data.object.name === object.name,
  );
  if (open) {
    useTabs.getState().activateSheet(tabId, open.id);
    return;
  }
  const sheetId = showInSheet(tabId, {
    title: object.name,
    sql: '',
    data: { object, where: '', filters: [], order: [] },
  });
  if (sheetId) await refreshData(tabId, sheetId);
}

/**
 * Relit la table avec les filtres et le tri de la feuille ; s'il y a des modifications en attente
 * dans la grille, demande avant de les abandonner (`confirmed` : déjà demandé).
 */
export async function refreshData(tabId: string, sheetId: string, confirmed = false) {
  const view = viewOf(tabId, sheetId);
  const tab = tabById(tabId);
  const provider = tab?.connectionId ? connectionById(tab.connectionId)?.provider : undefined;
  if (!view || !provider) return;
  if (!confirmed && !(await mayDropEdits(sheetId, resultsOf(sheetId).runs))) return;
  const kinds = kindsOf(await tableColumns(tabId, view.object));
  const limit = Math.min(useSettings.getState().maxRows, 1000);
  const sql = dataQuery(provider, view, kinds, provider === 'salesforce' ? undefined : limit);
  // Un seul résultat à la fois : la lecture précédente est remplacée.
  closeRuns(sheetId, () => true);
  useTabs.getState().updateSheet(tabId, sheetId, { sql });
  await runStatements(tabId, sheetId, [sql]);
  // Lignes limitées par la requête : « Toutes les lignes » relit sans limite.
  const results = resultsOf(sheetId);
  const run = results.runs.find((r) => r.id === results.activeRun);
  if (run?.sql === sql && run.outcome && run.outcome.rowCount >= limit && provider !== 'salesforce')
    useResults.getState().patchRun(sheetId, run.id, {
      query: dataQuery(provider, view, kinds),
      outcome: { ...run.outcome, truncated: true },
    });
}

/**
 * Change les réglages de la feuille, puis la relit (sauf `refresh` à false). Renoncer à perdre les
 * modifications en attente laisse les réglages comme ils étaient.
 */
export async function updateDataView(
  tabId: string,
  sheetId: string,
  patch: Partial<DataView>,
  refresh = true,
) {
  if (refresh && !(await mayDropEdits(sheetId, resultsOf(sheetId).runs))) return;
  const sheet = tabById(tabId)?.sheets.find((s) => s.id === sheetId);
  if (!sheet?.data) return;
  useTabs.getState().updateSheet(tabId, sheetId, { data: { ...sheet.data, ...patch } });
  if (refresh) await refreshData(tabId, sheetId, true);
}

const newId = () => Math.random().toString(36).slice(2, 10);

/** « Filtrer sur cette valeur » / « Exclure cette valeur » (menu d'une cellule). */
export function addValueFilter(
  tabId: string,
  sheetId: string,
  column: string,
  value: CellValue,
  exclude: boolean,
) {
  const view = viewOf(tabId, sheetId);
  if (!view) return;
  const filter: DataFilter =
    value === null
      ? { id: newId(), column, op: exclude ? 'not-null' : 'null' }
      : { id: newId(), column, op: exclude ? '<>' : '=', value: String(value) };
  void updateDataView(tabId, sheetId, { filters: [...view.filters, filter] });
}

export const newFilter = (column: string): DataFilter => ({
  id: newId(),
  column,
  op: '=',
  value: '',
});

/** Tri par la base (clic sur un en-tête ou menu de la colonne). */
export function sortData(
  tabId: string,
  sheetId: string,
  column: string,
  dir?: DataOrder['dir'] | null,
) {
  const view = viewOf(tabId, sheetId);
  if (view) void updateDataView(tabId, sheetId, { order: nextOrder(view.order, column, dir) });
}

export interface Timeline {
  column: string;
  bucket: Bucket;
  points: { at: Date; count: number }[];
}

const TIMELINE_RUN = 'data-timeline';

/** Frise d'une colonne de date : étendue, pas, puis comptage par période. */
export async function loadTimeline(
  tabId: string,
  view: DataView,
  column: string,
): Promise<Timeline | null> {
  const tab = tabById(tabId);
  const provider = tab?.connectionId ? connectionById(tab.connectionId)?.provider : undefined;
  const info = await useSessions.getState().ensure(tabId);
  if (!provider || !info || provider === 'salesforce') return null;
  const kinds = kindsOf(await tableColumns(tabId, view.object));
  const read = async (sql: string) => {
    const outcome = await backend.execute(info.sessionId, sql, 2000, undefined, TIMELINE_RUN);
    if (outcome.resultId) void backend.releaseResult(outcome.resultId).catch(() => undefined);
    return outcome.firstRows;
  };
  const [range] = await read(rangeQuery(provider, view, kinds, column));
  const min = parseDate(range?.[0]);
  const max = parseDate(range?.[1]);
  if (!min || !max) return { column, bucket: 'day', points: [] };
  const bucket = bucketFor(min, max);
  const rows = await read(timelineQuery(provider, view, kinds, column, bucket));
  const points = rows
    .map((r) => ({ at: parseDate(r[0]), count: Number(r[1]) || 0 }))
    .filter((p): p is { at: Date; count: number } => !!p.at);
  return { column, bucket, points };
}
