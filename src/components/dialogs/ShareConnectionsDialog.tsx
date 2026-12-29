import {
  Copy,
  Download,
  FileDown,
  KeyRound,
  LockKeyhole,
  QrCode,
  RefreshCw,
  Share2,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { currentLocale, useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { connectionTarget } from '../../lib/format';
import {
  EXPIRY_HOURS,
  fitsQr,
  generatePassphrase,
  MIN_PASSPHRASE,
  qrModules,
  qrPath,
  qrPng,
  qrWidth,
  SHARE_EXTENSION,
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
      style={{ width: qrWidth(size) }}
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

/** Mot de passe enregistré, que le partage peut emporter. */
const hasSecret = (c: SavedConnection) => c.hasPassword && !c.integrated;

/**
 * Partager une ou plusieurs connexions : leur configuration, et leurs mots de passe si
 * demandés, chiffrés par le moteur avec une phrase de passe proposée (modifiable). Résultat
 * en texte à copier, en fichier et, s'il n'est pas trop long, en QR code (à l'écran ou
 * enregistré en PNG) ; la phrase se transmet par un autre canal.
 */
export function ShareConnectionsDialog({
  connections,
  onClose,
}: {
  connections: SavedConnection[];
  onClose: () => void;
}) {
  const t = useT();
  const count = connections.length;
  const one = count === 1 ? connections[0] : null;
  const secrets = connections.filter(hasSecret).length;
  const canIncludePassword = secrets > 0;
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
      const text = await backend.shareConnections(
        connections.map((c) => c.id),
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

  /** Enregistre le partage : image du QR code, ou fichier du texte (à joindre à un message). */
  const save = async (as: 'png' | 'file') => {
    if (!shared) return;
    const extension = as === 'png' ? 'png' : SHARE_EXTENSION;
    const base = one ? one.name.replace(/[\\/:*?"<>|]+/g, '_') : t('share.fileName', { count });
    const path = await backend.pickSavePath(
      t(as === 'png' ? 'share.savePngTitle' : 'share.saveFileTitle'),
      `${base}.${extension}`,
      extension,
    );
    if (!path) return;
    try {
      const content =
        as === 'png' ? await qrPng(qrModules(shared.text)) : new TextEncoder().encode(shared.text);
      await backend.writeBinaryFile(path, content);
      notify.success(t(as === 'png' ? 'share.saved' : 'share.fileSaved'), path);
    } catch (error) {
      notify.error(t('share.failed'), error);
    }
  };

  return (
    <Modal
      open
      title={one ? t('share.title', { name: one.name }) : t('share.titleMany', { count })}
      icon={<Share2 size={16} />}
      onClose={onClose}
      width={shared ? (one ? 760 : 840) : 560}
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
      {one ? (
        <div className="share-head">
          <ProviderBadge provider={one.provider} size={26} />
          <div className="grow">
            <strong>{one.name}</strong>
            <div className="faint mono ellipsis">{connectionTarget(one)}</div>
          </div>
        </div>
      ) : (
        <ul className="share-list">
          {connections.map((c) => (
            <li key={c.id} className="share-row">
              <ProviderBadge provider={c.provider} size={18} />
              <span className="share-row-name ellipsis">{c.name}</span>
              <span className="faint mono ellipsis grow">{connectionTarget(c)}</span>
              {includePassword && hasSecret(c) && (
                <LockKeyhole size={13} className="share-row-lock" aria-label={t('share.secret')} />
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="muted share-intro">{t(one ? 'share.intro' : 'share.introMany')}</p>
      <div className="share-layout">
        <div className="share-options">
          <Setting
            title={t(one ? 'share.password' : 'share.passwords')}
            desc={
              !canIncludePassword
                ? t(one ? 'share.noPassword' : 'share.noPasswords')
                : one
                  ? t('share.passwordDesc')
                  : t('share.passwordsDesc', { count: secrets, total: count })
            }
          >
            <Switch
              on={includePassword && canIncludePassword}
              disabled={!canIncludePassword}
              onChange={change(setIncludePassword)}
              label={t(one ? 'share.password' : 'share.passwords')}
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
            {fitsQr(shared.text) ? (
              <QrImage text={shared.text} label={t('share.result')} />
            ) : (
              <p className="share-no-qr">
                <FileDown size={16} /> {t('share.tooLongForQr')}
              </p>
            )}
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
              <button type="button" className="btn" onClick={() => void save('file')}>
                <FileDown size={14} /> {t('share.saveFile')}
              </button>
              {fitsQr(shared.text) && (
                <button type="button" className="btn" onClick={() => void save('png')}>
                  <Download size={14} /> {t('share.savePng')}
                </button>
              )}
            </div>
            <p className="faint share-scan">
              {t(fitsQr(shared.text) ? 'share.scanHint' : 'share.openHint')}
            </p>
          </motion.section>
        )}
      </div>
    </Modal>
  );
}
