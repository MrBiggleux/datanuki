import { create } from 'zustand';
import { backend } from '../lib/backend';
import type { AiSqlTask, SavedAiAnswer } from '../lib/types';

/** Tâche d'une réponse du panneau « Assistant IA » : celles qui portent sur une instruction. */
export type AnswerTask = Extract<AiSqlTask, { sql: string }>;

/** Ce qu'explique une réponse du panneau « Assistant IA ». */
export type AnswerKind = AnswerTask['kind'];

const KINDS: readonly string[] = ['explain-error', 'explain-query', 'explain-plan', 'optimize'];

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
  name: a.sql.replace(/\s+/g, ' ').trim().slice(0, 120) || a.kind,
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
  };
});

/** Rédaction avec l'IA en cours dans l'éditeur d'une feuille (lecture seule pendant ce temps). */
export const useAiWriting = create<{ sheets: Record<string, boolean> }>()(() => ({ sheets: {} }));

export const setAiWriting = (sheetId: string, on: boolean) =>
  useAiWriting.setState((s) => ({ sheets: { ...s.sheets, [sheetId]: on } }));

/** Panneau « Écrire avec l'IA » ouvert au-dessus de l'éditeur de la feuille. */
export const useAiWritePanel = create<{ open: Record<string, boolean> }>()(() => ({ open: {} }));

export const setAiWritePanel = (sheetId: string, open: boolean) =>
  useAiWritePanel.setState((s) => ({ open: { ...s.open, [sheetId]: open } }));
