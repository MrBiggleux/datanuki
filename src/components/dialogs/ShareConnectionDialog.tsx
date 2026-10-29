import { Copy, Download, KeyRound, QrCode, RefreshCw, Share2 } from 'lucide-react';
import { motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { currentLocale, useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { connectionTarget } from '../../lib/format';
import {
  EXPIRY_HOURS,
  generatePassphrase,
  MIN_PASSPHRASE,
  qrModules,
  qrPath,
  qrPng,
  type ExpiryHours,
} from '../../lib/share';
import type { SavedConnection } from '../../lib/types';
import { notify } from '../../store/toasts';
import { ProviderBadge } from '../objectIcons';
import { Field, Modal, Segmented, Setting, Spinner, Switch } from '../ui';

type ExpiryKey = 'h1' | 'h24' | 'h168' | 'never';
const expiryKey = (hours: ExpiryHours): ExpiryKey => (hours === null ? 'never' : `h${hours}`);

/** QR code d'un texte, en SVG (couleurs `--qr-*` du thème, toujours sombre sur clair). */
function QrImage({ text, label }: { text: string; label: string }) {
  const modules = useMemo(() => qrModules(text), [text]);
  const size = modules.length + 8;
  return (
    <svg
      className="share-qr"
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
    >
      <rect width={size} height={size} className="share-qr-paper" />
      <path d={qrPath(modules)} className="share-qr-ink" />
    </svg>
  );
}

/**
 * Partager une connexion : sa configuration, et son mot de passe si demandé, chiffrées par
 * le moteur avec une phrase de passe proposée (modifiable). Résultat en texte à copier et en
 * QR code (à l'écran ou enregistré en PNG) ; la phrase se transmet par un autre canal.
 */
export function ShareConnectionDialog({
  connection,
  onClose,
}: {
  connection: SavedConnection;
  onClose: () => void;
}) {
  const t = useT();
  const canIncludePassword = connection.hasPassword && !connection.integrated;
  const [includePassword, setIncludePassword] = useState(canIncludePassword);
  const [expiry, setExpiry] = useState<ExpiryHours>(24);
  // Astuce React : une fonction passée à useState n'est appelée qu'au premier rendu.
  const [passphrase, setPassphrase] = useState(() => generatePassphrase());
  const [busy, setBusy] = useState(false);
  const [shared, setShared] = useState<{ text: string; expiresAt: number | null } | null>(null);
  const short = [...passphrase].length < MIN_PASSPHRASE;

  // Une option changée : le partage déjà produit ne lui correspond plus.
  const change =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setShared(null);
    };

  const create = async () => {
    setBusy(true);
    try {
      const text = await backend.shareConnection(
        connection.id,
        passphrase,
        includePassword && canIncludePassword,
        expiry,
      );
      setShared({ text, expiresAt: expiry === null ? null : Date.now() + expiry * 3_600_000 });
    } catch (error) {
      notify.error(t('share.failed'), error);
    } finally {
      setBusy(false);
    }
  };

  const copy = (text: string, done: string) =>
    void navigator.clipboard.writeText(text).then(() => notify.flash(done));

  const savePng = async () => {
    if (!shared) return;
    const name = `${connection.name.replace(/[\\/:*?"<>|]+/g, '_')}.png`;
    const path = await backend.pickSavePath(t('share.savePngTitle'), name, 'png');
    if (!path) return;
    try {
      await backend.writeBinaryFile(path, await qrPng(qrModules(shared.text)));
      notify.success(t('share.saved'), path);
    } catch (error) {
      notify.error(t('share.failed'), error);
    }
  };

  return (
    <Modal
      open
      title={t('share.title', { name: connection.name })}
      icon={<Share2 size={16} />}
      onClose={onClose}
      width={shared ? 760 : 560}
      className="share-dialog"
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('common.close')}
          </button>
          {!shared && (
            <button
              type="button"
              className="btn primary"
              disabled={busy || short}
              onClick={() => void create()}
            >
              {busy ? <Spinner size={13} /> : <QrCode size={14} />} {t('share.create')}
            </button>
          )}
        </>
      }
    >
      <div className="share-head">
        <ProviderBadge provider={connection.provider} size={26} />
        <div className="grow">
          <strong>{connection.name}</strong>
          <div className="faint mono ellipsis">{connectionTarget(connection)}</div>
        </div>
      </div>
      <p className="muted share-intro">{t('share.intro')}</p>
      <div className="share-layout">
        <div className="share-options">
          <Setting
            title={t('share.password')}
            desc={canIncludePassword ? t('share.passwordDesc') : t('share.noPassword')}
          >
            <Switch
              on={includePassword && canIncludePassword}
              disabled={!canIncludePassword}
              onChange={change(setIncludePassword)}
              label={t('share.password')}
            />
          </Setting>
          <Setting title={t('share.expiry')}>
            <Segmented<ExpiryKey>
              value={expiryKey(expiry)}
              options={EXPIRY_HOURS.map((hours) => ({
                value: expiryKey(hours),
                label: t(`share.expiries.${expiryKey(hours)}`),
              }))}
              onChange={(key) =>
                change(setExpiry)(EXPIRY_HOURS.find((h) => expiryKey(h) === key) ?? 24)
              }
            />
          </Setting>
          <Field
            label={t('share.passphrase')}
            help={t('share.passphraseHint', { min: MIN_PASSPHRASE })}
          >
            <div className="share-passphrase">
              <KeyRound size={14} className="faint" />
              <input
                className={`input mono${short ? ' invalid' : ''}`}
                value={passphrase}
                spellCheck={false}
                autoComplete="off"
                onChange={(e) => change(setPassphrase)(e.target.value)}
              />
              <button
                type="button"
                className="icon-btn"
                title={t('share.regenerate')}
                aria-label={t('share.regenerate')}
                onClick={() => change(setPassphrase)(generatePassphrase())}
              >
                <RefreshCw size={14} />
              </button>
              <button
                type="button"
                className="icon-btn"
                title={t('share.copyPassphrase')}
                aria-label={t('share.copyPassphrase')}
                onClick={() => copy(passphrase, t('share.passphraseCopied'))}
              >
                <Copy size={14} />
              </button>
            </div>
          </Field>
        </div>
        {shared && (
          <motion.section
            className="share-result"
            initial={{ opacity: 0, x: 12 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.18 }}
          >
            <QrImage text={shared.text} label={t('share.result')} />
            <p className="faint share-validity">
              {shared.expiresAt === null
                ? t('share.noExpiry')
                : t('share.expiresAt', {
                    date: new Date(shared.expiresAt).toLocaleString(currentLocale()),
                  })}
            </p>
            <textarea
              className="input mono share-text"
              readOnly
              value={shared.text}
              aria-label={t('share.result')}
              onFocus={(e) => e.target.select()}
            />
            <div className="share-actions">
              <button
                type="button"
                className="btn"
                onClick={() => copy(shared.text, t('share.textCopied'))}
              >
                <Copy size={14} /> {t('share.copyText')}
              </button>
              <button type="button" className="btn" onClick={() => void savePng()}>
                <Download size={14} /> {t('share.savePng')}
              </button>
            </div>
            <p className="faint share-scan">{t('share.scanHint')}</p>
          </motion.section>
        )}
      </div>
    </Modal>
  );
}
