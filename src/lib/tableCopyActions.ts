// Copie de tables ou d'un résultat vers une autre connexion (fenêtre `CopyTablesDialog`,
// issue #16) : structure des tables lue dans l'onglet, plan de chacune (`lib/tableCopy.ts`),
// puis copie par le moteur, l'une après l'autre dans l'ordre de leurs clés étrangères, dans une
// session ouverte pour l'occasion sur la connexion cible (les onglets ouverts n'y perdent rien).

import { t } from '../i18n';
import { backend } from './backend';
import { refreshSchema } from './ddlActions';
import { defaultTable } from './exportActions';
import {
  copyOrder,
  planAppend,
  planCreate,
  resultColumns,
  tableQuery,
  type CopyMode,
  type CopyOptions,
  type CopyPlan,
  type CopySource,
  type CreatedTable,
} from './tableCopy';
import type { ColumnMeta, DbObject, Provider } from './types';
import { useSessions } from '../store/sessions';
import { useTabs } from '../store/tabs';
import { useUi } from '../store/ui';

/** Ce que la fenêtre propose de copier. */
export type CopyOrigin =
  | { kind: 'tables'; schema: string; selected: DbObject[] }
  | { kind: 'result'; name: string; query: string; columns: ColumnMeta[] };

/** Nom proposé pour la table d'un résultat : la seule table de sa requête. */
export const resultName = (query: string) =>
  defaultTable(query)
    .split('.')
    .at(-1)!
    .replace(/["`[\]]/g, '');

/** Session ouverte sur la connexion cible, le temps de la fenêtre. */
export interface CopySession {
  sessionId: string;
  provider: Provider;
  schemas: string[];
  defaultSchema: string;
}

/** Copie demandée : objet d'origine, table cible, et ce qu'on y fait. */
export interface CopyItem {
  key: string;
  object?: DbObject;
  target: string;
  mode: CopyMode;
}

export type CopyState =
  | { status: 'waiting' }
  | { status: 'running'; rows: number }
  | {
      status: 'done';
      rows: number;
      ms: number;
      masked: string[];
      leftOut: string[];
      dropped: string[];
    }
  | { status: 'failed'; error: unknown }
  | { status: 'cancelled' }
  /** Pas lancée : une table précédente a échoué. */
  | { status: 'skipped' };

export interface CopyJob {
  done: Promise<void>;
  cancel: () => void;
}

export const openCopy = (tabId: string, origin: CopyOrigin) =>
  useUi.getState().open({ kind: 'copy-tables', tabId, origin });

export async function openCopySession(connectionId: string): Promise<CopySession> {
  const info = await backend.openSession(connectionId);
  try {
    const schemas = await backend.schemas(info.sessionId);
    return {
      sessionId: info.sessionId,
      provider: info.provider,
      schemas: schemas.filter((s) => !s.isSystem).map((s) => s.name),
      defaultSchema: info.server.defaultSchema,
    };
  } catch (error) {
    void backend.closeSession(info.sessionId).catch(() => undefined);
    throw error;
  }
}

/** Structures lues en même temps (chacune sur sa connexion de lecture). */
const PARALLEL = 4;

/** Structure des objets à copier, dans l'ordre donné. */
async function readSources(
  sessionId: string,
  provider: Provider,
  origin: CopyOrigin,
  items: CopyItem[],
): Promise<(CopySource & { item: CopyItem })[]> {
  if (origin.kind === 'result')
    return items.map((item) => ({
      name: origin.name,
      query: origin.query,
      ...resultColumns(origin.columns),
      item,
    }));
  const sources: (CopySource & { item: CopyItem })[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    for (let i = next++; i < items.length; i = next++) {
      const item = items[i];
      const object = item.object!;
      const [columns, design] = await Promise.all([
        backend.columns(sessionId, object.schema, object.name),
        object.kind === 'table'
          ? backend.tableDesign(sessionId, object.schema, object.name)
          : undefined,
      ]);
      sources[i] = {
        name: object.name,
        query: tableQuery(provider, object, columns),
        columns,
        // Clés étrangères vers un autre schéma : jamais prises pour une table copiée ici.
        design: design && {
          ...design,
          foreignKeys: design.foreignKeys.filter((k) => k.refSchema === object.schema),
        },
        item,
      };
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, items.length) }, worker));
  return sources;
}

export interface PlannedCopy {
  item: CopyItem;
  query: string;
  plan: CopyPlan;
}

/** Plan de chaque copie, dans l'ordre où elles seront faites. */
export async function planCopies(
  tabId: string,
  origin: CopyOrigin,
  items: CopyItem[],
  target: CopySession,
  schema: string,
  options: CopyOptions,
): Promise<PlannedCopy[]> {
  const info = await useSessions.getState().ensure(tabId);
  if (!info) return [];
  const sources = copyOrder(await readSources(info.sessionId, info.provider, origin, items));
  const created = new Map<string, CreatedTable>();
  const planned: PlannedCopy[] = [];
  for (const source of sources) {
    const { item } = source;
    const to = { provider: target.provider, schema, name: item.target.trim() };
    const plan =
      item.mode === 'create'
        ? planCreate(info.provider, source, to, options, created)
        : planAppend(
            source,
            to,
            await backend.columns(target.sessionId, schema, to.name),
            item.mode,
          );
    if (plan.created) created.set(source.name, plan.created);
    planned.push({ item, query: source.query, plan });
  }
  return planned;
}

/** Copie tout ; chaque changement d'état est donné à `update`. S'arrête au premier échec. */
export function runCopies(
  tabId: string,
  connectionId: string,
  origin: CopyOrigin,
  items: CopyItem[],
  target: CopySession,
  schema: string,
  options: CopyOptions,
  update: (key: string, state: CopyState) => void,
): CopyJob {
  let cancelled = false;
  let current: { opId: string; source: string; rows: number } | null = null;

  const one = async (sourceSession: string, { item, query, plan }: PlannedCopy) => {
    if (!plan.columns.length) throw new Error(t('copy.noColumn', { table: plan.table }));
    const opId = `copy-${crypto.randomUUID()}`;
    const running = { opId, source: sourceSession, rows: 0 };
    current = running;
    const started = performance.now();
    update(item.key, { status: 'running', rows: 0 });
    const { prepare, finish, undo, table, columns, identity, emptyFirst } = plan;
    const result = await backend.copyTable(
      {
        sourceSession,
        targetSession: target.sessionId,
        query,
        table,
        columns,
        identity,
        emptyFirst,
        prepare,
        finish,
        undo,
      },
      opId,
      (rows) => {
        running.rows = rows;
        if (current === running) update(item.key, { status: 'running', rows });
      },
    );
    current = null;
    update(item.key, {
      status: 'done',
      rows: result.rows,
      ms: performance.now() - started,
      masked: result.masked,
      leftOut: plan.leftOut,
      dropped: plan.dropped,
    });
  };

  const run = async () => {
    for (const item of items) update(item.key, { status: 'waiting' });
    const left = new Set(items.map((i) => i.key));
    let at: string | undefined = items[0]?.key;
    try {
      const planned = await planCopies(tabId, origin, items, target, schema, options);
      const info = await useSessions.getState().ensure(tabId);
      if (!info) throw new Error(t('copy.noSession'));
      for (const copy of planned) {
        at = copy.item.key;
        if (cancelled) break;
        await one(info.sessionId, copy);
        left.delete(at);
      }
    } catch (error) {
      if (!cancelled && at) {
        update(at, { status: 'failed', error });
        left.delete(at);
      }
    } finally {
      current = null;
    }
    for (const key of left) update(key, { status: cancelled ? 'cancelled' : 'skipped' });
    // Onglets ouverts sur la connexion cible : ils voient les tables créées.
    for (const tab of useTabs.getState().tabs)
      if (tab.connectionId === connectionId && useSessions.getState().byTab[tab.id]?.info)
        refreshSchema(tab.id, schema, ['table']);
  };

  return {
    done: run(),
    cancel: () => {
      cancelled = true;
      if (!current) return;
      void backend.copyCancel(current.opId).catch(() => undefined);
      // Requête encore sans première ligne (tri, agrégat) : interrompue sur le serveur.
      if (!current.rows) void backend.cancel(current.source).catch(() => undefined);
    },
  };
}
