// « Aller à la définition » (Ctrl+clic, ou raccourci `definition`, dans l'éditeur) : objet
// désigné par le nom sous le pointeur, cherché parmi les tables et vues de l'auto-complétion
// puis les routines, paquets, séquences… du schéma (gardés en mémoire par session), puis
// ouvert : concepteur d'une table dans une feuille (`openTableDesign`), sinon `openSource`
// (DDL d'une vue, code d'une routine).

import { t } from '../i18n';
import { connectionById } from '../store/connections';
import { useSessions } from '../store/sessions';
import { tabById } from '../store/tabs';
import { notify } from '../store/toasts';
import { treeOf } from '../store/tree';
import { openSource } from './actions';
import { openTableDesign } from './worksheetActions';
import { backend } from './backend';
import { sameName, type Candidate } from './sql/definition';
import { CATEGORIES, type DbObject, type ObjectKind, type SchemaInfo } from './types';

/** Objets cherchés en plus des tables et vues de l'auto-complétion. */
const OTHER_KINDS: ObjectKind[] = [
  'materialized-view',
  'function',
  'procedure',
  'package',
  'sequence',
  'type',
  'synonym',
];

/** Objets autres que les tables et vues, par session et schéma (lus une fois). */
const others = new Map<string, DbObject[]>();
const loading = new Map<string, Promise<DbObject[]>>();
/** Schémas de la base, par session (casse exacte d'un schéma écrit sans délimiteurs). */
const schemaLists = new Map<string, SchemaInfo[]>();

function contextOf(tabId: string) {
  const tab = tabById(tabId);
  const session = useSessions.getState().byTab[tabId];
  const info = session?.info;
  const provider = tab?.connectionId ? connectionById(tab.connectionId)?.provider : undefined;
  if (!tab || !info || !provider) return null;
  return { tab, session, info, provider, schema: tab.schema || info.server.defaultSchema };
}

/** Schéma désigné : celui de la feuille, ou celui écrit, avec sa casse exacte s'il est connu. */
function schemaOf(tabId: string, candidate: Candidate, current: string): string {
  if (!candidate.schema) return current;
  const sessionId = contextOf(tabId)?.info.sessionId ?? '';
  const known = [
    ...(treeOf(tabId).schemas?.items ?? []),
    ...(schemaLists.get(sessionId) ?? []),
  ].find((s) => sameName(candidate.schema!, s.name));
  return known?.name ?? candidate.schema.text;
}

/** Objet connu sans requête : auto-complétion du schéma, autres objets déjà lus. */
function known(tabId: string, candidates: Candidate[]): DbObject | null {
  const context = contextOf(tabId);
  if (!context) return null;
  for (const candidate of candidates) {
    const schema = schemaOf(tabId, candidate, context.schema);
    const table = context.session.completion[schema]?.find(
      (o) => !o.system && sameName(candidate.name, o.table),
    );
    if (table) return { schema, name: table.table, kind: table.kind };
    const other = others
      .get(`${context.info.sessionId}|${schema}`)
      ?.find((o) => sameName(candidate.name, o.name));
    if (other) return other;
  }
  return null;
}

/** Lit (une fois) les objets autres que tables et vues d'un schéma. */
function loadOthers(tabId: string, schema: string): Promise<DbObject[]> {
  const context = contextOf(tabId);
  if (!context) return Promise.resolve([]);
  const key = `${context.info.sessionId}|${schema}`;
  const done = others.get(key);
  if (done) return Promise.resolve(done);
  let pending = loading.get(key);
  if (!pending) {
    const kinds = OTHER_KINDS.filter((k) => CATEGORIES[context.provider].includes(k));
    pending = Promise.all(
      kinds.map((kind) =>
        backend.objects(context.info.sessionId, schema, kind).catch(() => [] as DbObject[]),
      ),
    ).then((lists) => {
      const all = lists.flat();
      others.set(key, all);
      loading.delete(key);
      return all;
    });
    loading.set(key, pending);
  }
  return pending;
}

/**
 * Prépare la recherche (touche Ctrl enfoncée) : objets du schéma de la feuille lus en
 * arrière-plan, pour souligner aussi les routines au survol.
 */
export function prefetchDefinitions(tabId: string) {
  const context = contextOf(tabId);
  if (context) void loadOthers(tabId, context.schema);
}

/** Objet désigné, s'il est déjà connu (soulignement au survol). */
export const knownDefinition = known;

/** Objet désigné : connu, sinon cherché dans les schémas des candidats. */
export async function findDefinition(
  tabId: string,
  candidates: Candidate[],
): Promise<DbObject | null> {
  const context = contextOf(tabId);
  if (!context) return null;
  const found = known(tabId, candidates);
  if (found) return found;
  if (candidates.some((c) => c.schema) && !schemaLists.has(context.info.sessionId))
    schemaLists.set(
      context.info.sessionId,
      await backend.schemas(context.info.sessionId).catch(() => []),
    );
  const sessions = useSessions.getState();
  for (const candidate of candidates) {
    const schema = schemaOf(tabId, candidate, context.schema);
    await sessions.loadCompletion(tabId, schema);
    await loadOthers(tabId, schema);
  }
  return known(tabId, candidates);
}

/** Ouvre la définition de l'objet désigné, ou dit qu'il est introuvable. */
export async function goToDefinition(tabId: string, candidates: Candidate[]) {
  if (candidates.length === 0) return;
  const object = await findDefinition(tabId, candidates);
  // Table : son concepteur dans une feuille (colonnes, clés, index, CHECK) ; le reste : son code.
  if (object?.kind === 'table') openTableDesign(tabId, object.schema, object.name);
  else if (object) await openSource(tabId, object);
  else notify.flash(t('workspace.editor.definitionNotFound', { name: candidates[0].name.text }));
}
