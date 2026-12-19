import { AnimatePresence, motion } from 'motion/react';
import { BrickWallShield, Download, LogIn, RefreshCw, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { isEngineError } from '../../i18n/errors';
import {
  defaultRuleName,
  firewallBlock,
  RETRY_EVERY_MS,
  RETRY_FOR_MS,
  subnetRange,
  validRange,
  validRuleName,
  type FirewallBlock,
} from '../../lib/azureFirewall';
import { backend } from '../../lib/backend';
import type { AzureServer, AzureStatus } from '../../lib/types';
import { connectionById } from '../../store/connections';
import { checkConnections, useHealth } from '../../store/health';
import { useSessions } from '../../store/sessions';
import { errorText, notify } from '../../store/toasts';
import { Modal, Segmented, Spinner } from '../ui';

const INSTALL_URL = 'https://aka.ms/installazurecliwindows';

type Phase =
  | 'checking'
  | 'missing'
  | 'login'
  | 'signing-in'
  | 'finding'
  | 'ready'
  | 'adding'
  | 'waiting'
  | 'error';

/**
 * Nouvel essai de connexion après la règle : la session de l'onglet rouverte, sinon la
 * connexion vérifiée (outil « Vérifier les connexions »). Rend l'erreur restante, `null` si
 * la connexion passe.
 */
async function retry(connectionId: string, tabId?: string): Promise<unknown> {
  if (tabId) {
    useSessions.setState((s) => ({
      byTab: { ...s.byTab, [tabId]: { status: 'idle', completion: {} } },
    }));
    await useSessions.getState().ensure(tabId);
    const session = useSessions.getState().byTab[tabId];
    return session?.status === 'connected' ? null : (session?.error ?? 'error');
  }
  await checkConnections([connectionId]);
  const check = useHealth.getState().results[connectionId];
  return check?.status === 'ok' ? null : (check?.error ?? 'error');
}

/**
 * Règle de pare-feu Azure ajoutée sans quitter Datanuki, comme dans SSMS : session d'Azure CLI
 * (connexion proposée si besoin), serveur retrouvé dans les abonnements du compte, règle pour
 * l'adresse du poste ou une plage, puis nouveaux essais de connexion le temps qu'Azure
 * l'applique (jusqu'à cinq minutes).
 */
export function AzureFirewallDialog({
  connectionId,
  tabId,
  block,
  onClose,
}: {
  connectionId: string;
  tabId?: string;
  block: FirewallBlock;
  onClose: () => void;
}) {
  const t = useT();
  const connection = connectionById(connectionId);
  // Nom complet d'un serveur Azure SQL : se termine par le domaine (jamais « contient »).
  const host =
    connection && /\.database\.windows\.net$/i.test(connection.host.trim())
      ? connection.host.trim()
      : `${block.server}.database.windows.net`;
  const [phase, setPhase] = useState<Phase>('checking');
  const [status, setStatus] = useState<AzureStatus | null>(null);
  const [server, setServer] = useState<AzureServer | null>(null);
  const [error, setError] = useState<unknown>(null);
  // Astuce React : l'initialiseur de `useState` ne s'exécute qu'au premier rendu (l'heure du
  // nom par défaut ne change donc pas à chaque frappe).
  const [name, setName] = useState(() => defaultRuleName(new Date()));
  const [scope, setScope] = useState<'mine' | 'range'>('mine');
  const [[from, to], setRange] = useState(() => subnetRange(block.ip));
  const [countdown, setCountdown] = useState(0);
  // Fenêtre fermée : les essais en attente s'arrêtent (une référence survit aux rendus).
  const alive = useRef(true);
  const wake = useRef<(() => void) | null>(null);
  // Astuce React : en mode strict (développement), React monte, démonte puis remonte chaque
  // effet ; le drapeau est donc remis à vrai à chaque montage, pas seulement à sa création.
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      wake.current?.();
    };
  }, []);

  const find = async () => {
    setPhase('finding');
    setError(null);
    try {
      setServer(await backend.azureFindServer(host));
      setPhase('ready');
    } catch (e) {
      if (!alive.current) return;
      setError(e);
      setPhase(isEngineError(e) && e.code === 'azureLogin' ? 'login' : 'error');
    }
  };

  /** Azure CLI installée et connectée ? puis le serveur. */
  const onStatus = (current: AzureStatus) => {
    if (!alive.current) return;
    setStatus(current);
    if (!current.installed) setPhase('missing');
    else if (!current.account) setPhase('login');
    else void find();
  };
  const check = () => backend.azureStatus().then(onStatus);

  const start = () => {
    setPhase('checking');
    setError(null);
    void check();
  };

  useEffect(() => {
    // Astuce React : l'effet (au montage) lance la vérification sans attendre de clic ; l'état
    // ne change qu'à l'arrivée des réponses, jamais pendant l'effet lui-même.
    void backend.azureStatus().then(onStatus);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const signIn = async () => {
    setPhase('signing-in');
    setError(null);
    try {
      setStatus(await backend.azureLogin());
      await find();
    } catch (e) {
      if (!alive.current) return;
      setError(e);
      setPhase('login');
    }
  };

  /** Attente interruptible (« Essayer maintenant », fenêtre fermée). */
  const pause = (ms: number) =>
    new Promise<void>((resolve) => {
      const end = Date.now() + ms;
      const tick = setInterval(
        () => setCountdown(Math.max(0, Math.ceil((end - Date.now()) / 1000))),
        500,
      );
      const done = () => {
        clearInterval(tick);
        clearTimeout(timer);
        wake.current = null;
        resolve();
      };
      const timer = setTimeout(done, ms);
      wake.current = done;
    });

  const add = async () => {
    if (!server) return;
    const [start, end] = scope === 'mine' ? [block.ip, block.ip] : [from.trim(), to.trim()];
    setPhase('adding');
    setError(null);
    try {
      await backend.azureAddFirewallRule(server.id, name.trim(), start, end);
    } catch (e) {
      if (!alive.current) return;
      setError(e);
      setPhase(isEngineError(e) && e.code === 'azureLogin' ? 'login' : 'ready');
      return;
    }
    setPhase('waiting');
    const until = Date.now() + RETRY_FOR_MS;
    while (alive.current) {
      const remaining = await retry(connectionId, tabId);
      if (!alive.current) return;
      if (remaining === null) {
        notify.success(t('azure.connected', { name: connection?.name ?? block.server }));
        onClose();
        return;
      }
      // Autre erreur que le pare-feu (mot de passe…) : la fenêtre de connexion la montre.
      if (!firewallBlock(remaining)) {
        onClose();
        return;
      }
      if (Date.now() >= until) {
        setError(t('azure.stillBlocked', { ip: block.ip }));
        setPhase('ready');
        return;
      }
      await pause(RETRY_EVERY_MS);
    }
  };

  const rangeOk = scope === 'mine' || validRange(from, to);
  const nameOk = validRuleName(name);
  const busy = ['checking', 'signing-in', 'finding', 'adding', 'waiting'].includes(phase);

  return (
    <Modal
      open
      title={t('azure.title')}
      icon={<BrickWallShield size={18} />}
      onClose={onClose}
      width={560}
      className="azure-firewall"
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          {phase === 'waiting' ? (
            <button type="button" className="btn primary" onClick={() => wake.current?.()}>
              <RefreshCw size={14} /> {t('azure.tryNow')}
            </button>
          ) : (
            <button
              type="button"
              className="btn primary"
              disabled={phase !== 'ready' || !rangeOk || !nameOk}
              onClick={() => void add()}
            >
              {phase === 'adding' ? <Spinner size={13} /> : <ShieldCheck size={14} />}{' '}
              {t('azure.add')}
            </button>
          )}
        </>
      }
    >
      <p className="azure-intro">{t('azure.intro', { server: block.server, ip: block.ip })}</p>

      {phase === 'missing' && (
        <div className="azure-step">
          <strong>{t('azure.missing')}</strong>
          <span className="faint">{t('azure.missingHint')}</span>
          <div className="azure-actions">
            <button type="button" className="btn" onClick={() => void backend.openUrl(INSTALL_URL)}>
              <Download size={14} /> {t('azure.install')}
            </button>
            <button type="button" className="btn" onClick={start}>
              <RefreshCw size={14} /> {t('azure.checkAgain')}
            </button>
          </div>
        </div>
      )}

      {(phase === 'login' || phase === 'signing-in') && (
        <div className="azure-step">
          <span className="faint">{t('azure.loginHint')}</span>
          <div className="azure-actions">
            <button
              type="button"
              className="btn primary"
              disabled={phase === 'signing-in'}
              onClick={() => void signIn()}
            >
              {phase === 'signing-in' ? <Spinner size={13} /> : <LogIn size={14} />}{' '}
              {phase === 'signing-in' ? t('azure.signingIn') : t('azure.login')}
            </button>
          </div>
        </div>
      )}

      {(phase === 'checking' || phase === 'finding') && (
        <div className="azure-step faint">
          <Spinner size={14} /> {t(phase === 'checking' ? 'azure.checking' : 'azure.finding')}
        </div>
      )}

      {server && ['ready', 'adding', 'waiting'].includes(phase) && (
        <>
          <dl className="azure-target">
            <dt>{t('azure.account')}</dt>
            <dd>{server.account ?? status?.account ?? '—'}</dd>
            <dt>{t('azure.subscription')}</dt>
            <dd>
              {server.subscriptionName ?? server.subscriptionId}
              {server.subscriptionName && (
                <span className="faint mono"> · {server.subscriptionId}</span>
              )}
            </dd>
            <dt>{t('azure.resourceGroup')}</dt>
            <dd className="mono">{server.resourceGroup}</dd>
            <dt>{t('azure.server')}</dt>
            <dd className="mono">{server.name}</dd>
          </dl>
          <label className="field">
            <span className="field-label">{t('azure.ruleName')}</span>
            <input
              className={`input mono${nameOk ? '' : ' invalid'}`}
              value={name}
              disabled={busy}
              spellCheck={false}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          {!nameOk && <p className="azure-error">{t('azure.badName')}</p>}
          <Segmented<'mine' | 'range'>
            value={scope}
            options={[
              { value: 'mine', label: t('azure.mine', { ip: block.ip }) },
              { value: 'range', label: t('azure.range') },
            ]}
            onChange={(value) => !busy && setScope(value)}
          />
          {scope === 'range' && (
            <div className="azure-range">
              <label className="field">
                <span className="field-label">{t('azure.from')}</span>
                <input
                  className="input mono"
                  value={from}
                  disabled={busy}
                  onChange={(e) => setRange([e.target.value, to])}
                />
              </label>
              <label className="field">
                <span className="field-label">{t('azure.to')}</span>
                <input
                  className="input mono"
                  value={to}
                  disabled={busy}
                  onChange={(e) => setRange([from, e.target.value])}
                />
              </label>
            </div>
          )}
          {!rangeOk && <p className="azure-error">{t('azure.badRange')}</p>}
        </>
      )}

      <AnimatePresence>
        {(phase === 'adding' || phase === 'waiting') && (
          <motion.div
            className="azure-step azure-waiting"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
          >
            <Spinner size={14} />{' '}
            {phase === 'adding' ? t('azure.adding') : t('azure.waiting', { seconds: countdown })}
          </motion.div>
        )}
      </AnimatePresence>

      {error !== null && phase !== 'waiting' && (
        <p className="azure-error">{typeof error === 'string' ? error : errorText(error)}</p>
      )}
    </Modal>
  );
}
