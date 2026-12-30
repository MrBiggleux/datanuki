// Aides IA de Datanuki : contexte d'une demande (base, schéma, structure des tables utiles),
// explications d'une erreur, d'une requête ou d'un plan, pistes d'optimisation. Les réponses
// vont au panneau « Assistant IA » de la feuille ; rien n'est exécuté sans l'utilisateur.
// Modèles Entity Framework et diagrammes : objets choisis d'après une description, relecture
// d'un modèle, changements d'une mise à jour expliqués.

import { t } from '../i18n';
import { connectionById } from '../store/connections';
import {
  chatThread,
  currentThread,
  showThread,
  useAiAnswers,
  useAiSampleChoice,
  useAssistantView,
  type AiAnswer,
  type AnswerTask,
} from '../store/aiAnswers';
import { aiOptions, aiReady, openAiSettings, streamAi, useAssist } from '../store/assist';
import { useLayout } from '../store/layout';
import { resultsOf, type Run } from '../store/results';
import { sheetTitle, useSessions } from '../store/sessions';
import { useSettings } from '../store/settings';
import { tabById, useTabs } from '../store/tabs';
import { errorText, notify, record } from '../store/toasts';
import {
  focusTables,
  planText,
  schemaBudget,
  schemaText,
  withRelated,
  type SchemaParts,
} from './aiContext';
import { forgetSchemaIndex, schemaIndex } from './schemaIndex';
import { forgetEnumSources } from './enumLabelActions';
import { SAMPLE_TABLES, sampleStatement, sampleText, samplesWanted } from './aiSamples';
import { backend } from './backend';
import { writeTarget } from './aiInsert';
import { editorOf, statementsToRun } from './editors';
import { PROVIDER_DIALECTS } from './sql/dialect';
import { parseModelChanges, type ProposedChange } from '@bestiaire/ef';
import { parseComments, type CommentProposal } from './aiComments';
import type { DocumentedObject } from './ddl/documentation';
import {
  parsePick,
  qualifiedParts,
  routinesText,
  type PickCandidate,
  type PickResult,
} from './aiModel';
import type {
  AiPickTarget,
  AiSqlRequest,
  AiSqlTask,
  AiText,
  DbObject,
  Provider,
  SavedConnection,
  TableDesign,
} from './types';

/** Structure relue à la prochaine demande (commentaires ou tables changés). */
export const forgetStructures = () => {
  forgetSchemaIndex();
  forgetEnumSources();
};

/** Structure d'un schéma pour l'IA : son index, lu en arrière-plan (`lib/schemaIndex.ts`). */
async function structure(tabId: string, sessionId: string, schema: string): Promise<SchemaParts> {
  const parts = await schemaIndex(sessionId, schema);
  if (parts.kinds) return parts;
  // Nature des objets (vue…) : connue de l'auto-complétion, si elle est chargée.
  const completion = useSessions.getState().byTab[tabId]?.completion[schema] ?? [];
  return { ...parts, kinds: Object.fromEntries(completion.map((c) => [c.table, c.kind])) };
}

/** Base et version pour la consigne (« PostgreSQL 17.2 »). */
export function databaseLabel(provider: Provider, version: string) {
  const name = t(`common.providers.${provider}`);
  const text = version.trim().toLowerCase().includes(name.toLowerCase().split(' ')[0])
    ? version.trim()
    : `${name} ${version.trim()}`;
  return text.slice(0, 160);
}

/** Exécution nommée des lectures d'échantillon (annulée seule, sans bloquer la feuille). */
const SAMPLE_RUN = 'ai-samples';
/** Attente au-delà de laquelle la lecture d'une table est abandonnée (vue lente…). */
const SAMPLE_WAIT = 4000;

/**
 * Échantillon des tables utiles (`lib/aiSamples.ts`), lu dans la session de l'onglet : une
 * table après l'autre, abandonnée si elle tarde ou échoue (droits…). Un texte par table lue.
 */
async function readSamples(
  sessionId: string,
  provider: Provider,
  schema: string,
  tables: string[],
): Promise<string[]> {
  const rows = useSettings.getState().aiSampleRows;
  const out: string[] = [];
  for (const table of tables.slice(0, SAMPLE_TABLES)) {
    const sql = sampleStatement(provider, schema, table, rows);
    if (!sql) continue;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), SAMPLE_WAIT);
    });
    const outcome = await Promise.race([
      backend.execute(sessionId, sql, rows, undefined, SAMPLE_RUN).catch(() => null),
      late,
    ]).finally(() => clearTimeout(timer));
    if (!outcome) {
      void backend.cancel(sessionId, SAMPLE_RUN).catch(() => undefined);
      continue;
    }
    if (outcome.resultId) void backend.releaseResult(outcome.resultId).catch(() => undefined);
    const text = sampleText(table, outcome.columns, outcome.firstRows.slice(0, rows));
    if (text) out.push(text);
  }
  return out;
}

/** Échantillon voulu pour les demandes de la feuille : réglage, puis choix de la feuille. */
export const samplesFor = (sheetId: string) =>
  samplesWanted(
    useSettings.getState().aiSamples,
    useAiSampleChoice.getState().bySheet[sheetId],
    useAssist.getState().policy.noData,
  );

/** Contexte d'une demande ; `sampled` : tables dont un échantillon est joint. */
type SqlContext = Pick<AiSqlRequest, 'database' | 'schema' | 'tables' | 'samples'> & {
  sampled: number;
};

/**
 * Contexte d'une demande : base, schéma courant et structure des tables (celles du SQL et de
 * la consigne d'abord ; leurs index aussi pour une optimisation), et sur demande un
 * échantillon de leurs lignes. `null` sans session.
 */
async function sqlContext(
  tabId: string,
  sql: string,
  instruction: string,
  withIndexes: boolean,
  withSamples = false,
): Promise<SqlContext | null> {
  const tab = tabById(tabId);
  const connection = tab?.connectionId ? connectionById(tab.connectionId) : undefined;
  const info = await useSessions.getState().ensure(tabId);
  if (!tab || !connection || !info) return null;
  const schema = tab.schema || info.server.defaultSchema;
  const parts = await structure(tabId, info.sessionId, schema).catch((error: unknown) => {
    // Demande envoyée quand même, mais l'IA devinera la structure : dit pourquoi.
    record('error', t('assist.structureFailed', { schema }), errorText(error), error, {
      connectionId: connection.id,
    });
    return { tables: [], relations: [] } as SchemaParts;
  });
  // Schéma sans table (compte applicatif dont les objets sont dans un autre schéma…).
  if (parts.tables.length === 0) notify.flash(t('assist.noStructure', { schema }));
  // Tables citées, puis celles qui leur sont liées par une clé étrangère (jointures).
  const focus = withRelated(
    focusTables(
      parts.tables.map((tb) => tb.table),
      sql,
      instruction,
    ),
    parts.relations,
  );
  // Index des tables utiles, pour une optimisation seulement : pris dans l'index du schéma,
  // lus ici s'il n'a pas pu les lire.
  let designs: Record<string, TableDesign> | undefined;
  if (withIndexes && parts.designs) {
    const all = parts.designs;
    designs = Object.fromEntries(
      focus.filter((table) => all[table]).map((table) => [table, all[table]]),
    );
  } else if (withIndexes) {
    designs = {};
    const read = designs;
    await Promise.all(
      focus.slice(0, 8).map((table) =>
        backend
          .tableDesign(info.sessionId, schema, table)
          .then((design) => (read[table] = design))
          .catch(() => undefined),
      ),
    );
  }
  const soql = connection.provider === 'salesforce';
  const context = { ...parts, designs, soql };
  const local = useSettings.getState().aiProvider === 'local';
  // Échantillon : seulement des tables citées (ou liées), jamais tout le schéma.
  const samples = withSamples
    ? await readSamples(info.sessionId, connection.provider, soql ? '' : schema, focus)
    : [];
  if (withSamples && !samples.length) notify.flash(t('assist.samples.none'));
  return {
    database: databaseLabel(connection.provider, info.server.version),
    // Salesforce : un seul « schéma » qui n'en est pas un ; les objets se nomment seuls.
    schema: soql ? '' : schema,
    tables: schemaText(context, focus, schemaBudget(local)),
    ...(samples.length ? { samples: samples.join('\n\n') } : {}),
    sampled: samples.length,
  };
}

/** Contexte sans le décompte réservé à l'interface : ce qui part au moteur. */
const forEngine = ({ sampled: _, ...context }: SqlContext) => context;

/**
 * Contexte d'une demande sans instruction SQL (diagnostic guidé) : base, schéma courant et
 * structure des tables, celles citées par `instruction` d'abord, avec leurs index ; jamais
 * d'échantillon. `null` sans session.
 */
export async function requestContext(tabId: string, instruction: string) {
  const context = await sqlContext(tabId, '', instruction, true);
  return context ? forEngine(context) : null;
}

/**
 * Demande écrite dans l'éditeur (« Écrire avec l'IA ») : la requête du modèle. `targets` :
 * script écrit pour plusieurs bases (`lib/multiRun.ts`) ; la structure reste celle de la base
 * de l'onglet, seuls leur nombre et leur nature sont ajoutés. `samples` : échantillon joint.
 */
export async function writeRequest(
  tabId: string,
  instruction: string,
  current: string,
  targets?: SavedConnection[],
  samples = false,
): Promise<AiSqlRequest | null> {
  const context = await sqlContext(tabId, current, instruction, false, samples);
  if (!context) return null;
  return {
    ...aiOptions(),
    ...forEngine(context),
    task: { kind: 'write', instruction, current },
    ...(targets && targets.length > 1
      ? {
          targets: {
            count: targets.length,
            databases: [...new Set(targets.map((c) => t(`common.providers.${c.provider}`)))],
          },
        }
      : {}),
  };
}

/** Base d'un snippet proposé partout : le modèle écrit du SQL standard (consigne en anglais). */
const ANY_DATABASE = 'standard SQL, portable across databases';

/**
 * Demande de la fenêtre d'un snippet (« Écrire avec l'IA ») : sa requête, avec des champs
 * `${nom}` pour les valeurs à saisir. `tabId` : onglet dont la base correspond au snippet (la
 * structure de son schéma est jointe) ; sinon seul le type de base visé est donné.
 */
export async function snippetRequest(
  tabId: string | undefined,
  provider: Provider | null,
  instruction: string,
  current: string,
): Promise<AiSqlRequest> {
  const task: AiSqlTask = { kind: 'write', instruction, current, snippet: true };
  const context = tabId ? await sqlContext(tabId, current, instruction, false) : null;
  if (context) return { ...aiOptions(), ...forEngine(context), task };
  return {
    ...aiOptions(),
    database: provider ? t(`common.providers.${provider}`) : ANY_DATABASE,
    schema: '',
    tables: '',
    task,
  };
}

/**
 * Pose une question au modèle (erreur, requête, plan, optimisation) : la réponse arrive au
 * fil de l'eau dans le panneau « Assistant IA » de la feuille.
 */
export async function askAi(tabId: string, sheetId: string, task: AnswerTask) {
  if (!(await aiReady())) return openAiSettings();
  const tab = tabById(tabId);
  const connectionId = tab?.connectionId;
  if (!connectionId) return;
  const store = useAiAnswers.getState();
  const opId = crypto.randomUUID();
  const title = tab.sheets.find((s) => s.id === sheetId)?.title;
  const answer: AiAnswer = {
    id: opId,
    connectionId,
    sheetId,
    sheetTitle: title ? sheetTitle(title) : undefined,
    kind: task.kind,
    sql: task.sql,
    task,
    text: '',
    model: aiOptions().model,
    opId,
    at: Date.now(),
  };
  store.add(answer);
  void store.load(connectionId);
  useLayout.getState().show('assistant');
  try {
    // Discussion : les tables citées par la question (et les précédentes) sont décrites d'abord ;
    // bilan de santé : celles des constats.
    const instruction =
      task.kind === 'chat'
        ? [task.question, ...task.history.map((h) => h.question)].join('\n')
        : task.kind === 'explain-finding'
          ? task.finding
          : task.kind === 'checkup-summary'
            ? task.findings
            : '';
    // Échantillon de données : pour la discussion, si la feuille le demande.
    const withSamples = task.kind === 'chat' && samplesFor(sheetId);
    const context = await sqlContext(
      tabId,
      task.sql,
      instruction,
      // Index des tables utiles : pour une optimisation, ou un constat (index, clés).
      task.kind === 'optimize' || task.kind === 'explain-finding',
      withSamples,
    );
    if (!context) {
      store.remove(connectionId, answer.id);
      return;
    }
    const sent: AnswerTask =
      task.kind === 'chat' ? { ...task, sampled: context.sampled || undefined } : task;
    if (sent !== task) store.patch(connectionId, answer.id, { task: sent });
    const result = await streamAi(
      (op) => backend.aiSql({ ...aiOptions(), ...forEngine(context), task: sent }, op),
      (text) => store.patch(connectionId, answer.id, { text }),
      opId,
    );
    store.patch(connectionId, answer.id, {
      text: result.text,
      opId: null,
      cancelled: result.cancelled,
    });
    // Gardée dans l'historique de la connexion : relue sans la redemander.
    store.keep(connectionId, answer.id);
  } catch (error) {
    store.remove(connectionId, answer.id);
    notify.error(t('assist.panel.failed'), error);
  }
}

/**
 * Question de la discussion (panneau « Assistant IA », vue « Discussion ») : envoyée avec les
 * échanges précédents de la discussion affichée dans la feuille (une nouvelle s'il n'y en a
 * pas) et, au choix, l'instruction sous le curseur et un échantillon des tables citées.
 */
export function askChat(tabId: string, sheetId: string, question: string, attach: boolean) {
  const connectionId = tabById(tabId)?.connectionId;
  if (!connectionId || !question.trim()) return;
  const answers = useAiAnswers.getState().byConnection[connectionId] ?? [];
  const thread =
    currentThread(answers, sheetId, useAssistantView.getState().threads[sheetId]) ??
    crypto.randomUUID();
  const earlier = chatThread(answers, thread).filter(
    (a) => !a.opId && a.text && a.task.kind === 'chat',
  );
  const history = earlier.map((a) => ({
    question: a.task.kind === 'chat' ? a.task.question : '',
    answer: a.text,
  }));
  const sql = attach ? (currentStatement(tabId, sheetId) ?? '') : '';
  showThread(sheetId, thread);
  return askAi(tabId, sheetId, { kind: 'chat', question: question.trim(), history, sql, thread });
}

/** Ouvre la discussion du panneau « Assistant IA » (menu Aides IA). */
export function openChat() {
  useAssistantView.setState({ view: 'chat' });
  useLayout.getState().show('assistant');
}

/** Rouvre une discussion gardée dans la feuille, pour la relire ou la poursuivre. */
export function resumeChat(sheetId: string, thread: string) {
  showThread(sheetId, thread);
  useLayout.getState().show('assistant');
}

/** Arrête une réponse en cours (le texte reçu est gardé). */
export function stopAnswer(answer: AiAnswer) {
  if (answer.opId) void backend.aiCancel(answer.opId);
}

/** Explique l'erreur d'une instruction (onglet de résultat en erreur). */
export function explainError(tabId: string, sheetId: string, run: Run) {
  return askAi(tabId, sheetId, {
    kind: 'explain-error',
    sql: run.sql,
    error: errorText(run.error),
  });
}

/** Instruction de la feuille : la sélection, sinon celle sous le curseur. */
function currentStatement(tabId: string, sheetId: string): string | null {
  const tab = tabById(tabId);
  const connection = tab?.connectionId ? connectionById(tab.connectionId) : undefined;
  const view = editorOf(sheetId);
  if (!connection || !view) return null;
  const statements = statementsToRun(view, PROVIDER_DIALECTS[connection.provider], false);
  const sql = statements.map((s) => s.text.trim()).join(';\n\n');
  if (!sql) {
    notify.flash(t('assist.actions.noStatement'));
    return null;
  }
  return sql;
}

const sameSql = (a: string, b: string) =>
  a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim();

/** Explique l'instruction sous le curseur (ou la sélection). */
export function explainQuery(tabId: string, sheetId: string) {
  const sql = currentStatement(tabId, sheetId);
  if (sql) void askAi(tabId, sheetId, { kind: 'explain-query', sql });
}

/** Explique le plan d'exécution affiché de la feuille. */
export function explainPlan(tabId: string, sheetId: string) {
  const plan = resultsOf(sheetId).plan;
  if (plan?.status !== 'done' || !plan.plan) return;
  void askAi(tabId, sheetId, {
    kind: 'explain-plan',
    sql: plan.sql,
    plan: planText(plan.plan),
  });
}

/**
 * Pistes d'optimisation de l'instruction sous le curseur (ou de `sql`), plan à l'appui : celui
 * de la feuille s'il porte sur la même instruction, sinon un plan estimé lu pour l'occasion
 * (jamais un plan réel : il exécuterait l'instruction).
 */
export async function optimizeQuery(tabId: string, sheetId: string, sql?: string) {
  const statement = sql ?? currentStatement(tabId, sheetId);
  if (!statement) return;
  if (!(await aiReady())) return openAiSettings();
  const current = resultsOf(sheetId).plan;
  let plan: string | undefined;
  if (current?.status === 'done' && current.plan && sameSql(current.sql, statement)) {
    plan = planText(current.plan);
  } else {
    const info = await useSessions.getState().ensure(tabId);
    if (info)
      plan = await backend
        .explain(info.sessionId, statement, false)
        .then(planText)
        .catch(() => undefined);
  }
  await askAi(tabId, sheetId, { kind: 'optimize', sql: statement, plan });
}

/** Dialecte d'une feuille de l'onglet (celui de sa connexion). */
function dialectOf(tabId: string) {
  const tab = tabById(tabId);
  const connection = tab?.connectionId ? connectionById(tab.connectionId) : undefined;
  return connection ? PROVIDER_DIALECTS[connection.provider] : 'sql';
}

/** Écrit `sql` dans l'éditeur entre `from` et `to`, sélectionné (prêt à être exécuté). */
function place(
  sheetId: string,
  from: number,
  to: number,
  prefix: string,
  sql: string,
  suffix = '',
) {
  const view = editorOf(sheetId);
  if (!view) return;
  const start = from + prefix.length;
  view.dispatch({
    changes: { from, to, insert: `${prefix}${sql}${suffix}` },
    selection: { anchor: start, head: start + sql.length },
    scrollIntoView: true,
  });
  view.focus();
}

/** Insère le SQL d'une réponse à la suite de l'instruction sous le curseur. */
export function insertSql(tabId: string, sheetId: string, sql: string) {
  const view = editorOf(sheetId);
  // Feuille sans éditeur (bilan de santé…) : le SQL s'ouvre dans une nouvelle feuille.
  if (!view) {
    useTabs.getState().addSheet(tabId, { title: t('assist.panel.sheetTitle'), sql });
    return;
  }
  const { state } = view;
  const { from, to, head } = state.selection.main;
  const target = writeTarget(state.doc.toString(), dialectOf(tabId), { from, to, head }, 'new');
  place(sheetId, target.from, target.to, target.prefix, sql, target.suffix);
}

/**
 * Remplace l'instruction d'origine d'une réponse par sa version corrigée ; introuvable
 * (modifiée depuis), le SQL est inséré à la suite de l'instruction sous le curseur.
 */
export function replaceSql(tabId: string, sheetId: string, original: string, sql: string) {
  const view = editorOf(sheetId);
  if (!view) return;
  const at = view.state.doc.toString().indexOf(original.trim());
  if (at < 0 || !original.trim()) {
    notify.flash(t('assist.panel.notFound'));
    insertSql(tabId, sheetId, sql);
    return;
  }
  const end = at + original.trim().length;
  // `;` d'origine gardé : la version proposée en a souvent un aussi.
  const terminated = /;\s*$/.test(sql);
  const next = view.state.doc.sliceString(end, end + 1) === ';' && terminated ? end + 1 : end;
  place(sheetId, at, next, '', sql);
  notify.flash(t('assist.panel.replaced'));
}

/* ── Modèles Entity Framework et diagrammes ──────────────────────────────── */

/**
 * Contexte des aides d'un modèle ou d'un diagramme : base, schéma courant et structure des
 * tables et vues données, nommées avec leur schéma. `null` sans session.
 */
async function objectsContext(
  tabId: string,
  objects: { schema: string; name: string }[],
): Promise<Pick<AiSqlRequest, 'database' | 'schema' | 'tables'> | null> {
  const tab = tabById(tabId);
  const connection = tab?.connectionId ? connectionById(tab.connectionId) : undefined;
  const info = await useSessions.getState().ensure(tabId);
  if (!tab || !connection || !info) return null;
  const wanted = new Set(objects.map((o) => `${o.schema}.${o.name}`.toLowerCase()));
  const bySchema = await Promise.all(
    [...new Set(objects.map((o) => o.schema))].map(async (schema) => ({
      schema,
      parts: await structure(tabId, info.sessionId, schema).catch((): SchemaParts => ({
        tables: [],
        relations: [],
      })),
    })),
  );
  const parts = qualifiedParts(bySchema, (schema, table) =>
    wanted.has(`${schema}.${table}`.toLowerCase()),
  );
  const local = useSettings.getState().aiProvider === 'local';
  return {
    database: databaseLabel(connection.provider, info.server.version),
    schema: tab.schema || info.server.defaultSchema,
    tables: schemaText(parts, [], schemaBudget(local)),
  };
}

/** Objet proposé à la sélection par l'IA : table, vue, fonction ou procédure. */
export type PickObject = PickCandidate & Pick<DbObject, 'kind' | 'detail'>;

const isRoutine = (o: { kind: string }) => o.kind === 'function' || o.kind === 'procedure';

/**
 * Objets d'un modèle Entity Framework ou d'un diagramme choisis par l'IA d'après une
 * description, parmi `candidates` (`current` : clés déjà cochées). Rien n'est coché ici :
 * l'appelant applique la sélection. `null` sans session ; réponse illisible : une erreur.
 */
export async function pickObjects(
  tabId: string,
  args: {
    instruction: string;
    target: AiPickTarget;
    candidates: PickObject[];
    current: string[];
  },
  opId: string,
): Promise<PickResult | null> {
  const { instruction, target, candidates } = args;
  const context = await objectsContext(
    tabId,
    candidates.filter((c) => !isRoutine(c)),
  );
  if (!context) return null;
  const current = new Set(args.current);
  const task: AiSqlTask = {
    kind: 'pick-objects',
    instruction,
    target,
    routines: routinesText(candidates.filter(isRoutine)),
    current: candidates.filter((c) => current.has(c.key)).map((c) => `${c.schema}.${c.name}`),
  };
  const result = await streamAi(
    (op) => backend.aiSql({ ...aiOptions(), ...context, task }, op),
    () => undefined,
    opId,
  );
  if (result.cancelled) return null;
  const pick = parsePick(result.text, candidates);
  if (!pick) throw new Error(t('assist.design.unreadable'));
  return pick;
}

/**
 * Relecture d'un modèle Entity Framework, ou explication des changements de sa mise à jour,
 * avec la structure des tables qu'il représente : la réponse arrive au fil de l'eau.
 */
export async function modelAnswer(
  tabId: string,
  task: Extract<AiSqlTask, { kind: 'review-model' | 'explain-changes' }>,
  tables: { schema: string; name: string }[],
  onText: (text: string) => void,
  opId: string,
): Promise<AiText | null> {
  const context = await objectsContext(tabId, tables);
  if (!context) return null;
  return streamAi((op) => backend.aiSql({ ...aiOptions(), ...context, task }, op), onText, opId);
}

/**
 * Modifications du modèle conceptuel proposées par l'IA (renommages, concurrence), d'après son
 * résumé, la demande du développeur et la relecture déjà faite ; rien n'est appliqué ici.
 * `null` sans session ou si la demande est arrêtée ; réponse illisible : une erreur.
 */
export async function proposeModelChanges(
  tabId: string,
  args: {
    model: string;
    instruction: string;
    review: string;
    tables: { schema: string; name: string }[];
  },
  opId: string,
): Promise<{ changes: ProposedChange[]; note?: string } | null> {
  const context = await objectsContext(tabId, args.tables);
  if (!context) return null;
  const task: AiSqlTask = {
    kind: 'propose-model-changes',
    model: args.model,
    instruction: args.instruction,
    review: args.review,
  };
  const result = await streamAi(
    (op) => backend.aiSql({ ...aiOptions(), ...context, task }, op),
    () => undefined,
    opId,
  );
  if (result.cancelled) return null;
  const proposal = parseModelChanges(result.text);
  if (!proposal) throw new Error(t('assist.design.unreadableChanges'));
  return proposal;
}

/**
 * Commentaires proposés par l'IA pour des tables et des vues (un lot), d'après leur structure
 * et leurs commentaires existants ; rien n'est appliqué ici. `null` sans session ou si la
 * demande est arrêtée ; réponse illisible : une erreur.
 */
export async function proposeComments(
  tabId: string,
  args: { objects: DocumentedObject[]; instruction: string; overwrite: boolean },
  opId: string,
): Promise<{ proposals: CommentProposal[]; unknown: number; note?: string } | null> {
  const context = await objectsContext(tabId, args.objects);
  if (!context) return null;
  const task: AiSqlTask = {
    kind: 'propose-comments',
    targets: args.objects.map((o) => `${o.schema}.${o.name}`),
    instruction: args.instruction,
    overwrite: args.overwrite,
  };
  const result = await streamAi(
    (op) => backend.aiSql({ ...aiOptions(), ...context, task }, op),
    () => undefined,
    opId,
  );
  if (result.cancelled) return null;
  const read = parseComments(result.text, args.objects);
  if (!read) throw new Error(t('assist.comments.unreadable'));
  return read;
}
