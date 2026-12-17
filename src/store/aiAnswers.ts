import { create } from 'zustand';
import { backend } from '../lib/backend';
import type { AiSqlTask, SavedAiAnswer } from '../lib/types';
import { samplesWanted } from '../lib/aiSamples';
import { useAssist } from './assist';
import { useSettings } from './settings';

/** Tâche d'une réponse du panneau « Assistant IA » : celles qui portent sur une instruction. */
export type AnswerTask = Extract<AiSqlTask, { sql: string }>;

/** Ce qu'explique une réponse du panneau « Assistant IA ». */
export type AnswerKind = AnswerTask['kind'];

const KINDS: readonly string[] = [
  'explain-error',
  'explain-query',
  'explain-plan',
  'optimize',
  'chat',
  'explain-finding',
  'checkup-summary',
];

/** Titre d'une réponse : la question d'une discussion, sinon l'instruction concernée. */
export const answerTitle = (a: Pick<AiAnswer, 'task' | 'sql' | 'kind'>) =>
  (a.task.kind === 'chat' ? a.task.question : 'title' in a.task ? a.task.title : a.sql)
    .replace(/\s+/g, ' ')
    .trim();

/** Réponse de l'IA : demande d'origine et texte (en cours de flux tant que `opId` est là). */
export interface AiAnswer {
  id: string;
  connectionId: string;
  /** Feuille d'où vient la demande (« Cette feuille »), et son titre d'alors. */
  sheetId: string;
  sheetTitle?: string;
  kind: AnswerKind;
  /** Instruction concernée (remplacée dans l'éditeur par « Remplacer l'instruction »). */
  sql: string;
  /** Tâche envoyée, pour « Demander à nouveau ». */
  task: AnswerTask;
  text: string;
  /** Modèle qui a répondu. */
  model?: string;
  opId: string | null;
  cancelled?: boolean;
  at: number;
}

/** Réponse relue de l'historique ; `null` si elle n'est pas d'un type connu. */
function fromSaved(saved: SavedAiAnswer): AiAnswer | null {
  if (!KINDS.includes(saved.kind)) return null;
  return {
    id: saved.id,
    connectionId: saved.connectionId,
    sheetId: saved.sheetId ?? '',
    sheetTitle: saved.sheetTitle ?? undefined,
    kind: saved.kind as AnswerKind,
    sql: saved.sql,
    task: saved.task as AnswerTask,
    text: saved.text,
    model: saved.model ?? undefined,
    opId: null,
    cancelled: saved.cancelled,
    at: saved.createdAt,
  };
}

const toSaved = (a: AiAnswer): SavedAiAnswer => ({
  id: a.id,
  connectionId: a.connectionId,
  name: answerTitle(a).slice(0, 120) || a.kind,
  kind: a.kind,
  sql: a.sql,
  task: a.task,
  text: a.text,
  sheetId: a.sheetId || null,
  sheetTitle: a.sheetTitle ?? null,
  model: a.model ?? null,
  cancelled: !!a.cancelled,
  createdAt: a.at,
  updatedAt: a.at,
});

interface AnswersState {
  /**
   * Réponses par connexion, la plus récente en premier : celles en cours, puis l'historique
   * gardé par le moteur (relu à la première ouverture du panneau).
   */
  byConnection: Record<string, AiAnswer[]>;
  /** Historique déjà relu, par connexion. */
  loaded: Record<string, boolean>;
  load: (connectionId: string) => Promise<void>;
  add: (answer: AiAnswer) => void;
  patch: (connectionId: string, id: string, patch: Partial<AiAnswer>) => void;
  /** Garde une réponse terminée dans l'historique de sa connexion. */
  keep: (connectionId: string, id: string) => void;
  remove: (connectionId: string, id: string) => void;
  /** Efface les réponses d'une feuille (l'historique de la connexion garde les autres). */
  clearSheet: (connectionId: string, sheetId: string) => void;
  /** Efface tout l'historique de la connexion. */
  clearConnection: (connectionId: string) => void;
  /** Supprime une discussion (tous ses échanges). */
  removeThread: (connectionId: string, thread: string) => void;
}

export const useAiAnswers = create<AnswersState>()((set, get) => {
  const update = (connectionId: string, f: (list: AiAnswer[]) => AiAnswer[]) =>
    set((s) => ({
      byConnection: { ...s.byConnection, [connectionId]: f(s.byConnection[connectionId] ?? []) },
    }));
  const forget = (ids: string[]) => {
    for (const id of ids) void backend.deleteAiAnswer(id).catch(() => undefined);
  };
  return {
    byConnection: {},
    loaded: {},
    async load(connectionId) {
      if (get().loaded[connectionId]) return;
      set((s) => ({ loaded: { ...s.loaded, [connectionId]: true } }));
      const saved = await backend.listAiAnswers(connectionId).catch(() => []);
      const history = saved.flatMap((a) => fromSaved(a) ?? []);
      update(connectionId, (live) => {
        const ids = new Set(live.map((a) => a.id));
        return [...live, ...history.filter((a) => !ids.has(a.id))].sort((a, b) => b.at - a.at);
      });
    },
    add: (answer) => update(answer.connectionId, (list) => [answer, ...list]),
    patch: (connectionId, id, patch) =>
      update(connectionId, (list) => list.map((a) => (a.id === id ? { ...a, ...patch } : a))),
    keep(connectionId, id) {
      const answer = get().byConnection[connectionId]?.find((a) => a.id === id);
      if (answer?.text) void backend.saveAiAnswer(toSaved(answer)).catch(() => undefined);
    },
    remove(connectionId, id) {
      update(connectionId, (list) => list.filter((a) => a.id !== id));
      forget([id]);
    },
    clearSheet(connectionId, sheetId) {
      const gone = (get().byConnection[connectionId] ?? []).filter(
        (a) => a.sheetId === sheetId && !a.opId,
      );
      update(connectionId, (list) => list.filter((a) => !gone.includes(a)));
      forget(gone.map((a) => a.id));
    },
    clearConnection(connectionId) {
      update(connectionId, (list) => list.filter((a) => a.opId));
      void backend.clearAiAnswers(connectionId).catch(() => undefined);
    },
    removeThread(connectionId, thread) {
      const gone = chatThread(get().byConnection[connectionId] ?? [], thread).filter(
        (a) => !a.opId,
      );
      update(connectionId, (list) => list.filter((a) => !gone.includes(a)));
      forget(gone.map((a) => a.id));
    },
  };
});

/**
 * Vue du panneau « Assistant IA » (`sheet`, `chat`, `history`), et discussion affichée par
 * chaque feuille (son identifiant) : sans choix, la dernière discussion de la feuille ; une
 * discussion rouverte de la liste ou de l'historique s'y poursuit, même venue d'une autre feuille.
 */
export const useAssistantView = create<{
  view: 'sheet' | 'chat' | 'history';
  threads: Record<string, string>;
}>()(() => ({ view: 'sheet', threads: {} }));

/** Affiche la discussion `thread` dans la feuille (`crypto.randomUUID()` : une nouvelle). */
export const showThread = (sheetId: string, thread: string) =>
  useAssistantView.setState((s) => ({
    view: 'chat',
    threads: { ...s.threads, [sheetId]: thread },
  }));

/**
 * Discussion d'un échange : son identifiant, ou pour un échange d'avant les discussions
 * nommées, une par feuille.
 */
export const threadOf = (a: Pick<AiAnswer, 'task' | 'sheetId'>) =>
  (a.task.kind === 'chat' && a.task.thread) || `sheet:${a.sheetId}`;

/** Échanges d'une discussion, du plus ancien au plus récent. */
export function chatThread(answers: AiAnswer[], thread: string): AiAnswer[] {
  return answers
    .filter((a) => a.kind === 'chat' && threadOf(a) === thread)
    .sort((a, b) => a.at - b.at);
}

/** Discussion de la liste : sa première question, ses dates et son nombre d'échanges. */
export interface ChatThreadInfo {
  id: string;
  title: string;
  started: number;
  last: number;
  count: number;
  /** Feuille de son dernier échange (titre d'alors). */
  sheetTitle?: string;
  running: boolean;
}

/** Discussions d'une connexion, la plus récemment poursuivie en premier. */
export function chatThreads(answers: AiAnswer[]): ChatThreadInfo[] {
  const byId = new Map<string, ChatThreadInfo>();
  for (const a of [...answers].sort((x, y) => x.at - y.at)) {
    if (a.kind !== 'chat') continue;
    const id = threadOf(a);
    const info = byId.get(id);
    if (!info)
      byId.set(id, {
        id,
        title: answerTitle(a),
        started: a.at,
        last: a.at,
        count: 1,
        sheetTitle: a.sheetTitle,
        running: !!a.opId,
      });
    else
      Object.assign(info, {
        last: a.at,
        count: info.count + 1,
        sheetTitle: a.sheetTitle ?? info.sheetTitle,
        running: info.running || !!a.opId,
      });
  }
  return [...byId.values()].sort((a, b) => b.last - a.last);
}

/**
 * Discussion affichée dans une feuille : celle choisie, sinon la plus récente poursuivie
 * depuis cette feuille ; `null` : aucune encore (la première question en ouvre une).
 */
export function currentThread(
  answers: AiAnswer[],
  sheetId: string,
  chosen: string | undefined,
): string | null {
  if (chosen) return chosen;
  let best: AiAnswer | null = null;
  for (const a of answers)
    if (a.kind === 'chat' && a.sheetId === sheetId && (!best || a.at > best.at)) best = a;
  return best ? threadOf(best) : null;
}

/**
 * Échantillon de données choisi pour les demandes d'une feuille (« Écrire avec l'IA » et
 * discussion) ; absent : le réglage décide (`samplesWanted` de `lib/aiSamples.ts`).
 */
export const useAiSampleChoice = create<{ bySheet: Record<string, boolean> }>()(() => ({
  bySheet: {},
}));

export const setSampleChoice = (sheetId: string, on: boolean) =>
  useAiSampleChoice.setState((s) => ({ bySheet: { ...s.bySheet, [sheetId]: on } }));

/** Échantillon joint aux prochaines demandes de la feuille (pour l'afficher). */
export function useSamplesOn(sheetId: string): boolean {
  const mode = useSettings((s) => s.aiSamples);
  const choice = useAiSampleChoice((s) => s.bySheet[sheetId]);
  const forbidden = useAssist((s) => s.policy.noData);
  return samplesWanted(mode, choice, forbidden);
}

/** Rédaction avec l'IA en cours dans l'éditeur d'une feuille (lecture seule pendant ce temps). */
export const useAiWriting = create<{ sheets: Record<string, boolean> }>()(() => ({ sheets: {} }));

export const setAiWriting = (sheetId: string, on: boolean) =>
  useAiWriting.setState((s) => ({ sheets: { ...s.sheets, [sheetId]: on } }));

/** Panneau « Écrire avec l'IA » ouvert au-dessus de l'éditeur de la feuille. */
export const useAiWritePanel = create<{ open: Record<string, boolean> }>()(() => ({ open: {} }));

export const setAiWritePanel = (sheetId: string, open: boolean) =>
  useAiWritePanel.setState((s) => ({ open: { ...s.open, [sheetId]: open } }));
