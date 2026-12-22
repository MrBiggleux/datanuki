import { useEffect } from 'react';
import { create } from 'zustand';
import {
  DEFAULT_MODELS,
  promptLanguage,
  withoutThinking,
  type AiKeyedService,
  type AiProvider,
} from '../lib/assist';
import { backend } from '../lib/backend';
import type { AiOptions, AiPolicy, AiStatus, AiText, CopilotStatus } from '../lib/types';
import { useSettings, type SettingsState } from './settings';
import { useUi } from './ui';

/**
 * État des aides IA (repris de Makeneko et Gitsune ; point d'accès compatible OpenAI repris de
 * Kodama) : règle du poste, clés enregistrées et GitHub Copilot CLI, lus au premier besoin.
 */
interface AssistState {
  policy: AiPolicy;
  status: AiStatus | null;
  copilot: CopilotStatus | null;
  /** Modèles de l'abonnement Copilot, et le compte pour lequel ils ont été lus. */
  copilotModels: CopilotModels | null;
  loadPolicy: () => Promise<void>;
  load: () => Promise<void>;
  loadCopilot: () => Promise<void>;
  /**
   * Lit les modèles de `account`, une fois par lancement : chaque lecture ouvre une session de
   * la CLI. `again` : relus quand même (« Rechercher ») ; un échec se retente toujours.
   */
  loadCopilotModels: (account: string, again?: boolean) => Promise<void>;
}

interface CopilotModels {
  account: string;
  models?: string[];
  error?: unknown;
}

const NO_KEYS: AiStatus = {
  anthropicKey: false,
  openaiKey: false,
  geminiKey: false,
  compatibleKey: false,
};

export const useAssist = create<AssistState>()((set, get) => ({
  policy: { disabled: false, localOnly: false, noData: false },
  status: null,
  copilot: null,
  copilotModels: null,
  async loadPolicy() {
    const policy = await backend
      .aiPolicy()
      .catch(() => ({ disabled: false, localOnly: false, noData: false }));
    set({ policy });
  },
  async load() {
    const status = await backend.aiStatus().catch(() => NO_KEYS);
    set({ status });
  },
  async loadCopilotModels(account, again = false) {
    const known = get().copilotModels;
    const loading = known && !known.models && known.error === undefined;
    if (!again && known?.account === account && (known.models || loading)) return;
    const asked: CopilotModels = { account };
    set({ copilotModels: asked });
    const read = await backend.copilotModels().then(
      (models): CopilotModels => ({ account, models }),
      (error: unknown): CopilotModels => ({ account, error }),
    );
    // Autre compte, ou nouvelle lecture demandée entre-temps : cette réponse est ignorée.
    if (get().copilotModels === asked) set({ copilotModels: read });
  },
  async loadCopilot() {
    const copilot = await backend
      .copilotStatus()
      .catch((): CopilotStatus => ({ installed: false, version: null }));
    set({ copilot });
  },
}));

// Règle du poste lue une fois au démarrage (variable d'environnement : elle ne change pas).
void useAssist.getState().loadPolicy();

/** Clé enregistrée pour un fournisseur à clé (dont le point d'accès compatible). */
export const hasKey = (status: AiStatus | null, provider: AiKeyedService | 'compatible') =>
  !!status?.[`${provider}Key`];

/** Fournisseur permis par la règle du poste (`DATANUKI_AI=local` : modèle local seulement). */
export const allowedProvider = (policy: AiPolicy, provider: AiProvider) =>
  !policy.disabled && (!policy.localOnly || provider === 'local');

type Endpoints = Pick<SettingsState, 'aiLocalUrl' | 'aiCompatibleUrl' | 'aiModels'>;

/** Modèle local configuré (adresse et modèle). */
const localReady = (s: Endpoints) => !!s.aiLocalUrl.trim() && !!s.aiModels.local?.trim();
/** Point d'accès compatible configuré (adresse et modèle ; la clé est lue au moteur). */
const compatibleReady = (s: Endpoints) =>
  !!s.aiCompatibleUrl.trim() && !!s.aiModels.compatible?.trim();

/** Serveurs configurés : modèle local et point d'accès compatible. */
interface Configured {
  local: boolean;
  compatible: boolean;
}

/**
 * Fournisseur prêt : sa clé enregistrée, Copilot CLI installée (la connexion se vérifie à
 * l'usage), ou un serveur configuré (il peut être arrêté : l'erreur le dira) ; le point
 * d'accès compatible demande aussi sa clé.
 */
function ready(
  provider: AiProvider,
  state: Pick<AssistState, 'status' | 'copilot' | 'policy'>,
  configured: Configured,
) {
  if (!allowedProvider(state.policy, provider)) return false;
  if (provider === 'local') return configured.local;
  if (provider === 'copilot') return !!state.copilot?.installed;
  if (provider === 'compatible') return configured.compatible && hasKey(state.status, 'compatible');
  return hasKey(state.status, provider);
}

/** Rien à lire du moteur pour savoir si le fournisseur est prêt. */
const loadedFor = (provider: AiProvider, state: Pick<AssistState, 'status' | 'copilot'>) =>
  provider === 'local' || (provider === 'copilot' ? state.copilot : state.status) !== null;

/**
 * Fonctions IA affichées : interrupteur de Réglages › IA, et pas de désactivation par la
 * règle du poste. Désactivées, aucun bouton, menu ni panneau lié à l'IA n'apparaît.
 */
export function useAiEnabled(): boolean {
  const enabled = useSettings((s) => s.aiEnabled);
  const disabled = useAssist((s) => s.policy.disabled);
  return enabled && !disabled;
}

/** Aides IA utilisables : fonctions IA affichées et fournisseur prêt. */
export function useAiReady(): boolean {
  const enabled = useAiEnabled();
  const provider = useSettings((s) => s.aiProvider);
  const local = useSettings(localReady);
  const compatible = useSettings(compatibleReady);
  const isReady = useAssist((s) => enabled && ready(provider, s, { local, compatible }));
  const loaded = useAssist((s) => loadedFor(provider, s));
  // État lu au premier besoin (un seul appel : il reste ensuite renseigné).
  useEffect(() => {
    if (!enabled || loaded) return;
    const state = useAssist.getState();
    void (provider === 'copilot' ? state.loadCopilot() : state.load());
  }, [enabled, provider, loaded]);
  return isReady;
}

/** Même test hors d'un composant (actions lancées d'un menu, d'un raccourci…). */
export async function aiReady() {
  const { aiEnabled, aiProvider: provider } = useSettings.getState();
  if (!aiEnabled || useAssist.getState().policy.disabled) return false;
  const state = useAssist.getState();
  if (!loadedFor(provider, state))
    await (provider === 'copilot' ? state.loadCopilot() : state.load());
  const settings = useSettings.getState();
  return ready(provider, useAssist.getState(), {
    local: localReady(settings),
    compatible: compatibleReady(settings),
  });
}

/** Ouvre Réglages › IA (aides à configurer). */
export const openAiSettings = () => useUi.getState().open({ kind: 'settings', section: 'ai' });

/** Lance `action` si les aides IA sont prêtes, sinon ouvre Réglages › IA. */
export async function withAi(action: () => void) {
  if (await aiReady()) action();
  else openAiSettings();
}

/** Fournisseur, modèle, adresse (local ou compatible) et langue de la réponse (réglages). */
export function aiOptions(): AiOptions {
  const { aiProvider, aiModels, aiLocalUrl, aiCompatibleUrl, language } = useSettings.getState();
  return {
    provider: aiProvider,
    model: aiModels[aiProvider] ?? DEFAULT_MODELS[aiProvider],
    endpoint:
      aiProvider === 'local'
        ? aiLocalUrl.trim()
        : aiProvider === 'compatible'
          ? aiCompatibleUrl.trim()
          : undefined,
    language: promptLanguage(language),
  };
}

/**
 * Lance une demande IA : `onText` reçoit le texte cumulé à chaque morceau du flux (sans la
 * réflexion `<think>` des modèles locaux). `opId` est fourni par l'appelant quand il doit
 * pouvoir l'interrompre (`backend.aiCancel`).
 */
export async function streamAi<T extends AiText>(
  start: (opId: string) => Promise<T>,
  onText: (text: string) => void,
  opId: string = crypto.randomUUID(),
): Promise<T> {
  let text = '';
  const stop = backend.onAiChunk((chunk) => {
    if (chunk.opId !== opId) return;
    text += chunk.text;
    onText(withoutThinking(text));
  });
  try {
    const result = await start(opId);
    return { ...result, text: withoutThinking(result.text) };
  } finally {
    stop();
  }
}
