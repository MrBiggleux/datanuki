import { Download, FileLock2, KeyRound, Upload } from 'lucide-react';
import { useState } from 'react';
import { currentLocale, useT } from '../../i18n';
import { backend } from '../../lib/backend';
import {
  applyUiSettings,
  environmentFileName,
  MIN_PASSWORD,
  uiSettings,
} from '../../lib/environmentActions';
import type { EnvironmentSummary } from '../../lib/types';
import { notify } from '../../store/toasts';
import { confirm } from '../../store/ui';
import { Field, Setting, Spinner, Switch } from '../ui';

/** Contenu d'un environnement, en une ligne par catégorie non vide. */
function SummaryList({ summary }: { summary: EnvironmentSummary }) {
  const t = useT();
  const items = (
    [
      'connections',
      'passwords',
      'aiKeys',
      'worksheets',
      'snippets',
      'diagrams',
      'answers',
      'checkups',
      'ui',
    ] as const
  ).filter((k) => summary[k] > 0);
  return (
    <ul className="transfer-summary">
      {items.map((k) => (
        <li key={k}>
          <strong>{summary[k].toLocaleString(currentLocale())}</strong>{' '}
          {t(`dialogs.transfer.items.${k}`)}
        </li>
      ))}
    </ul>
  );
}

/**
 * Réglages › Transfert : exporter l'environnement (connexions, feuilles, snippets,
 * diagrammes, historique de l'assistant IA, réglages) dans un fichier chiffré par un mot de
 * passe, ou l'importer sur une autre machine. Mots de passe des connexions et clés IA
 * seulement si demandé.
 */
export function TransferSettings() {
  const t = useT();
  return (
    <div className="settings-section transfer">
      <p className="muted">{t('dialogs.transfer.intro')}</p>
      <ExportCard />
      <ImportCard />
    </div>
  );
}

function ExportCard() {
  const t = useT();
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [passwords, setPasswords] = useState(false);
  const [aiKeys, setAiKeys] = useState(false);
  const [busy, setBusy] = useState(false);
  const short = password.length < MIN_PASSWORD;
  const mismatch = again !== '' && again !== password;
  const run = async () => {
    const path = await backend.pickSavePath(
      t('dialogs.transfer.exportTitle'),
      environmentFileName(),
      'datanuki',
    );
    if (!path) return;
    setBusy(true);
    try {
      const summary = await backend.exportEnvironment(
        path,
        password,
        { passwords, aiKeys },
        uiSettings(),
      );
      notify.success(
        t('dialogs.transfer.exported'),
        t('dialogs.transfer.exportedDetail', {
          connections: summary.connections,
          path,
        }),
      );
      setPassword('');
      setAgain('');
    } catch (error) {
      notify.error(t('dialogs.transfer.exportFailed'), error);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="transfer-card">
      <h4>
        <Download size={15} /> {t('dialogs.transfer.export')}
      </h4>
      <div className="transfer-fields">
        <Field label={t('dialogs.transfer.password')} help={t('dialogs.transfer.passwordHint')}>
          <input
            className="input"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <Field
          label={t('dialogs.transfer.again')}
          help={mismatch ? t('dialogs.transfer.mismatch') : undefined}
        >
          <input
            className={`input${mismatch ? ' invalid' : ''}`}
            type="password"
            autoComplete="new-password"
            value={again}
            onChange={(e) => setAgain(e.target.value)}
          />
        </Field>
      </div>
      <Setting title={t('dialogs.transfer.passwords')} desc={t('dialogs.transfer.passwordsDesc')}>
        <Switch on={passwords} onChange={setPasswords} />
      </Setting>
      <Setting title={t('dialogs.transfer.aiKeys')} desc={t('dialogs.transfer.aiKeysDesc')}>
        <Switch on={aiKeys} onChange={setAiKeys} />
      </Setting>
      <div className="transfer-actions">
        <button
          type="button"
          className="btn primary"
          disabled={busy || short || again !== password}
          onClick={() => void run()}
        >
          {busy ? <Spinner size={13} /> : <FileLock2 size={14} />} {t('dialogs.transfer.exportRun')}
        </button>
      </div>
    </section>
  );
}

function ImportCard() {
  const t = useT();
  const [path, setPath] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [summary, setSummary] = useState<EnvironmentSummary | null>(null);
  const [passwords, setPasswords] = useState(true);
  const [aiKeys, setAiKeys] = useState(true);
  const [ui, setUi] = useState(true);
  const [busy, setBusy] = useState(false);
  const pick = async () => {
    const chosen = await backend.pickEnvironmentFile(t('dialogs.transfer.importTitle'));
    if (!chosen) return;
    setPath(chosen);
    setSummary(null);
  };
  const open = async () => {
    if (!path) return;
    setBusy(true);
    try {
      setSummary(await backend.inspectEnvironment(path, password));
    } catch (error) {
      notify.error(t('dialogs.transfer.openFailed'), error);
    } finally {
      setBusy(false);
    }
  };
  const run = () =>
    confirm({
      title: t('dialogs.transfer.confirm'),
      message: t('dialogs.transfer.confirmBody'),
      confirm: t('dialogs.transfer.importRun'),
      async onConfirm() {
        if (!path) return;
        setBusy(true);
        try {
          const result = await backend.importEnvironment(path, password, { passwords, aiKeys });
          if (ui) applyUiSettings(result.ui);
          // Tout relire (connexions, feuilles, réglages) : l'application repart.
          window.location.reload();
        } catch (error) {
          notify.error(t('dialogs.transfer.importFailed'), error);
          setBusy(false);
        }
      },
    });
  return (
    <section className="transfer-card">
      <h4>
        <Upload size={15} /> {t('dialogs.transfer.import')}
      </h4>
      <div className="transfer-file">
        <button type="button" className="btn" onClick={() => void pick()}>
          {t('dialogs.transfer.choose')}
        </button>
        <span className="faint ellipsis mono">{path ?? t('dialogs.transfer.noFile')}</span>
      </div>
      {path && !summary && (
        <div className="transfer-fields">
          <Field label={t('dialogs.transfer.password')}>
            <input
              className="input"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && password) void open();
              }}
            />
          </Field>
          <div className="transfer-actions">
            <button
              type="button"
              className="btn"
              disabled={busy || !password}
              onClick={() => void open()}
            >
              {busy ? <Spinner size={13} /> : <KeyRound size={14} />} {t('dialogs.transfer.open')}
            </button>
          </div>
        </div>
      )}
      {summary && (
        <>
          <p className="faint">
            {t('dialogs.transfer.contains', {
              date: new Date(summary.exportedAt).toLocaleString(currentLocale()),
              version: summary.appVersion,
            })}
          </p>
          <SummaryList summary={summary} />
          {summary.passwords > 0 && (
            <Setting title={t('dialogs.transfer.passwords')} desc={t('dialogs.transfer.toKeyring')}>
              <Switch on={passwords} onChange={setPasswords} />
            </Setting>
          )}
          {summary.aiKeys > 0 && (
            <Setting title={t('dialogs.transfer.aiKeys')} desc={t('dialogs.transfer.toKeyring')}>
              <Switch on={aiKeys} onChange={setAiKeys} />
            </Setting>
          )}
          {summary.ui > 0 && (
            <Setting title={t('dialogs.transfer.ui')} desc={t('dialogs.transfer.uiDesc')}>
              <Switch on={ui} onChange={setUi} />
            </Setting>
          )}
          <div className="transfer-actions">
            <button type="button" className="btn primary" disabled={busy} onClick={run}>
              {busy ? <Spinner size={13} /> : <Upload size={14} />}{' '}
              {t('dialogs.transfer.importRun')}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
