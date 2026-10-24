import { AnimatePresence, motion } from 'motion/react';
import { Check, CircleAlert, FolderOpen, Plug, PlugZap } from 'lucide-react';
import { useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import {
  DEFAULT_PORTS,
  isFileProvider,
  PROVIDERS,
  type ConnectionConfig,
  type Provider,
  type SavedConnection,
  type SslMode,
} from '../../lib/types';
import { useConnections } from '../../store/connections';
import { useTabs } from '../../store/tabs';
import { errorText, notify } from '../../store/toasts';
import { CONNECTION_COLORS, ProviderBadge } from '../objectIcons';
import { Field, Modal, Spinner } from '../ui';

const EMPTY: ConnectionConfig = {
  id: '',
  name: '',
  provider: 'postgres',
  host: 'localhost',
  port: null,
  database: '',
  username: '',
  file: '',
  ssl: 'prefer',
  integrated: false,
  color: null,
  folder: null,
};

const SSL_MODES: SslMode[] = ['disable', 'prefer', 'require', 'verify-full'];

type Test =
  { status: 'running' } | { status: 'ok'; version: string } | { status: 'error'; message: string };

/** Création ou modification d'une connexion, avec test avant enregistrement. */
export function ConnectionDialog({
  connection,
  openAfter,
  onClose,
}: {
  connection?: SavedConnection;
  openAfter?: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const [config, setConfig] = useState<ConnectionConfig>(() => {
    if (!connection) return EMPTY;
    const { hasPassword: _hasPassword, ...rest } = connection;
    return rest;
  });
  const [password, setPassword] = useState('');
  const [savePassword, setSavePassword] = useState(true);
  const [forget, setForget] = useState(false);
  const [test, setTest] = useState<Test | null>(null);
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState(false);
  const editing = !!connection?.id;
  const hasPassword = !!connection?.hasPassword && !forget;
  const isFile = isFileProvider(config.provider);
  const needsPassword = !isFile && !config.integrated;

  const set = (patch: Partial<ConnectionConfig>) => {
    setConfig((c) => ({ ...c, ...patch }));
    setTest(null);
  };

  const missing = {
    name: !config.name.trim(),
    host: !isFile && !config.host.trim(),
    file: isFile && !config.file.trim(),
    database: config.provider === 'oracle' && !config.database.trim(),
  };
  const invalid = Object.values(missing).some(Boolean);

  /** Mot de passe à transmettre : saisi, effacé, ou inchangé (`undefined`). */
  const passwordToSave = () => {
    if (!needsPassword) return connection?.hasPassword ? '' : undefined;
    if (password) return savePassword ? password : undefined;
    return forget ? '' : undefined;
  };

  const runTest = async () => {
    setTouched(true);
    if (invalid) return;
    setTest({ status: 'running' });
    try {
      const info = await backend.testConnection(config, password || undefined);
      setTest({ status: 'ok', version: info.version });
    } catch (error) {
      setTest({ status: 'error', message: errorText(error) });
    }
  };

  const save = async () => {
    setTouched(true);
    if (invalid) return;
    setSaving(true);
    try {
      const saved = await useConnections
        .getState()
        .save(
          { ...config, name: config.name.trim(), folder: config.folder?.trim() || null },
          passwordToSave(),
        );
      notify.success(t('connection.saved'), saved.name);
      onClose();
      if (openAfter) useTabs.getState().open(saved.id);
    } catch (error) {
      notify.error(t('connection.saved'), error);
    } finally {
      setSaving(false);
    }
  };

  const error = (field: keyof typeof missing) =>
    touched && missing[field] ? (
      <span className="field-error">{t('connection.required')}</span>
    ) : null;

  return (
    <Modal
      open
      onClose={onClose}
      title={editing ? t('connection.titleEdit') : t('connection.titleNew')}
      icon={<Plug size={18} />}
      width={620}
      className="connection-dialog"
      footer={
        <>
          <button
            type="button"
            className="btn ghost"
            onClick={runTest}
            disabled={test?.status === 'running'}
          >
            {test?.status === 'running' ? <Spinner size={13} /> : <PlugZap size={15} />}
            {test?.status === 'running' ? t('connection.testing') : t('connection.test')}
          </button>
          <span className="grow" />
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn primary" onClick={save} disabled={saving}>
            {openAfter ? t('connection.saveAndConnect') : t('common.save')}
          </button>
        </>
      }
    >
      <div className="provider-picker" role="radiogroup" aria-label={t('connection.provider')}>
        {PROVIDERS.map((provider: Provider) => (
          <button
            key={provider}
            type="button"
            role="radio"
            aria-checked={config.provider === provider}
            className={`provider-option${config.provider === provider ? ' selected' : ''}`}
            onClick={() => set({ provider, port: null })}
          >
            {config.provider === provider && (
              <motion.span
                layoutId="provider-pill"
                layoutDependency={config.provider}
                className="provider-pill"
              />
            )}
            <ProviderBadge provider={provider} size={28} />
            <span>{t(`common.providers.${provider}`)}</span>
          </button>
        ))}
      </div>
      <p className="provider-compatible faint">{t(`connection.compatible.${config.provider}`)}</p>

      <div className="form-grid">
        <Field label={t('connection.name')}>
          <input
            className="input"
            autoFocus
            value={config.name}
            placeholder={t('connection.namePlaceholder')}
            onChange={(e) => set({ name: e.target.value })}
          />
          {error('name')}
        </Field>
        <Field label={t('connection.folder')}>
          <input
            className="input"
            value={config.folder ?? ''}
            placeholder={t('connection.folderPlaceholder')}
            onChange={(e) => set({ folder: e.target.value })}
          />
        </Field>
      </div>

      {isFile ? (
        <Field
          label={t('connection.file')}
          help={
            config.provider === 'duckdb' ? t('connection.duckdbHelp') : t('connection.sqliteHelp')
          }
        >
          <div className="input-row">
            <input
              className="input mono"
              value={config.file}
              placeholder={
                config.provider === 'duckdb' ? 'C:\\data\\ventes.duckdb' : 'C:\\data\\base.db'
              }
              onChange={(e) => set({ file: e.target.value })}
            />
            <button
              type="button"
              className="btn"
              onClick={async () => {
                const file = await backend.pickDatabaseFile(
                  t('connection.pickFile'),
                  config.provider,
                );
                if (file) set({ file, name: config.name || file.split(/[\\/]/).pop() || '' });
              }}
            >
              <FolderOpen size={15} /> {t('connection.browse')}
            </button>
          </div>
          {error('file')}
        </Field>
      ) : (
        <>
          <div className="form-grid host-grid">
            <Field label={t('connection.host')}>
              <input
                className="input mono"
                value={config.host}
                placeholder={t(`connection.hostPlaceholder.${config.provider}`)}
                onChange={(e) => set({ host: e.target.value })}
              />
              {error('host')}
            </Field>
            <Field label={t('connection.port')}>
              <input
                className="input mono"
                inputMode="numeric"
                value={config.port ?? ''}
                placeholder={String(DEFAULT_PORTS[config.provider] ?? '')}
                onChange={(e) => {
                  const port = Number(e.target.value.replace(/\D/g, ''));
                  set({ port: port > 0 && port < 65536 ? port : null });
                }}
              />
            </Field>
          </div>
          <div className="form-grid">
            <Field
              label={
                config.provider === 'oracle' ? t('connection.service') : t('connection.database')
              }
              help={config.provider === 'oracle' ? t('connection.oracleHelp') : undefined}
            >
              <input
                className="input mono"
                value={config.database}
                placeholder={config.provider === 'oracle' ? t('connection.servicePlaceholder') : ''}
                onChange={(e) => set({ database: e.target.value })}
              />
              {error('database')}
            </Field>
            <Field label={t('connection.ssl')} help={t('connection.sslHelp')}>
              <select
                className="select"
                value={config.ssl}
                onChange={(e) => set({ ssl: e.target.value as SslMode })}
                disabled={config.provider === 'oracle'}
              >
                {SSL_MODES.map((mode) => (
                  <option key={mode} value={mode}>
                    {t(`connection.sslModes.${mode}`)}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {config.provider === 'sql-server' && (
            <label className="check integrated">
              <input
                type="checkbox"
                checked={config.integrated}
                onChange={(e) => set({ integrated: e.target.checked })}
              />
              <span>
                {t('connection.integrated')}
                <span className="field-help"> — {t('connection.integratedHelp')}</span>
              </span>
            </label>
          )}
          {!config.integrated && (
            <div className="form-grid">
              <Field label={t('connection.username')}>
                <input
                  className="input mono"
                  value={config.username}
                  autoComplete="off"
                  onChange={(e) => set({ username: e.target.value })}
                />
              </Field>
              <Field
                label={t('connection.password')}
                help={hasPassword ? t('connection.passwordKeep') : undefined}
              >
                <input
                  className="input"
                  type="password"
                  value={password}
                  autoComplete="new-password"
                  placeholder={hasPassword ? '••••••••' : ''}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setTest(null);
                  }}
                />
              </Field>
            </div>
          )}
          {needsPassword && (
            <div className="password-options">
              <label className="check">
                <input
                  type="checkbox"
                  checked={savePassword}
                  onChange={(e) => setSavePassword(e.target.checked)}
                />
                {t('connection.savePassword')}
              </label>
              {connection?.hasPassword && !password && (
                <label className="check">
                  <input
                    type="checkbox"
                    checked={forget}
                    onChange={(e) => setForget(e.target.checked)}
                  />
                  {t('connection.forgetPassword')}
                </label>
              )}
            </div>
          )}
        </>
      )}

      <Field label={t('connection.color')} help={t('connection.colorHelp')}>
        <div className="color-picker">
          <button
            type="button"
            className={`color-dot none${!config.color ? ' selected' : ''}`}
            title={t('connection.noColor')}
            onClick={() => set({ color: null })}
          />
          {CONNECTION_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              className={`color-dot${config.color === color ? ' selected' : ''}`}
              style={{ background: `var(--tg-${color})` }}
              title={t(`common.colors.${color}`)}
              onClick={() => set({ color })}
            >
              {config.color === color && <Check size={12} />}
            </button>
          ))}
        </div>
      </Field>

      <AnimatePresence>
        {test && test.status !== 'running' && (
          <motion.div
            className={`test-result ${test.status}`}
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
          >
            {test.status === 'ok' ? <Check size={15} /> : <CircleAlert size={15} />}
            <div>
              <strong>
                {test.status === 'ok' ? t('connection.testOk') : t('connection.testFailed')}
              </strong>
              <div className="mono">{test.status === 'ok' ? test.version : test.message}</div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </Modal>
  );
}
