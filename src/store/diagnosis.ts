import { create } from 'zustand';
import type { CheckResult } from '../lib/checkup/model';
import type { DiagnosisToolId } from '../lib/diagnosis/tools';

/** Lecture d'une étape : son état, ce qui a été envoyé au modèle et ce qui est affiché. */
export interface ToolRun {
  tool: DiagnosisToolId;
  state: 'pending' | 'reading' | 'done' | 'failed' | 'skipped';
  /** Résumé affiché, dans la langue de l'utilisateur. */
  summary?: string;
  /** Texte envoyé au modèle (anglais, sans données). */
  sent?: string;
  /** Contrôles du bilan lus : leurs constats, affichés comme dans le bilan. */
  checks?: CheckResult[];
  /** Déjà lue à l'étape n (non relue). */
  already?: number;
}

/** Étape du diagnostic : ce que l'IA veut vérifier, et ses lectures. */
export interface DiagnosisStep {
  id: string;
  reason: string;
  tools: ToolRun[];
  /** Outils demandés hors du catalogue (jamais exécutés). */
  unknown: string[];
  /** `approval` : en attente de l'accord de l'utilisateur (connexion de production). */
  state: 'approval' | 'reading' | 'done' | 'declined';
}

export type DiagnosisPhase = 'thinking' | 'approval' | 'reading' | 'done' | 'stopped' | 'failed';

/** Diagnostic d'une feuille (en mémoire : rejoué plutôt que gardé). */
export interface DiagnosisRun {
  symptom: string;
  phase: DiagnosisPhase;
  steps: DiagnosisStep[];
  /** Réponse du modèle en cours de réception. */
  streaming: string;
  /** Diagnostic (Markdown). */
  answer?: string;
  error?: string;
  /** Diagnostic en cours : ce qui arrive d'un diagnostic arrêté ou remplacé est ignoré. */
  op?: string;
  /** Demande au modèle en cours (pour l'arrêter). */
  aiOp?: string;
  /** Session des lectures en cours (pour les arrêter). */
  session?: string;
  startedAt: number;
  finishedAt?: number;
  /** Connexion de production : chaque étape attend l'accord de l'utilisateur. */
  production: boolean;
}

interface DiagnosisState {
  runs: Record<string, DiagnosisRun>;
  set: (key: string, run: DiagnosisRun) => void;
  patch: (key: string, patch: Partial<DiagnosisRun>) => void;
  patchStep: (key: string, stepId: string, patch: Partial<DiagnosisStep>) => void;
  patchTool: (key: string, stepId: string, tool: DiagnosisToolId, patch: Partial<ToolRun>) => void;
  clear: (key: string) => void;
}

/** Diagnostics guidés des feuilles, par `onglet:feuille`. */
export const useDiagnosis = create<DiagnosisState>()((set) => {
  // Astuce React : chaque modification rend un nouvel objet pour la feuille changée seulement ;
  // les autres feuilles gardent le leur, leurs composants ne se redessinent pas.
  const update = (key: string, change: (run: DiagnosisRun) => DiagnosisRun) =>
    set((s) => {
      const run = s.runs[key];
      return run ? { runs: { ...s.runs, [key]: change(run) } } : s;
    });
  const steps = (
    run: DiagnosisRun,
    id: string,
    change: (step: DiagnosisStep) => DiagnosisStep,
  ) => ({
    ...run,
    steps: run.steps.map((step) => (step.id === id ? change(step) : step)),
  });
  return {
    runs: {},
    set: (key, run) => set((s) => ({ runs: { ...s.runs, [key]: run } })),
    patch: (key, patch) => update(key, (run) => ({ ...run, ...patch })),
    patchStep: (key, stepId, patch) =>
      update(key, (run) => steps(run, stepId, (step) => ({ ...step, ...patch }))),
    patchTool: (key, stepId, tool, patch) =>
      update(key, (run) =>
        steps(run, stepId, (step) => ({
          ...step,
          tools: step.tools.map((t) => (t.tool === tool ? { ...t, ...patch } : t)),
        })),
      ),
    clear: (key) =>
      set((s) => {
        const { [key]: _, ...runs } = s.runs;
        return { runs };
      }),
  };
});
