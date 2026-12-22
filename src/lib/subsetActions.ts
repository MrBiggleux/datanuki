// Extraction d'un sous-ensemble cohérent de données (fenêtre `SubsetDialog`, issue #13) :
// structure lue dans le catalogue, recherche des lignes par le moteur, puis écriture dans un
// script SQL ou une autre connexion. Les règles (portée, ordre, remplacements) sont dans
// `lib/subset.ts`, testé.

import { t } from '../i18n';
import { backend } from './backend';
import { querySession } from './checkupActions';
import { refreshSchema } from './ddlActions';
import { safeFileName } from './exportActions';
import {
  buildScope,
  collectRequest,
  fakePlans,
  insertOrder,
  startQuery,
  tableId,
  withoutPrimaryKey,
  writeTables,
  type FakeChoices,
  type Scope,
  type SourceTable,
} from './subset';
import { planAppend, planCreate, targetName, type CopyPlan, type CreatedTable } from './tableCopy';
import type { CopySession } from './tableCopyActions';
import type { DbObject, Provider, Relation, SubsetFound, SubsetWritten } from './types';
import { connectionById } from '../store/connections';
import { useSessions } from '../store/sessions';
import { tabById, useTabs } from '../store/tabs';
import { useUi } from '../store/ui';

/** Table de départ, et la condition de ses lignes (celles choisies dans une grille). */
export interface SubsetOrigin {
  object: Pick<DbObject, 'schema' | 'name'>;
  where?: string;
  rows?: number;
}

export const openSubset = (tabId: string, origin: SubsetOrigin) =>
  useUi.getState().open({ kind: 'subset', tabId, origin });

/** Schémas lus au plus (celui de la table, puis ceux que ses clés étrangères désignent). */
const MAX_SCHEMAS = 8;
/** Tables lues en même temps (chacune sur sa connexion de lecture). */
const PARALLEL = 4;

/** Structure lue, et la session où les lignes le seront. */
export interface SubsetSource {
  sessionId: string;
  /** Session ouverte pour la fenêtre, à fermer avec elle. */
  own: boolean;
  provider: Provider;
  start: string;
  tables: SourceTable[];
  relations: Relation[];
}

async function inParallel<T>(items: T[], work: (item: T) => Promise<void>) {
  let next = 0;
  const worker = async () => {
    for (let i = next++; i < items.length; i = next++) await work(items[i]);
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, items.length) }, worker));
}

/** Index des tables qui n'ont pas encore les leurs ; une table refusée reste sans index. */
async function readIndexes(sessionId: string, tables: SourceTable[]) {
  await inParallel(
    tables.filter((table) => !table.indexes),
    async (table) => {
      const design = await backend
        .tableDesignPart(sessionId, table.schema, table.name, 'indexes')
        .catch(() => null);
      table.indexes = design?.indexes ?? [];
    },
  );
}

/** Lit la structure autour de la table, et ouvre la session des lectures. */
export async function loadSubsetSource(
  tabId: string,
  { object }: SubsetOrigin,
): Promise<SubsetSource> {
  const info = await useSessions.getState().ensure(tabId);
  if (!info) throw new Error(t('copy.noSession'));
  const tables: SourceTable[] = [];
  const relations: Relation[] = [];
  const seen = new Set<string>();
  const pending = [object.schema];
  while (pending.length && seen.size < MAX_SCHEMAS) {
    const schema = pending.shift()!;
    if (seen.has(schema)) continue;
    seen.add(schema);
    try {
      const [columns, keys] = await Promise.all([
        backend.schemaColumns(info.sessionId, schema),
        backend.relations(info.sessionId, schema),
      ]);
      tables.push(...columns.map((c) => ({ schema, name: c.table, columns: c.columns })));
      relations.push(...keys);
      pending.push(...keys.map((k) => k.refSchema));
    } catch (error) {
      // Schéma voisin illisible : ses tables seront signalées « hors de portée ».
      if (schema === object.schema) throw error;
    }
  }
  // Tables sans clé primaire que des clés étrangères atteignent : un index unique peut suffire.
  const start = tableId(object);
  const joined = new Set([
    start,
    ...relations.map((r) => tableId({ schema: r.schema, name: r.table })),
  ]);
  await readIndexes(
    info.sessionId,
    withoutPrimaryKey(tables.filter((table) => joined.has(tableId(table)))),
  );
  // Session à part : une condition refusée n'annule pas la transaction d'une feuille. Une base
  // en mémoire n'existe que dans la session de l'onglet.
  const connectionId = tabById(tabId)?.connectionId ?? null;
  const connection = connectionId ? connectionById(connectionId) : undefined;
  const memory = connection?.file?.trim() === ':memory:';
  const session = await querySession(memory ? null : connectionId, info.sessionId, info.provider);
  if (!session) throw new Error(t('subset.inTransaction'));
  return { ...session, provider: info.provider, start, tables, relations };
}

export const closeSubsetSource = (source: SubsetSource) => {
  if (source.own) void backend.closeSession(source.sessionId).catch(() => undefined);
};

/** Recherche demandée : d'où partir, et jusqu'où. */
export interface SubsetSearch {
  where: string;
  rows: number;
  linked: boolean;
  maxRows: number | null;
  excluded: ReadonlySet<string>;
}

export interface SubsetAnalysis {
  scope: Scope;
  found: SubsetFound;
}

export interface SubsetJob<T> {
  done: Promise<T>;
  cancel: () => void;
}

/** Lance un travail du moteur que l'on peut arrêter. */
function job<T>(
  source: SubsetSource,
  run: (opId: string, progress: (rows: number) => void) => Promise<T>,
  onProgress: (rows: number) => void,
): SubsetJob<T> {
  const opId = `subset-${crypto.randomUUID()}`;
  let rows = 0;
  return {
    done: run(opId, (count) => {
      rows = count;
      onProgress(count);
    }),
    cancel: () => {
      void backend.copyCancel(opId).catch(() => undefined);
      // Rien d'encore lu : la requête elle-même est interrompue sur le serveur.
      if (!rows) void backend.cancel(source.sessionId).catch(() => undefined);
    },
  };
}

/** Cherche les lignes ; rien n'est écrit. */
export function analyzeSubset(
  source: SubsetSource,
  search: SubsetSearch,
  onProgress: (rows: number) => void,
): SubsetJob<SubsetAnalysis> {
  const { provider, tables, relations, start, sessionId } = source;
  const scope = buildScope(provider, tables, relations, start, search);
  return job(
    source,
    async (opId, progress) => {
      if (!scope.tables[0]?.key.length) throw new Error(t('subset.noKey'));
      const query = startQuery(provider, scope.tables[0], search.where, search.rows);
      const request = collectRequest(provider, sessionId, scope, query, search.maxRows);
      const [found] = await Promise.all([
        backend.subsetCollect(request, opId, progress),
        // Colonnes uniques : leurs valeurs inventées le restent.
        readIndexes(sessionId, scope.tables),
      ]);
      return { scope, found };
    },
    onProgress,
  );
}

export const forgetSubset = (found: SubsetFound) =>
  void backend.subsetForget(found.id).catch(() => undefined);

/** Où va l'extraction. */
export type SubsetTarget =
  | { kind: 'file'; path: string; create: boolean; qualified: boolean }
  | { kind: 'connection'; connectionId: string; session: CopySession; schema: string };

export interface SubsetOutcome {
  written: SubsetWritten;
  /** Tables écrites, dans l'ordre de `written.rows`. */
  tables: string[];
  created: string[];
  /** Index, contraintes, clés étrangères et colonnes absents de la cible, par table. */
  dropped: { table: string; names: string[] }[];
}

export const subsetFileName = (origin: SubsetOrigin) =>
  `${safeFileName(origin.object.name.toLowerCase())}-subset.sql`;

/** Écrit ce qui a été trouvé, anonymisé. */
export function writeSubset(
  source: SubsetSource,
  { scope, found }: SubsetAnalysis,
  choices: FakeChoices,
  target: SubsetTarget,
  skipExisting: boolean,
  onProgress: (rows: number) => void,
): SubsetJob<SubsetOutcome> {
  const { provider: from, sessionId } = source;
  return job(
    source,
    async (opId, progress) => {
      const order = insertOrder(scope);
      const kept = order.order.filter((table) => found.rows[scope.tables.indexOf(table)] > 0);
      const to = target.kind === 'file' ? from : target.session.provider;
      const home = scope.tables[0].schema;
      /** Schéma cible d'une table : le même s'il existe là-bas, sinon celui choisi. */
      const schemaOf = (table: SourceTable) => {
        if (target.kind === 'file') return target.qualified ? table.schema : '';
        if (table.schema === home) return target.schema;
        return target.session.schemas.find((s) => s === table.schema) ?? target.schema;
      };
      const existing = new Map<string, string[]>();
      if (target.kind === 'connection')
        for (const schema of new Set(kept.map(schemaOf)))
          existing.set(
            schema,
            (await backend.objects(target.session.sessionId, schema, 'table')).map((o) => o.name),
          );
      const plans = new Map<string, CopyPlan>();
      const created = new Map<string, CreatedTable>();
      const dropped: SubsetOutcome['dropped'] = [];
      for (const table of kept) {
        const schema = schemaOf(table);
        const wanted = targetName(from, to, table.name);
        const there = existing.get(schema)?.find((n) => n.toLowerCase() === wanted.toLowerCase());
        const origin = { name: table.name, query: '', columns: table.columns };
        let plan: CopyPlan;
        if (there !== undefined && target.kind === 'connection') {
          const columns = await backend.columns(target.session.sessionId, schema, there);
          plan = planAppend(origin, { provider: to, schema, name: there }, columns, 'append');
          if (!plan.columns.length) throw new Error(t('copy.noColumn', { table: plan.table }));
        } else if (target.kind === 'file' && !target.create) {
          plan = planAppend(
            origin,
            { provider: to, schema, name: table.name },
            table.columns,
            'append',
          );
        } else {
          const design = await backend.tableDesign(sessionId, table.schema, table.name);
          // Clé étrangère vers une table d'un autre schéma cible : son nom n'y serait pas juste.
          const [near, far] = [true, false].map((same) =>
            design.foreignKeys.filter(
              (k) => same === (schemaOf({ ...table, schema: k.refSchema }) === schema),
            ),
          );
          plan = planCreate(
            from,
            { ...origin, design: { ...design, foreignKeys: near } },
            { provider: to, schema, name: wanted },
            { keys: true, indexes: true, foreignKeys: true },
            created,
          );
          plan.dropped.push(...far.map((k) => k.name));
          if (plan.created) created.set(table.name, plan.created);
        }
        const names = [...plan.leftOut, ...plan.dropped];
        if (names.length) dropped.push({ table: table.name, names });
        plans.set(table.id, plan);
      }
      const tables = writeTables(
        from,
        scope,
        order,
        fakePlans(from, scope, choices, found.detected),
        plans,
      );
      const written = await backend.subsetWrite(
        {
          subset: found.id,
          ...(target.kind === 'file'
            ? { path: target.path }
            : { targetSession: target.session.sessionId }),
          tables,
          skipExisting,
        },
        opId,
        progress,
      );
      if (target.kind === 'connection')
        for (const tab of useTabs.getState().tabs)
          if (
            tab.connectionId === target.connectionId &&
            useSessions.getState().byTab[tab.id]?.info
          )
            for (const schema of existing.keys()) refreshSchema(tab.id, schema, ['table']);
      return { written, tables: kept.map((k) => k.name), created: [...created.keys()], dropped };
    },
    onProgress,
  );
}
