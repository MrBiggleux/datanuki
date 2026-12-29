import { Check, Download, FileUp, KeyRound, LockKeyhole, RotateCcw, Unlock } from 'lucide-react';
import { motion } from 'motion/react';
import { useRef, useState, type ClipboardEvent } from 'react';
import { currentLocale, useT } from '../../i18n';
import { isEngineError } from '../../i18n/errors';
import { backend } from '../../lib/backend';
import { connectionTarget } from '../../lib/format';
import { extractShare, readShareFile, SHARE_EXTENSION, uniqueNames } from '../../lib/share';
import { matchAll, receivedChanges, type ChangeGroup } from '../../lib/receivedConnections';
import type { PreviewConnection, SavedConnection, SharePick, SharePreview } from '../../lib/types';
import { useConnections } from '../../store/connections';
import { notify } from '../../store/toasts';
import { ProviderBadge } from '../objectIcons';
import { Select } from '../Select';
import { Field, Modal, Segmented, Spinner } from '../ui';
import { ReceivedChanges } from './ReceivedChanges';

type FileState = 'idle' | 'reading' | 'read';

/** Connexion reçue : à importer ou non ; nouvelle sous ce nom, ou mise à jour d'une du poste. */
interface Pick {
  on: boolean;
  name: string;
  mode: 'update' | 'new';
  /** Connexion du poste reconnue, et ce qui changerait chez elle. */
  known?: SavedConnection;
  changes: ChangeGroup[];
}

const targetOf = (c: PreviewConnection) => ({ ...c.config, hasPassword: c.hasPassword });

/**
 * Importer des connexions partagées : texte collé (même au milieu d'un message), fichier
 * reçu, ou QR code lu dans une image (ouverte ou collée), puis la phrase de passe. Le moteur
 * déchiffre et montre d'abord ce que contient le partage (jamais les mots de passe) ; à
 * l'import, les connexions choisies sont ajoutées et leurs mots de passe vont au trousseau
 * du système.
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
  const [file, setFile] = useState<FileState>('idle');
  const [preview, setPreview] = useState<SharePreview | null>(null);
  const [picks, setPicks] = useState<Pick[]>([]);
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const share = extractShare(text);
  const chosen = picks.flatMap((p, index): SharePick[] =>
    p.on
      ? [
          {
            index,
            name: p.name,
            ...(p.mode === 'update' && p.known ? { replace: p.known.id } : {}),
          },
        ]
      : [],
  );
  const ready = chosen.length > 0 && chosen.every((p) => p.replace || p.name.trim());
  const updates = chosen.filter((p) => p.replace).length;
  // Astuce React : l'état n'est jamais modifié sur place ; `map` rend un nouveau tableau, où
  // seule la ligne touchée change.
  const change = (index: number, patch: Partial<Pick>) =>
    setPicks((all) => all.map((p, i) => (i === index ? { ...p, ...patch } : p)));

  const readFile = async (received: File) => {
    setFile('reading');
    try {
      const found = await readShareFile(received);
      if (!found) {
        setFile('idle');
        notify.error(t(received.type.startsWith('image/') ? 'share.noQr' : 'share.notShareFile'));
        return;
      }
      setText(found);
      setPreview(null);
      setFile('read');
    } catch (error) {
      setFile('idle');
      notify.error(t('share.fileFailed'), error);
    }
  };

  // Une image (capture d'écran) ou un fichier copié, collé n'importe où dans la fenêtre.
  const onPaste = (e: ClipboardEvent) => {
    const received = e.clipboardData.files[0];
    if (!received) return;
    e.preventDefault();
    void readFile(received);
  };

  const open = async () => {
    if (!share) return;
    setBusy(true);
    try {
      const found = await backend.inspectShare(share, passphrase);
      setPreview(found);
      const { list } = useConnections.getState();
      const names = uniqueNames(
        found.connections.map((c) => c.config.name),
        list.map((c) => c.name),
      );
      const known = matchAll(found.connections, list);
      setPicks(
        found.connections.map((c, i): Pick => {
          const local = known[i];
          const changes = local ? receivedChanges(local, c) : [];
          return {
            // Rien à reprendre d'une connexion identique : décochée, au choix de l'utilisateur.
            on: !local || changes.length > 0 || c.hasPassword,
            name: names[i],
            mode: local ? 'update' : 'new',
            known: local,
            changes,
          };
        }),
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
      const { saved, failed } = await backend.importShare(share, passphrase, chosen);
      // La liste relue : les connexions ajoutées apparaissent sur l'accueil.
      await useConnections.getState().load();
      for (const { name, error } of failed)
        notify.error(t('share.importFailedFor', { name }), error);
      if (saved.length)
        notify.success(
          updates
            ? t('share.done', { added: chosen.length - updates, updated: updates })
            : t('share.imported', { count: saved.length }),
          saved.map((c) => c.name).join(', '),
        );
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
    setFile('idle');
  };

  const one = preview?.connections.length === 1 ? preview.connections[0] : null;
  const secrets = preview?.connections.filter((c) => c.hasPassword).length ?? 0;

  return (
    <Modal
      open
      title={t('share.importTitle')}
      icon={<Download size={16} />}
      onClose={onClose}
      width={one || !preview ? 560 : 720}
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
              disabled={busy || !ready}
              onClick={() => void run()}
            >
              {busy ? <Spinner size={13} /> : <Check size={14} />}{' '}
              {updates
                ? t('share.applyCount', { count: chosen.length })
                : picks.length > 1
                  ? t('share.importCount', { count: chosen.length })
                  : t('share.import')}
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
                  setFile('idle');
                }}
              />
            </Field>
            <div className="share-image">
              <button
                type="button"
                className="btn"
                disabled={file === 'reading'}
                onClick={() => fileInput.current?.click()}
              >
                {file === 'reading' ? <Spinner size={13} /> : <FileUp size={14} />}{' '}
                {file === 'reading' ? t('share.readingFile') : t('share.openFile')}
              </button>
              {file === 'read' && (
                <motion.span
                  className="share-read"
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                >
                  <Check size={14} /> {t('share.fileRead')}
                </motion.span>
              )}
              {/* Sélecteur de fichiers du système, sans passer par le moteur : le fichier
                  n'est lu que dans l'interface. */}
              <input
                ref={fileInput}
                type="file"
                accept={`image/*,.${SHARE_EXTENSION},.txt`}
                hidden
                onChange={(e) => {
                  const received = e.target.files?.[0];
                  e.target.value = '';
                  if (received) void readFile(received);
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
            {one ? (
              <>
                <h4>{t('share.preview')}</h4>
                <div className="share-head">
                  <ProviderBadge provider={one.config.provider} size={26} />
                  <div className="grow">
                    <strong>{one.config.name}</strong>
                    <div className="faint mono ellipsis">{connectionTarget(targetOf(one))}</div>
                  </div>
                </div>
                <p className={`share-password${one.hasPassword ? ' on' : ''}`}>
                  <LockKeyhole size={14} />
                  {one.hasPassword ? t('share.withPassword') : t('share.withoutPassword')}
                </p>
              </>
            ) : (
              <>
                <label className="share-all">
                  <input
                    type="checkbox"
                    checked={chosen.length === picks.length}
                    // Astuce React : « partielle » n'est pas un attribut HTML ; on la règle
                    // sur l'élément par une ref.
                    ref={(box) => {
                      if (box)
                        box.indeterminate = chosen.length > 0 && chosen.length < picks.length;
                    }}
                    onChange={(e) =>
                      setPicks((all) => all.map((p) => ({ ...p, on: e.target.checked })))
                    }
                  />
                  <h4>{t('share.previewMany', { count: picks.length })}</h4>
                </label>
                <ul className="share-list">
                  {preview.connections.map((c, i) => (
                    <li key={i} className={`share-row${picks[i].on ? '' : ' off'}`}>
                      <input
                        type="checkbox"
                        checked={picks[i].on}
                        aria-label={t('share.pick', { name: c.config.name })}
                        onChange={(e) => change(i, { on: e.target.checked })}
                      />
                      <ProviderBadge provider={c.config.provider} size={18} />
                      <div className="share-row-choice">
                        {picks[i].known && (
                          <Select<Pick['mode']>
                            value={picks[i].mode}
                            aria-label={t('share.mode', { name: c.config.name })}
                            options={[
                              {
                                value: 'update',
                                label: t('share.updateKnown', { name: picks[i].known.name }),
                              },
                              { value: 'new', label: t('share.addNew') },
                            ]}
                            onChange={(mode) => change(i, { mode, on: true })}
                          />
                        )}
                        {picks[i].mode === 'new' && (
                          <input
                            className={`input share-row-input${picks[i].on && !picks[i].name.trim() ? ' invalid' : ''}`}
                            value={picks[i].name}
                            disabled={!picks[i].on}
                            aria-label={t('share.name')}
                            onChange={(e) => change(i, { name: e.target.value })}
                          />
                        )}
                      </div>
                      <span className="grow share-row-target">
                        {picks[i].mode === 'update' && (
                          <ReceivedChanges changes={picks[i].changes} hasPassword={c.hasPassword} />
                        )}
                        {c.config.folder && (
                          <span className="ellipsis">{c.config.folder.replaceAll('/', ' / ')}</span>
                        )}
                        <span className="faint mono ellipsis">{connectionTarget(targetOf(c))}</span>
                      </span>
                      {c.hasPassword && (
                        <LockKeyhole
                          size={13}
                          className="share-row-lock"
                          aria-label={t('share.secret')}
                        />
                      )}
                    </li>
                  ))}
                </ul>
                <p className={`share-password${secrets ? ' on' : ''}`}>
                  <LockKeyhole size={14} />
                  {secrets
                    ? t('share.withPasswords', { count: secrets, total: picks.length })
                    : t('share.withoutPasswords')}
                </p>
              </>
            )}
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
            {one && picks[0].known && (
              <div className="share-known">
                <strong>{t('share.known')}</strong>
                <Segmented<Pick['mode']>
                  value={picks[0].mode}
                  options={[
                    {
                      value: 'update',
                      label: t('share.updateKnown', { name: picks[0].known.name }),
                    },
                    { value: 'new', label: t('share.addNew') },
                  ]}
                  onChange={(mode) => change(0, { mode, on: true })}
                />
                {picks[0].mode === 'update' && (
                  <ReceivedChanges changes={picks[0].changes} hasPassword={one.hasPassword} />
                )}
              </div>
            )}
            {picks.some((p) => p.known && p.mode === 'update') && (
              <p className="faint">{t('share.updateHint')}</p>
            )}
            {one && picks[0].mode === 'new' && (
              <Field label={t('share.name')}>
                <input
                  className="input"
                  value={picks[0].name}
                  autoFocus
                  onChange={(e) => change(0, { name: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && ready) void run();
                  }}
                />
              </Field>
            )}
          </motion.div>
        )}
      </div>
    </Modal>
  );
}
