import { motion } from 'motion/react';
import {
  Download,
  FileArchive,
  CircleCheck,
  CircleDashed,
  Copy,
  ExternalLink,
  FolderOpen,
  ListChecks,
  RefreshCw,
  TriangleAlert,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import {
  azureSteps,
  keyringSteps,
  libaioSteps,
  oracleSteps,
  type Step,
} from '../../lib/prerequisites';
import type { Prerequisites } from '../../lib/types';
import { useSettings } from '../../store/settings';
import { errorText, notify } from '../../store/toasts';
import { Modal, Spinner } from '../ui';

type State = 'ok' | 'missing' | 'optional';

/**
 * Prérequis du poste : le moteur charge réellement Oracle Instant Client (et dit pourquoi
 * il échoue), vérifie libaio sous Linux, le trousseau et Azure CLI ; les instructions suivent
 * le système, le processeur et la distribution.
 */
export function PrerequisitesDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const [info, setInfo] = useState<Prerequisites | null>(null);
  const [checking, setChecking] = useState(true);
  const directory = useSettings((s) => s.oracleClientDirectory);

  const check = async () => {
    setChecking(true);
    try {
      await backend.setOracleClientDirectory(
        useSettings.getState().oracleClientDirectory.trim() || null,
      );
      setInfo(await backend.prerequisites());
    } catch (error) {
      notify.error(t('prerequisites.failed'), error);
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    // Astuce React : la vérification part au montage ; l'état ne change qu'à son arrivée.
    void backend.prerequisites().then(
      (p) => {
        setInfo(p);
        setChecking(false);
      },
      () => setChecking(false),
    );
  }, []);

  const pick = async () => {
    const chosen = await backend.pickDirectory(t('prerequisites.oracle.folder'));
    if (chosen) useSettings.getState().set({ oracleClientDirectory: chosen });
  };

  const system = info
    ? [
        info.distribution?.name ?? t(`prerequisites.os.${info.os}`),
        info.arch === 'aarch64' ? 'ARM64' : 'x64',
      ].join(' · ')
    : '';
  const oracleOk = !!info?.oracle.version;
  const libaio = info ? libaioSteps(info) : [];

  return (
    <Modal
      open
      title={t('prerequisites.title')}
      icon={<ListChecks size={18} />}
      onClose={onClose}
      width={680}
      className="prerequisites"
      footer={
        <>
          <button type="button" className="btn" disabled={checking} onClick={() => void check()}>
            {checking ? <Spinner size={13} /> : <RefreshCw size={14} />} {t('prerequisites.again')}
          </button>
          <span className="grow" />
          <button type="button" className="btn primary" onClick={onClose}>
            {t('common.close')}
          </button>
        </>
      }
    >
      {!info ? (
        <div className="prereq-loading faint">
          <Spinner size={16} /> {t('prerequisites.checking')}
        </div>
      ) : (
        <>
          <p className="prereq-system faint">{t('prerequisites.system', { system })}</p>

          <Section
            state={oracleOk ? 'ok' : 'missing'}
            title={t('prerequisites.oracle.title')}
            detail={
              oracleOk
                ? t('prerequisites.oracle.found', { version: info.oracle.version! })
                : t('prerequisites.oracle.missing')
            }
          >
            {info.oracle.error && <pre className="prereq-error">{info.oracle.error}</pre>}
            {info.oracle.restartNeeded && (
              <p className="prereq-warn">
                <TriangleAlert size={13} /> {t('prerequisites.oracle.restart')}
              </p>
            )}
            {!oracleOk && <ClientInstaller onInstalled={() => void check()} />}
            {!oracleOk && <Steps steps={oracleSteps(info)} />}
            <label className="field prereq-folder">
              <span className="field-label">{t('prerequisites.oracle.folder')}</span>
              <div className="setting-path">
                <input
                  className="input mono"
                  value={directory}
                  spellCheck={false}
                  placeholder={t('prerequisites.oracle.folderAuto')}
                  onChange={(e) =>
                    useSettings.getState().set({ oracleClientDirectory: e.target.value })
                  }
                />
                <button
                  type="button"
                  className="icon-btn"
                  title={t('prerequisites.oracle.pick')}
                  aria-label={t('prerequisites.oracle.pick')}
                  onClick={() => void pick()}
                >
                  <FolderOpen size={14} />
                </button>
              </div>
              <span className="field-help">{t('prerequisites.oracle.folderHelp')}</span>
            </label>
          </Section>

          {info.libaio && (
            <Section
              state={info.libaio.found ? 'ok' : 'missing'}
              title={t('prerequisites.libaio.title')}
              detail={
                info.libaio.found
                  ? t('prerequisites.libaio.found')
                  : info.libaio.t64Only
                    ? t('prerequisites.libaio.t64', { path: info.libaio.t64Only })
                    : t('prerequisites.libaio.missing')
              }
            >
              <Steps steps={libaio} />
            </Section>
          )}

          <Section
            state={info.keyringError ? 'missing' : 'ok'}
            title={t('prerequisites.keyring.title')}
            detail={
              info.keyringError
                ? t('prerequisites.keyring.missing')
                : t('prerequisites.keyring.found')
            }
          >
            {info.keyringError && <pre className="prereq-error">{info.keyringError}</pre>}
            <Steps steps={keyringSteps(info)} />
          </Section>

          <Section
            state={info.azureCli ? 'ok' : 'optional'}
            title={t('prerequisites.azure.title')}
            detail={
              info.azureCli ? t('prerequisites.azure.found') : t('prerequisites.azure.missing')
            }
          >
            <Steps steps={azureSteps(info)} />
          </Section>
        </>
      )}
    </Modal>
  );
}

function Section({
  state,
  title,
  detail,
  children,
}: {
  state: State;
  title: string;
  detail: string;
  children?: ReactNode;
}) {
  return (
    <motion.section
      className={`prereq-section ${state}`}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18 }}
    >
      <header>
        {state === 'ok' ? (
          <CircleCheck size={17} className="prereq-icon ok" />
        ) : state === 'missing' ? (
          <TriangleAlert size={17} className="prereq-icon missing" />
        ) : (
          <CircleDashed size={17} className="prereq-icon optional" />
        )}
        <strong>{title}</strong>
        <span className="faint">{detail}</span>
      </header>
      {children}
    </motion.section>
  );
}

/** Étapes numérotées : texte, commande à copier, lien à ouvrir. */
function Steps({ steps }: { steps: Step[] }) {
  const t = useT();
  if (!steps.length) return null;
  const copy = (command: string) =>
    void navigator.clipboard.writeText(command).then(
      () => notify.flash(t('prerequisites.copied')),
      (error: unknown) => notify.error(t('prerequisites.copyFailed'), errorText(error)),
    );
  return (
    <ol className="prereq-steps">
      {steps.map((step, i) => (
        <li key={i}>
          <span>{t(`prerequisites.steps.${step.text}`, step.params)}</span>
          {step.url && (
            <button
              type="button"
              className="btn small"
              onClick={() => void backend.openUrl(step.url!)}
            >
              <ExternalLink size={13} /> {t('prerequisites.open')}
            </button>
          )}
          {step.command && (
            <div className="prereq-command">
              <code>{step.command}</code>
              <button
                type="button"
                className="icon-btn small"
                title={t('prerequisites.copy')}
                aria-label={t('prerequisites.copy')}
                onClick={() => copy(step.command!)}
              >
                <Copy size={13} />
              </button>
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}

/**
 * Installation d'Instant Client sans quitter Datanuki (#14) : téléchargé depuis le site
 * d'Oracle (version épinglée, taille et SHA-256 vérifiées) ou depuis une archive .zip choisie
 * (réseau fermé) ; son dossier part dans les réglages, puis la vérification est relancée.
 */
function ClientInstaller({ onInstalled }: { onInstalled: () => void }) {
  const t = useT();
  const [available, setAvailable] = useState<{ size: number; version: string } | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  useEffect(() => {
    void backend.oracleClientPackage().then(setAvailable, () => undefined);
  }, []);

  const install = async (path: string | null) => {
    setProgress(0);
    try {
      const installed = await backend.oracleClientInstall(path, ({ received, total }) =>
        setProgress(total ? received / total : 0),
      );
      useSettings.getState().set({ oracleClientDirectory: installed.dir });
      notify.success(
        t('prerequisites.client.installed', { version: installed.version ?? '' }),
        installed.dir,
      );
      onInstalled();
    } catch (error) {
      notify.error(t('prerequisites.client.failed'), error);
    } finally {
      setProgress(null);
    }
  };
  const fromZip = async () => {
    const path = await backend.pickZipFile(t('prerequisites.client.zipTitle'));
    if (path) void install(path);
  };

  return (
    <div className="prereq-install">
      <p>{t('prerequisites.client.intro')}</p>
      <div className="prereq-install-actions">
        {available && (
          <button
            type="button"
            className="btn primary"
            disabled={progress !== null}
            onClick={() => void install(null)}
          >
            <Download size={14} />{' '}
            {t('prerequisites.client.download', {
              version: available.version,
              size: Math.round(available.size / 1_000_000),
            })}
          </button>
        )}
        <button
          type="button"
          className="btn"
          disabled={progress !== null}
          onClick={() => void fromZip()}
        >
          <FileArchive size={14} /> {t('prerequisites.client.zip')}
        </button>
      </div>
      {progress !== null && (
        <div
          className="prereq-progress"
          role="progressbar"
          aria-valuenow={Math.round(progress * 100)}
        >
          <span style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
      )}
      <p className="faint prereq-install-note">
        {t(available ? 'prerequisites.client.note' : 'prerequisites.client.manual')}
      </p>
    </div>
  );
}
