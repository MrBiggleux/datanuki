import {
  Check,
  CircleAlert,
  CircleCheck,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  Link2,
  LogIn,
  PlugZap,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useT } from '../../i18n';
import {
  COMPATIBLE_EXAMPLES,
  COPILOT_AUTO,
  COPILOT_INSTALL_URL,
  DEFAULT_MODELS,
  KEYED_SERVICES,
  LOCAL_SERVERS,
  localServerOf,
  type AiKeyedService,
  type LocalServerId,
} from '../../lib/assist';
import { SAMPLE_ROWS, SAMPLE_TABLES, type AiSamplesMode } from '../../lib/aiSamples';
import { backend } from '../../lib/backend';
import type { CopilotDeviceCode } from '../../lib/types';
import { hasKey, useAssist } from '../../store/assist';
import { useSettings } from '../../store/settings';
import { errorText, notify } from '../../store/toasts';
import { Combobox, Select } from '../Select';
import { Setting, Spinner, Switch } from '../ui';
import { AiProviderSelect } from './AiProviderSelect';

/**
 * Réglages › IA (repris de Gitsune : corriger ensemble ; point d'accès compatible OpenAI repris
 * de Kodama) : interrupteur des fonctions IA (désactivées par défaut), fournisseur, modèle, et
 * sa clé d'API (dans le trousseau du système : l'interface ne sait que si elle existe), pour
 * Copilot sa CLI et sa connexion, pour un modèle local l'adresse de son serveur, pour un point
 * d'accès compatible son adresse et sa clé.
 */
export function AiSettings() {
  const t = useT();
  const enabled = useSettings((s) => s.aiEnabled);
  const provider = useSettings((s) => s.aiProvider);
  const set = useSettings((s) => s.set);
  const policy = useAssist((s) => s.policy);

  if (policy.disabled) {
    return (
      <div className="settings-section">
        <p className="section-desc muted">{t('assist.intro')}</p>
        <div className="callout warn">
          <ShieldAlert size={15} />
          <span>{t('assist.policyOff')}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="settings-section ai-settings">
      <p className="section-desc muted">{t('assist.intro')}</p>
      {policy.localOnly && (
        <div className="callout info">
          <ShieldCheck size={15} />
          <span>{t('assist.policyLocal')}</span>
        </div>
      )}
      <Setting title={t('assist.enabled')} desc={t('assist.enabledDesc')}>
        <Switch on={enabled} onChange={(aiEnabled) => set({ aiEnabled })} />
      </Setting>
      {enabled && (
        <>
          <Setting title={t('assist.provider')} desc={t('assist.providerDesc')}>
            <AiProviderSelect />
          </Setting>
          {provider === 'copilot' ? (
            <CopilotSettings />
          ) : provider === 'local' ? (
            <LocalSettings />
          ) : provider === 'compatible' ? (
            <CompatibleSettings />
          ) : (
            <KeyedSettings key={provider} provider={provider} />
          )}
          <SampleSettings />
        </>
      )}
    </div>
  );
}

/**
 * Échantillon de données joint aux demandes (« Écrire avec l'IA », discussion) : jamais, au
 * choix à chaque demande, ou d'office ; et combien de lignes par table.
 */
function SampleSettings() {
  const t = useT();
  const mode = useSettings((s) => s.aiSamples);
  const rows = useSettings((s) => s.aiSampleRows);
  const set = useSettings((s) => s.set);
  const forbidden = useAssist((s) => s.policy.noData);
  if (forbidden)
    return (
      <>
        <h3>{t('assist.samples.title')}</h3>
        <div className="callout info">
          <ShieldCheck size={15} />
          <span>{t('assist.policyNoData')}</span>
        </div>
      </>
    );
  return (
    <>
      <h3>{t('assist.samples.title')}</h3>
      <Setting title={t('assist.samples.mode')} desc={t(`assist.samples.modes.${mode}Desc`)}>
        <Select<AiSamplesMode>
          className="ai-select"
          value={mode}
          aria-label={t('assist.samples.mode')}
          onChange={(aiSamples) => set({ aiSamples })}
          options={(['never', 'ask', 'always'] as const).map((value) => ({
            value,
            label: t(`assist.samples.modes.${value}`),
          }))}
        />
      </Setting>
      {mode !== 'never' && (
        <Setting
          title={t('assist.samples.rows')}
          desc={t('assist.samples.rowsDesc', { tables: SAMPLE_TABLES })}
        >
          <Select<string>
            className="ai-select"
            value={String(rows)}
            aria-label={t('assist.samples.rows')}
            onChange={(value) => set({ aiSampleRows: Number(value) })}
            options={SAMPLE_ROWS.map((n) => ({
              value: String(n),
              label: t('assist.samples.rowsCount', { count: n }),
            }))}
          />
        </Setting>
      )}
    </>
  );
}

/** Fournisseur à clé d'API : modèle et clé. */
function KeyedSettings({ provider }: { provider: AiKeyedService }) {
  const t = useT();
  const service = KEYED_SERVICES[provider];
  const model = useSettings((s) => s.aiModels[provider] ?? DEFAULT_MODELS[provider]);
  const set = useSettings((s) => s.set);
  const status = useAssist((s) => s.status);
  const load = useAssist((s) => s.load);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState<'save' | 'verify' | 'remove' | null>(null);

  useEffect(() => {
    void load();
  }, [load]);

  const saved = hasKey(status, provider);
  const typed = key.trim();
  const tier = service.models.find((m) => m.id === model)?.tier;

  /** Astuce React : une seule fonction pour les trois boutons, `busy` dit lequel tourne. */
  const run = async (kind: 'save' | 'verify' | 'remove', action: () => Promise<string>) => {
    setBusy(kind);
    try {
      notify.flash(await action());
    } catch (error) {
      notify.error(t(kind === 'verify' ? 'assist.checkFailed' : 'assist.saveFailed'), error);
    } finally {
      setBusy(null);
      void load();
    }
  };

  const save = () =>
    run('save', async () => {
      await backend.setAiKey(provider, typed);
      setKey('');
      return t('assist.saved');
    });
  const verify = () =>
    run('verify', async () => {
      await backend.aiCheck(provider, typed || null);
      return t('assist.verified');
    });
  const remove = () =>
    run('remove', async () => {
      await backend.setAiKey(provider, null);
      return t('assist.removed');
    });

  return (
    <>
      <Setting
        title={t('assist.model')}
        desc={`${tier ? `${t(`assist.modelHints.${tier}`)}. ` : ''}${t('assist.modelDesc')}`}
      >
        <Select
          className="ai-select"
          value={model}
          aria-label={t('assist.model')}
          onChange={(id) =>
            set({ aiModels: { ...useSettings.getState().aiModels, [provider]: id } })
          }
          options={service.models.map((m) => ({ value: m.id, label: m.name, hint: m.price }))}
        />
      </Setting>
      <div className="setting column">
        <div>
          <div>{t('assist.key')}</div>
          <div className="desc">
            {saved ? (
              <span className="badge ok">
                <Check size={11} /> {t('assist.keySaved')}
              </span>
            ) : (
              t('assist.keyDesc')
            )}
          </div>
          <div className="desc faint">{t(`assist.keyNotes.${provider}`)}</div>
        </div>
        <form
          className="input-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (typed) void save();
          }}
        >
          <div className="input-icon grow">
            <KeyRound size={14} />
            <input
              className="input mono"
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={key}
              placeholder={service.keyPlaceholder}
              aria-label={t('assist.key')}
              onChange={(e) => setKey(e.target.value)}
            />
          </div>
          <button type="submit" className="btn primary" disabled={!typed || !!busy}>
            {busy === 'save' ? <Spinner /> : <Check size={14} />} {t('assist.save')}
          </button>
          <button
            type="button"
            className="btn"
            disabled={(!typed && !saved) || !!busy}
            onClick={() => void verify()}
          >
            {busy === 'verify' ? <Spinner /> : <ShieldCheck size={14} />} {t('assist.verify')}
          </button>
        </form>
        <div className="ai-key-actions">
          <button
            type="button"
            className="btn ghost"
            onClick={() => void backend.openUrl(service.keysUrl)}
          >
            <ExternalLink size={14} /> {t('assist.createKey')}
          </button>
          {saved && (
            <button
              type="button"
              className="btn ghost danger-text"
              disabled={!!busy}
              onClick={() => void remove()}
            >
              {busy === 'remove' ? <Spinner /> : <Trash2 size={14} />} {t('assist.remove')}
            </button>
          )}
        </div>
      </div>
    </>
  );
}

/** GitHub Copilot : la CLI (installée ?), sa connexion au compte GitHub et le modèle. */
function CopilotSettings() {
  const t = useT();
  const copilot = useAssist((s) => s.copilot);
  const loadCopilot = useAssist((s) => s.loadCopilot);
  const model = useSettings((s) => s.aiModels.copilot ?? DEFAULT_MODELS.copilot);
  const set = useSettings((s) => s.set);
  const [detecting, setDetecting] = useState(false);
  const [logging, setLogging] = useState(false);
  // Code à saisir sur github.com, affiché tant que la CLI attend l'autorisation.
  const [deviceCode, setDeviceCode] = useState<CopilotDeviceCode | null>(null);
  // Annulée par l'utilisateur : l'échec qui suit n'est pas signalé.
  const cancelled = useRef(false);

  const detect = async () => {
    setDetecting(true);
    await loadCopilot();
    if (account) void loadModels(account, true);
    setDetecting(false);
  };
  // Recherche de la CLI à l'ouverture de la section (installée entre-temps ?).
  useEffect(() => {
    void loadCopilot();
  }, [loadCopilot]);

  const copyCode = (code: string) =>
    void navigator.clipboard
      .writeText(code)
      .then(() => notify.flash(t('assist.copilot.codeCopied')))
      .catch(() => undefined);
  // Connexion par code (flux « device code » de GitHub) : le code est copié et la page de
  // GitHub ouverte ; il reste affiché ici pour le saisir à la main.
  const login = async () => {
    setLogging(true);
    setDeviceCode(null);
    cancelled.current = false;
    try {
      await backend.copilotLogin((code) => {
        setDeviceCode(code);
        copyCode(code.code);
        void backend.openUrl(code.url);
      });
      notify.success(t('assist.copilot.loggedIn'));
    } catch (error) {
      if (!cancelled.current) notify.error(t('assist.copilot.loginFailed'), error);
    } finally {
      // Compte connecté relu dans tous les cas (connexion faite sur GitHub).
      setDeviceCode(null);
      await loadCopilot();
      setLogging(false);
    }
  };
  // Modèles de l'abonnement, demandés à la CLI une fois connectée. Astuce React : la liste vit
  // dans le store, avec le compte qui l'a donnée ; celle d'un autre compte ne s'affiche jamais,
  // sans état à remettre à zéro dans l'effet.
  const account = copilot?.installed && copilot.auth ? JSON.stringify(copilot.auth) : null;
  const read = useAssist((s) => s.copilotModels);
  const loadModels = useAssist((s) => s.loadCopilotModels);
  useEffect(() => {
    if (account) void loadModels(account);
  }, [account, loadModels]);
  const current = read?.account === account ? read : null;
  const models = current?.models ?? [COPILOT_AUTO];
  const modelsState = !account
    ? null
    : current?.models
      ? t('assist.copilot.models', { count: models.filter((m) => m !== COPILOT_AUTO).length })
      : current?.error !== undefined
        ? t('assist.copilot.modelsFailed', { error: errorText(current.error) })
        : t('assist.copilot.modelsLoading');

  const cancelLogin = () => {
    cancelled.current = true;
    void backend.copilotLoginCancel();
  };

  const installed = !!copilot?.installed;
  // Compte que la CLI utilisera (lu sur la machine, sans requête) : affiché à côté du bouton.
  const auth = installed ? (copilot?.auth ?? null) : null;
  const authDesc = !auth
    ? `${t('assist.copilot.notConnected')} ${t('assist.copilot.loginDesc')}`
    : auth.source === 'env'
      ? t('assist.copilot.viaEnv', { variable: auth.detail ?? '' })
      : auth.source === 'gh'
        ? t('assist.copilot.viaGh', { login: auth.login ?? '' })
        : auth.login
          ? t('assist.copilot.viaLogin', { login: auth.login })
          : t('assist.copilot.viaConfig');
  return (
    <>
      <Setting
        title={t('assist.copilot.cli')}
        desc={
          !copilot
            ? t('assist.copilot.detecting')
            : installed
              ? t('assist.copilot.installed', { version: copilot.version ?? '' })
              : t('assist.copilot.missing')
        }
      >
        <div className="ai-actions">
          {copilot && !installed && (
            <button
              type="button"
              className="btn"
              onClick={() => void backend.openUrl(COPILOT_INSTALL_URL)}
            >
              <Download size={14} /> {t('assist.copilot.install')}
            </button>
          )}
          <button
            type="button"
            className="btn ghost"
            disabled={detecting}
            onClick={() => void detect()}
          >
            {detecting ? <Spinner /> : <RefreshCw size={14} />} {t('assist.copilot.detect')}
          </button>
        </div>
      </Setting>
      <Setting title={t('assist.copilot.login')} desc={authDesc}>
        <div className="ai-copilot-auth">
          {installed && (
            <span className={`badge ${auth ? 'ok' : 'warn'}`}>
              {auth ? <CircleCheck size={12} /> : <CircleAlert size={12} />}{' '}
              {auth
                ? auth.login
                  ? `@${auth.login}`
                  : t('assist.copilot.connected')
                : t('assist.copilot.disconnected')}
            </span>
          )}
          <button
            type="button"
            className={`btn${auth ? ' ghost' : ''}`}
            disabled={!installed || logging}
            onClick={() => void login()}
          >
            {logging ? <Spinner /> : <LogIn size={14} />}{' '}
            {logging
              ? t('assist.copilot.loggingIn')
              : auth
                ? t('assist.copilot.switchAccount')
                : t('assist.copilot.loginButton')}
          </button>
        </div>
      </Setting>
      {deviceCode && (
        <div className="copilot-code" role="status">
          <span className="grow">{t('assist.copilot.codeHint')}</span>
          <span className="copilot-code-value mono">{deviceCode.code}</span>
          <button
            type="button"
            className="icon-btn small"
            title={t('assist.copilot.copyCode')}
            aria-label={t('assist.copilot.copyCode')}
            onClick={() => copyCode(deviceCode.code)}
          >
            <Copy size={14} />
          </button>
          <button
            type="button"
            className="btn small"
            onClick={() => void backend.openUrl(deviceCode.url)}
          >
            <ExternalLink size={14} /> {t('assist.copilot.openGithub')}
          </button>
          <button type="button" className="btn small ghost" onClick={cancelLogin}>
            {t('common.cancel')}
          </button>
        </div>
      )}
      <Setting
        title={t('assist.model')}
        desc={`${t('assist.copilot.modelDesc')}${modelsState ? ` ${modelsState}` : ''}`}
      >
        <Combobox
          className="mono"
          style={MODEL_INPUT}
          value={model}
          suggestions={models}
          placeholder={COPILOT_AUTO}
          spellCheck={false}
          aria-label={t('assist.model')}
          onChange={(value) =>
            set({ aiModels: { ...useSettings.getState().aiModels, copilot: value.trim() } })
          }
        />
      </Setting>
      <p className="desc faint ai-note">{t('assist.copilot.note')}</p>
    </>
  );
}

/** Largeur des champs de modèle (Copilot, modèle local). */
const MODEL_INPUT = { width: 240, flex: 'none' } as const;

/** État du serveur local : en cours de test, joignable (ses modèles) ou en erreur. */
type LocalCheck =
  { kind: 'checking' } | { kind: 'ok'; models: string[] } | { kind: 'error'; message: string };

/** Délai avant de tester une adresse en cours de saisie. */
const CHECK_DELAY = 600;

/**
 * Modèle local (LM Studio, Ollama, Jan, llama.cpp…) : serveur, adresse de son API et modèle,
 * choisi parmi ceux que le serveur propose. Aucune clé : rien ne quitte la machine.
 */
function LocalSettings() {
  const t = useT();
  const url = useSettings((s) => s.aiLocalUrl);
  const model = useSettings((s) => s.aiModels.local ?? '');
  const set = useSettings((s) => s.set);
  const [check, setCheck] = useState<LocalCheck>({ kind: 'checking' });
  // Astuce React : un compteur dans une ref écarte la réponse d'un test devenu obsolète
  // (adresse modifiée entre-temps) sans provoquer de rendu.
  const latest = useRef(0);
  // Serveur changé dans la liste : son premier modèle remplace celui de l'ancien serveur.
  const switched = useRef(false);

  const setModel = (local: string) =>
    set({ aiModels: { ...useSettings.getState().aiModels, local } });

  const run = async (endpoint: string, announce: boolean) => {
    const id = ++latest.current;
    setCheck({ kind: 'checking' });
    try {
      const models = await backend.aiLocalModels(endpoint);
      if (id !== latest.current) return;
      setCheck({ kind: 'ok', models });
      // Premier modèle proposé tant qu'aucun n'est choisi (ou après un changement de serveur).
      const current = useSettings.getState().aiModels.local?.trim();
      if (models[0] && (!current || (switched.current && !models.includes(current))))
        setModel(models[0]);
      switched.current = false;
      if (announce) notify.flash(t('assist.local.connected', { count: models.length }));
    } catch (error) {
      if (id !== latest.current) return;
      setCheck({ kind: 'error', message: errorText(error) });
    }
  };

  // Test de l'adresse à l'ouverture et après chaque saisie (différé : pas une requête par
  // touche frappée).
  useEffect(() => {
    const timer = setTimeout(() => void run(url, false), CHECK_DELAY);
    return () => clearTimeout(timer);
    // `run` change à chaque rendu ; seule l'adresse relance le test.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  const server = localServerOf(url);
  const models = check.kind === 'ok' ? check.models : [];
  const unknownModel = check.kind === 'ok' && !!model.trim() && !models.includes(model.trim());

  return (
    <>
      <Setting title={t('assist.local.server')} desc={t('assist.local.serverDesc')}>
        <Select<LocalServerId | 'custom'>
          className="ai-select"
          value={server?.id ?? 'custom'}
          aria-label={t('assist.local.server')}
          onChange={(id) => {
            const preset = LOCAL_SERVERS.find((s) => s.id === id);
            if (!preset) return;
            switched.current = true;
            set({ aiLocalUrl: preset.url });
          }}
          options={[
            ...LOCAL_SERVERS.map((s) => ({ value: s.id, label: s.name })),
            // Adresse saisie à la main : obtenue en tapant l'adresse, pas dans la liste.
            { value: 'custom' as const, label: t('assist.local.custom'), disabled: true },
          ]}
        />
      </Setting>
      <div className="setting column">
        <div>
          <div>{t('assist.local.url')}</div>
          <div className="desc">
            {check.kind === 'checking' ? (
              t('assist.local.checking')
            ) : check.kind === 'ok' ? (
              <span className="badge ok">
                <Check size={11} /> {t('assist.local.reachable', { count: check.models.length })}
              </span>
            ) : (
              <span className="ai-local-error">
                <CircleAlert size={12} /> {check.message}
              </span>
            )}
          </div>
        </div>
        <form
          className="input-row"
          onSubmit={(e) => {
            e.preventDefault();
            void run(url, true);
          }}
        >
          <div className="input-icon grow">
            <Link2 size={14} />
            <input
              className="input mono"
              value={url}
              spellCheck={false}
              autoComplete="off"
              placeholder={LOCAL_SERVERS[0].url}
              aria-label={t('assist.local.url')}
              onChange={(e) => set({ aiLocalUrl: e.target.value })}
            />
          </div>
          <button type="submit" className="btn" disabled={check.kind === 'checking'}>
            {check.kind === 'checking' ? <Spinner /> : <PlugZap size={14} />}{' '}
            {t('assist.local.test')}
          </button>
        </form>
        {server && (
          <div className="ai-key-actions">
            <button
              type="button"
              className="btn ghost"
              onClick={() => void backend.openUrl(server.site)}
            >
              <ExternalLink size={14} /> {t('assist.local.download', { name: server.name })}
            </button>
          </div>
        )}
      </div>
      <Setting
        title={t('assist.model')}
        desc={
          unknownModel
            ? t('assist.local.unknownModel')
            : check.kind === 'ok' && !models.length
              ? t('assist.local.noModels')
              : t('assist.local.modelDesc')
        }
      >
        <Combobox
          className="mono"
          style={MODEL_INPUT}
          value={model}
          suggestions={models}
          placeholder={t('assist.local.modelPlaceholder')}
          spellCheck={false}
          aria-label={t('assist.model')}
          onChange={(value) => setModel(value.trim())}
        />
      </Setting>
      <p className="desc faint ai-note">{t('assist.local.note')}</p>
    </>
  );
}

/**
 * Point d'accès compatible OpenAI (Azure OpenAI, Mistral, OpenRouter, passerelle
 * d'entreprise…), repris de Kodama : adresse, clé personnelle (au trousseau, comme les autres)
 * et modèle, choisi parmi ceux qu'il propose. « Tester » lit la liste de ses modèles : la clé
 * ne part que vers cette adresse.
 */
function CompatibleSettings() {
  const t = useT();
  const url = useSettings((s) => s.aiCompatibleUrl);
  const model = useSettings((s) => s.aiModels.compatible ?? '');
  const set = useSettings((s) => s.set);
  const status = useAssist((s) => s.status);
  const load = useAssist((s) => s.load);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState<'save' | 'test' | 'remove' | null>(null);
  const [models, setModels] = useState<string[] | null>(null);

  useEffect(() => {
    void load();
  }, [load]);

  const saved = hasKey(status, 'compatible');
  const typed = key.trim();
  const setModel = (compatible: string) =>
    set({ aiModels: { ...useSettings.getState().aiModels, compatible } });

  const run = async (kind: 'save' | 'test' | 'remove', action: () => Promise<string>) => {
    setBusy(kind);
    try {
      notify.flash(await action());
    } catch (error) {
      notify.error(t(kind === 'test' ? 'assist.checkFailed' : 'assist.saveFailed'), error);
    } finally {
      setBusy(null);
      void load();
    }
  };
  const save = () =>
    run('save', async () => {
      await backend.setAiKey('compatible', typed);
      setKey('');
      return t('assist.saved');
    });
  // Test : la liste des modèles (adresse joignable, clé acceptée).
  const test = () =>
    run('test', async () => {
      const list = await backend.aiLocalModels(url, 'compatible', typed || null);
      setModels(list);
      if (list[0] && !useSettings.getState().aiModels.compatible?.trim()) setModel(list[0]);
      return t('assist.local.connected', { count: list.length });
    });
  const remove = () =>
    run('remove', async () => {
      await backend.setAiKey('compatible', null);
      return t('assist.removed');
    });

  return (
    <>
      <div className="setting column">
        <div>
          <div>{t('assist.local.url')}</div>
          <div className="desc">{t('assist.compatible.urlDesc')}</div>
          <div className="desc faint">
            {t('assist.compatible.examples', { list: COMPATIBLE_EXAMPLES.join(' · ') })}
          </div>
        </div>
        <div className="input-row">
          <div className="input-icon grow">
            <Link2 size={14} />
            <input
              className="input mono"
              value={url}
              spellCheck={false}
              autoComplete="off"
              placeholder={COMPATIBLE_EXAMPLES[0]}
              aria-label={t('assist.local.url')}
              onChange={(e) => set({ aiCompatibleUrl: e.target.value })}
            />
          </div>
        </div>
      </div>
      <div className="setting column">
        <div>
          <div>{t('assist.key')}</div>
          <div className="desc">
            {saved ? (
              <span className="badge ok">
                <Check size={11} /> {t('assist.keySaved')}
              </span>
            ) : (
              t('assist.keyDesc')
            )}
          </div>
        </div>
        <form
          className="input-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (typed) void save();
          }}
        >
          <div className="input-icon grow">
            <KeyRound size={14} />
            <input
              className="input mono"
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={key}
              placeholder="sk-…"
              aria-label={t('assist.key')}
              onChange={(e) => setKey(e.target.value)}
            />
          </div>
          <button type="submit" className="btn primary" disabled={!typed || !!busy}>
            {busy === 'save' ? <Spinner /> : <Check size={14} />} {t('assist.save')}
          </button>
          <button
            type="button"
            className="btn"
            disabled={!url.trim() || (!typed && !saved) || !!busy}
            onClick={() => void test()}
          >
            {busy === 'test' ? <Spinner /> : <PlugZap size={14} />} {t('assist.local.test')}
          </button>
        </form>
        {saved && (
          <div className="ai-key-actions">
            <button
              type="button"
              className="btn ghost danger-text"
              disabled={!!busy}
              onClick={() => void remove()}
            >
              {busy === 'remove' ? <Spinner /> : <Trash2 size={14} />} {t('assist.remove')}
            </button>
          </div>
        )}
      </div>
      <Setting title={t('assist.model')} desc={t('assist.compatible.modelDesc')}>
        <Combobox
          className="mono"
          style={MODEL_INPUT}
          value={model}
          suggestions={models ?? []}
          placeholder={t('assist.local.modelPlaceholder')}
          spellCheck={false}
          aria-label={t('assist.model')}
          onChange={(value) => setModel(value.trim())}
        />
      </Setting>
      <p className="desc faint ai-note">{t('assist.compatible.note')}</p>
    </>
  );
}
