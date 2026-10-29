import { Check, Download, ImageUp, KeyRound, LockKeyhole, RotateCcw, Unlock } from 'lucide-react';
import { motion } from 'motion/react';
import { useRef, useState, type ClipboardEvent } from 'react';
import { currentLocale, useT } from '../../i18n';
import { isEngineError } from '../../i18n/errors';
import { backend } from '../../lib/backend';
import { connectionTarget } from '../../lib/format';
import { extractShare, readQrImage, uniqueName } from '../../lib/share';
import type { SharePreview } from '../../lib/types';
import { useConnections } from '../../store/connections';
import { notify } from '../../store/toasts';
import { ProviderBadge } from '../objectIcons';
import { Field, Modal, Spinner } from '../ui';

type ImageState = 'idle' | 'reading' | 'read';

/**
 * Importer une connexion partagée : texte collé (même au milieu d'un message) ou QR code lu
 * dans une image (fichier ouvert ou image collée), puis la phrase de passe. Le moteur
 * déchiffre et montre d'abord ce que contient le partage (jamais le mot de passe) ; à
 * l'import, la connexion est ajoutée et son mot de passe va au trousseau du système.
 */
export function ImportShareDialog({
  text: initial,
  onClose,
}: {
  text?: string;
  onClose: () => void;
}) {
  const t = useT();
  const [text, setText] = useState(initial ?? '');
  const [passphrase, setPassphrase] = useState('');
  const [image, setImage] = useState<ImageState>('idle');
  const [preview, setPreview] = useState<SharePreview | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const share = extractShare(text);

  const readImage = async (blob: Blob) => {
    setImage('reading');
    try {
      const found = await readQrImage(blob);
      if (!found) {
        setImage('idle');
        notify.error(t('share.noQr'));
        return;
      }
      setText(found);
      setPreview(null);
      setImage('read');
    } catch (error) {
      setImage('idle');
      notify.error(t('share.imageFailed'), error);
    }
  };

  // Une image copiée (capture d'écran) collée n'importe où dans la fenêtre.
  const onPaste = (e: ClipboardEvent) => {
    const file = [...e.clipboardData.files].find((f) => f.type.startsWith('image/'));
    if (!file) return;
    e.preventDefault();
    void readImage(file);
  };

  const open = async () => {
    if (!share) return;
    setBusy(true);
    try {
      const found = await backend.inspectShare(share, passphrase);
      setPreview(found);
      setName(
        uniqueName(
          found.config.name,
          useConnections.getState().list.map((c) => c.name),
        ),
      );
    } catch (error) {
      // « Fichier abîmé » ne parle pas ici : c'est la phrase, ou un texte mal copié.
      const wrong = isEngineError(error) && error.code === 'wrongPassword';
      notify.error(t('share.openFailed'), wrong ? t('share.wrongPassphrase') : error);
    } finally {
      setBusy(false);
    }
  };

  const run = async () => {
    if (!share) return;
    setBusy(true);
    try {
      const saved = await backend.importShare(share, passphrase, name);
      // La liste relue : la connexion ajoutée apparaît sur l'accueil.
      await useConnections.getState().load();
      notify.success(t('share.imported'), saved.name);
      onClose();
    } catch (error) {
      notify.error(t('share.importFailed'), error);
      setBusy(false);
    }
  };

  const reset = () => {
    setPreview(null);
    setText('');
    setPassphrase('');
    setImage('idle');
  };

  return (
    <Modal
      open
      title={t('share.importTitle')}
      icon={<Download size={16} />}
      onClose={onClose}
      width={560}
      className="share-dialog"
      footer={
        <>
          {preview && (
            <button type="button" className="btn" onClick={reset}>
              <RotateCcw size={14} /> {t('share.change')}
            </button>
          )}
          <span className="grow" />
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          {preview ? (
            <button
              type="button"
              className="btn primary"
              disabled={busy || !name.trim()}
              onClick={() => void run()}
            >
              {busy ? <Spinner size={13} /> : <Check size={14} />} {t('share.import')}
            </button>
          ) : (
            <button
              type="button"
              className="btn primary"
              disabled={busy || !share || !passphrase}
              onClick={() => void open()}
            >
              {busy ? <Spinner size={13} /> : <Unlock size={14} />} {t('share.open')}
            </button>
          )}
        </>
      }
    >
      <div className="share-import" onPaste={onPaste}>
        {!preview ? (
          <>
            <p className="muted share-intro">{t('share.importIntro')}</p>
            <Field
              label={t('share.text')}
              help={text.trim() && !share ? t('share.notShare') : undefined}
            >
              <textarea
                className={`input mono share-text${text.trim() && !share ? ' invalid' : ''}`}
                value={text}
                placeholder={t('share.textPlaceholder')}
                spellCheck={false}
                autoFocus={!initial}
                onChange={(e) => {
                  setText(e.target.value);
                  setImage('idle');
                }}
              />
            </Field>
            <div className="share-image">
              <button
                type="button"
                className="btn"
                disabled={image === 'reading'}
                onClick={() => fileInput.current?.click()}
              >
                {image === 'reading' ? <Spinner size={13} /> : <ImageUp size={14} />}{' '}
                {image === 'reading' ? t('share.readingImage') : t('share.openImage')}
              </button>
              {image === 'read' && (
                <motion.span
                  className="share-read"
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                >
                  <Check size={14} /> {t('share.imageRead')}
                </motion.span>
              )}
              {/* Sélecteur de fichiers du système, sans passer par le moteur : l'image n'est
                  lue que dans l'interface. */}
              <input
                ref={fileInput}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void readImage(file);
                }}
              />
            </div>
            <Field label={t('share.passphrase')}>
              <div className="share-passphrase">
                <KeyRound size={14} className="faint" />
                <input
                  className="input mono"
                  type="password"
                  value={passphrase}
                  autoComplete="off"
                  autoFocus={!!initial}
                  onChange={(e) => setPassphrase(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && share && passphrase) void open();
                  }}
                />
              </div>
            </Field>
          </>
        ) : (
          <motion.div
            className="share-preview"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16 }}
          >
            <h4>{t('share.preview')}</h4>
            <div className="share-head">
              <ProviderBadge provider={preview.config.provider} size={26} />
              <div className="grow">
                <strong>{preview.config.name}</strong>
                <div className="faint mono ellipsis">
                  {connectionTarget({ ...preview.config, hasPassword: preview.hasPassword })}
                </div>
              </div>
            </div>
            <p className={`share-password${preview.hasPassword ? ' on' : ''}`}>
              <LockKeyhole size={14} />
              {preview.hasPassword ? t('share.withPassword') : t('share.withoutPassword')}
            </p>
            <p className="faint">
              {t('share.sharedOn', {
                date: new Date(preview.sharedAt).toLocaleString(currentLocale()),
              })}
              {' · '}
              {preview.expiresAt === undefined
                ? t('share.noExpiry')
                : t('share.expiresAt', {
                    date: new Date(preview.expiresAt).toLocaleString(currentLocale()),
                  })}
            </p>
            <Field label={t('share.name')}>
              <input
                className="input"
                value={name}
                autoFocus
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && name.trim()) void run();
                }}
              />
            </Field>
          </motion.div>
        )}
      </div>
    </Modal>
  );
}
