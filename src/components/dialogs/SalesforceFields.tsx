import { CheckCircle2, Copy, ExternalLink, KeyRound, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import type { ConnectionConfig, SalesforceDeviceCode } from '../../lib/types';
import { errorText, notify } from '../../store/toasts';
import { Field, Segmented, Spinner } from '../ui';

const PRODUCTION = 'login.salesforce.com';
const SANDBOX = 'test.salesforce.com';

type Environment = 'production' | 'sandbox' | 'domain';

const environmentOf = (host: string): Environment => {
  const h = host.trim().toLowerCase();
  if (h === SANDBOX) return 'sandbox';
  if (h === '' || h === PRODUCTION) return 'production';
  return 'domain';
};

/** Hôte d'une connexion Salesforce : production, bac à sable ou « My Domain ». */
const salesforceHost = (host: string) => /salesforce\.com$|force\.com$/i.test(host.trim());

type Step =
  | { kind: 'idle' }
  | { kind: 'starting' }
  | { kind: 'waiting'; code: SalesforceDeviceCode }
  | { kind: 'error'; message: string };

/**
 * Champs d'une connexion Salesforce : environnement (production, bac à sable, My Domain), clé
 * du client de l'application connectée, et autorisation dans le navigateur (flux OAuth
 * « device ») : un code à saisir sur la page de Salesforce, puis l'autorisation est donnée
 * pour Datanuki. Le jeton obtenu reste dans le moteur (`grant`), puis va au trousseau.
 */
export function SalesforceFields({
  config,
  set,
  grant,
  saved,
  touched,
  onAuthorized,
}: {
  config: ConnectionConfig;
  set: (patch: Partial<ConnectionConfig>) => void;
  /** Autorisation obtenue dans cette fenêtre (à enregistrer). */
  grant: string;
  /** Autorisation déjà enregistrée au trousseau. */
  saved: boolean;
  touched: boolean;
  onAuthorized: (grant: string, username: string) => void;
}) {
  const t = useT();
  const [step, setStep] = useState<Step>({ kind: 'idle' });
  const environment = environmentOf(config.host);
  // Hôte d'une autre base (`localhost` d'une nouvelle connexion) : production d'emblée.
  useEffect(() => {
    if (!salesforceHost(config.host)) set({ host: PRODUCTION, port: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Astuce React : une ref garde l'interrogation en cours, arrêtée si la fenêtre se ferme.
  const timer = useRef<number | null>(null);
  useEffect(() => {
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, []);

  const poll = (code: SalesforceDeviceCode, interval: number) => {
    timer.current = window.setTimeout(async () => {
      try {
        const answer = await backend.salesforceDevicePoll(
          config.host,
          config.clientId ?? '',
          code.deviceCode,
        );
        if (answer.status === 'done' && answer.grant) {
          setStep({ kind: 'idle' });
          onAuthorized(answer.grant, answer.username ?? '');
          notify.flash(t('connection.salesforce.authorized', { user: answer.username ?? '' }));
          return;
        }
        poll(code, answer.status === 'slow-down' ? interval + 5 : interval);
      } catch (error) {
        setStep({ kind: 'error', message: errorText(error) });
      }
    }, interval * 1000);
  };

  const start = async () => {
    if (timer.current) window.clearTimeout(timer.current);
    setStep({ kind: 'starting' });
    try {
      const code = await backend.salesforceDeviceStart(config.host, config.clientId ?? '');
      setStep({ kind: 'waiting', code });
      void backend.openUrl(code.verificationUri);
      poll(code, code.interval);
    } catch (error) {
      setStep({ kind: 'error', message: errorText(error) });
    }
  };

  const missingClient = !config.clientId?.trim();
  const authorized = !!grant || saved;
  return (
    <>
      <Field label={t('connection.salesforce.environment')}>
        <Segmented<Environment>
          value={environment}
          options={[
            { value: 'production', label: t('connection.salesforce.production') },
            { value: 'sandbox', label: t('connection.salesforce.sandbox') },
            { value: 'domain', label: t('connection.salesforce.domain') },
          ]}
          onChange={(value) =>
            set({
              host:
                value === 'production'
                  ? PRODUCTION
                  : value === 'sandbox'
                    ? SANDBOX
                    : environment === 'domain'
                      ? config.host
                      : '',
            })
          }
        />
      </Field>
      {environment === 'domain' && (
        <Field label={t('connection.salesforce.domainLabel')}>
          <input
            className="input mono"
            value={config.host}
            placeholder="acme.my.salesforce.com"
            onChange={(e) => set({ host: e.target.value })}
          />
        </Field>
      )}
      <Field
        label={t('connection.salesforce.clientId')}
        help={t('connection.salesforce.clientIdHelp')}
      >
        <input
          className="input mono"
          value={config.clientId ?? ''}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => set({ clientId: e.target.value })}
        />
        {touched && missingClient && (
          <span className="field-error">{t('connection.required')}</span>
        )}
      </Field>
      <div className="salesforce-auth">
        {step.kind === 'waiting' ? (
          <div className="salesforce-code">
            <span className="faint">{t('connection.salesforce.enterCode')}</span>
            <strong className="mono">{step.code.userCode}</strong>
            <button
              type="button"
              className="icon-btn small"
              title={t('common.copy')}
              aria-label={t('common.copy')}
              onClick={() => {
                void navigator.clipboard.writeText(step.code.userCode);
                notify.flash(t('common.copied', { what: step.code.userCode }));
              }}
            >
              <Copy size={13} />
            </button>
            <button
              type="button"
              className="btn small"
              onClick={() => void backend.openUrl(step.code.verificationUri)}
            >
              <ExternalLink size={13} /> {t('connection.salesforce.openPage')}
            </button>
            <span className="salesforce-wait faint">
              <Spinner size={12} /> {t('connection.salesforce.waiting')}
            </span>
          </div>
        ) : authorized ? (
          <div className="salesforce-done">
            <CheckCircle2 size={15} />
            <span>
              {t('connection.salesforce.authorizedAs', {
                user: config.username || t('connection.salesforce.account'),
              })}
            </span>
            <span className="grow" />
            <button
              type="button"
              className="btn small"
              disabled={missingClient}
              onClick={() => void start()}
            >
              <RotateCcw size={13} /> {t('connection.salesforce.again')}
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="btn primary"
            disabled={missingClient || step.kind === 'starting'}
            onClick={() => void start()}
          >
            {step.kind === 'starting' ? <Spinner size={13} /> : <KeyRound size={14} />}{' '}
            {t('connection.salesforce.authorize')}
          </button>
        )}
        {step.kind === 'error' && <p className="field-error">{step.message}</p>}
        {!authorized && step.kind !== 'waiting' && (
          <p className="faint">{t('connection.salesforce.authorizeHelp')}</p>
        )}
        {touched && !authorized && step.kind !== 'waiting' && (
          <span className="field-error">{t('connection.salesforce.required')}</span>
        )}
      </div>
    </>
  );
}
